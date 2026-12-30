// "Eve al / Geri koy" araçları: yalnız UYDURMA geçici veritabanlarıyla (gerçek PostgreSQL gerekir; yönetici yetkisi: TT_DB_ADMIN_USER).
// Sunucu görevi/Görev Zamanlayıcı bu testte KULLANILMAZ (--sunucu-yok); sağlık denetimi deneme kipinde veritabanı sorgusuyla yapılır.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envYukle, havuzOlustur, migrasyonUygula, pgYapilandirmasi, type Havuz } from "@bordro/db-pg";

envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
const YONETICI = process.env.TT_DB_ADMIN_USER;
const AL = fileURLToPath(new URL("../scripts/eve-al.mjs", import.meta.url));
const KOY = fileURLToPath(new URL("../scripts/geri-koy.mjs", import.meta.url));
const PAROLA = "uydurma-paket-parolasi-001";

describe.skipIf(!process.env.TT_DB_PASSWORD || !YONETICI)("eve-al / geri-koy — geçici uydurma veritabanları", () => {
  const kok = mkdtempSync(join(tmpdir(), "bordro-eve-"));
  const son = Date.now().toString(36);
  const canli = `evt_canli_${son}`, ev = `evt_${son}_ev`;
  let yonetim: Havuz;
  const cfg = () => pgYapilandirmasi();
  const baglan = (db: string) => havuzOlustur({ ...cfg(), database: db, max: 2 });
  const hepsi = new Set<string>([canli, ev]);

  const ortam = (ek: Record<string, string> = {}) => ({
    ...process.env, TT_DB_NAME: canli, TT_PG_BIN: process.env.TT_PG_BIN ?? "", TT_DB_ADMIN_USER: YONETICI!, TT_DB_ADMIN_PASSWORD: process.env.TT_DB_ADMIN_PASSWORD ?? "",
    TT_BACKUP_PASSWORD: PAROLA, TT_BACKUP_DIR: join(kok, "yedek"), ...ek,
  });
  const calistir = (betik: string, args: string[], ek: Record<string, string> = {}) => spawnSync(process.execPath, [betik, ...args], { env: ortam(ek), encoding: "utf8" });
  const cikti = (r: { stdout: string; stderr: string }) => `${r.stdout}\n${r.stderr}`;
  const dbler = async () => (await yonetim.query("SELECT datname FROM pg_database WHERE datname LIKE $1", [`evt\\_%${son}%`])).rows.map((r) => r.datname as string);
  const sorgu = async (db: string, sql: string) => { const h = baglan(db); try { return (await h.query(sql)).rows; } finally { await h.end(); } };
  const paketKlasoru = (taban: string) => join(taban, readdirSync(taban).find((d) => d.startsWith("eve-"))!);
  const paketAl = (db: string, ad: string) => {
    const taban = join(kok, ad);
    const evMi = db.endsWith("_ev");
    const r = calistir(AL, [evMi ? "paket-ev" : "paket", `--klasor=${taban}`, "--evet"], evMi ? { TT_EV_DB: db } : { TT_DB_NAME: db });
    expect(r.status, cikti(r)).toBe(0);
    return paketKlasoru(taban);
  };
  const koy = (paket: string, ek: Record<string, string> = {}, ekArg: string[] = []) => calistir(KOY, [paket, "--evet", "--sunucu-yok", ...ekArg], ek);

  beforeAll(async () => {
    yonetim = havuzOlustur({ ...cfg(), user: YONETICI!, password: process.env.TT_DB_ADMIN_PASSWORD ?? "", database: "postgres", max: 1 });
    await yonetim.query(`CREATE DATABASE "${canli}" OWNER "${cfg().user}"`);
    const h = baglan(canli);
    await migrasyonUygula(h);
    await h.query("INSERT INTO ayar (anahtar, deger) VALUES ('uydurma_a', 'Örnek Firma A.Ş.'), ('uydurma_b', '1')");
    await h.query("INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem) VALUES ('Personel A','firma',1,'EKLE'), ('Personel A','firma',2,'EKLE')");
    await h.end();
  });
  afterAll(async () => {
    for (const d of await dbler().catch(() => [])) await yonetim.query(`DROP DATABASE IF EXISTS "${d}"`).catch(() => undefined);
    await yonetim?.end();
    try { rmSync(kok, { recursive: true, force: true }); } catch { /* kilit */ }
  });

  it("normal tur: paket → evde aç (_ev) → evde değiştir → yeni paket → şirkette geri koy; eski veritabanı saklanır, parola hiçbir dosyada yok", async () => {
    const p1 = paketAl(canli, "p1");
    const kimlik = JSON.parse(readFileSync(join(p1, "kimlik.json"), "utf8"));
    expect(kimlik.denetimSonId).toBeGreaterThan(0);
    expect(JSON.stringify(kimlik)).not.toContain(PAROLA);
    expect(JSON.stringify(kimlik)).not.toContain("Örnek Firma"); // künyede veri içeriği yok, yalnız sayılar
    expect(readdirSync(p1).sort()).toEqual(["kimlik.json", "veri.hryedek", "veri.hryedek.sha256"]);

    const a = calistir(AL, ["ac", p1, `--db=${ev}`, "--evet"]);
    expect(a.status, cikti(a)).toBe(0);
    expect(cikti(a)).toContain("EVDE AÇILDI");
    expect((await sorgu(ev, "SELECT count(*)::int n FROM ayar WHERE anahtar LIKE 'uydurma%'"))[0].n).toBe(2);

    // evde çalışma
    const h = baglan(ev);
    await h.query("INSERT INTO ayar (anahtar, deger) VALUES ('uydurma_ev', 'hafta sonu'), ('uydurma_ev2', '2')");
    await h.query("INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem) VALUES ('Personel A','firma',3,'EKLE')");
    await h.end();
    const p2 = paketAl(ev, "p2");
    expect(JSON.parse(readFileSync(join(p2, "kimlik.json"), "utf8")).taban.denetimSonId).toBe(kimlik.denetimSonId); // taban şirket paketinin noktası

    // şirkette yalnız oturum/giriş izi olması geri koymayı engellemez
    await sorgu(canli, "INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem, olay) VALUES ('x','oturum',0,'EKLE','GIRIS_BASARISIZ')");
    const r = koy(p2);
    expect(r.status, cikti(r)).toBe(0);
    expect(cikti(r)).toContain("GERİ KONDU");
    expect((await sorgu(canli, "SELECT count(*)::int n FROM ayar WHERE anahtar LIKE 'uydurma%'"))[0].n).toBe(4);
    expect((await sorgu(canli, "SELECT count(*)::int n FROM ayar WHERE anahtar = 'eve_taban'"))[0].n).toBe(0);
    const eskiler = (await dbler()).filter((d) => d.startsWith(`${canli}_eski_`));
    expect(eskiler.length).toBe(1);
    expect((await sorgu(eskiler[0]!, "SELECT count(*)::int n FROM ayar WHERE anahtar LIKE 'uydurma%'"))[0].n).toBe(2); // eski şirket verisi saklandı
    expect(readdirSync(join(kok, "yedek")).some((d) => d.startsWith("geri-koy-oncesi-"))).toBe(true);
    for (const d of (await dbler()).filter((x) => x.includes("_gecici"))) throw new Error(`geçici veritabanı kaldı: ${d}`);
    // hiçbir paket/yedek dosyasında düz parola yok
    const tara = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? tara(join(d, e.name)) : [join(d, e.name)]);
    for (const f of tara(kok)) if (!f.endsWith(".hryedek")) expect(readFileSync(f, "utf8")).not.toContain(PAROLA);
  }, 180_000);

  it("şirkette veri DEĞİŞMİŞSE durur, hiçbir şeyi değiştirmez ve neyin değiştiğini yazar", async () => {
    const p = paketAl(canli, "p3");
    await sorgu(canli, "INSERT INTO ayar (anahtar, deger) VALUES ('sirkette_degisti', 'x')");
    await sorgu(canli, "INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem) VALUES ('Personel B','personel',9,'EKLE')");
    const once = await dbler();
    const r = koy(p);
    expect(r.status, cikti(r)).toBe(3);
    expect(cikti(r)).toContain("ŞİRKETTE VERİ DEĞİŞMİŞ");
    expect(cikti(r)).toContain("personel: 1 değişiklik");
    expect(await dbler()).toEqual(once); // yeni veritabanı oluşmadı/kalmadı, ad değişmedi
    expect((await sorgu(canli, "SELECT count(*)::int n FROM ayar WHERE anahtar='sirkette_degisti'"))[0].n).toBe(1);
  }, 120_000);

  it("paket başka bir veritabanından ise (denetim izi soyu uyuşmuyor) reddeder", async () => {
    const yabanci = `evt_yabanci_${son}`;
    hepsi.add(yabanci);
    await yonetim.query(`CREATE DATABASE "${yabanci}" OWNER "${cfg().user}"`);
    const h = baglan(yabanci); await migrasyonUygula(h);
    await h.query("INSERT INTO denetim_izi (kullanici, tablo, kayit_id, islem) SELECT 'Personel Z','firma',g,'EKLE' FROM generate_series(1,200) g");
    await h.end();
    const p = paketAl(yabanci, "p4");
    const r = koy(p);
    expect(r.status, cikti(r)).toBe(3);
    expect(cikti(r)).toMatch(/KISA|parmak izi/);
  }, 120_000);

  it("sürüm farkı: paketin şeması programdan yeni ya da şirketten eski ise durur", async () => {
    const p = paketAl(canli, "p5");
    const yol = join(p, "kimlik.json");
    const k = JSON.parse(readFileSync(yol, "utf8"));
    writeFileSync(yol, JSON.stringify({ ...k, migrasyonNo: 9999 }));
    let r = koy(p);
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("YENİ");
    writeFileSync(yol, JSON.stringify({ ...k, migrasyonNo: 1 }));
    r = koy(p);
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("güncellenmiş");
    writeFileSync(yol, JSON.stringify({ ...k, pgDumpMajor: 99 }));
    r = koy(p);
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("ESKİ");
  }, 120_000);

  it("yanlış parola ya da bozuk dosya: geçici veritabanı kalmaz, şirket verisi değişmez", async () => {
    const p = paketAl(canli, "p6");
    const once = await dbler();
    let r = koy(p, { TT_BACKUP_PASSWORD: "yanlis-paket-parolasi-999" });
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("Parola yanlış");
    expect(await dbler()).toEqual(once);
    // bozuk kopya (USB'den eksik kopyalanmış)
    const veri = join(p, "veri.hryedek");
    const b = readFileSync(veri); b[b.length - 40] = (b[b.length - 40] ?? 0) ^ 0xff; writeFileSync(veri, b);
    r = koy(p);
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("bozuk");
    expect(await dbler()).toEqual(once);
    // veritabanı yönetici parolası yanlış
    const p7 = paketAl(canli, "p7");
    r = koy(p7, { TT_DB_ADMIN_USER: "olmayan_yonetici" });
    expect(r.status, cikti(r)).not.toBe(0);
    expect(await dbler()).toEqual(once);
  }, 150_000);

  it("ev kipi güvenliği: adı _ev ile bitmeyen hedefe yazmaz; canlı/gelistirme adına dokunmaz", async () => {
    const p = paketAl(canli, "p8");
    for (const ad of [canli, "hrstudio_dev", "hrstudio"]) {
      const r = calistir(AL, ["ac", p, `--db=${ad}`, "--evet"]);
      expect(r.status, cikti(r)).toBe(2);
      expect(cikti(r)).toContain("_ev");
    }
    expect((await dbler()).includes(canli)).toBe(true);
    // paketleme yönü: şirkette ev/geliştirme kopyası, evde şirket verisi paketlenmez
    let r = calistir(AL, ["paket", `--klasor=${join(kok, "x1")}`, "--evet"], { TT_DB_NAME: ev });
    expect(r.status, cikti(r)).toBe(2);
    r = calistir(AL, ["paket", `--klasor=${join(kok, "x2")}`, "--evet"], { TT_DB_NAME: "hrstudio_dev" });
    expect(r.status, cikti(r)).toBe(2);
    // "ttpersishdb" evin kendi veritabanıdır: şirket verisi gibi paketlenmez, üzerine geri konmaz; benzer adlar ev sayılmaz
    r = calistir(AL, ["paket", `--klasor=${join(kok, "x1")}`, "--evet"], { TT_DB_NAME: "ttpersishdb" });
    expect(r.status, cikti(r)).toBe(2);
    r = koy(p, { TT_DB_NAME: "ttpersishdb" });
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("ev veritabanı");
    for (const ad of ["ttpersis_main", "ttpersishdb2", "x_ttpersishdb"]) {
      r = calistir(AL, ["ac", p, `--db=${ad}`, "--evet"]);
      expect(r.status, cikti(r)).toBe(2);
    }
    r = calistir(AL, ["paket-ev", `--klasor=${join(kok, "x3")}`, "--evet"], { TT_EV_DB: canli });
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("_ev");
    expect(existsSync(join(kok, "x1")) || existsSync(join(kok, "x2")) || existsSync(join(kok, "x3"))).toBe(false);
  }, 120_000);

  it("evde-baslat: ev veritabanı yoksa sunucuyu açmaz, eve-al adımını söyler; _ev dışı adı reddeder", () => {
    const EVDE = fileURLToPath(new URL("../scripts/evde-baslat.mjs", import.meta.url));
    let r = spawnSync(process.execPath, [EVDE], { env: ortam({ TT_EV_DB: `evt_yok_${son}_ev` }), encoding: "utf8" });
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("6 > 2");
    r = spawnSync(process.execPath, [EVDE], { env: ortam({ TT_EV_DB: "hrstudio_dev" }), encoding: "utf8" });
    expect(r.status, cikti(r)).toBe(2);
    expect(cikti(r)).toContain("_ev");
  });

  it("yarıda kesilme: eski adlandırıldıktan sonra süreç ölürse --kurtar eski veriyi geri koyar; yedek alındıktan sonra ölürse veri değişmemiştir", async () => {
    const p = paketAl(canli, "p9");
    const once = (await sorgu(canli, "SELECT count(*)::int n FROM ayar"))[0].n;
    // 1) yedekten hemen sonra kes: canlı dokunulmamış
    let r = koy(p, { TT_EVE_KES_CIK: "yedek-alindi" });
    expect(r.status, cikti(r)).toBe(9);
    expect((await sorgu(canli, "SELECT count(*)::int n FROM ayar"))[0].n).toBe(once);
    for (const d of (await dbler()).filter((x) => x.includes("_gecici_"))) await yonetim.query(`DROP DATABASE "${d}"`);
    // 2) canlı "eski" yapıldıktan sonra kes: canlı veritabanı YOK, kurtar geri getirir
    r = koy(p, { TT_EVE_KES_CIK: "eski-adlandi" });
    expect(r.status, cikti(r)).toBe(9);
    expect((await dbler()).includes(canli)).toBe(false);
    const k = calistir(KOY, ["--kurtar", "--sunucu-yok"]);
    expect(k.status, cikti(k)).toBe(0);
    expect((await dbler()).includes(canli)).toBe(true);
    expect((await sorgu(canli, "SELECT count(*)::int n FROM ayar"))[0].n).toBe(once);
    for (const d of (await dbler()).filter((x) => x.includes("_gecici_"))) await yonetim.query(`DROP DATABASE "${d}"`);
  }, 150_000);

  it("yeni veriyle sağlık denetimi başarısızsa eski şirket verisine döner", async () => {
    const p = paketAl(canli, "p10");
    const h = baglan(canli); await h.query("INSERT INTO ayar (anahtar, deger) VALUES ('donus_isareti','eski')"); await h.end();
    // paket alındıktan sonra yalnız ayar satırı eklendi (denetim izi yok): değişiklik sayılmaz; paket verisinde 'donus_isareti' yok
    const r = koy(p, { TT_EVE_KES: "saglik" });
    expect(r.status, cikti(r)).toBe(6);
    expect(cikti(r)).toContain("ESKİ VERİ GERİ GELDİ");
    expect((await sorgu(canli, "SELECT count(*)::int n FROM ayar WHERE anahtar='donus_isareti'"))[0].n).toBe(1); // eski veri canlı
  }, 150_000);
});
