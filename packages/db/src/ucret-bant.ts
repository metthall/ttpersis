/**
 * Ücret kademeleri ve bantları: saf hesap. Bant konumu (compa-ratio) = aylık ücret / bandın ortası.
 * Net ücret yalnız net bantla, brüt ücret yalnız brüt bantla karşılaştırılır; çeviri yapılmaz.
 * Notların ve oranların başlangıç değerleri tasarım önerisidir, kullanıcı değiştirir.
 */
import { D, Decimal } from "@bordro/motor";

export const HARFLER = ["A", "B", "C", "D"] as const;
export type Harf = (typeof HARFLER)[number];
export const HARF_ADI: Record<Harf, string> = { A: "Beklentinin çok üstünde", B: "Beklentinin üstünde", C: "Beklentiyi karşılıyor", D: "Beklentinin altında" };

export interface UcretBandi { altKurus: number; ortaKurus: number; ustKurus: number }
export type Tahakkuk = "NET" | "BRÜT";
export interface BantKaydi extends UcretBandi { yururluk: string; tahakkukSekli: Tahakkuk }
export interface UcretKademesi { id: number; kod: string; ad: string; sira: number; /** Yeniden eskiye */ bantlar: BantKaydi[] }
export interface GorevSatiri { anahtar: string; ad: string; kisi: number; kademeId: number | null }
export interface UcretYapisi { kademeler: UcretKademesi[]; gorevler: GorevSatiri[] }

/** Bandın alt, orta ve üst bölgesi: ortanın %90'ından düşük, %90–110 arası, %110'dan yüksek. */
export const KONUMLAR = ["ALT", "ORTA", "UST"] as const;
export type BantKonumu = (typeof KONUMLAR)[number];
export const KONUM_ADI: Record<BantKonumu, string> = { ALT: "Bandın alt kısmı", ORTA: "Bandın ortası", UST: "Bandın üst kısmı" };

/** Aylık ücretin bant ortasına oranı, iki ondalık (1 = tam ortada). */
export const bantOrani = (aylikKurus: number, b: UcretBandi): number => D(aylikKurus).div(b.ortaKurus).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
export function bantKonumu(aylikKurus: number, b: UcretBandi): BantKonumu {
  const o = D(aylikKurus).div(b.ortaKurus);
  return o.lt("0.9") ? "ALT" : o.gt("1.1") ? "UST" : "ORTA";
}
/** Tarihte geçerli bant (yürürlüğü en yeni olan). */
export const gecerliBant = (k: UcretKademesi, tahakkuk: Tahakkuk, tarih: string): BantKaydi | null =>
  k.bantlar.filter((b) => b.tahakkukSekli === tahakkuk && b.yururluk <= tarih).sort((a, b) => (a.yururluk < b.yururluk ? 1 : -1))[0] ?? null;

/** Mevcut aylık ücretlerden bant önerisi: orta = ortanca, alt %20 altı, üst %20 üstü; 100 TL'ye yuvarlanır, alt sınır tabanın altına inmez. */
export function bantOner(ayliklar: readonly number[], tabanKurus = 0): UcretBandi | null {
  const s = ayliklar.filter((x) => x > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const o = Math.floor(s.length / 2), ortanca = s.length % 2 ? D(s[o]!) : D(s[o - 1]!).plus(s[o]!).div(2);
  const yuz = (x: Decimal): number => x.div(10_000).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(10_000).toNumber();
  const altKurus = Math.max(yuz(ortanca.times("0.8")), tabanKurus), ortaKurus = Math.max(yuz(ortanca), altKurus);
  return { altKurus, ortaKurus, ustKurus: Math.max(yuz(ortanca.times("1.2")), ortaKurus) };
}

export type ZamMatrisi = Record<Harf, Record<BantKonumu, string>>;
/** Araştırma raporundaki örnek tablo (yüzde). Resmî bir kural değildir. */
export const ORNEK_MATRIS: ZamMatrisi = {
  A: { ALT: "38", ORTA: "32", UST: "26" }, B: { ALT: "31", ORTA: "28", UST: "24" }, C: { ALT: "25", ORTA: "24", UST: "22" }, D: { ALT: "5", ORTA: "5", UST: "0" },
};

/** Terfi önerisi: hedef bandın altı ile mevcut ücret + artışın yüksek olanı, tam TL'ye yuvarlanmış. */
export const TERFI_ARTIS = 15;
export const terfiOnerisi = (aylikKurus: number, hedefAltKurus: number | null): number =>
  Math.max(D(aylikKurus).times(100 + TERFI_ARTIS).div(10_000).toDecimalPlaces(0, Decimal.ROUND_CEIL).times(100).toNumber(), hedefAltKurus ?? 0);
