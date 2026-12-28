import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { yedekIsleyici } from "../src/yedek-zamanlayici.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe.skipIf(!process.env.TT_PG_PASSWORD)("Marka kiti (logo/renk/altbilgi) + rapor PDF anteti — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "";
  const cagrilar: Array<{ yontem: string; arg: any }> = [];
  const isci = { cagir: async (yontem: string, arg: any) => { cagrilar.push({ yontem, arg }); if (arg?.yol) await (await import("node:fs/promises")).writeFile(arg.yol, "x"); return { yol: arg?.yol }; }, durdur: () => undefined } as never;
  const sema = `t_mrk_${Date.now().toString(36)}`;
  let fA = 0, fB = 0, pA = 0, pB = 0;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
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
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar, tumFirmalar: false });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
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
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    fA = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PA','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    fB = (await sql("INSERT INTO firma (kod, unvan) VALUES ('PB','Örnek Firma B A.Ş.') RETURNING id"))[0].id;
    const sube = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [fA]))[0].id;
    const ekle = async (ad: string, bicim: string) => (await sql(`INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, ucret_kurus, tc_kimlik_no, mesai_bicimi) VALUES ($1,$2,$3,'X','2025-01-05',3303000,$4,$5) RETURNING id`, [fA, sube, ad, ad === "Personel A" ? "10000000146" : "10000000278", bicim]))[0].id;
    pA = await ekle("Personel A", "ÜCRET"); pB = await ekle("Personel B", "İZİN");
    await sql("UPDATE personel SET sicil_no = 'S1' WHERE id = $1", [pA]);
    const ak = (await sql("INSERT INTO pdks_aktarim (firma_id, dosya, sayfa, bicim, kullanici, ilk_tarih, son_tarih, yeni, degisen, ayni) VALUES ($1,'uydurma.xlsx','Ekim','AYLIK','t','2026-10-01','2026-10-31',2,0,0) RETURNING id", [fA]))[0].id;
    for (const [sicil, p, gunler] of [["S1", pA, [["2026-10-01", "09:00", "19:00"], ["2026-10-02", "09:00", "19:00"], ["2026-10-03", "09:00", "19:00"]]], ["S2", pB, [["2026-10-01", "09:00", "15:00"], ["2026-10-02", "09:00", "15:00"]]]] as const) {
      const kid = (await sql("INSERT INTO pdks_kisi (firma_id, sicil, ad, personel_id) VALUES ($1,$2,$2,$3) RETURNING id", [fA, sicil, p]))[0].id;
      for (const [t, g, c] of gunler) await sql("INSERT INTO pdks_basim (kisi_id, tarih, giris, cikis, aktarim_id) VALUES ($1,$2,$3,$4,$5)", [kid, t, g, c, ak]);
    }
    await sql("INSERT INTO mesai_depo (personel_id, yil, ay, tur, dk, kullanici) VALUES ($1,2026,9,'EKSİ',60,'t')", [pA]);
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("pnt.goruntule", "GORUNTULEYICI", [fA]);
  });
  afterAll(async () => {
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
  });

  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("uydurma-logo")]);
  async function yukleLogo(b: string, icerik: Buffer, uzanti = "png") {
    return fetch(`${taban}/api/yukle?amac=logo&ad=logo.${uzanti}&firmaId=${fA}`, { method: "POST", headers: { authorization: `Bearer ${b}`, "content-length": String(icerik.length) }, body: new Uint8Array(icerik) });
  }

  it("MARKA: boş getir; kaydet doğrulaması; logo yükle → data URL; yetki/firma; denetim izinde logo içeriği yok; sil", async () => {
    expect((await rpc(admin, "marka:getir", fA)).json.sonuc).toEqual({ renk: null, altBilgi: null, logo: null });
    expect((await rpc(admin, "marka:kaydet", fA, { renk: "kırmızı" })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "marka:kaydet", fA, { altBilgi: "x".repeat(401) })).json.hata).toBe("gecersiz-girdi");
    expect((await rpc(admin, "marka:kaydet", fA, { renk: "#c0392b", altBilgi: "Örnek Firma A A.Ş.\nÖrnek Cad. No:1" })).durum).toBe(200);
    const y = await yukleLogo(admin, PNG);
    expect(y.status).toBe(201);
    const id = (await y.json()).id;
    expect((await rpc(admin, "marka:logoKaydet", fA, `yukleme:${id}`)).json.sonuc).toBe(true);
    const m = (await rpc(admin, "marka:getir", fA)).json.sonuc;
    expect(m.renk).toBe("#C0392B"); expect(m.altBilgi).toContain("Örnek Cad."); expect(m.logo).toMatch(/^data:image\/png;base64,/);
    // yetki ve firma kapsamı
    expect((await rpc(goruntuleyici, "marka:kaydet", fA, { renk: "#000000" })).durum).toBe(403);
    expect((await rpc(goruntuleyici, "marka:getir", fB)).json.hata).toBe("firma-izni-yok");
    expect((await rpc(goruntuleyici, "marka:getir", fA)).durum).toBe(200);
    // sahte uzantı/imza: PNG adı ama içerik metin → yükleme reddedilir
    expect((await yukleLogo(admin, Buffer.from("bu bir resim degil"))).status).toBeGreaterThanOrEqual(400);
    // denetim izinde logo baytı yok
    const iz = await sql("SELECT yeni::text t FROM denetim_izi WHERE tablo='firma_marka' ORDER BY id");
    expect(iz.length).toBe(2);
    expect(iz[1].t).toContain("png, ");
    expect(iz.map((r: any) => r.t).join("")).not.toContain("uydurma-logo");
    await rpc(admin, "marka:logoSil", fA);
    expect((await rpc(admin, "marka:getir", fA)).json.sonuc.logo).toBeNull();
  });

  it("RAPOR PDF: firma markası Python'a gider; Excel'de toplam yalnız toplamı verilen sütunlarda formül için işaretlenir", async () => {
    const y = await yukleLogo(admin, PNG);
    await rpc(admin, "marka:logoKaydet", fA, `yukleme:${(await y.json()).id}`);
    const tablo = { baslik: "Uydurma Rapor", kolonlar: [{ alan: "ad", baslik: "Ad", tur: "metin" }, { alan: "tutar", baslik: "Tutar", tur: "para" }, { alan: "sicil", baslik: "Sicil", tur: "sayi" }],
      satirlar: [{ ad: "Personel A", tutar: "100.50", sicil: 1 }, { ad: "Personel B", tutar: "20.25", sicil: 2 }], toplam: { ad: "TOPLAM", tutar: "120.75" }, uyarilar: [] };
    cagrilar.length = 0;
    const r = await rpc(admin, "rapor:pdf", fA, tablo);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    const c = cagrilar.find((x) => x.yontem === "cikti.pdf")!;
    expect(c.arg.belge.marka).toMatchObject({ renk: "#C0392B" });
    expect(c.arg.belge.marka.logoYolu).toMatch(/logo\.png$/);
    expect(c.arg.belge.bolumler[0]).toMatchObject({ toplam: true, toplamKolonlari: [1] });
    expect(c.arg.belge.bolumler[0].satirlar.length).toBe(2);       // toplam satırı Python'da (SUM) üretilir
    cagrilar.length = 0;
    await rpc(admin, "rapor:excel", fA, tablo);
    expect(cagrilar.find((x) => x.yontem === "cikti.xlsx")!.arg.belge.marka).toBeNull();
    // markasız firma (B) PDF'e marka eklemez
    cagrilar.length = 0;
    await rpc(admin, "rapor:pdf", fB, tablo);
    expect(cagrilar.find((x) => x.yontem === "cikti.pdf")!.arg.belge.marka).toBeNull();
  });
});
