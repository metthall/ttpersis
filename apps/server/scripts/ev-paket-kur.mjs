// `npm run ev` derlemeden önce eksik/yeni paketleri kurar (package-lock.json, node_modules'tan yeniyse).
// Böylece yeni bir bağımlılık eklenince ev bilgisayarında "Can't resolve ..." hatası çıkmaz.
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { KOK } from "./eve-ortak.mjs";

const kilit = join(KOK, "package-lock.json");
const kurulu = join(KOK, "node_modules", ".package-lock.json");
const eksik = !existsSync(kurulu) || (existsSync(kilit) && statSync(kilit).mtimeMs > statSync(kurulu).mtimeMs + 1000);
if (!eksik) process.exit(0);
console.log("  Paketler güncel değil; npm ci çalışıyor (birkaç dakika sürebilir)...");
try {
  execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--no-audit", "--no-fund"], {
    cwd: KOK, stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, ELECTRON_SKIP_BINARY_DOWNLOAD: "1" },
  });
} catch {
  console.error("npm ci başarısız oldu. Çalışan bir sunucu/uygulama node_modules'u kilitliyor olabilir; kapatıp yeniden deneyin.");
  process.exit(1);
}
