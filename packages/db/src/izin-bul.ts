/**
 * Puantajdaki izin kodlarından izin dönemi bulma (saf; `@bordro/db/izin-bul`).
 * R, Üİ, DZ prim gününü düşürür: dönem yalnız art arda kod yazan günlerdir, aradaki tatil ya da çalışma böler (kullanıcı, 2026-12-30).
 * Dİ, Cİ ve Eİ ücretlidir: aradaki tatil bölmez, çalışılan gün böler. Süreleri `resmiSure` ile karşılaştırılır.
 * Yİ ve Aİ kuralı (kullanıcı, 2026-12-24): iki izin günü arasında tek gün varsa (çalışma, rapor, başka izin) dönem bölünmez; iki gün ve üzeri
 * boşlukta bölünür. Boşluğun tamamı hafta tatili ya da bayramsa kaç gün olursa olsun bölünmez. Gün sayısı yalnız kod yazan günlerdir.
 */
import { tatilMi } from "./tatil.js";

export const IZIN_KODU_TURU = { "Yİ": "YILLIK", "Aİ": "ALACAK", R: "RAPOR", "Üİ": "ÜCRETSİZ", DZ: "DEVAMSIZLIK", "Dİ": "MAZERET", "Cİ": "MAZERET", "Eİ": "MAZERET" } as const;
export type PuantajIzinKodu = keyof typeof IZIN_KODU_TURU;
/** Boşluk kuralı: ESNEK tek gün ve tatil bölmez, TATIL yalnız tatil bölmez, KESIN her boşluk böler. */
export type BoslukKurali = "ESNEK" | "TATIL" | "KESIN";
export const KOD_KURALI: Record<PuantajIzinKodu, BoslukKurali> = { "Yİ": "ESNEK", "Aİ": "ESNEK", R: "KESIN", "Üİ": "KESIN", DZ: "KESIN", "Dİ": "TATIL", "Cİ": "TATIL", "Eİ": "TATIL" };

/**
 * Ücretli mazeret izninin yasal süresi (4857 s. K. ek m.2): eşin doğumu 10 gün (7578 s. K. m.16, 01.05.2026; öncesi 5), ölüm ve evlenme 3 gün.
 * AÇIK: iş günü mü takvim günü mü olduğu kanunda yazmaz; kod yazan günler sayılır. 01.05.2026 öncesi doğumda sürenin hangisi olduğu.
 */
export function resmiSure(kod: PuantajIzinKodu, baslangic: string): number | null {
  return kod === "Dİ" ? (baslangic >= "2026-05-01" ? 10 : 5) : kod === "Cİ" || kod === "Eİ" ? 3 : null;
}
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
export function izinDonemleri(gunler: readonly string[], gun: (t: string) => PuantajGunu | null | undefined, ayir: (t: string) => boolean = () => false, kural: BoslukKurali = "ESNEK"): IzinDonemi[] {
  const l: IzinDonemi[] = [];
  for (const t of gunler) {
    const son = l.at(-1);
    if (son) {
      const a = gunNo(son.bitis), b = gunNo(t);
      const bosluk = b - a - 1;
      const ara = bosluk <= EN_UZUN_TATIL ? Array.from({ length: bosluk }, (_, i) => tarih(a + 1 + i)) : null;
      const calisilan = ara?.filter((x) => !tatilGunuMu(x, gun(x)));
      if (ara && calisilan && !ara.some(ayir) && (bosluk === 0 || (kural !== "KESIN" && !calisilan.length) || (kural === "ESNEK" && bosluk === 1))) {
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
