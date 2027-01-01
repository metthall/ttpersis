import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { D, hesapla, istisnaLimiti, kidemTavani, kidemTazminati, parametre } from "../src/index.js";

describe("2027 yasal parametreleri", () => {
  it("asgari ücreti yıl boyunca doğru hesaplar", () => {
    const p = parametre(2027, 1);
    expect(p.baslangic).toBe("2027-01");
    expect(p.sgkTavan.toFixed(2)).toBe("386694.00");
    expect(p.gvDilimleri.slice(0, -1).map(([u]) => u.toString())).toEqual(["240000", "500000", "1900000", "6700000"]);
    for (let ay = 1; ay <= 12; ay++) {
      const devir = p.asgariGvMatrahi.times(ay - 1);
      const s = hesapla({ yil: 2027, ay, ucret: "42966", tahakkukSekli: "BRÜT", devirMatrah: devir, auDevirMatrah: devir });
      expect(s.netOdenecek.toFixed(2)).toBe("36521.10");
      expect(s.isciSgk.toFixed(2)).toBe("6015.24");
      expect(s.isciIssizlik.toFixed(2)).toBe("429.66");
    }
  });
  it("açıklanmayan kıdem tavanını ve doğrulanmayan istisnaları eski yıldan taşımaz", () => {
    expect(kidemTavani(2026, 12).toFixed(2)).toBe("73729.87");
    for (const ay of [1, 7, 12]) expect(() => kidemTavani(2027, ay)).toThrow("açıklanmadı");
    expect(() => kidemTazminati("2020-01-01", "2027-01-01", "50000")).toThrow("açıklanmadı");
    expect(istisnaLimiti("YOL", 2027, 1, { isGunu: 20 }).gv?.toString()).toBe("4000");
    for (const tur of ["YEMEK", "ÇOCUK", "AİLE"]) {
      expect(() => istisnaLimiti(tur, 2027, 1, { isGunu: 20, cocuk: 1, evli: true })).toThrow("doğrulanmadı");
    }
  });
  it("324 kurgusal vakada Python ile bütün sonuç alanları eşittir", () => {
    const cases = JSON.parse(readFileSync(new URL("./fixtures/parametre-2027.json", import.meta.url), "utf8"));
    const normal = (x: unknown): unknown => {
      if (typeof x === "string" && /^-?\d+(\.\d+)?$/.test(x)) return D(x).toString();
      if (Array.isArray(x)) return x.map(normal);
      if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, normal(v)]));
      return x;
    };
    expect(cases).toHaveLength(324);
    for (const [i, v] of cases.entries()) {
      expect(normal(JSON.parse(JSON.stringify(hesapla(v.girdi)))), `vaka ${i}`).toEqual(normal(v.sonuc));
    }
  });
});
