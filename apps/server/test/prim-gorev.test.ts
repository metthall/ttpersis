/** Veriler ve tutarlar uydurmadır. Unvan değişimi yeni müdürlük hakkı doğurmaz. */
import { describe, expect, it } from "vitest";
import type { PrimGorevKaydi } from "@bordro/db/tipler";
import { PRIM_BASLANGIC, primHesapla, type PrimMagaza } from "@bordro/motor";
import { ayGorevleriniCoz, otomatikMudurGorevleriniBirlestir } from "../src/prim/servis.js";

const gorev = (ek: Partial<PrimGorevKaydi> = {}): PrimGorevKaydi => ({ gorev: "MUDUR", unvan: "Mağaza Müdürü", elle: false, magazaId: 1, ucretKurus: 4_000_000, primGunu: 15, primYuzdesi: 100, ...ek });
const magaza: PrimMagaza = { id: 1, ad: "Mağaza A", bolge: null, tur: "NORMAL", ciroKurus: 100_000_000, kotaKurus: 100_000_000, urunAdedi: null, faturaAdedi: null, belgeOrt: "1.88" };
const hesap = (gorevler: PrimGorevKaydi[]) => primHesapla(PRIM_BASLANGIC, new Map([[1, magaza]]), { personelId: 1, gorevler, satislar: [], onlineUrun: 0, onlineKusurlu: 0, kampanyaKurus: 0, sayimBorcKurus: 0, sayimKes: false });

describe("tek mağazada otomatik müdürlük", () => {
  it("yalnız unvanı değişen müdür kadrosunu tek 30 günlük görev olarak üretir", () => {
    const sonuc = ayGorevleriniCoz(2026, 12, 30, true, { unvan: "Mağaza Müdürü", primRolu: "MUDUR" }, [
      { tarih: "2026-01-01", tur: "GÖREV", orgGorevId: 1, orgGorevAd: "Mağaza Sorumlusu", primRolu: "MUDUR", yeniDeger: null },
      { tarih: "2026-12-16", tur: "GÖREV", orgGorevId: 2, orgGorevAd: "Mağaza Müdürü", primRolu: "MUDUR", yeniDeger: null },
    ]);
    expect(sonuc).toEqual([{ gorev: "MUDUR", unvan: "Mağaza Müdürü", primGunu: 30 }]);
  });

  it("önceden kayıtlı iki parçayı birleştirir: 40.000 müdür + tek 5.000 belge; çoklu kalkar", () => {
    const eski = [gorev({ unvan: "Mağaza Sorumlusu" }), gorev()];
    expect(hesap(eski).netKurus).toBe(5_000_000); // Eski hata: belge iki kez ekleniyordu.
    const birlesik = otomatikMudurGorevleriniBirlestir(eski), sonuc = hesap(birlesik);
    expect(birlesik).toEqual([gorev({ primGunu: 30 })]);
    expect(eski.map(g => g.primGunu)).toEqual([15, 15]);
    expect(sonuc).toMatchObject({ netKurus: 4_500_000, kuralToplamKurus: 4_500_000 });
    expect(sonuc.hucreler.mud?.coklu).toBeUndefined();
    expect(sonuc.satirlar.map(s => [s.tur, s.kurus])).toEqual([["MUDUR", 4_000_000], ["BELGE", 500_000]]);
  });

  it("29 günlük ve elle çarpanlı hesapta günleri ve çarpanı korur; yuvarlama tek hak edişte yapılır", () => {
    const sonuc = hesap(otomatikMudurGorevleriniBirlestir([gorev({ primGunu: 14 }), gorev()]).map(g => ({ ...g, elleCarpan: "0.6" })));
    expect(sonuc.netKurus).toBe(2_820_000); // 40.000 × 0,6 × 29/30 + 5.000
    expect(sonuc.satirlar[0]?.carpan).toBe("0.6");
  });

  it.each([
    [gorev({ magazaId: 2 })], [gorev({ ucretKurus: 5_000_000 })],
    [gorev({ primYuzdesi: 50 })], [gorev({ elle: true })],
    [gorev({ magazaId: null })], [gorev({ gorev: "KASA" })],
    [gorev({ elleCarpan: "0.6" })], [gorev({ primGunu: 30 })],
  ])("farklı mağaza, hesap koşulu ve elle görevleri birleştirmez: %j", (ikinci) => {
    const girdiler = [gorev(), ikinci];
    expect(otomatikMudurGorevleriniBirlestir(girdiler)).toEqual(girdiler);
  });
});
