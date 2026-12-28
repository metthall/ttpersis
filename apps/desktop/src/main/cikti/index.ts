/**
 * Bordro çıktıları: PDF (gizli pencerede HTML -> printToPDF) ve Excel (exceljs).
 * Dosya, kaydetme penceresiyle kullanıcının seçtiği yere yazılır ve varsayılan uygulamayla açılır.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BordroSatiri, Veritabani } from "@bordro/db";
import { BrowserWindow, dialog, shell } from "electron";
import ExcelJS from "exceljs";
import type { BordroCiktiTasarimi } from "../../shared/api";
import { AYLAR, k, kacis, type CiktiVerisi } from "@bordro/db/cikti-ortak";
import { bordroTasarimHtml, ucretPusulalariHtml } from "@bordro/db/cikti-sablon";
import { ciktiVerisi } from "./veri";

export type CiktiTuru = "dokum" | "pusula" | "excel";

const TASARIM_ETIKET: Partial<Record<BordroCiktiTasarimi, string>> = {
  ozet_dikey: "ozet",
  detayli_yatay: "detayli",
  kisi_bordro_dikey: "kisi-bordro",
  nokta_vuruslu: "dotmatrix",
};

/** Chromium ara sıra "UnknownVizError" verebiliyor (gizli pencerede çizici hazır değil); birkaç kez dener. */
export async function pdfUret(html: string, yatay: boolean, altBilgi = ""): Promise<Buffer> {
  let sonHata: unknown;
  for (let deneme = 1; deneme <= 3; deneme++) {
    try {
      return await pdfBas(html, yatay, altBilgi);
    } catch (e) {
      sonHata = e;
      await new Promise((r) => setTimeout(r, 300 * deneme));
    }
  }
  throw new Error(`PDF oluşturulamadı: ${sonHata instanceof Error ? sonHata.message : String(sonHata)}`);
}

