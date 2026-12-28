import { describe, expect, it } from "vitest";
import type { CiktiVerisi } from "../src/cikti-ortak.js";
import { ucretPusulalariHtml } from "../src/cikti-sablon.js";
import { pusulaBilgisi, pusulaEksikGun } from "../src/pusula-saf.js";
import type { BordroSatiri } from "../src/tipler.js";

type Kalem = { ad: string; net: string; brut: string };
const satir = (o: { gun?: number; kalemler?: Kalem[]; puantaj?: object; sonuc?: object } & Partial<Omit<BordroSatiri, "puantaj" | "sonuc">> = {}): BordroSatiri => {
  const { gun = 30, kalemler = [], puantaj, sonuc, ...diger } = o;
  return {
    personelId: 1, istihdamId: null, subeId: 1, ad: "Personel", soyad: "A", iseGiris: "2025-01-01", istenCikis: null, grup: "NORMAL", kanunNo: "05510",
    ucretKurus: 3_000_000, ucretSekli: "AYLIK", tahakkukSekli: "NET", izin: null,
    puantaj: { primGunu: gun, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {}, ...puantaj },
    sonuc: { aylikBrut: "36000.00", brutToplam: "36000.00", netOdenecek: "30000.00", kalemler, ...sonuc },
    ...diger,
  } as unknown as BordroSatiri;
};
const veri = (s: BordroSatiri, o: Partial<CiktiVerisi> = {}, ay = 11): CiktiVerisi => ({
  firma: { kod: "ORNEK", unvan: "Örnek Firma A.Ş.", vergi_no: null, vergi_dairesi: null, adres: null },
  subeler: new Map(), personeller: new Map(), baslik: "Kasım 2026", antet: { stil: "", logoHtml: "", altBilgi: "" },
  donem: { firmaId: 1, yil: 2026, ay, durum: "KİLİTLİ", kilitZamani: null, satirlar: [s] } as unknown as CiktiVerisi["donem"],
  izinler: new Map(), mesaiOnaylari: new Map(), mesaiYuzde: { fazla: 150, tatil: 100 }, brutOdemeler: new Set(), ...o,
});
const izin = (tur: string, baslangic: string, bitis: string) => ({ personel_id: 1, tur, baslangic, bitis });

