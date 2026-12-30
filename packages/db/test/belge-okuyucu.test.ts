/** Belge Okuyucu çekirdeği: UYDURMA belgelerle şablon tanıma, tablo ve form okuma, "tahmin etmez" kuralı. */
import { describe, expect, it } from "vitest";
import { BELGE_HEDEFLERI, DIGER_SAYFA, adUyar, belgeSatirlari, sablonEksikleri, sablonSec, sablonUygula, type BelgeIcerigi, type BelgeKelime, type BelgeSablonTanimi } from "../src/belge-okuyucu.js";

const TC1 = "10000000146", TC2 = "20000000046";
const excel = (...satirlar: Array<Array<string | number | null>>): BelgeIcerigi => ({ sayfalar: [{ ad: "Sayfa1", tur: "TABLO", satirlar: satirlar.map((h, i) => ({ no: i + 1, h })) }] });
/** Satır: [x, yazı]...; harf eni 5, satır boyu 10 */
const sayfa = (satirlar: Array<Array<[number, string, number?]>>, ocr = false, ad = "Sayfa 1"): BelgeIcerigi["sayfalar"][number] => ({
  ad, tur: "METIN", en: 600, boy: 800, ocr,
  kelimeler: satirlar.flatMap((s, i) => s.flatMap(([x, m, g]) => { let k = x; return m.split(" ").map((w): BelgeKelime => { const y = { m: w, x0: k, x1: k + w.length * 5, y0: 20 + i * 18, y1: 30 + i * 18, ...(ocr ? { g: g ?? 95 } : {}) }; k = y.x1 + 3; return y; }); })),
});
const T = (t: Partial<BelgeSablonTanimi>): BelgeSablonTanimi => ({ hedef: "izin", bicim: "TABLO", dosyaDeseni: null, sayfa: null, tanima: [], kayit: "DOSYA", alanlar: {}, ...t });
const izinTablosu = T({ alanlar: {
  _sicil: { yer: "sutun", baslik: "Sicil No", sutun: 1 }, tur: { yer: "sabit", deger: "RAPOR" },
  baslangic: { yer: "sutun", baslik: "Başlangıç", sutun: 2 }, bitis: { yer: "sutun", baslik: "Bitiş", sutun: 3 } } });
const raporFormu = T({ bicim: "FORM", tanima: ["İş Göremezlik Raporu"], alanlar: {
  tc: { yer: "yan", etiket: "TC Kimlik No" }, tur: { yer: "sabit", deger: "RAPOR" }, _adSoyad: { yer: "yan", etiket: "Ad Soyad" },
  baslangic: { yer: "yan", etiket: "Rapor Başlangıcı" }, bitis: { yer: "yan", etiket: "Rapor Bitişi" } } });

