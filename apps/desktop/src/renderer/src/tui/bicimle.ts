/** Terminal ekranlarının saf yardımcıları: hücre metni, arama, sütun genişliği, tarih ve form çevirileri. */
import { tl } from "../lib/bicim";
import { ibanTemizle, kurustanMetin, metindenKurus, tarihGoster } from "../lib/dogrulama";
import type { Alan, FormDegeri, HucreTuru, Kolon, Secenek } from "./tipler";

/** Aramada büyük/küçük harf ve Türkçe harf farkı gözetilmez ("odeme" → "Ödeme"). */
export const sade = (s: string): string =>
  s.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function hucreMetni(deger: unknown, t: HucreTuru = "metin"): string {
  if (deger === null || deger === undefined || deger === "") return "";
  switch (t) {
    case "kurus": return Number(deger) === 0 ? "-" : kurustanMetin(Number(deger));
    case "tutar": return Number(deger) === 0 ? "-" : tl(String(deger));
    case "tarih": return tarihGoster(String(deger));
    case "evet": return deger === true || Number(deger) === 1 ? "evet" : "";
    case "yuzde": return `%${(Number(deger) * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
    case "sayi": return typeof deger === "number" ? deger.toLocaleString("tr-TR", { maximumFractionDigits: 2 }) : String(deger).replace(".", ",");
    case "ham": case "sag": return String(deger);
    default: return String(deger).replace(/\s+/g, " ");
  }
}
export const sagaYasli = (t?: HucreTuru): boolean => t === "kurus" || t === "tutar" || t === "sayi" || t === "yuzde" || t === "sag";

/** "%12,5", "1.234,50 ₺" gibi biçimli metnin sayısı; sayı değilse 0. */
export const sayiMetni = (d: unknown): number => Number(String(d ?? "").replace(/[^\d,-]/g, "").replace(",", ".")) || 0;

const EN_COK = 34;
/** Sütun genişliği içeriğe göre (karakter). */
export function genislikler<R>(kolonlar: readonly Kolon<R>[], hucreler: readonly (readonly string[])[], toplam: readonly string[]): number[] {
  return kolonlar.map((k, i) => {
    let g = Math.max(k.b.length, toplam[i]?.length ?? 0, k.duz ? (k.t === "sayi" ? 4 : 8) : 0);
    for (const h of hucreler) g = Math.max(g, h[i]?.length ?? 0);
    return Math.min(g, Math.max(k.g ?? EN_COK, k.b.length));
  });
}

/** Ekrana sığan sütunlar: ilk `sabit` sütun hep görünür, gerisi `kayma`dan başlar. Sütun arası 2 boşluk. */
export function gorunenKolonlar(gen: readonly number[], sabit: number, kayma: number, en: number): number[] {
  const sonuc: number[] = [];
  let kalan = en;
  for (let i = 0; i < gen.length; i++) {
    if (i >= sabit && i < sabit + kayma) continue;
    const g = gen[i]! + 2;
    if (g > kalan && sonuc.length > Math.min(sabit, gen.length - 1)) break;
    sonuc.push(i);
    kalan -= g;
  }
  return sonuc;
}

/** İmleçteki sütunu görünür yapan en yakın kayma. */
export function kaymaAyarla(gen: readonly number[], sabit: number, kayma: number, en: number, imlec: number): number {
  if (imlec < sabit) return kayma;
  let k = Math.min(kayma, imlec - sabit);
  while (k < imlec - sabit && !gorunenKolonlar(gen, sabit, k, en).includes(imlec)) k++;
  return k;
}

/** Boşlukla ayrılan her sözcük satırın bir yerinde geçmeli. */
export function eslesir(hucreler: readonly string[], arama: string): boolean {
  const sozcukler = sade(arama).split(/\s+/).filter(Boolean);
  if (!sozcukler.length) return true;
  const metin = sade(hucreler.join(" "));
  return sozcukler.every((s) => metin.includes(s));
}

export const bugunTarih = (): string => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
export const donemMetni = (yil: number, ay: number): string => `${yil}-${String(ay).padStart(2, "0")}`;
export const ayinSonu = (donem: string): string => {
  const [y, a] = donem.split("-").map(Number) as [number, number];
  return `${donem}-${String(new Date(Date.UTC(y, a, 0)).getUTCDate()).padStart(2, "0")}`;
};
export const gunEkle = (tarih: string, gun: number): string => {
  const d = new Date(`${tarih}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + gun);
  return d.toISOString().slice(0, 10);
};

