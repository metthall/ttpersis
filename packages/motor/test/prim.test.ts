/** Prim şartnamesi kabul testleri 1–13 (tutarlar uydurma). Beklenenler şartnamedeki elle hesaplanmış değerlerdir. */
import { describe, expect, it } from "vitest";
import { PRIM_BASLANGIC, belgeOrtalamasi, bolgeOzeti, primHesapla, primParametreHatasi, type PrimKisi, type PrimMagaza, type PrimParametre } from "../src/prim.js";

const tl = (n: number) => n * 100;
const magaza = (o: Partial<PrimMagaza> = {}): PrimMagaza => ({ id: 1, ad: "Mağaza 1", bolge: "B1", tur: "NORMAL", ciroKurus: tl(6_240_000), kotaKurus: tl(6_000_000), urunAdedi: null, faturaAdedi: null, belgeOrt: "1.88", ...o });
const kisi = (o: Partial<PrimKisi> = {}): PrimKisi => ({ personelId: 1, gorevler: [{ gorev: "SATIS", magazaId: 1, ucretKurus: 0, primGunu: 30 }], satislar: [], onlineUrun: 0, onlineKusurlu: 0, kampanyaKurus: 0, sayimBorcKurus: 0, sayimKes: true, ...o });
const hesap = (k: PrimKisi, ms: PrimMagaza[] = [magaza()], p: PrimParametre = PRIM_BASLANGIC) => primHesapla(p, new Map(ms.map((m) => [m.id, m])), k);
const gorev = (g: "MUDUR" | "KASA" | "DEPO", ucret = 0, gun = 30) => [{ gorev: g, magazaId: 1, ucretKurus: tl(ucret), primGunu: gun }];
const satis = (ciro: number, kota: number, magazaId = 1) => ({ magazaId, netKurus: tl(ciro), kotaKurus: tl(kota) });

