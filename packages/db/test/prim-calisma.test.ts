import { describe, expect, it } from "vitest";
import {
  calisilanGunHesapla,
  hakEdisAraligi,
  kidemBasamagiOrani,
  kuralOzetiMetni,
  netButceOlcegiHesapla,
  primCalismaTutari,
  primCalismaTutariDetay,
  primKirilimHesapla,
} from "../src/prim-calisma.js";

const k = (ek: object = {}) => ({ ucretKurus: 3_333_333, performans: 100, elleKurus: null, ...ek });

describe("prim çalışması tutarı", () => {
  it("sabit tutar performansla çarpılır, yarım kuruş yukarı yuvarlanır", () => {
    const c = { yontem: "SABIT" as const, sabitKurus: 101, maasYuzde: null };
    expect([100, 50, 0, 120].map((performans) => primCalismaTutari(c, k({ performans })))).toEqual([101, 51, 0, 121]);
  });

  it("net ücretin yüzdesi; net ücreti bilinmeyen null döner", () => {
    const c = { yontem: "MAAS" as const, sabitKurus: null, maasYuzde: 50 };
    expect(primCalismaTutari(c, k())).toBe(1_666_667);
    expect(primCalismaTutari(c, k({ ucretKurus: null }))).toBeNull();
  });

  it("elle tutar her yöntemde geçerlidir", () => {
    expect(primCalismaTutari({ yontem: "ELLE", sabitKurus: null, maasYuzde: null }, k())).toBeNull();
    expect(primCalismaTutari({ yontem: "MAAS", sabitKurus: null, maasYuzde: 50 }, k({ elleKurus: 0 }))).toBe(0);
  });

  it("hak ediş aralığı ve çalışılan gün (artık yıl dahil)", () => {
    expect(hakEdisAraligi(2026, 12, 6)).toEqual({ bas: "2026-07-01", son: "2026-12-31", toplamGun: 184 });
    expect(hakEdisAraligi(2024, 12, 12)).toEqual({ bas: "2024-01-01", son: "2024-12-31", toplamGun: 366 });
    expect(calisilanGunHesapla("2026-10-01", null, "2026-07-01", "2026-12-31")).toBe(92);
    expect(calisilanGunHesapla("2025-01-01", "2026-08-31", "2026-07-01", "2026-12-31")).toBe(62);
    expect(calisilanGunHesapla("2027-01-01", null, "2026-07-01", "2026-12-31")).toBe(0);
  });

  it("kıdem basamakları ve kıstelyevm + izin düşümü", () => {
    const basamaklar = [{ minAy: 3, yuzde: 50 }, { minAy: 6, yuzde: 75 }, { minAy: 12, yuzde: 100 }];
    expect(kidemBasamagiOrani(2, basamaklar)).toBe(0);
    expect(kidemBasamagiOrani(3, basamaklar)).toBe(50);
    expect(kidemBasamagiOrani(11, basamaklar)).toBe(75);
    expect(kidemBasamagiOrani(24, basamaklar)).toBe(100);

    const c = {
      yontem: "SABIT" as const,
      sabitKurus: 1_000_000,
      maasYuzde: null,
      kurallar: {
        kidemBasamaklari: basamaklar,
        kist: { etkin: true, donemAy: 6 as const, izinDus: true, izinTurleri: ["ÜCRETSİZ" as const] },
      },
    };
    const r = primCalismaTutariDetay(c, k({ kidemAy: 8, calisilanGun: 100, donemGun: 200, dusulenIzinGun: 20 }));
    // 1_000_000 * 0.75 * (80 / 200) = 300_000
    expect(r.tutarKurus).toBe(300_000);
    expect(r.hesapOzeti).toContain("kıdem %75");
    expect(r.hesapOzeti).toContain("kıst 80/200");
  });

  it("performans notu, birim/kademe çarpanı, taban/tavan ve yuvarlama", () => {
    const c = {
      yontem: "MAAS" as const,
      sabitKurus: null,
      maasYuzde: 50,
      kurallar: {
        performansNotu: { etkin: true, yil: 2025, carpanlar: { A: 120, B: 100, C: 80, D: 0, YOK: 100 } },
        birimOranlari: { MERKEZ: 110 },
        kademeCarpanlari: { K1: 100, K2: 125 },
        tabanKurus: 500_000,
        tavanKurus: 2_500_000,
        yuvarlamaKurus: 10_000 as const,
      },
    };
    // D notu -> 0 (taban uygulanmaz çünkü 0)
    expect(primCalismaTutari(c, k({ ucretKurus: 2_000_000, performansHarf: "D" }))).toBe(0);
    // Düşük tutar -> taban 500_000
    expect(primCalismaTutari(c, k({ ucretKurus: 400_000, performansHarf: "C" }))).toBe(500_000);
    // Yüksek tutar -> tavan 2_500_000
    expect(primCalismaTutari(c, k({ ucretKurus: 5_000_000, performansHarf: "A", birim: "MERKEZ", kademeKod: "K2" }))).toBe(2_500_000);
    // Normal: 2_000_000 * 0.50 * 1.20 = 1_200_000 -> 100 TL yuvarlama 1_200_000
    expect(primCalismaTutari(c, k({ ucretKurus: 2_000_000, performansHarf: "A" }))).toBe(1_200_000);
    // Yuvarlama: 2_015_000 * 0.50 = 1_007_500 -> 100 TL adımıyla 1_010_000
    expect(primCalismaTutari(c, k({ ucretKurus: 2_015_000, performansHarf: null }))).toBe(1_010_000);
  });

  it("bütçe ölçeği ve net bütçeye sığdırma", () => {
    const c = { yontem: "MAAS" as const, sabitKurus: null, maasYuzde: 50, kurallar: {} };
    const kisiler = [
      k({ ucretKurus: 4_000_000 }), // baz 2_000_000
      k({ ucretKurus: 6_000_000 }), // baz 3_000_000
      k({ ucretKurus: 4_000_000, elleKurus: 1_000_000 }), // sabit 1_000_000
    ];
    // Hedef 3_500_000 => elle 1_000_000 + kurallı 2_500_000 => ölçek %50 (5000)
    const r = netButceOlcegiHesapla(c, kisiler, 3_500_000);
    expect(r.olcekOnBinde).toBe(5000);
    expect(r.toplamNetKurus).toBe(3_500_000);
    expect(() => netButceOlcegiHesapla(c, kisiler, 500_000)).toThrow(/Elle girilen/);
  });

  it("kırılım ve kural özeti metni", () => {
    const kr = primKirilimHesapla([
      { personelId: 1, firmaKod: "FX", birim: "MAĞAZA", lokasyon: "Şube 1", kademeKod: "K1", tutarKurus: 100_000 },
      { personelId: 2, firmaKod: "FX", birim: "MAĞAZA", lokasyon: "Şube 1", kademeKod: "K1", tutarKurus: 300_000 },
      { personelId: 3, firmaKod: "FY", birim: "MERKEZ", lokasyon: "Merkez", kademeKod: null, tutarKurus: 400_000 },
    ]);
    expect(kr.firma[0]).toMatchObject({ ad: "FX", kisiSayisi: 2, netKurus: 400_000, ortalamaNetKurus: 200_000, ortancaNetKurus: 200_000, payYuzde: 50 });
    expect(kr.kademe.find((x) => x.ad === "Kademesiz")?.netKurus).toBe(400_000);
    expect(kuralOzetiMetni({ yontem: "MAAS", sabitKurus: null, maasYuzde: 50, kurallar: { kist: { etkin: true, donemAy: 6, izinDus: true, izinTurleri: ["ÜCRETSİZ"] }, olcekOnBinde: 8500 } })).toContain("6 ay kıst (izin düşer)");
  });

  it("yuvarlama taban/tavan sınırlarını bozmaz ve null birim DİĞER çarpanını kullanır", () => {
    const c = {
      yontem: "SABIT" as const,
      sabitKurus: 501_000,
      maasYuzde: null,
      kurallar: { tabanKurus: 502_000, tavanKurus: 2_506_000, yuvarlamaKurus: 10_000 as const, birimOranlari: { "DİĞER": 110 } },
    };
    // 501_000 * 1.10 = 551_100 -> 100 TL yuvarlama 550_000 (DİĞER çarpanı null birimde uygulandı)
    expect(primCalismaTutari(c, k({ birim: null }))).toBe(550_000);
    // Taban 502_000 > yuvarlanmış 500_000 -> taban korunur (502_000)
    expect(primCalismaTutari({ ...c, kurallar: { tabanKurus: 502_000, yuvarlamaKurus: 10_000 as const } }, k({ performans: 100 }))).toBe(502_000);
    // Tavan 2_506_000 < yuvarlanmış 2_510_000 -> tavan korunur (2_506_000)
    expect(primCalismaTutari({ yontem: "SABIT" as const, sabitKurus: 2_508_000, maasYuzde: null, kurallar: { tavanKurus: 2_506_000, yuvarlamaKurus: 10_000 as const } }, k())).toBe(2_506_000);
  });
});