async function pdfBas(html: string, yatay: boolean, altBilgi: string): Promise<Buffer> {
  // data: URL ~2 MB ile sınırlı (yüzlerce pusula aşar) → geçici dosyadan yükle
  const klasor = await mkdtemp(join(tmpdir(), "bordro-cikti-"));
  const dosya = join(klasor, "cikti.html");
  await writeFile(dosya, html, "utf-8");
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, offscreen: true } });
  try {
    await w.loadFile(dosya);
    return await w.webContents.printToPDF({
      landscape: yatay, pageSize: "A4", printBackground: true, preferCSSPageSize: true,
      displayHeaderFooter: true, headerTemplate: "<span></span>",
      footerTemplate: `<div style="font-size:7px;width:100%;display:flex;gap:6mm;justify-content:space-between;padding:0 10mm;color:#666">
        <span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${kacis(altBilgi)}</span>
        <span style="white-space:nowrap">Sayfa <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
  } finally {
    w.destroy();
    void rm(klasor, { recursive: true, force: true });
  }
}

const EXCEL_SUTUNLARI: Array<[string, (s: BordroSatiri) => number | string, number?]> = [
  ["Sicil", (s) => s.personelId, 8],
  ["Ad", (s) => s.ad, 14], ["Soyad", (s) => s.soyad, 14],
  ["Şube", (s) => s.subeAdi, 14],
  ["Gün", (s) => s.puantaj.primGunu, 6],
  ["FM1 saat", (s) => Number(s.puantaj.fm1Saat), 8], ["FM2 saat", (s) => Number(s.puantaj.fm2Saat), 8],
];
const EXCEL_TUTARLAR: Array<[string, string[]]> = [
  ["Maaş brüt", ["aylikBrut"]], ["F.Mesai brüt", ["fazlaMesaiBrut"]], ["Diğer ödeme brüt", ["sairOdemeBrut"]],
  ["Brüt toplam", ["brutToplam"]], ["SGK matrahı", ["sgkMatrahi"]], ["İşçi SGK", ["isciSgk"]], ["İşçi işsizlik", ["isciIssizlik"]],
  ["GV matrahı", ["gvMatrahi"]], ["Küm. GV matrahı", ["devirMatrahSonra"]], ["Gelir vergisi", ["gelirVergisi"]],
  ["A.Ü. GV istisnası", ["asgariIstisna"]], ["Ödenecek GV", ["odenecekGv"]], ["Damga", ["damga"]], ["Kesintiler", ["sairKesinti"]],
  ["Net ödenecek", ["netOdenecek"]], ["İşveren SGK", ["isverenSgk"]], ["İşveren işsizlik", ["isverenIssizlik"]],
  ["İşveren istisnası", ["isverenIstisna"]], ["Ödenecek SGK primi", ["netOdenecekSgkPrimi"]], ["Toplam maliyet", ["toplamMaliyet"]],
];

export async function excelUret(v: CiktiVerisi): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Bordro Modülü";
  const ws = wb.addWorksheet(`Bordro ${v.baslik}`, { views: [{ state: "frozen", xSplit: 3, ySplit: 3 }] });
  ws.addRow([`${v.firma.unvan} — ${v.baslik} ücret bordrosu`]).font = { bold: true, size: 12 };
  ws.addRow([v.donem.durum === "KİLİTLİ" ? `Kilitli: ${v.donem.kilitZamani?.slice(0, 16).replace("T", " ")}` : "TASLAK — kesinleşmemiş"]);
  const odemeler = [...new Set(v.donem.satirlar.flatMap((s) => Object.keys(s.puantaj.odemeler)))];
  const kesintiler = [...new Set(v.donem.satirlar.flatMap((s) => Object.keys(s.puantaj.kesintiler)))];
  const basliklar = [
    ...EXCEL_SUTUNLARI.map(([b]) => b), ...odemeler.map((o) => `${o} (net)`), ...kesintiler.map((x) => `${x} (kesinti)`),
    ...EXCEL_TUTARLAR.map(([b]) => b),
  ];
  const baslikSatiri = ws.addRow(basliklar);
  baslikSatiri.font = { bold: true };
  baslikSatiri.alignment = { wrapText: true, vertical: "bottom" };
  baslikSatiri.height = 30;

  for (const s of v.donem.satirlar) {
    ws.addRow([
      ...EXCEL_SUTUNLARI.map(([, f]) => f(s)),
      ...odemeler.map((o) => (s.puantaj.odemeler[o] ?? 0) / 100),
      ...kesintiler.map((x) => (s.puantaj.kesintiler[x] ?? 0) / 100),
      ...EXCEL_TUTARLAR.map(([, a]) => k(s, ...a) / 100),
    ]);
  }
  const ilk = 4;
  const son = ws.rowCount;
  const toplam = ws.addRow(["TOPLAM"]);
  toplam.font = { bold: true };
  const paraIlk = EXCEL_SUTUNLARI.length + 1;
  for (let c = 5; c <= basliklar.length; c++) {
    const harf = ws.getColumn(c).letter;
    toplam.getCell(c).value = { formula: `SUM(${harf}${ilk}:${harf}${son})` };
    if (c >= paraIlk) ws.getColumn(c).numFmt = "#,##0.00";
    ws.getColumn(c).width = c >= paraIlk ? 14 : (EXCEL_SUTUNLARI[c - 1]?.[2] ?? 10);
  }
  EXCEL_SUTUNLARI.slice(0, 4).forEach(([, , g], i) => { ws.getColumn(i + 1).width = g ?? 10; });
  toplam.eachCell((c) => { c.border = { top: { style: "thin" } }; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const dosyaAdi = (
  v: CiktiVerisi,
  tur: CiktiTuru,
  tasarim?: BordroCiktiTasarimi,
  seciliKisiSayisi?: number,
) => {
  const temel = tur === "dokum" ? "bordro" : tur === "pusula" ? "ucret pusulalari" : "bordro";
  const tasarimEk = tur === "dokum" && tasarim && TASARIM_ETIKET[tasarim] ? ` ${TASARIM_ETIKET[tasarim]}` : "";
  let kisiEk = "";
  if (seciliKisiSayisi === 1 && v.donem.satirlar[0]) {
    kisiEk = ` ${v.donem.satirlar[0].ad} ${v.donem.satirlar[0].soyad}`;
  } else if (seciliKisiSayisi && seciliKisiSayisi > 1) {
    kisiEk = ` secili-${seciliKisiSayisi}-kisi`;
  }
  return `${v.firma.kod} ${v.donem.yil}-${String(v.donem.ay).padStart(2, "0")} ${temel}${tasarimEk}${kisiEk}`
    .replace(/[\\/:*?"<>|]/g, "_");
};

/** Çıktıyı üretir; `hedef` verilmezse kaydetme penceresi açar. Yazılan dosya yolunu döndürür. */
export async function bordroCiktisi(
  vt: Veritabani, firmaId: number, yil: number, ay: number, tur: CiktiTuru,
  secenek: {
    personelIdler?: number[];
    tasarim?: BordroCiktiTasarimi;
    hedef?: string;
    ac?: boolean;
    pencere?: BrowserWindow | null;
  } = {},
): Promise<string | null> {
  const v = ciktiVerisi(vt, firmaId, yil, ay);
  const secim = secenek.personelIdler?.length ? new Set(secenek.personelIdler) : null;
  const vSecili: CiktiVerisi = secim
    ? {
        ...v,
        donem: {
          ...v.donem,
          satirlar: v.donem.satirlar.filter((s) => secim.has(s.personelId)),
        },
      }
    : v;
  if (!vSecili.donem.satirlar.length) {
    throw new Error("Seçilen personel için bu dönemde bordro satırı bulunamadı");
  }

  const uzanti = tur === "excel" ? "xlsx" : "pdf";
  const seciliKisiSayisi = secim ? new Set(vSecili.donem.satirlar.map((s) => s.personelId)).size : undefined;
  let hedef = secenek.hedef;
  if (!hedef) {
    const ops = {
      title: `${AYLAR[ay - 1]} ${yil} — ${tur === "excel" ? "Excel" : "PDF"} olarak kaydet`,
      defaultPath: `${dosyaAdi(vSecili, tur, secenek.tasarim, seciliKisiSayisi)}.${uzanti}`,
      filters: [{ name: tur === "excel" ? "Excel" : "PDF", extensions: [uzanti] }],
    };
    const r = secenek.pencere ? await dialog.showSaveDialog(secenek.pencere, ops) : await dialog.showSaveDialog(ops);
    if (r.canceled || !r.filePath) return null;
    hedef = r.filePath;
  }
  let veri: Buffer;
  if (tur === "excel") {
    veri = await excelUret(vSecili);
  } else if (tur === "dokum") {
    const { html, yatay } = bordroTasarimHtml(vSecili, secenek.tasarim ?? "klasik_yatay");
    veri = await pdfUret(html, yatay, vSecili.antet.altBilgi);
  } else {
    veri = await pdfUret(ucretPusulalariHtml(vSecili), false, vSecili.antet.altBilgi);
  }
  await writeFile(hedef, veri);
  if (secenek.ac ?? true) void shell.openPath(hedef);
  return hedef;
}
