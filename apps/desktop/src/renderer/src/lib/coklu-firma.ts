/**
 * "Tüm firmalar" görünümü: firma bazlı okuma kanalını her firma için çağırıp sonucu firmasıyla birlikte döndürür.
 * Üst çubukta firma seçiliyse yalnız o firma okunur. Yazma her zaman satırın kendi firmasına yapılır.
 */
import { useMemo } from "react";
import { useCalisma } from "@/calisma";
import type { Firma } from "../../../shared/api";

export interface FirmaBilgisi { firmaId: number; firmaKod: string }

/** Ekranın çalışacağı firmalar: seçili firma ya da hepsi (liste henüz gelmediyse boş). */
export function useHedefFirmalar(): readonly Firma[] {
  const { firma, firmalar } = useCalisma();
  return useMemo(() => (firma ? [firma] : firmalar), [firma, firmalar]);
}

export const firmalardan = <T,>(firmalar: readonly Firma[], oku: (firmaId: number) => Promise<T>): Promise<Array<{ firma: Firma; veri: T }>> =>
  Promise.all(firmalar.map(async (firma) => ({ firma, veri: await oku(firma.id) })));

export const firmayla = <T extends object>(firma: Firma, satirlar: readonly T[]): Array<T & FirmaBilgisi> =>
  satirlar.map((s) => ({ ...s, firmaId: firma.id, firmaKod: firma.kod }));

export const topla = <T,>(l: readonly T[], al: (x: T) => number): number => l.reduce((t, x) => t + al(x), 0);

/** Firma seçmeden yapılamayan işlemlerin ipucu */
export const FIRMA_GEREK = "Bu işlem firma bazlıdır; üst çubuktan firmayı seçin";
