/** Prim ekranının saf hesapları: süzgeç, mağaza sırası, gruplama, önceki aylar, liste durumu ve simülasyon farkı. Veriler uydurmadır. */
import { describe, expect, it } from "vitest";
import { listeDurumlari, listeYok } from "../../desktop/src/renderer/src/sayfalar/prim/listeDurumu.js";
import { BOS_SENARYO, farklar, senaryoDegisen } from "../../desktop/src/renderer/src/sayfalar/prim/simulasyonHesap.js";
import { bolgeSec, BOS_SUZGEC, gecmisHaritasi, grupDuzeni, magazayaGrupla, oncekiDonemler, sonAylar, suz, tabloSatirlari } from "../../desktop/src/renderer/src/sayfalar/prim/tabloSuzgec.js";
import { PRIM_BASLANGIC } from "@bordro/motor";

const magaza = (id: number, bolge: string, ciro: number, kota: number) => ({ id, ad: `Mağaza ${id}`, bolge, ciroKurus: ciro, kotaKurus: kota, yuzde: String(Math.floor((ciro / kota) * 100) / 100) });
const kisi = (id: number, ad: string, gorev: string, magazaId: number | null, net = 0, kota = 0, prim = 0, bolge: string | null = null) => ({
  personelId: id, adSoyad: `Personel ${ad}`, sicil: String(1000 + id), gorevler: [{ gorev, magazaId, bolge }], magazalar: net || kota ? [{ magazaId, netKurus: net, kotaKurus: kota, dosyaKotaKurus: kota }] : [],
  sonuc: { toplamKurus: prim, netKurus: prim, uyarilar: [], hucreler: {} }, degisiklikler: [], sayimBorcKurus: 0, onlineUrun: 0, onlineKusurlu: 0,
});
const veri = {
  parametre: PRIM_BASLANGIC, magazalar: [magaza(2, "R", 90, 100), magaza(1, "R", 100, 100), magaza(3, "S", 70, 100)], bolgeler: [{ bolge: "R" }, { bolge: "S" }], eslesmeyenler: [],
  kisiler: [kisi(1, "A", "MUDUR", 1, 0, 0, 50), kisi(2, "B", "SATIS", 1, 40, 50, 0), kisi(3, "C", "SATIS", 1, 60, 50, 90), kisi(4, "D", "KASA", 1, 0, 0, 10), kisi(5, "E", "SATIS", 2, 90, 100, 30), kisi(6, "F", "BOLGE", null, 0, 0, 80, "R"), kisi(7, "G", "SATIS", 3, 70, 100, 0), kisi(8, "H", "SATIS", null)],
} as never;
const adlar = (l: Array<{ kisi: { adSoyad: string } }>) => l.map((r) => r.kisi.adSoyad.slice(-1)).join("");

