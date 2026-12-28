/** Birim testleri (Python tests/test_motor.py ile aynı vakalar). */
import { describe, expect, it } from "vitest";
import { D, besKesintisi, gelirVergisi, hesapla, icraKesintileri, isverenIstisnasi, istisnaLimiti, kidemTavani, parametre, r2, type BordroGirdi } from "../src/index.js";

const P26 = parametre(2026, 1);
const esit = (a: { toString(): string }, b: string) => expect(a.toString()).toBe(D(b).toString());
const yakin = (a: { minus(x: string): { abs(): { lte(y: string): boolean } } }, b: string, tol = "0.01") =>
  expect(a.minus(b).abs().lte(tol)).toBe(true);

const vaka1 = (ek: Partial<BordroGirdi> = {}) =>
  hesapla({
    yil: 2026, ay: 11, ucret: "28076", devirMatrah: "468777.79", auDevirMatrah: "280755.00",
    odemeler: [{ ad: "KASA TAZMİNATI", tutar: "3500", sgkLi: false }], isverenIstisnaOrani: "0.02", ...ek,
  });

describe("A.Ü. devri", () => {
  it("prim günü 0 olan ayda artmaz (Zirve)", () => {
    const s = vaka1({ primGunu: 0, odemeler: [], ucret: "0" });
    esit(s.auDevirMatrahSonra, "280755.00");
    esit(s.devirMatrahSonra, "468777.79");
  });
});

describe("yuvarlama ve parametreler", () => {
  it("ROUND_HALF_UP", () => {
    esit(r2("0.005"), "0.01");
    esit(r2("2.675"), "2.68");
    esit(r2(2.675), "2.68");
  });
  it("tarih bazlı parametre", () => {
    esit(parametre(2026, 11).asgariBrut, "33030");
    esit(parametre(2025, 12).sgkTavan, "195041.40");
    expect(() => parametre(2024, 12)).toThrow();
    esit(kidemTavani(2026, 3), "64948.77");
    esit(kidemTavani(2026, 11), "73729.87");
  });
  it("dilim geçişli vergi", () => {
    esit(gelirVergisi(0, 190000, P26.gvDilimleri), "28500");
    esit(gelirVergisi(189000, 2000, P26.gvDilimleri), "350");
    esit(gelirVergisi(1000, 0, P26.gvDilimleri), "0");
  });
});

describe("Vaka 1", () => {
  it("birebir kalemler", () => {
    const s = vaka1();
    esit(s.aylikBrut, "36237.29");
    esit(s.isciSgk, "5073.22");
    esit(s.isciIssizlik, "362.37");
    esit(s.odenecekGv, "4009.48");
    esit(s.isverenSgk, "7881.61");
    esit(s.isverenIssizlik, "724.75");
    esit(s.isverenIstisna, "724.75");
    esit(s.toplamSgkPrimi, "14041.95");
    esit(s.netOdenecekSgkPrimi, "13317.20");
  });
  it("bilinen kuruş farkı (AÇIK 6) ±0,01", () => {
    const s = vaka1();
    yakin(s.kalemler[0]!.brut, "4844.90");
    yakin(s.brutToplam, "41082.19");
    yakin(s.damga, "61.11");
    yakin(s.netOdenecek, "31576.00");
    yakin(s.toplamMaliyet, "48963.80");
    yakin(s.tahakkukToplami, s.odeneceklerToplami.toString());
  });
});

