// Yedek betikleri için ortak işlevler: ortam okuma, şifreleme (AES-256-GCM, anahtar scrypt ile paroladan türetilir).
import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, createHash } from "node:crypto";
import { closeSync, createReadStream, createWriteStream, existsSync, fstatSync, openSync, readSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { ayarliOrtam } from "../../../packages/db-pg/src/ayar-dosyasi.mjs";

export const BASLIK = Buffer.from("HRYEDEK1");

/** Ayar dosyaları + ortam değişkenleri (ortam üstündür). Parolalar KONSOLA/LOGA YAZILMAZ. */
export const ortam = (kok) => ayarliOrtam(kok);

/** `reg query` çıktısındaki PostgreSQL kurulum klasörleri. */
export function kayitliKurulumlar(cikti) {
  return [...String(cikti).matchAll(/^\s*Base Directory\s+REG_\w+\s+(.+?)\s*$/gm)].map((m) => m[1]);
}

/** Aday kurulum klasörlerinden içinde araç bulunan en yeni sürümün bin klasörü (sürüm = klasör adındaki son sayı); yoksa null. */
export function enYeniPgBin(kurulumlar, dosya, varMi = existsSync) {
  const surum = (k) => Number(/(\d+)(?:\.\d+)?[\\/]*$/.exec(k)?.[1] ?? 0);
  return [...new Set(kurulumlar)].sort((a, b) => surum(b) - surum(a)).map((k) => join(k, "bin")).find((b) => varMi(join(b, dosya))) ?? null;
}

let windowsKurulumlari = null;
/** Windows'ta kurulu PostgreSQL klasörleri: kurulumun kayıt defteri izi + olağan yerler. */
function pgKurulumlari() {
  if (windowsKurulumlari) return windowsKurulumlari;
  let kayit = "";
  try { kayit = execFileSync("reg", ["query", "HKLM\\SOFTWARE\\PostgreSQL\\Installations", "/s", "/v", "Base Directory"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { /* kayıt yok */ }
  const alt = [process.env.ProgramFiles && join(process.env.ProgramFiles, "PostgreSQL"), "C:\\PostgreSQL", "D:\\PostgreSQL"].filter(Boolean)
    .flatMap((u) => { try { return readdirSync(u).map((x) => join(u, x)); } catch { return []; } });
  return (windowsKurulumlari = [...kayitliKurulumlar(kayit), ...alt]);
}

/** PostgreSQL aracının yolu: TT_PG_BIN → PATH → (Windows) kurulu en yeni PostgreSQL. Bulunamazsa yalın ad döner. */
export function pgBin(env, ad) {
  const klasor = env.TT_PG_BIN?.trim();
  if (process.platform !== "win32") return klasor ? join(klasor, ad) : ad;
  const dosya = `${ad}.exe`;
  if (klasor) return join(klasor, dosya);
  const yollar = (process.env.PATH ?? "").split(";").map((y) => y.trim().replace(/^"|"$/g, "")).filter(Boolean);
  if (yollar.some((y) => existsSync(join(y, dosya)))) return ad;
  const bin = enYeniPgBin(pgKurulumlari(), dosya);
  return bin ? join(bin, dosya) : ad;
}

export function pgOrtami(env, veritabani) {
  return {
    ...process.env,
    PGHOST: env.TT_DB_HOST || "127.0.0.1", PGPORT: env.TT_DB_PORT || "5432",
    PGUSER: env.TT_DB_USER, PGPASSWORD: env.TT_DB_PASSWORD, PGDATABASE: veritabani ?? env.TT_DB_NAME,
  };
}

export function anahtarTuret(parola, tuz) {
  if (!parola || parola.length < 16) throw new Error("TT_BACKUP_PASSWORD en az 16 karakter olmalı (yedek şifreleme parolası)");
  return scryptSync(parola, tuz, 32);
}

/** düz dosya → şifreli dosya. Biçim: BASLIK | tuz(16) | iv(12) | şifreli veri | etiket(16). */
export function sifrele(girisYol, cikisYol, parola) {
  return new Promise((coz, red) => {
    const tuz = randomBytes(16), iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", anahtarTuret(parola, tuz), iv);
    const cikis = createWriteStream(cikisYol, { mode: 0o600 });
    cikis.write(Buffer.concat([BASLIK, tuz, iv]));
    const hash = createHash("sha256");
    const giris = createReadStream(girisYol);
    giris.on("data", (b) => hash.update(b));
    giris.on("error", red); cikis.on("error", red);
    c.on("error", red);
    giris.pipe(c).pipe(cikis, { end: false });
    c.on("end", () => { cikis.end(c.getAuthTag(), () => coz(hash.digest("hex"))); });
  });
}

/** şifreli dosya → düz dosya; etiket doğrulanamazsa (yanlış parola/bozuk dosya) hata. */
export function coz(girisYol, cikisYol, parola) {
  return new Promise((ok, red) => {
    // Dosya akışla okunur: tamamını belleğe almak 2 GiB üstünde hata verir.
    const bas = Buffer.alloc(BASLIK.length + 16 + 12), etiket = Buffer.alloc(16), fd = openSync(girisYol, "r");
    let boy;
    try {
      boy = fstatSync(fd).size;
      if (boy >= bas.length + 16) { readSync(fd, bas, 0, bas.length, 0); readSync(fd, etiket, 0, 16, boy - 16); }
    } finally { closeSync(fd); }
    if (!bas.subarray(0, BASLIK.length).equals(BASLIK)) return red(new Error("Yedek dosyası biçimi tanınmadı"));
    const tuz = bas.subarray(8, 24), iv = bas.subarray(24, 36);
    const d = createDecipheriv("aes-256-gcm", anahtarTuret(parola, tuz), iv);
    d.setAuthTag(etiket);
    const cikis = createWriteStream(cikisYol, { mode: 0o600 });
    d.on("error", () => red(new Error("Çözülemedi: parola yanlış ya da yedek bozuk")));
    cikis.on("error", red);
    cikis.on("finish", () => ok());
    d.pipe(cikis);
    if (boy === bas.length + 16) return d.end(); // boş içerik
    const giris = createReadStream(girisYol, { start: bas.length, end: boy - 17 });
    giris.on("error", red);
    giris.pipe(d);
  });
}

/**
 * Yerel yedeklerin saklanacağı gün: yönetim sayfası > Ayarlar (`ayar` tablosu, src/calisma-ayari.ts ile aynı sınırlar) → TT_YEDEK_SAKLA → 7.
 * Tablo okunamazsa null: süre bilinmeden yedek silinmez.
 */
export async function saklaGunuOku(env) {
  const temel = Number(env.TT_YEDEK_SAKLA) >= 1 ? Number(env.TT_YEDEK_SAKLA) : 7;
  const istemci = new pg.Client({
    host: env.TT_DB_HOST || "127.0.0.1", port: Number(env.TT_DB_PORT || 5432), database: env.TT_DB_NAME, user: env.TT_DB_USER, password: env.TT_DB_PASSWORD,
    connectionTimeoutMillis: 8000, query_timeout: 8000, ssl: env.TT_DB_SSL === "1" ? { rejectUnauthorized: true } : false, application_name: "ttpersis-yedek",
  });
  istemci.on("error", () => { /* aşağıdaki sorgu hatayı bildirir */ });
  try {
    await istemci.connect();
    const n = Number((await istemci.query("SELECT deger FROM ayar WHERE anahtar = 'backup.keep_local_days'")).rows[0]?.deger);
    return Number.isInteger(n) && n >= 7 && n <= 365 ? n : temel;
  } catch (e) { return e.code === "42P01" ? temel : null; } finally { await istemci.end().catch(() => {}); }
}

/** Yedek klasöründeki dosya adlarından silinecekler: `gun` günden eski olanlar; en yeni 7 yedek yaşına bakılmadan kalır. Yalnız bizim yedek adlarımız. */
export function silinecekYedekler(adlar, simdi, gun) {
  const sinir = simdi.getTime() - (gun >= 1 ? gun : 7) * 86_400_000;
  const zaman = (f) => { const [, y, a, g, s, d, sn] = /^hrstudio-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(f).map(Number); return new Date(y, a - 1, g, s, d, sn).getTime(); };
  return adlar.filter((f) => /^hrstudio-\d{8}-\d{6}\.hryedek$/.test(f)).sort().reverse().slice(7).filter((f) => zaman(f) < sinir);
}
