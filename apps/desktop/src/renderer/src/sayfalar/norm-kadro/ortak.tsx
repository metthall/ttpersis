/** Norm Kadro ekranları için ortak yardımcılar ve Türkçe etiketler. */
import type { NormKadroKisi, NormTalepDurum, NormTalepOncelik } from "@bordro/db/tipler";
import { tl } from "@/lib/bicim";

export const AY_ADI = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

export const TALEP_DURUMLARI: NormTalepDurum[] = ["TALEP", "İLANDA", "GÖRÜŞME", "TEKLİF", "KAPANDI", "İPTAL"];
export const TALEP_ONCELIKLERI: NormTalepOncelik[] = ["DÜŞÜK", "NORMAL", "YÜKSEK", "ACİL"];

export const TALEP_DURUM_ETIKET: Record<NormTalepDurum, { ad: string; sinif: string }> = {
  TALEP: { ad: "Talep", sinif: "border-slate-400/40 bg-slate-500/10 text-slate-700 dark:text-slate-300" },
  "İLANDA": { ad: "İlanda", sinif: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  "GÖRÜŞME": { ad: "Görüşme", sinif: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  "TEKLİF": { ad: "Teklif", sinif: "border-primary/40 bg-primary/10 text-foreground" },
  KAPANDI: { ad: "Kapandı", sinif: "border-emerald-600/40 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300" },
  "İPTAL": { ad: "İptal", sinif: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300" },
};

export const TALEP_ONCELIK_ETIKET: Record<NormTalepOncelik, { ad: string; sinif: string }> = {
  "DÜŞÜK": { ad: "Düşük", sinif: "border-slate-400/40 bg-slate-500/10 text-slate-600 dark:text-slate-300" },
  NORMAL: { ad: "Normal", sinif: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  "YÜKSEK": { ad: "Yüksek", sinif: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  "ACİL": { ad: "Acil", sinif: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300" },
};

export const KAYNAK_ETIKET: Record<NormKadroKisi["kaynak"], { ad: string; sinif: string }> = {
  ELLE: { ad: "Elle", sinif: "text-sky-700 dark:text-sky-300" },
  PUANTAJ: { ad: "Puantaj", sinif: "text-emerald-700 dark:text-emerald-300" },
  KART: { ad: "Kart", sinif: "text-muted-foreground" },
  YOK: { ad: "—", sinif: "text-muted-foreground" },
};

export const fmtKurus = (k: number | null | undefined): string => {
  if (k === null || k === undefined) return "—";
  return `${tl(k / 100)} ₺`;
};

export const fmtFte = (v: number | null | undefined): string => {
  if (v === null || v === undefined) return "—";
  return v.toLocaleString("tr-TR", { minimumFractionDigits: Number.isInteger(v) ? 0 : 1, maximumFractionDigits: 1 });
};

export const fmtSayi = (v: number | null | undefined, ondalik = 1): string => {
  if (v === null || v === undefined) return "—";
  return v.toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: ondalik });
};

export const fmtTarih = (t: string | null | undefined): string => {
  if (!t) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : t;
};

export const fmtYuzde = (v: number | null | undefined): string => {
  if (v === null || v === undefined) return "—";
  return `%${v.toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 1 })}`;
};

export const fmtFark = (fark: number, norm: number | null): string => {
  if (norm === null) return "—";
  return fark > 0 ? `+${fark}` : String(fark);
};

export function sonBitenAy(): { yil: number; ay: number } {
  const b = new Date();
  return b.getMonth() === 0 ? { yil: b.getFullYear() - 1, ay: 12 } : { yil: b.getFullYear(), ay: b.getMonth() };
}

export const bugunTarih = (): string => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
