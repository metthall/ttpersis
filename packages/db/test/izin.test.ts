import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Veritabani, bordroGetir, donemKilitle, ekle, guncelle, izinAvansKontrol, izinGunuOner, puantajKaydet, yillikIzinDurumlari,
  yillikIzinHakki,
} from "../src/index.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-izin-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const personel = (alanlar: Record<string, string | number | null> = {}) =>
  ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Veli", ise_giris: "2020-01-01", ucret_kurus: 5000000, ...alanlar });
const izin = (personel_id: number, tur: string, baslangic: string, bitis: string, gun?: number) => {
  const k = { personel_id, tur, baslangic, bitis, gun: gun ?? izinGunuOner(tur, baslangic, bitis) };
  izinAvansKontrol(vt, "izin", firma, k);
  return ekle(vt, "izin", k);
};
const satir = (yil: number, ay: number, id: number) => bordroGetir(vt, firma, yil, ay).satirlar.find((s) => s.personelId === id)!;

describe("izin -> prim günü (Zirve kuralı: min(30, fiilî gün − eksik))", () => {
  it("31 çeken ayda 1 gün ücretsiz izin 30, 20 gün 11; Şubat'ta 2 gün rapor 26", () => {
    const a = personel();
    izin(a, "ÜCRETSİZ", "2026-10-05", "2026-10-05");
    expect(satir(2026, 10, a).puantaj.primGunu).toBe(30);
    const b = personel({ tc_kimlik_no: null, ad: "B" });
    izin(b, "ÜCRETSİZ", "2026-10-01", "2026-10-20");
    const s = satir(2026, 10, b);
    expect([s.puantaj.primGunu, s.izin?.neden, s.izin?.eksikGun]).toEqual([11, "21", 20]);
    const c = personel({ ad: "C" });
    izin(c, "RAPOR", "2026-02-10", "2026-02-11");
    expect([satir(2026, 2, c).puantaj.primGunu, satir(2026, 2, c).izin?.neden]).toEqual([26, "01"]);
  });

  it("yıllık izin gün düşürmez; birden fazla neden 12; aya taşan izin bölünür", () => {
    const a = personel();
    izin(a, "YILLIK", "2026-10-26", "2026-11-03"); // 29 Ekim tatil, Pazarlar hariç
    izin(a, "RAPOR", "2026-11-10", "2026-11-11");
    izin(a, "DEVAMSIZLIK", "2026-11-20", "2026-11-20");
    const ekim = satir(2026, 10, a);
    expect([ekim.puantaj.primGunu, ekim.izin?.ozet]).toEqual([30, "YILLIK 5"]); // Cumartesi sayılır
    const kasim = satir(2026, 11, a);
    expect([kasim.puantaj.primGunu, kasim.izin?.neden, kasim.izin?.ozet]).toEqual([27, "12", "YILLIK 2, RAPOR 2, DEVAMSIZLIK 1"]);
  });

  it("ay içi girişte fiilî günden düşer; elle girilen gün korunur, boşaltınca otomatik", () => {
    const a = personel({ ise_giris: "2026-11-11" }); // 20 gün
    izin(a, "ÜCRETSİZ", "2026-11-25", "2026-11-26");
    expect(satir(2026, 11, a).puantaj.primGunu).toBe(18);
    const p = satir(2026, 11, a).puantaj;
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: a, puantaj: { ...p, primGunu: 20, primGunuElle: true } }]);
    const d = bordroGetir(vt, firma, 2026, 11);
    expect(d.satirlar[0]!.puantaj.primGunu).toBe(20);
    expect(d.uyarilar.some((u) => u.includes("elle girilmiş"))).toBe(true);
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: a, puantaj: { ...p, primGunu: 20, primGunuElle: false } }]);
    expect(satir(2026, 11, a).puantaj.primGunu).toBe(18);
  });

  it("bayraksız eski kayıt elle sayılır", () => {
    const a = personel();
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: a, puantaj: { primGunu: 30, fm1Saat: "0", fm2Saat: "0", odemeler: {}, kesintiler: {} } }]);
    izin(a, "ÜCRETSİZ", "2026-11-02", "2026-11-03");
    expect(satir(2026, 11, a).puantaj.primGunu).toBe(30);
  });
});

