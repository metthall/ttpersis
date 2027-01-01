import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { D, hesapla, parametre, r2, type BordroGirdi } from "../src/index.js";

describe("kuruş yuvarlaması ve aynı nette küçük brüt", () => {
  it("damga vergisini ve asgari istisnasını ayrı yuvarlar", () => {
    const p = parametre(2026, 12);
    for (let i = 0; i < 100; i++) {
      const brut = D("45321.19").plus(D(i).div(100));
      const s = hesapla({ yil: 2026, ay: 12, ucret: brut, tahakkukSekli: "BRÜT" });
      const beklenen = r2(brut.times(p.damgaOrani)).minus(r2(p.asgariBrut.times(p.damgaOrani)));
      expect(s.damga.eq(beklenen)).toBe(true);
      expect(s.aylikBrut.eq(brut)).toBe(true);
    }
  });
  for (const grup of ["NORMAL", "EMEKLİ"]) {
    it.each([[1, "0", "0"], [7, "188765.43", "168453"], [12, "398765.43", "308830.50"]] as const)(
      `${grup} / %s. ayda hedef neti tam tutturur`, (ay, devirMatrah, auDevirMatrah) => {
        for (let i = 0; i < 30; i++) {
          const ucret = D("33811.19").plus(D(i).times("19.13"));
          const s = hesapla({ yil: 2026, ay, ucret, grup, devirMatrah, auDevirMatrah });
          expect(s.netOdenecek.eq(ucret)).toBe(true);
        }
      },
    );
  }
  it.each([true, false])("SGK bayrağı %s iken aynı neti veren küçük brütü seçer", (sgkLi) => {
    for (let i = 0; i < 30; i++) {
      const tutar = D("1234.19").plus(D(i).div(100));
      const g: BordroGirdi = { yil: 2026, ay: 12, ucret: "33811.19", devirMatrah: "398765.43",
        auDevirMatrah: "308830.50", odemeler: [{ ad: "EK ÖDEME", tutar, sgkLi }] };
      const s = hesapla(g), hedef = D(g.ucret).plus(tutar);
      expect(s.netOdenecek.eq(hedef)).toBe(true);
      for (let kurus = 1; kurus <= 10; kurus++) {
        const komsu = hesapla({ ...g, aylikBrut: s.aylikBrut,
          odemeler: [{ ad: "EK ÖDEME", tutar: s.kalemler[0]!.brut.minus(D(kurus).div(100)), sgkLi, brutMu: true }] });
        expect(komsu.netOdenecek.eq(hedef)).toBe(false);
      }
    }
  });
  it("720 kurgusal vakada Python ile bütün sonuç alanları eşittir", () => {
    const cases = JSON.parse(readFileSync(new URL("./fixtures/kurus-yuvarlama.json", import.meta.url), "utf8"));
    const normal = (x: unknown): unknown => {
      if (typeof x === "string" && /^-?\d+(\.\d+)?$/.test(x)) return D(x).toString();
      if (Array.isArray(x)) return x.map(normal);
      if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, normal(v)]));
      return x;
    };
    expect(cases).toHaveLength(720);
    let hedefKontrolu = 0;
    for (const [i, v] of cases.entries()) {
      const s = hesapla(v.girdi);
      expect(normal(JSON.parse(JSON.stringify(s))), `vaka ${i}`).toEqual(normal(v.sonuc));
      if (v.girdi.tahakkukSekli === "NET" && !v.girdi.engelliDerece) {
        let hedef = r2(D(v.girdi.ucret).times(v.girdi.primGunu).div(30)).minus(v.girdi.sairKesinti);
        for (const o of v.girdi.odemeler) hedef = hedef.plus(o.tutar);
        expect(s.netOdenecek.eq(hedef), `bağımsız net hedefi ${i}`).toBe(true);
        hedefKontrolu++;
      }
    }
    expect(hedefKontrolu).toBe(288);
  });
});
