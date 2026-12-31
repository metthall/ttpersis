/**
 * Norm Kadro saf hesaplamaları: FTE & uzun izin, çakışan izin birleştirme, doluluk oranı,
 * görev bazlı norm karşılaştırması (gizli pozisyon açığı), geçici destek (ödünç işgücü) matrisi,
 * bölgesel dengeleme önerileri, tam sayı kuruş fark maliyeti ve kırılım özetleri.
 * Veritabanına ve float para hesabına girmez; istemci ve sunucu aynı kodu paylaşır.
 */
import type {
  NormDengelemeOnerisi,
  NormDestekHareketi,
  NormGorevHedefGirdi,
  NormGorevSatiri,
  NormKadroKisi,
  NormKadroSatiri,
  NormKirilimSatiri,
} from "./tipler.js";

/** Uzun süreli izin eşiği (gün): bu ve üzeri rapor/ücretsiz/devamsızlıkta etkin FTE 0 sayılır. */
export const UZUN_IZIN_GUN_ESIGI = 15;
/** Kısmi süreli çalışan için varsayılan FTE katsayısı. */
export const KISMI_SURELI_FTE = 0.5;

const gunNo = (t: string): number =>
  Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10))) / 86_400_000;

export function kisiFteHesapla(
  sozlesmeTuru: string | null | undefined,
  izinGun = 0,
): { fte: number; etkinFte: number; uzunIzinli: boolean } {
  const fte = sozlesmeTuru === "KISMİ SÜRELİ" ? KISMI_SURELI_FTE : 1;
  const uzunIzinli = izinGun >= UZUN_IZIN_GUN_ESIGI;
  return { fte, etkinFte: uzunIzinli ? 0 : fte, uzunIzinli };
}

/**
 * Çakışan izin aralıklarını birleştirip `[bas, son]` dönemine kırparak tekil gün sayısını döndürür.
 * `bas` ve `son` dahil, YYYY-MM-DD biçimindedir.
 */
export function izinGunleriBirlesikHesapla(
  araliklar: ReadonlyArray<{ baslangic: string; bitis: string }>,
  bas: string,
  son: string,
): number {
  const donemBas = gunNo(bas);
  const donemSon = gunNo(son);
  if (donemBas > donemSon || !araliklar.length) return 0;

  const kirpilmis: Array<[number, number]> = [];
  for (const a of araliklar) {
    const b = Math.max(gunNo(a.baslangic.slice(0, 10)), donemBas);
    const e = Math.min(gunNo(a.bitis.slice(0, 10)), donemSon);
    if (b <= e) kirpilmis.push([b, e]);
  }
  if (!kirpilmis.length) return 0;

  kirpilmis.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let toplam = 0;
  let [aktifBas, aktifSon] = kirpilmis[0]!;
  for (let i = 1; i < kirpilmis.length; i++) {
    const [b, e] = kirpilmis[i]!;
    if (b <= aktifSon + 1) {
      if (e > aktifSon) aktifSon = e;
    } else {
      toplam += aktifSon - aktifBas + 1;
      aktifBas = b;
      aktifSon = e;
    }
  }
  toplam += aktifSon - aktifBas + 1;
  return toplam;
}

export function dolulukOraniHesapla(fiili: number, norm: number | null | undefined): number | null {
  if (norm === null || norm === undefined || norm <= 0) return null;
  return Math.round((fiili / norm) * 1000) / 10;
}

function yuvarlaFte(v: number): number {
  return Math.round(v * 10) / 10;
}

function gorevAnahtarYedek(ad: string | null | undefined): string {
  const s = (ad ?? "").trim().replace(/\s+/g, " ");
  return s ? s.toLocaleUpperCase("tr-TR") : "__BELIRSIZ__";
}

/**
 * Lokasyon × görev bazında hedef vs kayıtlı fiili vs etkin fiili kırılımını üretir.
 * `gizliAcik`: toplam fark >= 0 iken görevlerden en az birinde hedef > fiili (fark < 0) olması.
 */
