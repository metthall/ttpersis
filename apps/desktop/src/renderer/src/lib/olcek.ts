/** Arayüz ölçeği (üst çubuktaki "Ölçek" seçimi): CSS değişkeni --olcek ve tablo ölçüleri buradan okunur. Kullanıcı bazında tarayıcıda saklanır. */
import { useSyncExternalStore } from "react";

export const OLCEK_VARSAYILAN = 0.9;
export const OLCEK_SECENEKLERI = [0.8, 0.85, 0.9, 0.95, 1, 1.1, 1.2] as const;
const ANAHTAR = "arayuz.olcek";
const dinleyiciler = new Set<() => void>();

function oku(): number {
  try {
    const v = Number(localStorage.getItem(ANAHTAR));
    if (Number.isFinite(v) && v >= 0.7 && v <= 1.5) return v;
  } catch { /* depo yoksa varsayılan */ }
  return OLCEK_VARSAYILAN;
}

let mevcut = oku();
const uygula = () => document.documentElement.style.setProperty("--olcek", String(mevcut));
uygula();

export const olcekAl = () => mevcut;
/** Piksel ile verilen bir ölçüyü (28 gibi) geçerli ölçekle çarpar. */
export const olcekle = (n: number) => Math.round(n * mevcut * 10) / 10;

export function olcekDegistir(v: number) {
  mevcut = v;
  try { localStorage.setItem(ANAHTAR, String(v)); } catch { /* sessiz */ }
  uygula();
  dinleyiciler.forEach((d) => d());
}

export function useOlcek(): number {
  return useSyncExternalStore((d) => { dinleyiciler.add(d); return () => dinleyiciler.delete(d); }, () => mevcut);
}
