import { describe, expect, it } from "vitest";
import { hesapla, type BordroGirdi } from "../src/hesap.js";
import { parametre } from "../src/parametreler.js";
import { D } from "../src/yuvarlama.js";

// Kurgusal test tavanı: yıl geçişine odaklanır, 2027 mevzuat parametresi varsaymaz.
const p = { ...parametre(2026, 12), sgkTavan: D(100_000) };
const hesap = (yil: number, ay: number, ucret: number, ek: Partial<BordroGirdi> = {}) =>
  hesapla({ yil, ay, ucret, tahakkukSekli: "BRÜT", primGunu: 30, ...ek }, p);
const prim = (tutar: number) => ({ ad: "İKRAMİYE", tutar, brutMu: true, sgkDevirUygun: true });

describe("Devreden SGK", () => {
  it("Aralık bakiyesini Ocak ve Şubat'a taşır, Mart'a bırakmaz", () => {
    const aralik = hesap(2026, 12, 90_000, { odemeler: [prim(40_000)] });
    expect(aralik.sgkMatrahi.toFixed(2)).toBe("100000.00");
    expect(aralik.sgkDevirYeni.toFixed(2)).toBe("30000.00");
    const ocak = hesap(2027, 1, 85_000, { sgkDevir: aralik.sgkDevirKalan });
    expect(ocak.sgkDevirKullanilan.toFixed(2)).toBe("15000.00");
    expect(ocak.brutToplam.toFixed(2)).toBe("85000.00");
    expect(ocak.sgkDevirKalan.map(k => [k.yil, k.ay, k.tutar.toFixed(2)])).toEqual([[2026, 12, "15000.00"]]);
    const subat = hesap(2027, 2, 92_000, { sgkDevir: ocak.sgkDevirKalan });
    expect(subat.sgkDevirKullanilan.toFixed(2)).toBe("8000.00");
    expect(subat.sgkDevirKalan).toEqual([]);
    expect(hesap(2027, 3, 90_000, { sgkDevir: ocak.sgkDevirKalan }).sgkDevirKullanilan.isZero()).toBe(true);
  });

  it("normal ücretin ve işaretlenmemiş ek ödemenin aşımını taşımaz", () => {
    const r = hesap(2026, 12, 120_000, { odemeler: [{ ad: "EK ÖDEME", tutar: 5_000, brutMu: true }] });
    expect(r.sgkDevirYeni.isZero()).toBe(true);
    expect(r.sgkDevirKalan).toEqual([]);
  });

  it("yalnız SGK'ya tabi ve istisnayı aşan uygun ödeme kısmını taşır", () => {
    const r = hesap(2026, 12, 110_000, { odemeler: [
      { ...prim(5_000), sgkIstisna: 3_000 },
      { ...prim(10_000), sgkLi: false },
    ] });
    expect(r.sgkDevirYeni.toFixed(2)).toBe("2000.00");
  });

  it("eski bakiyeyi önce kullanır; aynı ayın bakiyesini ikinci satırda tüketmez", () => {
    const r = hesap(2027, 1, 92_000, { sgkDevir: [
      { yil: 2027, ay: 1, tutar: 1_000 }, { yil: 2026, ay: 12, tutar: 10_000 }, { yil: 2026, ay: 11, tutar: 6_000 },
    ] });
    expect(r.sgkDevirKullanilan.toFixed(2)).toBe("8000.00");
    expect(r.sgkDevirKalan.map(k => [k.ay, k.tutar.toFixed(2)])).toEqual([[12, "8000.00"], [1, "1000.00"]]);
  });

  it("prim günü yoksa eski bakiyeden matraha ekleme yapmaz", () => {
    const r = hesap(2027, 1, 90_000, { primGunu: 0, sgkDevir: [{ yil: 2026, ay: 12, tutar: 5_000 }] });
    expect(r.sgkMatrahi.isZero()).toBe(true);
    expect(r.sgkDevirKalan[0]?.tutar.toFixed(2)).toBe("5000.00");
  });
});
