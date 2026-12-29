/**
 * `npm run veri-tasi -w @bordro/server -- <sqlite-dosyası> [--uygula] [--anonim] [--rapor rapor.json]`
 * Varsayılan DENEME modudur (hiçbir şey yazılmaz). Gerçek taşıma için --uygula.
 * Kaynak her zaman geçici bir KOPYADAN açılır (--kopya-yok: doğrudan salt okunur); bordro sonuçları sunucu motoruyla yeniden hesaplanıp karşılaştırılır (--karsilastirma-yok: atla).
 * Hedef: TT_DB_* ayarlarındaki BOŞ veritabanı (önce `npm run db:migrate`).
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { envYukle, havuzOlustur, pgYapilandirmasi } from "@bordro/db-pg";
import { raporMetni, tasimaCalistir } from "./tasima/tasima.js";

envYukle(fileURLToPath(new URL("../../..", import.meta.url)));
const arg = process.argv.slice(2);
const yol = arg.find((a) => !a.startsWith("--") && arg[arg.indexOf(a) - 1] !== "--rapor");
if (!yol) { console.error("Kullanım: veri-tasi <sqlite-dosyası> [--uygula] [--anonim] [--rapor rapor.json]"); process.exit(2); }
const raporYolu = arg.includes("--rapor") ? arg[arg.indexOf("--rapor") + 1] : undefined;
const havuz = havuzOlustur(pgYapilandirmasi());
try {
  const r = await tasimaCalistir(havuz, { yol, uygula: arg.includes("--uygula"), anonim: arg.includes("--anonim"), kopyala: !arg.includes("--kopya-yok"), karsilastir: !arg.includes("--karsilastirma-yok") });
  console.log(raporMetni(r));
  if (raporYolu) writeFileSync(raporYolu, JSON.stringify(r, null, 2), "utf8");
  process.exitCode = r.basarili ? 0 : 1;
} finally {
  await havuz.end();
}
