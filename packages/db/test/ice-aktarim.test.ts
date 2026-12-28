import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PARAMETRE_SETLERI } from "@bordro/motor";
import {
  ICE_TURLERI, Veritabani, bordroGetir, donemKilitle, ekle, getir, hucreCoz, iceDenetle, iceSablonKaydet, iceSablonListe, iceSablonSil,
  iceUygula, kisiGetir, kisiListe, kisiSenkronizePersonelden, listele, otomatikEslestir, turTanimi,
} from "../src/index.js";
import type { IceHucre, IceKaynak, IceSecim, IceTur } from "../src/tipler.js";

const TC1 = "10000000146";
const TC2 = "10000000214";

let klasor: string;
let vt: Veritabani;
let firma: number;
let sube: number;

beforeEach(() => {
  klasor = mkdtempSync(join(tmpdir(), "bordro-ice-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "ACME", unvan: "Acme Ltd." });
  sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez", isveren_istisna_orani: "0.02" });
});
afterEach(() => {
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

const kaynak = (basliklar: string[], ...satirlar: IceHucre[][]): IceKaynak => ({
  dosya: "deneme.xlsx", sayfalar: ["Veri"], sayfa: "Veri", baslikSatiri: 1, basliklar,
  satirlar: satirlar.map((h, i) => ({ no: i + 2, h })),
});
const secim = (tur: IceTur, k: IceKaynak, ek: IceSecim["eslesme"] = {}, guncelle = true): IceSecim =>
  ({ tur, eslesme: { ...otomatikEslestir(tur, k.basliklar), ...ek }, guncelle });
const hepsi = (k: IceKaynak, s: IceSecim) => iceUygula(vt, firma, k, s, iceDenetle(vt, firma, k, s).satirlar.map((x) => x.id));
const personel = (tc = TC1, ek: Record<string, string | number | null> = {}) =>
  ekle(vt, "personel", { firma_id: firma, sube_id: sube, ad: "Ali", soyad: "Veli", tc_kimlik_no: tc, ise_giris: "2020-01-01", ucret_kurus: 5000000, ...ek });
const alan = (tur: IceTur, ad: string) => turTanimi(tur).alanlar.find((a) => a.alan === ad)!;
const deger = (tur: IceTur, ad: string, h: IceHucre) => {
  const c = hucreCoz(alan(tur, ad), h);
  return c.tamam ? c.deger : "HATA";
};

describe("hücre çözümleme", () => {
  it("tutar kuruşa çevrilir (Türkçe ve sayı biçimleri)", () => {
    expect(deger("avans", "tutar", "28.076,50")).toBe(2807650);
    expect(deger("avans", "tutar", "1.250")).toBe(125000);
    expect(deger("avans", "tutar", 1.005)).toBe(101);
    expect(deger("avans", "tutar", "₺ 3500 TL")).toBe(350000);
    expect(deger("avans", "tutar", "on bin")).toBe("HATA");
    expect(deger("avans", "tutar", -5)).toBe("HATA");
  });
  it("tarih, ay, saat, seçim", () => {
    expect(deger("izin", "baslangic", "05.11.2026")).toBe("2026-11-05");
    expect(deger("izin", "baslangic", 46331)).toBe("2026-11-05");
    expect(deger("izin", "baslangic", "31.02.2026")).toBe("HATA");
    expect(deger("puantaj", "donem", "Kasım 2026")).toBe("2026-11");
    expect(deger("puantaj", "donem", "11.2026")).toBe("2026-11");
    expect(deger("puantaj", "donem", "2026-11-01")).toBe("2026-11");
    expect(deger("puantaj", "fm1_saat", "12:30")).toBe("12.5");
    expect(deger("puantaj", "fm1_saat", "7,25")).toBe("7.25");
    expect(deger("izin", "tur", "Ücretsiz İzin")).toBe("ÜCRETSİZ");
    expect(deger("icra", "oran", "1/4")).toBe("0.25");
    expect(deger("personel", "tc", 10000000146)).toBe(TC1);
    expect(deger("personel", "tc", "12345678901")).toBe("HATA");
  });
  it("her türde alan anahtarları tekil", () => {
    for (const t of ICE_TURLERI) expect(new Set(t.alanlar.map((a) => a.alan)).size).toBe(t.alanlar.length);
  });
});

describe("eşleştirme", () => {
  it("başlıklardan tahmin eder (zorunlu yıldızı ve büyük harf önemsiz)", () => {
    const e = otomatikEslestir("personel", ["T.C. Kimlik No *", "ADI", "SOYADI", "İşe Giriş Tarihi", "Maaş", "Şube Kodu"]);
    expect(e).toEqual({ tc: { sutun: 0 }, ad: { sutun: 1 }, soyad: { sutun: 2 }, ise_giris: { sutun: 3 }, ucret: { sutun: 4 }, sube: { sutun: 5 } });
  });
  it("zorunlu alan eşleşmezse genel hata, satır yok", () => {
    const k = kaynak(["TC", "Tutar"], [TC1, 100]);
    const d = iceDenetle(vt, firma, k, secim("avans", k));
    expect(d.genelHatalar).toEqual(["Zorunlu alan eşleştirilmedi: Avans tarihi"]);
    expect(d.satirlar).toEqual([]);
  });
});

describe("personel", () => {
  const baslik = ["TC", "Ad", "Soyad", "İşe Giriş", "Maaş", "Şube", "Doğum Tarihi"];
  it("yeni ekler, tip uyumsuzluğunu bildirir, ikinci aktarımda değişiklik yok", () => {
    const k = kaynak(baslik,
      [TC1, "Ayşe", "Kaya", "01.03.2026", "28.076,00", "1", "bilinmiyor"],
      [TC2, "Can", "Er", "abc", 30000, "01", null],
      ["123", "X", "Y", "01.01.2026", 1, "01", null]);
    const s = secim("personel", k);
    const d = iceDenetle(vt, firma, k, s);
    expect(d.satirlar.map((x) => x.durum)).toEqual(["YENİ", "HATA", "HATA"]);
    expect(d.satirlar[0]!.uyarilar.join()).toContain("Doğum tarihi");
    expect(d.alanlar.find((a) => a.alan === "ise_giris")).toMatchObject({ dolu: 3, uyumsuz: 1 });
    expect(listele(vt, "personel")).toHaveLength(0);
    expect(hepsi(k, s)).toMatchObject({ eklenen: 1, atlanan: 2 });
    expect(listele(vt, "personel")[0]).toMatchObject({ ucret_kurus: 2807600, sube_id: sube, ise_giris: "2026-03-01", dogum_tarihi: null, grup: "NORMAL" });
    expect(iceDenetle(vt, firma, k, s).satirlar[0]!.durum).toBe("AYNI");
  });
  it("var olanda yalnız dolu eşleşen hücreler güncellenir; TC dışında alan gerekmez", () => {
    const id = personel(TC1, { departman: "Depo" });
    const k = kaynak(["TC", "Departman", "Görev"], [TC1, null, "Şef"]);
    const s = secim("personel", k);
    expect(hepsi(k, s)).toMatchObject({ guncellenen: 1 });
    expect(listele(vt, "personel", { id })[0]).toMatchObject({ departman: "Depo", gorev: "Şef", ad: "Ali" });
    const kapali = secim("personel", kaynak(["TC", "Görev"], [TC1, "Müdür"]), {}, false);
    expect(iceDenetle(vt, firma, kaynak(["TC", "Görev"], [TC1, "Müdür"]), kapali).satirlar[0]!.durum).toBe("AYNI");
  });
  it("çıkışlı kartı yeni şubede yeniden açar, eski dönemi ve ücretini korur, tekrarda çoğaltmaz", () => {
    const id = personel(TC1, { isten_cikis: "2026-11-30", cikis_nedeni: "04", ise_giris_devir_kurus: 12500 });
    kisiSenkronizePersonelden(vt, id);
    const yeniSube = ekle(vt, "sube", { firma_id: firma, kod: "02", ad: "Depo", isveren_istisna_orani: "0.02" });
    const k = kaynak([...baslik, "Görev"], [TC1, "Ali", "Veli", "01.12.2026", null, "02", null, "Şef"],
      [TC2, "Ayşe", "Demir", "02.12.2026", null, "02", null, "Uzman"]);
    const s = secim("personel", k);
    const onizle = () => iceDenetle(vt, firma, k, s).satirlar;
    expect(onizle().map(x => x.durum)).toEqual(["YENİDEN İŞE GİRİŞ", "HATA"]);
    expect(iceDenetle(vt, firma, k, { ...s, guncelle: false }).satirlar[0]!.durum).toBe("AYNI");
    s.bosUcreteAsgari = true;
    expect(onizle()[0]).toMatchObject({ durum: "YENİDEN İŞE GİRİŞ", degerler: { ucret: "50.000,00" } });
    expect(onizle()[1]).toMatchObject({ durum: "YENİ", asgariUygulandi: true, degerler: { ucret: "28.076,00", tahakkuk_sekli: "NET" } });
    expect(listele(vt, "istihdam_gecmisi")).toHaveLength(0);
    expect(hepsi(k, s)).toMatchObject({ eklenen: 1, yenidenGiris: 1, guncellenen: 0, atlanan: 0 });
    expect(getir(vt, "personel", id)).toMatchObject({ sube_id: yeniSube, gorev: "Şef", ise_giris: "2026-12-01",
      isten_cikis: null, cikis_nedeni: null, ucret_kurus: 5000000, ise_giris_devir_kurus: 0 });
    expect(listele(vt, "istihdam_gecmisi")[0]).toMatchObject({ personel_id: id, sube_id: sube, ise_giris: "2020-01-01",
      isten_cikis: "2026-11-30", cikis_nedeni: "04", ucret_kurus: 5000000, ise_giris_devir_kurus: 12500 });
    expect(listele(vt, "personel", { tc_kimlik_no: TC2 })[0]).toMatchObject({
      ucret_kurus: 2807600, ucret_tipi: "ASGARİ", ucret_sekli: "AYLIK", tahakkuk_sekli: "NET" });
    expect(listele(vt, "kisi", { durum: "AKTİF" })).toHaveLength(2);
    expect(onizle().map(x => x.durum)).toEqual(["AYNI", "AYNI"]);
    expect(hepsi(k, s).atlanan).toBe(2);
    expect(listele(vt, "istihdam_gecmisi")).toHaveLength(1);
  });
  it("aynı ayda yeniden girişte önceki ücret ve çıkış, yeni dönemden ayrı kalır", () => {
    const id = personel(TC1, { isten_cikis: "2026-12-10", cikis_nedeni: "04" });
    const k = kaynak(["TC", "İşe Giriş", "Maaş", "İşten çıkış tarihi", "Çıkış nedeni"],
      [TC1, "11.12.2026", 60000, "20.12.2026", "04"]);
    const s = secim("personel", k);
    expect(hepsi(k, s).yenidenGiris).toBe(1);
    expect(getir(vt, "personel", id)).toMatchObject({ isten_cikis: "2026-12-20", cikis_nedeni: "04", ucret_kurus: 6000000 });
    expect(listele(vt, "kisi")[0]).toMatchObject({ durum: "PASİF" });
    expect(bordroGetir(vt, firma, 2026, 12).satirlar.map(x => x.ucretKurus)).toEqual([5000000, 6000000]);
    expect(hepsi(k, s).atlanan).toBe(1);
  });
  it("çakışan tarih ve geçersiz şubeyle pasif kart açılmaz", () => {
    const id = personel(TC1, { isten_cikis: "2026-11-30" });
    for (const [giris, kod] of [["30.11.2026", "01"], ["01.12.2026", "99"]] as const) {
      const k = kaynak(["TC", "İşe Giriş", "Şube"], [TC1, giris, kod]);
      const s = secim("personel", k);
      expect(iceDenetle(vt, firma, k, s).satirlar[0]!.durum).toBe("HATA");
      expect(hepsi(k, s).yenidenGiris).toBe(0);
    }
    expect(getir(vt, "personel", id)).toMatchObject({ isten_cikis: "2026-11-30" });
  });
  it("asgari yalnız boş ücrete uygulanır, hatalı tutarı ve tanımsız yılı maskelemez", () => {
    const k = kaynak(baslik, [TC1, "Ali", "Veli", "01.12.2026", "bozuk", "01", null],
      [TC2, "Ayşe", "Demir", "02.12.2026", 51000, "01", null]);
    const s = { ...secim("personel", k), bosUcreteAsgari: true };
    expect(iceDenetle(vt, firma, k, s).satirlar.map(x => x.durum)).toEqual(["HATA", "YENİ"]);
    expect(hepsi(k, s).eklenen).toBe(1);
    expect(listele(vt, "personel")[0]).toMatchObject({ ucret_kurus: 5100000, ucret_tipi: "DİĞER" });
    const eski = kaynak(["TC", "Ad", "Soyad", "İşe Giriş", "Şube"], [TC1, "A", "B", "01.01.2024", "01"]);
    const ayar = { ...secim("personel", eski), bosUcreteAsgari: true };
    expect(iceDenetle(vt, firma, eski, ayar).satirlar[0]!.durum).toBe("HATA");
    eski.satirlar[0]!.h[3] = "01.01.2025";
    expect(iceDenetle(vt, firma, eski, ayar).satirlar[0]!.degerler.ucret).toBe("26.005,50");
  });
  it("2026 aylık önerisi 28.076 TL nettir, açık brüt tercihi korunur ve tanımsız yıla taşınmaz", () => {
    const k = kaynak([...baslik, "Net / Brüt"],
      [TC1, "Ali", "Veli", "01.01.2026", null, "01", null, "NET"],
      [TC2, "Ayşe", "Demir", "31.12.2026", null, "01", null, "BRÜT"]);
    const s = { ...secim("personel", k), bosUcreteAsgari: true };
    const onizle = () => iceDenetle(vt, firma, k, s).satirlar;
    expect(onizle()[0]!.ozet).toContain("Aylık net 28.076,00 TL");
    expect(onizle()[1]!.degerler).toMatchObject({ tahakkuk_sekli: "BRÜT", ucret: "33.030,00" });
    const tanimsizYil = Number(PARAMETRE_SETLERI.at(-1)!.baslangic.slice(0, 4)) + 1;
    k.satirlar[0]!.h[3] = `01.01.${tanimsizYil}`;
    expect(onizle()[0]!.hatalar.join()).toContain(`${tanimsizYil} asgari ücreti henüz tanımlanmamış`);
    expect(onizle()[0]!.degerler.ucret).toBeUndefined();
  });
  it("yeni kayıtta eksik alan, olmayan şube ve tekrar eden TC hata", () => {
    const k = kaynak(baslik, [TC1, "A", "B", "01.01.2026", null, "99", null], [TC1, "A", "B", "01.01.2026", 1, "01", null]);
    const d = iceDenetle(vt, firma, k, secim("personel", k));
    expect(d.satirlar[0]!.hatalar.join()).toMatch(/Ücret gerekli.*|şube yok/);
    expect(d.satirlar[1]!.hatalar.join()).toContain("tekrarlanıyor");
  });
});

describe("izin, avans, icra", () => {
  it("izin: gün boşsa önerilir, çakışma hata, yeniden aktarımda AYNI", () => {
    personel();
    const k = kaynak(["TC", "İzin Türü", "Başlangıç", "Bitiş"],
      [TC1, "Yıllık", "02.11.2026", "07.11.2026"], [TC1, "Rapor", "05.11.2026", "06.11.2026"], [TC2, "Rapor", "05.11.2026", "06.11.2026"]);
    const s = secim("izin", k);
    const d = iceDenetle(vt, firma, k, s);
    expect(d.satirlar.map((x) => x.durum)).toEqual(["YENİ", "HATA", "HATA"]);
    hepsi(k, s);
    expect(listele(vt, "izin")).toMatchObject([{ tur: "YILLIK", gun: 6 }]);
    expect(iceDenetle(vt, firma, k, s).satirlar[0]!.durum).toBe("AYNI");
  });
  it("izin: iki şubede aktif kayıt varsa SGK lokasyon sütunu kaydı seçer, yoksa hata", () => {
    const depo = ekle(vt, "sube", { firma_id: firma, kod: "02", ad: "Depo", isveren_istisna_orani: "0.02" });
    const merkez = personel();
    const depoKaydi = personel(TC1, { sube_id: depo, ise_giris: "2018-11-01" });
    const k = kaynak(["Sicil Kodu", "TC", "SGK Lokasyon", "Başlangıç", "Bitiş", "İzin Türü", "Gün"],
      ["1", TC1, "Depo", "05.11.2026", "06.11.2026", "Rapor", 2],
      ["1", TC1, "Merkez", "10.11.2026", "10.11.2026", "Ücretsiz izin", 1],
      ["1", TC1, "", "12.11.2026", "12.11.2026", "Devamsız", 1],
      ["1", TC1, "Yok Şube", "13.11.2026", "13.11.2026", "Devamsız", 1]);
    const s = secim("izin", k);
    const d = iceDenetle(vt, firma, k, s);
    expect(d.satirlar.map((x) => x.durum)).toEqual(["YENİ", "YENİ", "HATA", "HATA"]);
    hepsi(k, s);
    expect(listele(vt, "izin").map((x) => [x.personel_id, x.tur])).toEqual([[depoKaydi, "RAPOR"], [merkez, "ÜCRETSİZ"]]);
  });

  it("avans: kesinti ayı avans tarihinden; sabit değer tüm satırlara", () => {
    personel();
    const k = kaynak(["TC", "Tutar"], [TC1, "5.000"]);
    const s = secim("avans", k, { tarih: { sabit: "2026-11-10" } });
    expect(hepsi(k, s)).toMatchObject({ eklenen: 1 });
    expect(listele(vt, "avans")).toMatchObject([{ tutar_kurus: 500000, kesinti_donemi: "2026-11" }]);
    expect(hepsi(k, s)).toMatchObject({ eklenen: 0, atlanan: 1 });
  });
  it("icra: nafakada aylık tutar zorunlu", () => {
    personel();
    const k = kaynak(["TC", "Dosya Türü", "Başlangıç Ayı", "Toplam Borç"], [TC1, "Nafaka", "11.2026", null], [TC1, "İcra", "11.2026", 10000]);
    const s = secim("icra", k);
    expect(iceDenetle(vt, firma, k, s).satirlar.map((x) => x.durum)).toEqual(["HATA", "YENİ"]);
    hepsi(k, s);
    expect(listele(vt, "icra_dosyasi")).toMatchObject([{ tur: "HACİZ", toplam_borc_kurus: 1000000 }]);
  });
});

describe("puantaj ve ek ödeme", () => {
  const satir = (ay: number, id: number) => bordroGetir(vt, firma, 2026, ay).satirlar.find((s) => s.personelId === id)!;
  it("mesai saatleri kişi-ay toplanır, yeniden aktarımda eklenmez", () => {
    const id = personel();
    const k = kaynak(["TC", "Dönem", "Mesai Saati"], [TC1, "11.2026", "4:30"], [TC1, "11.2026", 3]);
    const s = secim("puantaj", k);
    const d = iceDenetle(vt, firma, k, s);
    expect(d.satirlar).toMatchObject([{ durum: "GÜNCELLE", satirlar: [2, 3] }]);
    hepsi(k, s);
    expect(satir(11, id)).toMatchObject({ kayitli: true, puantaj: { fm1Saat: "7.5", primGunu: 30, primGunuElle: false } });
    expect(iceDenetle(vt, firma, k, s).satirlar[0]!.durum).toBe("AYNI");
  });
  it("ödeme ve kesinti kalemleri ayrı satırlardan aynı kişi-aya yazılır; tanımsız kalem hata", () => {
    const id = personel();
    const k = kaynak(["TC", "Dönem", "Kalem", "Tutar"],
      [TC1, "11.2026", "İkramiye", 1000], [TC1, "11.2026", "avans kesintisi", 250], [TC1, "11.2026", "Olmayan", 5], [TC1, "10.2026", "İkramiye", 500]);
    const s = secim("kalem", k);
    expect(iceDenetle(vt, firma, k, s).satirlar.map((x) => x.durum)).toEqual(["GÜNCELLE", "GÜNCELLE", "HATA", "GÜNCELLE"]);
    expect(hepsi(k, s)).toMatchObject({ guncellenen: 3, atlanan: 1 });
    expect(satir(11, id).puantaj).toMatchObject({ odemeler: { "İKRAMİYE": 100000 }, kesintiler: { "AVANS KESİNTİSİ": 25000 }, avansElle: true });
    expect(satir(10, id).puantaj.odemeler).toEqual({ "İKRAMİYE": 50000 });
  });
  it("kilitli aya ve çalışılmayan aya yazılmaz", () => {
    personel(TC1, { ise_giris: "2026-10-01" });
    donemKilitle(vt, firma, 2026, 10);
    const k = kaynak(["TC", "Dönem", "Mesai Saati"], [TC1, "10.2026", 3], [TC1, "09.2026", 3]);
    const d = iceDenetle(vt, firma, k, secim("puantaj", k));
    expect(d.satirlar[0]!.hatalar.join()).toContain("kilitli");
    expect(d.satirlar[1]!.hatalar.join()).toContain("bordrosunda yok");
  });
});

describe("kayıtlı eşleştirmeler", () => {
  it("kaydeder, üzerine yazar, siler", () => {
    iceSablonKaydet(vt, { ad: "Depo mesai", tur: "puantaj", baslikSatiri: 1, eslesme: { tc: { baslik: "TC" } } });
    iceSablonKaydet(vt, { ad: "Depo mesai", tur: "puantaj", baslikSatiri: 3, eslesme: {} });
    expect(iceSablonListe(vt)).toMatchObject([{ baslikSatiri: 3 }]);
    iceSablonSil(vt, "puantaj", "Depo mesai");
    expect(iceSablonListe(vt)).toEqual([]);
  });
});

describe("SGK işyeri, çalışma lokasyonu ve kişi kartları aktarımı", () => {
  it("SGK işyeri (sube) ekler, günceller ve mükerrer kodu reddeder", () => {
    const k = kaynak(
      ["Şube kodu", "Şube adı", "SGK işyeri sicil no", "İl", "İlçe", "İşveren SGK istisnası", "14857 aşan matraha istisna"],
      ["01", "Merkez Güncel", "2 1234 01 01", "İstanbul", "Kadıköy", "%5", "Evet"],
      ["02", "Ankara Şube", "2 5678 06 01", "Ankara", "Çankaya", "Yok", "Hayır"],
      ["02", "Tekrar", "", "Ankara", "", "%2", "Hayır"],
    );
    const s = secim("sube", k);
    const d = iceDenetle(vt, firma, k, s);
    expect(d.satirlar.map((x) => x.durum)).toEqual(["GÜNCELLE", "YENİ", "HATA"]);
    expect(hepsi(k, s)).toMatchObject({ eklenen: 1, guncellenen: 1, atlanan: 1 });
    const subeler = listele<{ kod: string; ad: string; isveren_istisna_orani: string; engelli_asan_istisna: number }>(vt, "sube", { firma_id: firma }, ["kod"]);
    expect(subeler).toHaveLength(2);
    expect(subeler[0]).toMatchObject({ kod: "01", ad: "Merkez Güncel", isveren_istisna_orani: "0.05", engelli_asan_istisna: 1 });
    expect(subeler[1]).toMatchObject({ kod: "02", ad: "Ankara Şube", isveren_istisna_orani: "0", engelli_asan_istisna: 0 });
  });

  it("Çalışma lokasyonu (lokasyon) ekler, günceller ve tekrar aktarımda AYNI döner", () => {
    const k = kaynak(
      ["Lokasyon kodu", "Lokasyon adı", "Birim", "Konsept", "İl", "Metrekare (m²)", "Norm kadro", "Durum"],
      ["M01", "İstinye Mağaza", "Mağaza", "Flagship", "İstanbul", 420, 14, "Normal"],
      ["D01", "Ana Depo", "Depo", "", "Kocaeli", 1200, 8, "Yeni"],
    );
    const s = secim("lokasyon", k);
    expect(hepsi(k, s)).toMatchObject({ eklenen: 2, guncellenen: 0 });
    expect(iceDenetle(vt, firma, k, s).satirlar.map((x) => x.durum)).toEqual(["AYNI", "AYNI"]);

    const k2 = kaynak(["Lokasyon kodu", "Lokasyon adı", "Durum"], ["M01", "İstinye Mağaza", "Tadilat"]);
    expect(hepsi(k2, secim("lokasyon", k2))).toMatchObject({ guncellenen: 1 });
    const lok = listele<{ kod: string; durum: string; m2: number | null }>(vt, "lokasyon", { firma_id: firma }, ["kod"]);
    expect(lok.find((x) => x.kod === "M01")).toMatchObject({ durum: "TADİLAT", m2: 420 });
  });

  it("Kişi Kartları (kisi) firma bağımsız aktarılır, bağlı personele yansır ve AKTİF durumu korunur", () => {
    const pId = personel(TC1, { telefon: "05000000000" });
    kisiSenkronizePersonelden(vt, pId, "ELLE");
    const k = kaynak(
      ["TC kimlik no", "Ad", "Soyad", "Kan grubu", "Telefon", "Adres", "Durum", "Kara liste nedeni"],
      [TC1, "Ali", "Veli", "A Rh-", "05321112233", "İstanbul", "Pasif", ""],
      [TC2, "Zeynep", "Kaya", "0+", "05339998877", "İzmir", "Kara Liste", "Örnek not"],
    );
    const s = secim("kisi", k);
    const d = iceDenetle(vt, null, k, s);
    expect(d.satirlar.map((x) => x.durum)).toEqual(["GÜNCELLE", "YENİ"]);
    expect(d.satirlar[0]!.uyarilar.join()).toContain("AKTİF");

    expect(iceUygula(vt, null, k, s, d.satirlar.map((x) => x.id))).toMatchObject({ eklenen: 1, guncellenen: 1 });
    expect(kisiListe(vt)).toHaveLength(2);
    const k1 = kisiGetir(vt, getir<{ kisi_id: number }>(vt, "personel", pId)!.kisi_id)!;
    expect(k1).toMatchObject({ durum: "AKTİF", kan_grubu: "A Rh-", telefon: "05321112233", adres: "İstanbul" });
    expect(getir<{ telefon: string; adres: string }>(vt, "personel", pId)).toMatchObject({ telefon: "05321112233", adres: "İstanbul" });

    const k2 = kisiListe(vt).find((x) => x.tc_kimlik_no === TC2)!;
    expect(k2).toMatchObject({ durum: "KARA_LİSTE", kan_grubu: "0 Rh+", kara_liste_nedeni: "Örnek not" });
  });
});

describe("Tüm firmalar: satırdan firma çözümü", () => {
  const TC3 = "10000000382";
  let firma2: number;
  let sube2: number;
  beforeEach(() => {
    firma2 = ekle(vt, "firma", { kod: "BETA", unvan: "Beta Anonim" });
    sube2 = ekle(vt, "sube", { firma_id: firma2, kod: "07", ad: "Beta Merkez", isveren_istisna_orani: "0.02" });
  });

  it("avans satırları TC'nin firmasından bulunur ve her firmaya yazılır", () => {
    personel(TC1);
    ekle(vt, "personel", { firma_id: firma2, sube_id: sube2, ad: "Ayşe", soyad: "Kaya", tc_kimlik_no: TC2, ise_giris: "2020-01-01", ucret_kurus: 5000000 });
    const k = kaynak(["TC kimlik no", "Avans tarihi", "Tutar"], [TC1, "05.11.2026", "1000"], [TC2, "05.11.2026", "2000"]);
    const s = secim("avans", k);
    const d = iceDenetle(vt, null, k, s);
    expect(d.satirlar.map((x) => [x.durum, x.firma])).toEqual([["YENİ", "ACME"], ["YENİ", "BETA"]]);
    expect(iceUygula(vt, null, k, s, d.satirlar.map((x) => x.id))).toMatchObject({ eklenen: 2 });
  });

  it("şube kodu iki firmada varsa satır belirsiz olur; elle firma seçimi çözer", () => {
    ekle(vt, "sube", { firma_id: firma2, kod: "01", ad: "Beta Şube 1", isveren_istisna_orani: "0.02" });
    const k = kaynak(["TC kimlik no", "Ad", "Soyad", "İşe giriş", "Şube", "Ücret"], [TC3, "Can", "Er", "01.03.2026", "01", "30.000"]);
    const s = secim("personel", k);
    const d = iceDenetle(vt, null, k, s);
    expect(d.satirlar[0]).toMatchObject({ durum: "HATA" });
    expect(d.satirlar[0]!.firmaAdaylari!.map((f) => f.kod)).toEqual(["ACME", "BETA"]);
    const s2 = { ...s, satirFirma: { [k.satirlar[0]!.no]: firma2 } };
    const d2 = iceDenetle(vt, null, k, s2);
    expect(d2.satirlar[0]).toMatchObject({ durum: "YENİ", firma: "BETA" });
  });

  it("bilinmeyen firma yazısı hata verir; tek firma seçiliyken başka firmanın satırı atlanır", () => {
    personel(TC1);
    const k = kaynak(["TC kimlik no", "Firma", "Avans tarihi", "Tutar"], [TC1, "ACME", "05.11.2026", "1000"], [TC1, "BETA", "05.11.2026", "500"]);
    const s = secim("avans", k);
    const d = iceDenetle(vt, firma, k, s);
    expect(d.satirlar.map((x) => x.durum)).toEqual(["YENİ", "AYNI"]);
    const tum = iceDenetle(vt, null, k, s);
    expect(tum.satirlar[1]).toMatchObject({ durum: "HATA" });
  });
});
