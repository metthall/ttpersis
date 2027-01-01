import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { D, hesapla, parametre, type BordroGirdi } from "../src/index.js";

const girdi = (ek: Partial<BordroGirdi> = {}): BordroGirdi => ({
  yil: 2026, ay: 12, ucret: "47413.29", devirMatrah: "1754321.12", auDevirMatrah: "308830.50",
  sairKesinti: "789.12", odemeler: [{ ad: "EK ÖDEME", tutar: "1234.56" }],
  sgkDevir: [{ yil: 2026, ay: 10, tutar: "4321.09" }, { yil: 2026, ay: 11, tutar: "8765.43" }], ...ek,
});
const hedef = D("47413.29").plus("1234.56").minus("789.12");

describe("SGK devrinde net ücret", () => {
  it("net maaş ve ek ödemeyi korur; gelen bakiyeyi değiştirmez", () => {
    const g = girdi(), once = JSON.stringify(g);
    const s = hesapla(g);
    expect(s.netOdenecek.eq(hedef)).toBe(true);
    expect(s.sgkDevirKullanilan.toFixed(2)).toBe("13086.52");
    expect(s.sgkDevirKalan).toEqual([]);
    expect(s.brutToplam.gt(hesapla(girdi({ sgkDevir: [] })).brutToplam)).toBe(true);
    expect(JSON.stringify(g)).toBe(once);
  });
  it("tavana dolarken kullanılan devri yeni brüte göre sınırlar", () => {
    const p = { ...parametre(2026, 12), sgkTavan: D("100000") };
    const s = hesapla(girdi({ sgkDevir: [{ yil: 2026, ay: 11, tutar: "56789.12" }] }), p);
    expect(s.netOdenecek.eq(hedef)).toBe(true);
    expect(s.sgkMatrahi.eq(p.sgkTavan)).toBe(true);
    expect(s.sgkDevirKullanilan.eq(p.sgkTavan.minus(s.brutToplam))).toBe(true);
    expect(s.sgkDevirKalan[0]!.tutar.plus(s.sgkDevirKullanilan).eq("56789.12")).toBe(true);
  });
  it("BRÜT ücretin tutarını değiştirmez", () => {
    const s = hesapla(girdi({ tahakkukSekli: "BRÜT", odemeler: [] }));
    expect(s.brutToplam.toFixed(2)).toBe("47413.29");
    expect(s.sgkMatrahi.eq(s.brutToplam.plus(s.sgkDevirKullanilan))).toBe(true);
  });
  it("maaş sıfırken ilk net ödeme devir primini karşılar", () => {
    const s = hesapla(girdi({ ucret: 0 }));
    expect(s.netOdenecek.toFixed(2)).toBe("445.44");
  });
  it("gelecek ayın ve negatif bakiyenin kullanımını reddeder", () => {
    for (const k of [{ yil: 2027, ay: 1, tutar: "1" }, { yil: 2026, ay: 11, tutar: "-1" }]) {
      expect(() => hesapla(girdi({ sgkDevir: [k] }))).toThrow("Geçersiz SGK devir");
    }
  });
  it.each(["100", "2000", "5000"])("sıfır maaşta ilk net ödeme %s istisnasıyla devir yükünü karşılar", (limit) => {
    const s = hesapla(girdi({ ucret: 0, sairKesinti: 0,
      sgkDevir: [{ yil: 2026, ay: 11, tutar: "8765.43" }],
      odemeler: [{ ad: "İSTİSNALI ÖDEME", tutar: "1234.56", sgkIstisna: limit, gvIstisna: limit, damgaIstisna: limit }],
    }));
    expect(s.netOdenecek.toFixed(2)).toBe("1234.56");
  });
  it("72 kurgusal vakada Python ile bütün sonuç alanları kuruşu kuruşuna eşittir", () => {
    const vakalar = JSON.parse(readFileSync(new URL("./fixtures/sgk-devir.json", import.meta.url), "utf8"));
    const normal = (x: unknown): unknown => {
      if (typeof x === "string" && /^-?\d+(\.\d+)?$/.test(x)) return D(x).toString();
      if (Array.isArray(x)) return x.map(normal);
      if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, normal(v)]));
      return x;
    };
    expect(vakalar).toHaveLength(72);
    for (const [i, v] of vakalar.entries()) {
      expect(normal(JSON.parse(JSON.stringify(hesapla(v.girdi)))), `vaka ${i}`).toEqual(normal(v.sonuc));
    }
  });
});
