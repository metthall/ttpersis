/** İstemci iptali: bekleyen iş hemen bırakılır, işçi süreci öldürülür, başkalarının işi yeni süreçte sürer; sonraki iş bloklanmaz. */
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IptalEdildi, PythonIsci } from "../src/cikti/isci.js";

// Python işçisi gibi satır satır JSON-RPC konuşan ve işleri SIRAYLA yapan sahte işçi (yavas: 30 sn, hizli: hemen).
const SAHTE = `
const rl = require("readline").createInterface({ input: process.stdin });
let zincir = Promise.resolve();
rl.on("line", (s) => { const i = JSON.parse(s); zincir = zincir.then(() => new Promise((ok) => {
  const bekle = i.yontem === "yavas" ? 30000 : 0;
  setTimeout(() => { process.stdout.write(JSON.stringify({ id: i.id, sonuc: { pid: process.pid } }) + "\\n"); ok(); }, bekle);
})); });
`;
let klasor = ""; let betik = "";
beforeAll(() => { klasor = mkdtempSync(join(tmpdir(), "isci-iptal-")); betik = join(klasor, "sahte.cjs"); writeFileSync(betik, SAHTE); });
afterAll(() => rmSync(klasor, { recursive: true, force: true }));
const yeni = () => new PythonIsci(() => ({ cmd: process.execPath, args: [betik] }));
const canliMi = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const bekle = (ms: number) => new Promise((x) => setTimeout(x, ms));

describe("İşçi çağrısı iptali", () => {
  it("önceden iptal edilmiş sinyalle süreç hiç başlatılmaz", async () => {
    const i = yeni(); const ac = new AbortController(); ac.abort();
    await expect(i.cagir("hizli", {}, 5000, { signal: ac.signal })).rejects.toBeInstanceOf(IptalEdildi);
    i.durdur();
  });

  it("yavaş okuma iptal edilince hemen reddedilir ve sonraki okuma bloklanmaz (süreç yenilenir)", async () => {
    const i = yeni(); const ac = new AbortController();
    const ilk = await i.cagir<{ pid: number }>("hizli");               // süreci başlat, pid'i öğren
    const yavas = i.cagir("yavas", {}, 60_000, { signal: ac.signal });
    const t = Date.now(); await bekle(150); ac.abort();
    await expect(yavas).rejects.toBeInstanceOf(IptalEdildi);
    expect(Date.now() - t).toBeLessThan(2000);
    const sonra = await i.cagir<{ pid: number }>("hizli", {}, 5000);       // 30 sn'lik iş beklenmeden cevap gelmeli
    expect(Date.now() - t).toBeLessThan(5000);
    expect(sonra.pid).not.toBe(ilk.pid);                                  // yeni süreç
    await bekle(300); expect(canliMi(ilk.pid)).toBe(false);               // eski süreç öldürüldü
    i.durdur();
  }, 20_000);

  it("iptal edilen iş başkasının işini öldürmez: kuyruktaki iş yeni süreçte yeniden gönderilir ve cevaplanır", async () => {
    const i = yeni(); const ac = new AbortController();
    await i.cagir("hizli");
    const yavas = i.cagir("yavas", {}, 60_000, { signal: ac.signal });
    const baskasi = i.cagir<{ pid: number }>("hizli", {}, 10_000);          // yavaşın ARKASINDA sıraya girer (işçi sırayla çalışır)
    await bekle(150); ac.abort();
    await expect(yavas).rejects.toBeInstanceOf(IptalEdildi);
    await expect(baskasi).resolves.toMatchObject({ pid: expect.any(Number) });
    i.durdur();
  }, 20_000);

  it("iş zaten bittiyse sonradan gelen iptal bir şey bozmaz", async () => {
    const i = yeni(); const ac = new AbortController();
    const r = await i.cagir<{ pid: number }>("hizli", {}, 5000, { signal: ac.signal });
    ac.abort();
    await expect(i.cagir("hizli", {}, 5000)).resolves.toMatchObject({ pid: r.pid });   // aynı süreç, öldürülmedi
    i.durdur();
  });
});
