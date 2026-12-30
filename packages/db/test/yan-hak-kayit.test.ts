import { describe, expect, it } from "vitest";
import { ayEkle, bordroOnerisi, CIFT_NAKIT, hakAylik, yanHakHesapla, type YanHakGirdisi, type YanHakHak, type YanHakKisi, type YanHakVarlik } from "../src/yan-hak-kayit.js";

// Uydurma kişi ve tutarlar
const kisi = (id: number, ek: Partial<YanHakKisi> = {}): YanHakKisi => ({ personelId: id, ad: `Personel ${id}`, sicilNo: String(id), firmaId: 1, firmaKod: "OX", birim: "MERKEZ", lokasyon: null, gorev: "Uzman", giris: "2025-01-10", kidemBaslangic: "2025-01-10", cikis: null, ...ek });
const hak = (id: number, ek: Partial<YanHakHak> = {}): YanHakHak => ({ id, personel_id: 1, tur: "YOL", plan: "Abonman", sekil: "AYLIK", tutar_kurus: 100_000, ust_kurus: null, calisan_kurus: null, odeme: "ŞİRKET ÖDER", baslangic: "2026-01-01", bitis: null, kapsam: null, saglayici: null, belge_no: null, aciklama: null, ...ek });
const varlik = (id: number, ek: Partial<YanHakVarlik> = {}): YanHakVarlik => ({ id, firma_id: 1, tur: "ARAÇ", kod: `34 ORN ${id}`, ad: null, mulkiyet: "KİRALIK", saglayici: null, aylik_kurus: 3_000_000, limit_kurus: 500_000, baslangic: "2026-01-01", bitis: null, aciklama: null, ...ek });
const girdi = (ek: Partial<YanHakGirdisi> = {}): YanHakGirdisi => ({ yil: 2026, ay: 11, bugun: "2026-12-15", kisiler: [kisi(1), kisi(2, { birim: "DEPO" })], varliklar: [], zimmetler: [], giderler: [], haklar: [], zeyiller: [], destekler: [], destekKisileri: [], kurallar: [], gunler: {}, ...ek });