describe("tablo", () => {
  it("başlık başka satır ve sütunda olsa da bulunur; toplam satırı alınmaz ve bildirilir", () => {
    const r = sablonUygula(excel(["Aralık raporları"], [null], ["BAŞLANGIÇ", "Bitiş ", "Ad", "SİCİL NO"], ["2026-12-01", "2026-12-03", "Personel A", "0012"], ["Toplam", null, null, 3], [null, null, "dipnot"]), izinTablosu, "a.xlsx");
    expect(r.neden).toBeNull();
    expect(r.alanlar).toEqual(["_sicil", "tur", "baslangic", "bitis"]);
    expect(r.satirlar.map((s) => [s.no, s.yer, s.h])).toEqual([[4, "Sayfa1, satır 4", ["0012", "RAPOR", "2026-12-01", "2026-12-03"]]]);
    expect(r.atlanan.map((a) => a.neden)).toEqual(["Toplam satırı", "Seçilen sütunlar boş"]);
  });
  it("başlık eksikse, iki kez varsa ya da sayfa adı tutmuyorsa tahmin etmez", () => {
    expect(sablonUygula(excel(["Sicil No", "Başlangıç"], ["1", "x"]), izinTablosu, "a.xlsx").neden).toBe("Sütun başlığı bulunamadı: Bitiş");
    expect(sablonUygula(excel(["Sicil No", "x", "Bitiş", "Bitiş", "Başlangıç"].reverse(), ["1"]), izinTablosu, "a.xlsx").neden).toContain("Bitiş");
    expect(sablonUygula(excel(["Sicil No", "Başlangıç", "Bitiş"], ["1", "2", "3"]), { ...izinTablosu, sayfa: "Ocak" }, "a.xlsx").neden).toBe("«Ocak» sayfası dosyada yok");
  });
  it("başlıksız tablo sütun harfiyle okunur, dosya adı deseniyle tanınır", () => {
    const t = T({ dosyaDeseni: "mesai*.csv", hedef: "puantaj", alanlar: { _sicil: { yer: "sutun", baslik: "", sutun: 1 }, donem: { yer: "sabit", deger: "12.2026" }, fm1_saat: { yer: "sutun", baslik: "", sutun: 2 } } });
    expect(sablonEksikleri(t)).toEqual([]);
    expect(sablonEksikleri({ ...t, dosyaDeseni: "*" })[0]).toContain("dosya adı deseni gerekli");
    expect(sablonUygula(excel(["x", "0012", "4,5"]), t, "MESAİ-aralık.csv").satirlar[0]!.h).toEqual(["0012", "12.2026", "4,5"]);
    expect(sablonUygula(excel(["x", "0012", "4,5"]), t, "izin.csv").neden).toContain("desenine uymuyor");
  });
  it("PDF tablosu: dar sütunlar, sağa dayalı sayı, sayfalar arası yinelenen başlık, dipnot", () => {
    const t = T({ hedef: "avans", alanlar: { _sicil: { yer: "sutun", baslik: "Sicil No", sutun: 0 }, _adSoyad: { yer: "sutun", baslik: "Adı Soyadı", sutun: 1 }, tarih: { yer: "sutun", baslik: "Tarih", sutun: 2 }, tutar: { yer: "sutun", baslik: "Tutar", sutun: 4 } } });
    const bas: Array<[number, string]> = [[40, "Sicil No"], [100, "Adı Soyadı"], [250, "Tarih"], [330, "Açıklama"], [450, "Tutar"]];
    const b: BelgeIcerigi = { sayfalar: [
      sayfa([[[200, "AVANS LİSTESİ"]], bas, [[40, "0012"], [100, "Personel A Uzun İsimli Örnek"], [250, "01.12.2026"], [330, "maaş avansı"], [435, "5.000,00"]], [[40, "0013"], [100, "Personel B"], [250, "02.12.2026"], [430, "12.500,50"]]]),
      sayfa([bas, [[40, "0014"], [100, "Personel C"], [250, "03.12.2026"], [330, "elden"], [445, "750,00"]], [[330, "Genel Toplam"], [430, "18.250,50"]], [[250, "Sayfa 2"]]], false, "Sayfa 2"),
    ] };
    const r = sablonUygula(b, t, "a.pdf");
    expect(r.satirlar.map((s) => s.h)).toEqual([["0012", "Personel A Uzun İsimli Örnek", "01.12.2026", "5.000,00"], ["0013", "Personel B", "02.12.2026", "12.500,50"], ["0014", "Personel C", "03.12.2026", "750,00"]]);
    expect(r.atlanan.map((a) => [a.yer, a.neden])).toEqual([["Sayfa 2, satır 3", "Toplam satırı"], ["Sayfa 2, satır 4", "Tablo satırı değil"]]);
  });
});

