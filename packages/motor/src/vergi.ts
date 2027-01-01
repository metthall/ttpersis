/** GV/istisna ham Decimal, damga vergisi ayrı kuruşlanmış Decimal döner. */
import type { ParametreSeti } from "./parametreler.js";
import { D, SIFIR, max, min, r2, type Decimal, type Sayi } from "./yuvarlama.js";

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

/** Hesap dökümü; mevcut vergi dilimleri değişmeden gösterilir. */
export function gelirVergisiDokumu(devir: Sayi, matrah: Sayi, dilimler: ParametreSeti['gvDilimleri']) {
  let kalan = D(matrah), konum = D(devir), alt = D(0);
  const sonuc: Array<{ alt: string; ust: string; oran: string; matrah: string; vergi: string }> = [];
  for (const [ust, oran] of dilimler) {
    if (kalan.lte(0)) break;
    if (konum.lt(ust)) {
      const pay = min(ust.minus(konum), kalan);
      sonuc.push({ alt: alt.toFixed(2), ust: ust.toFixed(2), oran: oran.times(100).toString(), matrah: pay.toFixed(2), vergi: pay.times(oran).toFixed(2) });
      konum = konum.plus(pay); kalan = kalan.minus(pay);
    }
    alt = ust;
  }
  return sonuc;
}

/** Asgari ücret matrahının, ayrı tutulan asgari kümülatifine göre vergisi. */
export function asgariIstisnaPotansiyeli(auDevir: Sayi, p: ParametreSeti): Decimal {
  return gelirVergisi(auDevir, p.asgariGvMatrahi, p.gvDilimleri);
}

/** min(vergi(A.Ü. devir, asgari matrah), hesaplanan GV). */
export function asgariGvIstisnasi(auDevir: Sayi, gv: Sayi, p: ParametreSeti): Decimal {
  return min(asgariIstisnaPotansiyeli(auDevir, p), D(gv));
}

/** Zirve: toplamın vergisi ve asgari istisnası ayrı kuruşlanır, sonra çıkarılır. */
export function damgaVergisi(brutToplam: Sayi, p: ParametreSeti): Decimal {
  return max(r2(D(brutToplam).times(p.damgaOrani)).minus(r2(p.asgariBrut.times(p.damgaOrani))), SIFIR);
}
