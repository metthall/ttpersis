/**
 * Tarih bazlı yasal parametreler (Python: python/bordro/parametreler.py ile aynı değerler).
 * `parametre(yil, ay)` o ayın ilk günü itibarıyla en son başlayan seti döndürür.
 * Firma bazlı sapmalar için türetilmiş bir set `hesapla(girdi, p)` fonksiyonuna verilebilir.
 */
import { D, type Decimal } from "./yuvarlama.js";

export interface GrupOrani {
  readonly isciSgk: Decimal;
  readonly isciIssizlik: Decimal;
  /** İşveren hissesi (kısa vade dahil toplam oran). */
  readonly isverenSgk: Decimal;
  readonly isverenIssizlik: Decimal;
  /** Zirve "İşv. His. Hesabı": D normal (istisna/teşvik), S SGDP (emekli, istisna yok), Ç çırak/SGK'sız (istisna yok). */
  readonly isverenHesabi?: "D" | "S" | "Ç";
  /** Zirve grup tablosu GV / damga sütunu; false = yok. Varsayılan true. */
  readonly gvVar?: boolean;
  readonly damgaVar?: boolean;
  /** Prim matrahı = asgari brüt × oran × gün/30 (3308 çırak: 0,5; SGK Genelgesi 2026/2). */
  readonly sabitMatrahOrani?: Decimal | null;
}

export interface ParametreSeti {
  /** "YYYY-MM" — bu aydan itibaren geçerli. */
  readonly baslangic: string;
  readonly asgariBrut: Decimal;
  /** Asgari ücretin GV matrahı (istisna hesabı). */
  readonly asgariGvMatrahi: Decimal;
  readonly sgkTaban: Decimal;
  /** Aylık; günlük = tavan / 30 × prim günü. */
  readonly sgkTavan: Decimal;
  /** [üst sınır, oran] — kümülatif matraha göre. */
  readonly gvDilimleri: ReadonlyArray<readonly [Decimal, Decimal]>;
  readonly damgaOrani: Decimal;
  /** Engelli derecesi -> aylık vergi indirimi tutarı. */
  readonly engelliIndirim: Readonly<Record<1 | 2 | 3, Decimal>>;
  readonly gruplar: Readonly<Record<string, GrupOrani>>;
  /** Fazla mesai saat ücreti = aylık / (30 × 7,5). */
  readonly fmGunlukSaat: Decimal;
  readonly kaynak: string;
}

export const SON_DILIM_UST = D("999999999");

function gruplar(normalIsveren: string): Record<string, GrupOrani> {
  const normal: GrupOrani = {
    isciSgk: D("0.14"), isciIssizlik: D("0.01"), isverenSgk: D(normalIsveren), isverenIssizlik: D("0.02"),
  };
  return {
    NORMAL: normal,
    "ENGELLİ": normal,
    "EMEKLİ": { isciSgk: D("0.075"), isciIssizlik: D(0), isverenSgk: D("0.2475"), isverenIssizlik: D(0), isverenHesabi: "S" },
    // Zirve ayar ekranı Personel Grupları; altın kümede örnek yok -> AÇIK (ayrıntı Python parametreler.py).
    KAPICI: { ...normal, gvVar: false, damgaVar: false },
    "ÇIRAK": {
      isciSgk: D(0), isciIssizlik: D(0), isverenSgk: D("0.04"), isverenIssizlik: D(0), isverenHesabi: "Ç",
      gvVar: false, sabitMatrahOrani: D("0.5"),
    },
    "YÖNETİM": { isciSgk: D(0), isciIssizlik: D(0), isverenSgk: D(0), isverenIssizlik: D(0), isverenHesabi: "Ç" },
  };
}

const dilim = (ust: string | Decimal, oran: string) => [D(ust), D(oran)] as const;

