/** Veri Kaynakları: PDF destekli klasör ve Synology NAS (QuickConnect dahil) birim testleri. Gerçek DB ve ağ kullanmaz; veriler UYDURMADIR. */
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PythonHatasi, type Isci } from "../src/cikti/isci.js";
import { cek, kaynakYapisi, nasYeri, type Tanim } from "../src/kaynak/baglayici.js";
import { BELGE_DOSYASI, dosyaKalibi, RAPOR_DOSYASI, SECILEBILIR_DOSYA, TABLO_DOSYASI } from "../src/kaynak/klasor.js";
import { secimDosyasi, secimListesi } from "../src/kaynak/secim.js";

describe("dosyaKalibi ve nasYeri", () => {
  it("hedefe göre doğru dosya uzantısı kalıbını seçer", () => {
    expect(dosyaKalibi(null)).toBe(SECILEBILIR_DOSYA);
    expect(dosyaKalibi("sgk_rapor")).toBe(RAPOR_DOSYASI);
    expect(dosyaKalibi("belge")).toBe(BELGE_DOSYASI);
    expect(dosyaKalibi("excel")).toBe(TABLO_DOSYASI);
    expect(dosyaKalibi("pdks")).toBe(TABLO_DOSYASI);
    expect(dosyaKalibi("zirve")).toBe(TABLO_DOSYASI);

    expect(dosyaKalibi(null).test("rapor.pdf")).toBe(true);
    expect(dosyaKalibi(null).test("liste.xlsx")).toBe(true);
    expect(dosyaKalibi(null).test("belge.docx")).toBe(true);
    expect(dosyaKalibi(null).test("script.exe")).toBe(false);
    expect(dosyaKalibi("excel").test("rapor.pdf")).toBe(false);
  });

  it("Synology yolunda tek PDF dosyasını klasörden ayırır", () => {
    expect(nasYeri("/ortak/raporlar")).toEqual({ klasor: "/ortak/raporlar", tek: null });
    expect(nasYeri("/ortak/raporlar/rapor.pdf")).toEqual({ klasor: "/ortak/raporlar", tek: "rapor.pdf" });
    expect(nasYeri("/ortak/liste.xlsx")).toEqual({ klasor: "/ortak", tek: "liste.xlsx" });
    expect(nasYeri("/")).toEqual({ klasor: "", tek: null });
  });
});

describe("KLASOR kaynağı: PDF içeren klasör", () => {
  let kok = "";
  const yaz = (ad: string, icerik: string | Buffer) => {
    const yol = join(kok, ad);
    writeFileSync(yol, icerik);
    utimesSync(yol, 1_700_000_000, 1_700_000_000);
  };
  beforeAll(() => {
    kok = mkdtempSync(join(tmpdir(), "vk-pdf-"));
    yaz("rapor-1.pdf", "%PDF-1.4 deneme 1");
    yaz("rapor-2.pdf", "%PDF-1.4 deneme 2");
  });
  afterAll(() => {
    if (kok) rmSync(kok, { recursive: true, force: true });
  });

  it("hedef: null iken PDF dosyalarını excel.oku çağırmadan listeler ve izler", async () => {
    const cagrilar: string[] = [];
    const sahteIsci = {
      cagir: async (yontem: string) => { cagrilar.push(yontem); throw new Error(`Beklenmeyen çağrı: ${yontem}`); },
      durdur: () => undefined,
    } as unknown as Isci;

    const tanim: Tanim = { tur: "KLASOR", hedef: null, klasor: kok, desen: "*", ayar: { baslikSatiri: 1, gizliSutunlar: [], dosyalar: null } };
    const yapi = await kaynakYapisi(tanim, null, sahteIsci);
    expect(yapi.dosyalar.map((d) => d.ad).sort()).toEqual(["rapor-1.pdf", "rapor-2.pdf"]);
    expect(yapi.sayfalar).toEqual([]);
    expect(yapi.sutunlar).toEqual([]);

    const sonuc = await cek(tanim, null, sahteIsci);
    expect(sonuc).toMatchObject({ bos: expect.stringContaining("2 dosya izleniyor") });
    expect(cagrilar).toEqual([]);
  });
});

