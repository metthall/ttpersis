// "Eve al / Geri koy" araçlarının ortak işlevleri (eve-al.mjs, geri-koy.mjs). Parola hiçbir yere yazılmaz, ekrana/loga basılmaz.
// Paket = bir klasör: veri.hryedek (mevcut yedek biçimi: pg_dump → AES-256-GCM) + veri.hryedek.sha256 + kimlik.json (şifresiz künye: sürüm, şema no,
// denetim izi son id'si ve parmak izi, tablo satır sayıları; kişisel veri İÇERMEZ). Gerçek veriyle çalışan tüm adımlar burada.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";
import pg from "pg";
import { coz, ortam, pgBin, pgOrtami, sifrele } from "./yedek-ortak.mjs";

export const KOK = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const PAKET_BICIMI = 1;
/** Denetim izinde "veri değişikliği" SAYILMAYAN kayıtlar (giriş/oturum/kilit/çıktı/yükleme izleri): paket alındıktan sonra bunlar şirkette olabilir. */
export const VERI_DEGISMEZ_TABLOLAR = ["oturum", "donem_kilidi", "cikti_isi", "yukleme", "pdf"];
export const VERI_DEGISMEZ_OLAYLAR = ["HESAP_KILITLENDI", "PAROLA_DEGISTIRME_BASARISIZ"];
/** Satır sayısı karşılaştırmasında dışarıda kalan geçici tablolar. */
const SAYIM_DISI = new Set(["oturum", "donem_kilidi"]);
const AD_DESENI = /^[a-z][a-z0-9_]{0,62}$/;

export class Hata extends Error { constructor(m, kod = 1) { super(m); this.kod = kod; } }

// ---------------------------------------------------------------------------------------------------- günlük + ekran
const kayitKlasoru = () => join(KOK, "kayit");
export function gunluk(m) {
  try { mkdirSync(kayitKlasoru(), { recursive: true }); appendFileSync(join(kayitKlasoru(), "eve-geri-koy.log"), `${new Date().toISOString()} ${m}\n`); } catch { /* günlük yazılamasa da iş sürer */ }
}
export const yaz = (m = "") => { console.log(m); gunluk(m.replace(/\s+/g, " ").trim()); };
export const adim = (n, t, m) => yaz(`\n[Adım ${n}/${t}] ${m}`);

// ---------------------------------------------------------------------------------------------------- girdi
export function bayrakAl(argv) {
  const b = { konumsal: [], evet: false, sunucuYok: false, kurtar: false, ayar: {} };
  for (const a of argv) {
    if (a === "--evet") b.evet = true;
    else if (a === "--sunucu-yok") b.sunucuYok = true;
    else if (a === "--kurtar") b.kurtar = true;
    else if (a.startsWith("--") && a.includes("=")) { const [k, ...v] = a.slice(2).split("="); b.ayar[k] = v.join("="); }
    else if (!a.startsWith("--")) b.konumsal.push(a);
  }
  return b;
}

