import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-ignore — tipsiz .mjs
import { paketKlasoruBul, paketOku } from "../scripts/eve-ortak.mjs";

let ust: string;
const paket = (ad: string) => {
  const d = join(ust, ad); mkdirSync(d);
  writeFileSync(join(d, "kimlik.json"), "{}"); writeFileSync(join(d, "veri.hryedek"), "x");
  return d;
};
beforeEach(() => { ust = mkdtempSync(join(tmpdir(), "eve paket ")); });
afterEach(() => rmSync(ust, { recursive: true, force: true }));

describe("paket klasörü yolu", () => {
  it("tırnaklı yol, içindeki dosya ve tek paketli üst klasör kabul edilir", () => {
    const d = paket("eve-1");
    for (const y of [d, `"${d}"`, ` "${d}" `, join(d, "kimlik.json"), `"${join(d, "veri.hryedek")}"`, ust, `"${ust}"`]) expect(paketKlasoruBul(y)).toBe(d);
  });
  it("birden çok paket varsa adlarını yazıp durur", () => {
    paket("eve-1"); paket("eve-2");
    expect(() => paketKlasoruBul(ust)).toThrow(/eve-1.*eve-2/);
  });
  it("olmayan klasörde açık mesaj verir", () => {
    expect(() => paketOku(join(ust, "yok"))).toThrow(/böyle bir klasör yok/);
  });
});
