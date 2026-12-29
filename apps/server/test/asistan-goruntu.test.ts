/** Ekran görüntüsünde TC ve IBAN karartma: gerçek yazı okuyucu, uydurma numaralar (test/fikstur/asistan-goruntu.png). */
import { readFileSync } from "node:fs";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { afterAll, describe, expect, it } from "vitest";
import { gizliKelimeler, goruntuAl, goruntuBeklet, goruntuBirak, goruntuSuz, okuyucuKapat, type Kelime } from "../src/ai/goruntu.js";

/** "|" yeni sütun (geniş boşluk), " " aynı numaranın devamı. */
const satir = (m: string): Kelime[] => {
  let x = 0; const l: Kelime[] = [];
  for (const s of m.split("|")) { for (const k of s.trim().split(" ")) { l.push({ metin: k, kutu: { x0: x, y0: 0, x1: x + k.length * 7, y1: 12 } }); x += k.length * 7 + 4; } x += 30; }
  return l;
};
const gizli = (m: string) => gizliKelimeler(satir(m)).sort((a, b) => a.kutu.x0 - b.kutu.x0).map((k) => k.metin).join(" ");

describe("Asistan görüntüsü", () => {
  afterAll(() => okuyucuKapat());

  it.each([
    ["Personel A | 10000000146 | 30", "10000000146"], ["1OOOOOOO146", "1OOOOOOO146"], ["TR330006100519786457841326 | 28.075,50", "TR330006100519786457841326"],
    ["10000000146 | TRO7 0469 9800 60177 7891 0776 70 | 2026", "10000000146 TRO7 0469 9800 60177 7891 0776 70"], ["33 0006 1005 1978 6457 8413 26", "33 0006 1005 1978 6457 8413 26"], ["100 000 001 46", "100 000 001 46"],
  ])("karartır: %s", (m, b) => expect(gizli(m)).toBe(b));
  it.each(["28.075,50 | 1.228.000,75 | 30 | 2026-11", "01.11.2026 | 0532 123 45 67", "2023 | 2024 | 2025 | 2026 | 2027", "Toplam 1250 kişi", "TRABZON 2026"])("dokunmaz: %s", (m) => expect(gizli(m)).toBe(""));

  it("koyu temalı ekran görüntüsünde numaralar kararır, tarih ve tutar kalır", async () => {
    const ham = readFileSync(new URL("fikstur/asistan-goruntu.png", import.meta.url)), { jpeg: j, gizlenen } = await goruntuSuz(ham), d = jpeg.decode(j), o = PNG.sync.read(ham);
    expect(gizlenen).toBeGreaterThan(3);
    const siyah = (g: { data: Uint8Array; width: number }, [x0, y0, x1, y1]: number[]) => { let s = 0, n = 0; for (let y = y0! + 3; y < y1! - 3; y++) for (let x = x0!; x < x1!; x++) { n++; if (g.data[(y * g.width + x) * 4]! < 14) s++; } return s / n; };
    for (const k of [[134, 47, 232, 64], [262, 47, 497, 64], [134, 77, 232, 94], [262, 77, 524, 94]]) { expect(siyah(o, k)).toBe(0); expect(siyah(d, k)).toBeGreaterThan(0.95); }
    for (const k of [[554, 47, 633, 64], [663, 47, 734, 64], [554, 77, 633, 94], [663, 77, 756, 94]]) expect(siyah(d, k)).toBeLessThan(0.05);
  }, 60_000);

  it("PNG olmayan, büyük ya da bozuk görüntü reddedilir", async () => {
    const buyuk = new PNG({ width: 2001, height: 1 });
    for (const b of [Buffer.from("merhaba"), PNG.sync.write(buyuk), PNG.sync.write(new PNG({ width: 9, height: 9 })).subarray(0, 40)]) await expect(goruntuSuz(b)).rejects.toMatchObject({ durum: 422 });
  });

  it("bekleyen görüntüyü yalnız sahibi alır", () => {
    const id = goruntuBeklet(1, Buffer.from("x"));
    expect(goruntuAl(1, id)).toBe("eA==");
    expect(() => goruntuAl(2, id)).toThrow("yeniden ekleyin");
    goruntuBirak([id]);
    expect(() => goruntuAl(1, id)).toThrow();
  });
});