export function gorevKarsilastir(
  hedefler: ReadonlyArray<NormGorevHedefGirdi>,
  kisiler: ReadonlyArray<NormKadroKisi>,
): { satirlar: NormGorevSatiri[]; gizliAcik: boolean } {
  const harita = new Map<
    string,
    {
      gorevAnahtar: string;
      gorevAd: string;
      hedefId: number | null;
      norm: number | null;
      kaynak: "DONEM" | "KALICI" | "YOK";
      fiili: number;
      etkinFiili: number;
      uzunIzinliSayisi: number;
    }
  >();

  for (const h of hedefler) {
    harita.set(h.gorevAnahtar, {
      gorevAnahtar: h.gorevAnahtar,
      gorevAd: h.gorevAd,
      hedefId: h.id,
      norm: h.norm,
      kaynak: h.kaynak,
      fiili: 0,
      etkinFiili: 0,
      uzunIzinliSayisi: 0,
    });
  }

  for (const k of kisiler) {
    const anahtar = k.gorevAnahtar ?? gorevAnahtarYedek(k.gorev);
    const ad = k.gorev?.trim() || "Görev belirtilmemiş";
    let r = harita.get(anahtar);
    if (!r) {
      r = {
        gorevAnahtar: anahtar,
        gorevAd: ad,
        hedefId: null,
        norm: null,
        kaynak: "YOK",
        fiili: 0,
        etkinFiili: 0,
        uzunIzinliSayisi: 0,
      };
      harita.set(anahtar, r);
    }
    r.fiili += 1;
    r.etkinFiili += k.etkinFte ?? (k.uzunIzinli ? 0 : k.fte ?? 1);
    if (k.uzunIzinli) r.uzunIzinliSayisi += 1;
  }

  const satirlar: NormGorevSatiri[] = [...harita.values()]
    .map((r) => ({
      gorevAnahtar: r.gorevAnahtar,
      gorevAd: r.gorevAd,
      hedefId: r.hedefId,
      norm: r.norm,
      kaynak: r.kaynak,
      fiili: r.fiili,
      etkinFiili: yuvarlaFte(r.etkinFiili),
      uzunIzinliSayisi: r.uzunIzinliSayisi,
      fark: r.norm === null ? null : r.fiili - r.norm,
    }))
    .sort((a, b) => {
      const aAcik = a.fark !== null && a.fark < 0 ? 0 : 1;
      const bAcik = b.fark !== null && b.fark < 0 ? 0 : 1;
      if (aAcik !== bAcik) return aAcik - bAcik;
      return a.gorevAd.localeCompare(b.gorevAd, "tr");
    });

  const toplamNorm = satirlar.reduce((t, s) => t + (s.norm ?? 0), 0);
  const toplamFiili = kisiler.length;
  const herhangiAcik = satirlar.some((s) => s.fark !== null && s.fark < 0);
  const gizliAcik = toplamNorm > 0 && toplamFiili >= toplamNorm && herhangiAcik;

  return { satirlar, gizliAcik };
}

/**
 * PDKS çalışma gün dağılımından lokasyonlar arası geçici destek (ödünç işgücü) hareketlerini hesaplar.
 * Kişinin ana lokasyonu: kartındaki `kartLokasyonId` (yoksa atanan `lokasyonId`).
 */
export function destekMatrisiHesapla(
  kisiler: ReadonlyArray<NormKadroKisi>,
  lokasyonlar: ReadonlyArray<{ id: number; kod: string; ad: string; firmaKod: string }>,
): {
  hareketler: NormDestekHareketi[];
  ozet: Map<number, { alinanGun: number; verilenGun: number; netGun: number }>;
} {
  const lokHarita = new Map(lokasyonlar.map((l) => [l.id, l]));
  const cift = new Map<
    string,
    {
      kaynakId: number;
      hedefId: number;
      gun: number;
      kisiler: Set<number>;
      kisiAdlari: Map<number, { personelId: number; ad: string; gun: number }>;
    }
  >();
  const ozet = new Map<number, { alinanGun: number; verilenGun: number; netGun: number }>();
  for (const l of lokasyonlar) ozet.set(l.id, { alinanGun: 0, verilenGun: 0, netGun: 0 });

  for (const k of kisiler) {
    if (k.disi) continue;
    const anaId = k.kartLokasyonId ?? k.lokasyonId;
    if (anaId === null || !lokHarita.has(anaId)) continue;
    const dagilim = k.calisilanGunler ?? [];
    for (const d of dagilim) {
      if (d.gun <= 0 || d.lokasyonId === anaId || !lokHarita.has(d.lokasyonId)) continue;
      const key = `${anaId}|${d.lokasyonId}`;
      let h = cift.get(key);
      if (!h) {
        h = { kaynakId: anaId, hedefId: d.lokasyonId, gun: 0, kisiler: new Set(), kisiAdlari: new Map() };
        cift.set(key, h);
      }
      h.gun += d.gun;
      h.kisiler.add(k.personelId);
      const mevcutK = h.kisiAdlari.get(k.personelId);
      if (mevcutK) mevcutK.gun += d.gun;
      else h.kisiAdlari.set(k.personelId, { personelId: k.personelId, ad: `${k.ad} ${k.soyad}`, gun: d.gun });

      const ko = ozet.get(anaId)!;
      ko.verilenGun += d.gun;
      ko.netGun = ko.alinanGun - ko.verilenGun;
      const ho = ozet.get(d.lokasyonId)!;
      ho.alinanGun += d.gun;
      ho.netGun = ho.alinanGun - ho.verilenGun;
    }
  }

  const hareketler: NormDestekHareketi[] = [...cift.values()]
    .map((h) => {
      const kaynak = lokHarita.get(h.kaynakId)!;
      const hedef = lokHarita.get(h.hedefId)!;
      return {
        kaynakId: h.kaynakId,
        kaynakKod: kaynak.kod,
        kaynakAd: kaynak.ad,
        kaynakFirmaKod: kaynak.firmaKod,
        hedefId: h.hedefId,
        hedefKod: hedef.kod,
        hedefAd: hedef.ad,
        hedefFirmaKod: hedef.firmaKod,
        kisiSayisi: h.kisiler.size,
        toplamGun: h.gun,
        kisiler: [...h.kisiAdlari.values()].sort((a, b) => b.gun - a.gun || a.ad.localeCompare(b.ad, "tr")),
      };
    })
    .sort((a, b) => b.toplamGun - a.toplamGun || a.kaynakKod.localeCompare(b.kaynakKod, "tr"));

  return { hareketler, ozet };
}