export const PARAMETRE_SETLERI: readonly ParametreSeti[] = [
  {
    baslangic: "2025-01",
    asgariBrut: D("26005.50"),
    asgariGvMatrahi: D("22104.67"),
    sgkTaban: D("26005.50"),
    sgkTavan: D("195041.40"),
    // Ücret tarifesi: 329 Seri No.lu GVGT (800.000 ücret dışı gelirler içindir).
    gvDilimleri: [dilim("158000", "0.15"), dilim("330000", "0.20"), dilim("1200000", "0.27"),
      dilim("4300000", "0.35"), dilim(SON_DILIM_UST, "0.40")],
    damgaOrani: D("0.00759"),
    // AÇIK: 2025 engelli indirim tutarları sınanmadı.
    engelliIndirim: { 1: D(9900), 2: D(5700), 3: D(2400) },
    gruplar: gruplar("0.2075"),
    fmGunlukSaat: D("7.5"),
    kaynak: "TZ2026.xlsx Kas–Ara 2025 + 329 Seri No.lu GVGT",
  },
  {
    baslangic: "2026-01",
    asgariBrut: D("33030.00"),
    asgariGvMatrahi: D("28075.50"),
    sgkTaban: D("33030.00"),
    sgkTavan: D("297270.00"),
    gvDilimleri: [dilim("190000", "0.15"), dilim("400000", "0.20"), dilim("1500000", "0.27"),
      dilim("5300000", "0.35"), dilim(SON_DILIM_UST, "0.40")],
    damgaOrani: D("0.00759"),
    engelliIndirim: { 1: D(12000), 2: D(7000), 3: D(3000) },
    gruplar: gruplar("0.2175"),
    fmGunlukSaat: D("7.5"),
    kaynak: "TZ2026.xlsx Oca–Eki 2026 geri testi + Zirve ayar ekranı Kasım 2026",
  },
  {
    baslangic: "2027-01",
    asgariBrut: D("42966.00"), asgariGvMatrahi: D("36521.10"),
    sgkTaban: D("42966.00"), sgkTavan: D("386694.00"),
    gvDilimleri: [dilim("240000", "0.15"), dilim("500000", "0.20"), dilim("1900000", "0.27"),
      dilim("6700000", "0.35"), dilim(SON_DILIM_UST, "0.40")],
    damgaOrani: D("0.00759"), engelliIndirim: { 1: D(15000), 2: D(8900), 3: D(3800) },
    gruplar: gruplar("0.2175"), fmGunlukSaat: D("7.5"),
    kaynak: "Asgari Ücret Kararı 2026/1 (RG 25.12.2026/33471) + 337 Seri No.lu GVGT",
  },
];

/** AÇIK: 73.729,87'nin başlangıç ayı Temmuz 2026 varsayıldı. */
export const KIDEM_TAVANI: ReadonlyArray<readonly [string, Decimal | null]> = [
  ["2026-01", D("64948.77")],
  ["2026-07", D("73729.87")],
  ["2027-01", null], // AÇIK: HMB genelgesi bekleniyor; eski tavan taşınmaz.
];

const anahtar = (yil: number, ay: number) => `${yil}-${String(ay).padStart(2, "0")}`;

export function parametre(yil: number, ay: number): ParametreSeti {
  const k = anahtar(yil, ay);
  const adaylar = PARAMETRE_SETLERI.filter((p) => p.baslangic <= k);
  const p = adaylar[adaylar.length - 1];
  if (!p) throw new RangeError(`${k} için parametre tanımlı değil`);
  return p;
}

export function kidemTavani(yil: number, ay: number): Decimal {
  const k = anahtar(yil, ay);
  const adaylar = KIDEM_TAVANI.filter(([b]) => b <= k);
  const t = adaylar[adaylar.length - 1];
  if (!t) throw new RangeError(`${k} için kıdem tavanı tanımlı değil`);
  if (t[1] === null) throw new RangeError(`${k} için kıdem tavanı açıklanmadı; hesap yapılamaz`);
  return t[1];
}

/**
 * Kısmi istisna tutarları (Python ISTISNA_TUTARLARI ile aynı; kaynaklar orada).
 * GV yemek 300 / yol 158 (332 Seri No.lu GVGT); SGK yemek 158 (Genelge 2026/2) -> 300 (Genelge 2026/12,
 * 17.04.2026; Mayıs'tan uygulanır, AÇIK); çocuk %2, aile %10 asgari ücret; GV çocuk/aile memur tutarı
 * (Ocak ve Temmuz'da memur aylık katsayısıyla değişir).
 */
export interface IstisnaTutarlari {
  readonly baslangic: string;
  readonly yemekGvGunluk: Decimal;
  readonly yemekSgkGunluk: Decimal | null;
  readonly yolGvGunluk: Decimal;
  readonly cocukSgk: Decimal;
  readonly aileSgk: Decimal;
  readonly cocukGv: Decimal | null;
  readonly cocuk06Gv: Decimal | null;
  readonly aileGv: Decimal | null;
  readonly saglikSgkOrani: Decimal;
  readonly saglikGvOrani: Decimal;
}

