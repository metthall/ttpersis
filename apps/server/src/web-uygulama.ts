/**
 * Tarayıcı sürümü (masaüstü arayüzünün web derlemesi) statik servisi: `npm run web:build` çıktısı apps/server/public-app.
 * Yol gezintisi yok: ana sayfa, açıkça listelenen simgeler ve güvenli asset yolları kabul edilir.
 */
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";

const KLASOR = new URL("../public-app/", import.meta.url);
const WEB_SIMGELERI = new Set(["favicon.ico", "favicon-32.png", "favicon-32-koyu.png", "apple-touch-icon.png"]);
const TURLER: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2",
  ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json; charset=utf-8", ".map": "application/json; charset=utf-8",
};
/** Arayüz scriptleri kendi sunucusundan; AG Grid/React satır içi stil kullanır. Dış adrese bağlantı yok. */
export const WEB_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

/**
 * Tarayıcı içi Python (Pyodide) işçisi: kullanıcı betiği burada çalışır. Bu işçiye verilen kural AĞ BAĞLANTISINI TAMAMEN KAPATIR
 * (connect-src 'none': fetch / XHR / WebSocket yok → API'ye, oturuma, dışarıya erişemez); yalnız kendi sunucusundan betik (script) ve WebAssembly yüklenebilir.
 * Dosyalar işçiye ana sayfa üzerinden, yalnız /uygulama/pyodide/ altından verilir (bkz. betik-pyodide.ts).
 */
export const BETIK_ISCI_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; frame-ancestors 'none'";
export const PYODIDE_KLASOR = new URL("../pyodide/", import.meta.url);
const PYODIDE_DOSYA = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,150}$/;
const PYODIDE_TURLER: Record<string, string> = { ".wasm": "application/wasm", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".zip": "application/zip", ".whl": "application/octet-stream" };

export type WebYanit = { govde: Buffer; tur: string; csp?: string; onbellek?: string } | { yonlendir: string } | { yok: true } | null;

export function webUygulamaYaniti(yolAdi: string): WebYanit {
  if (yolAdi === "/uygulama") return { yonlendir: "/uygulama/" };
  if (yolAdi !== "/uygulama/" && !yolAdi.startsWith("/uygulama/")) return null;
  const py = /^\/uygulama\/pyodide\/([^/]+)$/.exec(yolAdi);
  if (py) {
    const ad = py[1]!;
    const url = new URL(ad, PYODIDE_KLASOR);
    if (!PYODIDE_DOSYA.test(ad) || ad.includes("..") || !existsSync(url)) return { yok: true };
    return { govde: readFileSync(url), tur: PYODIDE_TURLER[extname(ad)] ?? "application/octet-stream", csp: BETIK_ISCI_CSP, onbellek: "public, max-age=86400" };
  }
  let dosya: string;
  if (yolAdi === "/uygulama/" || yolAdi === "/uygulama/web.html") dosya = "web.html";
  else if (WEB_SIMGELERI.has(yolAdi.slice("/uygulama/".length))) dosya = yolAdi.slice("/uygulama/".length);
  else if (/^\/uygulama\/assets\/[A-Za-z0-9._-]+$/.test(yolAdi) && !yolAdi.includes("..")) dosya = yolAdi.slice("/uygulama/".length);
  else return { yok: true };
  const url = new URL(dosya, KLASOR);
  if (!existsSync(url)) {
    if (dosya === "web.html") return { govde: Buffer.from(DERLENMEDI, "utf8"), tur: TURLER[".html"]! };
    return { yok: true };
  }
  return { govde: readFileSync(url), tur: TURLER[extname(dosya)] ?? "application/octet-stream", ...(/^assets\/betik-isci-[A-Za-z0-9_-]+\.js$/.test(dosya) ? { csp: BETIK_ISCI_CSP } : {}) };
}

const DERLENMEDI = `<!doctype html><meta charset="utf-8"><title>TT Persis</title><body style="font-family:sans-serif;padding:2rem"><h1>Arayüz henüz derlenmemiş</h1><p>Sunucu klasöründe şu komutu bir kez çalıştırın, sonra sayfayı yenileyin:</p><pre>npm run web:build</pre></body>`;
