/**
 * Boş Excel şablonları (sunucu): PDKS aktarım şablonu (`AYLIK` / `LISTE`) ve Lokasyon Eşleştirme şablonu.
 * Masaüstündeki `apps/desktop/src/main/pdks.ts` ve `lokasyon.ts` içindeki üreticilerle aynı sütun ve açıklamalar (kopya; biri değişirse öbürü de güncellenmeli).
 * Dosya içeriğinde kişisel veri yok; lokasyon şablonu yalnız kullanıcının erişebildiği firmaların lokasyon kodlarını içerir.
 */
import { GUN_KODLARI } from "@bordro/db/puantaj-hesap";
import type { PdksBicim, PrimListeTuru } from "@bordro/db/tipler";
import ExcelJS from "exceljs";

export async function pdksSablonExcel(bicim: PdksBicim): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const dolgu = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

  if (bicim === "AYLIK") {
    const ws = wb.addWorksheet("Puantaj", { views: [{ state: "frozen", xSplit: 5, ySplit: 1 }] });
    const sutunlar: Array<Partial<ExcelJS.Column>> = [
      { header: "Sicil No *", width: 14, style: { numFmt: "@" } },
      { header: "Lokasyon Kodu *", width: 16, style: { numFmt: "@" } },
      { header: "Lokasyon Adı", width: 22, style: { numFmt: "@" } },
      { header: "Görevi", width: 18, style: { numFmt: "@" } },
      { header: "Adı-Soyadı", width: 26, style: { numFmt: "@" } },
    ];
    for (let g = 1; g <= 31; g++) {
      sutunlar.push(
        { header: `GİRİŞ${g}`, width: 10, style: { numFmt: "@" } },
        { header: `ÇIKIŞ${g}`, width: 10, style: { numFmt: "@" } },
        { header: `LOKASYON KODU${g}`, width: 16, style: { numFmt: "@" } },
        { header: `MAĞAZA${g}`, width: 18, style: { numFmt: "@" } },
        { header: `TARİH${g}`, width: 13, style: { numFmt: "dd.mm.yyyy" } },
      );
    }
    ws.columns = sutunlar;
    const baslik = ws.getRow(1);
    baslik.font = { bold: true };
    baslik.getCell(1).fill = dolgu("FFFDE68A");
    baslik.getCell(2).fill = dolgu("FFFDE68A");
    for (let i = 3; i <= 5; i++) baslik.getCell(i).fill = dolgu("FFE5E7EB");
    for (let g = 1; g <= 31; g++) {
      const bas = 6 + (g - 1) * 5;
      const renk = g === 1 ? ["FFFDE68A", "FFFDE68A", "FFFDE68A", "FFE5E7EB", "FFFDE68A"] : g % 2 === 0
        ? ["FFF3F4F6", "FFF3F4F6", "FFF3F4F6", "FFF3F4F6", "FFF3F4F6"]
        : ["FFE5E7EB", "FFE5E7EB", "FFE5E7EB", "FFE5E7EB", "FFE5E7EB"];
      for (let k = 0; k < 5; k++) baslik.getCell(bas + k).fill = dolgu(renk[k]!);
    }

    const aciklama = wb.addWorksheet("Açıklama");
    aciklama.columns = [
      { header: "Alan / Başlık", width: 28 },
      { header: "Zorunlu", width: 16 },
      { header: "Biçim", width: 20 },
      { header: "Açıklama", width: 76 },
    ];
    aciklama.getRow(1).font = { bold: true };
    const satirlar = [
      ["Sicil No *", "Zorunlu", "Metin", "PDKS / personel sicil numarası"],
      ["Lokasyon Kodu *", "Zorunlu", "Metin", "Ortak lokasyon kataloğundaki tekil kod (ör. KT10, CK84). Günlük LOKASYON KODU boşsa kullanılır"],
      ["Lokasyon Adı", "", "Metin", "Opsiyonel açıklama/ad; eşleştirme mutlaka Lokasyon Kodu üzerinden yapılır"],
      ["Görevi", "", "Metin", "Personel görevi / unvanı"],
      ["Adı-Soyadı", "", "Metin", "Otomatik eşleştirme ve kontrol için"],
      ["GİRİŞ1..GİRİŞ31", "Zorunlu", "SS:DD veya kod", "Giriş saati (ör. 09:00), izin kodu (Hİ, Yİ, R...) veya '?' (basım yok)"],
      ["ÇIKIŞ1..ÇIKIŞ31", "Zorunlu", "SS:DD veya kod", "Çıkış saati (ör. 18:30), izin kodu veya '?' (basım yok)"],
      ["LOKASYON KODU1..31", "Koşullu", "Metin", "O gün çalışılan yerin tekil lokasyon kodu (SGK işyeri olmayan çadır/garaj dahil)"],
      ["MAĞAZA1..MAĞAZA31", "", "Metin", "Opsiyonel mağaza / lokasyon adı"],
      ["TARİH1..TARİH31", "Zorunlu", "GG.AA.YYYY", "Gün sütunu yoksa aktarım ekranında 'Sabit değer' ile YYYY-AA dönem seçilebilir"],
    ];
    for (const s of satirlar) aciklama.addRow(s);
    aciklama.addRow([]);
    aciklama.addRow(["Gün Kodları", "Anlamı", "", "Not"]);
    aciklama.lastRow!.font = { bold: true };
    for (const [kod, ad] of Object.entries(GUN_KODLARI)) aciklama.addRow([kod, ad, "", ""]);
    aciklama.addRow(["?", "Basım yok (boş bırakılır)", "", "Saat yerine SS:DD (ör. 09:30) veya yukarıdaki kodlardan biri yazılır"]);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  const ws = wb.addWorksheet("Passgage", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Tarih *", width: 14, style: { numFmt: "dd.mm.yyyy" } },
    { header: "Sicil No *", width: 14, style: { numFmt: "@" } },
    { header: "Lokasyon Kodu *", width: 16, style: { numFmt: "@" } },
    { header: "Lokasyon Adı", width: 22, style: { numFmt: "@" } },
    { header: "Ad Soyad", width: 26, style: { numFmt: "@" } },
    { header: "Görevi", width: 18, style: { numFmt: "@" } },
    { header: "Giriş Saati", width: 14, style: { numFmt: "@" } },
    { header: "Çıkış Saati", width: 14, style: { numFmt: "@" } },
    { header: "İzin Türü", width: 14, style: { numFmt: "@" } },
    { header: "İzin Tipi", width: 20, style: { numFmt: "@" } },
    { header: "Vardiya", width: 18, style: { numFmt: "@" } },
  ];
  const baslik = ws.getRow(1);
  baslik.font = { bold: true };
  const renkler = ["FFFDE68A", "FFFDE68A", "FFFDE68A", "FFE5E7EB", "FFE5E7EB", "FFE5E7EB", "FFFEF3C7", "FFFEF3C7", "FFE5E7EB", "FFE5E7EB", "FFE5E7EB"];
  renkler.forEach((argb, i) => { baslik.getCell(i + 1).fill = dolgu(argb); });

  const aciklama = wb.addWorksheet("Açıklama");
  aciklama.columns = [
    { header: "Alan / Başlık", width: 24 },
    { header: "Zorunlu", width: 18 },
    { header: "Biçim", width: 20 },
    { header: "Açıklama", width: 76 },
  ];
  aciklama.getRow(1).font = { bold: true };
  const satirlar = [
    ["Tarih *", "Zorunlu", "GG.AA.YYYY", "Çalışma veya izin günü tarihi"],
    ["Sicil No *", "Zorunlu", "Metin", "Passgage / personel sicil numarası"],
    ["Lokasyon Kodu *", "Zorunlu", "Metin", "Ortak lokasyon kataloğundaki tekil kod (ör. KT10, CK84) — eşleştirme bu kodla yapılır"],
    ["Lokasyon Adı", "", "Metin", "Opsiyonel açıklama/ad (bilgilendirme amaçlı)"],
    ["Ad Soyad", "", "Metin", "Otomatik eşleştirme ve kontrol için"],
    ["Görevi", "", "Metin", "Personel görevi / unvanı"],
    ["Giriş Saati", "Koşullu", "SS:DD", "Giriş, Çıkış, İzin Türü veya İzin Tipi sütunlarından en az biri dolu olmalı"],
    ["Çıkış Saati", "Koşullu", "SS:DD", "Aynı kişi-gün birden çok satırda ise en erken giriş ve en geç çıkış birleştirilir"],
    ["İzin Türü", "Koşullu", "Gün kodu", "Hazır kısa kod (Hİ, Yİ, R, Aİ, Gİ, Üİ...)"],
    ["İzin Tipi", "Koşullu", "Metin", "Passgage ham izin adı (Hafta Tatili, Yıllık İzin, Rapor... otomatik koda çevrilir)"],
    ["Vardiya", "", "Metin", "Ham Passgage raporunda 'Hafta Tatili' altındaki Rapor / Günlük İzin ayrımı için kullanılır"],
  ];
  for (const s of satirlar) aciklama.addRow(s);
  aciklama.addRow([]);
  aciklama.addRow(["Gün Kodları", "Anlamı", "", "Not"]);
  aciklama.lastRow!.font = { bold: true };
  for (const [kod, ad] of Object.entries(GUN_KODLARI)) aciklama.addRow([kod, ad, "", ""]);
  aciklama.addRow(["?", "Basım yok", "", "Aynı kişi-gün birden çok satırda gelirse otomatik birleştirilir"]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function lokasyonEslesmeSablonExcel(katalogTum: Array<{ kod: string; ad: string; firmaKod: string; aktif: number }>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const dolgu = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

  const ws = wb.addWorksheet("Eşleştirme", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Kod *", width: 16, style: { numFmt: "@" } },
    { header: "Lokasyon İsmi *", width: 38, style: { numFmt: "@" } },
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).getCell(1).fill = dolgu("FFFDE68A");
  ws.getRow(1).getCell(2).fill = dolgu("FFFDE68A");

  const katalog = katalogTum.filter((l) => l.aktif === 1);
  for (const l of katalog) ws.addRow([l.kod, ""]);

  const aciklama = wb.addWorksheet("Açıklama");
  aciklama.columns = [
    { header: "Bilgi / Kod", width: 22 },
    { header: "Ortak Lokasyon Adı", width: 36 },
    { header: "Bağlı Firma / Not", width: 36 },
  ];
  aciklama.getRow(1).font = { bold: true };
  aciklama.addRow(["Sütun A: Kod *", "Ortak lokasyon kataloğundaki tekil kod", "Değiştirmeyin (ör. KT10, CK84)"]);
  aciklama.addRow(["Sütun B: Lokasyon İsmi *", "Harici kaynaktaki (Korgün/Puantaj/Zirve/İSG/Finans) isim", "Boş bırakılan satırlar aktarımda atlanır"]);
  aciklama.addRow([]);
  aciklama.addRow(["Kod", "Ortak Ad", "Firma"]).font = { bold: true };
  for (const l of katalog) aciklama.addRow([l.kod, l.ad, l.firmaKod]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export interface PrimSablonVerisi { magazalar: Array<{ kod: string; ad: string }>; saticilar: Array<{ sicil: string; ad: string; magaza: string }> }
/** Prim yükleme şablonu: Mağaza Kotası, Kişisel Kota, Online Paket sayfaları. Bilinen mağaza ve satıcılar yazılı gelir, tutarlar boştur; boş bırakılan satır ve sayfa yok sayılır (okuyan: python/isci/prim.py). */
export async function primSablonExcel(v: PrimSablonVerisi, tur?: PrimListeTuru): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sayfa = (ad: string, sutunlar: Array<[string, number, string?]>, satirlar: string[][]) => {
    const ws = wb.addWorksheet(ad, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = sutunlar.map(([header, width, numFmt]) => ({ header, width, style: { numFmt: numFmt ?? "@" } }));
    ws.getRow(1).font = { bold: true };
    sutunlar.forEach(([h], i) => { ws.getRow(1).getCell(i + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: h.endsWith("Kota") || h === "Çıkış Ürün Adedi" || h === "Kusurlu Sipariş" ? "FFFDE68A" : "FFE5E7EB" } }; });
    for (const s of satirlar) ws.addRow(s);
  };
  if (!tur || tur === "magaza") sayfa("Mağaza Kotası", [["Kod", 12], ["Mağaza", 32], ["Kota", 16, "#,##0"]], v.magazalar.map((m) => [m.kod, m.ad]));
  if (!tur || tur === "kisisel") sayfa("Kişisel Kota", [["Sicil No", 12], ["Ad Soyad", 28], ["Mağaza", 32], ["Kişisel Kota", 16, "#,##0"]], v.saticilar.map((k) => [k.sicil, k.ad, k.magaza]));
  if (!tur || tur === "online") sayfa("Online Paket", [["Mağaza", 32], ["Sicil", 12], ["Kullanıcı", 28], ["Çıkış Ürün Adedi", 18, "0"], ["Kusurlu Sipariş", 16, "0"]], []);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
