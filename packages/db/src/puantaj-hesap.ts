/**
 * Puantaj gün ve ay hesabı (saf; arayüz de kullanır: `@bordro/db/puantaj-hesap`). Süreler dakika.
 * Kural (yol haritası Faz 10a): mesai = ay toplam saati (en yakın yarım saate) − (norm + mola).
 * Günlük kırpma yalnız onaylanan günde uygulanır; onaylanmayan günde ham süre esastır (`kirpma` parametresi önizlemedir).
 * Henüz yok: eksi bakiye deposu.
 * Sonuç yalnız gösterimdir; bordroya yazılmaz.
 */

export interface PuantajKurallari {
  /** Çalışılan ve Gİ günü için norm */
  normDk: number;
  /** Bu süre ve üzeri gün "çalışılan gün" sayılır */
  calismaEsigiDk: number;
  uzunMolaEsigiDk: number;
  uzunMolaDk: number;
  kisaMolaEsigiDk: number;
  kisaMolaDk: number;
  /** Bunun altındaki çalışılan gün istisna listesinde görünür */
  kisaGunDk: number;
  /** Ay toplamı en yakın bu katsayıya yuvarlanır (0 = yuvarlama yok) */
  yuvarlamaDk: number;
  /** Kırpılan süre bu ve üzeriyse gün onay listesinde renkle işaretlenir */
  kirpmaUyariEsigiDk: number;
}

export type KirpmaKarari = "ONAY" | "RET";
export type DuzeltmeKaynagi = "E-POSTA" | "TELEFON" | "YAZILI" | "DİĞER";
export const DUZELTME_KAYNAKLARI: readonly DuzeltmeKaynagi[] = ["E-POSTA", "TELEFON", "YAZILI", "DİĞER"];

export const VARSAYILAN_KURALLAR: PuantajKurallari = {
  normDk: 450, calismaEsigiDk: 60, uzunMolaEsigiDk: 540, uzunMolaDk: 90, kisaMolaEsigiDk: 180, kisaMolaDk: 60, kisaGunDk: 240, yuvarlamaDk: 30, kirpmaUyariEsigiDk: 30,
};

/** Bilinen gün kodları; listede olmayan kod ham haliyle gösterilir (anlamı tanımlanmamış). */
export const GUN_KODLARI: Record<string, string> = {
  "Hİ": "Hafta tatili", "Yİ": "Yıllık izin", R: "Rapor", "Aİ": "Alacak izin", "Kİ": "Kısmi gelen (basım beklenmez)",
  "Gİ": "Günlük izin (haftadaki ikinci tatil)", "Üİ": "Ücretsiz izin", DZ: "Devamsız",
  "Bİ": "Bayram izni", "Mİ": "Mazeret izni", "Dİ": "Doğum / babalık izni", "Cİ": "Cenaze izni", "Eİ": "Evlilik izni",
};
/** Kaynak dosyaya hatalı girilmiş kodlar (kullanıcı, 2026-12-06): ham kayıtta kalır, görünümde ve hesapta yok sayılır. */
export const YOK_SAYILAN_KODLAR: ReadonlySet<string> = new Set(["RR", "Ü"]);
export const GUNLUK_IZIN = "Gİ";
/** Basım beklenmeyen kodlar dışındaki bir kodla birlikte basım gelmesi çelişkidir. */
const BASIMLI_KOD = new Set(["Kİ"]);

export interface HamGun {
  giris: string | null;
  cikis: string | null;
  kod: string | null;
  /** Kırpma kararı (yoksa karar bekliyor) */
  kirpma?: KirpmaKarari | null;
}

export type Istisna = "EKSİK_BASIM" | "KOD_VE_BASIM" | "KISA_GÜN" | "BASIM_YOK";
export const ISTISNA_ADI: Record<Istisna, string> = {
  "EKSİK_BASIM": "Eksik basım", KOD_VE_BASIM: "İzin kodu ve basım birlikte", "KISA_GÜN": "Kısa gün", BASIM_YOK: "Basım ve kod yok",
};

export interface GunSonucu {
  /** Giriş ve çıkış varsa çalışma süresi (gece aşan vardiya dahil) */
  sureDk: number | null;
  /** Kırpmasız süre ve kuralın kırpacağı dakika (kırpılacak bir şey yoksa 0) */
  hamDk: number | null;
  kirpFarkDk: number;
  calisilan: boolean;
  molaDk: number;
  normDk: number;
  mola: "UZUN" | "KISA" | null;
  istisna: Istisna | null;
}

