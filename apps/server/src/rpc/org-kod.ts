/**
 * Organizasyon kod kuralları (saf, veritabanına dokunmaz). Verilen kod değişmez; silinen sıra yeniden kullanılmaz (sayaç tablosu).
 *  Departman  D-<2-4 harf>            D-LD
 *  Birim      D-<dept>-<2-4 harf>     D-LD-TT
 *  Görev      <dept>-<2-4 harf>       LD-MK
 *  Madde      G-<görev>-NN            G-LD-MK-01
 *  Tanım      GT-<görev>/v<n>         GT-LD-MK/v1
 *  Belge      İK-GT-NNN
 */
const TR: Record<string, string> = { "ç": "C", "Ç": "C", "ğ": "G", "Ğ": "G", "ı": "I", "İ": "I", "ö": "O", "Ö": "O", "ş": "S", "Ş": "S", "ü": "U", "Ü": "U" };

/** Büyük harf, Türkçe karakterleri ASCII'ye çevirir, harf-rakam dışını atar. */
export function kodTemizle(s: string): string {
  return [...s.trim()].map((c) => TR[c] ?? c).join("").toUpperCase().replace(/[^A-Z0-9]/g, "");
}
export const kisaltmaGecerli = (k: string): boolean => /^[A-Z0-9]{2,4}$/.test(k);

export function departmanKodu(kisaltma: string): string { return `D-${kisaltma}`; }
/** Birim kodu: üst departman kodunun kısaltması + birim kısaltması. */
export function birimKodu(departmanKod: string, kisaltma: string): string { return `${departmanKod}-${kisaltma}`; }
/** Görev kodu: departman kısaltması (D- öneki atılır) + görev kısaltması. */
export function gorevKodu(departmanKod: string, kisaltma: string): string { return `${departmanKod.replace(/^D-/, "")}-${kisaltma}`; }
export function maddeKodu(gorevKod: string, no: number): string { return `G-${gorevKod}-${String(no).padStart(2, "0")}`; }
export function tanimSurumKodu(gorevKod: string, surum: number): string { return `GT-${gorevKod}/v${surum}`; }
export function belgeKodu(no: number): string { return `İK-GT-${String(no).padStart(3, "0")}`; }
/** Revizyon etiketi: 1 → "Rev 01". */
export const revizyonEtiketi = (n: number): string => `Rev ${String(n).padStart(2, "0")}`;

/** SGK meslek kodu: NNNN.NN (ISCO-08 tabanlı). */
export const sgkMeslekKoduGecerli = (k: string): boolean => /^\d{4}\.\d{2}$/.test(k.trim());

/** Personeldeki serbest metin görevi eşleme için normalleştirir (büyük/küçük, Türkçe harf, boşluk/işaret farkı atılır). */
export function metinNormal(s: string): string {
  return [...s.trim()].map((c) => TR[c] ?? c).join("").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}
