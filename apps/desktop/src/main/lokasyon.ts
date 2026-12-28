/**
 * Ortak Lokasyon Kataloğu, Lokasyon Tipleri/Grupları ve Lokasyon Tanım Eşleştirme (Harici İsim ↔ Kod)
 * IPC işleyicileri ile 2 sütunlu boş Excel şablonu üretimi.
 */
import { writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import {
  lokasyonEslesmeHucreKaydet, lokasyonEslesmeTablosu, lokasyonEslesmeTopluKaydet,
  lokasyonGrupKaydet, lokasyonGrupListe, lokasyonGrupSil, lokasyonGrupUyeleriKaydet,
  lokasyonKatalogu, lokasyonKaynakKaydet, lokasyonKaynakListe, lokasyonKaynakSil,
  lokasyonKodAnahtari, lokasyonKodHaritasi, lokasyonTipKaydet, lokasyonTipListe, lokasyonTipSil,
  type Veritabani,
} from "@bordro/db";
import { sade } from "@bordro/db/ice-alanlar";
import type { IceKaynak, LokasyonEslesmeExcelOnizleme } from "@bordro/db/tipler";
import { BrowserWindow, dialog } from "electron";
import ExcelJS from "exceljs";
import type { Api } from "../shared/api";
import type { PythonIsci } from "./python";

type Kanallar = Extract<keyof Api, `lokasyon:${string}`>;
type Isleyiciler = {
  [K in Kanallar]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<Awaited<R>> : never;
};

/** 2 sütunlu (Kod, Lokasyon İsmi) Lokasyon Eşleştirme Excel şablonu. */
export async function lokasyonEslesmeSablonExcel(vt: Veritabani): Promise<Buffer> {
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

  const katalog = lokasyonKatalogu(vt).filter((l) => l.aktif === 1);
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

function sutunIndeksiBul(basliklar: string[], adaylar: string[], varsayilan: number): number {
  const norm = basliklar.map((b) => sade(b));
  for (const a of adaylar) {
    const i = norm.findIndex((b) => b === a);
    if (i >= 0) return i;
  }
  return varsayilan < basliklar.length ? varsayilan : -1;
}

export function lokasyonIsleyicileri(vt: () => Veritabani, python: PythonIsci): Isleyiciler {
  return {
    "lokasyon:katalog": () => lokasyonKatalogu(vt()),
    "lokasyon:tipListe": () => lokasyonTipListe(vt()),
    "lokasyon:tipKaydet": (girdi, id) => lokasyonTipKaydet(vt(), girdi, id),
    "lokasyon:tipSil": (id) => lokasyonTipSil(vt(), id),
    "lokasyon:grupListe": (tipId) => lokasyonGrupListe(vt(), tipId),
    "lokasyon:grupKaydet": (girdi, id) => lokasyonGrupKaydet(vt(), girdi, id),
    "lokasyon:grupSil": (id) => lokasyonGrupSil(vt(), id),
    "lokasyon:grupUyeleri": (grupId, lokasyonIdler) => lokasyonGrupUyeleriKaydet(vt(), grupId, lokasyonIdler),
    "lokasyon:kaynakListe": () => lokasyonKaynakListe(vt()),
    "lokasyon:kaynakKaydet": (ad, id) => lokasyonKaynakKaydet(vt(), ad, id),
    "lokasyon:kaynakSil": (id) => lokasyonKaynakSil(vt(), id),
    "lokasyon:eslesmeTablo": () => lokasyonEslesmeTablosu(vt()),
    "lokasyon:eslesmeHucreKaydet": (kaynakId, lokasyonId, hariciAd) => lokasyonEslesmeHucreKaydet(vt(), kaynakId, lokasyonId, hariciAd),
    "lokasyon:eslesmeSablon": async () => {
      const ops: Electron.SaveDialogOptions = {
        title: "Lokasyon Eşleştirme Şablonu",
        defaultPath: "Lokasyon Eşleştirme Şablonu.xlsx",
        filters: [{ name: "Excel", extensions: ["xlsx"] }],
      };
      const w = BrowserWindow.getFocusedWindow();
      const r = w ? await dialog.showSaveDialog(w, ops) : await dialog.showSaveDialog(ops);
      if (r.canceled || !r.filePath) return null;
      writeFileSync(r.filePath, await lokasyonEslesmeSablonExcel(vt()));
      return r.filePath;
    },
    "lokasyon:eslesmeExcelOku": async (yol): Promise<LokasyonEslesmeExcelOnizleme> => {
      const k = await python.cagir<IceKaynak>("excel.oku", { yol, sayfa: null, baslik_satiri: 1 }, 120_000);
      if (k.basliklar.length < 2) {
        throw new Error("Excel dosyasında en az 2 sütun olmalı: 'Kod' ve 'Lokasyon İsmi'.");
      }
      const kodIdx = sutunIndeksiBul(
        k.basliklar,
        ["kod", "lokasyon kodu", "lokasyon kod", "magaza kodu", "sube kodu"],
        0,
      );
      const adIdx = sutunIndeksiBul(
        k.basliklar,
        ["lokasyon ismi", "lokasyon adi", "lokasyon", "magaza adi", "isim", "ad", "harici ad"],
        kodIdx === 0 ? 1 : 0,
      );
      if (kodIdx < 0 || adIdx < 0 || kodIdx === adIdx) {
        throw new Error("Dosyada 'Kod' ve 'Lokasyon İsmi' sütunları belirlenemedi.");
      }

      const kodHarita = lokasyonKodHaritasi(vt());
      const eslesen: LokasyonEslesmeExcelOnizleme["eslesen"] = [];
      const bulunamayanSet = new Set<string>();
      const adKullanim = new Map<string, Set<string>>();
      let atlananBos = 0;

      for (const s of k.satirlar) {
        const kod = s.h[kodIdx] == null ? "" : String(s.h[kodIdx]).trim();
        const hariciAd = s.h[adIdx] == null ? "" : String(s.h[adIdx]).trim();
        if (!kod || !hariciAd) {
          atlananBos++;
          continue;
        }
        const lok = kodHarita.get(lokasyonKodAnahtari(kod));
        if (!lok) {
          bulunamayanSet.add(kod);
          continue;
        }
        const na = sade(hariciAd);
        if (na) {
          const set = adKullanim.get(na) ?? new Set<string>();
          set.add(lok.kod);
          adKullanim.set(na, set);
        }
        eslesen.push({ kod: lok.kod, ortakAd: lok.ad, hariciAd, lokasyonId: lok.id });
      }
      const cakisanAdlar: string[] = [];
      for (const [na, kodlar] of adKullanim) {
        if (kodlar.size > 1) cakisanAdlar.push(`${na} (${[...kodlar].join(", ")})`);
      }
      const dosya = basename(yol);
      const onerilenAd = dosya.slice(0, dosya.length - extname(dosya).length).replace(/[_-]+/g, " ").trim() || "Yeni Kaynak";
      return {
        dosya,
        onerilenAd,
        toplamSatir: k.satirlar.length,
        eslesen,
        atlananBos,
        bulunamayanKodlar: [...bulunamayanSet].sort((a, b) => a.localeCompare(b, "tr")),
        cakisanAdlar,
      };
    },
    "lokasyon:eslesmeTopluKaydet": (kaynakAdVeyaId, satirlar) => lokasyonEslesmeTopluKaydet(vt(), kaynakAdVeyaId, satirlar),
  };
}
