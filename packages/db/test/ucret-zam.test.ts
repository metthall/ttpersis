import { describe, expect, it } from "vitest";
import { degisenler, tamAy, zamHesapla, type UcretKisi, type ZamAyari, type ZamGirdisi } from "../src/ucret-zam.js";

// Uydurma tutarlar: taban net 30.000, brüt 35.000
let no = 0;
const kisi = (k: Partial<UcretKisi> = {}): UcretKisi => ({
  personelId: ++no, kisiId: null, firmaId: 1, firmaKod: "OX", ad: "Personel", soyad: "A", sicilNo: null, subeAd: null, lokasyonAd: null, departman: null, gorev: null,
  grup: "NORMAL", sozlesme: "BELİRSİZ SÜRELİ", kidemBaslangic: "2020-01-01", ucretKurus: 4_000_000, ucretTipi: "DİĞER", ucretSekli: "AYLIK", tahakkukSekli: "NET", sonKarar: null, ...k,
});
const girdi = (ayar: Partial<ZamAyari> = {}, g: Partial<ZamGirdisi> = {}): ZamGirdisi => ({
  ayar: { yururluk: "2027-01-01", oran: "20", tabanNetKurus: 3_000_000, tabanBrutKurus: 3_500_000, tamTl: false, sikismaYuzde: 10, kidemAy: 12, sikismaDuzelt: false, ...ayar },
  kapsam: { firmaId: null, departman: null, gorev: null }, elle: {}, haric: [], ...g,
});
const tek = (k: Partial<UcretKisi>, a: Partial<ZamAyari> = {}) => zamHesapla([kisi(k)], girdi(a)).satirlar[0]!;

describe("ücret zammı", () => {
  it("yüzde zam kuruşa ROUND_HALF_UP yuvarlanır; istenirse tam TL", () => {
    expect(tek({ ucretKurus: 4_000_002 }, { oran: "12.5" }).yeniKurus).toBe(4_500_002);   // 4.500.002,25
    expect(tek({ ucretKurus: 4_000_004 }, { oran: "12.5" }).yeniKurus).toBe(4_500_005);   // 4.500.004,50 → yukarı
    expect(tek({ ucretKurus: 4_000_050 }, { oran: "10", tamTl: true }).yeniKurus).toBe(4_400_100);   // 44.000,55 → 44.001
  });
  it("tabanın altında kalan tabana çekilir; net ve brüt ayrı taban kullanır", () => {
    const n = tek({ ucretKurus: 2_000_000 }), b = tek({ ucretKurus: 2_000_000, tahakkukSekli: "BRÜT" });
    expect([n.yeniKurus, b.yeniKurus]).toEqual([3_000_000, 3_500_000]);
    expect(n.uyarilar).toContain("TABANA_CEKILDI");
    expect(n.uyarilar).not.toContain("TABAN_ALTI");
  });
  it("ASGARİ kart yüzdeyle değil tabanla değişir ve tipi korunur", () => {
    expect(tek({ ucretKurus: 2_800_000, ucretTipi: "ASGARİ" })).toMatchObject({ yeniKurus: 3_000_000, yeniTipi: "ASGARİ" });
  });
  it("sıkışan kıdemli uyarılır; istenirse eşiğe çıkar ve ASGARİ kart DİĞER olur", () => {
    const k = { ucretKurus: 2_800_000, ucretTipi: "ASGARİ" as const };
    expect(tek(k)).toMatchObject({ sikismaFarki: 300_000, uyarilar: expect.arrayContaining(["SIKISMA"]) });
    const d = tek(k, { sikismaDuzelt: true });
    expect(d).toMatchObject({ yeniKurus: 3_300_000, yeniTipi: "DİĞER", sikismaFarki: 0 });
    expect(d.uyarilar).toEqual(["SIKISMA_DUZELTILDI"]);
    expect(tek({ ...k, kidemBaslangic: "2026-06-01" }, { sikismaDuzelt: true }).yeniKurus).toBe(3_000_000);   // yeni giren: düzeltilmez
  });
  it("günlük ücret aylık tabanın otuzda birine çekilir, toplam ×30", () => {
    const s = zamHesapla([kisi({ ucretSekli: "GÜNLÜK", ucretKurus: 80_000 })], girdi());
    expect(s.satirlar[0]!.yeniKurus).toBe(100_000);
    expect(s.toplam.NET).toMatchObject({ kisi: 1, eskiAylik: 2_400_000, yeniAylik: 3_000_000, fark: 600_000 });
    expect(s.toplam["BRÜT"].kisi).toBe(0);
  });
  it("kısmi süreli, çırak ve yönetime taban uygulanmaz", () => {
    expect(tek({ sozlesme: "KISMİ SÜRELİ", ucretKurus: 1_000_000 })).toMatchObject({ yeniKurus: 1_200_000, tabanUzaklik: null, uyarilar: ["KISMI"] });
    expect(tek({ grup: "ÇIRAK", ucretKurus: 1_000_000 })).toMatchObject({ yeniKurus: 1_200_000, uyarilar: ["TABAN_DISI"] });
  });
  it("elle tutar her şeyin yerine geçer ama taban altı ve düşüş uyarılır; hariç kişi değişmez", () => {
    const [a, b, c] = [kisi(), kisi(), kisi({ ucretKurus: 0 })];
    const s = zamHesapla([a, b, c], girdi({}, { elle: { [a.personelId]: 2_500_000 }, haric: [b.personelId] }));
    expect(s.satirlar[0]).toMatchObject({ yeniKurus: 2_500_000, elle: true });
    expect(s.satirlar[0]!.uyarilar).toEqual(expect.arrayContaining(["TABAN_ALTI", "DUSUS"]));
    expect(s.satirlar[1]).toMatchObject({ haric: true, farkKurus: 0 });
    expect(s.satirlar[2]!.uyarilar).toContain("UCRET_YOK");
    expect(degisenler(s).map((x) => x.kisi.personelId)).toEqual([a.personelId]);
    expect(s.toplam.NET.kisi).toBe(1);
  });
  it("yeni girenlerin ortancasının altındaki kıdemli yalnız aynı firma, görev ve biçimde uyarılır", () => {
    const g = { gorev: "Kasiyer" };
    const l = [kisi({ ...g, ucretKurus: 3_500_000 }), kisi({ gorev: "KASİYER", ucretKurus: 4_000_000, kidemBaslangic: "2026-09-01" }), kisi({ ...g, firmaId: 2, ucretKurus: 3_500_000 }), kisi({ ...g, tahakkukSekli: "BRÜT" })];
    expect(zamHesapla(l, girdi()).satirlar.map((s) => s.uyarilar.includes("YENIDEN_DUSUK"))).toEqual([true, false, false, false]);
  });
  it("kapsam firma, departman ve göreve göre süzer; birden çok kart işaretlenir", () => {
    const l = [kisi({ departman: "Mağaza", kisiId: 5 }), kisi({ departman: "Depo", kisiId: 5 }), kisi({ firmaId: 2, departman: "Mağaza" })];
    const s = zamHesapla(l, girdi({}, { kapsam: { firmaId: 1, departman: "MAĞAZA", gorev: null } }));
    expect(s.satirlar.map((x) => x.kisi.personelId)).toEqual([l[0]!.personelId]);
    expect(s.satirlar[0]!.uyarilar).toContain("COK_KART");
  });
  it("tam ay: gün dolmadan ay sayılmaz", () => {
    expect([tamAy("2026-01-01", "2027-01-01"), tamAy("2026-01-02", "2027-01-01"), tamAy("2027-05-01", "2027-01-01")]).toEqual([12, 11, 0]);
  });
});