describe("yanlış sütuna kayma", () => {
  const S = (baslik: string) => ({ yer: "sutun" as const, baslik, sutun: 0 });
  const t = T({ hedef: "avans", alanlar: { _sicil: S("Sicil"), tarih: S("Tarih"), tutar: S("Tutar") } });
  // Başlıklar sola, rakamlar sağa yaslı: hiçbir rakam kendi başlığının altına düşmez
  const bas: Array<[number, string]> = [[40, "Sicil"], [100, "Tarih"], [190, "Borç"], [300, "Tutar"], [410, "Not"]];
  it("rakam kendi başlığının altına düşmüyorsa sütunlar sayılarak eşlenir", () => {
    const r = sablonUygula({ sayfalar: [sayfa([bas, [[40, "0012"], [100, "01.12.2026"], [250, "9.000,00"], [370, "500,00"], [410, "elden"]], [[40, "0034"], [100, "01.12.2026"], [250, "7.000,00"], [370, "750,00"], [410, "elden"]]])] }, t, "a.pdf");
    expect(r.satirlar.map((s) => [s.h[2], s.supheli])).toEqual([["500,00", []], ["750,00", []]]);
  });
  it("arada boş sütun varsa değer kesin sayılmaz, satır gözle kontrole kalır", () => {
    const r = sablonUygula({ sayfalar: [sayfa([bas, [[40, "0012"], [100, "01.12.2026"], [250, "9.000,00"], [370, "500,00"]]])] }, t, "a.pdf");
    expect(r.satirlar[0]!.supheli).toContain("tutar"); expect(r.satirlar[0]!.h[2]).toBe("500,00");
    expect(sablonUygula({ sayfalar: [sayfa([bas, [[40, "0012"], [100, "01.12.2026"], [250, "9.000,00"], [410, "x"]]])] }, t, "a.pdf").satirlar[0]!.supheli).toContain("tutar");
  });
  it("başka başlığın parçası başlık sayılmaz; ikinci tablo kendi sütun sırasıyla okunur", () => {
    expect(sablonUygula({ sayfalar: [sayfa([[[40, "Sicil"], [100, "Tarih"], [190, "Kalan Tutar"]], [[40, "0012"], [100, "01.12.2026"], [190, "900,00"]]])] }, t, "a.pdf").neden).toContain("bulunamadı");
    const r = sablonUygula({ sayfalar: [sayfa([[[40, "Sicil"], [100, "Tarih"], [190, "Tutar"]], [[40, "0012"], [100, "01.12.2026"], [190, "900,00"]], [[40, "Sicil"], [100, "Tutar"], [190, "Tarih"]], [[40, "0034"], [100, "800,00"], [190, "02.12.2026"]]])] }, t, "a.pdf");
    expect(r.satirlar.map((s) => s.h)).toEqual([["0012", "01.12.2026", "900,00"], ["0034", "02.12.2026", "800,00"]]);
  });
  it("aynı başlıklı ikinci Excel sayfası sessizce atlanmaz", () => {
    const s = (ad: string, sicil: string) => ({ ...excel(["Sicil", "Tarih", "Tutar"], [sicil, "2026-12-01", 5]).sayfalar[0]!, ad });
    const r = sablonUygula({ sayfalar: [s("Aralık", "1"), s("Ocak", "2")] }, t, "a.xlsx");
    expect(r.satirlar).toHaveLength(1); expect(r.atlanan).toEqual([{ yer: "Ocak", metin: "1 satır", neden: DIGER_SAYFA }]);
  });
});