describe("avans", () => {
  it("kesinti ayına AVANS KESİNTİSİ olarak düşer, elle girilen korunur", () => {
    const a = personel();
    for (const t of [100000, 50000]) {
      const k = { personel_id: a, tarih: "2026-11-05", tutar_kurus: t, kesinti_donemi: "2026-11" };
      izinAvansKontrol(vt, "avans", firma, k);
      ekle(vt, "avans", k);
    }
    const s = satir(2026, 11, a);
    expect([s.puantaj.kesintiler["AVANS KESİNTİSİ"], s.avansKurus]).toEqual([150000, 150000]);
    expect(satir(2026, 12, a).puantaj.kesintiler["AVANS KESİNTİSİ"]).toBeUndefined();
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: a, puantaj: { ...s.puantaj, kesintiler: { "AVANS KESİNTİSİ": 120000 }, avansElle: true } }]);
    expect(satir(2026, 11, a).puantaj.kesintiler["AVANS KESİNTİSİ"]).toBe(120000);
  });
});

describe("kontroller", () => {
  it("çakışan izin, kilitli ay ve başka firmanın personeli reddedilir", () => {
    const a = personel();
    izin(a, "YILLIK", "2026-11-02", "2026-11-06");
    expect(() => izin(a, "RAPOR", "2026-11-05", "2026-11-09")).toThrow(/başka bir izin/);
    donemKilitle(vt, firma, 2026, 11);
    expect(() => izin(a, "RAPOR", "2026-11-20", "2026-11-21")).toThrow(/kilitli/);
    const id = vt.tek<{ id: number }>("SELECT id FROM izin")!.id;
    expect(() => izinAvansKontrol(vt, "izin", firma, null, id)).toThrow(/kilitli/); // silme
    expect(() => izinAvansKontrol(vt, "avans", firma, { personel_id: a, tarih: "2026-11-01", tutar_kurus: 1, kesinti_donemi: "2026-11" })).toThrow(/kilitli/);
    const f2 = ekle(vt, "firma", { kod: "B", unvan: "B" });
    expect(() => izinAvansKontrol(vt, "izin", f2, { personel_id: a, tur: "RAPOR", baslangic: "2026-12-01", bitis: "2026-12-01", gun: 1 })).toThrow(/firmaya ait/);
  });
});

describe("yıllık izin hakkı", () => {
  it("kıdem kademeleri ve yaş sınırı", () => {
    expect([1, 5, 6, 14, 15].map((n) => yillikIzinHakki(n, 30))).toEqual([14, 14, 20, 20, 26]);
    expect([yillikIzinHakki(1, 18), yillikIzinHakki(2, 50), yillikIzinHakki(20, 55)]).toEqual([20, 20, 26]);
  });

  it("yıllık izin hizmet tarihinden hesaplanır; kıdem başlangıcı etkilemez, boşsa kıdem/işe girişe düşer", () => {
    const a = personel({ ise_giris: "2019-03-01", dogum_tarihi: "1990-01-01", kidem_baslangic: "2019-03-01" });
    const once = yillikIzinDurumlari(vt, firma, "2026-12-01", a)[0]!;
    vt.calistir("UPDATE personel SET hizmet_tarihi = '2023-03-01' WHERE id = :id", { id: a });
    const sonra = yillikIzinDurumlari(vt, firma, "2026-12-01", a)[0]!;
    expect([once.baslangic, once.hakEdilen]).toEqual(["2019-03-01", 110]);
    expect([sonra.baslangic, sonra.kidemYili, sonra.hakEdilen]).toEqual(["2023-03-01", 3, 42]); // 3×14
  });

  it("hak edilen − kullanılan; açılış bakiyesi ve kıdem başlangıcı", () => {
    const a = personel({ ise_giris: "2019-03-01", dogum_tarihi: "1990-01-01" });
    izin(a, "YILLIK", "2026-06-01", "2026-06-05"); // 5 iş günü
    const d = yillikIzinDurumlari(vt, firma, "2026-12-01", a)[0]!;
    // 2020..2024 (1-5. yıl) 5×14 + 2025, 2026 (6-7. yıl) 2×20 = 110
    expect([d.kidemYili, d.hakEdilen, d.kullanilan, d.kalan, d.sonrakiHakTarihi, d.sonrakiHakGun]).toEqual([7, 110, 5, 105, "2027-03-01", 20]);
    const b = personel({ ad: "B", ise_giris: "2015-01-01", yillik_izin_devir_gun: 12.5, yillik_izin_devir_tarihi: "2025-12-31" });
    izin(b, "YILLIK", "2026-03-02", "2026-03-03");
    const e = yillikIzinDurumlari(vt, firma, "2026-12-01", b)[0]!;
    expect([e.devirGun, e.hakEdilen, e.kullanilan, e.kalan]).toEqual([12.5, 20, 2, 30.5]);
  });

  it("Tüm firmalar (firmaId null): firma, şube ve kadro lokasyonu bağlamıyla gelir", () => {
    const a = personel({ ise_giris: "2019-03-01" });
    const f2 = ekle(vt, "firma", { kod: "Z2", unvan: "Z2" });
    const s2 = ekle(vt, "sube", { firma_id: f2, kod: "ZS", ad: "Z şube" });
    const l2 = ekle(vt, "lokasyon", { firma_id: f2, kod: "ZL", ad: "Z mağaza" });
    const b = ekle(vt, "personel", { firma_id: f2, sube_id: s2, lokasyon_id: l2, ad: "Z", soyad: "Z", ise_giris: "2020-01-01", ucret_kurus: 100 });
    const tum = yillikIzinDurumlari(vt, null, "2026-12-01");
    expect(tum.map((x) => x.personelId)).toEqual(expect.arrayContaining([a, b]));
    const zb = tum.find((x) => x.personelId === b)!;
    expect([zb.firma_kod, zb.sube_kod, zb.lokasyon_ad]).toEqual(["Z2", "ZS", "Z mağaza"]);
    expect(yillikIzinDurumlari(vt, f2, "2026-12-01").map((x) => x.personelId)).toEqual([b]);
  });

  it("iş günü sayımı: Pazar ve bayramlar hariç", () => {
    expect(izinGunuOner("YILLIK", "2026-05-25", "2026-05-31")).toBe(2); // 27-30 Mayıs Kurban, 31 Pazar
    expect(izinGunuOner("RAPOR", "2026-05-25", "2026-05-31")).toBe(7);
  });
});

