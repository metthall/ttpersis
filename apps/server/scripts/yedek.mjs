// Şifreli PostgreSQL yedeği: pg_dump (özel biçim) → AES-256-GCM → <TT_BACKUP_DIR>/hrstudio-YYYYMMDD-HHMMSS.hryedek (+ .sha256 düz dump özeti).
// Kullanım: npm run yedek -w @bordro/server. Sunucu çalışırken zamanlanmış yedeği kendisi başlatır (yönetim sayfası > Ayarlar, varsayılan her gün 20:00; src/yedek-zamanlayici.ts);
// sunucu kapalıyken zamanlanmış görev gerekmez, istenirse aynı komut elle/Görev Zamanlayıcı ile de çalıştırılabilir.
// Ortam: TT_DB_* (bağlantı), TT_PG_BIN (pg_dump klasörü), TT_BACKUP_DIR (zorunlu), TT_BACKUP_PASSWORD (≥16 karakter), TT_YEDEK_KOPYA_KLASOR (ikinci kopya; Google Drive eşitleme klasörü olabilir), TT_YEDEK_SAKLA (gün; varsayılan 7; yönetim sayfası > Ayarlar üstündür. İkinci kopya en az 14 gün. En yeni 7 yedek hiç silinmez).
// Yarım yedek geçerli sayılmaz: dosya önce `.parca` adıyla yazılır, çözülüp özeti doğrulanır, SON ADIMDA `.hryedek` adına taşınır. `.hryedek` adı = bütün ve doğrulanmış.
// Anahtar/parola ikinci kopyaya ASLA yazılmaz: kopyalanan yalnız şifreli yedek + özet dosyasıdır.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { coz, ortam, pgBin, pgOrtami, saklaGunuOku, sifrele, silinecekYedekler } from "./yedek-ortak.mjs";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

const kok = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const env = ortam(kok);
const klasor = env.TT_BACKUP_DIR?.trim();
if (!klasor) { console.error("TT_BACKUP_DIR tanımlı değil (yedeklerin yazılacağı klasör)"); process.exit(2); }
if (!env.TT_DB_USER || !env.TT_DB_PASSWORD) { console.error("TT_DB_USER / TT_DB_PASSWORD tanımlı değil"); process.exit(2); }
mkdirSync(klasor, { recursive: true });
const kopyaKlasor = env.TT_YEDEK_KOPYA_KLASOR?.trim();

// Aynı anda iki yedek çalışmasın (elle + zamanlanmış). 3 saatten eski kilit (çöken/kapanan bilgisayar) yok sayılır.
const kilit = join(klasor, "yedek.kilit");
if (existsSync(kilit) && Date.now() - statSync(kilit).mtimeMs < 3 * 3_600_000) { console.error("Başka bir yedek çalışıyor (yedek.kilit); bu çalışma atlandı."); process.exit(4); }
writeFileSync(kilit, String(process.pid));

/** Önceki çalışmadan kalan yarım dosyaları (kapanan bilgisayar) temizle: yalnız bizim ara uzantılarımız. */
const arttiklariTemizle = (k) => { try { for (const f of readdirSync(k)) if (/^hrstudio-\d{8}-\d{6}\.(tmp|parca|dogrula)$/.test(f)) rmSync(join(k, f), { force: true }); } catch { /* klasör yoksa */ } };
arttiklariTemizle(klasor);
if (kopyaKlasor) arttiklariTemizle(kopyaKlasor);

