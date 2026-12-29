import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sunucuOlustur } from "../src/sunucu.js";
import { gunlukTemizle } from "../src/rpc/sistem.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471";

describe("sunucu günlüğü temizleme", () => {
  it("parola, belirteç, TC, IBAN, e-posta, IP ve kullanıcı adı silinir; JSON ve düz satırda", () => {
    const j = gunlukTemizle(JSON.stringify({ zaman: "z", seviye: "hata", ileti: "x", kullanici: "ayse", ip: "10.1.2.3", yol: "/api/x?tc=10000000146&ad=Personel", tcNo: "10000000146", parola: "gizli" }));
    for (const gizli of ["ayse", "10.1.2.3", "10000000146", "gizli", "Personel"]) expect(j).not.toContain(gizli);
    expect(j).toContain('"seviye":"hata"');
    const d = gunlukTemizle("hata: Bearer abc.def-123 TR330006100519786457841326 a.b@ornek.com 10000000146 parola=Sifre123 10.0.0.9");
    for (const gizli of ["abc.def", "TR3300", "a.b@ornek", "10000000146", "Sifre123", "10.0.0.9"]) expect(d).not.toContain(gizli);
  });
});

describe.skipIf(!process.env.TT_DB_PASSWORD)("sistem kanalları (veri kontrolü, günlük, yedek) — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", hukuk = "";
  const sema = `t_sis_${Date.now().toString(36)}`;
  const yedekKlasor = mkdtempSync(join(tmpdir(), "bordro-sis-"));
  const eskiEnv = { k: process.env.TT_BACKUP_DIR, p: process.env.TT_BACKUP_PASSWORD };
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
  async function kullanici(ad: string, rol: string): Promise<string> {
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: ad, adSoyad: ad, rol, firmalar: [], tumFirmalar: true });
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
    const isci = { cagir: async (y: string) => ({ dosya: "dosya.csv", sayfalar: [{ ad: "maas", basliklar: ["A"], satirlar: [[1]], kesildi: false }], yontem: y }), durdur: () => undefined } as never;
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, isci });
    durdur = async () => { await s.durdur(); };
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    const ilk = await ilkYoneticiOlustur(havuz, AYAR);
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: ilk!.parola });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski: ilk!.parola, yeni: PAROLA });
    admin = (await http("POST", "/api/oturum", undefined, { kullaniciAdi: "yonetici", parola: PAROLA })).json.belirtec;
    goruntuleyici = await kullanici("sis.goruntule", "GORUNTULEYICI");
    hukuk = await kullanici("sis.hukuk", "HUKUK");
  });
  afterAll(async () => {
    process.env.TT_BACKUP_DIR = eskiEnv.k; process.env.TT_BACKUP_PASSWORD = eskiEnv.p;
    if (eskiEnv.k === undefined) delete process.env.TT_BACKUP_DIR;
    if (eskiEnv.p === undefined) delete process.env.TT_BACKUP_PASSWORD;
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    try { rmSync(yedekKlasor, { recursive: true, force: true }); } catch { /* kilit */ }
  });

  it("yetkisiz (görüntüleyici) 4 kanalda da 403", async () => {
    for (const k of ["uygulama:veriKontrol", "uygulama:gunluk", "uygulama:yedekler", "uygulama:yedekAl"]) {
      expect((await rpc(goruntuleyici, k)).durum, k).toBe(403);
    }
  });

  it("veri kontrolü: temiz veride tüm kurallar çalışır ve 0 verir; bozuk kayıt yakalanır; örnekler yalnız tablo+id", async () => {
    const t = (await rpc(admin, "uygulama:veriKontrol")).json.sonuc as Array<{ kod: string; adet: number; ornekler: string[] }>;
    expect(t.length).toBeGreaterThan(10);
    expect(t.filter((x) => x.adet > 0), JSON.stringify(t.filter((x) => x.adet > 0))).toEqual([]);
    const f = (await sql("INSERT INTO firma (kod, unvan) VALUES ('KT','Örnek Firma A A.Ş.') RETURNING id"))[0].id;
    const sb = (await sql("INSERT INTO sube (firma_id, kod, ad, sgk_sicil_no) VALUES ($1,'01','Merkez','1') RETURNING id", [f]))[0].id;
    await sql("INSERT INTO personel (firma_id, sube_id, ad, soyad, ise_giris, isten_cikis, ucret_kurus, tc_kimlik_no) VALUES ($1,$2,'Personel','A','2026-03-10','2026-03-01',3303000,'10000000146')", [f, sb]);
    const t2 = (await rpc(admin, "uygulama:veriKontrol")).json.sonuc as Array<{ kod: string; adet: number; ornekler: string[] }>;
    const tarih = t2.find((x) => x.kod === "personel-tarih")!;
    expect(tarih.adet).toBe(1);
    expect(tarih.ornekler[0]).toMatch(/^personel #\d+$/);
    expect(JSON.stringify(t2)).not.toContain("10000000146");
    expect(t2.some((x) => x.ornekler.includes("Bu kural çalıştırılamadı (şema farkı olabilir)"))).toBe(false);
  });

  it("günlük: dosya yoksa açık mesaj, sınır dışı satır sayısı 422; görüntüleme denetim izine yazılır", async () => {
    const g = await rpc(admin, "uygulama:gunluk", 100);
    expect(g.durum, JSON.stringify(g.json)).toBe(200);
    expect(Array.isArray(g.json.sonuc.satirlar)).toBe(true);
    expect((await rpc(admin, "uygulama:gunluk", 99999)).durum).toBe(422);
    expect(Number((await sql("SELECT count(*)::int n FROM denetim_izi WHERE olay='SUNUCU_GUNLUGU_GORULDU'"))[0].n)).toBeGreaterThan(0);
  });

  it("Maaş Çalışmaları tablo okuma: yükleme (amaç tablo) → python:tabloOku/excelOzet gerçek dosya adını döner; yetkisiz 403; yükleme kimliği şart", async () => {
    const icerik = Buffer.from("A;B\n1;2\n");
    const yukle = (b: string) => fetch(`${taban}/api/yukle?amac=tablo&ad=${encodeURIComponent("Örnek Maaş.csv")}`, { method: "POST", headers: { authorization: `Bearer ${b}`, "content-length": String(icerik.length) }, body: icerik });
    expect((await yukle(hukuk)).status).toBe(403);
    const y = await yukle(admin);
    expect(y.status).toBe(201);
    const yol = `yukleme:${(await y.json()).id}`;
    const t = await rpc(admin, "python:tabloOku", yol);
    expect(t.durum, JSON.stringify(t.json)).toBe(200);
    expect(t.json.sonuc.dosya).toBe("Örnek Maaş.csv");
    expect((await rpc(admin, "python:excelOzet", yol)).json.sonuc.dosya).toBe("Örnek Maaş.csv");
    expect((await rpc(admin, "python:tabloOku", "C:/Windows/win.ini")).durum).toBe(422); // yerel yol kabul edilmez
    expect((await rpc(hukuk, "python:tabloOku", yol)).durum).toBe(403);
  });

  it("yedek: ayarlı değilse 503 ve boş liste; ayarlıysa yedek alınır, listelenir, denetim izine yazılır (dosya adı dışında yol dönmez)", async () => {
    delete process.env.TT_BACKUP_DIR; delete process.env.TT_BACKUP_PASSWORD;
    expect((await rpc(admin, "uygulama:yedekler")).json.sonuc).toEqual([]);
    expect((await rpc(admin, "uygulama:yedekAl")).durum).toBe(503);
    if (!process.env.TT_PG_BIN && process.platform === "win32") return; // pg_dump bulunamıyorsa gerçek yedek denenmez
    process.env.TT_BACKUP_DIR = yedekKlasor; process.env.TT_BACKUP_PASSWORD = "test-yedek-parolasi-uydurma-1";
    const y = await rpc(admin, "uygulama:yedekAl");
    expect(y.durum, JSON.stringify(y.json)).toBe(200);
    expect(y.json.sonuc.dosya).toMatch(/^hrstudio-\d{8}-\d{6}\.hryedek$/);
    const l = (await rpc(admin, "uygulama:yedekler")).json.sonuc as Array<{ dosya: string }>;
    expect(l.map((x) => x.dosya)).toContain(y.json.sonuc.dosya);
    expect(Number((await sql("SELECT count(*)::int n FROM denetim_izi WHERE olay='YEDEK_ALINDI'"))[0].n)).toBe(1);
  }, 120_000);
});
