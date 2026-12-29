// Database ekranı için salt okunur PostgreSQL rolünü kurar (bir kez; yeni tablo eklenen güncellemelerden sonra tekrar çalıştırılabilir).
// Kullanım: npm run db-rol-kur -w @bordro/server
// PostgreSQL YÖNETİCİ parolasını sorar (ekranda görünmez; hiçbir yere yazılmaz). Üretilen rol adı config/server.env'e, parolası
// config/secrets/db-readonly-password dosyasına yazılır (git'e girmez; .env.local kullanılıyorsa ikisi de oraya), ekrana BASILMAZ. Sonra sunucuyu yeniden başlatın.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ayarYaz } from "../../../packages/db-pg/src/ayar-dosyasi.mjs";
import { ortam } from "./yedek-ortak.mjs";

const kok = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const env = ortam(kok);
const iste = (soru, gizli) => new Promise((ok) => {
  process.stdout.write(soru);
  const girdi = process.stdin;
  let s = "";
  if (gizli && girdi.isTTY) girdi.setRawMode(true);
  girdi.resume(); girdi.setEncoding("utf8");
  const oku = (ch) => {
    for (const c of ch) {
      if (c === "\r" || c === "\n") { girdi.off("data", oku); if (gizli && girdi.isTTY) girdi.setRawMode(false); girdi.pause(); process.stdout.write("\n"); return ok(s); }
      if (c === "\u0003") process.exit(130);
      if (c === "\u007f" || c === "\b") s = s.slice(0, -1); else s += c;
    }
  };
  girdi.on("data", oku);
});

const yUser = env.TT_DB_ADMIN_USER || (await iste("PostgreSQL yönetici kullanıcı adı (ör. postgres): ", false)).trim();
const yPass = env.TT_DB_ADMIN_PASSWORD ?? (await iste("PostgreSQL yönetici parolası (görünmez): ", true));
const rol = env.TT_DB_READONLY_USER?.trim() || "hrstudio_okuma";
const parola = randomBytes(24).toString("hex");

// Kurulum mantığı TypeScript modülünde; tsx ile çalıştırılır (parolalar komut satırına değil ortam değişkenine konur).
const r = spawnSync(process.execPath, ["--import", "tsx", join(kok, "apps/server/src/db-okuma-rol-calistir.ts")], {
  stdio: ["ignore", "inherit", "inherit"], cwd: kok,
  env: { ...process.env, TT_DB_ADMIN_USER: yUser, TT_DB_ADMIN_PASSWORD: yPass, TT_OKUMA_ROL: rol, TT_OKUMA_PAROLA: parola },
});
if (r.status !== 0) { console.error("Rol kurulamadı; ayar dosyaları değiştirilmedi."); process.exit(r.status ?? 1); }

const yazilan = ayarYaz(kok, { TT_DB_READONLY_USER: rol, TT_DB_READONLY_PASSWORD: parola });
console.log(`Tamam: salt okunur rol (${rol}) kuruldu; yazılan dosyalar: ${yazilan.join(", ")}. Sunucuyu yeniden başlatın.`);