const d = new Date();
const p2 = (n) => String(n).padStart(2, "0");
const ad = `hrstudio-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
const duz = join(klasor, `${ad}.tmp`);
const parca = join(klasor, `${ad}.parca`);
const dogrulaDosya = join(klasor, `${ad}.dogrula`);
const son = join(klasor, `${ad}.hryedek`);

let onceki = {};
try { onceki = JSON.parse(readFileSync(join(klasor, "yedek-durum.json"), "utf8")); } catch { /* ilk yedek */ }
/** Durum: zaman = bu çalışma, sonBasari = son BAŞARILI yedek (başarısız çalışma onu silmez). */
const durumYaz = (x) => { try { writeFileSync(join(klasor, "yedek-durum.json"), JSON.stringify({ sonBasari: onceki.sonBasari, ...x, zaman: new Date().toISOString() })); } catch { /* durum yazılamazsa yedeğin kendisi bozulmasın */ } };
const ozetle = (yol) => new Promise((ok, red) => { const h = createHash("sha256"); const s = createReadStream(yol); s.on("data", (b) => h.update(b)); s.on("error", red); s.on("end", () => ok(h.digest("hex"))); });

let kopyaHata = null;
let shaYazildi = false;
try {
  // Parola komut satırına değil ortam değişkenine konur (işlem listesinde görünmez).
  execFileSync(pgBin(env, "pg_dump"), ["--format=custom", "--schema=public", "--no-owner", "--no-privileges", "--file", duz], { env: pgOrtami(env), stdio: ["ignore", "ignore", "inherit"] });
  const ozet = await sifrele(duz, parca, env.TT_BACKUP_PASSWORD ?? "");
  // Doğrulama: şifreli dosya çözülür (etiket kontrolü) ve düz dump özeti eşleşmeli. Başarısızsa yedek geçersizdir.
  await coz(parca, dogrulaDosya, env.TT_BACKUP_PASSWORD ?? "");
  if ((await ozetle(dogrulaDosya)) !== ozet) throw new Error("Yedek doğrulaması başarısız (özet uyuşmuyor)");
  shaYazildi = true; // aynı saniyede önceki bir yedeğin dosyasını silmemek için yalnız bu çalışmanın yazdığı dosya silinir
  writeFileSync(`${son}.sha256`, `${ozet}  ${ad}.hryedek (düz dump özeti)\n`);
  renameSync(parca, son); // bütün + doğrulanmış → asıl ad
  console.log(`Yedek alındı: ${son} (${Math.round(statSync(son).size / 1024)} KB)`);
  // İkinci kopya (başka disk / ağ / Google Drive eşitleme klasörü): yalnız şifreli yedek ve özeti; önce ara adla, bitince asıl ada.
  if (kopyaKlasor) {
    try {
      mkdirSync(kopyaKlasor, { recursive: true });
      const sizan = readdirSync(kopyaKlasor).filter((f) => /^(\.env|server\.env)/i.test(f) || /parola|anahtar|secret|password/i.test(f));
      if (sizan.length) throw new Error(`Kopya klasöründe anahtar/ortam dosyası görünüyor (${sizan.join(", ")}); güvenlik için kopya yazılmadı`);
      copyFileSync(`${son}.sha256`, join(kopyaKlasor, `${ad}.hryedek.sha256`));
      copyFileSync(son, join(kopyaKlasor, `${ad}.parca`));
      renameSync(join(kopyaKlasor, `${ad}.parca`), join(kopyaKlasor, `${ad}.hryedek`));
      console.log(`İkinci kopya yazıldı: ${kopyaKlasor}`);
    } catch (e) { kopyaHata = `İkinci kopya yazılamadı: ${e.message}`; console.error(`UYARI: ${kopyaHata}`); }
  } else console.log("UYARI: TT_YEDEK_KOPYA_KLASOR tanımlı değil; yedek yalnız tek yerde.");
} catch (e) {
  if (shaYazildi) rmSync(`${son}.sha256`, { force: true });
  console.error(`YEDEK BAŞARISIZ: ${e.message}`);
  durumYaz({ tamam: false, hata: "Yedek alınamadı (ayrıntı sunucu makinesinde betik çıktısında)", kopyaVar: Boolean(kopyaKlasor) });
  process.exitCode = 1;
} finally {
  rmSync(duz, { force: true }); rmSync(parca, { force: true }); rmSync(dogrulaDosya, { force: true }); rmSync(kilit, { force: true });
}
if (!process.exitCode) {
  onceki.sonBasari = new Date().toISOString();
  durumYaz({ tamam: !kopyaHata, dosya: `${ad}.hryedek`, kopyaVar: Boolean(kopyaKlasor), hata: kopyaHata });
  if (kopyaHata) process.exitCode = 3;
  const sakla = await saklaGunuOku(env);
  const temizle = (k, gun) => {
    const eskiler = silinecekYedekler(readdirSync(k), d, gun);
    for (const f of eskiler) { rmSync(join(k, f), { force: true }); rmSync(join(k, `${f}.sha256`), { force: true }); }
    return eskiler.length;
  };
  if (sakla === null) console.log("Saklama süresi veritabanından okunamadı; eski yedekler bu kez silinmedi.");
  const n = sakla === null ? 0 : temizle(klasor, sakla);
  if (sakla !== null && kopyaKlasor && !kopyaHata) { try { temizle(kopyaKlasor, Math.max(sakla, 14)); } catch { /* kopya temizliği başarısızsa yedek yine geçerli */ } }
  if (n) console.log(`${n} eski yedek silindi (${sakla} gün saklanır).`);
}
