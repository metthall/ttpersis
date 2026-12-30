import type { Oge } from "@bordro/db/akis";
import type { Havuz } from "@bordro/db-pg";
import type { Kimlik } from "../kimlik.js";
import { hata422, type Baglanti, type Sir } from "./depo.js";
import { ciftler } from "./kayit.js";

/** Bir işin girdisi: `g` ayarların çözülmüş ve süzülmüş değerleri */
export interface Cagri { db: Havuz; kimlik: Kimlik; ip: string | null; b: Baglanti; s: Sir; g: Record<string, unknown>; bugun: string }
export type Islem = (x: Cagri) => Promise<Oge[]>;

export function metinAl(g: Record<string, unknown>, ad: string, zorunlu = false): string {
  const v = g[ad], s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v).trim();
  if (zorunlu && !s) throw hata422(`“${ad}” boş`);
  return s;
}
/** "Ad: değer" satırları ya da nesne → çiftler */
export const ciftAl = (g: Record<string, unknown>, ad: string): Array<[string, string]> => {
  const v = g[ad];
  return v !== null && typeof v === "object" ? Object.entries(v).map(([k, x]) => [k, x === null || x === undefined ? "" : String(x)]) : ciftler(metinAl(g, ad));
};
/** Satır satır metin ya da liste → satırlar */
export const satirAl = (g: Record<string, unknown>, ad: string): string[] => {
  const v = g[ad], l = Array.isArray(v) ? v.map((x) => String(x ?? "")) : metinAl(g, ad).split(/\r?\n/);
  if (!l.some((x) => x.trim())) throw hata422(`“${ad}” boş`);
  return l.map((x) => x.trim());
};
export function sayiAl(g: Record<string, unknown>, ad: string, varsayilan: number, enCok: number): number {
  const n = Number(g[ad] ?? "");
  return Math.max(1, Math.min(enCok, Math.round(n > 0 ? n : varsayilan)));
}
