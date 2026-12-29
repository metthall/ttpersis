// Şirket içi HTTPS sertifikası (scripts/sertifika-uret.mjs): geçici klasöre üretir; gerçek ayar dosyasına ve Windows sertifika deposuna dokunmaz.
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:https";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Havuz } from "@bordro/db-pg";
import { sessizLog } from "../src/log.js";
import { sunucuOlustur } from "../src/sunucu.js";

const BETIK = fileURLToPath(new URL("../scripts/sertifika-uret.mjs", import.meta.url));

describe.skipIf(process.platform !== "win32")("sertifika üretimi", { timeout: 60_000 }, () => {
  let k: string, cikti: string, kok: X509Certificate;
  const oku = (...p: string[]): string => readFileSync(join(k, "s", ...p), "utf8");
  beforeAll(() => {
    k = mkdtempSync(join(tmpdir(), "sertifika-"));
    cikti = execFileSync(process.execPath, [BETIK, "--cikti", join(k, "s"), "--env", join(k, "server.env"), "--port", "8444", "--ip", "192.0.2.10", "--evet"], { encoding: "utf8" });
    kok = new X509Certificate(oku("ekip-kurulum", "HRStudio-Kok.crt"));
  }, 60_000);
  afterAll(() => rmSync(k, { recursive: true, force: true }));

  it("Windows'un gösterdiği parmak izi (sha1) yazılır; kaldırma dosyası doğru sertifikayı siler", () => {
    const iz = kok.fingerprint.replaceAll(":", "");
    expect(iz).toMatch(/^[0-9A-F]{40}$/);
    for (const metin of [cikti, oku("ekip-kurulum", "kok-sertifikayi-yukle.cmd"), oku("ekip-kurulum", "OKU-BENI.txt")]) expect(metin).toContain(iz);
    expect(oku("ekip-kurulum", "kok-sertifikayi-kaldir.cmd")).toContain(`-delstore Root ${iz}`);
  });

  it("ekip klasöründe özel anahtar yok; ayar ağdan dinlemeye geçer", () => {
    for (const f of readdirSync(join(k, "s", "ekip-kurulum"))) expect(oku("ekip-kurulum", f)).not.toContain("PRIVATE KEY");
    const env = readFileSync(join(k, "server.env"), "utf8");
    expect(env).toContain("TT_HOST=0.0.0.0");
    expect(env).toContain("TT_PORT=8444");
  });

  it("köke güvenen istemci bilgisayar adıyla ve IP ile bağlanır; güvenmeyen bağlanamaz", async () => {
    const havuz = { query: async () => { throw new Error("yok"); } } as unknown as Havuz;
    // Sunucu yalnız bu bilgisayardan dinlenir; sertifikadaki ad denetimi ayrıca `ad` ile yapılır.
    const s = sunucuOlustur({ cfg: { host: "127.0.0.1", port: 0, tls: { cert: Buffer.from(oku("sunucu-zincir.crt")), key: Buffer.from(oku("sunucu.key")) } }, havuz, log: sessizLog });
    const { port } = await s.baslat();
    const adUyar = (c: X509Certificate, ad: string): boolean => Boolean(/^\d/.test(ad) ? c.checkIP(ad) : c.checkHost(ad));
    const bagla = (ad: string, ca?: string): Promise<number | string> => new Promise((coz) => {
      request({
        host: "127.0.0.1", port, path: "/api/saglik", ca,
        checkServerIdentity: (_h, c) => (adUyar(new X509Certificate(c.raw), ad) ? undefined : new Error("ad uymuyor")),
      }, (y) => { y.resume(); coz(y.statusCode!); }).on("error", (e: NodeJS.ErrnoException) => coz(e.code ?? e.message)).end();
    });
    try {
      const ca = kok.toString();
      expect(await bagla(hostname().toLowerCase(), ca)).toBe(503); // veritabanı yok; yanıt geldi, bağlantı güvenli
      expect(await bagla("192.0.2.10", ca)).toBe(503);
      expect(await bagla("baska-ad", ca)).toBe("ad uymuyor");
      expect(await bagla(hostname().toLowerCase())).toBe("SELF_SIGNED_CERT_IN_CHAIN");
    } finally { await s.durdur(); }
  });
});