describe("otomatik BES", () => {
  it("kartta açıksa SGK matrahının %3'ü (tam TL) netten düşülür; oran/tutar şekli; çıkış ayından sonra yok", () => {
    guncelle(vt, "firma", firma, { otomatik_bes: "DAHIL" });
    const a = personel({ bes_uygula: 1 });
    const s = satir(2026, 11, a);
    const matrah = Number(s.sonuc!.sgkMatrahi);
    expect(s.puantaj.kesintiler["BES KESİNTİSİ"]).toBe(Math.floor(matrah * 0.03) * 100);
    const besiz = satir(2026, 11, personel({ ad: "B" }));
    expect(Number(besiz.sonuc!.netOdenecek) - Number(s.sonuc!.netOdenecek)).toBeCloseTo(Math.floor(matrah * 0.03), 2);
    expect(s.sonuc!.brutToplam).toBe(besiz.sonuc!.brutToplam); // BES brütü değiştirmez

    const c = personel({ ad: "C", bes_uygula: 1, bes_sekli: "ORAN", bes_orani: "10" });
    expect(satir(2026, 11, c).puantaj.kesintiler["BES KESİNTİSİ"]).toBe(Math.floor(matrah * 0.1) * 100);
    const d = personel({ ad: "D", bes_uygula: 1, bes_sekli: "TUTAR", bes_tutar_kurus: 500000 });
    expect(satir(2026, 11, d).puantaj.kesintiler["BES KESİNTİSİ"]).toBe(500000);
    const e = personel({ ad: "E", bes_uygula: 1, bes_sekli: "TUTAR", bes_tutar_kurus: 100 });
    expect(satir(2026, 11, e).puantaj.kesintiler["BES KESİNTİSİ"]).toBe(Math.floor(matrah * 0.03) * 100);

    const f = personel({ ad: "F", bes_uygula: 1, bes_cikis_tarihi: "2026-11-15" });
    expect(satir(2026, 10, f).puantaj.kesintiler["BES KESİNTİSİ"]).toBeGreaterThan(0);
    expect(satir(2026, 11, f).puantaj.kesintiler["BES KESİNTİSİ"]).toBeUndefined();
  });

  it("elle girilen BES korunur, boşaltınca otomatik", () => {
    guncelle(vt, "firma", firma, { otomatik_bes: "DAHIL" });
    const a = personel({ bes_uygula: 1 });
    const s = satir(2026, 11, a);
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: a, puantaj: { ...s.puantaj, kesintiler: { "BES KESİNTİSİ": 12300 }, besElle: true } }]);
    expect(satir(2026, 11, a).puantaj.kesintiler["BES KESİNTİSİ"]).toBe(12300);
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: a, puantaj: { ...s.puantaj, kesintiler: {}, besElle: false } }]);
    expect(satir(2026, 11, a).puantaj.kesintiler["BES KESİNTİSİ"]).toBe(s.puantaj.kesintiler["BES KESİNTİSİ"]);
  });
});

