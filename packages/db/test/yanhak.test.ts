import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Veritabani, ekle, maliyetYanHakListe, pdksUygula, yanHakTarifeKaydet, yanHakTarifeListe, yemekBakiyeDefteri, yemekDonemleri,
  yemekGrubuBul, yemekMahsupKaydet, yemekMaliyeteAktar, yemekYuklemeHesapla, yemekYuklemeOnayGeriAl, yemekYuklemeOnayla,
  yolBolgesiBul, yolTutari,
} from "../src/index.js";
import type { PdksKayit, PdksVeri } from "../src/tipler.js";

let klasor: string;
let vt: Veritabani;
let firma: number;
let ali: number; // mağaza, İstanbul
let veli: number; // merkez
let ayse: number; // mağaza, Konya (yol yok)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 21, 12));
  klasor = mkdtempSync(join(tmpdir(), "bordro-yanhak-"));
  vt = new Veritabani(join(klasor, "test.db"), { kullanici: "test" });
  vt.migrasyonUygula();
  firma = ekle(vt, "firma", { kod: "F1", unvan: "Birinci A.Ş." });
  const sube = ekle(vt, "sube", { firma_id: firma, kod: "01", ad: "Merkez Şube", isveren_istisna_orani: "0.05" });
  const lokIst = ekle(vt, "lokasyon", { firma_id: firma, kod: "KT1", ad: "İstanbul Mağaza", birim: "MAĞAZA", il: "İstanbul" });
  const lokKonya = ekle(vt, "lokasyon", { firma_id: firma, kod: "KT2", ad: "Konya Mağaza", birim: "MAĞAZA", il: "Konya" });
  const lokMerkez = ekle(vt, "lokasyon", { firma_id: firma, kod: "MRKZ", ad: "Merkez Ofis", birim: "MERKEZ" });
  const kisi = (ad: string, lok: number, sicil: string) =>
    ekle(vt, "personel", { firma_id: firma, sube_id: sube, lokasyon_id: lok, ad, soyad: "Örnek", ise_giris: "2020-01-01", ucret_kurus: 3_000_000, sicil_no: sicil });
  ali = kisi("Ali", lokIst, "7");
  veli = kisi("Veli", lokMerkez, "8");
  ayse = kisi("Ayşe", lokKonya, "9");
  // Ekim 2026: Ali 10 gün, Ayşe 5 gün tam gün basımı (Ekim yüklemesinin esası)
  const kayit = (sicil: string, ad: string, tarih: string): PdksKayit =>
    ({ sicil, ad, gorev: "Satış", lokasyon: "Mağaza", tarih, giris: "10:00", cikis: "19:00", kod: null });
  const kayitlar: PdksKayit[] = [];
  for (let g = 1; g <= 10; g++) kayitlar.push(kayit("7", "ALİ ÖRNEK", `2026-10-${String(g).padStart(2, "0")}`));
  for (let g = 1; g <= 5; g++) kayitlar.push(kayit("9", "AYŞE ÖRNEK", `2026-10-${String(g).padStart(2, "0")}`));
  const veri: PdksVeri = { dosya: "d.xlsx", sayfalar: [{ ad: "EKIM", bicim: "AYLIK" }], sayfa: "EKIM", bicim: "AYLIK", kayitlar, uyarilar: [] };
  pdksUygula(vt, firma, veri, { "7": ali, "9": ayse });
});
afterEach(() => {
  vi.useRealTimers();
  vt.kapat();
  rmSync(klasor, { recursive: true, force: true });
});