describe("SYNOLOGY_DSM kaynağı: PDF klasörü ve tek dosya", () => {
  const eskiMs = 1_700_000_000;
  const pdfIcerik = Buffer.from("%PDF-1.4 synology deneme");
  const nasTanim = (hedef: Tanim["hedef"], yol: string, desen = "*"): Tanim => ({
    tur: "SYNOLOGY_DSM",
    hedef,
    klasor: null,
    desen: "*",
    ayar: { url: "sirketnas", kullanici: "okuyucu", yol, desen, sslYoksay: false, sayfa: null, baslikSatiri: 1 },
  });

  function mockIsci(dosyalar: Array<{ ad: string; yol: string; klasor: boolean; boyut: number; mtime: number }>, opts?: { okuHata?: Error; okuSonuc?: unknown }) {
    const cagrilar: Array<{ yontem: string; parametre: Record<string, unknown> }> = [];
    const isci = {
      cagir: async (yontem: string, parametre: Record<string, unknown>) => {
        cagrilar.push({ yontem, parametre });
        if (yontem === "synology.klasorler") return dosyalar;
        if (yontem === "synology.oku") {
          if (opts?.okuHata) throw opts.okuHata;
          return opts?.okuSonuc;
        }
        if (yontem === "synology.indir") return { dosyaB64: pdfIcerik.toString("base64") };
        throw new Error(`Beklenmeyen çağrı: ${yontem}`);
      },
      durdur: () => undefined,
    } as unknown as Isci;
    return { isci, cagrilar };
  }

  const yalnizPdf = [
    { ad: "rapor.pdf", yol: "/ortak/raporlar/rapor.pdf", klasor: false, boyut: pdfIcerik.length, mtime: eskiMs },
    { ad: "Alt", yol: "/ortak/raporlar/Alt", klasor: true, boyut: 0, mtime: eskiMs },
  ];

  it("hedef: null + PDF klasörü synology.oku çağırmadan bağlanır", async () => {
    const { isci, cagrilar } = mockIsci(yalnizPdf);
    const sonuc = await cek(nasTanim(null, "/ortak/raporlar"), "parola", isci);
    expect(sonuc).toEqual({ bos: "Synology klasörüne bağlandı, 1 dosya görünüyor (rapor.pdf)" });
    expect(cagrilar.map((c) => c.yontem)).toEqual(["synology.klasorler"]);
  });

  it("hedef: sgk_rapor + PDF klasörü dosya sayısını döndürür", async () => {
    const { isci, cagrilar } = mockIsci(yalnizPdf);
    const sonuc = await cek(nasTanim("sgk_rapor", "/ortak/raporlar"), "parola", isci);
    expect(sonuc).toEqual({ bos: "Synology klasörüne bağlandı, 1 PDF/resim dosyası görünüyor (okuma motor tarafından yapılır)" });
    expect(cagrilar.map((c) => c.yontem)).toEqual(["synology.klasorler"]);
  });

  it("hedef: belge + PDF ve Excel karışık klasör belge sayısını döndürür", async () => {
    const karisik = [
      ...yalnizPdf,
      { ad: "liste.xlsx", yol: "/ortak/raporlar/liste.xlsx", klasor: false, boyut: 100, mtime: eskiMs + 10 },
      { ad: "not.exe", yol: "/ortak/raporlar/not.exe", klasor: false, boyut: 10, mtime: eskiMs + 20 },
    ];
    const { isci, cagrilar } = mockIsci(karisik);
    const sonuc = await cek(nasTanim("belge", "/ortak/raporlar"), "parola", isci);
    expect(sonuc).toEqual({ bos: "Synology klasörüne bağlandı, 2 belge görünüyor (okuma motor tarafından yapılır)" });
    expect(cagrilar.map((c) => c.yontem)).toEqual(["synology.klasorler"]);
  });

  it("hedef: excel + yalnız PDF klasöründe yararlı açıklama mesajı döner", async () => {
    const { isci } = mockIsci(yalnizPdf, { okuHata: new PythonHatasi("FileNotFoundError", "dosya yok") });
    const sonuc = await cek(nasTanim("excel", "/ortak/raporlar"), "parola", isci);
    expect(sonuc).toEqual({ bos: "Synology klasörüne bağlandı, henüz uygun Excel/CSV dosyası yok (PDF için 'Açılacağı ekran'ı Genel, Belge Okuyucu veya SGK Raporlu Günler seçin)" });
  });

  it("hedef: null + en yeni dosya Excel ise synology.oku ile tabloyu okur", async () => {
    const liste = [
      { ad: "eski.pdf", yol: "/ortak/raporlar/eski.pdf", klasor: false, boyut: 10, mtime: eskiMs },
      { ad: "yeni.xlsx", yol: "/ortak/raporlar/yeni.xlsx", klasor: false, boyut: 20, mtime: eskiMs + 60 },
    ];
    const { isci, cagrilar } = mockIsci(liste, {
      okuSonuc: { sutunlar: ["Sicil", "Ad"], satirlar: [{ Sicil: "001", Ad: "Personel A" }], toplamSatir: 1, bilgi: "yeni.xlsx" },
    });
    const sonuc = await cek(nasTanim(null, "/ortak/raporlar"), "parola", isci);
    expect(sonuc).toMatchObject({ sutunlar: ["Sicil", "Ad"], satirlar: [["001", "Personel A"]], toplam: 1, bilgi: "yeni.xlsx" });
    expect(cagrilar.map((c) => c.yontem)).toEqual(["synology.klasorler", "synology.oku"]);
  });

  it("secimListesi ve secimDosyasi PDF klasörü ve tek PDF yoluyla çalışır", async () => {
    const { isci } = mockIsci(yalnizPdf);
    const klasorKaynak = { tanim: nasTanim(null, "/ortak/raporlar"), gizli: "parola", altKlasor: true };
    const liste = await secimListesi(klasorKaynak, [], ["pdf"], isci);
    expect(liste.klasorler).toEqual(["Alt"]);
    expect(liste.dosyalar.map((d) => d.ad)).toEqual(["rapor.pdf"]);

    const tekKaynak = { tanim: nasTanim(null, "/ortak/raporlar/rapor.pdf"), gizli: "parola", altKlasor: true };
    const tekListe = await secimListesi(tekKaynak, [], ["pdf"], isci);
    expect(tekListe.klasorler).toEqual([]);
    expect(tekListe.dosyalar.map((d) => d.ad)).toEqual(["rapor.pdf"]);

    const indirilen = await secimDosyasi(tekKaynak, ["rapor.pdf"], ["pdf"], isci);
    expect(indirilen.ad).toBe("rapor.pdf");
    expect(indirilen.icerik.equals(pdfIcerik)).toBe(true);
  });
});
