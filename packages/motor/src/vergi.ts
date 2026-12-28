/** Gelir vergisi, asgari ücret GV istisnası, damga vergisi (yuvarlanmamış Decimal döner). */
import type { ParametreSeti } from "./parametreler.js";
import { D, SIFIR, max, min, type Decimal, type Sayi } from "./yuvarlama.js";

/** Kümülatif `devir` matrahının üzerine `matrah` eklenirken dilim geçişli vergi. */
export function gelirVergisi(devir: Sayi, matrah: Sayi, dilimler: ParametreSeti["gvDilimleri"]): Decimal {
  let kalan = D(matrah);
  let konum = D(devir);
  let vergi = SIFIR;
  if (kalan.lte(0)) return SIFIR;
  for (const [ust, oran] of dilimler) {
    if (konum.gte(ust)) continue;
    const pay = min(ust.minus(konum), kalan);
    vergi = vergi.plus(pay.times(oran));
    konum = konum.plus(pay);
    kalan = kalan.minus(pay);
    if (kalan.lte(0)) break;
  }
  return vergi;
}

/** Asgari ücret matrahının, ayrı tutulan asgari kümülatifine göre vergisi. */
export function asgariIstisnaPotansiyeli(auDevir: Sayi, p: ParametreSeti): Decimal {
  return gelirVergisi(auDevir, p.asgariGvMatrahi, p.gvDilimleri);
}

/** min(vergi(A.Ü. devir, asgari matrah), hesaplanan GV). */
export function asgariGvIstisnasi(auDevir: Sayi, gv: Sayi, p: ParametreSeti): Decimal {
  return min(asgariIstisnaPotansiyeli(auDevir, p), D(gv));
}

/** Asgari brütü aşan kısım × damga oranı; ay toplam brütü üzerinden tek seferde. */
export function damgaVergisi(brutToplam: Sayi, p: ParametreSeti): Decimal {
  return max(D(brutToplam).minus(p.asgariBrut), SIFIR).times(p.damgaOrani);
}
