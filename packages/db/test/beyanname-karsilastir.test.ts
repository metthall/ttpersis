import { describe, expect, it } from "vitest";
import { aphbXml } from "../src/aphb-xml.js";
import { beyanKarsilastir, beyanXmlOku, xmlMetni } from "../src/beyanname-karsilastir.js";
import type { AphbVerisi, Sigortali } from "../src/tipler.js";

// Uydurma kişiler ve sicil
const g = (sira: number, ek: Partial<Sigortali> = {}): Sigortali => ({
  sira, personelId: sira, anahtar: String(sira), sigortaliSicil: null, tckno: `1000000000${sira}`, ad: "PERSONEL", soyad: "ABC"[sira - 1] ?? "Ğ & Ş",
  pek: "40000.00", primIkramiye: "0.00", gun: 30, girisGun: null, cikisGun: null, eksikGunSayisi: 0, eksikGunNedeni: null, istenCikisNedeni: null, meslekKod: "5223.08", ...ek,
});
const veri = (sigortalilar: Sigortali[], sira = "0001234"): AphbVerisi => ({
  firmaId: 1, yil: 2026, ay: 11, durum: "KİLİTLİ", unvan: "ÖRNEK AŞ", adres: "", vergiNo: "1234567890", uyarilar: [],
  subeler: [{ subeId: 1, subeKod: "01", subeAd: "Merkez", isyeri: { sicil: `247710101${sira}03412`.padEnd(21, "0"), kontrolNo: 1, araciNo: 0 }, uyarilar: [],
    bildirgeler: [{ belgeTuru: 1, kanun: "05510", sigortalilar, toplamPek: "0", toplamGun: 0 }] }],
});
const oku = (v: AphbVerisi) => beyanXmlOku("a.xml", aphbXml(v, 1));

describe("beyanname karşılaştırma", () => {
  it("kendi ürettiğimiz dosya bordroyla birebir aynıdır", () => {
    const v = veri([g(1), g(2, { primIkramiye: "1500.50", girisGun: "0511" }), g(4, { gun: 25, eksikGunSayisi: 5, eksikGunNedeni: "01" })]);
    const s = beyanKarsilastir([v], [oku(v)]);
    expect(s).toMatchObject({ ayni: 3, satirlar: [], uyarilar: [], bordro: { kisi: 3, gun: 85, pek: "120000.00" } });
    expect(s.dosya).toEqual(s.bordro);
  });
  it("fark alan alan, eksik kişi iki yönde gösterilir", () => {
    const s = beyanKarsilastir([veri([g(1), g(2)])], [oku(veri([g(1, { pek: "39999.99", gun: 29 }), g(3)]))]);
    expect(s.ayni).toBe(0);
    expect(s.satirlar.map((x) => [x.ad, x.durum])).toEqual([["PERSONEL A", "FARKLI"], ["PERSONEL B", "YALNIZ BORDRO"], ["PERSONEL C", "YALNIZ DOSYA"]]);
    expect(s.satirlar[0]!.farklar.map((f) => [f.alan, f.bordro, f.dosya])).toEqual([["gun", "30", "29"], ["pek", "40000.00", "39999.99"]]);
  });
  it("çift bordroda satırlar çapraz eşleşmez", () => {
    const iki = [g(1, { gun: 10, pek: "10000.00" }), g(2, { tckno: "10000000001", soyad: "A", gun: 20, pek: "20000.00" })];
    const ters = [{ ...iki[1]!, sira: 1 }, { ...iki[0]!, sira: 2 }];
    expect(beyanKarsilastir([veri(iki)], [oku(veri(ters))])).toMatchObject({ ayni: 2, satirlar: [] });
  });
  it("başka dönemin dosyası karşılaştırılmaz, dosyası verilmeyen şube sayılmaz", () => {
    const v = veri([g(1)]);
    const d = beyanKarsilastir([v], [{ ...oku(v), ay: 10 }]);
    expect(d.uyarilar[0]).toContain("karşılaştırılmadı");
    const b = beyanKarsilastir([v], [oku(veri([g(2)], "0009999"))]);
    expect(b.bordro.kisi).toBe(0);
    expect(b.satirlar.map((x) => x.durum)).toEqual(["YALNIZ DOSYA"]);
  });
  it("MuhSGK satırı ve ISO-8859-9 okunur", () => {
    const xml = `<?xml version="1.0" encoding="ISO-8859-9"?><beyanname kodVer="MUHSGK_22"><genel><idari><donem><tip>aylik</tip><yil>2026</yil><ay>11</ay></donem></idari></genel>
      <ozel><sgkCalisanBilgisi><belgeTuru>01</belgeTuru><kanun>5510</kanun><isyeriSiraNo>1234</isyeriSiraNo><isyeriIlKod>034</isyeriIlKod><tckno>10000000001</tckno><ad>PERSONEL</ad><soyad>A\u00DE</soyad>
      <gun>30</gun><hakEdilenUcret>38500,00</hakEdilenUcret><primIkramiye>1500.00</primIkramiye><meslekKod>5223.08</meslekKod></sgkCalisanBilgisi></ozel></beyanname>`;
    const d = beyanXmlOku("m.xml", xmlMetni(Uint8Array.from(xml, (c) => c.charCodeAt(0))));
    expect(d.satirlar[0]!.soyad).toBe("AŞ");
    expect(beyanKarsilastir([veri([g(1, { primIkramiye: "1500.00" })])], [d])).toMatchObject({ ayni: 1, satirlar: [] });
  });
  it("tanınmayan dosya reddedilir", () => {
    expect(() => beyanXmlOku("x.xml", "<html/>")).toThrow("değil");
  });
  it("binlik mi ondalık mı belli olmayan tutar tahmin edilmez, dosya reddedilir", () => {
    const v = veri([g(1)]), xml = aphbXml(v, 1);
    expect(() => beyanXmlOku("a.xml", xml.replaceAll("40000.00", "40.000"))).toThrow("Tutar okunamadı: 40.000");
  });
});