describe("yan hak ay hesabı", () => {
  it("yıllık prim on ikiye bölünür, çalışan payı düşülür", () => {
    const h = hak(1, { tur: "SAĞLIK", sekil: "YILLIK", tutar_kurus: 1_200_006, calisan_kurus: 120_000 });
    expect(hakAylik(h, null)).toEqual({ kurus: 100_001, calisan: 10_000, uyari: null });
    expect(yanHakHesapla(girdi({ haklar: [h] })).satirlar[0]).toMatchObject({ tur: "ÖZEL SAĞLIK", kurus: 90_001, birim: "MERKEZ" });
  });
  it("günlük yol puantaj günüyle çarpılır, üst sınırda durur; puantaj yoksa uyarır", () => {
    const h = hak(1, { sekil: "GÜNLÜK", tutar_kurus: 13_900, ust_kurus: 362_800, odeme: "NAKİT" });
    expect(yanHakHesapla(girdi({ haklar: [h], gunler: { 1: { 1: 20 } } })).satirlar[0]).toMatchObject({ kurus: 278_000, gun: 20, bordroKalemi: "YOL ÜCRETİ" });
    expect(yanHakHesapla(girdi({ haklar: [h], gunler: { 1: { 1: 30 } } })).satirlar[0]!.kurus).toBe(362_800);
    expect(yanHakHesapla(girdi({ haklar: [h], gunler: { 1: null } })).satirlar[0]).toMatchObject({ kurus: 0, uyari: expect.stringContaining("Puantaj") });
  });
  it("biten, başlamamış ve ayrılmış kişinin hakkı aya girmez", () => {
    const haklar = [hak(1, { bitis: "2026-10-31" }), hak(2, { baslangic: "2026-12-01" }), hak(3, { personel_id: 2 }), hak(4, { bitis: "2026-11-01" })];
    const s = yanHakHesapla(girdi({ haklar, kisiler: [kisi(1), kisi(2, { cikis: "2026-10-15" })] }));
    expect(s.satirlar.map((x) => x.kaynakId)).toEqual([4]);
    expect(s.acikKalanlar).toEqual([{ tablo: "hak", id: 3, personelId: 2, cikis: "2026-10-15", konu: "Yol Abonman", aylikKurus: 100_000 }]);
  });
  it("araçta girilen kira sabit gideri ezer; ceza o günkü zimmetliye, aşım listeye yazılır", () => {
    const g = (id: number, tarih: string, tur: "KİRA" | "YAKIT" | "CEZA" | "HGS", tutar_kurus: number) => ({ id, varlik_id: 1, tarih, tur, tutar_kurus, belge_no: null, aciklama: null });
    const s = yanHakHesapla(girdi({
      varliklar: [varlik(1), varlik(2)],
      zimmetler: [{ id: 1, varlik_id: 1, personel_id: 1, baslangic: "2026-01-01", bitis: "2026-11-10" }, { id: 2, varlik_id: 1, personel_id: 2, baslangic: "2026-11-11", bitis: null }],
      giderler: [g(1, "2026-11-01", "KİRA", 3_100_000), g(2, "2026-11-05", "CEZA", 90_000), g(3, "2026-11-20", "YAKIT", 620_000), g(4, "2026-12-01", "HGS", 1_000)],
    }));
    expect(s.satirlar.map((x) => [x.konu, x.tur, x.birim, x.kurus])).toEqual([["34 ORN 1", "ARAÇ", "DEPO", 3_190_000], ["34 ORN 1", "YAKIT", "DEPO", 620_000], ["34 ORN 2", "ARAÇ", "DİĞER", 3_000_000]]);
    expect(s.yansitmalar.map((x) => [x.personelId, x.konu, x.kurus])).toEqual([[1, "Trafik cezası 05.11.2026", 90_000], [2, "Yakıt limiti aşımı", 120_000]]);
  });
  it("zeyil iadesi ayrı durur, bekleyen zeyil sayılmaz; giyimde yalnız kullanılan gider olur", () => {
    const z = { personel_id: 1, tarih: "2026-11-03", tur: "ÇIKIŞ" as const, aciklama: null };
    const d = { firma_id: null, tarih: "2026-11-15", birim_kurus: 1, kidem_ay: 0, birim: null, aciklama: null };
    const s = yanHakHesapla(girdi({
      zeyiller: [{ id: 1, ...z, tutar_kurus: -40_000, durum: "TAMAMLANDI" }, { id: 2, ...z, tutar_kurus: -9, durum: "BEKLİYOR" }],
      destekler: [{ id: 1, ...d, tur: "GİYİM", ad: "Kış", odeme: "ÇEK / AYNİ", kalem: null }, { id: 2, ...d, tur: "ÖZEL GÜN", ad: "Evlilik", odeme: "NAKİT", kalem: "EK ÖDEME" }],
      destekKisileri: [{ id: 1, destek_id: 1, personel_id: 1, hak_kurus: 500_000, kullanilan_kurus: 120_000, teslim: null }, { id: 2, destek_id: 2, personel_id: 1, hak_kurus: 300_000, kullanilan_kurus: null, teslim: null }],
      haklar: [hak(9, { odeme: "NAKİT" })],
    }));
    expect(s.satirlar.find((x) => x.kaynak === "zeyil")).toMatchObject({ kurus: 0, iadeKurus: 40_000 });
    expect(s.satirlar.filter((x) => x.kaynak === "destek").map((x) => x.kurus)).toEqual([120_000, 300_000]);
    expect(bordroOnerisi(s.satirlar)).toEqual([{ firmaId: 1, personelId: 1, kalem: "YOL ÜCRETİ", netKurus: 100_000 }, { firmaId: 1, personelId: 1, kalem: "EK ÖDEME", netKurus: 300_000 }]);
  });
  it("kıdemi dolup hakkı olmayan listelenir, dolmayan listelenmez", () => {
    const kural = { id: 7, tur: "SAĞLIK" as const, birim: "MERKEZ" as const, gorev: "uzman", kidem_ay: 6, tutar_kurus: null, baslangic: "2026-01-01", bitis: null, aciklama: null };
    const s = yanHakHesapla(girdi({ kurallar: [kural], kisiler: [kisi(1), kisi(2, { birim: "DEPO" }), kisi(3, { giris: "2026-08-01", kidemBaslangic: "2026-08-01" }), kisi(4)], haklar: [hak(1, { personel_id: 4, tur: "SAĞLIK" })] }));
    expect(s.eksikler).toEqual([{ personelId: 1, tur: "SAĞLIK", kuralId: 7, tutarKurus: null, dolum: "2025-07-10" }]);
    expect(ayEkle("2025-08-31", 6)).toBe("2026-02-28");
  });
  it("yıllık poliçe on iki ay pay yazar, on üçüncü ayda yazmaz", () => {
    const h = hak(1, { tur: "SAĞLIK", sekil: "YILLIK", tutar_kurus: 1_200_000, baslangic: "2026-03-15", bitis: "2027-03-14" });
    const aylar = Array.from({ length: 14 }, (_, i) => yanHakHesapla(girdi({ yil: 2026 + Math.floor((i + 1) / 12), ay: ((i + 1) % 12) + 1, haklar: [h] })).satirlar.length);
    expect(aylar).toEqual([0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0]);
  });
  it("aynı ayda iki nakit yol uyarılır ve bordroya önerilmez; öbür kişi etkilenmez", () => {
    const s = yanHakHesapla(girdi({ haklar: [hak(1, { odeme: "NAKİT", bitis: "2026-11-15" }), hak(2, { odeme: "NAKİT", baslangic: "2026-11-16", tutar_kurus: 200_000 }), hak(3, { odeme: "NAKİT", personel_id: 2 })] }));
    expect(s.satirlar.map((x) => x.uyari)).toEqual([CIFT_NAKIT, CIFT_NAKIT, null]);
    expect(bordroOnerisi(s.satirlar)).toEqual([{ firmaId: 1, personelId: 2, kalem: "YOL ÜCRETİ", netKurus: 100_000 }]);
  });
  it("yalnız iade girilen ayda sabit kira silinmez, iade düşülür; puantajda olmayan kişinin günü 0 sayılmaz", () => {
    const iade = { id: 1, varlik_id: 1, tarih: "2026-11-05", tur: "KİRA" as const, tutar_kurus: -200_000, belge_no: null, aciklama: null };
    expect(yanHakHesapla(girdi({ varliklar: [varlik(1)], giderler: [iade] })).satirlar[0]!.kurus).toBe(2_800_000);
    expect(yanHakHesapla(girdi({ haklar: [hak(1, { sekil: "GÜNLÜK" })], gunler: { 1: { 2: 20 } } })).satirlar[0]!.uyari).toContain("Puantaj");
  });
});