describe("kurallar", () => {
  it("toplam maliyet = brüt + işveren SGK + işveren işsizlik − işveren istisnası (%5 istisnada işsizlikle götürüşmez)", () => {
    const s = hesapla({ yil: 2026, ay: 12, ucret: "89954.81", tahakkukSekli: "BRÜT", isverenIstisnaOrani: "0.05" });
    esit(s.isverenSgk, "19565.17"); esit(s.isverenIssizlik, "1799.10"); esit(s.isverenIstisna, "4497.74");
    esit(s.toplamMaliyet, "106821.34");
    // ödenecekler tarafıyla mutabakat: net + ödenecek GV + damga + ödenecek SGK
    yakin(s.toplamMaliyet, s.netOdenecek.plus(s.odenecekGv).plus(s.damga).plus(s.netOdenecekSgkPrimi).toString());
  });
  it("eksik gün: hedef net orantılı", () => {
    const s = hesapla({ yil: 2026, ay: 3, ucret: "40000", primGunu: 20 });
    yakin(s.netOdenecek, D(40000).times(20).div(30).toString(), "0.02");
  });
  it("emekli: işsizlik yok", () => {
    const s = hesapla({ yil: 2026, ay: 5, ucret: "30182", grup: "EMEKLİ", devirMatrah: "120000", auDevirMatrah: "112302" });
    expect(s.isciIssizlik.isZero() && s.isverenIssizlik.isZero()).toBe(true);
    esit(s.isverenSgk, r2(s.sgkMatrahi.times("0.2475")).toString());
  });
  it("engelli: indirim brütleştirmede yok sayılır", () => {
    const n = hesapla({ yil: 2026, ay: 2, ucret: "40000" });
    const e = hesapla({ yil: 2026, ay: 2, ucret: "40000", grup: "ENGELLİ", engelliDerece: 3 });
    esit(e.aylikBrut, n.aylikBrut.toString());
    esit(e.vergiIndirimi, "3000");
    expect(e.netOdenecek.gt(40000)).toBe(true);
  });
  it("fazla mesai net", () => {
    const s = hesapla({ yil: 2026, ay: 6, ucret: "40000", fm1Saat: 10, fm2Saat: 5 });
    expect(s.kalemler.map((k) => [k.ad, k.net.toString()])).toEqual([["F.MESAİ 1", "2666.67"], ["F.MESAİ 2", "888.89"]]);
  });
  it("ödeme sırası uygulanır", () => {
    const a = { ad: "YOL ÜCRETİ", tutar: "1000" };
    const b = { ad: "EK ÖDEME", tutar: "2000" };
    const s1 = hesapla({ yil: 2026, ay: 6, ucret: "40000", odemeler: [a, b] });
    const s2 = hesapla({ yil: 2026, ay: 6, ucret: "40000", odemeler: [b, a] });
    expect(s1.kalemler.map((k) => k.ad)).toEqual(["EK ÖDEME", "YOL ÜCRETİ"]);
    esit(s1.netOdenecek, s2.netOdenecek.toString());
  });
});

describe("BES kesintisi (Python bes.py ile aynı vakalar)", () => {
  it("%3 kuruş atılır; oran en az %3; tutar %3'ün altına düşmez", () => {
    expect(besKesintisi("82193.71").toFixed(2)).toBe("2465.00");
    expect(besKesintisi("297270", "10").toFixed(2)).toBe("29727.00");
    expect(besKesintisi("50000", "2").toFixed(2)).toBe("1500.00");
    expect(besKesintisi("241617.81", null, "7300").toFixed(2)).toBe("7300.00");
    expect(besKesintisi("241617.81", null, "5000").toFixed(2)).toBe("7248.00");
    expect(besKesintisi("0").toFixed(2)).toBe("0.00");
  });
});

describe("tanım bayrakları (Python test_motor.py ile aynı vakalar)", () => {
  it("GV'siz ödeme GV matrahına girmez, net tutar korunur", () => {
    const temel = vaka1({ odemeler: [] });
    const r = vaka1({ odemeler: [{ ad: "YEMEK ÜCRETİ", tutar: "2000", gvLi: false }] });
    const k = r.kalemler[0]!;
    expect([k.gvLi, k.sgkLi]).toEqual([false, true]);
    esit(r.gvMatrahi, r.brutToplam.minus(k.brut).minus(r.isciSgk).minus(r.isciIssizlik).toString());
    yakin(r.netOdenecek.minus(temel.netOdenecek), "2000");
    expect(k.brut.lt(vaka1({ odemeler: [{ ad: "YEMEK ÜCRETİ", tutar: "2000" }] }).kalemler[0]!.brut)).toBe(true);
  });
  it("SGK/GV/damga dışı ödeme: brüt = net", () => {
    const temel = vaka1({ odemeler: [] });
    const r = vaka1({ odemeler: [{ ad: "YOL ÜCRETİ", tutar: "1500", sgkLi: false, gvLi: false, damgaLi: false }] });
    esit(r.kalemler[0]!.brut, "1500");
    esit(r.damga, temel.damga.toString());
    esit(r.netOdenecek, temel.netOdenecek.plus(1500).toString());
  });
  it("matrah indiren kesinti", () => {
    const temel = vaka1({ odemeler: [], sairKesinti: "1000" });
    const r = vaka1({ odemeler: [], sairKesinti: "1000", gvMatrahIndirimi: "1000", damgaMatrahIndirimi: "1000" });
    esit(r.aylikBrut, temel.aylikBrut.toString());
    esit(r.gvMatrahi, temel.gvMatrahi.minus(1000).toString());
    esit(r.damga, temel.damga.minus(r2(D(1000).times(P26.damgaOrani))).toString());
    expect(r.netOdenecek.gt(temel.netOdenecek)).toBe(true);
    esit(vaka1({ odemeler: [], sgkMatrahIndirimi: "1000" }).sgkMatrahi, vaka1({ odemeler: [] }).sgkMatrahi.minus(1000).toString());
  });
});