describe("prim hesabı: şartname kabul testleri", () => {
  it("1: mağaza %104, kişisel %106 (yarım yukarı) → 47.475", () => {
    const s = hesap(kisi({ satislar: [satis(2_110_000, 2_000_000)] }));
    expect(s.netKurus).toBe(tl(47_475));
    expect(s.satirlar[0]).toMatchObject({ carpan: "2.25", yuzde: "1.06" });
  });
  it("2: %94,5 → %95, çarpan 1,25 → 11.813 (tam TL, yarım yukarı)", () => {
    expect(hesap(kisi({ satislar: [satis(945_000, 1_000_000)] }), [magaza({ ciroKurus: tl(6_000_000) })]).netKurus).toBe(tl(11_813));
  });
  it("3: mağaza 7.999.999 / 10.000.000 = %79 → satış ve müdür primi 0", () => {
    const m = [magaza({ ciroKurus: tl(7_999_999), kotaKurus: tl(10_000_000), belgeOrt: "1.70" })];
    expect(hesap(kisi({ satislar: [satis(2_000_000, 1_000_000)] }), m).netKurus).toBe(0);
    expect(hesap(kisi({ gorevler: gorev("MUDUR", 40_000) }), m).netKurus).toBe(0);
  });
  it("4: Valmenti: mağaza eşiği aranmaz, taban %0,5 → 2.000", () => {
    expect(hesap(kisi({ satislar: [satis(400_000, 1_000_000)] }), [magaza({ tur: "VALMENTI", ciroKurus: tl(700_000), kotaKurus: tl(1_000_000) })]).netKurus).toBe(tl(2_000));
  });
  it("5: müdür 40.000 × 1,00 + belge 5.000 = 45.000", () => {
    expect(hesap(kisi({ gorevler: gorev("MUDUR", 40_000) })).netKurus).toBe(tl(45_000));
  });
  it("müdür + satış (M/S): müdür primi, belge primi ve kişisel satış primi birlikte", () => {
    const s = hesap(kisi({ gorevler: gorev("MUDUR", 40_000), satislar: [satis(2_110_000, 2_000_000)] }));
    expect(s.satirlar.map((x) => [x.tur, x.kurus])).toEqual([["SATIS", tl(47_475)], ["MUDUR", tl(40_000)], ["BELGE", tl(5_000)]]);
  });
  it("6: müdür %93, prim günü 24, belge 1,79 → 19.200", () => {
    expect(hesap(kisi({ gorevler: gorev("MUDUR", 40_000, 24) }), [magaza({ ciroKurus: tl(5_150_000), kotaKurus: tl(5_500_000), belgeOrt: "1.79" })]).netKurus).toBe(tl(19_200));
  });
  it("7: depo %104, prim günü 15, online 40 ürün → 4.550", () => {
    expect(hesap(kisi({ gorevler: gorev("DEPO", 0, 15), onlineUrun: 40 })).netKurus).toBe(tl(4_550));
  });
  const sekiz = kisi({ gorevler: gorev("KASA"), onlineUrun: 264, onlineKusurlu: 1, sayimBorcKurus: tl(2_350) });
  it("8: kasa 7.500 + online 5.180 − sayım 500 = 12.180", () => {
    expect(hesap(sekiz)).toMatchObject({ toplamKurus: tl(12_680), sayimKurus: tl(500), netKurus: tl(12_180) });
  });
  it("9: rotasyon: diğer mağazadaki eksi tutar primi azaltmaz → 950", () => {
    expect(hesap(kisi({ satislar: [satis(95_000, 0, 2), satis(-20_000, 0, 3)] }), [magaza(), magaza({ id: 2 }), magaza({ id: 3 })]).netKurus).toBe(tl(950));
  });
  it("10: bölge 50.000 × 1,00 + 15.000 + 12.000 + 7.000 = 84.000", () => {
    const ms = Array.from({ length: 17 }, (_, i) => magaza({ id: i + 1, ciroKurus: tl(1_030_000), kotaKurus: tl(1_000_000), belgeOrt: i < 12 ? "1.95" : "1.61" }));
    ms.push(magaza({ id: 99, tur: "CADIR", bolge: null, ciroKurus: tl(9_000_000), kotaKurus: 0 }));   // bölgeye bağlı olmayan nokta hesaba girmez
    const b = bolgeOzeti(PRIM_BASLANGIC, "B1", ms);
    expect([b.magazaSayisi, b.belgeOrt.toFixed(2), b.sepetMagaza]).toEqual([17, "1.85", 12]);
    expect(hesap(kisi({ gorevler: [{ gorev: "BOLGE", magazaId: null, bolge: "B1", ucretKurus: tl(50_000), primGunu: 12 }] }), ms).netKurus).toBe(tl(84_000));
  });
  it("11: mağaza %72, çarpan elle 0,50 → 6.200; kural değeri 0 olarak kalır", () => {
    const s = hesap(kisi({ satislar: [satis(1_240_000, 1_400_000)], elle: { sat: "0.50" } }), [magaza({ ciroKurus: tl(2_880_000), kotaKurus: tl(4_000_000) })]);
    expect(s).toMatchObject({ netKurus: tl(6_200), kuralToplamKurus: 0 });
    expect(s.hucreler.sat).toEqual({ kural: "0", deger: "0.50", elle: true });
  });
  it("12: ay için kesinti kapalı → 12.680", () => {
    expect(hesap({ ...sekiz, sayimKes: false })).toMatchObject({ sayimKurus: 0, netKurus: tl(12_680) });
  });
  it("13: yeni dönem parametresi eski ayı değiştirmez", () => {
    const yeni = structuredClone(PRIM_BASLANGIC);
    yeni.basamaklar.find((b) => b.esik === "1")!.kasaKurus = tl(9_000);
    expect(hesap(kisi({ gorevler: gorev("KASA") }), undefined, yeni).netKurus).toBe(tl(9_000));
    expect(hesap(kisi({ gorevler: gorev("KASA") })).netKurus).toBe(tl(7_500));
  });
});

