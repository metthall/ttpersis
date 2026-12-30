/** Kariyer basamakları, performans notu, yedekleme ve işten ayrılma oranı: ortak tipler ve saf kurallar. */
import type { Harf } from "./ucret-bant.js";

export interface KariyerAdimi {
  id: number; kaynakAnahtar: string; kaynakAd: string; hedefAnahtar: string; hedefAd: string;
  /** Görevde en az bu kadar ay */
  minAy: number; minHarf: Harf | null; sart: string | null;
}
export type KariyerAdimGirdisi = { id?: number; kaynak: string; hedef: string; minAy: number; minHarf: Harf | null; sart: string | null };
export type KariyerEksigi = "SURE" | "NOT_YOK" | "NOT_DUSUK";
export const EKSIK_ADI: Record<KariyerEksigi, string> = { SURE: "Süre dolmadı", NOT_YOK: "Performans notu yok", NOT_DUSUK: "Notu yetersiz" };

/** Boş liste: süre ve not koşulu tamam. Yazılı ek şart (`sart`) burada denetlenmez, ekranda hatırlatılır. */
export function adimEksikleri(k: { gorevAy: number; harf: Harf | null }, a: { minAy: number; minHarf: Harf | null }): KariyerEksigi[] {
  const e: KariyerEksigi[] = [];
  if (k.gorevAy < a.minAy) e.push("SURE");
  if (a.minHarf) { if (!k.harf) e.push("NOT_YOK"); else if (k.harf > a.minHarf) e.push("NOT_DUSUK"); }
  return e;
}

interface Kisi { personelId: number; firmaId: number; firmaKod: string; ad: string; soyad: string; sicilNo: string | null; lokasyonAd: string | null; gorev: string | null }
export interface KariyerAdayi extends Kisi {
  adimId: number; hedefAd: string; gorevBaslangic: string; gorevAy: number; harf: Harf | null; harfYil: number | null; sart: string | null; eksikler: KariyerEksigi[];
  /** Ücret izni yoksa boş. Aylık tutarlar; net ve brüt karıştırılmaz. */
  ucret: { tahakkukSekli: "NET" | "BRÜT"; aylikKurus: number; hedefAltKurus: number | null; oneriKurus: number; bantOrani: number | null } | null;
  /** Notu A ya da B, bandının alt kısmında ve 24 aydır aynı görevde: ayrılma riski. */
  risk: boolean;
  /** Kısmi süreli: ücreti tam zamanlı bantla karşılaştırılmaz, terfi önerisi yalnız artış oranından gelir. */
  kismi: boolean;
}
export interface PerformansSatiri extends Kisi { harf: Harf | null; aciklama: string | null; oncekiHarf: Harf | null }
export interface PerformansGirdisi { personelId: number; harf: Harf | null; aciklama: string | null }

export type Hazirlik = "HAZIR" | "GELISIYOR";
export const HAZIRLIK_ADI: Record<Hazirlik, string> = { HAZIR: "Şimdi hazır", GELISIYOR: "1-2 yılda hazır" };
export interface HalefAdayi { personelId: number; ad: string; firmaKod: string; gorev: string | null; lokasyonAd: string | null; hazirlik: Hazirlik; aciklama: string | null; harf: Harf | null; ayrildi: boolean; /** Bu görevi zaten yapıyor (ör. terfi etti): kendine yedek sayılmaz. */ gorevde: boolean }
export interface KritikGorev {
  id: number; firmaId: number; firmaKod: string; lokasyonId: number | null; lokasyonAd: string | null; gorevAnahtar: string; gorevAd: string; aciklama: string | null;
  /** Görevde çalışanlar (program kartlardan bulur) */
  gorevdekiler: string[]; adaylar: HalefAdayi[];
}
export type KritikGorevGirdisi = { id?: number; firmaId: number; lokasyonId: number | null; gorev: string; aciklama: string | null };
export const hazirAdayVar = (k: KritikGorev): boolean => k.adaylar.some((a) => a.hazirlik === "HAZIR" && !a.ayrildi && !a.gorevde);
/** Şimdi hazır en az bir adayı olan kritik görevlerin yüzdesi. */
export const yedekGucu = (l: readonly KritikGorev[]): number | null => (l.length ? Math.round((l.filter(hazirAdayVar).length / l.length) * 100) : null);

/**
 * İşten ayrılma oranı = ayrılan / ortalama çalışan × 100; ortalama = (dönem başı + dönem sonu) / 2 (Rapor Merkezi'ndeki devir raporuyla aynı tanım).
 * Fark: grup içi nakil, statü değişikliği ve işyeri devri (16, 21, 34) ile başka kartı süren kişinin kapanan kartı ayrılma sayılmaz.
 */
export interface AyrilmaSatiri {
  tur: "TOPLAM" | "FIRMA" | "LOKASYON" | "GOREV" | "AY"; ad: string; firmaKod: string | null;
  bas: number; son: number; ayrilan: number; kendi: number; isveren: number; diger: number; ilk90: number; ilkYil: number; nakil: number;
}
export const ayrilmaOrani = (s: Pick<AyrilmaSatiri, "bas" | "son">, n: number): number | null => { const o = (s.bas + s.son) / 2; return o > 0 ? Math.round((n / o) * 1000) / 10 : null; };
/** SGK çıkış kodları: işçinin isteğiyle ve işverence biten sözleşmeler; 29, 2021/9 sayılı Genelge ile 42-50'ye bölünmeden önceki çıkışlarda geçer; kalanlar (emeklilik, ölüm, askerlik, süre bitimi…) "diğer". AÇIK: sınıflama bize aittir. */
export const KENDI_ISTEGI = ["02", "03", "13", "23", "24", "25", "33", "38"] as const;
export const ISVEREN_FESHI = ["01", "04", "15", "17", "18", "26", "27", "28", "29", "42", "43", "44", "45", "46", "47", "48", "49", "50"] as const;
export const NAKIL_KODLARI = ["16", "21", "34", "NAKİL"] as const;

/** "sicil <sekme|;|,|boşluk> harf" satırları; sicili listede bir kez bulunmayan satır hatalı sayılır. */
export function notlariOku(metin: string, kisiler: readonly PerformansSatiri[]): { notlar: PerformansGirdisi[]; hatalar: string[] } {
  const sicil = new Map<string, PerformansSatiri[]>();
  for (const k of kisiler) if (k.sicilNo?.trim()) sicil.set(k.sicilNo.trim(), [...(sicil.get(k.sicilNo.trim()) ?? []), k]);
  const notlar = new Map<number, PerformansGirdisi>(), hatalar: string[] = [];
  metin.split(/\r?\n/).forEach((s, i) => {
    if (!s.trim()) return;
    const m = /^\s*(.+?)[\t;, ]+([A-Da-d])\s*$/.exec(s), l = m ? sicil.get(m[1]!.trim()) : undefined, no = `${i + 1}. satır`;
    if (!m) hatalar.push(`${no}: "sicil not" biçiminde değil`);
    else if (!l) hatalar.push(`${no}: ${m[1]!.trim()} sicili bulunamadı`);
    else if (l.length > 1) hatalar.push(`${no}: ${m[1]!.trim()} sicili ${l.length} kişide var, üstten firmayı seçin`);
    else if (notlar.has(l[0]!.personelId)) hatalar.push(`${no}: ${m[1]!.trim()} sicili ikinci kez yazılmış`);
    else notlar.set(l[0]!.personelId, { personelId: l[0]!.personelId, harf: m[2]!.toUpperCase() as Harf, aciklama: l[0]!.aciklama });
  });
  return { notlar: [...notlar.values()], hatalar };
}