describe("firma otomatik BES eşiği (4632 s. K. ek m.2)", () => {
  it("4 sigortalı çalışan + OTOMATIK: BES kesilmez ve uyarı verilir", () => {
    const p1 = personel({ ad: "A", bes_uygula: 1 });
    personel({ ad: "B", bes_uygula: 1 });
    personel({ ad: "C" });
    personel({ ad: "D" });
    const b = bordroGetir(vt, firma, 2026, 11);
    expect(b.satirlar.find((x) => x.personelId === p1)!.puantaj.kesintiler["BES KESİNTİSİ"]).toBeUndefined();
    expect(b.uyarilar.some((u) => u.includes("5 kişi") && u.includes("4632"))).toBe(true);
  });

  it("4 NORMAL + 1 YÖNETİM (SGK dışı) + OTOMATIK: sigortalı sayısı 4 olduğundan kesilmez", () => {
    const p1 = personel({ ad: "A", bes_uygula: 1 });
    personel({ ad: "B" });
    personel({ ad: "C" });
    personel({ ad: "D" });
    personel({ ad: "Y", grup: "YÖNETİM" });
    const b = bordroGetir(vt, firma, 2026, 11);
    expect(b.satirlar.find((x) => x.personelId === p1)!.puantaj.kesintiler["BES KESİNTİSİ"]).toBeUndefined();
    expect(b.uyarilar.some((u) => u.includes("(4)") && u.includes("4632"))).toBe(true);
  });

  it("4 NORMAL + 1 EMEKLİ (SGDP) + OTOMATIK: sigortalı sayısı 5 olduğundan BES kesilir", () => {
    const p1 = personel({ ad: "A", bes_uygula: 1 });
    personel({ ad: "B" });
    personel({ ad: "C" });
    personel({ ad: "D" });
    personel({ ad: "E", grup: "EMEKLİ" });
    const s = satir(2026, 11, p1);
    const matrah = Number(s.sonuc!.sgkMatrahi);
    expect(s.puantaj.kesintiler["BES KESİNTİSİ"]).toBe(Math.floor(matrah * 0.03) * 100);
  });

  it("2 çalışan + DAHIL: kapsama girdikten sonra 5'in altına düşse de kesilir", () => {
    guncelle(vt, "firma", firma, { otomatik_bes: "DAHIL" });
    const p1 = personel({ ad: "A", bes_uygula: 1 });
    personel({ ad: "B" });
    expect(satir(2026, 11, p1).puantaj.kesintiler["BES KESİNTİSİ"]).toBeGreaterThan(0);
  });

  it("5 çalışan + HARIC: kesilmez ve Hariç uyarısı verilir", () => {
    guncelle(vt, "firma", firma, { otomatik_bes: "HARIC" });
    const p1 = personel({ ad: "A", bes_uygula: 1 });
    for (const ad of ["B", "C", "D", "E"]) personel({ ad });
    const b = bordroGetir(vt, firma, 2026, 11);
    expect(b.satirlar.find((x) => x.personelId === p1)!.puantaj.kesintiler["BES KESİNTİSİ"]).toBeUndefined();
    expect(b.uyarilar.some((u) => u.includes("Hariç"))).toBe(true);
  });

  it("2 çalışan + OTOMATIK + elle BES: elle tutar korunur", () => {
    const p1 = personel({ ad: "A", bes_uygula: 1 });
    personel({ ad: "B" });
    const s = satir(2026, 11, p1);
    puantajKaydet(vt, firma, 2026, 11, [{ personelId: p1, puantaj: { ...s.puantaj, kesintiler: { "BES KESİNTİSİ": 25000 }, besElle: true } }]);
    expect(satir(2026, 11, p1).puantaj.kesintiler["BES KESİNTİSİ"]).toBe(25000);
  });
});
