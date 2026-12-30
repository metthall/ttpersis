import { describe, expect, it } from "vitest";
import { adimEksikleri, ayrilmaOrani, notlariOku, yedekGucu, type KritikGorev, type PerformansSatiri } from "../src/kariyer.js";
import { bantKonumu, bantOner, bantOrani, gecerliBant, ORNEK_MATRIS, terfiOnerisi } from "../src/ucret-bant.js";
import { zamHesapla, type UcretKisi, type ZamAyari } from "../src/ucret-zam.js";

const bant = { altKurus: 3_200_000, ortaKurus: 4_000_000, ustKurus: 4_800_000 };
const kisi = (k: Partial<UcretKisi> = {}): UcretKisi => ({
  personelId: 1, kisiId: null, firmaId: 1, firmaKod: "OX", ad: "Personel", soyad: "A", sicilNo: null, subeAd: null, lokasyonAd: null, departman: null, gorev: null,
  grup: "NORMAL", sozlesme: "BELİRSİZ SÜRELİ", kidemBaslangic: "2020-01-01", ucretKurus: 4_000_000, ucretTipi: "DİĞER", ucretSekli: "AYLIK", tahakkukSekli: "NET", sonKarar: null, ...k,
});
const zam = (k: Partial<UcretKisi>, a: Partial<ZamAyari> = {}) => zamHesapla([kisi(k)], {
  ayar: { yururluk: "2027-01-01", oran: "20", tabanNetKurus: 3_000_000, tabanBrutKurus: 3_500_000, tamTl: false, sikismaYuzde: 0, kidemAy: 12, sikismaDuzelt: false, matris: ORNEK_MATRIS, ...a },
  kapsam: { firmaId: null, departman: null, gorev: null }, elle: {}, haric: [],
}).satirlar[0]!;

describe("ücret bandı", () => {
  it("konum sınırları: %90 ve %110 ortaya girer", () => {
    expect([3_599_999, 3_600_000, 4_400_000, 4_400_001].map((x) => bantKonumu(x, bant))).toEqual(["ALT", "ORTA", "ORTA", "UST"]);
    expect(bantOrani(3_500_000, bant)).toBe(0.88);
  });
  it("öneri: ortanca, %20 altı ve üstü; alt sınır tabanın altına inmez", () => {
    expect(bantOner([5_000_000, 3_000_000, 4_000_000])).toEqual(bant);
    expect(bantOner([3_000_000], 2_807_550)).toEqual({ altKurus: 2_807_550, ortaKurus: 3_000_000, ustKurus: 3_600_000 });
    expect(bantOner([0])).toBeNull();
  });
  it("geçerli bant: tarihten önceki en yeni kayıt, net ve brüt ayrı", () => {
    const k = { id: 1, kod: "G1", ad: "x", sira: 1, bantlar: [{ ...bant, yururluk: "2026-01-01", tahakkukSekli: "NET" as const }, { ...bant, ortaKurus: 4_500_000, yururluk: "2027-01-01", tahakkukSekli: "NET" as const }] };
    expect([gecerliBant(k, "NET", "2026-12-31")?.ortaKurus, gecerliBant(k, "NET", "2027-01-01")?.ortaKurus, gecerliBant(k, "NET", "2025-12-31"), gecerliBant(k, "BRÜT", "2027-01-01")]).toEqual([4_000_000, 4_500_000, null, null]);
  });
});

