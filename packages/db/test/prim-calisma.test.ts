import { describe, expect, it } from "vitest";
import { primCalismaTutari } from "../src/prim-calisma.js";

const k = (ek: object = {}) => ({ ucretKurus: 3_333_333, performans: 100, elleKurus: null, ...ek });
describe("prim çalışması tutarı", () => {
  it("sabit tutar performansla çarpılır, yarım kuruş yukarı yuvarlanır", () => {
    const c = { yontem: "SABIT" as const, sabitKurus: 101, maasYuzde: null };
    expect([100, 50, 0, 120].map((performans) => primCalismaTutari(c, k({ performans })))).toEqual([101, 51, 0, 121]);
  });
  it("net ücretin yüzdesi; net ücreti bilinmeyen null döner", () => {
    const c = { yontem: "MAAS" as const, sabitKurus: null, maasYuzde: 50 };
    expect(primCalismaTutari(c, k())).toBe(1_666_667);
    expect(primCalismaTutari(c, k({ ucretKurus: null }))).toBeNull();
  });
  it("elle tutar her yöntemde geçerlidir", () => {
    expect(primCalismaTutari({ yontem: "ELLE", sabitKurus: null, maasYuzde: null }, k())).toBeNull();
    expect(primCalismaTutari({ yontem: "MAAS", sabitKurus: null, maasYuzde: 50 }, k({ elleKurus: 0 }))).toBe(0);
  });
});
