// Sunucunun /api/saglik adresini (HTTPS) doğrulayarak kontrol eder; sertifika doğrulaması KAPATILMAZ.
// Şirket kökü varsa (.sertifika\ekip-kurulum\HRStudio-Kok.crt) ona güvenir; yoksa Windows/Node varsayılan güvenini kullanır.
// Çıkış kodu: 0 = sağlıklı ("durum": "ok"), 1 = değil. Çıktı: tek satır JSON.
import http from "node:http";
import https from "node:https";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ayarliOrtam } from "../../../packages/db-pg/src/ayar-dosyasi.mjs";

const depo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const env = ayarliOrtam(depo);
const port = Number(process.argv[2] || env.TT_PORT || "8443");
const dev = env.TT_DEV_HTTP === "1" && !env.TT_TLS_CERT;
const kok = join(depo, ".sertifika", "ekip-kurulum", "HRStudio-Kok.crt");
const secenek = { host: "127.0.0.1", port, path: "/api/saglik", timeout: 10000 };
if (!dev && existsSync(kok)) secenek.ca = readFileSync(kok);
const bitir = (ok, ek) => { console.log(JSON.stringify({ ok, ...ek })); process.exit(ok ? 0 : 1); };
(dev ? http : https).get(secenek, (r) => {
  let g = "";
  r.on("data", (d) => (g += d));
  r.on("end", () => {
    try { const j = JSON.parse(g); bitir(r.statusCode === 200 && j.durum === "ok", { durum: j.durum, sema: j.sema, beklenen: j.beklenen, https: !dev }); }
    catch { bitir(false, { mesaj: `beklenmeyen yanıt (${r.statusCode})` }); }
  });
}).on("timeout", function () { this.destroy(new Error("zaman aşımı")); })
  .on("error", (e) => bitir(false, { mesaj: e.code || e.message }));
