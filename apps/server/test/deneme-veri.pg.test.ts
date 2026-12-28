/** Deneme veritabanı: uydurma veri üretimi, tekrar çalıştırmada korunma, dolu veritabanına yazmama, ad koruması (YALNIZ UYDURMA VERİ). */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { DENEME_PAROLASI, denemeVerisiYukle } from "../src/deneme-veri.js";
import { parolaDogrula } from "../src/parola.js";

envYukle(new URL("../../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

describe.skipIf(!process.env.TT_PG_PASSWORD)("Deneme veritabanı (uydurma veri)", () => {
  let yonetim: Havuz, h: Havuz; const sema = `t_dn_${Date.now().toString(36)}`;
  const n = async (t: string) => Number((await h.query(`SELECT count(*)::int n FROM ${t}`)).rows[0].n);
  beforeAll(async () => {
    yonetim = havuzOlustur(pgYapilandirmasi()); await yonetim.query(`CREATE SCHEMA ${sema}`);
    h = havuzOlustur(pgYapilandirmasi(), { sema }); await migrasyonUygula(h);
  });
  afterAll(async () => { await h.end(); await yonetim.query(`DROP SCHEMA ${sema} CASCADE`); await yonetim.end(); });

  it("zengin uydurma veri yüklenir: firma/lokasyon/personel/bordro/izin/avans/icra/çıkış/PDKS/kart/kullanıcı; gerçek görünümlü kişisel veri yok", async () => {
    await denemeVerisiYukle(h);
    expect(await n("firma")).toBe(3);
    expect(await n("lokasyon")).toBeGreaterThanOrEqual(8);
    expect(await n("personel")).toBe(60);
    expect(await n("bordro_satiri")).toBeGreaterThan(500);
    expect((await h.query("SELECT durum, count(*)::int n FROM bordro_donemi GROUP BY 1 ORDER BY 1")).rows.map((r) => `${r.durum}:${r.n}`)).toEqual(["KİLİTLİ:44", "TASLAK:4"]);
    expect(await n("personel_izni")).toBeGreaterThan(5); expect(await n("avans")).toBeGreaterThan(2); expect(await n("icra_dosyasi")).toBe(2);
    expect(await n("cikis_kaydi")).toBe(2); expect(await n("pdks_basim")).toBeGreaterThan(200); expect(await n("multinet_kart")).toBeGreaterThan(20);
    // Kişisel veri uydurma: tüm adlar "Deneme", e-postalar .invalid, kartlar 9999…, IBAN TR00…
    expect((await h.query("SELECT DISTINCT ad FROM personel")).rows.map((r) => r.ad)).toEqual(["Deneme"]);
    expect((await h.query("SELECT count(*)::int n FROM personel WHERE eposta NOT LIKE '%@ornek.invalid' OR iban NOT LIKE 'TR00%'")).rows[0].n).toBe(0);
    expect((await h.query("SELECT count(*)::int n FROM multinet_kart WHERE kart_no NOT LIKE '9999%'")).rows[0].n).toBe(0);
    // Örnek kullanıcılar: her hazır rol için; parola doğrulanır; firma görüntüleyici tek firmaya bağlı
    const roller = (await h.query("SELECT count(*)::int n FROM rol")).rows[0].n;
    expect(await n("kullanici")).toBe(roller);
    const y = (await h.query("SELECT parola_ozeti, parola_degistirmeli FROM kullanici WHERE kullanici_adi = 'deneme.yonetici'")).rows[0];
    expect(await parolaDogrula(DENEME_PAROLASI, y.parola_ozeti)).toBe(true); expect(y.parola_degistirmeli).toBe(false);
    expect((await h.query("SELECT count(*)::int n FROM kullanici_firma kf JOIN kullanici k ON k.id = kf.kullanici_id WHERE k.rol_kod = 'FIRMA_GORUNTULEYICI'")).rows[0].n).toBe(1);
  }, 120_000);

  it("ikinci çalıştırmada veri korunur (tekrar yüklenmez, kayıt sayıları aynı)", async () => {
    const once = [await n("personel"), await n("bordro_satiri"), await n("kullanici")];
    await denemeVerisiYukle(h);
    expect([await n("personel"), await n("bordro_satiri"), await n("kullanici")]).toEqual(once);
  });

  it("işaretsiz ama personeli olan veritabanına yazmaz", async () => {
    await h.query("DELETE FROM ayar WHERE anahtar = 'deneme.tohum'");
    await expect(denemeVerisiYukle(h)).rejects.toThrow(/zaten personel var/);
    expect(await n("personel")).toBe(60);
  });
});

describe("deneme-baslat: ad koruması", () => {
  const betik = fileURLToPath(new URL("../scripts/deneme-baslat.mjs", import.meta.url));
  for (const ad of ["hrstudio", "hrstudio_dev", "hrstudio_ev", "postgres", "hrstudio_deneme_x", "canli"]) {
    it(`"${ad}" adı reddedilir (veritabanına hiç bağlanılmaz)`, () => {
      const r = spawnSync(process.execPath, [betik], { env: { ...process.env, TT_DENEME_DB: ad, TT_PG_PASSWORD: "x", TT_PG_USER: "x" }, encoding: "utf8", timeout: 20_000 });
      expect(r.status).toBe(2);
      expect(`${r.stdout}${r.stderr}`).toMatch(/Güvenlik|\.env\.local/);   // .env.local yoksa önkoşul iletisi
    });
  }
});