/**
 * Fazla kadrolu lokasyonlardan eksik kadrolu lokasyonlara bölgesel dengeleme (rotasyon) önerileri üretir.
 * Eşleşme önceliği: aynı Bölge → aynı İl → aynı Birim. Görev uyumu varsa belirtilir. Yalnız öneridir.
 */
export function dengelemeOnerileriHesapla(
  lokasyonlar: ReadonlyArray<NormKadroSatiri>,
): NormDengelemeOnerisi[] {
  const fazlalar = lokasyonlar
    .filter((l) => l.norm !== null && l.fark > 0)
    .map((l) => ({ lok: l, kalan: l.fark }))
    .sort((a, b) => b.kalan - a.kalan || a.lok.kod.localeCompare(b.lok.kod, "tr"));
  const eksikler = lokasyonlar
    .filter((l) => l.norm !== null && l.fark < 0)
    .map((l) => ({ lok: l, kalan: -l.fark }))
    .sort((a, b) => b.kalan - a.kalan || a.lok.kod.localeCompare(b.lok.kod, "tr"));

  const oneriler: NormDengelemeOnerisi[] = [];

  const normMetin = (s: string | null | undefined) => (s ?? "").trim().toLocaleUpperCase("tr-TR");
  const ortakGorev = (kaynak: NormKadroSatiri, hedef: NormKadroSatiri): string | null => {
    const hedefAcik = new Set(
      (hedef.gorevKirilimi ?? [])
        .filter((g) => g.fark !== null && g.fark < 0)
        .map((g) => g.gorevAnahtar),
    );
    if (!hedefAcik.size) return null;
    const bulunan = (kaynak.gorevKirilimi ?? []).find(
      (g) => hedefAcik.has(g.gorevAnahtar) && (g.fark === null || g.fark > 0) && g.fiili > 0,
    );
    return bulunan?.gorevAd ?? null;
  };

  const seviyeler: Array<{
    tur: NormDengelemeOnerisi["eslesme"];
    uygun: (a: NormKadroSatiri, b: NormKadroSatiri) => boolean;
  }> = [
    { tur: "BOLGE", uygun: (a, b) => !!normMetin(a.bolge) && normMetin(a.bolge) === normMetin(b.bolge) },
    { tur: "IL", uygun: (a, b) => !!normMetin(a.il) && normMetin(a.il) === normMetin(b.il) },
    { tur: "BIRIM", uygun: (a, b) => !!normMetin(a.birim) && normMetin(a.birim) === normMetin(b.birim) },
  ];

  for (const sev of seviyeler) {
    for (const ex of eksikler) {
      if (ex.kalan <= 0) continue;
      for (const fz of fazlalar) {
        if (fz.kalan <= 0 || fz.lok.id === ex.lok.id || !sev.uygun(fz.lok, ex.lok)) continue;
        const adet = Math.min(ex.kalan, fz.kalan);
        const gorev = ortakGorev(fz.lok, ex.lok);
        const gerekce =
          sev.tur === "BOLGE"
            ? `Aynı bölge (${ex.lok.bolge})`
            : sev.tur === "IL"
              ? `Aynı il (${ex.lok.il})`
              : `Aynı birim (${ex.lok.birim})`;
        oneriler.push({
          kaynakId: fz.lok.id,
          kaynakKod: fz.lok.kod,
          kaynakAd: fz.lok.ad,
          kaynakFirmaKod: fz.lok.firmaKod,
          kaynakFark: fz.lok.fark,
          hedefId: ex.lok.id,
          hedefKod: ex.lok.kod,
          hedefAd: ex.lok.ad,
          hedefFirmaKod: ex.lok.firmaKod,
          hedefFark: ex.lok.fark,
          onerilenKisi: adet,
          eslesme: sev.tur,
          gorevAd: gorev,
          gerekce: gorev ? `${gerekce} · Görev uyumu: ${gorev}` : gerekce,
        });
        ex.kalan -= adet;
        fz.kalan -= adet;
        if (ex.kalan <= 0) break;
      }
    }
  }

  return oneriler;
}