export function saatDk(s: string): number {
  const [h, d] = s.split(":");
  return Number(h) * 60 + Number(d);
}

/** 570 → "9:30", -90 → "-1:30" */
export function dkMetni(dk: number): string {
  const m = Math.abs(Math.round(dk));
  return `${dk < 0 ? "-" : ""}${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/** Önerilen günlük kırpma: 8:00–8:59 → 8:00, 12:00–13:59 → 12:00; diğer süreler aynı. */
export function kirpDk(dk: number): number {
  return dk >= 480 && dk < 540 ? 480 : dk >= 720 && dk < 840 ? 720 : dk;
}

export function gunHesapla(g: HamGun, k: PuantajKurallari, kirpma = false): GunSonucu {
  const bos: GunSonucu = { sureDk: null, hamDk: null, kirpFarkDk: 0, calisilan: false, molaDk: 0, normDk: g.kod === GUNLUK_IZIN ? k.normDk : 0, mola: null, istisna: null };
  if (!g.giris && !g.cikis) return g.kod ? bos : { ...bos, istisna: "BASIM_YOK" };
  const celiski = !!g.kod && !BASIMLI_KOD.has(g.kod);
  if (!g.giris || !g.cikis) return { ...bos, istisna: celiski ? "KOD_VE_BASIM" : "EKSİK_BASIM" };
  const hamDk = (saatDk(g.cikis) - saatDk(g.giris) + 1440) % 1440;
  const kirpFarkDk = hamDk - kirpDk(hamDk);
  const sureDk = g.kirpma === "ONAY" || (kirpma && g.kirpma !== "RET") ? hamDk - kirpFarkDk : hamDk;
  const calisilan = sureDk >= k.calismaEsigiDk;
  const mola = !calisilan ? null : sureDk >= k.uzunMolaEsigiDk ? "UZUN" : sureDk >= k.kisaMolaEsigiDk ? "KISA" : null;
  const molaDk = mola === "UZUN" ? k.uzunMolaDk : mola === "KISA" ? k.kisaMolaDk : 0;
  const istisna: Istisna | null = celiski ? "KOD_VE_BASIM" : sureDk < k.kisaGunDk ? "KISA_GÜN" : null;
  return { sureDk, hamDk, kirpFarkDk, calisilan, molaDk, normDk: (calisilan ? k.normDk : 0) + bos.normDk, mola, istisna };
}

export interface AySonucu {
  /** Çalışılan gün */
  cg: number;
  /** Ham toplam süre ve yuvarlanmış hali */
  toplamDk: number;
  csDk: number;
  uzunMolaGun: number;
  kisaMolaGun: number;
  normDk: number;
  molaDk: number;
  /** csDk − (normDk + molaDk) */
  mesaiDk: number;
  eksikBasim: number;
  istisna: number;
  kodlar: Record<string, number>;
}

export function ayHesapla(gunler: Array<HamGun | null | undefined>, k: PuantajKurallari, kirpma = false): AySonucu {
  const s: AySonucu = { cg: 0, toplamDk: 0, csDk: 0, uzunMolaGun: 0, kisaMolaGun: 0, normDk: 0, molaDk: 0, mesaiDk: 0, eksikBasim: 0, istisna: 0, kodlar: {} };
  for (const g of gunler) {
    if (!g) continue;
    const r = gunHesapla(g, k, kirpma);
    if (g.kod) s.kodlar[g.kod] = (s.kodlar[g.kod] ?? 0) + 1;
    if (r.istisna) s.istisna++;
    if (r.istisna === "EKSİK_BASIM") s.eksikBasim++;
    if (r.calisilan) s.cg++;
    if (r.mola === "UZUN") s.uzunMolaGun++;
    if (r.mola === "KISA") s.kisaMolaGun++;
    s.toplamDk += r.sureDk ?? 0;
    s.normDk += r.normDk;
    s.molaDk += r.molaDk;
  }
  s.csDk = k.yuvarlamaDk > 0 ? Math.round(s.toplamDk / k.yuvarlamaDk) * k.yuvarlamaDk : s.toplamDk;
  s.mesaiDk = s.csDk - s.normDk - s.molaDk;
  return s;
}
