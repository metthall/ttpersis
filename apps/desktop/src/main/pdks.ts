/**
 * Puantaj: PDKS / puantaj Excel'ini Python okur (yalnız bellekte tutulur; kişisel veri), eşleştirme ve yazma
 * `packages/db/src/puantaj.ts`. Boş Excel şablonları (`AYLIK` / `LISTE`) burada üretilir.
 */
import { writeFileSync } from "node:fs";
import {
  GUN_KODLARI, eksikGunMutabakati, eksikGunOnayGeriAl, eksikGunOnayla, bekleyenKadroOnerileri, kadroOneriKararVer, normKadroAta, normKadroOzeti, pdksAktarimSil, pdksAktarimlar, pdksEslestir, pdksKadroTasi, pdksOnizle, pdksSablonKaydet, pdksSablonListe,
  pdksSablonSil, pdksUygula, puantajAyi, puantajDonemleri, puantajDuzelt, puantajDuzeltmeSil, puantajKirpmaKarar,
  puantajKurallariKaydet, type Veritabani,
} from "@bordro/db";
import type { PdksBicim, PdksExcelDosyaOzeti, PdksVeri } from "@bordro/db/tipler";
import { BrowserWindow, dialog } from "electron";
import log from "electron-log/main";
import ExcelJS from "exceljs";
import type { Api } from "../shared/api";
import type { PythonIsci } from "./python";

/** "Tüm firmalar" aktarımı yalnız sunucu sürümündedir (rpc/pdks-dagitim.ts). */
const FIRMA_SEC = "Masaüstü sürümünde puantaj aktarımı için üst çubuktan firma seçin.";

type Kanallar = Extract<keyof Api, `pdks:${string}` | `puantaj:${string}` | `eksikGun:${string}`>;
type Isleyiciler = {
  [K in Kanallar]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<Awaited<R>> : never;
};

/** Boş PDKS aktarım şablonu (Aylık Puantaj veya Passgage Dökümü). */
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

