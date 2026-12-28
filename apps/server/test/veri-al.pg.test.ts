// "Veri al" aracı (scripts/veri-al.mjs): YALNIZ UYDURMA veriyle, geçici veritabanlarında. .env.local'e dokunmaz (TT_ENV_YOLU geçici dosya).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Veritabani, bordroGetir as sqliteGetir, ekle as sqliteEkle, puantajKaydet as sqlitePuantaj, type PuantajGirdi } from "@bordro/db";
import { envYukle, havuzOlustur, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";
import { uydurmaTc } from "../src/tasima/tasima.js";
const KAYIT = fileURLToPath(new URL("../../../kayit", import.meta.url));

envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
const YONETICI = process.env.TT_PG_YONETICI_USER;
const BETIK = fileURLToPath(new URL("../scripts/veri-al.mjs", import.meta.url));
const sha = (y: string) => createHash("sha256").update(readFileSync(y)).digest("hex");

describe.skipIf(!process.env.TT_PG_PASSWORD || !YONETICI)("veri-al — geçici uydurma veritabanları", () => {
  const kok = mkdtempSync(join(tmpdir(), "bordro-va-"));
  const son = Date.now().toString(36);
  const canli = `vat_canli_${son}`, yeni = `vat_${son}_gercek`, yeni2 = `vat_${son}_ikinci`, mevcut = `vat_${son}_mevcut`, yeni3 = `vat_${son}_son`;
  const kaynak = join(kok, "bordro kaynak.db");   // boşluklu yol bilerek
  const envDosya = join(kok, "env.local");
  let yonetim: Havuz;
  const cfg = () => pgYapilandirmasi();
  const baglan = (db: string) => havuzOlustur({ ...cfg(), database: db, max: 2 });
  const sorgu = async (db: string, sql: string) => { const h = baglan(db); try { return (await h.query(sql)).rows; } finally { await h.end(); } };
  const ortam = (ek: Record<string, string> = {}) => ({
    ...process.env, TT_PG_DATABASE: canli, TT_PG_BIN: process.env.TT_PG_BIN ?? "", TT_PG_YONETICI_USER: YONETICI!, TT_PG_YONETICI_PASSWORD: process.env.TT_PG_YONETICI_PASSWORD ?? "",
    TT_YEDEK_PAROLA: "uydurma-yedek-parolasi-001", TT_YEDEK_KLASOR: join(kok, "yedek"), TT_ENV_YOLU: envDosya, TT_YUKSELTME_YOK: "1", ...ek,
  });
  const calistir = (args: string[], ek: Record<string, string> = {}) => spawnSync(process.execPath, [BETIK, ...args], { env: ortam(ek), encoding: "utf8", timeout: 240_000 });
  const cikti = (r: { stdout: string; stderr: string }) => `${r.stdout}\n${r.stderr}`;

  beforeAll(async () => {
    yonetim = havuzOlustur({ ...cfg(), user: YONETICI!, password: process.env.TT_PG_YONETICI_PASSWORD ?? "", database: "postgres", max: 1 });
    await yonetim.query(`CREATE DATABASE "${canli}" OWNER "${cfg().user}"`);
    writeFileSync(envDosya, `TT_PG_DATABASE=${canli}\nTT_DIGER=korunmali\n`);
    const vt = new Veritabani(kaynak, { kullanici: "yonetici" });
    vt.migrasyonUygula();
    const f = sqliteEkle(vt, "firma", { kod: "VA", unvan: "Uydurma Ticaret Ltd" });
    const s = sqliteEkle(vt, "sube", { firma_id: f, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
    const idler = [0, 1].map((i) => sqliteEkle(vt, "personel", { firma_id: f, sube_id: s, ad: `Personel ${i}`, soyad: "Uydurma", ise_giris: "2026-01-01", ucret_kurus: 4000000 + i * 100000, tc_kimlik_no: uydurmaTc(79000000 + i) }));
    const pt = (): PuantajGirdi => ({ primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} });
    sqlitePuantaj(vt, f, 2026, 1, idler.map((id) => ({ personelId: id, puantaj: pt() })));
    sqliteGetir(vt, f, 2026, 1);
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    vt.kapat();
  });
  afterAll(async () => {
    for (const d of [yeni, yeni2, yeni3, mevcut, `${yeni}_prova`, canli]) await yonetim.query(`DROP DATABASE IF EXISTS "${d}" WITH (FORCE)`).catch(() => undefined);
    await yonetim?.end();
    try { rmSync(kok, { recursive: true, force: true }); } catch { /* kilit */ }
  });

  it("REDDEDİLENLER: SQLite olmayan dosya, programın kullandığı ad, _dev/_ev adları, olmayan dosya — hiçbir veritabanı oluşmaz", async () => {
    const yalan = join(kok, "yalan.db"); writeFileSync(yalan, "bu bir sqlite degil bu bir sqlite degil");
    expect(cikti(calistir([yalan, `--db=${yeni}`, "--evet"]))).toMatch(/SQLite\) değil/);
    expect(cikti(calistir([join(kok, "yok.db"), `--db=${yeni}`, "--evet"]))).toMatch(/Dosya bulunamadı/);
    expect(cikti(calistir([kaynak, `--db=${canli}`, "--evet"]))).toMatch(/programın kullandığı veritabanı/);
    expect(cikti(calistir([kaynak, `--db=vat_${son}_dev`, "--evet"]))).toMatch(/deneme\/ev/);
    expect((await yonetim.query("SELECT datname FROM pg_database WHERE datname = ANY($1)", [[yeni, `vat_${son}_dev`]])).rows).toEqual([]);
  }, 60_000);

  it("TAŞIMA: yeni veritabanı kurulur, deneme + uygulama geçer, kaynak dosya aynı kalır, ilk yönetici üretilir; eski veritabanı ve .env.local değişmez", async () => {
    const once = sha(kaynak);
    const r = calistir([kaynak, `--db=${yeni}`, "--evet"]);
    expect(r.status, cikti(r)).toBe(0);
    const c = cikti(r);
    expect(c).toMatch(/TAŞIMA TAMAM/); expect(c).toMatch(/BORDRO KARŞILAŞTIRMASI/); expect(c).toMatch(/geçici parola/);
    expect(c).toMatch(/veri-gecis\.cmd/); expect(c).toMatch(/veri-geri-al\.cmd/);
    // İLK YÖNETİCİ PAROLASI yalnız ekranda: günlükte, raporlarda ve .env kopyalarında YOK
    const parola = /geçici parola:\s*(\S+)/.exec(c)?.[1];
    expect(parola && parola.length >= 10).toBe(true);
    const dosyalar = [join(KAYIT, "eve-geri-koy.log"), ...(existsSync(KAYIT) ? readdirSync(KAYIT).filter((f) => f.startsWith("veri-al-")).map((f) => join(KAYIT, f)) : []), envDosya];
    for (const d of dosyalar) if (existsSync(d)) expect(readFileSync(d, "utf8").includes(parola!), d).toBe(false);
    expect(sha(kaynak)).toBe(once);
    expect((await sorgu(yeni, "SELECT (SELECT count(*)::int FROM firma) f, (SELECT count(*)::int FROM personel) p, (SELECT count(*)::int FROM bordro_satiri) b"))[0]).toEqual({ f: 1, p: 2, b: 2 });
    expect((await sorgu(yeni, "SELECT count(*)::int n FROM kullanici"))[0].n).toBe(1);   // yalnız ilk yönetici
    expect((await sorgu(canli, "SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'"))[0].n).toBe(0);   // canlı (boş) değişmedi
    expect(readFileSync(envDosya, "utf8")).toContain(`TT_PG_DATABASE=${canli}`);
    expect(readdirSync(join(kok)).some((f) => f.includes("veri-al"))).toBe(false);
  }, 240_000);

  it("İKİNCİ/SON TAŞIMA: mevcut sunucu veritabanındaki kullanıcı, özel rol/grup ve firma yetkileri VKN/kodla eşleşen firmalara taşınır; eşleşmeyene yetki verilmez ve listelenir; parola özeti aynen, ilk yönetici üretilmez", async () => {
    await yonetim.query(`CREATE DATABASE "${mevcut}" OWNER "${cfg().user}"`);
    const m = baglan(mevcut);
    try {
      const { migrasyonUygula } = await import("@bordro/db-pg");
      await migrasyonUygula(m);
      const f = async (kod: string, vkn: string | null) => (await m.query("INSERT INTO firma (kod, unvan, vergi_no) VALUES ($1,$2,$3) RETURNING id", [kod, `Uydurma ${kod} Ltd`, vkn])).rows[0].id as number;
      const fVa = await f("VA", null), fZz = await f("ZZ", "9999999999"), fVk = await f("VK", "1234567890");
      await m.query("INSERT INTO rol (kod, ad, sistem) VALUES ('OZEL_ROL','Özel rol',false)");
      const g = (await m.query("INSERT INTO izin_grubu (kod, ad, sistem) VALUES ('OZEL_GRUP','Özel grup',false) RETURNING id")).rows[0].id;
      await m.query("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) VALUES ($1,'personel.oku','ver')", [g]);
      await m.query("INSERT INTO rol_grup (rol_kod, grup_id) VALUES ('OZEL_ROL', $1)", [g]);
      const u = async (ad: string, rol: string, tum: boolean) => (await m.query("INSERT INTO kullanici (kullanici_adi, ad_soyad, parola_ozeti, rol_kod, tum_firmalar, parola_degistirmeli) VALUES ($1,$2,$3,$4,$5,FALSE) RETURNING id", [ad, `Kullanıcı ${ad}`, `ozet-${ad}`, rol, tum])).rows[0].id as number;
      const u1 = await u("kullanici1", "OZEL_ROL", false), u2 = await u("kullanici2", "YONETICI", true);
      await m.query("INSERT INTO kullanici_firma (kullanici_id, firma_id) VALUES ($1,$2),($1,$3),($1,$4)", [u1, fVa, fZz, fVk]);
      await m.query("INSERT INTO kullanici_grup (kullanici_id, grup_id) VALUES ($1,$2)", [u1, g]);
      await m.query("INSERT INTO ayar (anahtar, deger) VALUES ('katalog_geri_doldur_alanlar_v1','1')");
      void u2;
    } finally { await m.end(); }
    // hedefte: kaynak SQLite'tan gelen firma 'VA' (kodla eşleşir); 'VK' hedefte VKN'si farklı olarak var → eşleşmez
    const r = calistir([kaynak, `--db=${yeni3}`, `--yetki-kaynak=${mevcut}`, "--evet"]);
    expect(r.status, cikti(r)).toBe(0);
    const c = cikti(r);
    expect(c).toMatch(/2 kullanıcı/); expect(c).not.toMatch(/geçici parola/);
    expect(c).toMatch(/2 firma yeni veritabanında eşleşmedi/); expect(c).toMatch(/ZZ Uydurma ZZ Ltd: 1 kullanıcıda atlandı/); expect(c).toMatch(/VK Uydurma VK Ltd: 1 kullanıcıda atlandı/);
    expect((await sorgu(yeni3, "SELECT kullanici_adi, parola_ozeti, parola_degistirmeli FROM kullanici ORDER BY kullanici_adi"))).toEqual([
      { kullanici_adi: "kullanici1", parola_ozeti: "ozet-kullanici1", parola_degistirmeli: false }, { kullanici_adi: "kullanici2", parola_ozeti: "ozet-kullanici2", parola_degistirmeli: false }]);
    expect((await sorgu(yeni3, "SELECT f.kod FROM kullanici_firma kf JOIN firma f ON f.id = kf.firma_id ORDER BY 1")).map((x) => x.kod)).toEqual(["VA"]);   // yalnız eşleşen firma
    expect((await sorgu(yeni3, "SELECT count(*)::int n FROM rol WHERE kod = 'OZEL_ROL'"))[0].n).toBe(1);
    expect((await sorgu(yeni3, "SELECT count(*)::int n FROM izin_grubu_izin gi JOIN izin_grubu g ON g.id = gi.grup_id WHERE g.kod = 'OZEL_GRUP'"))[0].n).toBe(1);
    expect((await sorgu(yeni3, "SELECT count(*)::int n FROM kullanici_grup"))[0].n).toBe(1);
    expect((await sorgu(yeni3, "SELECT count(*)::int n FROM ayar WHERE anahtar = 'katalog_geri_doldur_alanlar_v1'"))[0].n).toBe(1);
    expect((await sorgu(yeni3, "SELECT count(*)::int n FROM oturum"))[0].n).toBe(0);
    expect(readFileSync(join(KAYIT, "eve-geri-koy.log"), "utf8")).not.toMatch(/Uydurma ZZ Ltd/);   // firma adları günlüğe girmez
  }, 240_000);

  it("AYNI AD İKİNCİ KEZ: veritabanı zaten var → durur, üzerine yazılmaz", async () => {
    const r = calistir([kaynak, `--db=${yeni}`, "--evet"]);
    expect(r.status).not.toBe(0); expect(cikti(r)).toMatch(/zaten var/);
    expect((await sorgu(yeni, "SELECT count(*)::int n FROM personel"))[0].n).toBe(2);
  }, 60_000);

  it("HATA ORTASINDA: bozuk veri → hiçbir şey yazılmaz ve yeni açılan veritabanı kaldırılır", async () => {
    const bozuk = join(kok, "bozuk.db");
    writeFileSync(bozuk, readFileSync(kaynak));
    const vt = new Veritabani(bozuk, { kullanici: "x" });
    vt.db.exec("PRAGMA ignore_check_constraints = ON"); vt.db.exec("UPDATE personel SET ise_giris = 'dün gibi' WHERE id = 2");
    vt.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); vt.kapat();
    const r = calistir([bozuk, `--db=${yeni2}`, "--evet"]);
    expect(r.status).not.toBe(0);
    expect((await yonetim.query("SELECT 1 FROM pg_database WHERE datname = $1", [yeni2])).rows).toEqual([]);
  }, 240_000);

  it("GEÇİŞ: yedek + geri yükleme provası başarılıysa .env.local yalnız TT_PG_DATABASE satırında değişir, kopyası saklanır; geri-al eski haline döndürür", async () => {
    const g = calistir(["gecis", `--db=${yeni}`, "--evet", "--sunucu-yok"]);
    expect(g.status, cikti(g)).toBe(0);
    expect(cikti(g)).toMatch(/GERİ YÜKLEME PROVASI BAŞARILI/);
    expect(readFileSync(envDosya, "utf8")).toBe(`TT_PG_DATABASE=${yeni}\nTT_DIGER=korunmali\n`);
    const kopya = readdirSync(kok).find((f) => f.startsWith("env.local.veri-al-"))!;
    expect(readFileSync(join(kok, kopya), "utf8")).toBe(`TT_PG_DATABASE=${canli}\nTT_DIGER=korunmali\n`);
    expect(existsSync(join(kok, "yedek"))).toBe(true);
    expect((await yonetim.query("SELECT 1 FROM pg_database WHERE datname = $1", [`${yeni}_prova`])).rows).toEqual([]);   // geçici prova veritabanı kalmadı
    const a = calistir(["geri-al", "--evet", "--sunucu-yok"], { TT_PG_DATABASE: yeni });
    expect(a.status, cikti(a)).toBe(0);
    expect(readFileSync(envDosya, "utf8")).toBe(`TT_PG_DATABASE=${canli}\nTT_DIGER=korunmali\n`);
  }, 240_000);

  it("GEÇİŞ yedek ayarı yoksa bağlamaz", () => {
    const g = calistir(["gecis", `--db=${yeni}`, "--evet", "--sunucu-yok"], { TT_YEDEK_PAROLA: "", TT_YEDEK_KLASOR: "" });
    expect(g.status).not.toBe(0); expect(cikti(g)).toMatch(/şifreli yedek alınamadan/);
    expect(readFileSync(envDosya, "utf8")).toContain(`TT_PG_DATABASE=${canli}`);
  }, 60_000);
});
