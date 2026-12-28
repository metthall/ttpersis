// .env.local'ı (varsa) okuyan küçük yardımcı: ortam değişkenleri dosyadan üstündür. Değerleri YAZDIRMAZ.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function envOku(depo, ortam = process.env) {
  const d = {};
  const yol = join(depo, ".env.local");
  if (existsSync(yol)) {
    for (const s of readFileSync(yol, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(s);
      if (m && !s.trim().startsWith("#")) d[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
    }
  }
  return { ...d, ...Object.fromEntries(Object.entries(ortam).filter(([k, v]) => k.startsWith("TT_") && v)) };
}