describe("nota göre zam", () => {
  it("oran not ve bant konumundan gelir; bandı olmayan orta sütunu, notu olmayan tek oranı alır", () => {
    expect(zam({ harf: "A", bantOnce: { ...bant, ortaKurus: 5_000_000 } }).yeniKurus).toBe(5_520_000);
    expect(zam({ harf: "B", bantOnce: bant }).yeniKurus).toBe(5_120_000);
    const bantsiz = zam({ harf: "B" }), notsuz = zam({});
    expect([bantsiz.yeniKurus, notsuz.yeniKurus]).toEqual([5_120_000, 4_800_000]);
    expect(bantsiz.uyarilar).toContain("BANT_YOK");
    expect(notsuz.uyarilar).toContain("NOT_YOK");
  });
  it("kısmi süreli tam zamanlı bantla karşılaştırılmaz: orta sütun ve görünür uyarı", () => {
    const k = zam({ harf: "A", bantOnce: bant, ucretKurus: 2_000_000, sozlesme: "KISMİ SÜRELİ" });
    expect(k.yeniKurus).toBe(2_640_000);   // %32; %38 olsaydı 2.760.000
    expect(k.uyarilar).toEqual(["KISMI_BANT", "KISMI"]);
  });
  it("asgari ücretli: notu varsa karşılığını alır, tabanın altına inmez; notu yoksa tabana geçer", () => {
    const a = { ucretKurus: 2_800_000, ucretTipi: "ASGARİ" as const };
    expect(zam({ ...a, harf: "A" })).toMatchObject({ yeniKurus: 3_696_000, yeniTipi: "DİĞER" });
    expect(zam({ ...a, harf: "D" })).toMatchObject({ yeniKurus: 3_000_000, yeniTipi: "ASGARİ" });
    expect(zam(a).yeniKurus).toBe(3_000_000);
  });
  it("zamlı ücret yürürlükteki bantla karşılaştırılır; matris yoksa not etkisizdir", () => {
    expect(zam({ harf: "D", bant: { ...bant, altKurus: 4_500_000, ortaKurus: 5_000_000, ustKurus: 6_000_000 } }).uyarilar).toContain("BANT_ALTI");
    expect(zam({ harf: "A", bant }).uyarilar).toContain("BANT_USTU");
    expect(zam({ harf: "A" }, { matris: null }).yeniKurus).toBe(4_800_000);
  });
});

describe("kariyer", () => {
  it("basamak koşulları", () => {
    expect(adimEksikleri({ gorevAy: 12, harf: "B" }, { minAy: 12, minHarf: "B" })).toEqual([]);
    expect(adimEksikleri({ gorevAy: 11, harf: "C" }, { minAy: 12, minHarf: "B" })).toEqual(["SURE", "NOT_DUSUK"]);
    expect(adimEksikleri({ gorevAy: 30, harf: null }, { minAy: 12, minHarf: "B" })).toEqual(["NOT_YOK"]);
    expect(adimEksikleri({ gorevAy: 30, harf: null }, { minAy: 12, minHarf: null })).toEqual([]);
  });
  it("terfi önerisi: %15 artış ile hedef bant altının yükseği", () => {
    expect([terfiOnerisi(4_000_010, null), terfiOnerisi(4_000_000, 5_000_000)]).toEqual([4_600_100, 5_000_000]);
  });
  it("yedek gücü ayrılmış adayı saymaz; oran ortalama çalışana bölünür", () => {
    const k = (ayrildi: boolean, hazirlik: "HAZIR" | "GELISIYOR", gorevde = false) => ({ adaylar: [{ ayrildi, hazirlik, gorevde }] }) as unknown as KritikGorev;
    expect(yedekGucu([k(false, "HAZIR"), k(true, "HAZIR"), k(false, "GELISIYOR"), k(false, "HAZIR")])).toBe(50);
    expect(yedekGucu([k(false, "HAZIR", true)])).toBe(0);
    expect(yedekGucu([])).toBeNull();
    expect([ayrilmaOrani({ bas: 50, son: 70 }, 9), ayrilmaOrani({ bas: 0, son: 0 }, 1)]).toEqual([15, null]);
  });
  it("Excel'den not: ayırıcılar, küçük harf, hatalı satırlar", () => {
    const k = (personelId: number, sicilNo: string | null) => ({ personelId, sicilNo, aciklama: personelId === 1 ? "eski" : null }) as PerformansSatiri;
    const r = notlariOku("1001\tA\n1002;b\r\n\n1003, C\n1002\tA\n9999\tA\n7\tB\n1001\tE\nyalnız", [k(1, "1001"), k(2, " 1002 "), k(3, "1003"), k(4, "7"), k(5, "7"), k(6, null)]);
    expect(r.notlar).toEqual([{ personelId: 1, harf: "A", aciklama: "eski" }, { personelId: 2, harf: "B", aciklama: null }, { personelId: 3, harf: "C", aciklama: null }]);
    expect(r.hatalar.map((x) => x.split(":")[0])).toEqual(["5. satır", "6. satır", "7. satır", "8. satır", "9. satır"]);
  });
});
