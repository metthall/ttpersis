import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-ignore — tipsiz .mjs
import { coz, sifrele } from "../scripts/yedek-ortak.mjs";

const PAROLA = "deneme-parolasi-uydurma";
describe("yedek şifreleme", () => {
  const k = mkdtempSync(join(tmpdir(), "tt-sifre-")), y = (ad: string) => join(k, ad);
  afterAll(() => rmSync(k, { recursive: true, force: true }));

  it.each([0, 1, 300_000])("%i baytlık dosya şifrelenip aynen geri açılır", async (boy) => {
    const veri = Buffer.alloc(boy, "TT yedek ");
    writeFileSync(y("duz"), veri);
    await sifrele(y("duz"), y("sifreli"), PAROLA);
    await coz(y("sifreli"), y("geri"), PAROLA);
    expect(readFileSync(y("geri")).equals(veri)).toBe(true);
  });
  it("yanlış parola, bozulmuş ya da yarım dosya kabul edilmez", async () => {
    writeFileSync(y("duz"), Buffer.alloc(200_000, 7));
    await sifrele(y("duz"), y("sifreli"), PAROLA);
    await expect(coz(y("sifreli"), y("g1"), `${PAROLA}x`)).rejects.toThrow(/Çözülemedi/);
    const b = readFileSync(y("sifreli"));
    writeFileSync(y("yarim"), b.subarray(0, 150_000));
    await expect(coz(y("yarim"), y("g2"), PAROLA)).rejects.toThrow(/Çözülemedi/);
    b[100_000]! ^= 1; writeFileSync(y("bozuk"), b);
    await expect(coz(y("bozuk"), y("g3"), PAROLA)).rejects.toThrow(/Çözülemedi/);
    writeFileSync(y("baska"), "yedek değil");
    await expect(coz(y("baska"), y("g4"), PAROLA)).rejects.toThrow(/tanınmadı/);
  });
});
