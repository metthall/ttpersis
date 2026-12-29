import { existsSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { geciciDosya, dosyaAdiTemizle } from "../src/rotalar/yukleme.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Güvenli dosya yükleme — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "";
  const sema = `t_ykl_${Date.now().toString(36)}`;
  let fX = 0, fY = 0, sX = 0, sY = 0;
  type Y = { durum: number; json: any };
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown): Promise<Y> {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const rpc = (b: string, kanal: string, ...a: unknown[]) => http("POST", `/api/rpc/${kanal}`, b, { a });
  const sql = async (q: string, p: unknown[] = []) => (await havuz.query(q, p)).rows;
  async function kullanici(ad: string, rol: string, firmalar: number[]): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: rol === "YONETICI" });
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: o.json.geciciParola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: o.json.geciciParola, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec;
  }

  beforeAll(async () => {
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = s.durdur;
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fX = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KX','Örnek Firma X A.Ş.') RETURNING id"))[0].id;
    fY = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KY','Örnek Firma Y A.Ş.') RETURNING id"))[0].id;
    sX = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez X') RETURNING id", [fX]))[0].id;
    sY = (await sql("INSERT INTO sube (firma_id, kod, ad) VALUES ($1,'01','Merkez Y') RETURNING id", [fY]))[0].id;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const XLSX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("uydurma-icerik-xlsx")]);
  async function yukle(bearer: string | undefined, sorgu: string, govde: Buffer, tur = "application/octet-stream"): Promise<Y> {
    const h: Record<string, string> = { "content-type": tur };
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}/api/yukle?${sorgu}`, { method: "POST", headers: h, body: new Uint8Array(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }

  it("YÜKLEME: geçerli dosya kaydedilir, hash/boyut doğru, denetime dosya adı yazılmaz; sahibi görür, başkası göremez/silemez", async () => {
    const y = await yukle(admin, `amac=excel&firmaId=${fX}&ad=${encodeURIComponent("Personel Listesi.xlsx")}`, XLSX);
    expect(y.durum, JSON.stringify(y.json)).toBe(201);
    expect(y.json).toMatchObject({ amac: "excel", dosyaAdi: "Personel Listesi.xlsx", boyut: XLSX.length });
    expect(y.json.sha256).toMatch(/^[0-9a-f]{64}$/);
    const den = JSON.stringify((await sql("SELECT yeni FROM denetim_izi WHERE olay = 'DOSYA_YUKLENDI'")).map((r) => r.yeni));
    expect(den).toContain(y.json.sha256); expect(den).not.toMatch(/Personel Listesi/);
    const liste = (await http("GET", "/api/yukle", admin)).json.yuklemeler;
    expect(liste.map((x: any) => x.id)).toContain(y.json.id);
    const baska = await kullanici("ykl.baska", "BORDRO_SORUMLUSU", [fX]);
    expect((await http("GET", "/api/yukle", baska)).json.yuklemeler).toEqual([]);
    expect((await http("DELETE", `/api/yukle/${y.json.id}`, baska)).durum).toBe(404);
    // işçiye geçici dosya: yalnız sahibi (ya da yönetici), amaç eşleşmeli, bitirince silinir
    const k = { kullaniciId: 1, kullaniciAdi: "x", tumFirmalar: true, izinler: new Set(["kullanici.yonet"]), firmalar: new Set<number>() } as any;
    await expect(geciciDosya(havuz, { ...k, kullaniciId: 99999, izinler: new Set() }, y.json.id, "excel")).rejects.toMatchObject({ durum: 404 });
    await expect(geciciDosya(havuz, k, y.json.id, "pdks")).rejects.toMatchObject({ durum: 404 });
    const g = await geciciDosya(havuz, k, y.json.id, "excel");
    expect(existsSync(g.yol)).toBe(true); expect(readFileSync(g.yol).equals(XLSX)).toBe(true); expect(g.yol).not.toMatch(/Personel/);
    await g.bitir(); expect(existsSync(g.yol)).toBe(false);
    expect((await http("DELETE", `/api/yukle/${y.json.id}`, admin)).durum).toBe(200);
    expect((await sql("SELECT count(*)::int n FROM yukleme WHERE id = $1", [y.json.id]))[0].n).toBe(0);
  });

  it("YÜKLEME REDLERİ: oturumsuz, izinsiz rol, başka firma, yanlış uzantı, uyuşmayan içerik, boş/aşırı büyük gövde, bilinmeyen amaç", async () => {
    const q = `amac=excel&firmaId=${fX}&ad=a.xlsx`;
    expect((await yukle(undefined, q, XLSX)).durum).toBe(401);
    const gor = await kullanici("ykl.gor", "FIRMA_GORUNTULEYICI", [fX]);
    expect((await yukle(gor, q, XLSX)).json.hata).toBe("izin-yok");
    const y = await kullanici("ykl.y", "BORDRO_SORUMLUSU", [fY]);
    expect((await yukle(y, q, XLSX)).json.hata).toBe("firma-izni-yok");
    expect((await yukle(y, `amac=excel&firmaId=999999&ad=a.xlsx`, XLSX)).json.hata).toBe("firma-izni-yok");   // yetkisiz kullanıcıya varlık sızmaz
    expect((await yukle(admin, `amac=excel&firmaId=${fX}&ad=a.exe`, XLSX)).durum).toBe(415);
    expect((await yukle(admin, `amac=excel&firmaId=${fX}&ad=a.docx`, XLSX)).durum).toBe(415);                    // amaç için uzantı uygun değil
    expect((await yukle(admin, q, Buffer.from("MZ\u0090\u0000exe gibi"))).json.hata).toBe("dosya-icerigi-uyusmuyor");  // uzantı xlsx, içerik değil
    expect((await yukle(admin, `amac=excel&firmaId=${fX}&ad=a.csv`, Buffer.from("a;b"))).durum).toBe(415);                // csv/xls artık kabul edilmez (okuyucu yalnız xlsx)
    expect((await yukle(admin, `amac=belge&firmaId=${fX}&ad=a.pdf`, Buffer.from("%PDF-1.4 uydurma"))).durum).toBe(201);
    expect((await yukle(admin, `amac=belge&firmaId=${fX}&ad=a.pdf`, Buffer.from([0x61, 0x00, 0x62]))).json.hata).toBe("dosya-icerigi-uyusmuyor");
    expect((await yukle(admin, `amac=pdks&ad=a.xlsx`, XLSX)).durum).toBe(201); // bütün firmaların puantajı tek dosyada olabilir
    expect((await yukle(admin, `amac=zirve&ad=a.xlsx`, XLSX)).durum).toBe(201);                                     // "Tüm firmalar": firma erişimi kanallarda denetlenir
    expect((await yukle(admin, `amac=belge&ad=a.pdf`, Buffer.from("%PDF-1.4 uydurma"))).durum).toBe(422);          // belge için firma gerekli
    expect((await yukle(admin, `amac=excel&ad=a.xlsx`, XLSX)).durum).toBe(201);                                    // "Tüm firmalar": firma satırdan çözülür (ice.pg.test.ts)
    expect((await yukle(admin, `amac=virus&firmaId=${fX}&ad=a.xlsx`, XLSX)).durum).toBe(422);
    expect((await yukle(admin, `amac=excel&firmaId=999999&ad=a.xlsx`, XLSX)).durum).toBe(404);                    // yönetici için olmayan firma = bulunamadı
    expect((await yukle(admin, q, Buffer.alloc(0))).durum).toBeGreaterThanOrEqual(400);
    // sınırı aşan Content-Length: gövde okunmadan 413
    const kod = await new Promise<number>((coz) => {
      const u = new URL(`${taban}/api/yukle?${q}`);
      const r = request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: "POST", headers: { authorization: `Bearer ${admin}`, "content-type": "application/octet-stream", "content-length": String(26 * 1024 * 1024) } }, (res) => { coz(res.statusCode ?? 0); res.resume(); r.destroy(); });
      r.on("error", () => coz(-1)); r.write(XLSX);
    });
    expect(kod).toBe(413);
  });

  it("DOSYA ADI: yol geçişi ve denetim karakterleri temizlenir", () => {
    expect(dosyaAdiTemizle("../../etc/passwd.xlsx")).toBe("passwd.xlsx");
    expect(dosyaAdiTemizle("C:\\Windows\\Sistem\\a.xlsx")).toBe("a.xlsx");
    expect(dosyaAdiTemizle("a\u0000b<c>.xlsx")).toBe("a_b_c_.xlsx");
    expect(dosyaAdiTemizle("..")).toBe("dosya");
    expect(dosyaAdiTemizle("x".repeat(500) + ".xlsx").length).toBeLessThanOrEqual(120);
  });

  it("SINIR: saatlik yükleme kotası aşılınca 429", async () => {
    const kota = await kullanici("ykl.kota", "BORDRO_SORUMLUSU", [fX]);
    let son = 0;
    for (let i = 0; i < 31; i++) son = (await yukle(kota, `amac=excel&firmaId=${fX}&ad=k${i}.xlsx`, XLSX)).durum;
    expect(son).toBe(429);
  });
});
