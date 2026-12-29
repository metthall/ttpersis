// "Eski sistemin yedeğini al" (db-tasi.mjs al / geri): yalnız UYDURMA geçici veritabanlarıyla (gerçek PostgreSQL ve TT_DB_ADMIN_USER gerekir).
// Kaynak şema 73'te kurulur: gerçek yedek dosyası da 73'tedir, program daha ileridedir.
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
  const KAYNAK_SURUM = 73;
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
    for (const f of readdirSync(MIGRASYON_KLASORU).filter((x) => /^\d{4}_.*\.sql$/.test(x) && Number(x.slice(0, 4)) <= KAYNAK_SURUM)) copyFileSync(join(MIGRASYON_KLASORU, f), join(eskiGocler, f));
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
    for (const t of ["maas_calisma", "yukleme", "calisma_alani", "kullanici"]) await sorgu(eskiSistem, `DELETE FROM ${t}`);
  }, 180_000);
  afterAll(async () => {
    for (const d of await dbler().catch(() => [])) await yonetim.query(`DROP DATABASE IF EXISTS "${d}"`).catch(() => undefined);
    await yonetim?.end();
    try { rmSync(kok, { recursive: true, force: true }); } catch { /* kilit */ }
  });

  const alArg = () => ["al", "--yalniz-admin", `--klasor=${paket}`];
  const idler = async (db: string) => Object.fromEntries((await hesaplar(db)).map((x) => [x.kullanici_adi, Number(x.id)]));

  it("al --yalniz-admin: dosyadaki hesaplar gelmez, onlara bağlı iş kayıtları admin'e geçer, bu sunucunun ayarları kalır; geri: önceki veriyi koyar", async () => {
    for (const [ad, o] of [["yonetici", "OZET-ESKI"], ["admin", "OZET-ESKI2"], ["personel.b", "OZET-B"]] as const) await hesap(eskiSistem, ad, o);
    const e = await idler(eskiSistem);
    await sorgu(eskiSistem, "INSERT INTO maas_calisma (kullanici_id, icerik, boyut) VALUES ($1, '{\"alanlar\":[{\"id\":\"a\"}]}', 1), ($2, '{\"alanlar\":[{\"id\":\"b\"},{\"id\":\"c\"}]}', 1)", [e.yonetici, e["personel.b"]]);
    const alan = (await sorgu(eskiSistem, "INSERT INTO calisma_alani (tur, ad, sahip_id) VALUES ('EKIP', 'Uydurma alan', $1) RETURNING id", [e["personel.b"]]))[0].id;
    await sorgu(eskiSistem, "INSERT INTO calisma_alani_uye (alan_id, kullanici_id, yetki) VALUES ($1, $2, 'GORUNTULE'), ($1, $3, 'DUZENLE')", [alan, e.yonetici, e["personel.b"]]);
    await sorgu(eskiSistem, "INSERT INTO calisma_gorev (alan_id, baslik, atanan_id, olusturan_id) VALUES ($1, 'Uydurma görev', $2, $3)", [alan, e.yonetici, e["personel.b"]]);
    await sorgu(eskiSistem, "INSERT INTO oturum (belirtec_ozeti, csrf, kullanici_id, bitis) VALUES ('uydurma' || random(), 'x', $1, now())", [e["personel.b"]]);
    await sorgu(eskiSistem, "INSERT INTO ayar (anahtar, deger) VALUES ('api.acik', '1') ON CONFLICT DO NOTHING");
    await sorgu(canli, "INSERT INTO ayar (anahtar, deger) VALUES ('access.device_approval', '1')");
    const cihazVar = (await sorgu(canli, "SELECT to_regclass('cihaz') IS NOT NULL v"))[0].v;
    if (cihazVar) await sorgu(canli, "INSERT INTO cihaz (ad, anahtar_ozeti, durum) VALUES ('Uydurma PC', 'uydurma-ozet', 'ONAYLI')");
    const once = await hesaplar(eskiSistem);
    paketle();
    const r = calistir(alArg());
    expect(r.kod, r.cikti).toBe(0);
    expect(r.cikti).toContain(`şema ${KAYNAK_SURUM} -> ${sonSurum}`);
    expect(r.cikti).toContain("dosyadaki 3 hesap alınmadı");
    expect(r.cikti).not.toMatch(/OZET-|Örnek Firma/);
    expect((await hesaplar(canli)).map((x) => [x.kullanici_adi, x.parola_ozeti, x.aktif])).toEqual([["admin", "OZET-YENI", true]]);
    const id = (await idler(canli)).admin;
    expect(await sorgu(canli, "SELECT sahip_id::int s FROM calisma_alani")).toEqual([{ s: id }]);
    expect(await sorgu(canli, "SELECT kullanici_id::int k, yetki FROM calisma_alani_uye")).toEqual([{ k: id, yetki: "DUZENLE" }]);
    expect(await sorgu(canli, "SELECT atanan_id::int a, olusturan_id::int o FROM calisma_gorev")).toEqual([{ a: id, o: id }]);
    const m = await sorgu(canli, "SELECT kullanici_id::int k, icerik FROM maas_calisma");
    expect([m.length, m[0].k, JSON.parse(m[0].icerik).alanlar.map((x: { id: string }) => x.id).sort()]).toEqual([1, id, ["a", "b", "c"]]);
    expect((await sorgu(canli, "SELECT count(*)::int n FROM oturum"))[0].n).toBe(0);
    expect((await sorgu(canli, "SELECT kullanici FROM denetim_izi ORDER BY id"))[0].kullanici).toBe("Personel A");   // eski izler olduğu gibi
    expect(Number((await sorgu(canli, "SELECT max(surum) n FROM sema_surumu"))[0].n)).toBe(sonSurum);
    expect(await sorgu(canli, "SELECT anahtar, deger FROM ayar WHERE anahtar ~ '^(uydurma_a|backup|yeni_sunucu|api|access)' ORDER BY 1"))
      .toEqual([{ anahtar: "access.device_approval", deger: "1" }, { anahtar: "backup.time", deger: "20:00" }, { anahtar: "uydurma_a", deger: "Örnek Firma A.Ş." }]);
    if (cihazVar) {
      expect(await sorgu(canli, "SELECT ad, durum FROM cihaz")).toEqual([{ ad: "Uydurma PC", durum: "ONAYLI" }]);
      await sorgu(canli, "INSERT INTO cihaz (ad, anahtar_ozeti) VALUES ('Uydurma PC 2', 'uydurma-ozet-2')");   // sıra numarası çakışmaz
    }
    expect(await hesaplar(eskiSistem)).toEqual(once);   // kaynak değişmedi
    expect(existsSync(join(kok, "yedek", "db-tasi-oncesi"))).toBe(true);

    const g = calistir(["geri"]);
    expect(g.kod, g.cikti).toBe(0);
    expect((await sorgu(canli, "SELECT count(*)::int n FROM ayar WHERE anahtar = 'yeni_sunucu'"))[0].n).toBe(1);
    expect((await dbler()).some((d) => d.startsWith(`${canli}_basarisiz_`))).toBe(true);   // gelen veri silinmedi
    const r2 = calistir(alArg());   // geri alındıktan sonra aynı dosya yeniden alınabilir
    expect(r2.kod, r2.cikti).toBe(0);
  }, 240_000);

  it("seçenek verilmezse (ev ⇄ şirket taşıması) hesaplar dosyadaki gibi gelir", async () => {
    await hesap(eskiSistem, "personel.b", "OZET-B");
    paketle();
    const r = calistir(["al", `--klasor=${paket}`]);
    expect(r.kod, r.cikti).toBe(0);
    expect((await hesaplar(canli)).map((x) => [x.kullanici_adi, x.parola_ozeti])).toEqual([["personel.b", "OZET-B"]]);
  }, 240_000);

  it("burada admin yoksa, dosya bozuksa ya da göç dosyası değişmişse durur; mevcut veri aynen kalır", async () => {
    await hesap(eskiSistem, "yonetici", "Y");
    paketle();
    const once = await dbler();
    await sorgu(canli, "UPDATE kullanici SET aktif = FALSE");
    let r = calistir(alArg());
    await sorgu(canli, "UPDATE kullanici SET aktif = TRUE");
    expect(r.kod, r.cikti).toBe(2);
    expect(r.cikti).toContain("açık bir 'admin' hesabı yok");
    expect(await dbler()).toEqual(once);

    await sorgu(eskiSistem, "UPDATE sema_surumu SET saglama = 'x' || saglama WHERE surum = 1");
    paketle();
    r = calistir(alArg());
    await sorgu(eskiSistem, "UPDATE sema_surumu SET saglama = substr(saglama, 2) WHERE surum = 1");
    expect(r.kod, r.cikti).toBe(2);
    expect(r.cikti).toContain("sürümüne getirilemedi");
    expect(await dbler()).toEqual(once);

    const dosya = join(paket, "ttpersis_dump_org.dump");
    writeFileSync(dosya, readFileSync(dosya).subarray(0, -10));
    r = calistir(alArg());
    expect(r.kod, r.cikti).toBe(2);
    expect(r.cikti).toContain("boyutu künyedekiyle uyuşmuyor");
    expect(await dbler()).toEqual(once);
    expect((await hesaplar(canli)).map((x) => x.parola_ozeti)).toEqual(["OZET-YENI"]);
  }, 240_000);
});
