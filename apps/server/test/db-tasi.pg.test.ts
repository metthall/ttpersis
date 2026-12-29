// "Eski sistemin yedeğini al" (db-tasi.mjs al / geri): yalnız UYDURMA geçici veritabanlarıyla (gerçek PostgreSQL ve TT_DB_ADMIN_USER gerekir).
// Kaynak bir göç geride kurulur: canlıdaki gerçek durum da budur (dosya şema 73, program 74).
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonDosyalari, migrasyonUygula, pgYapilandirmasi, MIGRASYON_KLASORU, type Havuz } from "@bordro/db-pg";

envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
const YONETICI = process.env.TT_DB_ADMIN_USER;
const BETIK = fileURLToPath(new URL("../scripts/db-tasi.mjs", import.meta.url));

describe.skipIf(!process.env.TT_DB_PASSWORD || !YONETICI)("db-tasi al / geri — geçici uydurma veritabanları", () => {
  const kok = mkdtempSync(join(tmpdir(), "bordro-tasi-"));
  const damga = Date.now().toString(36);
  const eskiSistem = `tst_eski_sistem_${damga}`, canli = `tst_canli_${damga}`;
  const paket = join(kok, "paket"), sonSurum = migrasyonDosyalari().at(-1)!.surum;
  let yonetim: Havuz;
  const cfg = () => pgYapilandirmasi();
  const sorgu = async (db: string, sql: string, p: unknown[] = []) => { const h = havuzOlustur({ ...cfg(), database: db, max: 1 }); try { return (await h.query(sql, p)).rows; } finally { await h.end(); } };
  const dbler = async () => (await yonetim.query("SELECT datname FROM pg_database WHERE datname LIKE $1 ORDER BY 1", [`tst\\_%${damga}%`])).rows.map((r) => r.datname as string);
  const calistir = (args: string[], ek: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [BETIK, ...args, "--evet", "--sunucu-yok"], { encoding: "utf8", env: {
      ...process.env, TT_DB_NAME: canli, TT_DB_ADMIN_USER: YONETICI!, TT_DB_ADMIN_PASSWORD: process.env.TT_DB_ADMIN_PASSWORD ?? "", TT_BACKUP_DIR: join(kok, "yedek"), TT_DB_TASI_AYAR: join(kok, "ayar.json"), ...ek } });
    return { kod: r.status, cikti: `${r.stdout}\n${r.stderr}` };
  };
  const hesap = (db: string, ad: string, ozet: string) => sorgu(db, "INSERT INTO kullanici (kullanici_adi, ad_soyad, parola_ozeti, rol_kod, tum_firmalar) VALUES ($1, 'Personel A', $2, 'YONETICI', TRUE)", [ad, ozet]);
  const hesaplar = (db: string) => sorgu(db, "SELECT id, kullanici_adi, parola_ozeti, aktif FROM kullanici ORDER BY id");
  const paketle = () => { rmSync(paket, { recursive: true, force: true }); mkdirSync(paket); const r = calistir(["gonder", `--klasor=${paket}`, `--db=${eskiSistem}`], { TT_DB_TASI_AYAR: join(kok, "gonder.json") }); expect(r.kod, r.cikti).toBe(0); };

  beforeAll(async () => {
    yonetim = havuzOlustur({ ...cfg(), user: YONETICI!, password: process.env.TT_DB_ADMIN_PASSWORD ?? "", database: "postgres", max: 1 });
    await yonetim.query(`CREATE DATABASE "${eskiSistem}" OWNER "${cfg().user}"`);
    const eskiGocler = join(kok, "gocler"); mkdirSync(eskiGocler);
    for (const f of readdirSync(MIGRASYON_KLASORU).filter((x) => /^\d{4}_.*\.sql$/.test(x) && Number(x.slice(0, 4)) < sonSurum)) copyFileSync(join(MIGRASYON_KLASORU, f), join(eskiGocler, f));
    const h = havuzOlustur({ ...cfg(), database: eskiSistem, max: 1 });
    await migrasyonUygula(h, eskiGocler);
    await h.query("INSERT INTO ayar (anahtar, deger) VALUES ('uydurma_a', 'Örnek Firma A.Ş.'), ('backup.time', '03:00')");
    await h.query("INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem) VALUES ('Personel A','firma',1,'EKLE')");
    await h.end();
  }, 180_000);
  beforeEach(async () => {
    for (const d of (await dbler()).filter((x) => x !== eskiSistem)) await yonetim.query(`DROP DATABASE "${d}"`);
    rmSync(join(kok, "ayar.json"), { force: true });
    await yonetim.query(`CREATE DATABASE "${canli}" OWNER "${cfg().user}"`);
    const h = havuzOlustur({ ...cfg(), database: canli, max: 1 }); await migrasyonUygula(h); await h.end();
    await hesap(canli, "admin", "OZET-YENI");
    await sorgu(canli, "INSERT INTO ayar (anahtar, deger) VALUES ('backup.time', '20:00'), ('yeni_sunucu', '1')");
    await sorgu(eskiSistem, "DELETE FROM kullanici");
  }, 180_000);
  afterAll(async () => {
    for (const d of await dbler().catch(() => [])) await yonetim.query(`DROP DATABASE IF EXISTS "${d}"`).catch(() => undefined);
    await yonetim?.end();
    try { rmSync(kok, { recursive: true, force: true }); } catch { /* kilit */ }
  });

  it("al: şemayı günceller, 'yonetici' hesabını 'admin' yapıp buradaki parolayı korur, diğer hesaplara dokunmaz; geri: önceki veriyi yerine koyar", async () => {
    await hesap(eskiSistem, "yonetici", "OZET-ESKI"); await hesap(eskiSistem, "personel.b", "OZET-B");
    const once = await hesaplar(eskiSistem);
    paketle();
    const r = calistir(["al", `--klasor=${paket}`]);
    expect(r.kod, r.cikti).toBe(0);
    expect(r.cikti).toContain("AKTARILDI");
    expect(r.cikti).toContain(`şema ${sonSurum - 1} -> ${sonSurum}`);
    expect(r.cikti).not.toMatch(/OZET-|Örnek Firma/);
    expect(await hesaplar(canli)).toEqual([{ ...once[0], kullanici_adi: "admin", parola_ozeti: "OZET-YENI" }, once[1]]);
    expect(Number((await sorgu(canli, "SELECT max(surum) n FROM sema_surumu"))[0].n)).toBe(sonSurum);
    expect((await sorgu(canli, "SELECT anahtar, deger FROM ayar WHERE anahtar IN ('uydurma_a','backup.time','yeni_sunucu') ORDER BY 1"))).toEqual([{ anahtar: "backup.time", deger: "20:00" }, { anahtar: "uydurma_a", deger: "Örnek Firma A.Ş." }]);
    expect(await hesaplar(eskiSistem)).toEqual(once);   // kaynak değişmedi
    expect(existsSync(join(kok, "yedek", "db-tasi-oncesi"))).toBe(true);

    const g = calistir(["geri"]);
    expect(g.kod, g.cikti).toBe(0);
    expect((await sorgu(canli, "SELECT count(*)::int n FROM ayar WHERE anahtar = 'yeni_sunucu'"))[0].n).toBe(1);
    expect((await dbler()).some((d) => d.startsWith(`${canli}_basarisiz_`))).toBe(true);   // gelen veri silinmedi
    const r2 = calistir(["al", `--klasor=${paket}`]);   // geri alındıktan sonra aynı dosya yeniden alınabilir
    expect(r2.kod, r2.cikti).toBe(0);
  }, 240_000);

  it("gelen veride 'admin' varsa yalnız parolası buradakiyle değişir; hiç yönetici yoksa 'admin' eklenir", async () => {
    await hesap(eskiSistem, "admin", "OZET-ESKI");
    paketle();
    let r = calistir(["al", `--klasor=${paket}`]);
    expect(r.kod, r.cikti).toBe(0);
    expect((await hesaplar(canli)).map((x) => [x.kullanici_adi, x.parola_ozeti])).toEqual([["admin", "OZET-YENI"]]);
    await sorgu(eskiSistem, "UPDATE kullanici SET kullanici_adi = 'personel.c'");
    paketle(); rmSync(join(kok, "ayar.json"));
    r = calistir(["al", `--klasor=${paket}`]);
    expect(r.kod, r.cikti).toBe(0);
    expect((await hesaplar(canli)).map((x) => [x.kullanici_adi, x.parola_ozeti])).toEqual([["personel.c", "OZET-ESKI"], ["admin", "OZET-YENI"]]);
  }, 240_000);

  it("iki yönetici adı birden varsa, dosya bozuksa ya da göç dosyası değişmişse durur; mevcut veri aynen kalır", async () => {
    await hesap(eskiSistem, "admin", "X"); await hesap(eskiSistem, "yonetici", "Y");
    paketle();
    const once = await dbler();
    let r = calistir(["al", `--klasor=${paket}`]);
    expect(r.kod, r.cikti).toBe(2);
    expect(r.cikti).toContain("hem 'admin' hem 'yonetici'");
    expect(await dbler()).toEqual(once);

    await sorgu(eskiSistem, "UPDATE sema_surumu SET saglama = 'x' || saglama WHERE surum = 1");
    paketle();
    r = calistir(["al", `--klasor=${paket}`]);
    await sorgu(eskiSistem, "UPDATE sema_surumu SET saglama = substr(saglama, 2) WHERE surum = 1");
    expect(r.kod, r.cikti).toBe(2);
    expect(r.cikti).toContain("sürümüne getirilemedi");
    expect(await dbler()).toEqual(once);

    const dosya = join(paket, "ttpersis_dump_org.dump");
    writeFileSync(dosya, readFileSync(dosya).subarray(0, -10));
    r = calistir(["al", `--klasor=${paket}`]);
    expect(r.kod, r.cikti).toBe(2);
    expect(r.cikti).toContain("boyutu künyedekiyle uyuşmuyor");
    expect(await dbler()).toEqual(once);
    expect((await hesaplar(canli)).map((x) => x.parola_ozeti)).toEqual(["OZET-YENI"]);
  }, 240_000);
});
