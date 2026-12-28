/** Genel rapor tablosunun Excel ve antetli PDF çıktısı (exceljs + Chromium printToPDF); özel sütun filtresini destekler. */
import ExcelJS from "exceljs";
import { markaGetir, type Veritabani } from "@bordro/db";
import type { RaporKolonu, RaporTablosu } from "@bordro/db/tipler";
import { antet, kacis, type Antet } from "@bordro/db/cikti-ortak";
import { pdfUret } from "./index";

function suzulenKolonlar(r: RaporTablosu, seciliKolonlar?: string[]): RaporKolonu[] {
  if (!seciliKolonlar?.length) return r.kolonlar;
  const set = new Set(seciliKolonlar);
  const sonuc = r.kolonlar.filter((k) => set.has(k.alan));
  return sonuc.length ? sonuc : r.kolonlar;
}

export async function raporExcel(r: RaporTablosu, firmaUnvan: string, seciliKolonlar?: string[]): Promise<Buffer> {
  const kolonlar = suzulenKolonlar(r, seciliKolonlar);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Bordro Modülü";
  const ws = wb.addWorksheet(r.baslik.slice(0, 31).replace(/[\/?*[\]:]/g, "-"), { views: [{ state: "frozen", ySplit: 3 }] });
  ws.addRow([`${firmaUnvan} — ${r.baslik}`]).font = { bold: true, size: 12 };
  ws.addRow(r.uyarilar.length ? [r.uyarilar.join(" ")] : [""]);
  const b = ws.addRow(kolonlar.map((k) => k.baslik));
  b.font = { bold: true };
  b.alignment = { wrapText: true, vertical: "bottom" };
  const deger = (tur: string, v: string | number | null | undefined) => {
    if (v == null || v === "") return null;
    if (tur === "para" || tur === "sayi") return Number(v);
    return String(v);
  };
  for (const s of r.satirlar) ws.addRow(kolonlar.map((k) => deger(k.tur, s[k.alan])));
  const ilk = 4;
  const son = ws.rowCount;
  if (r.toplam) {
    const t = ws.addRow(kolonlar.map((k) => deger(k.tur === "para" ? "metin" : k.tur, r.toplam![k.alan])));
    kolonlar.forEach((k, i) => {
      if (k.tur === "para" && r.toplam![k.alan] != null && son >= ilk) {
        const h = ws.getColumn(i + 1).letter;
        t.getCell(i + 1).value = { formula: `SUM(${h}${ilk}:${h}${son})`, result: Number(r.toplam![k.alan]) };
      }
    });
    t.font = { bold: true };
    t.eachCell((c) => { c.border = { top: { style: "thin" } }; });
  }
  kolonlar.forEach((k, i) => {
    const c = ws.getColumn(i + 1);
    if (k.tur === "para") c.numFmt = "#,##0.00";
    const uzun = Math.max(k.baslik.length, ...r.satirlar.slice(0, 200).map((s) => String(s[k.alan] ?? "").length));
    c.width = Math.min(45, Math.max(8, uzun + 2));
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const trPara = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function hucreMetni(tur: RaporKolonu["tur"], v: string | number | null | undefined): string {
  if (v == null || v === "") return "";
  if (tur === "para") return trPara.format(Number(v));
  if (tur === "tarih") {
    const s = String(v).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join(".") : String(v);
  }
  return String(v);
}

/** Antetli PDF çıktısı (7 sütundan fazlaysa yatay A4). */
export async function raporPdf(
  vt: Veritabani, firmaId: number | null, r: RaporTablosu, seciliKolonlar?: string[],
): Promise<Buffer> {
  const kolonlar = suzulenKolonlar(r, seciliKolonlar);
  const f = firmaId != null
    ? vt.tek<{ unvan: string }>("SELECT unvan FROM firma WHERE id = :f", { f: firmaId })
    : null;
  const firmaUnvan = f?.unvan ?? "Tüm Firmalar";
  const a: Antet = firmaId != null
    ? antet(markaGetir(vt, firmaId))
    : { stil: "", logoHtml: "", altBilgi: "" };

  const kpiHtml = r.kpiler?.length
    ? `<div class="kpiler">${r.kpiler.map((k) => `<div class="kpi"><div class="kpi-et">${kacis(k.etiket)}</div><div class="kpi-deg">${kacis(k.deger)}</div>${k.alt ? `<div class="kpi-alt">${kacis(k.alt)}</div>` : ""}</div>`).join("")}</div>`
    : "";
  const uyariHtml = r.uyarilar.length
    ? `<div class="uyari">${r.uyarilar.map((u) => kacis(u)).join(" · ")}</div>`
    : "";

  const baslikHtml = `<tr>${kolonlar.map((k) => `<th class="${k.tur === "para" || k.tur === "sayi" ? "num" : ""}">${kacis(k.baslik)}</th>`).join("")}</tr>`;
  const satirlarHtml = r.satirlar.map((s) =>
    `<tr>${kolonlar.map((k) => `<td class="${k.tur === "para" || k.tur === "sayi" ? "num" : ""}">${kacis(hucreMetni(k.tur, s[k.alan]))}</td>`).join("")}</tr>`,
  ).join("");
  const toplamHtml = r.toplam
    ? `<tr class="toplam">${kolonlar.map((k) => `<td class="${k.tur === "para" || k.tur === "sayi" ? "num" : ""}">${kacis(hucreMetni(k.tur, r.toplam![k.alan]))}</td>`).join("")}</tr>`
    : "";

  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    @page { size: A4 ${kolonlar.length > 7 ? "landscape" : "portrait"}; margin: 12mm 12mm 14mm; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: ${kolonlar.length > 12 ? "7.2pt" : "8.2pt"}; margin: 0; }
    .ust { display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #111; padding-bottom: 4px; margin-bottom: 8px; }
    .ust-sol { display: flex; align-items: center; }
    h1 { font-size: 12.5pt; margin: 0 0 2px; }
    .alt { font-size: 8pt; color: #555; }
    .kpiler { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 6px; margin-bottom: 8px; }
    .kpi { border: 0.75px solid #ccc; border-radius: 4px; padding: 5px 7px; }
    .kpi-et { font-size: 7pt; color: #666; }
    .kpi-deg { font-size: 10pt; font-weight: 700; font-variant-numeric: tabular-nums; }
    .kpi-alt { font-size: 6.8pt; color: #666; }
    .uyari { border: 0.75px solid #d97706; background: #fffbeb; color: #78350f; padding: 4px 7px; border-radius: 4px; font-size: 7.5pt; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 3px 4px; border-bottom: 0.5px solid #ddd; text-align: left; }
    th { background: #f3f4f6; font-weight: 600; border-bottom: 1px solid #999; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    tr.toplam td { font-weight: 700; border-top: 1.2px solid #111; background: #f9fafb; }
    ${a.stil}
  </style></head><body>
    <div class="ust">
      <div class="ust-sol">${a.logoHtml}<div><h1>${kacis(r.baslik)}</h1><div class="alt">${kacis(firmaUnvan)} · ${r.satirlar.length} satır</div></div></div>
      <div class="alt" style="text-align:right">Tarih: ${new Date().toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</div>
    </div>
    ${kpiHtml}${uyariHtml}
    <table><thead>${baslikHtml}</thead><tbody>${satirlarHtml}${toplamHtml}</tbody></table>
  </body></html>`;

  return pdfUret(html, kolonlar.length > 7, a.altBilgi);
}
