/** İşten çıkış (Python tests/test_motor.py çıkış vakalarıyla aynı). */
import { describe, expect, it } from "vitest";
import { D, hizmetSuresi, ihbarGunu, ihbarTazminati, izinUcreti, kidemTazminati, r2 } from "../src/index.js";

describe("işten çıkış", () => {
  it("hizmet süresi ve ihbar günü", () => {
    expect(hizmetSuresi("2020-01-01", "2026-12-31")).toEqual({ yil: 7, ay: 0, gun: 0 });
    const s = hizmetSuresi("2024-03-15", "2026-05-10");
    expect(s).toEqual({ yil: 2, ay: 1, gun: 26 });
    expect(ihbarGunu(hizmetSuresi("2026-01-01", "2026-05-31"))).toBe(14);
    expect(ihbarGunu(hizmetSuresi("2025-01-01", "2026-05-31"))).toBe(28);
    expect(ihbarGunu(s)).toBe(42);
    expect(ihbarGunu(hizmetSuresi("2020-01-01", "2026-05-31"))).toBe(56);
    expect(hizmetSuresi("2026-02-28", "2026-03-27")).toEqual({ yil: 0, ay: 1, gun: 0 });
  });

  it("kıdem tavanı, damga, ihbar ve izin ücreti", () => {
    let k = kidemTazminati("2024-03-15", "2026-05-10", 50000);
    expect(k.esasUcret.toString()).toBe("50000");
    expect(k.tavan.toString()).toBe("64948.77");
    expect(k.brut.toString()).toBe(r2(D(100000).plus(D(50000).div(12)).plus(D(50000 * 26).div(365))).toString());
    expect(k.damga.toString()).toBe(r2(k.brut.times("0.00759")).toString());
    expect(k.net.toString()).toBe(k.brut.minus(k.damga).toString());
    k = kidemTazminati("2020-01-01", "2026-07-31", 100000);
    expect(k.esasUcret.toString()).toBe("73729.87");
    const i = ihbarTazminati(k.sure, 60000);
    expect(i.gun).toBe(56);
    expect(i.tutar.toString()).toBe("112000");
    expect(izinUcreti(30000, "7.5").toString()).toBe("7500");
  });
});