describe("form", () => {
  const form = (ek: Array<Array<[number, string, number?]>> = [], ocr = false) => sayfa([[[200, "İŞ GÖREMEZLİK RAPORU"]], [[40, "TC Kimlik No:"], [200, "100 000 001 46"]], [[40, "Ad Soyad: Personel A Rapor No: 5"]], [[40, "Rapor Başlangıcı"], [200, ": 01.12.2026"], [320, "Rapor Bitişi: 03. 12. 2026"]], ...ek], ocr);
  it("etiketin yanındaki değer: ayrı sütunda, aynı öbekte ve arkasında başka etiket varken", () => {
    const r = sablonUygula({ sayfalar: [form()] }, raporFormu, "r.pdf");
    expect(r.neden).toBeNull();
    expect(r.satirlar[0]!.h).toEqual([TC1, "RAPOR", "Personel A Rapor No: 5", "01.12.2026", "03.12.2026"]);
    const t = { ...raporFormu, alanlar: { ...raporFormu.alanlar, aciklama: { yer: "yan" as const, etiket: "Rapor No" } } };
    expect(sablonUygula({ sayfalar: [form()] }, t, "r.pdf").satirlar[0]!.h.slice(2)).toEqual(["Personel A", "01.12.2026", "03.12.2026", "5"]);
  });
  it("tanıtan yazı ya da zorunlu etiket yoksa uymaz", () => {
    expect(sablonUygula({ sayfalar: [form()] }, { ...raporFormu, tanima: ["Avans Dilekçesi"] }, "r.pdf").neden).toBe("Belgede «Avans Dilekçesi» yazısı yok");
    expect(sablonUygula({ sayfalar: [form()] }, { ...raporFormu, alanlar: { ...raporFormu.alanlar, tc: { yer: "yan", etiket: "Kimlik Numarası" } } }, "r.pdf").neden).toBe("Belgede «Kimlik Numarası» yazısı yok");
  });
  it("biçimi tutmayan değer atılmaz, denetimde görünsün diye olduğu gibi döner", () => {
    const b = { sayfalar: [sayfa([[[40, "İş Göremezlik Raporu"]], [[40, "TC Kimlik No: 1000000O146"]], [[40, "Rapor Başlangıcı: okunmuyor"]]])] };
    expect(sablonUygula(b, raporFormu, "r.pdf").satirlar[0]!.h).toEqual(["1000000O146", "RAPOR", null, "okunmuyor", null]);
  });
  it("tutar kırpılmaz: boşluklu binlik okunur, artık rakam ya da eksi kalıyorsa olduğu gibi döner", () => {
    const t = T({ hedef: "avans", bicim: "FORM", tanima: ["Avans Formu"], alanlar: { _sicil: { yer: "yan", etiket: "Sicil" }, tutar: { yer: "yan", etiket: "Tutar" } } });
    const oku = (m: string) => sablonUygula({ sayfalar: [sayfa([[[40, "Avans Formu"]], [[40, "Sicil: 0012"]], [[40, "Tutar:"], [200, m]]])] }, t, "a.pdf").satirlar[0]!.h[1];
    expect(["5 000,00", "12 500", "5.000,00 TL", "1 250 000,50 TL", "500,00"].map(oku)).toEqual(["5000,00", "12500", "5.000,00", "1250000,50", "500,00"]);
    for (const m of ["5000,00-", "- 500,00", "1. 500,00", "4 saat 30 dk", "(500,00)", "500,00 TL -"]) expect(oku(m), m).toBe(m);
  });
  it("iki kişinin belgesi tek kişiye yazılmaz; ikinci kayıt gözle kontrole bırakır", () => {
    const iki = { sayfalar: [form(), sayfa([[[40, "TC Kimlik No:"], [200, TC2]]], false, "Sayfa 2")] };
    expect(sablonUygula(iki, raporFormu, "r.pdf").neden).toContain("Birden çok kişi");
    const oz = T({ hedef: "ozluk", bicim: "FORM", tanima: ["İş Göremezlik Raporu"], alanlar: { tc: { yer: "yan", etiket: "TC Kimlik No" }, tur: { yer: "sabit", deger: "DİĞER" }, tarih: { yer: "yan", etiket: "Rapor Başlangıcı" } } });
    expect(sablonUygula({ sayfalar: [form([[[40, `Diğer kişi ${TC2}`]]])] }, oz, "r.pdf").neden).toContain("Birden çok kişi");
    expect(sablonUygula({ sayfalar: [form([[[40, "TC Kimlik No:"], [200, TC1]]])] }, oz, "r.pdf").neden).toBeNull();      // aynı kişi her sayfada yazabilir
    expect(sablonUygula({ sayfalar: [form([[[40, "Rapor Başlangıcı:"], [200, "15.12.2026"]]])] }, raporFormu, "r.pdf").satirlar[0]!.supheli).toEqual(["baslangic"]);
  });
  it("her sayfa ayrı kayıt; uymayan sayfa bildirilir. Zayıf okunan alan işaretlenir", () => {
    const ikinci = sayfa([[[40, "İş Göremezlik Raporu"]], [[40, "TC Kimlik No:"], [200, TC2, 40]], [[40, "Rapor Başlangıcı: 05.12.2026"]]], true, "Sayfa 2");
    const r = sablonUygula({ sayfalar: [form([], true), ikinci, sayfa([[[40, "Kapak"]]], true, "Sayfa 3")] }, { ...raporFormu, kayit: "SAYFA" }, "r.pdf");
    expect(r.satirlar.map((s) => [s.yer, s.h[0], s.supheli])).toEqual([["Sayfa 1", TC1, []], ["Sayfa 2", TC2, ["tc"]]]);
    expect(r.atlanan).toEqual([{ yer: "Sayfa 3", metin: "", neden: "«TC Kimlik No» yazısı yok" }]);
    expect(r.ocr).toBe(true);
  });
  it("altındaki değer, etiketin kaçıncı geçişi ve Excel formu", () => {
    const t = T({ hedef: "ozluk", bicim: "FORM", tanima: ["Hizmet Belgesi"], alanlar: { _sicil: { yer: "alt", etiket: "Sicil" }, tur: { yer: "sabit", deger: "DİĞER" }, tarih: { yer: "yan", etiket: "Tarih", sira: 2 } } });
    expect(sablonEksikleri(t)).toEqual([]);
    const b = excel(["Hizmet Belgesi"], ["Ad", "Sicil"], ["Personel A", 12], ["Tarih", "2026-01-01"], ["Tarih:", "2026-12-20"]);
    expect(sablonUygula(b, t, "a.xlsx").satirlar[0]!.h).toEqual([12, "DİĞER", "2026-12-20"]);
  });
});

