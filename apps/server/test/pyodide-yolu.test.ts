/**
 * Tarayıcı içi Python (Pyodide) dosya yolu ve işçi güvenlik kuralı:
 * - /uygulama/pyodide/<ad> yalnız güvenli adlarla, yalnız o klasörden servis edilir (yol gezme yok); yoksa 404.
 * - Betik işçisi ve pyodide dosyaları AĞSIZ kuralla (connect-src 'none') servis edilir; ana uygulama kuralı gevşemez.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BETIK_ISCI_CSP, PYODIDE_KLASOR, WEB_CSP, webUygulamaYaniti } from "../src/web-uygulama.js";

const klasor = fileURLToPath(PYODIDE_KLASOR);
const varMiydi = existsSync(klasor);
const deneme = `${klasor}zz-deneme.json`;

describe("Pyodide yolu", () => {
  beforeAll(() => { mkdirSync(klasor, { recursive: true }); writeFileSync(deneme, "{}"); });
  afterAll(() => { rmSync(deneme, { force: true }); if (!varMiydi) rmSync(klasor, { recursive: true, force: true }); });

  it("var olan güvenli dosya ağsız kuralla ve doğru türle gelir", () => {
    const y = webUygulamaYaniti("/uygulama/pyodide/zz-deneme.json") as { govde: Buffer; tur: string; csp?: string };
    expect(y.tur).toMatch(/application\/json/);
    expect(y.csp).toBe(BETIK_ISCI_CSP);
  });
  it("yol gezme, gizli/alt klasör ve olmayan dosya 404 (yok)", () => {
    for (const yol of ["/uygulama/pyodide/..%2F..%2Fpackage.json", "/uygulama/pyodide/../index.html", "/uygulama/pyodide/a/b", "/uygulama/pyodide/.gizli", "/uygulama/pyodide/yok.wasm", "/uygulama/pyodide/"]) {
      const y = webUygulamaYaniti(yol);
      expect(y && "yok" in y, yol).toBe(true);
    }
  });
  it("derlenmiş betik işçisi (varsa) ağsız kuralla, diğer dosyalar ana kuralla servis edilir", () => {
    const kokKlasor = fileURLToPath(new URL("../public-app/assets/", import.meta.url));
    if (!existsSync(kokKlasor)) return;   // web derlemesi yoksa atla
    const isci = readdirSync(kokKlasor).find((d) => /^betik-isci-[A-Za-z0-9_-]+\.js$/.test(d));
    if (!isci) return;
    expect((webUygulamaYaniti(`/uygulama/assets/${isci}`) as { csp?: string }).csp).toBe(BETIK_ISCI_CSP);
    const diger = readdirSync(kokKlasor).find((d) => d.endsWith(".js") && !d.startsWith("betik-isci-"))!;
    expect((webUygulamaYaniti(`/uygulama/assets/${diger}`) as { csp?: string }).csp).toBeUndefined();
  });
  it("ağsız kural: bağlantı yok, yalnız kendi betik + wasm; ana uygulama kuralı ayrı kalır", () => {
    expect(BETIK_ISCI_CSP).toMatch(/connect-src 'none'/);
    expect(BETIK_ISCI_CSP).toMatch(/default-src 'none'/);
    expect(BETIK_ISCI_CSP).toMatch(/script-src 'self' 'wasm-unsafe-eval'/);
    expect(BETIK_ISCI_CSP).not.toMatch(/unsafe-eval'(?!\s*;)|https?:/);
    expect(WEB_CSP).not.toMatch(/wasm-unsafe-eval/);
  });
});
