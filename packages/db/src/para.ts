/** Para: veritabanında tam sayı kuruş, motorda Decimal. */
import { D, r2, type Decimal, type Sayi } from "@bordro/motor";

export function kurusa(tutar: Sayi): number {
  const k = r2(tutar).times(100);
  if (!k.isInteger() || k.abs().gt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`Geçersiz tutar: ${tutar}`);
  return k.toNumber();
}

export function kurustan(kurus: number | bigint): Decimal {
  return D(String(kurus)).div(100);
}

/** Kuruşu Türkçe tutar metnine çevirir (mesajlar için): 923858677 → "9.238.586,77". Tam sayıyla çalışır. */
export function tlMetni(kurus: number): string {
  const isaret = kurus < 0 ? "-" : "";
  const mutlak = Math.abs(Math.round(kurus));
  const lira = Math.floor(mutlak / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${isaret}${lira},${String(mutlak % 100).padStart(2, "0")}`;
}
