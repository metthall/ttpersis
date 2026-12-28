/**
 * HTML → PDF: bilgisayarda kurulu Edge/Chrome görünmeden çalıştırılır (Windows'ta Edge hep vardır; ağ portu açılmaz, dosya üzerinden çalışır).
 * Böylece masaüstü sürümünün PDF şablonları sunucuda da aynı görünür. Tarayıcı bulunamaz ya da başlatılamazsa `null` döner:
 * çıktı o zaman HTML olarak saklanır ve kullanıcının kendi tarayıcısında yazdırma penceresiyle PDF yapılır (`api-istemci.ts` ciktiIndir).
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const win = process.platform === "win32";
const SURE_MS = 90_000;
/** Başlatılamayan tarayıcı her çıktıda yeniden beklenmesin. */
const ARA_MS = 60 * 60_000;
let tekrarDene = 0;

export function tarayiciBul(): string | null {
  const ayar = process.env.TT_TARAYICI?.trim();
  if (ayar) return existsSync(ayar) ? ayar : null;
  const kokler = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter((x): x is string => !!x);
  const adaylar = win
    ? ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"].flatMap((y) => kokler.map((k) => join(k, y)))
    : ["/usr/bin/chromium", "/usr/bin/google-chrome", "/opt/pw-browsers/chromium"];
  return adaylar.find((y) => existsSync(y)) ?? null;
}

function calistir(exe: string, args: string[]): Promise<void> {
  // Sunucunun parola ve anahtarları (TT_*, PG*) tarayıcı sürecine geçirilmez
  const env = Object.fromEntries(Object.entries(process.env).filter(([a]) => !/^(TT_|PG)/i.test(a)));
  return new Promise((coz, reddet) => {
    const p = spawn(exe, args, { stdio: "ignore", windowsHide: true, env });
    const z = setTimeout(() => {
      if (win && p.pid) spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      else p.kill("SIGKILL");
      reddet(new Error("Tarayıcı süresinde bitirmedi"));
    }, SURE_MS);
    p.on("error", (e) => { clearTimeout(z); reddet(e); });
    p.on("exit", () => { clearTimeout(z); coz(); });
  });
}

export async function htmlPdf(html: string, hata: (mesaj: string) => void): Promise<Buffer | null> {
  const exe = tarayiciBul();
  if (!exe || Date.now() < tekrarDene) return null;
  const klasor = await mkdtemp(join(tmpdir(), "hrpdfh-"));
  try {
    const kaynak = join(klasor, "cikti.html"), hedef = join(klasor, "cikti.pdf");
    await writeFile(kaynak, html, "utf8");
    await calistir(exe, [
      "--headless", "--disable-gpu", "--no-first-run", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-pdf-header-footer",
      `--user-data-dir=${join(klasor, "profil")}`, ...(win ? [] : ["--no-sandbox"]),
      `--print-to-pdf=${hedef}`, pathToFileURL(kaynak).href,
    ]);
    const bayt = await readFile(hedef);
    if (bayt.subarray(0, 5).toString() !== "%PDF-") throw new Error("Tarayıcı PDF üretmedi");
    return bayt;
  } catch (e) {
    tekrarDene = Date.now() + ARA_MS;
    hata((e as Error).message);
    return null;
  } finally {
    await rm(klasor, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  }
}