/** "23.12.2026", "23122026", "23.12" (içinde bulunulan yıl), "2026-12-23" → "2026-12-23". Geçersizse null. */
export function tarihCoz(metin: string, buYil = Number(bugunTarih().slice(0, 4))): string | null {
  const s = metin.trim();
  let y: number, a: number, g: number;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [y, a, g] = [+m[1]!, +m[2]!, +m[3]!];
  else if ((m = /^(\d{1,2})[./\- ](\d{1,2})(?:[./\- ](\d{4}))?$/.exec(s))) [g, a, y] = [+m[1]!, +m[2]!, m[3] ? +m[3] : buYil];
  else if ((m = /^(\d{2})(\d{2})(\d{4})$/.exec(s))) [g, a, y] = [+m[1]!, +m[2]!, +m[3]!];
  else return null;
  const d = new Date(Date.UTC(y, a - 1, g));
  return y > 1900 && d.getUTCMonth() === a - 1 && d.getUTCDate() === g ? d.toISOString().slice(0, 10) : null;
}
/** "12.2026", "12/2026", "2026-12" → "2026-12". */
export function ayCoz(metin: string): string | null {
  const m = /^(\d{4})-(\d{1,2})$/.exec(metin.trim());
  const n = /^(\d{1,2})[./\- ](\d{4})$/.exec(metin.trim());
  const [y, a] = m ? [+m[1]!, +m[2]!] : n ? [+n[2]!, +n[1]!] : [0, 0];
  return a >= 1 && a <= 12 ? donemMetni(y, a) : null;
}

export const secenekleri = (s: Alan["secenekler"]): Secenek[] => (s ?? []).map((x) => (typeof x === "string" ? { deger: x, etiket: x } : x));

/** Alanın kayıt değerini (ISO tarih, kuruş) ekranda yazılan biçime çevirir. */
export function alanMetni(a: Alan, deger: string): string {
  if (a.t === "tarih") return tarihGoster(deger);
  if (a.t === "ay") return deger ? deger.split("-").reverse().join(".") : "";
  return deger;
}
/** Ekranda yazılanı kayıt değerine çevirir; geçersizse hata metni döner. */
export function alanCoz(a: Alan, metin: string): { deger: string } | { hata: string } {
  const s = metin.trim();
  if (!s) return a.zorunlu ? { hata: `${a.etiket} gerekli` } : { deger: "" };
  if (a.t === "tarih") { const d = tarihCoz(s); return d ? { deger: d } : { hata: `${a.etiket}: tarih GG.AA.YYYY olmalı` }; }
  if (a.t === "ay") { const d = ayCoz(s); return d ? { deger: d } : { hata: `${a.etiket}: ay AA.YYYY olmalı` }; }
  if (a.t === "sayi") return /^-?\d+([.,]\d+)?$/.test(s) ? { deger: s.replace(",", ".") } : { hata: `${a.etiket}: sayı girin` };
  if (a.t === "kurus") { try { return { deger: kurustanMetin(metindenKurus(s)) }; } catch { return { hata: `${a.etiket}: tutar geçersiz` }; } }
  return { deger: a.buyuk ? s.toLocaleUpperCase("tr-TR") : s };
}
/** Bütün alanları çözer ve denetler. */
export function formCoz(alanlar: readonly Alan[], ham: FormDegeri): { deger: FormDegeri } | { hata: string; alan: string } {
  const deger: FormDegeri = {};
  for (const a of alanlar) {
    const s = alanCoz(a, ham[a.ad] ?? "");
    if ("hata" in s) return { hata: s.hata, alan: a.ad };
    deger[a.ad] = s.deger;
  }
  for (const a of alanlar) {
    const h = a.denetle?.(deger[a.ad]!, deger);
    if (h) return { hata: h, alan: a.ad };
  }
  return { deger };
}

/** Form değeri → kayıt kolonu. */
export const bosNull = (s: string | undefined): string | null => (s?.trim() ? s.trim() : null);
export const kurusNull = (s: string | undefined): number | null => (s?.trim() ? metindenKurus(s) : null);
export const sayiNull = (s: string | undefined): number | null => (s?.trim() ? Number(s.replace(",", ".")) : null);
export const ibanNull = (s: string | undefined): string | null => (s?.trim() ? ibanTemizle(s) : null);
export const evetMi = (s: string | undefined): 0 | 1 => (s === "1" ? 1 : 0);
