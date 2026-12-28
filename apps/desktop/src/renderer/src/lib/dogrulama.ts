/** Kimlik/banka alanı doğrulamaları ve TL metni <-> kuruş dönüşümü (float kullanılmaz). */
import { sayiMetni } from "./bicim";

/** TC kimlik no: 11 hane, ilk hane 0 değil, 10. ve 11. hane kontrol basamakları. */
export function tcGecerli(tc: string): boolean {
  if (!/^[1-9]\d{10}$/.test(tc)) return false;
  const d = [...tc].map(Number);
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const cift = d[1]! + d[3]! + d[5]! + d[7]!;
  const h10 = (((tek * 7 - cift) % 10) + 10) % 10;
  const h11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return d[9] === h10 && d[10] === h11;
}

/** IBAN (boşluksuz büyük harf). TR için 26 karakter; ISO 13616 mod 97 kontrolü. */
export function ibanTemizle(iban: string): string {
  return iban.replace(/\s/g, "").toUpperCase();
}
export function ibanGecerli(iban: string): boolean {
  const s = ibanTemizle(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.startsWith("TR") && s.length !== 26) return false;
  const yeniden = s.slice(4) + s.slice(0, 4);
  let kalan = 0;
  for (const c of yeniden) {
    const v = c >= "A" ? String(c.charCodeAt(0) - 55) : c;
    for (const r of v) kalan = (kalan * 10 + Number(r)) % 97;
  }
  return kalan === 1;
}
export const ibanBicimle = (iban: string) => ibanTemizle(iban).replace(/(.{4})/g, "$1 ").trim();

/** "28.076,50" -> 2807650 (ROUND_HALF_UP, kuruş). Geçersizse hata fırlatır. */
export function metindenKurus(girdi: string): number {
  const n = sayiMetni(girdi);
  const negatif = n.startsWith("-");
  const [tam = "0", kesir = ""] = n.replace("-", "").split(".");
  const k = (kesir + "000").slice(0, 3);
  let kurus = Number(tam) * 100 + Number(k.slice(0, 2));
  if (Number(k[2]) >= 5) kurus += 1;
  if (!Number.isSafeInteger(kurus)) throw new Error(`Tutar çok büyük: "${girdi}"`);
  return negatif ? -kurus : kurus;
}

/** 2807650 -> "28.076,50" (form alanları için). */
export function kurustanMetin(kurus: number | null | undefined): string {
  if (kurus === null || kurus === undefined) return "";
  const negatif = kurus < 0;
  const m = Math.abs(kurus);
  const tam = Math.floor(m / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negatif ? "-" : ""}${tam},${String(m % 100).padStart(2, "0")}`;
}

/** 2807650 -> "28076.50" (motora gönderilecek sayı metni). */
export function kurustanSayi(kurus: number): string {
  const m = Math.abs(kurus);
  return `${kurus < 0 ? "-" : ""}${Math.floor(m / 100)}.${String(m % 100).padStart(2, "0")}`;
}

export const tarihGoster = (t: string | null | undefined) => (t ? t.slice(0, 10).split("-").reverse().join(".") : "");