describe("şablon", () => {
  it("tek uyan seçilir; hiç uymayan ve birden çok uyan elle bakılır", () => {
    const b = excel(["Sicil No", "Başlangıç", "Bitiş"], ["1", "2026-12-01", "2026-12-02"]), a = { id: 1, ad: "Rapor listesi", tanim: izinTablosu };
    expect(sablonSec(b, [a, { id: 2, ad: "Form", tanim: raporFormu }], "a.xlsx")).toMatchObject({ sablon: { id: 1 } });
    expect(sablonSec(b, [a, { ...a, id: 3, ad: "Kopya" }], "a.xlsx")).toEqual({ neden: "Birden çok şablona uyuyor: Rapor listesi, Kopya" });
    expect(sablonSec(excel(["x"]), [a], "a.xlsx")).toEqual({ neden: "Hiçbir şablona uymuyor" });
    expect(sablonSec(b, [], "a.xlsx")).toEqual({ neden: "Henüz şablon tanımlanmamış" });
  });
  it("eksik şablon kaydedilemez; her hedefin alanları tekildir", () => {
    expect(sablonEksikleri(T({ alanlar: { tur: { yer: "sabit", deger: "RAPOR" } } }))).toEqual(["Belgeden okunan hiçbir alan seçilmedi", "Kişiyi bulmak için TC kimlik no ya da sicil no gerekli"]);
    expect(sablonEksikleri({ ...raporFormu, tanima: [] })).toEqual(["Belgeyi tanıtan en az bir yazı girin (ör. belgenin başlığı)"]);
    for (const h of BELGE_HEDEFLERI) { expect(new Set(h.alanlar.map((a) => a.alan)).size, h.kod).toBe(h.alanlar.length); for (const a of Object.keys(h.basliklar ?? {})) expect(h.alanlar.some((x) => x.alan === a), `${h.kod}.${a}`).toBe(true); }
    expect(adUyar("*.PDF", "İzin.pdf")).toBe(true);
    expect(belgeSatirlari(excel(["a", null, 3]))[0]!.parcalar.map((p) => p.m)).toEqual(["a", "3"]);
  });
});