export function pdksIsleyicileri(vt: () => Veritabani, python: PythonIsci, yedek: () => Promise<string>): Isleyiciler {
  /** Okunan sayfalar (anahtar: yol + sayfa + biçim + başlık satırı + lokasyon kaynağı); son 3'ü tutulur. */
  const veriler = new Map<string, { veri: PdksVeri; lokasyonKaynakId: number | null }>();
  const veri = (anahtar: string) => {
    const v = veriler.get(anahtar);
    if (!v) throw new Error("Dosya yeniden okunmalı (uygulama yeniden başlatıldı).");
    return v;
  };
  return {
    "pdks:dosyaOku": (yol, sayfa, baslikSatiri, bicim) =>
      python.cagir<PdksExcelDosyaOzeti>("pdks.dosyaOku", {
        yol,
        sayfa: sayfa ?? null,
        baslik_satiri: baslikSatiri ?? null,
        bicim: bicim ?? null,
      }, 300_000),
    "pdks:oku": async (yol, sayfa, secenek) => {
      const v = await python.cagir<PdksVeri>("pdks.oku", {
        yol,
        sayfa: sayfa ?? null,
        bicim: secenek?.bicim ?? null,
        baslik_satiri: secenek?.baslikSatiri ?? null,
        eslesme: secenek?.eslesme ?? null,
      }, 300_000);
      const lokasyonKaynakId = secenek?.lokasyonKaynakId ?? null;
      const anahtar = `${yol}|${v.sayfa ?? ""}|${v.bicim ?? ""}|${secenek?.baslikSatiri ?? ""}|${lokasyonKaynakId ?? ""}`;
      if (v.sayfa) {
        veriler.delete(anahtar);
        veriler.set(anahtar, { veri: v, lokasyonKaynakId });
        while (veriler.size > 3) veriler.delete(veriler.keys().next().value!);
      }
      return { anahtar, dosya: v.dosya, sayfalar: v.sayfalar, sayfa: v.sayfa, bicim: v.bicim, gunSayisi: v.kayitlar.length, uyarilar: v.uyarilar };
    },
    "pdks:sablonBos": async (bicim) => {
      const ops: Electron.SaveDialogOptions = {
        title: bicim === "AYLIK" ? "Aylık Puantaj Şablonu" : "Passgage Dökümü Şablonu",
        defaultPath: bicim === "AYLIK" ? "Aylık Puantaj Şablonu.xlsx" : "Passgage Dökümü Şablonu.xlsx",
        filters: [{ name: "Excel", extensions: ["xlsx"] }],
      };
      const w = BrowserWindow.getFocusedWindow();
      const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
      if (r.canceled || !r.filePath) return null;
      writeFileSync(r.filePath, await pdksSablonExcel(bicim));
      return r.filePath;
    },
    "pdks:eslesmeler": () => pdksSablonListe(vt()),
    "pdks:eslesmeKaydet": (sablon) => pdksSablonKaydet(vt(), sablon),
    "pdks:eslesmeSil": (bicim, ad) => pdksSablonSil(vt(), bicim, ad),
    "pdks:kadroTasi": (firmaId, tasimalar) => pdksKadroTasi(vt(), firmaId, tasimalar),
    "pdks:onizle": (firmaId, anahtar) => {
      if (firmaId === null) throw new Error(FIRMA_SEC);
      const kayit = veri(anahtar);
      return pdksOnizle(vt(), firmaId, kayit.veri, kayit.lokasyonKaynakId);
    },
    "pdks:uygula": async (firmaId, anahtar, eslesme) => {
      if (firmaId === null) throw new Error(FIRMA_SEC);
      const kayit = veri(anahtar);
      const dosya = await yedek();
      log.info("PDKS aktarımı öncesi yedek", dosya);
      return { ...pdksUygula(vt(), firmaId, kayit.veri, eslesme, kayit.lokasyonKaynakId), yedek: dosya };
    },
    "pdks:aktarimlar": (firmaId) => (firmaId === null ? [] : pdksAktarimlar(vt(), firmaId)),
    "pdks:aktarimSil": (id) => pdksAktarimSil(vt(), id),
    "pdks:eslestir": (kisiId, personelId) => pdksEslestir(vt(), kisiId, personelId),
    "puantaj:ay": (firmaId, yil, ay) => puantajAyi(vt(), firmaId, yil, ay),
    "puantaj:donemler": (firmaId) => puantajDonemleri(vt(), firmaId),
    "puantaj:kurallarKaydet": (k) => puantajKurallariKaydet(vt(), k),
    "puantaj:duzelt": (firmaId, d) => puantajDuzelt(vt(), firmaId, d),
    "puantaj:duzeltmeSil": (firmaId, kisiId, tarih) => puantajDuzeltmeSil(vt(), firmaId, kisiId, tarih),
    "puantaj:kirpmaKarar": (firmaId, gunler, karar) => puantajKirpmaKarar(vt(), firmaId, gunler, karar),
    "puantaj:normKadro": (yil, ay) => normKadroOzeti(vt(), yil, ay),
    "puantaj:izinOnerileri": () => [],
    "puantaj:izinKarar": () => { throw new Error("Puantajdan izin aktarımı yalnız sunucu sürümünde kullanılabilir."); },
    "puantaj:kadroOnerileri": () => bekleyenKadroOnerileri(vt()),
    "puantaj:kadroKarar": (kararlar) => kadroOneriKararVer(vt(), kararlar),
    "puantaj:normKadroAta": (yil, ay, ids, lok) => normKadroAta(vt(), yil, ay, ids, lok),
    "eksikGun:ay": (firmaId, yil, ay) => eksikGunMutabakati(vt(), firmaId, yil, ay),
    "eksikGun:onayla": (firmaId, personelId, yil, ay, belge, not) => eksikGunOnayla(vt(), firmaId, personelId, yil, ay, belge, not),
    "eksikGun:geriAl": (personelId, yil, ay) => eksikGunOnayGeriAl(vt(), personelId, yil, ay),
  };
}
