import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { request as httpsIstek } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

// Sahte havuz: SELECT 1 başarılı; sema_surumu yok (to_regclass false) → "sema-geride"
const sahteHavuz = (calisir: boolean): Havuz =>
  ({ query: async (sql: string) => {
    if (!calisir) throw new Error("bağlantı yok");
    return { rows: [{ var: false }] };
  } }) as unknown as Havuz;

let acik: { durdur(): Promise<void> } | undefined;
afterEach(async () => { await acik?.durdur(); acik = undefined; });

async function baslat(havuz: Havuz) {
  const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: null }, havuz, log: sessizLog });
  acik = s;
  const a = await s.baslat();
  return `http://127.0.0.1:${a.port}`;
}

describe("sunucu iskeleti", () => {
  it("veritabanı yoksa sağlık 503 ve ayrıntı sızdırmaz", async () => {
    const r = await fetch(`${await baslat(sahteHavuz(false))}/api/saglik`);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ durum: "veritabani-yok" });
  });
  it("şema geride ise sağlık 503 'sema-geride' der", async () => {
    const r = await fetch(`${await baslat(sahteHavuz(true))}/api/saglik`);
    expect(r.status).toBe(503);
    expect((await r.json()).durum).toBe("sema-geride");
  });
  it("güvenlik başlıkları, istek kimliği; bilinmeyen yol 404; yanlış yöntem 405; asistan oturumsuz 401", async () => {
    const taban = await baslat(sahteHavuz(true));
    const r = await fetch(`${taban}/api/yok`);
    expect(r.status).toBe(404);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-istek-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.headers.get("strict-transport-security")).toBeNull(); // düz HTTP'de HSTS yok
    const m = await fetch(`${taban}/api/saglik`, { method: "POST" });
    expect(m.status).toBe(405);
    expect(m.headers.get("allow")).toBe("GET");
    expect((await fetch(`${taban}/api/ai/durum`)).status).toBe(401);
  });
});

function opensslVar(): boolean {
  try { execFileSync("openssl", ["version"], { stdio: "ignore" }); return true; } catch { return false; }
}

describe.skipIf(!opensslVar())("HTTPS", () => {
  it("TLS ile dinler, HSTS gönderir", async () => {
    const k = mkdtempSync(join(tmpdir(), "tls-"));
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-keyout", join(k, "k.key"), "-out", join(k, "c.pem"),
      "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { stdio: "ignore" });
    const cert = readFileSync(join(k, "c.pem"));
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: { cert, key: readFileSync(join(k, "k.key")) } }, havuz: sahteHavuz(false), log: sessizLog });
    acik = s;
    const a = await s.baslat();
    const sonuc = await new Promise<{ durum: number; hsts: string | undefined }>((coz, red) => {
      const r = httpsIstek({ host: "127.0.0.1", port: a.port, path: "/api/saglik", ca: cert, servername: "localhost" }, (y) => {
        y.resume();
        y.on("end", () => coz({ durum: y.statusCode!, hsts: y.headers["strict-transport-security"] as string | undefined }));
      });
      r.on("error", red);
      r.end();
    });
    expect(sonuc.durum).toBe(503);
    expect(sonuc.hsts).toContain("max-age");
  });
});
