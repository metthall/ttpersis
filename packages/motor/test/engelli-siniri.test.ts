import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { D, hesapla, type BordroGirdi } from "../src/index.js";

const girdi = (ek: Partial<BordroGirdi> = {}): BordroGirdi => ({
  yil: 2026, ay: 12, ucret: "42000", tahakkukSekli: "BRÜT", engelliDerece: 1,
  devirMatrah: "750000", auDevirMatrah: "308830.50", ...ek,
});

describe("engellilik indiriminin asgari matrah sınırı", () => {
  it("asgari matrahı aşan kısımla sınırlanır; net ve sonraki ay devri düzelir", () => {
    const s = hesapla(girdi());
    expect(s.vergiIndirimi.toFixed(2)).toBe("7624.50");
    expect(s.gvMatrahi.toFixed(2)).toBe("28075.50");
    expect(s.gelirVergisi.toFixed(2)).toBe("7580.39");
    expect(s.asgariIstisna.toFixed(2)).toBe("5615.10");
    expect(s.netOdenecek.toFixed(2)).toBe("33666.63");
    expect(s.devirMatrahSonra.toFixed(2)).toBe("778075.50");
  });
  it.each([["33000", "0.00"], ["33030", "0.00"], ["33030.01", "0.01"]])(
    "%s brütte alt/eşit/bir kuruş üst sınırı", (ucret, indirim) => {
      const s = hesapla(girdi({ ucret }));
      expect(s.vergiIndirimi.toFixed(2)).toBe(indirim);
      expect(s.gvMatrahi.gte(0)).toBe(true);
    },
  );
  it.each([1, 2, 3] as const)("yeterli matrahta %s. derece indiriminin tamamını uygular", (engelliDerece) => {
    const s = hesapla(girdi({ ucret: "60000", engelliDerece }));
    expect(s.vergiIndirimi.toFixed(2)).toBe(({ 1: "12000.00", 2: "7000.00", 3: "3000.00" })[engelliDerece]);
  });
  it("asgari istisna kapalıysa asgari taban uygulamaz", () => {
    const s = hesapla(girdi({ asgariIstisnaUygula: false }));
    expect(s.vergiIndirimi.toFixed(2)).toBe("12000.00");
    expect(s.gvMatrahi.toFixed(2)).toBe("23700.00");
    expect(s.asgariIstisna.isZero()).toBe(true);
  });
  it("normal grupta engelli yakını için de aynı indirimi uygular", () => {
    expect(hesapla(girdi()).vergiIndirimi.eq(hesapla(girdi({ grup: "ENGELLİ" })).vergiIndirimi)).toBe(true);
  });
  it("bordro yılının asgari matrahını kullanır", () => {
    const s = hesapla(girdi({ yil: 2025, ucret: "30000" }));
    expect(s.vergiIndirimi.toFixed(2)).toBe("3395.33");
    expect(s.gvMatrahi.toFixed(2)).toBe("22104.67");
  });
  it.each(["0", "100"])("ay içi kalan istisna %s iken tam aylık matrah tabanını korur", (asgariIstisnaTavani) => {
    const s = hesapla(girdi({ asgariIstisnaTavani }));
    expect(s.vergiIndirimi.toFixed(2)).toBe("7624.50");
    expect(s.asgariIstisna.eq(asgariIstisnaTavani)).toBe(true);
  });
  it("net brütleştirmeyi, primleri ve damgayı korur", () => {
    const g = girdi({ ucret: "31000", tahakkukSekli: "NET" });
    const s = hesapla(g), normal = hesapla({ ...g, engelliDerece: null });
    for (const alan of ["aylikBrut", "isciSgk", "isciIssizlik", "damga"] as const) expect(s[alan].eq(normal[alan])).toBe(true);
    expect(s.netOdenecek.gt(normal.netOdenecek)).toBe(true);
  });
  it.each(["KAPICI", "ÇIRAK"])("%s grubunda GV ve indirim yok", (grup) => {
    const s = hesapla(girdi({ grup }));
    expect(s.vergiIndirimi.isZero() && s.gvMatrahi.isZero() && s.gelirVergisi.isZero()).toBe(true);
  });
  it("kaynak bordronun açık indirim tutarını korur; derece seçimiyle değiştirmez", () => {
    const s = hesapla(girdi({ vergiIndirimiTutari: "11000" }));
    expect(s.vergiIndirimi.toFixed(2)).toBe("11000.00");
  });
  it("216 kurgusal vakada Python ile bütün sonuç alanları aynıdır", () => {
    const vakalar = JSON.parse(readFileSync(new URL("./fixtures/engelli-siniri.json", import.meta.url), "utf8"));
    const normal = (x: unknown): unknown => {
      if (typeof x === "string" && /^-?\d+(\.\d+)?$/.test(x)) return D(x).toString();
      if (Array.isArray(x)) return x.map(normal);
      if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, normal(v)]));
      return x;
    };
    expect(vakalar).toHaveLength(216);
    for (const [i, v] of vakalar.entries()) {
      expect(normal(JSON.parse(JSON.stringify(hesapla(v.girdi)))), `vaka ${i}`).toEqual(normal(v.sonuc));
    }
  });
});
