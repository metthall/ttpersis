import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { copyFileSync, existsSync, mkdirSync, unlinkSync } from "node:fs";
import type { Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

const havuz = { query: async () => ({ rows: [] }) } as unknown as Havuz;
let acik: { durdur(): Promise<void> } | undefined;
const testSimgeleri: URL[] = [];
beforeAll(() => {
  // Testler web derlemesi olmadan da çalışır; yalnız eksik simge fikstürleri hazırlanır.
  const hedef = new URL("../public-app/", import.meta.url);
  mkdirSync(hedef, { recursive: true });
  for (const ad of ["favicon.ico", "favicon-32.png", "favicon-32-koyu.png", "apple-touch-icon.png"]) {
    const yol = new URL(ad, hedef);
    if (!existsSync(yol)) { copyFileSync(new URL(`../../desktop/src/renderer/public/${ad}`, import.meta.url), yol); testSimgeleri.push(yol); }
  }
});
afterAll(() => { for (const yol of testSimgeleri) unlinkSync(yol); });
afterEach(async () => { await acik?.durdur(); acik = undefined; });
async function baslat() {
  const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog });
  acik = s; const a = await s.baslat(); return `http://127.0.0.1:${a.port}`;
}

describe("tarayıcı sürümü statik servisi (/uygulama/)", () => {
  it("/uygulama → /uygulama/ yönlendirmesi; sayfa CSP ile gelir (derlenmemişse açıklayıcı sayfa)", async () => {
    const t = await baslat();
    const y = await fetch(`${t}/uygulama`, { redirect: "manual" });
    expect(y.status).toBe(302); expect(y.headers.get("location")).toBe("/uygulama/");
    const r = await fetch(`${t}/uygulama/`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/text\/html/);
    const csp = r.headers.get("content-security-policy")!;
    expect(csp).toContain("script-src 'self'"); expect(csp).toContain("connect-src 'self'"); expect(csp).not.toMatch(/unsafe-eval/); expect(csp).toContain("frame-ancestors 'none'");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });
  it("yol gezintisi ve beyaz liste dışı yollar 404; yalnız GET", async () => {
    const t = await baslat();
    for (const yol of ["/uygulama/assets/../../.env.local", "/uygulama/assets/%2e%2e%2f%2e%2e%2fpackage.json", "/uygulama/..%2fpackage.json", "/uygulama/assets/olmayan.js", "/uygulama/baska.html", "/uygulama/assets/a/b.js"]) {
      const r = await fetch(`${t}${yol}`);
      expect(r.status, yol).toBe(404);
    }
    expect((await fetch(`${t}/uygulama/`, { method: "POST" })).status).not.toBe(200);
  });
  it("web sekme simgeleri doğru türle gelir; diğer kök dosyaları açılmaz", async () => {
    const t = await baslat();
    for (const [ad, tur] of [["favicon.ico", "image/x-icon"], ["favicon-32.png", "image/png"], ["favicon-32-koyu.png", "image/png"], ["apple-touch-icon.png", "image/png"]]) {
      const r = await fetch(`${t}/uygulama/${ad}`);
      expect(r.status, ad).toBe(200);
      expect(r.headers.get("content-type"), ad).toBe(tur);
      expect((await r.arrayBuffer()).byteLength, ad).toBeGreaterThan(100);
    }
    for (const ad of ["package.json", ".env.local", "favicon.ico/ek", "favicon-32.png.bak"]) {
      expect((await fetch(`${t}/uygulama/${ad}`)).status, ad).toBe(404);
    }
  });
});
