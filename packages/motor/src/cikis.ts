/**
 * İşten çıkış hesapları: kıdem, ihbar, kullanılmayan yıllık izin ücreti.
 * Python `bordro/cikis.py` ile birebir aynıdır (kurallar ve kaynaklar orada). Tarihler "YYYY-AA-GG".
 */
import { kidemTavani, parametre } from "./parametreler.js";
import { D, Decimal, SIFIR, r2, type Sayi } from "./yuvarlama.js";

export interface HizmetSuresi {
  yil: number;
  ay: number;
  gun: number;
}

const parcala = (t: string) => t.slice(0, 10).split("-").map(Number) as [number, number, number];
const ayinGunu = (yil: number, ay: number) => new Date(Date.UTC(yil, ay, 0)).getUTCDate();

/** Başlangıç ve çıkış günü dahil takvim farkı (yıl, ay, gün). */
export function hizmetSuresi(bas: string, bit: string): HizmetSuresi {
  if (bit.slice(0, 10) < bas.slice(0, 10)) return { yil: 0, ay: 0, gun: 0 };
  const [by, ba, bg] = parcala(bas);
  const [ty, ta, tg] = parcala(bit);
  const son = new Date(Date.UTC(ty, ta - 1, tg + 1));
  const sy = son.getUTCFullYear(), sa = son.getUTCMonth() + 1, sg = son.getUTCDate();
  let yil = sy - by, ay = sa - ba, gun = sg - bg;
  if (gun < 0) {
    ay -= 1;
    gun += sa === 1 ? ayinGunu(sy - 1, 12) : ayinGunu(sy, sa - 1);
  }
  if (ay < 0) {
    yil -= 1;
    ay += 12;
  }
  return { yil, ay, gun };
}

export const toplamAy = (s: HizmetSuresi): Decimal => D(s.yil * 12 + s.ay).plus(D(s.gun).div(30));

/** 4857 m.17: <6 ay 14, <18 ay 28, <36 ay 42, üstü 56 gün. */
export function ihbarGunu(s: HizmetSuresi): number {
  const ay = toplamAy(s);
  if (ay.lt(6)) return 14;
  if (ay.lt(18)) return 28;
  if (ay.lt(36)) return 42;
  return 56;
}

export interface KidemSonuc {
  sure: HizmetSuresi;
  esasUcret: Decimal;
  tavan: Decimal;
  brut: Decimal;
  damga: Decimal;
  net: Decimal;
}

export function kidemTazminati(bas: string, bit: string, giydirilmisBrut: Sayi): KidemSonuc {
  const sure = hizmetSuresi(bas, bit);
  const [y, a] = parcala(bit);
  const tavan = kidemTavani(y, a);
  const esas = Decimal.min(D(giydirilmisBrut), tavan);
  const brut = r2(esas.times(sure.yil).plus(esas.times(sure.ay).div(12)).plus(esas.times(sure.gun).div(365)));
  const damga = r2(brut.times(parametre(y, a).damgaOrani));
  return { sure, esasUcret: esas, tavan, brut, damga, net: brut.minus(damga) };
}

export function ihbarTazminati(sure: HizmetSuresi, giydirilmisBrut: Sayi, gun?: number | null): { gun: number; tutar: Decimal } {
  const g = gun == null ? ihbarGunu(sure) : gun;
  return { gun: g, tutar: r2(D(giydirilmisBrut).div(30).times(g)) };
}

/** Kullanılmayan yıllık izin ücreti: aylık / 30 × gün. */
export function izinUcreti(aylik: Sayi, gun: Sayi): Decimal {
  return D(gun).gt(0) ? r2(D(aylik).div(30).times(D(gun))) : SIFIR;
}

/** Şirket kuralı; Python cikis.tazminat_ucret_bilesenleri ile eşit. */
export function tazminatUcretBilesenleri(aylik: Sayi, yemek: Sayi, primler: ReadonlyArray<{ brut: Sayi; dahil: boolean }>, satis: boolean) {
  const uygun = primler.filter(p => satis && p.dahil && D(p.brut).gt(1000));
  const ortalama = uygun.length ? r2(uygun.reduce((t, p) => t.plus(p.brut), D(0)).div(uygun.length)) : D(0);
  return { aySayisi: uygun.length, ortalama, giydirilmis: r2(D(aylik).plus(yemek).plus(ortalama)) };
}
