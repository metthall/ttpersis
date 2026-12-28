/** Ekran tanımlarının ortak parçaları. */
import type { Personel } from "../../../../shared/api";
import { kurustanMetin } from "@/lib/dogrulama";
import type { Alan, Baglam, Bolum, Cift, FormDegeri, Islem, Renk, Secenek } from "../tipler";

export const api = () => window.api;
export const para = (kurus: number | null | undefined): string => (kurus == null ? "" : kurustanMetin(kurus));
export const topla = <T,>(l: readonly T[], f: (x: T) => number | null | undefined): number => l.reduce((t, x) => t + (f(x) ?? 0), 0);
export const cift = (e: string, d: unknown, r?: Renk): Cift => [e, d === null || d === undefined ? "" : String(d), r];
export const bolum = (b: string, s: Cift[]): Bolum => ({ b, s });
export const metin = (d: unknown): string => (d === null || d === undefined ? "" : String(d));

/** Kaydedilen dosyanın adı bildirilir; iptalde sessiz. */
export async function dosya(b: Baglam, is: () => Promise<string | string[] | { yol: string; uyarilar: string[] } | null>): Promise<void> {
  b.arac.ileti("Dosya hazırlanıyor…", "vurgu");
  const s = await is();
  const yollar = !s ? [] : Array.isArray(s) ? s : [typeof s === "string" ? s : s.yol];
  if (!yollar.length) return b.arac.ileti("Vazgeçildi.", "soluk");
  b.arac.ileti(`Kaydedildi: ${yollar.map((y) => y.split(/[\\/]/).pop()).join(", ")}`, "iyi");
  if (s && typeof s === "object" && !Array.isArray(s) && s.uyarilar.length) await b.arac.bilgi("Uyarılar", [bolum("", s.uyarilar.map((u) => ["!", u, "uyari"]))]);
}

/** Onay sorar, çalıştırır, sonucu bildirir. Vazgeçilirse false. */
export async function onayla(b: Baglam, soru: string, is: () => Promise<unknown>, bitti: string | ((s: never) => string), secenek?: { aciklama?: string; tehlike?: boolean }): Promise<boolean> {
  if (!(await b.arac.onay(soru, secenek))) return false;
  const s = await is();
  b.arac.ileti(typeof bitti === "string" ? bitti : bitti(s as never), "iyi");
  return true;
}
export const silIslemi = (b: Baglam, ad: string, soru: string, is: () => Promise<unknown>): Islem => ({
  ad, fn: "sil", yazma: true, calis: () => onayla(b, soru, is, "Silindi.", { tehlike: true }),
});

/** Formu açar, kaydeder, bildirir. Vazgeçilirse false. */
export async function formKaydet(b: Baglam, baslik: string, alanlar: Alan[], ilk: FormDegeri, kaydet: (d: FormDegeri) => Promise<unknown>, secenek?: { aciklama?: string; dugme?: string; bitti?: string }): Promise<boolean> {
  const d = await b.arac.form(baslik, alanlar, ilk, { kaydet, aciklama: secenek?.aciklama, dugme: secenek?.dugme });
  if (!d) return false;
  b.arac.ileti(secenek?.bitti ?? "Kaydedildi.", "iyi");
  return true;
}
/** Yalnız değişen kolonlar yazılır (başkasının değiştirdiği alanın üzerine eski değer yazılmaz). */
export function degisenler<T extends object>(eski: T, yeni: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.entries(yeni).filter(([k, v]) => ((eski as Record<string, unknown>)[k] ?? null) !== (v ?? null))) as Partial<T>;
}

export async function personelSecenekleri(b: Baglam): Promise<{ liste: Personel[]; secenekler: Secenek[] }> {
  const liste = await api()["kayit:liste"]("personel", b.firmaId ? { firma_id: b.firmaId } : {}, ["soyad", "ad"]);
  const kod = new Map(b.firmalar.map((f) => [f.id, f.kod]));
  return { liste, secenekler: liste.map((p) => ({ deger: String(p.id), etiket: `${p.ad} ${p.soyad}${b.firmaId ? "" : ` (${kod.get(p.firma_id) ?? ""})`}${p.isten_cikis ? " - ayrıldı" : ""}` })) };
}

/** Yatay çubuk grafik, metinle: etiket, çubuk, değer. */
export function cubuklar(l: readonly { ad: string; v: number; deger?: string }[], en = 48): string[] {
  const enBuyuk = Math.max(0, ...l.map((x) => Math.abs(x.v)));
  const ad = Math.min(28, Math.max(0, ...l.map((x) => x.ad.length)));
  const deger = l.map((x) => x.deger ?? x.v.toLocaleString("tr-TR", { maximumFractionDigits: 2 }));
  const sag = Math.max(0, ...deger.map((d) => d.length));
  return l.map((x, i) => {
    const sekizde = enBuyuk ? Math.round((Math.abs(x.v) / enBuyuk) * en * 8) : 0;
    const cubuk = "█".repeat(Math.floor(sekizde / 8)) + (sekizde % 8 ? "▏▎▍▌▋▊▉"[(sekizde % 8) - 1]! : "");
    return `${x.ad.slice(0, ad).padEnd(ad)}  ${deger[i]!.padStart(sag)}  ${cubuk}`;
  });
}
