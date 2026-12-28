/**
 * Otomatik BES katkı payı kesintisi — Python `bordro/bes.py` ile aynı (önce Python, sonra TS).
 * Taban SGK matrahı, oran en az %3, sonuç kuruşu atılarak tam TL (Zirve 2026: 1.366/1.369).
 * TUTAR şeklinde sabit tutar, %3'ün altına düşerse %3 kesilir.
 */
import { D, Decimal, SIFIR, type Sayi } from "./yuvarlama.js";

export const BES_ASGARI_ORAN = D(3);

export function besKesintisi(sgkMatrahi: Sayi, oran?: Sayi | null, tutar?: Sayi | null): Decimal {
  const m = D(sgkMatrahi);
  if (m.lte(0)) return SIFIR;
  const o = oran == null ? BES_ASGARI_ORAN : Decimal.max(D(oran), BES_ASGARI_ORAN);
  const asgari = m.mul(o).div(100).toDecimalPlaces(0, Decimal.ROUND_DOWN);
  if (tutar != null && D(tutar).gt(asgari)) return D(tutar).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return asgari;
}
