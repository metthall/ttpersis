// Windows açılışında PostgreSQL hazır olana kadar bekler (en çok TT_DB_BEKLE_SN, varsayılan 300 sn); sonra çıkar, sunucu kendi dener.
// Parola kullanmaz: yalnız TCP bağlantısı dener. Çıktı kayit\sunucu.log'a gider.
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ayarliOrtam } from "../../../packages/db-pg/src/ayar-dosyasi.mjs";

const depo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const env = ayarliOrtam(depo);
const host = env.TT_DB_HOST?.trim() || "127.0.0.1";
const port = Number(env.TT_DB_PORT?.trim() || "5432");
const sinir = Date.now() + Number(env.TT_DB_BEKLE_SN || 300) * 1000;
const dene = () => new Promise((cozum) => {
  const s = connect({ host, port, timeout: 3000 });
  s.once("connect", () => { s.destroy(); cozum(true); });
  s.once("timeout", () => { s.destroy(); cozum(false); });
  s.once("error", () => cozum(false));
});
let ilk = true;
while (Date.now() < sinir) {
  if (await dene()) { console.log(`[pg-bekle] PostgreSQL hazır (${host}:${port})`); process.exit(0); }
  if (ilk) { console.log(`[pg-bekle] PostgreSQL bekleniyor (${host}:${port})...`); ilk = false; }
  await new Promise((r) => setTimeout(r, 3000));
}
console.log("[pg-bekle] PostgreSQL beklenen sürede hazır olmadı; sunucu yine de başlatılıyor (bağlanamazsa görev yeniden dener).");