describe("Multinet / yemek kartı (Faz 6.1, şema v37)", () => {
  it("yardımcılar: il → yol bölgesi, birim → grup, yol üst sınırı", () => {
    expect(yolBolgesiBul("İstanbul")).toBe("ISTANBUL");
    expect(yolBolgesiBul("IZMIR")).toBe("IZMIR");
    expect(yolBolgesiBul("Konya")).toBe("");
    expect(yolBolgesiBul(null)).toBe("");
    expect(yemekGrubuBul("MAĞAZA")).toBe("MAGAZA");
    expect(yemekGrubuBul("DEPO")).toBe("MERKEZ_DEPO");
    expect(yemekGrubuBul("BÖLGE")).toBeNull();
    expect(yolTutari(13_900, 20, 362_800)).toBe(278_000);
    expect(yolTutari(3_500, 30, 90_000)).toBe(90_000); // 105.000 → üst sınır 900 ₺
  });

  it("varsayılan tarife v37 ile gelir", () => {
    const t = yanHakTarifeListe(vt);
    expect(t.find((x) => x.kalem === "YEMEK" && x.grup === "MAGAZA")?.gunlukKurus).toBe(42_300);
    expect(t.find((x) => x.kalem === "YEMEK" && x.grup === "MERKEZ_DEPO")?.sabitKurus).toBe(1_000_000);
    expect(t.filter((x) => x.kalem === "YOL").map((x) => x.bolge).sort()).toEqual(["ANKARA", "BURSA", "ISTANBUL", "IZMIR"]);
  });

  it("Ekim yüklemesi: mağaza Ekim fiili günü × 423 ₺ + yol, Merkez net 10.000 ₺", () => {
    const o = yemekYuklemeHesapla(vt, firma, 2026, 10);
    expect(o.puantajDonemi).toBe("2026-10");
    expect(o.puantajVar).toBe(true);
    const a = o.satirlar.find((s) => s.personelId === ali)!;
    expect(a).toMatchObject({ grup: "MAGAZA", fiiliGun: 10, yemekKurus: 423_000, yolBolge: "ISTANBUL", yolKurus: 139_000, toplamKurus: 562_000, yuklenecekKurus: 562_000, durum: "ONERI" });
    const v = o.satirlar.find((s) => s.personelId === veli)!;
    expect(v).toMatchObject({ grup: "MERKEZ_DEPO", fiiliGun: null, yemekKurus: 1_000_000, yolKurus: 0, yuklenecekKurus: 1_000_000 });
    const k = o.satirlar.find((s) => s.personelId === ayse)!;
    expect(k).toMatchObject({ fiiliGun: 5, yemekKurus: 211_500, yolBolge: "", yolKurus: 0, toplamKurus: 211_500 });
    expect(o.toplamYuklenecekKurus).toBe(562_000 + 1_000_000 + 211_500);
  });

  it("dönem listesi firmaya özeldir, Ocak 2026 dahil daha yeni puantajları getirir", () => {
    vt.calistir("UPDATE pdks_basim SET tarih = replace(tarih, '2026-10', '2025-12')");
    expect(yemekDonemleri(vt, firma)).toEqual([]);
    expect(() => yemekYuklemeHesapla(vt, firma, 2025, 12)).toThrow(/2026/);
    vt.calistir("UPDATE pdks_basim SET tarih = replace(tarih, '2025-12', '2026-01')");
    expect(yemekDonemleri(vt, firma)).toEqual(["2026-01"]);
    expect(yemekDonemleri(vt, firma + 1)).toEqual([]);
    expect(yemekYuklemeHesapla(vt, firma, 2026, 1).puantajDonemi).toBe("2026-01");
  });

  it("puantajı olmayan ay uyarı verir, yemek 0 olur", () => {
    const o = yemekYuklemeHesapla(vt, firma, 2026, 5);
    expect(o.puantajVar).toBe(false);
    expect(o.uyarilar[0]).toContain("puantajı yok");
    expect(o.satirlar.find((s) => s.personelId === ali)).toMatchObject({ yemekKurus: 0, uyarilar: ["Seçilen puantajda kişi yok"] });
  });

  it("Aralık'ta Kasım onaylanır, Aralık yalnızca bugüne kadar hesaplanır ve ayrı tutulur", () => {
    const kayitlar = ["2026-11-30", "2026-12-01", "2026-12-21", "2026-12-22", "2026-12-31"].map((tarih) => ({
      sicil: "7", ad: "ALİ ÖRNEK", gorev: "Satış", lokasyon: "Mağaza", tarih, giris: "10:00", cikis: "19:00", kod: null,
    }));
    const veri: PdksVeri = { dosya: "d.xlsx", sayfalar: [{ ad: "Veri", bicim: "AYLIK" }], sayfa: "Veri", bicim: "AYLIK", kayitlar, uyarilar: [] };
    pdksUygula(vt, firma, veri, { "7": ali });
    expect(yemekDonemleri(vt, firma)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(yemekYuklemeHesapla(vt, firma, 2026, 11)).toMatchObject({ puantajDonemi: "2026-11", onayEngeli: null });
    yemekMahsupKaydet(vt, firma, ali, 2026, 11, 100);
    expect(yemekYuklemeOnayla(vt, firma, 2026, 11, [ali])).toEqual({ onaylanan: 1, toplamKurus: 56_100 });

    const aralik = yemekYuklemeHesapla(vt, firma, 2026, 12);
    expect(aralik).toMatchObject({ yil: 2026, ay: 12, puantajDonemi: "2026-12", puantajSonTarih: "2026-12-21" });
    expect(aralik.onayEngeli).toContain("01.01.2027");
    expect(aralik.satirlar.find((s) => s.personelId === ali)).toMatchObject({
      fiiliGun: 2, yemekKurus: 84_600, yolKurus: 27_800, mahsupKurus: 0, durum: "ONERI",
    });
    expect(() => yemekYuklemeOnayla(vt, firma, 2026, 12, [ali, veli])).toThrow(/Onay verilemez/);
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59));
    expect(() => yemekYuklemeOnayla(vt, firma, 2026, 12, [ali])).toThrow(/Onay verilemez/);
    expect(yemekBakiyeDefteri(vt, firma, 2027)).toHaveLength(0);
    expect(yemekMaliyeteAktar(vt, firma, 2026, 12)).toEqual({ yazilan: 0 });

    vi.setSystemTime(new Date(2027, 0, 1));
    expect(yemekYuklemeOnayla(vt, firma, 2026, 12, [ali])).toEqual({ onaylanan: 1, toplamKurus: 224_800 });
    expect(yemekYuklemeOnayla(vt, firma, 2026, 12, [ali]).onaylanan).toBe(0);
    expect(yemekBakiyeDefteri(vt, firma, 2027)).toHaveLength(0);
    expect(yemekBakiyeDefteri(vt, firma, 2026).map((d) => d.ay)).toEqual([12, 11]);
    expect(yemekMaliyeteAktar(vt, firma, 2026, 12)).toEqual({ yazilan: 1 });
    expect(maliyetYanHakListe(vt, firma, 2026, 12)[0]?.toplamKurus).toBe(224_800);
    expect(maliyetYanHakListe(vt, firma, 2027, 1)).toHaveLength(0);
  });

  it("gelecek basımları puantaj var saymaz ve ileri dönemlerden onay verilmesini engeller", () => {
    vi.setSystemTime(new Date(2026, 8, 30));
    const o = yemekYuklemeHesapla(vt, firma, 2026, 10);
    expect(o).toMatchObject({ puantajVar: false, puantajSonTarih: null });
    expect(o.satirlar.find((s) => s.personelId === ali)?.fiiliGun).toBeNull();
    expect(() => yemekYuklemeOnayla(vt, firma, 2026, 10, [veli])).toThrow(/Onay verilemez/);
  });

  it("ay içinde ayrılanın fiili gününü gösterir, daha önce kapanan kaydı dışarıda tutar", () => {
    vt.calistir("UPDATE personel SET isten_cikis='2026-10-15' WHERE id=:id", { id: ali });
    vt.calistir("UPDATE personel SET isten_cikis='2026-09-30' WHERE id=:id", { id: ayse });
    const o = yemekYuklemeHesapla(vt, firma, 2026, 10);
    expect(o.onayEngeli).toBeNull();
    expect(o.uyarilar.join(" ")).toContain("10.10.2026");
    expect(o.uyarilar.join(" ")).toContain("1 kişinin puantajı daha önce kapanmış");
    expect(o.satirlar.some((s) => s.personelId === ayse)).toBe(false);
    expect(o.satirlar.find((s) => s.personelId === ali)).toMatchObject({ ayIcindeAyrildi: true, fiiliGun: 10, yemekKurus: 423_000 });
  });

  it("tarife tarihlidir: yeni tarife yalnız sonraki dönemlere uygulanır", () => {
    yanHakTarifeKaydet(vt, { kalem: "YEMEK", grup: "MAGAZA", bolge: "", gecerlilikBas: "2026-11-01", gunlukKurus: 50_000, ustSinirKurus: null, sabitKurus: null, aciklama: null });
    expect(yemekYuklemeHesapla(vt, firma, 2026, 10).satirlar.find((s) => s.personelId === ali)?.yemekKurus).toBe(423_000);
    vi.setSystemTime(new Date(2026, 9, 21));
    expect(yemekYuklemeHesapla(vt, firma, 2026, 10).onayEngeli).toContain("01.11.2026");
    vt.calistir("UPDATE pdks_basim SET tarih = replace(tarih, '2026-10', '2026-11')");
    vi.setSystemTime(new Date(2026, 11, 21));
    expect(yemekYuklemeHesapla(vt, firma, 2026, 11).satirlar.find((s) => s.personelId === ali)?.yemekKurus).toBe(500_000);
  });

  it("mahsup bakiyesi toplamdan düşer, negatif olamaz, tutar sıfırın altına inmez", () => {
    yemekMahsupKaydet(vt, firma, ali, 2026, 10, 62_000);
    expect(yemekYuklemeHesapla(vt, firma, 2026, 10).satirlar.find((s) => s.personelId === ali)).toMatchObject({ mahsupKurus: 62_000, yuklenecekKurus: 500_000 });
    yemekMahsupKaydet(vt, firma, ayse, 2026, 10, 999_999);
    expect(yemekYuklemeHesapla(vt, firma, 2026, 10).satirlar.find((s) => s.personelId === ayse)?.yuklenecekKurus).toBe(0);
    expect(() => yemekMahsupKaydet(vt, firma, ali, 2026, 10, -1)).toThrow();
  });

  it("onay: satır donar, bakiye defterine yazar, geri alınınca öneriye döner; mahsup korunur", () => {
    yemekMahsupKaydet(vt, firma, ali, 2026, 10, 62_000);
    expect(yemekYuklemeOnayla(vt, firma, 2026, 10, [ali, veli])).toEqual({ onaylanan: 2, toplamKurus: 500_000 + 1_000_000 });
    // puantaj sonradan değişse de onaylı satır kayıtlı haliyle gelir
    vt.calistir("DELETE FROM pdks_basim");
    expect(yemekDonemleri(vt, firma)).toEqual(["2026-10"]);
    const o = yemekYuklemeHesapla(vt, firma, 2026, 10);
    expect(o.satirlar.find((s) => s.personelId === ali)).toMatchObject({ durum: "ONAYLI", yemekKurus: 423_000, yuklenecekKurus: 500_000 });
    expect(() => yemekMahsupKaydet(vt, firma, ali, 2026, 10, 0)).toThrow(/Onaylı/);
    const defter = yemekBakiyeDefteri(vt, firma, 2026);
    expect(defter).toHaveLength(2);
    expect(defter.find((d) => d.personelId === ali)).toMatchObject({ yuklenenKurus: 500_000, mahsupKurus: 62_000, kaynak: "YUKLEME" });
    expect(yemekYuklemeOnayGeriAl(vt, firma, 2026, 10, [ali])).toBe(1);
    expect(yemekBakiyeDefteri(vt, firma, 2026)).toHaveLength(1);
    expect(yemekYuklemeHesapla(vt, firma, 2026, 10).satirlar.find((s) => s.personelId === ali)).toMatchObject({ durum: "ONERI", mahsupKurus: 62_000 });
  });

  it("maliyete aktar: onaylı yüklemeyi birim bazında MULTİNET'e yazar, mevcut iskontoyu korur", () => {
    expect(yemekMaliyeteAktar(vt, firma, 2026, 10)).toEqual({ yazilan: 0 });
    yemekYuklemeOnayla(vt, firma, 2026, 10, [ali, veli, ayse]);
    expect(yemekMaliyeteAktar(vt, firma, 2026, 10)).toEqual({ yazilan: 2 });
    const l = maliyetYanHakListe(vt, firma, 2026, 10);
    expect(l.find((m) => m.birim === "MAĞAZA")).toMatchObject({ tur: "MULTİNET", toplamKurus: 562_000 + 211_500 });
    expect(l.find((m) => m.birim === "MERKEZ")).toMatchObject({ toplamKurus: 1_000_000 });
  });
});
