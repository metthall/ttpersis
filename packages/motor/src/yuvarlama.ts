/**
 * Decimal yardımcıları. Python `decimal` varsayılan bağlamıyla birebir: 28 basamak, ara işlemlerde
 * ROUND_HALF_EVEN; tutar yuvarlaması açıkça ROUND_HALF_UP, 0,01. Motorda `number` aritmetiği yapılmaz.
 */
import DecimalBase from "decimal.js";

export const Decimal = DecimalBase.clone({ precision: 28, rounding: DecimalBase.ROUND_HALF_EVEN });
export type Decimal = InstanceType<typeof Decimal>;
export type Sayi = Decimal | string | number;

export const SIFIR = new Decimal(0);

/** Her girdiyi Decimal'e çevirir. number, metin gösterimi üzerinden çevrilir (Python D() ile aynı). */
export function D(x: Sayi): Decimal {
  return x instanceof Decimal ? x : new Decimal(typeof x === "number" ? String(x) : x);
}

/** Kuruşa yuvarla (ROUND_HALF_UP). */
export function r2(x: Sayi): Decimal {
  return D(x).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export const min = (a: Decimal, b: Decimal): Decimal => (a.lte(b) ? a : b);
export const max = (a: Decimal, b: Decimal): Decimal => (a.gte(b) ? a : b);
