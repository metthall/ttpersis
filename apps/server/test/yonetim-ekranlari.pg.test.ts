import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { yedekAyari } from "../src/calisma-ayari.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471", YEDEK_PAROLA = "uydurma-yedek-parolasi-1";
const UCLAR = ["/api/sunucu-ayarlari", "/api/isler", "/api/moduller", "/api/baglantilar", "/api/cihazlar"];

describe.skipIf(!process.env.TT_DB_PASSWORD)("Yönetim sayfası > Ayarlar, İşler, Modüller, Bağlantılar — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", klasor: string;
  const sema = `t_yek_${Date.now().toString(36)}`;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null, metin: m };
  }
  const giris = async (ad: string, eski: string) => {
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: eski });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec as string;
  };

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "yonetim-ekran-"));
    vi.stubEnv("TT_CHATGPT_KLASOR", join(klasor, "chatgpt"));
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR, ai: null });
    durdur = () => s.durdur();
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    admin = await giris("admin", (await ilkYoneticiOlustur(havuz, AYAR))!.parola);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "gor.untule", adSoyad: "Personel A", rol: "GORUNTULEYICI", firmalar: [], tumFirmalar: true });
    goruntuleyici = await giris("gor.untule", o.json.geciciParola);
    vi.stubEnv("TT_BACKUP_DIR", klasor); vi.stubEnv("TT_BACKUP_PASSWORD", YEDEK_PAROLA); vi.stubEnv("TT_YEDEK_ZAMANLAYICI", ""); vi.stubEnv("TT_YEDEK_SAATLER", ""); vi.stubEnv("TT_YEDEK_SAKLA", "");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    rmSync(klasor, { recursive: true, force: true });
  });

  it("yalnız yönetici oturumu; parola, anahtar ve klasör yolu hiçbir yanıtta yok", async () => {
    await havuz.query("INSERT INTO google_baglanti (id, client_id, client_secret_sifreli, access_token_sifreli, refresh_token_sifreli, durum, son_hata) VALUES (1, 'SIR-kimlik', 'SIR-anahtar', 'SIR-belirtec', 'SIR-yenileme', 'HATA', 'Yetki reddedildi C:\\SIR\\x') ON CONFLICT (id) DO UPDATE SET client_secret_sifreli = 'SIR-anahtar', durum = 'HATA', son_hata = 'Yetki reddedildi C:\\SIR\\x'");
    writeFileSync(join(klasor, "drive-durum.json"), JSON.stringify({ tamam: false, zaman: new Date().toISOString(), sonBasari: null, adet: 0, hedef: "G:\\SIR", hata: "Ulaşılamadı: G:\\SIR\\y" }));
    for (const u of UCLAR) {
      expect((await http("GET", u)).durum, u).toBe(401);
      expect((await http("GET", u, goruntuleyici)).durum, u).toBe(403);
      const r = await http("GET", u, admin);
      expect(r.durum, r.metin).toBe(200);
      for (const g of ["SIR", YEDEK_PAROLA, process.env.TT_DB_PASSWORD!, JSON.stringify(klasor).slice(1, -1)]) expect(r.metin, u).not.toContain(g);
    }
    expect((await http("PUT", UCLAR[0]!, goruntuleyici, { "backup.time": "10:00" })).durum).toBe(403);
    const b = (await http("GET", "/api/baglantilar", admin)).json.liste;
    expect(b.map((x: { kod: string; durum: string }) => [x.kod, x.durum])).toEqual([["drive", "hata"], ["google", "hata"], ["api", "kapali"], ["ai", "kapali"]]);
  });

  it("yedek ayarı değişir, denetim izine yazılır, kaldırılınca varsayılana döner", async () => {
    const r = await http("PUT", "/api/sunucu-ayarlari", admin, { "backup.time": "21:30", "backup.keep_local_days": 30 });
    expect(r.durum, r.metin).toBe(200);
    expect(r.json.yedek).toMatchObject({ "backup.time": { deger: "21:30", kaynak: "sayfa", temel: "20:00" }, "backup.keep_local_days": { deger: 30 }, "backup.catchup_hours": { deger: 12, kaynak: "varsayilan" } });
    expect((await yedekAyari(havuz)).saatler).toEqual([{ saat: 21, dk: 30 }]);
    expect((await http("GET", "/api/sunucu-durum", admin)).json.yedek.saatler).toEqual(["21:30"]);
    const iz = async () => (await havuz.query("SELECT kullanici, eski, yeni FROM denetim_izi WHERE olay = 'SUNUCU_AYARI_DEGISTI' ORDER BY id")).rows;
    expect(await iz()).toEqual([{ kullanici: "admin", eski: { "backup.time": null, "backup.keep_local_days": null }, yeni: { "backup.time": "21:30", "backup.keep_local_days": "30" } }]);
    await http("PUT", "/api/sunucu-ayarlari", admin, { "backup.time": "21:30" }); // aynı değer: iz yazılmaz
    expect(await iz()).toHaveLength(1);
    for (const g of [{ "backup.time": "25:00" }, { "backup.keep_local_days": 1 }, { TT_PORT: 1 }]) expect((await http("PUT", "/api/sunucu-ayarlari", admin, g)).durum, JSON.stringify(g)).toBe(422);
    const d = await http("PUT", "/api/sunucu-ayarlari", admin, { "backup.time": null, "backup.keep_local_days": null, "backup.catchup_hours": null });
    expect(d.json.yedek["backup.time"]).toMatchObject({ deger: "20:00", kaynak: "varsayilan" });
    expect(await iz()).toHaveLength(2);
  });

  it("İşler: yedek durumu, kaynak hatası ve başarısız çıktı", async () => {
    writeFileSync(join(klasor, "yedek-durum.json"), JSON.stringify({ tamam: false, zaman: new Date().toISOString(), hata: "Yedek alınamadı" }));
    const firma = (await havuz.query("INSERT INTO firma (kod, unvan) VALUES ('F1', 'Firma A') RETURNING id")).rows[0].id;
    await havuz.query("INSERT INTO veri_kaynagi (ad, tur, hedef, klasor, siklik_dk, durum, baglanti_hatasi, olusturan) VALUES ('Uydurma kaynak', 'KLASOR', 'excel', 'gelen', 5, 'HATA', 'Klasör yok: C:\\SIR\\gelen', 'admin')");
    await havuz.query("INSERT INTO cikti_isi (kullanici_id, firma_id, tur, bicim, durum, dosya_adi, hata, bitis) SELECT id, $1, 'dokum', 'pdf', 'HATA', 'SIR.pdf', 'Üretilemedi', now() FROM kullanici WHERE kullanici_adi = 'admin'", [firma]);
    const r = await http("GET", "/api/isler", admin);
    expect(r.durum, r.metin).toBe(200);
    expect(r.metin).not.toContain("SIR");
    expect(r.json.zamanli.find((x: { kod: string }) => x.kod === "yedek")).toMatchObject({ durum: "kotu", not: "Yedek alınamadı" });
    expect(r.json.kaynaklar).toMatchObject([{ ad: "Uydurma kaynak", durum: "HATA", hata: "Klasör yok: …" }]);
    expect(r.json.ciktiSayilari).toEqual({ bekleyen: 0, calisan: 0, tamam: 0, hatali: 1 });
    expect(r.json.ciktilar).toMatchObject([{ tur: "dokum", durum: "HATA", kullanici: "admin", hata: "Üretilemedi" }]);
  });

  it("Modüller: parçalar ve modül listesi", async () => {
    const r = (await http("GET", "/api/moduller", admin)).json;
    expect(r.parcalar.map((p: { kod: string }) => p.kod)).toEqual(["yedek", "drive", "kaynak", "api", "asistan", "python", "tarayici"]);
    expect(r.parcalar[0].acik).toBe(true);
    expect(r.moduller.length).toBeGreaterThan(10);
  });
});