const ist = (baslangic: string, v: string[]): IstisnaTutarlari => ({
  baslangic, yemekGvGunluk: D(v[0]!), yemekSgkGunluk: D(v[1]!), yolGvGunluk: D(v[2]!), cocukSgk: D(v[3]!),
  aileSgk: D(v[4]!), cocukGv: D(v[5]!), cocuk06Gv: D(v[6]!), aileGv: D(v[7]!), saglikSgkOrani: D("0.30"), saglikGvOrani: D("0.15"),
});

export const ISTISNA_TUTARLARI: readonly IstisnaTutarlari[] = [
  ist("2025-01", ["240", "158", "126", "520.11", "2600.55", "292.55", "585.10", "2659.89"]),
  ist("2026-01", ["300", "158", "158", "660.60", "3303.00", "346.97", "693.94", "3154.63"]),
  ist("2026-05", ["300", "300", "158", "660.60", "3303.00", "346.97", "693.94", "3154.63"]),
  ist("2026-07", ["300", "300", "158", "660.60", "3303.00", "393.88", "787.76", "3581.14"]),
  // AÇIK: SGK yemek genelgesi ve Ocak memur katsayısı henüz doğrulanmadı.
  { ...ist("2027-01", ["380", "0", "200", "859.32", "4296.60", "0", "0", "0"]),
    yemekSgkGunluk: null, cocukGv: null, cocuk06Gv: null, aileGv: null },
];

export const ISTISNA_TURLERI = ["YEMEK", "YOL", "ÇOCUK", "AİLE", "SAĞLIK"] as const;
export type IstisnaTuru = (typeof ISTISNA_TURLERI)[number];
export const COCUK_SGK_SINIRI = 2;

export function istisnaTutarlari(yil: number, ay: number): IstisnaTutarlari {
  const k = anahtar(yil, ay);
  const t = ISTISNA_TUTARLARI.filter((x) => x.baslangic <= k).at(-1);
  if (!t) throw new RangeError(`${k} için istisna tutarı tanımlı değil`);
  return t;
}

/** Ödemenin BRÜT tutarından ilgili matraha girmeyecek kısım (null/undefined: kural yok, tanım bayrağı geçerli). */
export interface IstisnaLimiti {
  sgk?: Decimal | null;
  gv?: Decimal | null;
  damga?: Decimal | null;
  /** GV limiti = maaş brütü × oran (motor hesaplar). */
  gvMaasOrani?: Decimal | null;
}

export function istisnaLimiti(tur: string, yil: number, ay: number,
  o: { isGunu?: number; cocuk?: number; cocuk06?: number; evli?: boolean } = {}): IstisnaLimiti {
  const t = istisnaTutarlari(yil, ay);
  const g = D(o.isGunu ?? 0);
  if ((tur === "YEMEK" && g.gt(0) && t.yemekSgkGunluk === null)
    || (tur === "ÇOCUK" && (o.cocuk ?? 0) > 0 && (t.cocukGv === null || t.cocuk06Gv === null))
    || (tur === "AİLE" && o.evli && t.aileGv === null)) {
    throw new RangeError(`${yil}-${String(ay).padStart(2, "0")} için ${tur} istisna tutarı doğrulanmadı; hesap yapılamaz`);
  }
  if (tur === "YEMEK") return { sgk: (t.yemekSgkGunluk ?? D(0)).times(g), gv: t.yemekGvGunluk.times(g), damga: t.yemekGvGunluk.times(g) };
  if (tur === "YOL") return { gv: t.yolGvGunluk.times(g), damga: t.yolGvGunluk.times(g) };
  if (tur === "ÇOCUK") {
    const c = o.cocuk ?? 0;
    const c06 = Math.min(o.cocuk06 ?? 0, c);
    const gv = (t.cocukGv ?? D(0)).times(c - c06).plus((t.cocuk06Gv ?? D(0)).times(c06));
    return { sgk: t.cocukSgk.times(Math.min(c, COCUK_SGK_SINIRI)), gv, damga: gv };
  }
  if (tur === "AİLE") {
    const e = o.evli ? 1 : 0;
    return { sgk: t.aileSgk.times(e), gv: (t.aileGv ?? D(0)).times(e), damga: (t.aileGv ?? D(0)).times(e) };
  }
  if (tur === "SAĞLIK") return { sgk: parametre(yil, ay).asgariBrut.times(t.saglikSgkOrani), gvMaasOrani: t.saglikGvOrani };
  return {};
}
