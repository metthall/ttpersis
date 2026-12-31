import { describe, expect, it } from "vitest";
import {
  bolgeBirimKirilimHesapla,
  dengelemeOnerileriHesapla,
  destekMatrisiHesapla,
  dolulukOraniHesapla,
  farkMaliyetiHesapla,
  gorevKarsilastir,
  izinGunleriBirlesikHesapla,
  kisiFteHesapla,
} from "../src/norm-kadro-saf.js";
import type { NormKadroKisi, NormKadroSatiri } from "../src/tipler.js";

const kisi = (ek: Partial<NormKadroKisi> & { personelId: number }): NormKadroKisi => ({
  firmaId: 1,
  firmaKod: "PA",
  ad: `Ad${ek.personelId}`,
  soyad: "Test",
  sicil: String(ek.personelId),
  lokasyonId: 1,
  subeKod: "01",
  gorev: "Satış Danışmanı",
  disi: 0,
  kaynak: "PUANTAJ",
  dagilim: "",
  ...ek,
});

describe("norm-kadro-saf", () => {
  it("kisiFteHesapla: tam süreli, kısmi süreli ve uzun izinli ayrımı", () => {
    expect(kisiFteHesapla("BELİRSİZ", 0)).toEqual({ fte: 1, etkinFte: 1, uzunIzinli: false });
    expect(kisiFteHesapla("KISMİ SÜRELİ", 5)).toEqual({ fte: 0.5, etkinFte: 0.5, uzunIzinli: false });
    expect(kisiFteHesapla("BELİRSİZ", 14)).toEqual({ fte: 1, etkinFte: 1, uzunIzinli: false });
    expect(kisiFteHesapla("BELİRSİZ", 15)).toEqual({ fte: 1, etkinFte: 0, uzunIzinli: true });
    expect(kisiFteHesapla("KISMİ SÜRELİ", 20)).toEqual({ fte: 0.5, etkinFte: 0, uzunIzinli: true });
  });

  it("izinGunleriBirlesikHesapla: çakışan aralıkları birleştirip döneme kırpar", () => {
    expect(
      izinGunleriBirlesikHesapla(
        [
          { baslangic: "2026-09-28", bitis: "2026-10-05" },
          { baslangic: "2026-10-03", bitis: "2026-10-10" },
          { baslangic: "2026-10-11", bitis: "2026-10-12" }, // bitişik
          { baslangic: "2026-10-25", bitis: "2026-11-05" },
          { baslangic: "2026-10-20", bitis: "2026-10-15" }, // ters aralık (yok sayılır)
          { baslangic: "2026-12-01", bitis: "2026-12-05" }, // dönem dışı
        ],
        "2026-10-01",
        "2026-10-31",
      ),
    ).toBe(12 + 7);
    expect(izinGunleriBirlesikHesapla([{ baslangic: "2028-02-01", bitis: "2028-03-05" }], "2028-02-01", "2028-02-29")).toBe(29);
    expect(izinGunleriBirlesikHesapla([{ baslangic: "2026-10-01", bitis: "2026-10-05" }], "2026-10-10", "2026-10-01")).toBe(0);
    expect(izinGunleriBirlesikHesapla([], "2026-10-01", "2026-10-31")).toBe(0);
  });

  it("dolulukOraniHesapla: sıfır, negatif ve null norm koruması", () => {
    expect(dolulukOraniHesapla(5, 8)).toBe(62.5);
    expect(dolulukOraniHesapla(3, 0)).toBeNull();
    expect(dolulukOraniHesapla(3, -2)).toBeNull();
    expect(dolulukOraniHesapla(3, null)).toBeNull();
  });

  it("gorevKarsilastir: toplam tamken gizli pozisyon açığını yakalar; norm=0 iken false", () => {
    expect(gorevKarsilastir([{ id: 1, gorevAnahtar: "X", gorevAd: "X", norm: 0, kaynak: "KALICI" }], []).gizliAcik).toBe(false);
    const r = gorevKarsilastir(
      [
        { id: 1, gorevAnahtar: "MAĞAZA MÜDÜRÜ", gorevAd: "Mağaza Müdürü", norm: 1, kaynak: "KALICI" },
        { id: 2, gorevAnahtar: "SATIŞ DANIŞMANI", gorevAd: "Satış Danışmanı", norm: 2, kaynak: "DONEM" },
      ],
      [
        kisi({ personelId: 1, gorev: "Satış Danışmanı", gorevAnahtar: "SATIŞ DANIŞMANI", fte: 1, etkinFte: 1 }),
        kisi({ personelId: 2, gorev: "Satış Danışmanı", gorevAnahtar: "SATIŞ DANIŞMANI", fte: 1, etkinFte: 0, uzunIzinli: true }),
        kisi({ personelId: 3, gorev: "Satış Danışmanı", gorevAnahtar: "SATIŞ DANIŞMANI", fte: 0.5, etkinFte: 0.5 }),
      ],
    );
    expect(r.gizliAcik).toBe(true);
    expect(r.satirlar[0]).toMatchObject({ gorevAnahtar: "MAĞAZA MÜDÜRÜ", norm: 1, fiili: 0, fark: -1 });
    expect(r.satirlar[1]).toMatchObject({ gorevAnahtar: "SATIŞ DANIŞMANI", norm: 2, fiili: 3, etkinFiili: 1.5, uzunIzinliSayisi: 1, fark: 1 });
  });

  it("destekMatrisiHesapla: ödünç işgücü hareketlerini ve net destek gününü hesaplar", () => {
    const loklar = [
      { id: 1, kod: "M01", ad: "Mağaza 1", firmaKod: "PA" },
      { id: 2, kod: "M02", ad: "Mağaza 2", firmaKod: "PA" },
    ];
    const r = destekMatrisiHesapla(
      [
        kisi({
          personelId: 10,
          lokasyonId: 1,
          kartLokasyonId: 1,
          calisilanGunler: [
            { lokasyonId: 1, gun: 18 },
            { lokasyonId: 2, gun: 6 },
          ],
        }),
        kisi({
          personelId: 11,
          lokasyonId: 2,
          kartLokasyonId: 2,
          calisilanGunler: [{ lokasyonId: 1, gun: 2 }],
        }),
      ],
      loklar,
    );
    expect(r.hareketler).toHaveLength(2);
    expect(r.hareketler[0]).toMatchObject({ kaynakId: 1, hedefId: 2, kisiSayisi: 1, toplamGun: 6 });
    expect(r.ozet.get(1)).toEqual({ alinanGun: 2, verilenGun: 6, netGun: -4 });
    expect(r.ozet.get(2)).toEqual({ alinanGun: 6, verilenGun: 2, netGun: 4 });
  });

  it("dengelemeOnerileriHesapla: aynı bölge ve görev uyumunu önceliklendirir", () => {
    const lok = (ek: Partial<NormKadroSatiri> & { id: number; kod: string }): NormKadroSatiri => ({
      firmaKod: "PA",
      ad: ek.kod,
      birim: "MAĞAZA",
      bolge: "Marmara",
      il: "İstanbul",
      norm: 2,
      fiili: 2,
      fark: 0,
      kisiler: [],
      ...ek,
    });
    const r = dengelemeOnerileriHesapla([
      lok({
        id: 1,
        kod: "M01",
        norm: 2,
        fiili: 4,
        fark: 2,
        gorevKirilimi: [
          { gorevAnahtar: "SATIŞ", gorevAd: "Satış", hedefId: 1, norm: 1, kaynak: "KALICI", fiili: 3, etkinFiili: 3, uzunIzinliSayisi: 0, fark: 2 },
        ],
      }),
      lok({
        id: 2,
        kod: "M02",
        norm: 3,
        fiili: 2,
        fark: -1,
        gorevKirilimi: [
          { gorevAnahtar: "SATIŞ", gorevAd: "Satış", hedefId: 2, norm: 2, kaynak: "KALICI", fiili: 1, etkinFiili: 1, uzunIzinliSayisi: 0, fark: -1 },
        ],
      }),
      lok({ id: 3, kod: "M03", bolge: "Ege", il: "İzmir", norm: 2, fiili: 1, fark: -1 }),
    ]);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ kaynakKod: "M01", hedefKod: "M02", onerilenKisi: 1, eslesme: "BOLGE", gorevAd: "Satış" });
    expect(r[1]).toMatchObject({ kaynakKod: "M01", hedefKod: "M03", onerilenKisi: 1, eslesme: "BIRIM" });
  });

  it("farkMaliyetiHesapla ve bolgeBirimKirilimHesapla tam sayı kuruşla çalışır", () => {
    expect(farkMaliyetiHesapla(-2, 4500000, 4000000)).toBe(-9000000);
    expect(farkMaliyetiHesapla(1, null, 4000000)).toBe(4000000);
    expect(farkMaliyetiHesapla(0, 4500000, 4000000)).toBe(0);
    expect(farkMaliyetiHesapla(-1, null, null)).toBeNull();

    const kir = bolgeBirimKirilimHesapla(
      [
        {
          id: 1, firmaKod: "PA", kod: "M01", ad: "M1", birim: "MAĞAZA", bolge: "Marmara",
          norm: 4, fiili: 3, etkinFiili: 2.5, fark: -1, m2: 200, fmSaat: 12.5,
          maliyetKurus: 12000000, farkMaliyetiKurus: -4000000, acikTalepSayisi: 1, kisiler: [],
        },
        {
          id: 2, firmaKod: "PA", kod: "M02", ad: "M2", birim: "MAĞAZA", bolge: "Marmara",
          norm: 2, fiili: 2, etkinFiili: 2, fark: 0, m2: 100, fmSaat: 3.5,
          maliyetKurus: 8000000, farkMaliyetiKurus: 0, acikTalepSayisi: 0, kisiler: [],
        },
      ],
      "bolge",
    );
    expect(kir).toEqual([
      {
        etiket: "Marmara",
        lokasyonSayisi: 2,
        norm: 6,
        fiili: 5,
        etkinFiili: 4.5,
        fark: -1,
        dolulukOrani: 83.3,
        m2: 300,
        m2BasiKisi: 0.0167,
        fmSaat: 16,
        maliyetKurus: 20000000,
        farkMaliyetiKurus: -4000000,
        acikTalepSayisi: 1,
      },
    ]);
  });
});
