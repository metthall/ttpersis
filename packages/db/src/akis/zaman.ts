/** Zamanlı akışın sıradaki çalışma anı ve Bekle adımının uyanma anı. Bütün saatler Türkiye saatiyle (sabit UTC+3). */
import { ayEkle, gunEkle, haftaGunu, isGunu, istanbulTarihi } from "./formul.js";

const SAAT = /^([01]\d|2[0-3]):[0-5]\d$/;
export const saatGecerli = (s: unknown): s is string => typeof s === "string" && SAAT.test(s);
/** Türkiye'deki tarih + saat → an */
export const an = (tarih: string, saat = "00:00"): Date => new Date(`${tarih}T${saat}:00+03:00`);

export function zamanSorunu(a: Record<string, unknown>): string | null {
  const s = a.siklik ?? "gunluk";
  if (s === "dakika") return Number.isInteger(Number(a.dakika)) && Number(a.dakika) >= 5 && Number(a.dakika) <= 1440 ? null : "Aralık 5 ile 1440 dakika arasında olmalı.";
  if (!["gunluk", "haftalik", "aylik"].includes(String(s))) return "Sıklık seçilmedi.";
  if (!saatGecerli(a.saat ?? "09:00")) return "Saat 09:00 gibi yazılmalı.";
  if (s === "haftalik" && !(Array.isArray(a.gunler) && a.gunler.some((g) => Number(g) >= 1 && Number(g) <= 7))) return "Haftanın en az bir günü seçilmeli.";
  return null;
}

/** `sonra` anından SONRAKİ ilk çalışma. */
export function sonrakiZaman(a: Record<string, unknown>, sonra: Date): Date | null {
  if (zamanSorunu(a)) return null;
  if (a.siklik === "dakika") { const adim = Number(a.dakika) * 60_000; return new Date((Math.floor(sonra.getTime() / adim) + 1) * adim); }
  const saat = String(a.saat ?? "09:00"), bugun = istanbulTarihi(sonra), gunler = new Set((Array.isArray(a.gunler) ? a.gunler : []).map(Number));
  const uyar = (t: string): boolean => {
    if (a.siklik === "haftalik") return gunler.has(haftaGunu(t));
    if (a.siklik !== "aylik") return true;
    const son = gunEkle(ayEkle(`${t.slice(0, 7)}-01`, 1), -1), istenen = a.ayGunu === "son" ? 31 : Number(a.ayGunu ?? 28);
    return Number(t.slice(8)) === Math.min(istenen, Number(son.slice(8)));
  };
  const kaydir = (t: string): string | null => {
    if (a.tatil === "atla") return isGunu(t) ? t : null;
    if (a.tatil === "sonraki") while (!isGunu(t)) t = gunEkle(t, 1);
    return t;
  };
  // Tatil kaydırması geçmişteki bir günü bugüne taşıyabilir (en uzun bayram 9 gün).
  for (let i = -12, en: Date | null = null; i <= 420; i++) {
    const t = gunEkle(bugun, i), k = uyar(t) ? kaydir(t) : null, z = k ? an(k, saat) : null;
    if (z && z > sonra && (!en || z < en)) en = z;
    if (en && i >= 0) return en;
  }
  return null;
}

/** Bekle adımı ne zaman uyanır. Geçmiş tarih beklenmez (şimdi döner). */
export function beklemeSonu(a: Record<string, unknown>, tarih: unknown, simdi: Date): Date {
  const saat = saatGecerli(a.saat) ? a.saat : "09:00";
  if (a.bicim === "saat") { const b = an(istanbulTarihi(simdi), saat); return b > simdi ? b : an(gunEkle(istanbulTarihi(simdi), 1), saat); }
  if (a.bicim === "tarih") {
    const t = String(tarih ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new Error("Beklenecek tarih boş");
    const z = an(gunEkle(t, Math.round(Number(a.fark ?? 0)) || 0), saat);
    return z > simdi ? z : simdi;
  }
  const n = Math.max(0, Number(a.miktar ?? 1) || 0);
  if (a.birim === "isGunu") { let t = istanbulTarihi(simdi); for (let k = 0; k < Math.min(n, 366);) { t = gunEkle(t, 1); if (isGunu(t)) k++; } return new Date(simdi.getTime() + (an(t).getTime() - an(istanbulTarihi(simdi)).getTime())); }
  return new Date(simdi.getTime() + n * (a.birim === "dakika" ? 60_000 : a.birim === "saat" ? 3_600_000 : 86_400_000));
}