describe("ücret pusulası", () => {
  it("bordrodaki saatler FM1/FM2, diğer kalemler ek ödeme; net ve brüt ayrı", () => {
    const s = satir({ puantaj: { fm1Saat: "10", fm2Saat: "7.5" }, kalemler: [
      { ad: "F.MESAİ 1", net: "2000.00", brut: "2800.00" }, { ad: "F.MESAİ 2", net: "1000.00", brut: "1400.00" }, { ad: "YOL ÜCRETİ", net: "500.00", brut: "700.00" }] });
    const b = pusulaBilgisi(veri(s), s);
    expect(b.mesailer).toEqual([{ ad: "FM1 Fazla mesai", saat: 10, net: 200000, brut: 280000 }, { ad: "FM2 Resmi tatil", saat: 7.5, net: 100000, brut: 140000 }]);
    expect(b.ekOdemeler).toEqual([{ ad: "YOL ÜCRETİ", saat: null, net: 50000, brut: 70000 }]);
    expect([b.gunlukBrut, b.aylikBrut]).toEqual([120000, 3600000]);
  });

  it("onaylanan tek mesai kalemi saatlere göre FM1/FM2'ye ayrılır, toplam değişmez; tutar farklıysa saat gösterilmez", () => {
    const s = satir({ kalemler: [{ ad: "FAZLA MESAİ", net: "3000.01", brut: "4200.01" }] });
    const onay = (tutarKurus: number) => ({ mesaiOnaylari: new Map([[1, { fazlaDk: 600, tatilDk: 450, tutarKurus }]]) });
    const [a, c] = pusulaBilgisi(veri(s, onay(300001)), s).mesailer;
    expect([a!.saat, a!.net, c!.saat, c!.net]).toEqual([10, 200001, 7.5, 100000]);
    expect(a!.brut + c!.brut).toBe(420001);
    expect(pusulaBilgisi(veri(s, onay(999)), s).mesailer).toEqual([{ ad: "FM1 Fazla mesai", saat: null, net: 300001, brut: 420001 }]);
  });

  it("brüt girilen ödemenin neti ay netinden bulunur; iki belirsiz kalemde tahmin yapılmaz", () => {
    const kalemler = [{ ad: "PRİM", net: "1400.00", brut: "1400.00" }];
    const o = { brutOdemeler: new Set(["PRİM"]) };
    const s = satir({ kalemler, sonuc: { netOdenecek: "30500.00" }, puantaj: { kesintiler: { "AVANS KESİNTİSİ": 50000 } } });
    expect(pusulaBilgisi(veri(s, o), s).ekOdemeler[0]!.net).toBe(100000);
    const iki = satir({ kalemler, tahakkukSekli: "BRÜT", ucretKurus: 3_600_000 });
    const b = pusulaBilgisi(veri(iki, o), iki);
    expect([b.ucret.net, b.ekOdemeler[0]!.net, b.aylikBrut]).toEqual([null, null, 3600000]);
  });

  it("ücretten düşen günler: tür, tarih ve sayı; yıllık izin girmez, ay dışı kırpılır, kaydı olmayan gün belirtilir", () => {
    const kayitlar = [izin("RAPOR", "2026-10-30", "2026-11-02"), izin("YILLIK", "2026-11-05", "2026-11-06"), izin("DEVAMSIZLIK", "2026-11-10", "2026-11-10")];
    const e = pusulaEksikGun(satir({ gun: 26 }), kayitlar, 2026, 11)!;
    expect(e).toMatchObject({ gun: 4, nedensiz: 1, takvimFarki: 0 });
    expect(e.kayitlar.map((x) => [x.kod, x.gun, x.bas, x.bitis])).toEqual([["R", 2, "2026-11-01", "2026-11-02"], ["DZ", 1, "2026-11-10", "2026-11-10"]]);
    expect(pusulaEksikGun(satir(), kayitlar, 2026, 11)).toBeNull();
    // ay içinde girenin çalışmadığı ilk günler eksik gün değildir
    expect(pusulaEksikGun(satir({ gun: 21, iseGiris: "2026-11-10" }), [], 2026, 11)).toBeNull();
    // 31 çeken ay ve Şubat: ücret 30 gün üzerinden
    expect(pusulaEksikGun(satir({ gun: 28 }), [izin("ÜCRETSİZ", "2026-12-01", "2026-12-03")], 2026, 12)).toMatchObject({ gun: 2, takvimFarki: -1, nedensiz: 0 });
    expect(pusulaEksikGun(satir({ gun: 26 }), [izin("ÜCRETSİZ", "2026-02-02", "2026-02-03")], 2026, 2)).toMatchObject({ gun: 4, takvimFarki: 2, nedensiz: 0 });
  });

  it("kâğıtta kanun, brüt ücretler, eksik gün ve dönemin ayıyla beyan yazar", () => {
    const s = satir({ gun: 28, izin: { ozet: "ÜCRETSİZ 2", eksikGun: 2, neden: "21" } });
    const h = ucretPusulalariHtml(veri(s, { izinler: new Map([[1, [izin("ÜCRETSİZ", "2026-11-03", "2026-11-04")]]]) }));
    for (const m of ["Tabi olduğu kanun<br><b>05510</b>", "Günlük brüt ücret", "Aylık brüt ücret", "<b>Üİ</b> Ücretsiz izin", "03.11.2026 – 04.11.2026", "SGK neden kodu 21",
      "Yukarıda dökümü yapılan Kasım 2026 dönemi ücretimi banka kanalıyla banka hesabıma yatırıldığını kabul ederim, Kasım 2026 dönemine ait bordromun bir nüshasını aldım."]) expect(h).toContain(m);
    expect(h).not.toContain("Ek ödemeler");
    expect(ucretPusulalariHtml(veri(satir()))).not.toContain("Ücretten düşen");
  });
});