describe("prim hesabı: diğer kurallar", () => {
  it("elle kesinti üst sınırı aşabilir, borcu ve prim toplamını aşamaz", () => {
    const k = (say: string, borc: number) => hesap(kisi({ gorevler: gorev("KASA"), sayimBorcKurus: tl(borc), elle: { say } })).sayimKurus;
    expect([k(String(tl(2_000)), 5_000), k(String(tl(2_000)), 1_200), k(String(tl(20_000)), 50_000)]).toEqual([tl(2_000), tl(1_200), tl(7_500)]);
  });
  it("prim toplamı sıfırın altına düşmez; eksi ekleme sayılır", () => {
    expect(hesap(kisi({ gorevler: gorev("KASA"), elle: { ek: String(tl(-2_500)) } })).netKurus).toBe(tl(5_000));
    expect(hesap(kisi({ gorevler: gorev("KASA"), elle: { ek: String(tl(-9_000)) } })).netKurus).toBe(0);
  });
  it("kasa/satış: düşük tablo + satış primi; belge hücresi kasada elle yazılabilir", () => {
    const s = hesap(kisi({ gorevler: gorev("KASA"), satislar: [satis(540_000, 500_000)], elle: { bel: String(tl(5_000)) } }));
    expect(s.netKurus).toBe(tl(2_000 + 12_150 + 5_000));                                    // %108 → 2,25
  });
  it("kotasız mağaza çarpanı mağaza yüzdesinden; çadır %2", () => {
    const s = hesap(kisi({ satislar: [satis(100_000, 0), satis(140_000, 0, 2)] }), [magaza({ tur: "KOTASIZ" }), magaza({ id: 2, tur: "CADIR", kotaKurus: 0 })]);
    expect(s.satirlar.map((x) => [x.tur, x.kurus])).toEqual([["KOTASIZ", tl(2_500)], ["CADIR", tl(2_800)]]);
  });
  it("bölge: kotası olmayan nokta ciroya ve mağaza farkına girer, sepet sabitine yalnız belge ortalaması olan sayılır", () => {
    const ms = Array.from({ length: 13 }, (_, i) => magaza({ id: i + 1, ciroKurus: tl(980_000), kotaKurus: tl(1_000_000), belgeOrt: "1.80" }));
    ms.push(magaza({ id: 14, ciroKurus: tl(300_000), kotaKurus: 0, belgeOrt: null }));
    const b = bolgeOzeti(PRIM_BASLANGIC, "B1", ms);
    expect([b.magazaSayisi, b.farkKurus, b.sepetKurus, b.carpan]).toEqual([14, tl(15_000), tl(13_000 + 5_000), "1"]);   // 13.040.000 / 13.000.000; ortalama tam 1,80
  });
  it("satır bazında elle yüzde: rotasyon, çadır, kotasız; kotalı satır değişmez", () => {
    const s = hesap(kisi({ satislar: [{ ...satis(100_000, 0), elleYuzde: "2.75" }, { ...satis(100_000, 0, 2), elleYuzde: "0" }, { ...satis(100_000, 0, 3), elleYuzde: "1.5" }] }),
      [magaza({ tur: "KOTASIZ" }), magaza({ id: 2, tur: "CADIR" }), magaza({ id: 3 })]);
    expect(s.satirlar.map((x) => [x.tur, x.kuralKurus, x.kurus])).toEqual([["KOTASIZ", tl(2_500), tl(2_750)], ["CADIR", tl(2_000), 0], ["ROTASYON", tl(1_000), tl(1_500)]]);
  });
  it("kotasız mağaza tabloları: %120'de Tablo 1 3,00; Tablo 2 3,50", () => {
    const k = (kotasizTablo: number) => hesap(kisi({ satislar: [satis(100_000, 0)] }), [magaza({ tur: "KOTASIZ", ciroKurus: tl(7_300_000), kotasizTablo })]).netKurus;
    expect([k(0), k(1)]).toEqual([tl(3_000), tl(3_500)]);
  });
  it("iki mağazada müdürlük: gün oranları ayrı, toplam kişide birleşir", () => {
    const s = hesap(kisi({ gorevler: [{ gorev: "MUDUR", magazaId: 1, ucretKurus: tl(30_000), primGunu: 10 }, { gorev: "MUDUR", magazaId: 2, ucretKurus: tl(30_000), primGunu: 20 }] }),
      [magaza({ belgeOrt: "1.70" }), magaza({ id: 2, belgeOrt: "1.70", ciroKurus: tl(5_500_000) })]);
    expect(s.netKurus).toBe(tl(10_000 + 12_000));
  });
  it("kişisel kotası olmayan kendi satışı: müdür/kasa/depo %1, kotasız mağaza %2, satıcıda %1 + uyarı; başka kotasız mağaza %2", () => {
    const st = [satis(300_000, 0)];
    expect(hesap(kisi({ gorevler: gorev("KASA"), satislar: st })).satirlar.map((x) => [x.tur, x.kurus])).toEqual([["KENDI", tl(3_000)], ["KASA_DEPO", tl(7_500)]]);
    expect(hesap(kisi({ gorevler: gorev("DEPO"), satislar: [{ ...st[0]!, elleYuzde: "1.5" }] })).satirlar[0]).toMatchObject({ kuralKurus: tl(3_000), kurus: tl(4_500) });
    expect(hesap(kisi({ satislar: st }), [magaza({ kotaKurus: 0 })]).satirlar[0]).toMatchObject({ tur: "KENDI", carpan: "2", kurus: tl(6_000) });
    const s = hesap(kisi({ satislar: st }));
    expect([s.toplamKurus, s.uyarilar.length]).toEqual([tl(3_000), 1]);
    expect(hesap(kisi({ satislar: [satis(300_000, 0, 2)] }), [magaza(), magaza({ id: 2, kotaKurus: 0 })]).satirlar[0]).toMatchObject({ tur: "ROTASYON", kurus: tl(6_000) });
  });
  it("mağaza yüzdesi elle: mağazada herkese, kişide yalnız ona; bölge değişmez", () => {
    const m = magaza({ ciroKurus: tl(5_990_000), belgeOrt: "1.70" }), e = { ...m, elleYuzde: "1" }, k = kisi({ gorevler: gorev("MUDUR", 40_000) });
    expect([hesap(k, [m]).netKurus, hesap(k, [e]).netKurus, hesap({ ...k, elleMagazaYuzde: { 1: "1.1" } }, [e]).netKurus]).toEqual([tl(24_000), tl(40_000), tl(60_000)]);
    expect(hesap(k, [e])).toMatchObject({ kuralToplamKurus: tl(24_000), hucreler: { mud: { kural: "1", elle: false } } });
    expect(bolgeOzeti(PRIM_BASLANGIC, "B1", [e]).yuzde.toFixed(4)).toBe("0.9983");
    expect(hesap(kisi({ satislar: [satis(1_000_000, 1_000_000)] }), [magaza({ ciroKurus: tl(4_700_000), elleYuzde: "0.8" })])).toMatchObject({ netKurus: tl(20_000), kuralToplamKurus: 0 });
  });
  it("iki mağazada kotalı satış ve müdürlük: her satırın çarpanı ayrı değişir", () => {
    const ms = [magaza({ belgeOrt: null }), magaza({ id: 2, belgeOrt: null })];
    const s = hesap(kisi({ satislar: [{ ...satis(1_000_000, 1_000_000), elleYuzde: "3" }, satis(1_000_000, 1_000_000, 2)] }), ms);
    expect([s.satirlar.map((x) => x.kurus), s.hucreler.sat!.coklu]).toEqual([[tl(30_000), tl(20_000)], true]);
    const g = hesap(kisi({ gorevler: [{ gorev: "MUDUR", magazaId: 1, ucretKurus: tl(30_000), primGunu: 15, elleCarpan: "2" }, { gorev: "MUDUR", magazaId: 2, ucretKurus: tl(30_000), primGunu: 15 }] }), ms);
    expect([g.satirlar.map((x) => x.kurus), g.hucreler.mud!.coklu]).toEqual([[tl(30_000), tl(15_000)], true]);
  });
  it("bölge belge ortalaması 2 basamağa yarım yukarı (1,796 → 1,80)", () => {
    const b = bolgeOzeti(PRIM_BASLANGIC, "B1", ["1.79", "1.79", "1.79", "1.80", "1.81"].map((belgeOrt, i) => magaza({ id: i + 1, belgeOrt })));
    expect([b.belgeOrt.toString(), b.sepetKurus]).toEqual(["1.8", tl(2_000 + 2_000)]);
  });
  it("belge ortalaması aşağı yuvarlanır (1,799 → 1,79)", () => {
    expect(belgeOrtalamasi({ urunAdedi: 1799, faturaAdedi: 1000 })!.toString()).toBe("1.79");
  });
  it("parametre denetimi: başlangıç geçerli; sırasız basamak reddedilir", () => {
    expect(primParametreHatasi(PRIM_BASLANGIC)).toBeNull();
    const p = structuredClone(PRIM_BASLANGIC); p.bolge[2]!.esik = "0.1";
    expect(primParametreHatasi(p)).toContain("Bölge");
  });
  it("MKD kök prim yüzdesi: müdür %50 (ücret + belge) ve iki mağazada %50/%50 kasa", () => {
    const ms = [magaza(), magaza({ id: 2, ciroKurus: tl(6_000_000), kotaKurus: tl(6_000_000) })];
    const m = hesap(kisi({ gorevler: [{ gorev: "MUDUR", magazaId: 1, ucretKurus: tl(40_000), primGunu: 30, primYuzdesi: 50 }] }), ms);
    expect(m.netKurus).toBe(tl(20_000 + 2_500));
    const kd = hesap(kisi({
      gorevler: [
        { gorev: "KASA", magazaId: 1, ucretKurus: 0, primGunu: 30, primYuzdesi: 50 },
        { gorev: "KASA", magazaId: 2, ucretKurus: 0, primGunu: 30, primYuzdesi: 50 },
      ],
    }), ms);
    expect(kd.satirlar.filter((s) => s.tur === "KASA_DEPO").map((s) => [s.magazaId, s.kurus])).toEqual([[1, tl(3_750)], [2, tl(3_750)]]);
    expect(kd.netKurus).toBe(tl(7_500));
  });
});
