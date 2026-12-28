/**
 * Excel'den eşleştirmeli içe aktarma: dosyayı Python okur (yalnız bellekte tutulur; kişisel veri), denetim ve yazma
 * `packages/db/src/ice-aktarim.ts`. Boş şablon Excel'i burada üretilir.
 */
import { writeFileSync } from "node:fs";
import { iceDenetle, iceSablonKaydet, iceSablonListe, iceSablonSil, iceUygula, TIP_ADI, turTanimi, type Veritabani } from "@bordro/db";
import type { IceKaynak, IceTur } from "@bordro/db/tipler";
import { BrowserWindow, dialog } from "electron";
import log from "electron-log/main";
import ExcelJS from "exceljs";
import type { Api, IceDosyaOzeti } from "../shared/api";
import type { PythonIsci } from "./python";

type Kanallar = Extract<keyof Api, `ice:${string}`>;
type Isleyiciler = {
  [K in Kanallar]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<Awaited<R>> : never;
};

/** Boş şablon: "Veri" sayfasında başlıklar (zorunlu *), "Açıklama" sayfasında alan bilgileri. */
export async function iceSablonExcel(tur: IceTur): Promise<Buffer> {
  const t = turTanimi(tur);
  const wb = new ExcelJS.Workbook();
  const veri = wb.addWorksheet("Veri", { views: [{ state: "frozen", ySplit: 1 }] });
  veri.columns = t.alanlar.map((a) => ({
    header: a.zorunlu ? `${a.ad} *` : a.ad, width: Math.max(14, a.ad.length + 4),
    // TC, IBAN ve kodlar metin kalsın (baştaki sıfır ve uzun sayı bozulmasın)
    style: ["tc", "iban", "metin", "donem", "oran"].includes(a.tip) ? { numFmt: "@" } : a.tip === "tarih" ? { numFmt: "dd.mm.yyyy" }
      : a.tip === "tutar" ? { numFmt: "#,##0.00" } : {},
  }));
  veri.getRow(1).font = { bold: true };
  t.alanlar.forEach((a, i) => {
    veri.getRow(1).getCell(i + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: a.zorunlu ? "FFFDE68A" : "FFE5E7EB" } };
  });
  const aciklama = wb.addWorksheet("Açıklama");
  aciklama.columns = [{ header: "Alan", width: 32 }, { header: "Zorunlu", width: 26 }, { header: "Tip", width: 30 }, { header: "Kabul edilen değerler / not", width: 70 }];
  aciklama.getRow(1).font = { bold: true };
  for (const a of t.alanlar) {
    aciklama.addRow([
      a.ad, a.zorunlu === true ? "Zorunlu" : a.zorunlu === "yeni" ? "Yeni kayıtta zorunlu" : "", TIP_ADI[a.tip],
      [a.secenekler?.map((s) => s.deger).join(", "), a.aciklama].filter(Boolean).join(" · "),
    ]);
  }
  if (t.enAzBiri) aciklama.addRow([`En az biri doldurulmalı: ${t.enAzBiri.map((x) => t.alanlar.find((a) => a.alan === x)!.ad).join(", ")}`]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function iceIsleyicileri(
  vt: () => Veritabani, python: PythonIsci, yedek: () => Promise<string>,
): Isleyiciler {
  /** Okunan dosyalar (anahtar: yol + sayfa + başlık satırı); son 3'ü tutulur. */
  const kaynaklar = new Map<string, IceKaynak>();
  const kaynak = (anahtar: string) => {
    const k = kaynaklar.get(anahtar);
    if (!k) throw new Error("Excel dosyası yeniden okunmalı (uygulama yeniden başlatıldı).");
    return k;
  };
  return {
    "ice:oku": async (yol, sayfa, baslikSatiri) => {
      const k = await python.cagir<IceKaynak>("excel.oku", { yol, sayfa: sayfa ?? null, baslik_satiri: baslikSatiri ?? 1 }, 300_000);
      const anahtar = `${yol}|${k.sayfa}|${k.baslikSatiri}`;
      kaynaklar.delete(anahtar);
      kaynaklar.set(anahtar, k);
      while (kaynaklar.size > 3) kaynaklar.delete(kaynaklar.keys().next().value!);
      const ornekler = k.basliklar.map((_, i) => {
        const o: string[] = [];
        for (const s of k.satirlar) {
          const h = s.h[i];
          if (h !== null && h !== undefined) o.push(String(h));
          if (o.length === 3) break;
        }
        return o;
      });
      const ozet: IceDosyaOzeti = {
        anahtar, dosya: k.dosya, sayfalar: k.sayfalar, sayfa: k.sayfa, baslikSatiri: k.baslikSatiri, basliklar: k.basliklar,
        ornekler, satirSayisi: k.satirlar.length,
      };
      return ozet;
    },
    "ice:denetle": (firmaId, anahtar, secim) => iceDenetle(vt(), firmaId, kaynak(anahtar), secim),
    "ice:uygula": async (firmaId, anahtar, secim, idler) => {
      const k = kaynak(anahtar);
      const dosya = await yedek();
      log.info(`Excel içe aktarma (${secim.tur}) öncesi yedek`, dosya);
      return { ...iceUygula(vt(), firmaId, k, secim, idler), yedek: dosya };
    },
    "ice:sablonBos": async (tur) => {
      const ops: Electron.SaveDialogOptions = {
        title: "Boş aktarım şablonu", defaultPath: `${turTanimi(tur).ad} aktarım şablonu.xlsx`.replace(/[\\/:*?"<>|]/g, "-"),
        filters: [{ name: "Excel", extensions: ["xlsx"] }],
      };
      const w = BrowserWindow.getFocusedWindow();
      const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
      if (r.canceled || !r.filePath) return null;
      writeFileSync(r.filePath, await iceSablonExcel(tur));
      return r.filePath;
    },
    "ice:kayitliListe": async (firmaId) => {
      const ops: Electron.SaveDialogOptions = {
        title: "Kayıtlı personel listesi", defaultPath: "Kayitli-Personel-Listesi.xlsx",
        filters: [{ name: "Excel", extensions: ["xlsx"] }],
      };
      const w = BrowserWindow.getFocusedWindow();
      const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
      if (r.canceled || !r.filePath) return null;
      const rows = vt().tum<{
        id: number; firma_kod: string; sube_kod: string | null; tc_kimlik_no: string | null; ad: string; soyad: string;
        sicil_no: string | null; satici_kodu: string | null; lokasyon: string; gorev: string | null; departman: string | null;
        ise_giris: string | null; isten_cikis: string | null;
      }>(
        `SELECT p.id, f.kod AS firma_kod, s.kod AS sube_kod, p.tc_kimlik_no, p.ad, p.soyad,
                p.sicil_no, p.satici_kodu, COALESCE(l.kod, l.ad, '') AS lokasyon,
                p.gorev, p.departman, p.ise_giris, p.isten_cikis
           FROM personel p
           JOIN firma f ON f.id = p.firma_id
           LEFT JOIN sube s ON s.id = p.sube_id
           LEFT JOIN lokasyon l ON l.id = p.lokasyon_id
          WHERE (:f IS NULL OR p.firma_id = :f)
          ORDER BY f.kod, s.kod, p.ad, p.soyad, p.ise_giris, p.id`,
        { f: firmaId },
      );
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Personel Listesi", { views: [{ state: "frozen", ySplit: 1 }] });
      ws.columns = [
        { header: "Kart ID", width: 10 },
        { header: "Firma", width: 14, style: { numFmt: "@" } },
        { header: "Şube (SGK işyeri)", width: 18, style: { numFmt: "@" } },
        { header: "TC kimlik no", width: 15, style: { numFmt: "@" } },
        { header: "Ad", width: 18 },
        { header: "Soyad", width: 18 },
        { header: "Sicil no (PDKS)", width: 16, style: { numFmt: "@" } },
        { header: "Satıcı kodu", width: 16, style: { numFmt: "@" } },
        { header: "Çalışma lokasyonu", width: 22, style: { numFmt: "@" } },
        { header: "Görev", width: 22 },
        { header: "Departman", width: 18 },
        { header: "İşe giriş tarihi", width: 14, style: { numFmt: "@" } },
        { header: "İşten çıkış tarihi", width: 14, style: { numFmt: "@" } },
        { header: "Durum", width: 10 },
      ];
      ws.getRow(1).font = { bold: true };
      ws.getRow(1).eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } }; });
      for (const row of rows) {
        ws.addRow([
          row.id, row.firma_kod, row.sube_kod ?? "", row.tc_kimlik_no ?? "", row.ad, row.soyad,
          row.sicil_no ?? "", row.satici_kodu ?? "", row.lokasyon ?? "", row.gorev ?? "", row.departman ?? "",
          row.ise_giris ?? "", row.isten_cikis ?? "", row.isten_cikis ? "ÇIKTI" : "AKTİF",
        ]);
      }
      writeFileSync(r.filePath, Buffer.from(await wb.xlsx.writeBuffer()));
      return r.filePath;
    },
    "ice:eslesmeler": () => iceSablonListe(vt()),
    "ice:eslesmeKaydet": (s) => iceSablonKaydet(vt(), s),
    "ice:eslesmeSil": (tur, ad) => iceSablonSil(vt(), tur, ad),
  };
}