describe("prim tablosu", () => {
  const l = tabloSatirlari(veri);
  it("süzgeçler: bölge müdürü mağazalarını ve kendisini getirir, birden çok mağaza seçilir, farklı süzgeçler birlikte daraltır", () => {
    const s = (x: object) => adlar(suz(l, { ...BOS_SUZGEC, ...x }));
    expect([s({}), s({ bolge: ["R"] }), s({ magaza: ["1", "3"] }), s({ bolge: ["R"], gorev: ["SATIS"] }), s({ gorev: ["SATIS"], basari: ["100"] }), s({ basari: ["yok"], durum: ["primli"] })]).toEqual(["ABCDEFGH", "ABCDEF", "ABCDG", "BCE", "C", "ADF"]);
    expect(bolgeSec({ ...BOS_SUZGEC, magaza: ["1", "3"] }, ["S"], veri).magaza).toEqual(["3"]);
  });
  it("gruplar: mağaza adıyla, MKD (müdür, kasa, depo), satış, iade; 10.000 TL altı sıraya girmez", () => {
    expect(magazayaGrupla(l, veri).map((g) => [g.ad, adlar(g.satirlar), g.saticiSayisi, g.netKurus, g.mudursuz])).toEqual([
      ["Mağaza 1", "ADCB", 0, 150, false],
      ["Mağaza 2", "E", 0, 30, true],
      ["Mağaza 3", "G", 0, 0, true],
      ["Bölge müdürleri", "F", 0, 80, false],
      ["Mağazası belli olmayanlar", "H", 0, 0, false],
    ]);
  });
  it("3 bloklu yapı: 10.000 TL sıralama eşiği, kotalı müdür M/S çift satır (çift sayım yok) ve diğer mağaza iadesi", () => {
    const blokVeri = {
      parametre: PRIM_BASLANGIC,
      magazalar: [
        { ...magaza(1, "R", 2_000_000, 2_000_000), tur: "NORMAL" },
        { ...magaza(2, "R", 1_500_000, 1_500_000), tur: "NORMAL" },
      ],
      bolgeler: [{ bolge: "R" }],
      eslesmeyenler: [],
      kisiler: [
        // Müdür hem MKD hem satış+kota (12.000 TL) -> M/S rozeti, 2 satır, net prim çift sayılmaz
        {
          personelId: 10, adSoyad: "Personel M", sicil: "1010",
          gorevler: [{ gorev: "MUDUR", magazaId: 1, bolge: null }],
          magazalar: [{ magazaId: 1, netKurus: 1_200_000, kotaKurus: 1_000_000, dosyaKotaKurus: 1_000_000 }],
          sonuc: {
            toplamKurus: 550, netKurus: 500, uyarilar: [], hucreler: {},
            satirlar: [
              { tur: "MUDUR", magazaId: 1, kurus: 400, kuralCarpan: "1", carpan: "1" },
              { tur: "SATIS", magazaId: 1, kurus: 150, kuralCarpan: "1", carpan: "1" },
            ],
          },
          degisiklikler: [], sayimBorcKurus: 50, onlineUrun: 0, onlineKusurlu: 0,
        },
        // Kasa sorumlusu (kotasız) -> K rozeti
        kisi(11, "K", "KASA", 1, 0, 0, 100),
        // Depo sorumlusu (kotasız) -> D rozeti
        kisi(12, "D", "DEPO", 1, 0, 0, 80),
        // 15.000 TL satan satıcı -> 1. sıra
        kisi(13, "S1", "SATIS", 1, 1_500_000, 1_000_000, 200),
        // 9.500 TL satan satıcı (10.000 TL altı) -> sıraya girmez
        kisi(14, "S2", "SATIS", 1, 950_000, 1_000_000, 50),
        // Mağaza 2'nin satıcısı, Mağaza 1'de -50.000 kuruş iade almış -> Mağaza 1'de IADE bloğunda
        {
          personelId: 15, adSoyad: "Personel I", sicil: "1015",
          gorevler: [{ gorev: "SATIS", magazaId: 2, bolge: null }],
          magazalar: [
            { magazaId: 2, netKurus: 1_100_000, kotaKurus: 1_000_000, dosyaKotaKurus: 1_000_000 },
            { magazaId: 1, netKurus: -50_000, kotaKurus: 0, dosyaKotaKurus: 0 },
          ],
          sonuc: {
            toplamKurus: 120, netKurus: 120, uyarilar: [], hucreler: {},
            satirlar: [{ tur: "SATIS", magazaId: 2, kurus: 120, kuralCarpan: "1", carpan: "1" }],
          },
          degisiklikler: [], sayimBorcKurus: 0, onlineUrun: 0, onlineKusurlu: 0,
        },
        // Mağaza 1'in kendi satıcısı, kendi mağazasında net eksi -> SATIS bloğunda kalır (IADE değil)
        kisi(16, "E", "SATIS", 1, -10_000, 0, 0),
      ],
    } as never;

    const satirlar = tabloSatirlari(blokVeri);
    const mudurSatirlari = satirlar.filter((r) => r.kisi.personelId === 10);
    expect(mudurSatirlari.map((r) => [r.blok, r.rozet, r.satisKurus, r.satirNetKurus])).toEqual([
      ["MKD", "M/S", 0, 350],
      ["SATIS", null, 1_200_000, 150],
    ]);
    expect(mudurSatirlari.reduce((t, r) => t + r.satirNetKurus, 0)).toBe(500);

    const gruplar = magazayaGrupla(satirlar, blokVeri);
    const m1 = gruplar.find((g) => g.ad === "Mağaza 1")!;
    expect(m1.mudursuz).toBe(false);
    // 10.000 TL üstü: S1 (15.000 TL -> 1/2), M (12.000 TL -> 2/2); S2 (9.500 TL) ve E (-100 TL) sırasız
    expect(m1.saticiSayisi).toBe(2);
    expect(m1.satirlar.map((r) => [r.blok, r.kisi.adSoyad.replace("Personel ", ""), r.rozet, r.sira])).toEqual([
      ["MKD", "M", "M/S", null],
      ["MKD", "K", "K", null],
      ["MKD", "D", "D", null],
      ["SATIS", "S1", null, 1],
      ["SATIS", "M", null, 2],
      ["SATIS", "S2", null, null],
      ["SATIS", "E", null, null],
      ["IADE", "I", null, null],
    ]);
    const iadeSatiri = m1.satirlar.find((r) => r.blok === "IADE")!;
    expect(iadeSatiri.satirNetKurus).toBe(0);
    expect(iadeSatiri.satisKurus).toBe(-50_000);
    // Mağaza 2'de müdür yok
    expect(gruplar.find((g) => g.ad === "Mağaza 2")!.mudursuz).toBe(true);
  });
  it("sıralama grupları bozmaz; başlığı süzülmüş grubun kişileri birlikte kalır", () => {
    const x = (s: string) => ({ s, grup: s[0]!, baslik: s.length === 1 });
    expect(grupDuzeni(["b2", "c1", "a", "b", "a2", "b1", "a1", "c2"].map(x), (y) => y).map((y) => y.s)).toEqual(["a", "a2", "a1", "b", "b2", "b1", "c1", "c2"]);
  });
  it("önceki üç ay yıl başında da doğru; kaydı olmayan ay boş", () => {
    expect(oncekiDonemler(2027, 2)).toEqual(["2027-01", "2026-12", "2026-11"]);
    const g = gecmisHaritasi([{ sicil: "1002", donem: "2026-12", satisKurus: 1, iadeKurus: 0, netKurus: 1, kotaKurus: 1, basari: 1, magazalar: ["Mağaza 1"] }]);
    expect(sonAylar(g, "1002", 2027, 2).map((a) => a.kayit?.basari ?? null)).toEqual([null, 1, null]);
    expect(sonAylar(g, "", 2027, 2).every((a) => a.kayit === null)).toBe(true);
  });
  it("çoklu satış lokasyonu: 3 farklı mağazada satışı olan kişi 3 grupta görünür ve net prim çift sayılmaz", () => {
    const cokluVeri = {
      parametre: PRIM_BASLANGIC,
      magazalar: [magaza(1, "R", 100, 100), magaza(2, "R", 100, 100), magaza(3, "S", 100, 100)],
      bolgeler: [{ bolge: "R" }, { bolge: "S" }],
      eslesmeyenler: [],
      kisiler: [{
        personelId: 99, adSoyad: "Personel Coklu", sicil: "9099",
        gorevler: [{ gorev: "SATIS", magazaId: null, bolge: null }],
        magazalar: [
          { magazaId: 1, netKurus: 1000, kotaKurus: 1000, dosyaKotaKurus: 1000 },
          { magazaId: 2, netKurus: 2500, kotaKurus: 2000, dosyaKotaKurus: 2000 },
          { magazaId: 3, netKurus: 500, kotaKurus: 0, dosyaKotaKurus: 0 },
        ],
        sonuc: {
          toplamKurus: 350, netKurus: 300, uyarilar: [], hucreler: {},
          satirlar: [
            { tur: "SATIS", magazaId: 1, kurus: 100, kuralCarpan: "1", carpan: "1" },
            { tur: "SATIS", magazaId: 2, kurus: 200, kuralCarpan: "1", carpan: "1" },
            { tur: "ROTASYON", magazaId: 3, kurus: 50, kuralCarpan: "1", carpan: "1" },
          ],
        },
        degisiklikler: [], sayimBorcKurus: 50, onlineUrun: 0, onlineKusurlu: 0,
      }],
    } as never;
    const satirlar = tabloSatirlari(cokluVeri);
    expect(satirlar).toHaveLength(3);
    expect(satirlar.map((r) => r.yer)).toEqual([1, 2, 3]);
    // Toplam net prim çift sayılmaz (sayım kesintisi birincil satır olan en yüksek satışlı mağaza 2'den düşülür: 300 - (100+50) = 150)
    expect(satirlar.reduce((t, r) => t + r.satirNetKurus, 0)).toBe(300);
    expect(satirlar.find((r) => r.yer === 2)!.anaSatir).toBe(true);
    expect(satirlar.find((r) => r.yer === 2)!.satirNetKurus).toBe(150);
    expect(satirlar.find((r) => r.yer === 1)!.satirNetKurus).toBe(100);
    expect(satirlar.find((r) => r.yer === 3)!.satirNetKurus).toBe(50);
    const gruplar = magazayaGrupla(satirlar, cokluVeri);
    expect(gruplar.map((g) => g.ad)).toEqual(["Mağaza 1", "Mağaza 2", "Mağaza 3"]);
    expect(suz(satirlar, { ...BOS_SUZGEC, magaza: ["3"] }).map((r) => [r.yer, r.satisKurus])).toEqual([[3, 500]]);
  });
});
describe("dosya al ve simülasyon", () => {
  it("alınan listeler görünür, dosyada beklenen liste yoksa uyarır", () => {
    expect(listeDurumlari(veri)).toEqual({ satis: "3 mağaza alındı", magaza: "3 mağaza alındı", kisisel: "4 kişi alındı", online: null });
    const s = { dosya: "", sayfalar: [], listeler: ["magaza" as const], taninmayan: [], uyarilar: [] };
    expect([listeYok(s, "magaza"), listeYok(s, "online")]).toEqual([null, expect.stringContaining("online paket")]);
  });
  it("fark mağaza ve kişi bazında; değişen değerler sayılır", () => {
    const kisiler = (veri as { kisiler: Array<{ personelId: number; sonuc: { netKurus: number } }> }).kisiler.map((k) => ({ personelId: k.personelId, netKurus: k.sonuc.netKurus + (k.personelId === 5 ? 20 : 0), basari: null }));
    const f = farklar(veri, { toplamKurus: 0, netKurus: 0, primliSayisi: 0, kisiler, magazalar: [{ id: 2, yuzde: "1" }] });
    expect(f.map((g) => g.deneme - g.gercek)).toEqual([0, 20, 0, 0, 0]);
    expect([f[1]!.yuzde, f[1]!.denemeYuzde]).toEqual(["0.9", "1"]);
    const p = structuredClone(PRIM_BASLANGIC); p.magazaEsik = "0.75"; p.basamaklar[5]!.satis = "2.00";
    expect([senaryoDegisen(BOS_SENARYO, PRIM_BASLANGIC), senaryoDegisen({ parametre: p, kotaYuzde: -5, magazaKota: { 1: 3 } }, PRIM_BASLANGIC)]).toEqual([0, 3]);
  });
});
