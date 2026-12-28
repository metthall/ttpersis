/** Dosya (xlsx/csv) ve pano (Excel'den yapıştırma) içe aktarma yardımcıları. */
import { toast } from "sonner";
import { kullaniciIzinleri } from "../../../moduller";
import type { TabloDosyasi } from "../../../../../shared/api";
import { sayiya, type Hucre, type Kaynak } from "./tipler";

/** Excel/Sheets panosu: sekmeyle ayrılmış, çok satırlı hücreler tırnaklı olabilir. */
export function yapistirCoz(metin: string): string[][] {
  const satirlar: string[][] = [];
  let satir: string[] = [], hucre = "", tirnak = false;
  const t = metin.replace(/\r\n?/g, "\n");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (tirnak) {
      if (ch === '"' && t[i + 1] === '"') { hucre += '"'; i++; } else if (ch === '"') tirnak = false; else hucre += ch;
    } else if (ch === '"' && hucre === "") tirnak = true;
    else if (ch === "\t") { satir.push(hucre); hucre = ""; }
    else if (ch === "\n") { satir.push(hucre); satirlar.push(satir); satir = []; hucre = ""; }
    else hucre += ch;
  }
  if (hucre !== "" || satir.length) { satir.push(hucre); satirlar.push(satir); }
  return satirlar;
}

export const hucreMetni = (v: Hucre): string => (v === null ? "" : typeof v === "number" ? String(v).replace(".", ",") : v);

/** Sütun değerlerinin çoğu sayı ise "sayi" öner. */
export function turTahmin(satirlar: Hucre[][], i: number): "sayi" | "metin" {
  const dolu = satirlar.map((r) => r[i]).filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
  if (!dolu.length) return "metin";
  return dolu.filter((v) => sayiya(v as Hucre) !== null).length / dolu.length >= 0.8 ? "sayi" : "metin";
}

/** Dosya seç + Python ile oku. İptalde null. */
export async function tabloDosyasiAl(): Promise<TabloDosyasi | null> {
  if (kullaniciIzinleri() !== null) { toast.info("Dosya içe aktarma sunucu sürümünde yok. Excel'den kopyalayıp tabloya yapıştırın (Ctrl+V)."); return null; }
  const yol = await window.api["dosya:tabloSec"]();
  if (!yol) return null;
  try {
    const d = await window.api["python:tabloOku"](yol);
    if (d.sayfalar.some((s) => s.kesildi)) toast.info("Çok büyük dosya: her sayfanın ilk 20.000 satırı alındı.");
    return d;
  } catch (e) {
    toast.error(`Dosya okunamadı: ${String((e as Error).message ?? e).replace(/^.*Error: /, "").slice(0, 180)}`);
    return null;
  }
}

export const kaynakAdi = (s: string) => s.replace(/[.#]/g, " ").trim() || "Veri";

export function csvMetni(k: { basliklar: string[]; satirlar: Hucre[][] }): string {
  const q = (v: Hucre) => { const s = hucreMetni(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return `\ufeff${[k.basliklar, ...k.satirlar].map((r) => r.map((v) => q(v as Hucre)).join(";")).join("\r\n")}`;
}
export function indir(ad: string, metin: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([metin], { type: "text/csv;charset=utf-8" }));
  a.download = ad; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export type { Kaynak };