let rl = null;
const girdi = () => (rl ??= readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false }));
export function sor(soru) {
  if (!process.stdin.isTTY && process.env.TT_EVE_CEVAPLAR === undefined) throw new Hata(`Etkileşimli soru gerekiyor ("${soru.trim()}") ama bu çalışma etkileşimsiz; gerekli --seçenekleri verin.`, 2);
  if (process.env.TT_EVE_CEVAPLAR !== undefined) { const c = (cevapKuyrugu ??= process.env.TT_EVE_CEVAPLAR.split("|")).shift() ?? ""; return Promise.resolve(c); }
  // Her soru kendi okuyucusunu açıp kapatır: açık kalan okuyucu, gizli parola sorusu stdin'i durdurunca sonraki soruda takılıyordu.
  return new Promise((ok) => girdi().question(soru, (c) => { girdiKapat(); ok(c.trim()); }));
}
let cevapKuyrugu = null;
export function sorGizli(soru) {
  if (process.env.TT_EVE_CEVAPLAR !== undefined) return sor(soru);
  if (!process.stdin.isTTY) throw new Hata(`Parola gerekiyor (${soru.trim()}) ama etkileşimsiz çalışma; ortam değişkeniyle verin.`, 2);
  girdiKapat();   // açık okuyucu kalırsa parolayı da okur ve stdin durunca sonraki soru takılır
  return new Promise((ok) => {
    process.stdout.write(soru);
    const g = process.stdin; let s = "";
    g.setRawMode(true); g.resume(); g.setEncoding("utf8");
    const oku = (ch) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") { g.off("data", oku); g.setRawMode(false); g.pause(); process.stdout.write("\n"); return ok(s); }
        if (c === "\u0003") process.exit(130);
        if (c === "\u007f" || c === "\b") s = s.slice(0, -1); else s += c;
      }
    };
    g.on("data", oku);
  });
}
/** E/H sorusu. --evet verilmişse sormaz. */
export async function evetMi(b, soru) {
  if (b.evet) { yaz(`${soru} → E (--evet)`); return true; }
  const c = (await sor(`${soru} (E/H): `)).toLowerCase();
  return c === "e" || c === "evet";
}
export function girdiKapat() { rl?.close(); rl = null; }

