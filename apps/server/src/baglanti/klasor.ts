/** Klasör bağlantısı: listeler, okur, yeni dosya yazar. Var olan dosyayı değiştirmez, silmez. */
import { readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import ExcelJS from "exceljs";
import type { Oge } from "@bordro/db/akis";
import { gorselRaporOku } from "../ai/gorsel-rapor.js";
import { csvCoz, desenUyar, gercekKlasor, klasorHatasi } from "../kaynak/klasor.js";
import { HttpHatasi } from "../kimlik.js";
import { hata422, servisHatasi, type Baglanti } from "./depo.js";
import { kisalt, tablodanKayitlar } from "./kayit.js";
import { metinAl, sayiAl, type Islem } from "./tipler.js";

const EN_BUYUK = 20 * 1024 * 1024;
const cevir = (b: Baglanti, e: unknown): HttpHatasi => (e instanceof HttpHatasi ? e : servisHatasi(klasorHatasi(e, b.adres)));
const kok = async (b: Baglanti): Promise<string> => { try { return await gercekKlasor(b.adres ?? ""); } catch (e) { throw cevir(b, e); } };
const desenler = (b: Baglanti): string[] => (b.ayar.desen ?? "").split(/[;,]/).map((x) => x.trim()).filter(Boolean);
const uyar = (b: Baglanti, ad: string): boolean => { const l = desenler(b); return !l.length || l.some((x) => desenUyar(x, ad)); };
/** Programın kendi yazdığı dosyalar olay sayılmaz: "dosya gelince özet yaz" akışı kendini yeniden başlatmasın. */
export const KENDI_YAZDIGI = new Set<string>();
export const dosyaIzi = (b: Pick<Baglanti, "id">, d: { ad: string; ms: number; boyut: number }): string => `${b.id}:${d.ad}:${d.ms}:${d.boyut}`;
export interface Dosya { ad: string; boyut: number; ms: number }
export async function dosyalar(b: Baglanti): Promise<Dosya[]> {
  const k = await kok(b), l: Dosya[] = [];
  try {
    for (const d of await readdir(k, { withFileTypes: true })) {
      if (!d.isFile() || /^(\.|~\$)/.test(d.name) || !uyar(b, d.name)) continue;
      const s = await stat(join(k, d.name)).catch(() => null);
      if (s) l.push({ ad: d.name, boyut: s.size, ms: Math.trunc(s.mtimeMs) });
    }
  } catch (e) { throw cevir(b, e); }
  return l.sort((x, y) => y.ms - x.ms);
}
function dosyaAdi(v: string): string {
  // eslint-disable-next-line no-control-regex -- Windows'un kabul etmediği karakterler
  if (!v || basename(v) !== v || /[<>:"/\\|?*\u0000-\u001f]/.test(v) || /^\.|[. ]$/.test(v) || v.length > 200 || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(v)) throw hata422(`Dosya adı geçersiz: ${v.slice(0, 60)}`);
  return v;
}
/** ExcelJS hücresi → düz değer */
function hucre(v: ExcelJS.CellValue): unknown {
  if (v === null || typeof v !== "object") return v ?? null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if ("richText" in v) return v.richText.map((x) => x.text).join("");
  if ("result" in v || "formula" in v || "sharedFormula" in v) return hucre((v as { result?: ExcelJS.CellValue }).result ?? null);
  return "text" in v ? v.text : "error" in v ? null : JSON.stringify(v);
}
export async function tabloOku(ad: string, veri: Buffer): Promise<Oge[] | null> {
  if (/\.xlsx$/i.test(ad)) {
    const w = new ExcelJS.Workbook();
    try { await w.xlsx.load(veri as unknown as ExcelJS.Buffer); } catch { throw servisHatasi(`${ad} açılamadı; dosya bozuk ya da parolalı olabilir`); }
    const satirlar: unknown[][] = [];
    w.worksheets[0]?.eachRow((r) => { satirlar.push(Array.from({ length: r.cellCount }, (_, i) => hucre(r.getCell(i + 1).value))); });
    return tablodanKayitlar(satirlar[0] ?? [], satirlar.slice(1));
  }
  if (/\.(csv|tsv)$/i.test(ad)) { const s = csvCoz(veri); return tablodanKayitlar(s[0] ?? [], s.slice(1)); }
  return null;
}
export const klasorIslemleri: Record<string, Islem> = {
  klasor_listele: async ({ b, g }) => (await dosyalar(b)).slice(0, sayiAl(g, "enCok", 500, 5000)).map((d): Oge => ({ dosyaAdi: d.ad, boyutKb: Math.ceil(d.boyut / 1024), degisme: new Date(d.ms).toLocaleDateString("sv", { timeZone: "Europe/Istanbul" }) })),
  async klasor_dosya_oku({ b, g }) {
    const ad = dosyaAdi(metinAl(g, "dosyaAdi", true)), k = await kok(b);
    if (!uyar(b, ad)) throw hata422(`${ad}, bağlantının “Hangi dosyalar” ayarına uymuyor`);
    try {
      const yol = await realpath(join(k, ad));
      if (yol !== join(k, ad)) throw hata422("Dosya klasörün dışını gösteriyor");
      if ((await stat(yol)).size > EN_BUYUK) throw hata422(`${ad} 20 MB'tan büyük`);
      const veri = await readFile(yol), t = await tabloOku(ad, veri);
      if (t) return t.slice(0, sayiAl(g, "enCok", 5000, 20_000)).map((x) => ({ dosyaAdi: ad, ...x }));
      if (!/\.(txt|md|json|xml|log|html?)$/i.test(ad)) throw hata422("Bu adım .xlsx, .csv ve metin dosyalarını okur; PDF ve görseller için asistanı ya da belge okuma adımını kullanın");
      let m: string; try { m = new TextDecoder("utf-8", { fatal: true }).decode(veri); } catch { m = new TextDecoder("windows-1254").decode(veri); }
      return [{ dosyaAdi: ad, icerik: kisalt(m) }];
    } catch (e) { throw (e as NodeJS.ErrnoException).code === "ENOENT" ? hata422(`Klasörde ${ad} yok`) : cevir(b, e); }
  },
  async klasore_yaz({ db, kimlik, b, g }) {
    const ad = dosyaAdi(metinAl(g, "dosyaAdi", true)), k = await kok(b), raporId = metinAl(g, "raporId");
    if (raporId) {
      const gr = await gorselRaporOku(db, kimlik, raporId);
      const beklenen = `.${gr.bicim}`;
      if (!ad.toLowerCase().endsWith(beklenen)) throw hata422(`Görsel rapor ${gr.bicim.toUpperCase()} biçiminde; dosya adı ${beklenen} ile bitmelidir`);
      try {
        await writeFile(join(k, ad), gr.icerik, { flag: "wx" });
        const s = await stat(join(k, ad)); KENDI_YAZDIGI.add(dosyaIzi(b, { ad, ms: Math.trunc(s.mtimeMs), boyut: s.size }));
      } catch (e) { throw (e as NodeJS.ErrnoException).code === "EEXIST" ? hata422(`Klasörde ${ad} zaten var; üstüne yazılmaz`) : cevir(b, e); }
      return [{ dosyaAdi: ad }];
    }
    if (!/\.(txt|csv|tsv|md|json)$/i.test(ad)) throw hata422("Klasöre .txt, .csv, .md ya da .json dosyası yazılabilir");
    // Excel, CSV'yi Türkçe karakterlerle açabilsin diye BOM
    try {
      await writeFile(join(k, ad), `${/\.(csv|tsv)$/i.test(ad) ? "\uFEFF" : ""}${metinAl(g, "icerik", true)}`, { flag: "wx" });
      const s = await stat(join(k, ad)); KENDI_YAZDIGI.add(dosyaIzi(b, { ad, ms: Math.trunc(s.mtimeMs), boyut: s.size }));
    } catch (e) { throw (e as NodeJS.ErrnoException).code === "EEXIST" ? hata422(`Klasörde ${ad} zaten var; üstüne yazılmaz`) : cevir(b, e); }
    return [{ dosyaAdi: ad }];
  },
};
export const klasorDene = async (b: Baglanti): Promise<string> => `Klasör açıldı: ${(await dosyalar(b)).length} dosya görünüyor`;
