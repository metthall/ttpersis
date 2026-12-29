import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { izlemeBaslat, olcumGecmisi, olcumYaz } from "../src/izleme.js";
import { ilkYoneticiOlustur, VARSAYILAN_AYAR } from "../src/kimlik-servisi.js";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const AYAR = { ...VARSAYILAN_AYAR, scryptN: 1024, ipLimit: 100000 };
const PAROLA = "Sifre-Deneme-4471", YEDEK_PAROLA = "uydurma-yedek-parolasi";

describe.skipIf(!process.env.TT_DB_PASSWORD)("Yönetim sayfası > Sunucu — gerçek PostgreSQL", () => {
  let yonetim: Havuz, havuz: Havuz, durdur: () => Promise<void>, taban: string, admin = "", goruntuleyici = "", klasor: string;
  const sema = `t_sdr_${Date.now().toString(36)}`;
  async function http(yontem: string, yol: string, bearer?: string, govde?: unknown) {
    const h: Record<string, string> = {};
    if (govde !== undefined) h["content-type"] = "application/json";
    if (bearer) h.authorization = `Bearer ${bearer}`;
    const r = await fetch(`${taban}${yol}`, { method: yontem, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde) });
    const m = await r.text();
    return { durum: r.status, json: m ? JSON.parse(m) : null };
  }
  const giris = async (ad: string, eski: string) => {
    const g = await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: eski });
    await http("POST", "/api/ben/parola", g.json.belirtec, { eski, yeni: PAROLA });
    return (await http("POST", "/api/oturum", undefined, { kullaniciAdi: ad, parola: PAROLA })).json.belirtec as string;
  };

  beforeAll(async () => {
    klasor = mkdtempSync(join(tmpdir(), "sunucu-durum-"));
    const cfg = pgYapilandirmasi();
    yonetim = havuzOlustur(cfg);
    await yonetim.query(`CREATE SCHEMA ${sema}`);
    havuz = havuzOlustur(cfg, { sema });
    await migrasyonUygula(havuz);
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog, ayar: AYAR });
    durdur = () => s.durdur();
    taban = `http://127.0.0.1:${(await s.baslat()).port}`;
    admin = await giris("yonetici", (await ilkYoneticiOlustur(havuz, AYAR))!.parola);
    const o = await http("POST", "/api/kullanicilar", admin, { kullaniciAdi: "gor.untule", adSoyad: "Personel A", rol: "GORUNTULEYICI", firmalar: [], tumFirmalar: true });
    expect(o.durum, JSON.stringify(o.json)).toBe(201);
    goruntuleyici = await giris("gor.untule", o.json.geciciParola);
    vi.stubEnv("TT_BACKUP_DIR", klasor); vi.stubEnv("TT_BACKUP_PASSWORD", YEDEK_PAROLA); vi.stubEnv("TT_YEDEK_ZAMANLAYICI", ""); vi.stubEnv("TT_TLS_CERT", "");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await durdur?.(); await havuz?.end();
    await yonetim?.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim?.end();
    rmSync(klasor, { recursive: true, force: true });
  });

  it("yedek, Drive ve veritabanı durumu döner; klasör yolu ve parola sızmaz", async () => {
    const simdi = new Date().toISOString(), eski = new Date(Date.now() - 72 * 3_600_000).toISOString();
    writeFileSync(join(klasor, "hrstudio-20261229-200000.hryedek"), "x".repeat(2048));
    writeFileSync(join(klasor, "yedek-durum.json"), JSON.stringify({ tamam: true, zaman: simdi, sonBasari: simdi, kopyaVar: false }));
    writeFileSync(join(klasor, "drive-durum.json"), JSON.stringify({ tamam: false, zaman: simdi, sonBasari: eski, sonYedek: "hrstudio-20261226-200000.hryedek", hedef: "G:\\Gizli\\Klasor", adet: 3, hata: "Google Drive klasörüne ulaşılamadı: G:\\Gizli\\Klasor" }));
    const r = await http("GET", "/api/sunucu-durum", admin);
    expect(r.durum, JSON.stringify(r.json)).toBe(200);
    expect(r.json.yedek).toMatchObject({ acik: true, suruyor: false, saatler: ["20:00"], tamam: true, sonBasari: simdi, dosyalar: [{ boyut: 2048 }] });
    expect(r.json.drive).toMatchObject({ acik: true, tamam: false, sonBasari: eski, adet: 3, hata: "Google Drive klasörüne ulaşılamadı: …" });
    expect(r.json.uyarilar).toEqual([expect.stringMatching(/2 gündür Google Drive'a kopyalanmadı/)]);
    expect(r.json.veritabani.sema).toBe(r.json.veritabani.beklenen);
    expect(r.json.veritabani.boyut).toBeGreaterThan(0);
    expect(r.json.disk.bosMb).toBeLessThanOrEqual(r.json.disk.toplamMb);
    const metin = JSON.stringify(r.json);
    for (const gizli of ["Gizli", klasor.split(/[\\/]/).at(-1)!, YEDEK_PAROLA, process.env.TT_DB_PASSWORD!]) expect(metin).not.toContain(gizli);
  });

  it("yalnız yönetici görür; geçersiz aralık reddedilir", async () => {
    expect((await http("GET", "/api/sunucu-durum", goruntuleyici)).durum).toBe(403);
    expect((await http("GET", "/api/sunucu-durum")).durum).toBe(401);
    for (const g of ["2", "abc", "-1", "toString"]) expect((await http("GET", `/api/sunucu-durum?gun=${g}`, admin)).durum, g).toBe(422);
  });

  it("ölçüm yazılır, istekler sayılır; kesinti ve yeniden başlatma ayırt edilir", async () => {
    await havuz.query("DELETE FROM metrics");
    await olcumYaz(havuz); // birikmiş sayaç boşalsın
    await http("GET", "/api/ben", admin); await http("GET", "/api/saglik");
    await new Promise((x) => setTimeout(x, 50));
    await olcumYaz(havuz);
    expect((await havuz.query("SELECT istek, hata FROM metrics ORDER BY zaman DESC LIMIT 1")).rows[0]).toEqual({ istek: 1, hata: 0 }); // sağlık yoklaması sayılmaz

    await havuz.query("DELETE FROM metrics");
    // A süreci: 60–50. dk arası dakikada bir, 10 dk boşluk (aynı süreç), 40–30; B süreci 20. dk'da başlar.
    await havuz.query(`INSERT INTO metrics (zaman, acilis, db_ms, bellek_mb, bos_bellek_mb, istek, yanit_ms)
      SELECT now() - make_interval(mins => m), CASE WHEN m > 25 THEN now() - interval '2 hours' ELSE now() - interval '20 minutes' END, 2, 100, 1000, 1, 10
        FROM generate_series(1, 60) m WHERE m BETWEEN 50 AND 60 OR m BETWEEN 30 AND 40 OR m < 20`);
    const g = await olcumGecmisi(havuz, 1);
    expect(g.kesintiler.map((k) => [k.yenidenBasladi, Math.round((k.bitis.getTime() - k.baslangic.getTime()) / 60_000)])).toEqual([[true, 10], [false, 10]]);
    expect(g.noktalar.reduce((t, n) => t + n.istek, 0)).toBe(41);
    expect(g.noktalar.every((n) => n.yanitMs === 10 && n.dbMs === 2)).toBe(true);
  });

  it("izleme açılışta ölçer ve 30 günden eskileri siler", async () => {
    await havuz.query("INSERT INTO metrics (zaman, acilis, db_ms, bellek_mb, bos_bellek_mb) VALUES (now() - interval '31 days', now(), 1, 1, 1)");
    const z = izlemeBaslat(havuz, sessizLog);
    try {
      await vi.waitFor(async () => {
        const r = (await havuz.query("SELECT count(*) FILTER (WHERE zaman < now() - interval '30 days')::int AS eski, max(zaman) > now() - interval '10 seconds' AS yeni FROM metrics")).rows[0];
        expect(r).toEqual({ eski: 0, yeni: true });
      }, 5000);
    } finally { z.durdur(); }
  });
});