// ---------------------------------------------------------------------------------------------------- ortam / PostgreSQL
export function ortamAl() { return ortam(KOK); }
/** Ev bilgisayarının kendi veritabanı adı (Metin, 30 Aralık 2026); ops/ttpersis.ps1 `ev-kur` bu adla kurar. Şirkette bu ad kullanılmaz. */
export const EV_VERITABANI = "ttpersishdb";
/** Ev kopyası mı? Yalnız bu adlara yazılır, şirkette bu adlar paketlenmez. Başka ad eklenmez: şirket verisini koruyan denetim budur. */
export const evDbMi = (ad) => ad === EV_VERITABANI || /_ev$/.test(ad ?? "");
/** Evde kullanılacak veritabanı: TT_EV_DB; yoksa ayar dosyasındaki ad bir ev adıysa o; yoksa eski varsayılan. */
export const evDbAdi = (env) => (env.TT_EV_DB || (evDbMi(env.TT_DB_NAME?.trim()) ? env.TT_DB_NAME : "hrstudio_ev")).trim();
export function adGecerli(ad) { return typeof ad === "string" && AD_DESENI.test(ad); }
const tirnak = (ad) => { if (!adGecerli(ad)) throw new Hata(`Geçersiz veritabanı adı: ${ad}`); return `"${ad}"`; };
export const damga = () => { const d = new Date(); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

export function uygulamaCfg(env, veritabani) {
  if (!env.TT_DB_USER || env.TT_DB_PASSWORD === undefined) throw new Hata("TT_DB_USER / TT_DB_PASSWORD tanımlı değil (config/server.env, config/secrets/db-password)", 2);
  return { host: env.TT_DB_HOST || "127.0.0.1", port: Number(env.TT_DB_PORT || 5432), user: env.TT_DB_USER, password: env.TT_DB_PASSWORD, database: veritabani ?? env.TT_DB_NAME };
}
let yoneticiOnbellek = null;
/** PostgreSQL yönetici bağlantısı (veritabanı oluşturma/silme/yeniden adlandırma için). Parola yalnız ortamdan ya da gizli sorudan. */
export async function yoneticiCfg(env) {
  if (yoneticiOnbellek) return yoneticiOnbellek;
  const kullanici = env.TT_DB_ADMIN_USER?.trim() || (await sor("PostgreSQL yönetici kullanıcı adı (ör. postgres): "));
  const parola = env.TT_DB_ADMIN_PASSWORD ?? (await sorGizli("PostgreSQL yönetici parolası (görünmez): "));
  yoneticiOnbellek = { host: env.TT_DB_HOST || "127.0.0.1", port: Number(env.TT_DB_PORT || 5432), user: kullanici, password: parola, database: "postgres" };
  return yoneticiOnbellek;
}
export async function sorgu(cfg, sql, p = []) {
  const c = new pg.Client({ ...cfg, connectionTimeoutMillis: 10_000 });
  try { await c.connect(); return (await c.query(sql, p)).rows; }
  catch (e) { if (e.code === "28P01" || e.code === "28000") throw new Hata("PostgreSQL parolası ya da kullanıcı adı yanlış.", 2); throw e; }
  finally { await c.end().catch(() => undefined); }
}
export const dbVarMi = async (admin, ad) => (await sorgu(admin, "SELECT 1 FROM pg_database WHERE datname=$1", [ad])).length > 0;
export async function oturumlariKes(admin, ad) {
  await sorgu(admin, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()", [ad]);
}
export async function dbOlustur(admin, ad, sahip) { await sorgu(admin, `CREATE DATABASE ${tirnak(ad)} OWNER ${tirnak(sahip)} ENCODING 'UTF8' TEMPLATE template0`); }
export async function dbSil(admin, ad) { await oturumlariKes(admin, ad); await sorgu(admin, `DROP DATABASE IF EXISTS ${tirnak(ad)}`); }
export async function dbAdiDegistir(admin, eski, yeni) { await oturumlariKes(admin, eski); await sorgu(admin, `ALTER DATABASE ${tirnak(eski)} RENAME TO ${tirnak(yeni)}`); }
export async function dbListele(admin, desen) { return (await sorgu(admin, "SELECT datname FROM pg_database WHERE datname LIKE $1 ORDER BY datname", [desen])).map((r) => r.datname); }

export function aracSurumu(env, ad) {
  let o;
  try { o = execFileSync(pgBin(env, ad), ["--version"], { encoding: "utf8" }); }
  catch (e) {
    if (e.code !== "ENOENT") throw e;
    throw new Hata(`PostgreSQL aracı bulunamadı (${ad}). Ayar dosyasına (config/server.env) PostgreSQL'in bin klasörünü yazın, ör. TT_PG_BIN=C:\\Program Files\\PostgreSQL\\19\\bin`, 2);
  }
  const m = /\)\s*(\d+)/.exec(o) ?? /(\d+)(?:\.\d+)*/.exec(o);
  return m ? Number(m[1]) : 0;
}

// ---------------------------------------------------------------------------------------------------- künye (kimlik)
function parmakIzi(satirlar) {
  return createHash("sha256").update(satirlar.map((r) => `${r.id}|${r.z}|${r.tablo}|${r.kayit_id}|${r.islem}|${r.olay ?? ""}`).join("\n")).digest("hex");
}
/** Son 20 denetim satırı (verilen id'ye kadar) özeti: iki veritabanının AYNI soydan geldiğini gösterir. */
export async function denetimParmakIzi(cfg, sonId) {
  const r = await sorgu(cfg,
    `SELECT id, to_char(zaman AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') AS z, tablo, kayit_id, islem, olay FROM denetim_izi WHERE id <= $1 ORDER BY id DESC LIMIT 20`, [sonId]);
  return parmakIzi(r);
}
export async function tabloSayilari(cfg) {
  const tablolar = (await sorgu(cfg, "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1")).map((r) => r.table_name);
  const sayilar = {};
  for (const t of tablolar) sayilar[t] = Number((await sorgu(cfg, `SELECT count(*) AS n FROM public."${t}"`))[0].n);
  return sayilar;
}
export const sayilarFarki = (beklenen, gercek) => {
  const fark = [];
  for (const t of new Set([...Object.keys(beklenen), ...Object.keys(gercek)])) {
    if (SAYIM_DISI.has(t)) continue;
    if ((beklenen[t] ?? null) !== (gercek[t] ?? null)) fark.push(`${t}: beklenen ${beklenen[t] ?? "yok"}, bulunan ${gercek[t] ?? "yok"}`);
  }
  return fark;
};
export async function programMigrasyonNo() {
  const d = join(KOK, "packages", "db-pg", "migrations");
  return Math.max(0, ...readdirSync(d).map((f) => /^(\d+)_/.exec(f)).filter(Boolean).map((m) => Number(m[1])));
}
function commitAl() {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: KOK, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
}
function programSurumu() { try { return JSON.parse(readFileSync(join(KOK, "apps", "server", "package.json"), "utf8")).version ?? null; } catch { return null; } }

export async function kimlikOlustur(env, db, ek = {}) {
  const cfg = uygulamaCfg(env, db);
  const mig = Number((await sorgu(cfg, "SELECT coalesce(max(surum),0)::int AS n FROM sema_surumu"))[0].n);
  const sonId = Number((await sorgu(cfg, "SELECT coalesce(max(id),0)::bigint AS n FROM denetim_izi"))[0].n);
  const sunucuMajor = Math.floor(Number((await sorgu(cfg, "SHOW server_version_num"))[0].server_version_num) / 10000);
  return {
    bicim: PAKET_BICIMI, paketKimligi: null, tarih: new Date().toISOString(), bilgisayar: os.hostname(),
    programSurumu: programSurumu(), commit: commitAl(),
    migrasyonNo: mig, denetimSonId: sonId, denetimParmakIzi: await denetimParmakIzi(cfg, sonId),
    sayilar: await tabloSayilari(cfg), kaynakVeritabani: db, pgSunucuMajor: sunucuMajor, pgDumpMajor: aracSurumu(env, "pg_dump"),
    ...ek,
  };
}

/** Taban (denetimSonId) sonrası, "veri değişikliği" sayılan denetim kayıtları. */
export async function veriDegisikligi(cfg, sonId) {
  const r = await sorgu(cfg,
    `SELECT tablo, count(*)::int AS adet, max(zaman) AS son FROM denetim_izi
      WHERE id > $1 AND NOT (tablo = ANY($2::text[]) OR coalesce(olay,'') = ANY($3::text[]))
      GROUP BY tablo ORDER BY adet DESC, tablo`, [sonId, VERI_DEGISMEZ_TABLOLAR, VERI_DEGISMEZ_OLAYLAR]);
  return { toplam: r.reduce((t, x) => t + x.adet, 0), tablolar: r.map((x) => ({ tablo: x.tablo, adet: x.adet, son: x.son })) };
}

// ---------------------------------------------------------------------------------------------------- paket
const ozetle = (yol) => createHash("sha256").update(readFileSync(yol)).digest("hex");

/** pg_dump → şifrele → doğrula → klasöre yaz. Dump sırasında veri değiştiyse (künye önce/sonra farklı) reddeder. */
export async function paketYaz(env, { db, klasor, parola, ek }) {
  mkdirSync(klasor, { recursive: true });
  const once = await kimlikOlustur(env, db, ek);
  const duz = join(klasor, "veri.tmp"), parca = join(klasor, "veri.hryedek.parca"), dogrula = join(klasor, "veri.dogrula"), son = join(klasor, "veri.hryedek");
  try {
    execFileSync(pgBin(env, "pg_dump"), ["--format=custom", "--schema=public", "--no-owner", "--no-privileges", "--file", duz], { env: pgOrtami(env, db), stdio: ["ignore", "ignore", "inherit"] });
    const duzOzet = await sifrele(duz, parca, parola);
    await coz(parca, dogrula, parola);
    if (ozetle(dogrula) !== duzOzet) throw new Hata("Paket doğrulaması başarısız (özet uyuşmuyor).");
    const sonra = await kimlikOlustur(env, db, ek);
    const fark = [...sayilarFarki(once.sayilar, sonra.sayilar), ...(once.denetimSonId !== sonra.denetimSonId ? ["denetim izi son id değişti"] : [])];
    if (fark.length) throw new Hata(`Paket alınırken veri değişti (${fark.join("; ")}). Programı kapatıp hiç işlem yapılmadığından emin olun ve tekrar deneyin.`, 3);
    renameSync(parca, son);
    writeFileSync(`${son}.sha256`, `${ozetle(son)}  veri.hryedek (şifreli dosya özeti)\n`);
    const paketKimligi = `${damga()}-${createHash("sha256").update(duzOzet).digest("hex").slice(0, 12)}`;
    // Taban: şirketten ilk alınan paketin denetim izi noktası. Evde alınan sonraki paketler aynı tabanı taşır (geri koyarken "şirkette değişti mi" bu noktadan bakılır).
    const taban = (await evTabaniOku(env, db)) ?? { paketKimligi, denetimSonId: once.denetimSonId, denetimParmakIzi: once.denetimParmakIzi };
    const kimlik = { ...once, paketKimligi, taban, dosyaOzeti: ozetle(son), duzOzet };
    writeFileSync(join(klasor, "kimlik.json"), JSON.stringify(kimlik, null, 2));
    return kimlik;
  } finally { for (const f of [duz, parca, dogrula]) rmSync(f, { force: true }); }
}

export async function evTabaniOku(env, db) {
  try {
    const r = await sorgu(uygulamaCfg(env, db), "SELECT deger FROM ayar WHERE anahtar = 'eve_taban'");
    return r.length ? JSON.parse(r[0].deger) : null;
  } catch { return null; }
}
export async function evTabaniYaz(env, db, taban) {
  await sorgu(uygulamaCfg(env, db), "INSERT INTO ayar (anahtar, deger) VALUES ('eve_taban', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [JSON.stringify(taban)]);
}
export const paketTabani = (k) => k.taban ?? { paketKimligi: k.paketKimligi, denetimSonId: k.denetimSonId, denetimParmakIzi: k.denetimParmakIzi };

/** Yazılan yolu paket klasörüne çevirir: sürükle-bırak/"Yol olarak kopyala" tırnakları, içindeki dosyanın yolu ve içinde TEK paket olan üst klasör kabul edilir. */
export function paketKlasoruBul(yol) {
  const paketMi = (d) => existsSync(join(d, "kimlik.json")) && existsSync(join(d, "veri.hryedek"));
  const k = resolve(String(yol).trim().replace(/^"+|"+$/g, "").trim());
  if (paketMi(k)) return k;
  if (existsSync(k) && !statSync(k).isDirectory()) return dirname(k);
  const alt = existsSync(k) ? readdirSync(k, { withFileTypes: true }).filter((x) => x.isDirectory() && paketMi(join(k, x.name))) : [];
  if (alt.length > 1) throw new Hata(`Bu klasörde birden çok paket var, birini yazın: ${alt.map((x) => x.name).join(", ")}`, 2);
  return alt.length ? join(k, alt[0].name) : k;
}

export function paketOku(klasor) {
  const k = paketKlasoruBul(klasor);
  const kimlikYol = join(k, "kimlik.json"), veri = join(k, "veri.hryedek");
  if (!existsSync(kimlikYol) || !existsSync(veri)) throw new Hata(`Paket klasöründe kimlik.json / veri.hryedek yok: ${k}${existsSync(k) ? "" : " (böyle bir klasör yok)"}`, 2);
  let kimlik;
  try { kimlik = JSON.parse(readFileSync(kimlikYol, "utf8")); } catch { throw new Hata("kimlik.json okunamadı (bozuk).", 2); }
  if (kimlik.bicim !== PAKET_BICIMI) throw new Hata(`Paket biçimi tanınmadı (${kimlik.bicim}); program sürümleri uyumsuz olabilir.`, 2);
  if (ozetle(veri) !== kimlik.dosyaOzeti) throw new Hata("Paket dosyası bozuk ya da eksik kopyalanmış (özet uyuşmuyor). Dosyayı yeniden kopyalayın.", 2);
  return { klasor: k, veri, kimlik };
}
export async function paketParolasi(env) {
  const p = env.TT_BACKUP_PASSWORD ?? (await sorGizli("Paketin şifre parolası (görünmez): "));
  return p;
}

/** Paketi BOŞ bir veritabanına geri yükler (uygulama rolüyle; sahiplik uygulama rolünde kalır). Çözülmüş dosya her durumda silinir. */
export async function paketiYukle(env, paket, parola, db) {
  const duz = join(paket.klasor, "veri.cozulmus.tmp");
  try {
    try { await coz(paket.veri, duz, parola); }
    catch (e) { throw new Hata(`${e.message}. Parola yanlış olabilir.`, 2); }
    execFileSync(pgBin(env, "pg_restore"), ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--exit-on-error", "--dbname", db, duz], { env: pgOrtami(env, db), stdio: ["ignore", "ignore", "inherit"] });
  } finally { rmSync(duz, { force: true }); }
}

/** Yüklenen veritabanını paket künyesiyle doğrular (şema no, denetim izi, satır sayıları). Fark varsa hata. */
export async function yuklemeyiDogrula(env, db, kimlik) {
  const cfg = uygulamaCfg(env, db);
  const mig = Number((await sorgu(cfg, "SELECT coalesce(max(surum),0)::int AS n FROM sema_surumu"))[0].n);
  const sonId = Number((await sorgu(cfg, "SELECT coalesce(max(id),0)::bigint AS n FROM denetim_izi"))[0].n);
  const fark = [];
  if (mig !== kimlik.migrasyonNo) fark.push(`şema no: beklenen ${kimlik.migrasyonNo}, bulunan ${mig}`);
  if (sonId !== kimlik.denetimSonId) fark.push(`denetim izi son id: beklenen ${kimlik.denetimSonId}, bulunan ${sonId}`);
  fark.push(...sayilarFarki(kimlik.sayilar, await tabloSayilari(cfg)));
  if (fark.length) throw new Hata(`Yüklenen veri paketle uyuşmuyor: ${fark.join("; ")}`);
}

/** pg_restore/pg_dump sürüm uyumu: paketi alan aracın ana sürümü, bu bilgisayardaki pg_restore'dan YENİ olmamalı. */
export async function pgUyumunuDenetle(env, kimlik, hedefCfg) {
  const restoreSurum = aracSurumu(env, "pg_restore");
  if (kimlik.pgDumpMajor && restoreSurum < kimlik.pgDumpMajor) {
    throw new Hata(`Bu bilgisayardaki PostgreSQL araçları (pg_restore ${restoreSurum}), paketi alan araçlardan (pg_dump ${kimlik.pgDumpMajor}) ESKİ; paket açılamaz. PostgreSQL'i ${kimlik.pgDumpMajor} ya da üstüne güncelleyin (TT_PG_BIN doğru klasörü göstermeli).`, 2);
  }
  const hedefMajor = Math.floor(Number((await sorgu(hedefCfg, "SHOW server_version_num"))[0].server_version_num) / 10000);
  if (kimlik.pgSunucuMajor && hedefMajor < kimlik.pgSunucuMajor) {
    throw new Hata(`Hedef PostgreSQL sunucusu (${hedefMajor}) paketi alan sunucudan (${kimlik.pgSunucuMajor}) ESKİ; paket güvenle yüklenemez. Hedef sunucuyu ${kimlik.pgSunucuMajor} ya da üstüne güncelleyin.`, 2);
  }
  return { restoreSurum, hedefMajor };
}

// ---------------------------------------------------------------------------------------------------- sunucu hizmeti (Windows)
export const HIZMET = "TTPersis"; // ops/ttpersis.ps1 SunucuHizmet ile aynı; eski sistemin HRStudioSunucu görevine dokunulmaz
const portAcik = (port) => new Promise((ok) => { const s = net.connect({ host: "127.0.0.1", port }); s.once("connect", () => { s.destroy(); ok(true); }); s.once("error", () => ok(false)); s.setTimeout(2000, () => { s.destroy(); ok(false); }); });
export const hizmetVarMi = () => process.platform === "win32" && spawnSync("sc.exe", ["query", HIZMET], { stdio: "ignore" }).status === 0;
export async function sunucuDurdur(env, b) {
  if (b.sunucuYok) { yaz("  (deneme: sunucu hizmeti atlandı)"); return false; }
  const port = Number(env.TT_PORT || 8443);
  if (hizmetVarMi()) {
    spawnSync("sc.exe", ["stop", HIZMET], { stdio: "ignore" });
  } else if (await portAcik(port)) {
    yaz(`  Sunucu bu bilgisayarda elle çalışıyor görünüyor (port ${port}). Sunucu penceresini KAPATIN.`);
    await sor("  Kapattıktan sonra Enter'a basın: ");
  }
  for (let i = 0; i < 30 && (await portAcik(port)); i++) await new Promise((r) => setTimeout(r, 1000));
  if (await portAcik(port)) throw new Hata(`Sunucu durmadı (port ${port} hâlâ açık). ttpersis.cmd'yi yönetici olarak açıp ${HIZMET} hizmetini durdurun (2) ya da sunucu penceresini kapatıp yeniden deneyin. Hiçbir veri değiştirilmedi.`, 4);
  return true;
}
export async function sunucuBaslat(env, b) {
  if (b.sunucuYok) return;
  if (!hizmetVarMi()) { yaz("  Sunucuyu elle başlatın (npm run server); sunucu hizmeti kurulu değil."); return; }
  if (spawnSync("sc.exe", ["start", HIZMET], { stdio: "ignore" }).status !== 0) yaz(`  ${HIZMET} hizmeti başlatılamadı; ttpersis.cmd'yi yönetici olarak açıp başlatın (2).`);
}
/** Sağlık: hizmet varsa HTTPS sağlık denetimi; deneme modunda yalnız veritabanına bağlanıp şema tablosunu okur. TT_EVE_KES=saglik hatayı taklit eder. */
let saglikCagri = 0;
export async function saglikBekle(env, b, db) {
  if (process.env.TT_EVE_KES === "saglik" && saglikCagri++ === 0) return { ok: false, mesaj: "(deneme) sağlık hatası taklidi" };
  if (b.sunucuYok) {
    try { await sorgu(uygulamaCfg(env, db), "SELECT 1 FROM sema_surumu LIMIT 1"); return { ok: true, mesaj: "veritabanı yanıt veriyor (deneme)" }; } catch (e) { return { ok: false, mesaj: e.message }; }
  }
  if (!hizmetVarMi()) return { ok: true, mesaj: "hizmet yok; sunucuyu elle başlatıp tarayıcıdan kontrol edin" };
  let son = "";
  for (let i = 0; i < 30; i++) {
    const r = spawnSync(process.execPath, [join(KOK, "apps", "server", "scripts", "saglik-https.mjs"), String(env.TT_PORT || 8443)], { encoding: "utf8" });
    son = (r.stdout || "").trim();
    if (r.status === 0) return { ok: true, mesaj: son };
    await new Promise((x) => setTimeout(x, 3000));
  }
  return { ok: false, mesaj: son || "yanıt yok" };
}
export const kesmeNoktasi = (ad) => { if (process.env.TT_EVE_KES_CIK === ad) { gunluk(`DENEME: ${ad} noktasında süreç kesildi`); process.exit(9); } };

export function sonHata(e) {
  const kod = e instanceof Hata ? e.kod : 1;
  yaz(`\nDURDU: ${e.message}`);
  gunluk(`hata kodu ${kod}${e instanceof Hata ? "" : `\n${e.stack}`}`);
  return kod;
}
