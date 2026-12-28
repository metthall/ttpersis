/**
 * Puantajdaki izin kodlarından (Yİ, Aİ) izin dönemi bulma (saf; `@bordro/db/izin-bul`).
 * Kural (kullanıcı, 2026-12-24): iki izin günü arasında tek gün varsa (çalışma, rapor, başka izin) dönem bölünmez; iki gün ve üzeri
 * boşlukta bölünür. Boşluğun tamamı hafta tatili ya da bayramsa kaç gün olursa olsun bölünmez. Gün sayısı yalnız kod yazan günlerdir.
 */
import { tatilMi } from "./tatil.js";

export const IZIN_KODU_TURU = { "Yİ": "YILLIK", "Aİ": "ALACAK" } as const;
export type PuantajIzinTuru = (typeof IZIN_KODU_TURU)[keyof typeof IZIN_KODU_TURU];
/** Bundan uzun boşluk tamamı tatil olsa da bölünür (en uzun bayram birleşmesinin üstünde). */
export const EN_UZUN_TATIL = 15;

export interface PuantajGunu { giris: string | null; cikis: string | null; kod: string | null }
export interface IzinDonemi {
  baslangic: string;
  bitis: string;
  /** Kodun yazdığı gün sayısı */
  gun: number;
  /** Dönemin içinde kalan, tatil olmayan günler */
  aradaki: string[];
}

const TATIL_KODLARI = new Set(["Hİ", "Gİ", "Bİ"]);
const gunNo = (t: string) => Date.parse(`${t}T00:00:00Z`) / 86_400_000;
const tarih = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** Çalışılmayan hafta tatili / bayram. Puantajda kaydı olmayan günde yalnız Pazar ve resmî tatil tatil sayılır. */
export function tatilGunuMu(t: string, g: PuantajGunu | null | undefined): boolean {
  if (g?.giris || g?.cikis) return false;
  if (g?.kod) return TATIL_KODLARI.has(g.kod);
  return new Date(`${t}T00:00:00Z`).getUTCDay() === 0 || tatilMi(t);
}

/** Sıralı izin günleri arasındaki boşluklar (ilk, son gün): dönem kuralı için okunması gereken günler. */
export function bosluklar(gunler: readonly string[]): Array<[string, string]> {
  const l: Array<[string, string]> = [];
  for (let i = 1; i < gunler.length; i++) {
    const a = gunNo(gunler[i - 1]!), b = gunNo(gunler[i]!);
    if (b - a > 1 && b - a - 1 <= EN_UZUN_TATIL) l.push([tarih(a + 1), tarih(b - 1)]);
  }
  return l;
}

/** @param gunler aynı türün sıralı, tekrarsız izin günleri. @param ayir bu gün kayıtlı başka izne aitse dönem orada kesilir. */
export function izinDonemleri(gunler: readonly string[], gun: (t: string) => PuantajGunu | null | undefined, ayir: (t: string) => boolean = () => false): IzinDonemi[] {
  const l: IzinDonemi[] = [];
  for (const t of gunler) {
    const son = l.at(-1);
    if (son) {
      const a = gunNo(son.bitis), b = gunNo(t);
      const bosluk = b - a - 1;
      const ara = bosluk <= EN_UZUN_TATIL ? Array.from({ length: bosluk }, (_, i) => tarih(a + 1 + i)) : null;
      const calisilan = ara?.filter((x) => !tatilGunuMu(x, gun(x)));
      if (ara && calisilan && !ara.some(ayir) && (bosluk <= 1 || !calisilan.length)) {
        son.bitis = t;
        son.gun++;
        son.aradaki.push(...calisilan);
        continue;
      }
    }
    l.push({ baslangic: t, bitis: t, gun: 1, aradaki: [] });
  }
  return l;
}

export interface KayitliIzin { tur: string; baslangic: string; bitis: string; puantajdan?: boolean }
const icinde = (dis: KayitliIzin, ic: KayitliIzin) =>
  dis.puantajdan === true && dis.tur !== ic.tur && ic.baslangic === ic.bitis && dis.baslangic < ic.baslangic && ic.bitis < dis.bitis;
/** Kesişen iki izin birlikte durabilir mi: puantajdan gelen dönemin içindeki tek günlük başka tür izin (dönemi bölmeyen gün). */
export const birlikteOlur = (a: KayitliIzin, b: KayitliIzin): boolean => icinde(a, b) || icinde(b, a);
export const kesisir = (a: { baslangic: string; bitis: string }, b: { baslangic: string; bitis: string }): boolean => a.baslangic <= b.bitis && a.bitis >= b.baslangic;
