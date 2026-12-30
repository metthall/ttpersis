/** Dış servisten gelen JSON'u otomasyonun düz kayıtlarına çevirir. */
import type { Deger, Oge } from "@bordro/db/akis";
import { sayiOku } from "@bordro/db/akis";
import { HttpHatasi } from "../kimlik.js";

/** "Toplam Net (TL)" → "Toplam_Net_TL": formül ve metinde kullanılabilen alan adı */
export const alanAdi = (s: string): string => { const x = s.trim().replace(/[^\p{L}\d]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 40); return /^\d/.test(x) || !x ? `a_${x}` : x; };
const EN_UZUN = 20_000;
/** Yarım kalmış emoji ve NUL karakteri JSONB'ye yazılamaz; dışarıdan gelen her metin buradan geçer. */
export const temizYazi = (s: string): string => s.replace(/\0/g, "").replace(/[\uD800-\uDFFF]/gu, "");
export const kisalt = (s: string, n = EN_UZUN): string => temizYazi(s.length > n ? `${s.slice(0, n - 1)}…`.replace(/[\uD800-\uDBFF]…$/, "…") : s);
/** Dışarıdan gelen veriyi JSONB sütununa yazılacak metne çevirir. */
export const temizJson = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (typeof x === "string" ? temizYazi(x) : x));
/** "1.250,50" → 1250.5. "1.250" hem bin iki yüz elli hem bir çeyrek olabilir: tahmin edilmez, hata verilir. */
export function sayiCoz(v: string, ad: string): number {
  if (/^-?\d{1,3}\.\d{3}$/.test(v.trim())) throw new HttpHatasi(422, "gecersiz-girdi", `“${ad}” için ${v} belirsiz; ${v.replace(".", "")} ya da ${v.replace(".", ",")} yazın`);
  const n = sayiOku(v, true);
  if (!n) throw new HttpHatasi(422, "gecersiz-girdi", `“${ad}” sayı ister: ${v}`);
  return n.toNumber();
}

export function duzKayit(v: unknown, on = "", derinlik = 0): Oge {
  if (v === null || typeof v !== "object") return { [on || "deger"]: duzDeger(v) };
  const o: Oge = {};
  for (const [k, x] of Object.entries(v)) {
    const ad = on ? `${on}_${alanAdi(k)}`.slice(0, 40) : alanAdi(k);
    if (x !== null && typeof x === "object" && !Array.isArray(x) && derinlik < 3) Object.assign(o, duzKayit(x, ad, derinlik + 1));
    else o[ad] = duzDeger(x);
  }
  return o;
}
function duzDeger(v: unknown): Deger {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? "EVET" : "HAYIR";
  if (typeof v === "number") return v;
  if (typeof v === "string") return kisalt(v);
  return kisalt(Array.isArray(v) && v.every((x) => x === null || typeof x !== "object") ? v.join(", ") : JSON.stringify(v));
}
/** Liste, içinde liste olan nesne ya da tek nesne → kayıtlar */
export function jsondanKayitlar(j: unknown): Oge[] {
  if (j === null || j === undefined || j === "") return [];
  const l = Array.isArray(j) ? j : typeof j === "object" ? Object.values(j).find((x): x is unknown[] => Array.isArray(x) && x.some((y) => y !== null && typeof y === "object")) ?? [j] : [j];
  return l.map((x) => duzKayit(x));
}
/** Başlık satırı + satırlar → kayıtlar */
export function tablodanKayitlar(basliklar: readonly unknown[], satirlar: readonly (readonly unknown[])[]): Oge[] {
  const g = new Map<string, number>(), adlar = basliklar.map((b, i) => { const ad = alanAdi(String(b ?? "") || `Sutun ${i + 1}`), n = (g.get(ad) ?? 0) + 1; g.set(ad, n); return n > 1 ? `${ad}_${n}` : ad; });
  return satirlar.filter((s) => s.some((x) => x !== null && x !== undefined && x !== "")).map((s) => Object.fromEntries(adlar.map((ad, i): [string, Deger] => [ad, duzDeger(s[i])])));
}
/**
 * "Durum: Bekliyor" satırları → çiftler. `bilinen` verilirse yalnız o adlar yeni girdi başlatır, öteki satırlar üsttekinin devamıdır
 * (çok satırlı yazılar bölünmesin).
 */
export function ciftler(metin: string, bilinen?: readonly string[]): Array<[string, string]> {
  const l: Array<[string, string]> = [];
  for (const x of metin.split(/\r?\n/)) {
    const i = x.indexOf(":"), ad = x.slice(0, Math.max(0, i)).trim();
    if (bilinen && l.length && !bilinen.includes(ad)) { l.at(-1)![1] += `\n${x}`; continue; }
    if (!x.trim()) continue;
    if (!ad) throw new HttpHatasi(422, "gecersiz-girdi", `“${x.trim().slice(0, 40)}” satırını “Ad: değer” biçiminde yazın`);
    l.push([ad, x.slice(i + 1).trim()]);
  }
  return l.map(([ad, v]) => [ad, v.trimEnd()]);
}
/** "31.12.2026" → "2026-12-31"; ISO tarih olduğu gibi */
export function isoTarih(s: string): string {
  const t = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s.trim()), y = t ? `${t[3]}-${t[2]!.padStart(2, "0")}-${t[1]!.padStart(2, "0")}` : s.trim();
  if (!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(y) || Number.isNaN(Date.parse(y))) throw new HttpHatasi(422, "gecersiz-girdi", `Tarih anlaşılmadı: ${s} (2026-12-31 gibi yazın)`);
  return y;
}
