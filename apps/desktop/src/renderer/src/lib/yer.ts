/** Lokasyon süzgecinin saf kısmı (seçenek listesi); seçici `components/YerSuzgeci.tsx`. */

export interface Yer { sgk?: string | null; kadro?: string | null }

/** Yeri yazılı olmayan kayıtlar da seçilebilsin diye kullanılan değer */
export const YERSIZ = "\u0000";

export function yerSecenekleri(yerler: readonly Yer[], tur: keyof Yer): Array<{ deger: string; etiket: string }> {
  const adlar = new Set(yerler.map((y) => y[tur]?.trim() || YERSIZ));
  const l = [...adlar].filter((a) => a !== YERSIZ).sort((a, b) => a.localeCompare(b, "tr", { numeric: true })).map((a) => ({ deger: a, etiket: a }));
  return adlar.has(YERSIZ) && l.length ? [...l, { deger: YERSIZ, etiket: tur === "sgk" ? "(SGK şubesi yok)" : "(Lokasyonu yok)" }] : l;
}

/** Gösterim'in seçtiği yer sütunu öne alınır: SGK ve Kadro sütunu yer değiştirir, diğer sütunlar yerinde kalır. */
export function yerSutunlariniSirala<T>(sutunlar: readonly T[], ad: (s: T) => string | undefined, sgk: string, kadro: string, g: keyof Yer): T[] {
  const l = [...sutunlar];
  const i = l.findIndex((x) => ad(x) === sgk), j = l.findIndex((x) => ad(x) === kadro);
  if (i >= 0 && j >= 0 && (g === "kadro") === (i < j)) [l[i], l[j]] = [l[j]!, l[i]!];
  return l;
}
