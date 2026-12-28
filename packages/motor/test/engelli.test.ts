import { describe, expect, it } from "vitest";
import { engelliTahakkuk } from "../src/index.js";

describe("Belge 01 kanun 14857 tahakkuk yuvarlaması (sentetik matrahlar)", () => {
  it.each([
    ["90042.71", 60, "0.05", "4502.14", "11065.05", "19324.36"],
    ["80712.92", 30, "0.02", "1614.26", "6523.43", "23138.57"],
    ["50103.87", 30, "0.02", "1002.07", "6523.43", "11889.75"],
    ["59245.06", 30, "0.02", "1184.90", "6523.43", "15249.13"],
  ] as const)("PEK %s", (pek, gun, oran, ind5510, ind4857, odenecek) => {
    // İki sigortalı belgede fişin toplam matrahını, ikisi de taban üstünde olacak şekilde böl.
    const satirlar = gun === 60 ? [{ pek: "45021.35", gun: 30 }, { pek: "45021.36", gun: 30 }] : [{ pek, gun }];
    expect(engelliTahakkuk(2026, 10, oran, satirlar)).toMatchObject({ ind5510, ind4857, odenecek });
  });
});