/**
 * Açık/fazla kadronun tahmini aylık işveren maliyetini tam sayı kuruşla hesaplar.
 * Negatif fark = eksik kadronun tahmini ek maliyeti (negatif), pozitif = fazla kadronun tahmini maliyeti.
 */
export function farkMaliyetiHesapla(
  fark: number,
  lokasyonKisiBasiKurus: number | null | undefined,
  genelOrtalamaKurus: number | null | undefined,
): number | null {
  if (!fark) return 0;
  const birim =
    lokasyonKisiBasiKurus && lokasyonKisiBasiKurus > 0
      ? lokasyonKisiBasiKurus
      : genelOrtalamaKurus && genelOrtalamaKurus > 0
        ? genelOrtalamaKurus
        : null;
  if (birim === null) return null;
  return Math.round(fark * birim);
}

/** Bölge, birim, firma veya konsept boyutunda norm kadro kırılım özeti üretir. */
export function bolgeBirimKirilimHesapla(
  lokasyonlar: ReadonlyArray<NormKadroSatiri>,
  boyut: "bolge" | "birim" | "firmaKod" | "konsept",
): NormKirilimSatiri[] {
  const harita = new Map<
    string,
    {
      etiket: string;
      lokasyonSayisi: number;
      norm: number;
      fiili: number;
      etkinFiili: number;
      m2: number;
      fmSaat: number;
      maliyetKurus: number;
      maliyetVar: boolean;
      farkMaliyetKurus: number;
      farkMaliyetVar: boolean;
      acikTalepSayisi: number;
    }
  >();

  for (const l of lokasyonlar) {
    const ham = l[boyut];
    const etiket = ham && ham.trim() ? ham.trim() : "Belirtilmemiş";
    let g = harita.get(etiket);
    if (!g) {
      g = {
        etiket,
        lokasyonSayisi: 0,
        norm: 0,
        fiili: 0,
        etkinFiili: 0,
        m2: 0,
        fmSaat: 0,
        maliyetKurus: 0,
        maliyetVar: false,
        farkMaliyetKurus: 0,
        farkMaliyetVar: false,
        acikTalepSayisi: 0,
      };
      harita.set(etiket, g);
    }
    g.lokasyonSayisi += 1;
    g.norm += l.norm ?? 0;
    g.fiili += l.fiili;
    g.etkinFiili += l.etkinFiili ?? l.fiili;
    g.m2 += l.m2 ?? 0;
    g.fmSaat += l.fmSaat ?? 0;
    g.acikTalepSayisi += l.acikTalepSayisi ?? 0;
    if (l.maliyetKurus !== null && l.maliyetKurus !== undefined) {
      g.maliyetKurus += l.maliyetKurus;
      g.maliyetVar = true;
    }
    if (l.farkMaliyetiKurus !== null && l.farkMaliyetiKurus !== undefined) {
      g.farkMaliyetKurus += l.farkMaliyetiKurus;
      g.farkMaliyetVar = true;
    }
  }

  return [...harita.values()]
    .map((g) => ({
      etiket: g.etiket,
      lokasyonSayisi: g.lokasyonSayisi,
      norm: g.norm,
      fiili: g.fiili,
      etkinFiili: yuvarlaFte(g.etkinFiili),
      fark: g.fiili - g.norm,
      dolulukOrani: dolulukOraniHesapla(g.fiili, g.norm),
      m2: g.m2 > 0 ? g.m2 : null,
      m2BasiKisi: g.m2 > 0 ? Math.round((g.fiili / g.m2) * 10000) / 10000 : null,
      fmSaat: Math.round(g.fmSaat * 10) / 10,
      maliyetKurus: g.maliyetVar ? g.maliyetKurus : null,
      farkMaliyetiKurus: g.farkMaliyetVar ? g.farkMaliyetKurus : null,
      acikTalepSayisi: g.acikTalepSayisi,
    }))
    .sort((a, b) => a.fark - b.fark || b.norm - a.norm || a.etiket.localeCompare(b.etiket, "tr"));
}
