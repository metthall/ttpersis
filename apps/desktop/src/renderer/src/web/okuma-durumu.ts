/**
 * İptal edilebilir okuma/önizleme çağrılarının (Excel dosyası okuma, önizleme, karşılaştırma) ortak durumu.
 * Süren çağrılar burada izlenir; `OkumaSeridi` geçen süreyi ve "İptal" düğmesini gösterir. Yalnız VERİ YAZMAYAN adımlar kaydedilir.
 */
import { useSyncExternalStore } from "react";

export interface Okuma { id: number; kanal: string; basladi: number; kontrol: AbortController }

/** Dosya okuma/önizleme kanalları: bunlar iptal edilebilir. `*:uygula` gibi veri yazan kanallar BİLEREK yoktur. */
export const IPTAL_EDILEBILIR = new Set([
  "pdks:dosyaOku", "pdks:oku", "pdks:onizle",
  "aktarim:dosyaOku", "aktarim:onizle",
  "zirve:dosyaOku", "zirve:oku", "zirve:karsilastir",
  "ice:oku", "ice:denetle", "belgeoku:denetle",
  "lokasyon:eslesmeExcelOku", "yemek:kartExcelOnizle", "yemek:yuklemeKontrol",
]);

const liste = new Map<number, Okuma>();
let surum: Okuma[] = [];
const dinleyiciler = new Set<() => void>();
let sayac = 0;
const bildir = (): void => { surum = [...liste.values()]; for (const d of dinleyiciler) d(); };

export function okumaBaslat(kanal: string): { okuma: Okuma; bitir: () => void } {
  const okuma: Okuma = { id: ++sayac, kanal, basladi: Date.now(), kontrol: new AbortController() };
  liste.set(okuma.id, okuma); bildir();
  return { okuma, bitir: () => { if (liste.delete(okuma.id)) bildir(); } };
}
/** Süren bütün okumaları keser (tarayıcıdaki istekler iptal edilir; sunucu işçisi de bırakılır). */
export function okumalariIptalEt(): void { for (const o of liste.values()) o.kontrol.abort(); }
export function okumaEtiketi(kanal: string): string {
  return /(onizle|denetle|karsilastir)$/i.test(kanal) ? "Önizleme hazırlanıyor" : "Dosya okunuyor";
}
export function useOkumalar(): Okuma[] {
  return useSyncExternalStore((f) => { dinleyiciler.add(f); return () => { dinleyiciler.delete(f); }; }, () => surum);
}
