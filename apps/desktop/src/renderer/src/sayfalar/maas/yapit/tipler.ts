/** Maaş Çalışmaları yapıtları (artefact): ortak tipler ve küçük yardımcılar. Önizleme, DB'siz. */
import type { BetikSonuc } from "../../../../../shared/api";

export type YapitTuru = "tablo" | "veri" | "sayfa" | "beyaz" | "pano" | "python" | "senaryo" | "kontrol" | "karsilastir" | "liste";
export interface YapitMeta { id: string; tur: YapitTuru; ad: string; maas: boolean; ornek?: boolean }
export type Hucre = string | number | null;
/** Bir yapıtın başka yapıtlara açtığı tablo (elektronik tablo sayfası, veri tablosu, Python `sonuc`). */
export interface Kaynak { id: string; ad: string; basliklar: string[]; satirlar: Hucre[][]; /** Kullanıcının verdiği takma ad (betikte `veri["takma"]` olarak da erişilir). */ takma?: string; tur?: KaynakTuru }
/** Kaynağın türü: Kaynaklar panelinde rozet rengini belirler. `maas` işaretli maaş tablosu, `modul` diğer modüllerden salt okunur çekilen veri. */
export type KaynakTuru = "maas" | "tablo" | "veri" | "python" | "modul" | "diger";
export const KAYNAK_TURLERI: Record<KaynakTuru, { ad: string; sinif: string }> = {
  maas: { ad: "maas", sinif: "bg-red-500/15 text-red-600 dark:text-red-400" },
  tablo: { ad: "e-tablo", sinif: "bg-blue-500/15 text-blue-600 dark:text-blue-400" },
  veri: { ad: "tablo", sinif: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  python: { ad: "python", sinif: "bg-violet-500/15 text-violet-600 dark:text-violet-400" },
  modul: { ad: "modül", sinif: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
  diger: { ad: "diğer", sinif: "bg-muted text-muted-foreground" },
};
/** Salt okunur modül verisi (anlık görüntü). Yenile ile yeniden çekilir. */
export interface ModulKaynak { id: string; ad: string; tur: "maasListesi"; firmaId: number; yil: number; ay: number; odeme: "TUMU" | "BIRINCI" | "IKINCI"; cekildi: string; basliklar: string[]; satirlar: Hucre[][] }
export interface PythonCikti { yapitAd: string; sonuc: BetikSonuc; tarih: string }
/** Kaynakları ve Python çıktılarını yapıtlara taşıyan ortak bağlam. */
export interface Baglam { kaynaklar: Kaynak[]; maasAd: string | null; pythonCiktilari: Record<string, PythonCikti> }

export type Islem = "toplam" | "say" | "ortalama" | "min" | "max";
export const ISLEMLER: Record<Islem, string> = { toplam: "Toplam", say: "Say", ortalama: "Ortalama", min: "En küçük", max: "En büyük" };

export const sayiya = (v: Hucre): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
export const biçim = (v: number, tl = false) => `${v.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}${tl ? " ₺" : ""}`;

export function hesapla(degerler: Hucre[], islem: Islem): number {
  if (islem === "say") return degerler.filter((v) => v !== null && v !== "").length;
  const n = degerler.map(sayiya).filter((x): x is number => x !== null);
  if (!n.length) return 0;
  if (islem === "toplam") return n.reduce((a, b) => a + b, 0);
  if (islem === "ortalama") return n.reduce((a, b) => a + b, 0) / n.length;
  return islem === "min" ? Math.min(...n) : Math.max(...n);
}

/** Etiket sütununa göre grupla ve işlemi uygula. */
export function grupla(k: Kaynak, etiket: number, deger: number, islem: Islem): Array<{ ad: string; v: number }> {
  const m = new Map<string, Hucre[]>();
  k.satirlar.forEach((r) => { const e = String(r[etiket] ?? "").trim() || "(boş)"; (m.get(e) ?? m.set(e, []).get(e)!).push(r[deger] ?? null); });
  return [...m].map(([ad, l]) => ({ ad, v: hesapla(l, islem) }));
}

export const PALET = ["#f47d5c", "#8fa4b7", "#91aa86", "#d9b477", "#b98b70", "#d76c64", "#a5a3a0", "#863f3c"];
export const yeniId = () => Math.random().toString(36).slice(2, 9);
