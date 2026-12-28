/**
 * İcra (haciz) ve nafaka kesintisi — Python `bordro/icra.py` ile aynı (önce Python, sonra TS).
 * Esas: yasal kesintiler sonrası net. NAFAKA önce ve tam (İİK 83/1); HACİZ sıra numarasıyla, biri bitmeden
 * sonrakine geçilmez, aylık en çok esas × oran (1/4) tam TL (aşağı), sabit tutar ve kalan borçla sınırlı.
 * AÇIK: nafaka varken 1/4 sınırının esası (burada esas tutar; toplam kesinti esası aşmaz).
 */
import { D, Decimal, SIFIR, max, min, type Sayi } from "./yuvarlama.js";

export interface IcraDosyasi {
  anahtar: string;
  tur: "NAFAKA" | "HACİZ";
  sira?: number;
  /** Varsayılan 0,25 */
  oran?: Sayi;
  aylikTutar?: Sayi | null;
  /** Kalan borç (null: sınırsız) */
  kalan?: Sayi | null;
}

export function icraKesintileri(esasVerilen: Sayi, dosyalar: readonly IcraDosyasi[]): Record<string, Decimal> {
  const esas = max(D(esasVerilen), SIFIR);
  const sonuc: Record<string, Decimal> = {};
  let kalanNet = esas;
  const sinirla = (v: Decimal, d: IcraDosyasi) => {
    if (d.kalan != null) v = min(v, D(d.kalan));
    return max(min(v, kalanNet), SIFIR);
  };
  const sirali = (tur: string) => dosyalar.filter((d) => d.tur === tur).sort((a, b) => (a.sira ?? 1) - (b.sira ?? 1));
  for (const d of sirali("NAFAKA")) {
    const v = sinirla(D(d.aylikTutar ?? 0), d);
    if (v.gt(0)) {
      sonuc[d.anahtar] = v;
      kalanNet = kalanNet.minus(v);
    }
  }
  let hak: Decimal | null = null;
  for (const d of sirali("HACİZ")) {
    if (d.kalan != null && D(d.kalan).lte(0)) continue;
    hak ??= esas.times(D(d.oran ?? "0.25")).toDecimalPlaces(0, Decimal.ROUND_FLOOR);
    let v = d.aylikTutar == null ? hak : min(hak, D(d.aylikTutar));
    v = sinirla(v, d);
    if (v.lte(0)) break;
    sonuc[d.anahtar] = v;
    kalanNet = kalanNet.minus(v);
    hak = hak.minus(v);
    if (d.kalan == null || v.lt(D(d.kalan))) break;
  }
  return sonuc;
}
