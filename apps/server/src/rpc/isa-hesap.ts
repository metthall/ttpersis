/**
 * İş analizi hesapları (saf, veritabanına dokunmaz).
 * Aylık saat = standart süre (dk/birim) × aylık hacim / 60. FTE = aylık saat / aylık kapasite (varsayılan 150 saat).
 * Doluluk = rolün aylık saati / (kişi sayısı × kapasite); kişi sayısı organizasyondaki göreve bağlı aktif personelden gelir.
 * Gölge iş = göreve (görev maddesine) bağlı olmayan thread.
 */
export const VARSAYILAN_KAPASITE = 150;
export type Sinif = "KD" | "IG" | "KDS";
export type Otomasyon = "DUSUK" | "ORTA" | "YUKSEK";

export interface ThreadGirdi { id: number; kod: string; ad: string; gorevId: number; suresDk: number; hacim: number; sinif: Sinif; otomasyon: Otomasyon; maddeId: number | null; surecId: number }
export interface GorevGirdi { id: number; kod: string; ad: string; kisi: number }

export const threadSaat = (t: { suresDk: number; hacim: number }): number => ((Number(t.suresDk) || 0) * (Number(t.hacim) || 0)) / 60;
export const fteHesapla = (saat: number, kapasite = VARSAYILAN_KAPASITE): number => (kapasite > 0 ? saat / kapasite : 0);
export const golgeMi = (t: { maddeId: number | null }): boolean => t.maddeId === null;

export interface RaporSonucu {
  kapasite: number;
  ozet: { thread: number; saat: number; fte: number; golgeSayi: number; golgeSaat: number; kdsSaat: number; kdsPay: number; yuksekOtomasyonSaat: number; yuksekOtomasyonPay: number };
  gorevler: { id: number; kod: string; ad: string; kisi: number; thread: number; saat: number; fte: number; doluluk: number | null }[];
  siniflar: Record<Sinif, { saat: number; pay: number }>;
  otomasyon: Record<Otomasyon, { saat: number; pay: number }>;
  golge: { id: number; kod: string; ad: string; gorev: string; saat: number }[];
}

export function raporHesapla(threadler: ThreadGirdi[], gorevler: GorevGirdi[], kapasite = VARSAYILAN_KAPASITE): RaporSonucu {
  const saatli = threadler.map((t) => ({ ...t, saat: threadSaat(t) }));
  const toplam = saatli.reduce((s, t) => s + t.saat, 0);
  const grup = <K extends string>(anahtarlar: K[], al: (t: (typeof saatli)[number]) => K) =>
    Object.fromEntries(anahtarlar.map((k) => {
      const saat = saatli.filter((t) => al(t) === k).reduce((s, t) => s + t.saat, 0);
      return [k, { saat, pay: toplam ? saat / toplam : 0 }];
    })) as Record<K, { saat: number; pay: number }>;
  const siniflar = grup<Sinif>(["KD", "IG", "KDS"], (t) => t.sinif);
  const otomasyon = grup<Otomasyon>(["DUSUK", "ORTA", "YUKSEK"], (t) => t.otomasyon);
  const gorevSatirlari = gorevler.map((g) => {
    const gt = saatli.filter((t) => t.gorevId === g.id);
    const saat = gt.reduce((s, t) => s + t.saat, 0);
    return { id: g.id, kod: g.kod, ad: g.ad, kisi: g.kisi, thread: gt.length, saat, fte: fteHesapla(saat, kapasite), doluluk: g.kisi > 0 ? saat / (g.kisi * kapasite) : null };
  }).filter((g) => g.thread > 0).sort((a, b) => (b.doluluk ?? -1) - (a.doluluk ?? -1) || b.saat - a.saat);
  const ad = new Map(gorevler.map((g) => [g.id, g.ad]));
  const golge = saatli.filter(golgeMi).map((t) => ({ id: t.id, kod: t.kod, ad: t.ad, gorev: ad.get(t.gorevId) ?? "", saat: t.saat })).sort((a, b) => b.saat - a.saat);
  return {
    kapasite,
    ozet: {
      thread: saatli.length, saat: toplam, fte: fteHesapla(toplam, kapasite), golgeSayi: golge.length, golgeSaat: golge.reduce((s, t) => s + t.saat, 0),
      kdsSaat: siniflar.KDS.saat, kdsPay: siniflar.KDS.pay, yuksekOtomasyonSaat: otomasyon.YUKSEK.saat, yuksekOtomasyonPay: otomasyon.YUKSEK.pay,
    },
    gorevler: gorevSatirlari, siniflar, otomasyon, golge,
  };
}

export interface AdimGirdi { sira: number; etiket: string; birimId: number | null; beklemeSaat: number }
/** Pipeline: devir = önceki adımdan farklı birim; bekleme toplamı ve en uzun beş bekleme. */
export function pipelineHesapla(adimlar: AdimGirdi[]) {
  const sirali = [...adimlar].sort((a, b) => a.sira - b.sira).map((a, i, d) => ({ ...a, devir: i > 0 && a.birimId !== null && d[i - 1]!.birimId !== null && a.birimId !== d[i - 1]!.birimId }));
  return {
    adimlar: sirali,
    adimSayisi: sirali.length,
    devirSayisi: sirali.filter((a) => a.devir).length,
    toplamBeklemeSaat: sirali.reduce((s, a) => s + (Number(a.beklemeSaat) || 0), 0),
    enUzunBeklemeler: sirali.filter((a) => a.beklemeSaat > 0).sort((a, b) => b.beklemeSaat - a.beklemeSaat).slice(0, 5),
  };
}