describe("teşvik, gruplar, kısmi istisna, icra (Faz 6)", () => {
  const vk = (o: Partial<BordroGirdi> = {}) => hesapla({
    yil: 2026, ay: 11, ucret: 28076, devirMatrah: "468777.79", auDevirMatrah: "280755.00", isverenIstisnaOrani: "0.02", ...o,
  });
  it("teşvik kanunları ve emekli", () => {
    const p = parametre(2026, 3);
    const o = p.gruplar["ENGELLİ"]!;
    const m = D(100000);
    const isv = r2(m.times(o.isverenSgk));
    const g = (k: string) => ({ yil: 2026, ay: 3, ucret: 1, isverenIstisnaOrani: "0.02", kanunNo: k });
    expect(isverenIstisnasi(g("14857"), p, o, m, isv).toString()).toBe(D("7184.03").plus(r2(D(66970).times("0.02"))).toString());
    expect(isverenIstisnasi(g("06111"), p, o, m, isv).eq(isv)).toBe(true);
    expect(isverenIstisnasi(g("05746"), p, o, m, isv).eq(r2(isv.div(2)))).toBe(true);
    expect(isverenIstisnasi(g("05510"), p, o, m, isv).toString()).toBe("2000");
    expect(vk({ grup: "EMEKLİ" }).isverenIstisna.toString()).toBe("0");
  });
  it("kapıcı ve çırak", () => {
    const k = vk({ grup: "KAPICI" });
    expect([k.gelirVergisi, k.damga, k.netOdenecek].map(String)).toEqual(["0", "0", "28076"]);
    const c = vk({ grup: "ÇIRAK", ucret: 16515 });
    expect([c.sgkMatrahi, c.isciSgk, c.gelirVergisi, c.isverenSgk, c.isverenIstisna].map(String))
      .toEqual(["16515", "0", "0", "660.6", "0"]);
  });
  it("resmi tutarlar: 2025 ücret dilimi ve Temmuz 2026 çocuk/aile yardımı (Python ile aynı vakalar)", () => {
    expect(parametre(2025, 12).gvDilimleri.slice(0, 4).map(([ust]) => String(ust))).toEqual(["158000", "330000", "1200000", "4300000"]);
    expect(String(istisnaLimiti("ÇOCUK", 2026, 6, { cocuk: 2, cocuk06: 1 }).gv)).toBe("1040.91");
    expect(String(istisnaLimiti("ÇOCUK", 2026, 7, { cocuk: 2, cocuk06: 1 }).gv)).toBe("1181.64");
    expect(String(istisnaLimiti("AİLE", 2026, 11, { evli: true }).gv)).toBe("3581.14");
    expect(String(istisnaLimiti("AİLE", 2026, 11, { evli: true }).sgk)).toBe("3303");
    expect(String(istisnaLimiti("YEMEK", 2026, 11, { isGunu: 1 }).sgk)).toBe("300");
  });

  it("yemek limiti brüt üzerinden", () => {
    const l = istisnaLimiti("YEMEK", 2026, 3, { isGunu: 22 });
    expect([l.gv, l.sgk].map(String)).toEqual(["6600", "3476"]);
    expect(String(istisnaLimiti("YEMEK", 2026, 6, { isGunu: 22 }).sgk)).toBe("6600");
    const r = vk({ odemeler: [{ ad: "YEMEK ÜCRETİ", tutar: 8000, sgkIstisna: l.sgk, gvIstisna: l.gv, damgaIstisna: l.damga }] });
    const k = r.kalemler[0]!;
    expect([k.gvDisi, k.sgkDisi, k.damgaDisi].map(String)).toEqual(["6600", "3476", "6600"]);
    expect(r.netOdenecek.minus(vk().netOdenecek).minus(8000).abs().lte("0.02")).toBe(true);
  });
  it("icra/nafaka", () => {
    const r = icraKesintileri("30001.99", [
      { anahtar: "h2", tur: "HACİZ", sira: 2 }, { anahtar: "h1", tur: "HACİZ", sira: 1, kalan: 100000 },
      { anahtar: "n", tur: "NAFAKA", aylikTutar: 3000 }]);
    expect(Object.fromEntries(Object.entries(r).map(([a, v]) => [a, v.toString()]))).toEqual({ n: "3000", h1: "7500" });
    const r2_ = icraKesintileri(30000, [{ anahtar: "h1", tur: "HACİZ", sira: 1, kalan: 2000 }, { anahtar: "h2", tur: "HACİZ", sira: 2 }]);
    expect(Object.fromEntries(Object.entries(r2_).map(([a, v]) => [a, v.toString()]))).toEqual({ h1: "2000", h2: "5500" });
  });
});

describe("brüt tahakkuk", () => {
  it("fazla mesai brüt ücretten, net artıştan", () => {
    const r = hesapla({ yil: 2026, ay: 3, ucret: 45000, tahakkukSekli: "BRÜT", fm1Saat: 10 });
    expect(r.aylikBrut.toString()).toBe("45000");
    const k = r.kalemler[0]!;
    expect(k.brut.toString()).toBe(r2(D(45000).div(225).times(10).times("1.5")).toString());
    expect(k.net.gt(0) && k.net.lt(k.brut)).toBe(true);
  });
});
