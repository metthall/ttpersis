// Geri yükleme provası: en yeni (veya verilen) yedeği çözer, BOŞ bir deneme veritabanına geri yükler ve tabloları sayar.
// Canlı veritabanına ASLA dokunmaz: TT_DB_DENEME_NAME canlı TT_DB_NAME'den farklı olmalı.
// Kullanım: npm run geri-yukleme-denemesi -w @bordro/server [-- <yedek.hryedek>]
// İsteğe bağlı: deneme veritabanı başka bir sunucudaysa TT_DB_DENEME_HOST/PORT/USER/PASSWORD.
// Ortam: TT_BACKUP_DIR, TT_BACKUP_PASSWORD, TT_DB_*, TT_PG_BIN, TT_DB_DENEME_NAME (önceden oluşturulmuş boş veritabanı; rol sahibi olmalı).
import { execFileSync } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { coz, ortam, pgBin, pgOrtami } from "./yedek-ortak.mjs";

const kok = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const env = ortam(kok);
const deneme = env.TT_DB_DENEME_NAME?.trim();
const denemeOrtami = () => {
  const o = pgOrtami(env, deneme);
  if (env.TT_DB_DENEME_HOST) o.PGHOST = env.TT_DB_DENEME_HOST;
  if (env.TT_DB_DENEME_PORT) o.PGPORT = env.TT_DB_DENEME_PORT;
  if (env.TT_DB_DENEME_USER) o.PGUSER = env.TT_DB_DENEME_USER;
  if (env.TT_DB_DENEME_PASSWORD !== undefined) o.PGPASSWORD = env.TT_DB_DENEME_PASSWORD;
  return o;
};
if (!deneme) { console.error("TT_DB_DENEME_NAME tanımlı değil (boş deneme veritabanının adı)"); process.exit(2); }
if (deneme === env.TT_DB_NAME && !env.TT_DB_DENEME_HOST && !env.TT_DB_DENEME_PORT) { console.error("TT_DB_DENEME_NAME canlı veritabanıyla aynı olamaz — işlem durduruldu."); process.exit(2); }
let yedek = process.argv[2];
if (!yedek) {
  const k = env.TT_BACKUP_DIR?.trim();
  const son = k && readdirSync(k).filter((f) => /\.hryedek$/.test(f)).sort().pop();
  if (!son) { console.error("Yedek bulunamadı (TT_BACKUP_DIR boş ya da tanımsız)"); process.exit(2); }
  yedek = join(k, son);
}
const duz = `${yedek}.cozulmus.tmp`;
const t0 = Date.now();
try {
  await coz(yedek, duz, env.TT_BACKUP_PASSWORD ?? "");
  execFileSync(pgBin(env, "pg_restore"), ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--exit-on-error", "--dbname", deneme, duz], { env: denemeOrtami(), stdio: ["ignore", "ignore", "inherit"] });
  const sayim = execFileSync(pgBin(env, "psql"), ["-At", "-c",
    "SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema='public') || ' tablo, ' || (SELECT count(*) FROM firma) || ' firma, ' || (SELECT count(*) FROM personel) || ' personel, ' || (SELECT count(*) FROM denetim_izi) || ' denetim'"],
    { env: denemeOrtami() }).toString().trim();
  console.log(`GERİ YÜKLEME PROVASI BAŞARILI (${((Date.now() - t0) / 1000).toFixed(1)} sn): ${sayim}`);
} catch (e) {
  console.error(`GERİ YÜKLEME PROVASI BAŞARISIZ: ${e.message}`);
  process.exitCode = 1;
} finally {
  rmSync(duz, { force: true });
}
