/**
 * Terminal arayüzünün ekran sözleşmesi. Bir ekran = veri tanımı (sütunlar, yükleme, ayrıntı, işlemler);
 * çizim, imleç, arama, pencere ve tuşlar tek yerdedir (Pano.tsx, Pencereler.tsx). Yeni ekran için yalnız tanım yazılır.
 */
import type { Firma } from "../../../shared/api";

export type Renk = "iyi" | "uyari" | "hata" | "vurgu" | "soluk";
/** kurus: tam sayı kuruş · tutar: ondalık TL metni · yuzde: 0,85 → %85 · ham: boşlukları korunan metin · sag: biçimlenmiş sayı metni */
export type HucreTuru = "metin" | "ham" | "sag" | "kurus" | "tutar" | "sayi" | "tarih" | "evet" | "yuzde";

export interface Kolon<R> {
  b: string;
  d: (r: R) => unknown;
  t?: HucreTuru;
  /** En çok genişlik (karakter). */
  g?: number;
  renk?: (r: R) => Renk | undefined;
  /** Alt toplam satırında toplanır (kurus / sayi). */
  top?: boolean;
  /** Hücrede yerinde düzenleme: yeni metni yazar. */
  duz?: (r: R, metin: string) => Promise<unknown>;
  /** Satırın kilidi gibi hücreye özel düzenleme engeli. */
  duzAcik?: (r: R) => boolean;
  /** Düzenlemeye başlarken görünen metin (yoksa hücre metni). */
  duzMetin?: (r: R) => string;
}

export type Cift = [etiket: string, deger: string, renk?: Renk];
/** Ayrıntı panelindeki bölüm. */
export interface Bolum { b: string; s: Cift[] }

export interface Islem {
  ad: string;
  calis: () => unknown;
  /** Kısayolu olan işlemler: F4 düzenle, F8 yeni, Delete sil. */
  fn?: "yeni" | "duzenle" | "sil";
  /** Veriyi değiştirir: salt okunur kullanıcıda gösterilmez, bitince liste yenilenir. */
  yazma?: boolean;
}

export interface Yukleme<R> {
  satirlar: R[];
  ozet?: Cift[];
  uyarilar?: string[];
  /** Verinin geri kalanı (ayrıntı ve işlemler kullanır). */
  ek?: unknown;
}

export interface Sekme<R> {
  ad: string;
  yukle: (b: Baglam) => Promise<Yukleme<R>>;
  kolonlar: Kolon<R>[] | ((ek: unknown, satirlar: R[]) => Kolon<R>[]);
  anahtar: (r: R) => string;
  ayrinti?: (r: R, ek: unknown) => Bolum[];
  /** Enter; `true` dönerse liste yenilenir. Yoksa düzenleme işlemi, o da yoksa ayrıntı penceresi. */
  ac?: (r: R, b: Baglam, kolon: number) => unknown;
  /** `secili`: işaretli satırlar, işaret yoksa imleçteki satır. */
  islemler?: (r: R | null, secili: R[], b: Baglam, ek: unknown, kolon: number) => Islem[];
  /** Solda sabit kalan sütun sayısı (varsayılan 1). */
  sabit?: number;
  bos?: string;
}

export interface Ekran {
  baslik: string;
  /** "tek": bir firma seçilmeden açılmaz. "hepsi": tüm firmalarla da çalışır. Yoksa firma kullanılmaz. */
  firma?: "tek" | "hepsi";
  donem?: "ay" | "yil";
  // Sekmelerin satır tipi birbirinden farklıdır; tip güvenliği `sekme()` yardımcısındadır
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sekmeler: Sekme<any>[];
}
export const sekme = <R,>(s: Sekme<R>): Sekme<R> => s;

export type AlanTuru = "metin" | "kurus" | "tarih" | "ay" | "sayi" | "secim" | "evet" | "uzun";
export interface Secenek { deger: string; etiket: string }
export type FormDegeri = Record<string, string>;
export interface Alan {
  ad: string;
  etiket: string;
  t?: AlanTuru;
  secenekler?: readonly Secenek[] | readonly string[];
  /** Seçimde boş bırakılabilir. */
  bosOlur?: boolean;
  zorunlu?: boolean;
  salt?: boolean;
  /** Büyük harfe çevrilir (bordro kalem adları). */
  buyuk?: boolean;
  /** Hata metni döner; geçerliyse null. */
  denetle?: (deger: string, tumu: FormDegeri) => string | null | undefined;
  /** Değer değişince başka alanları doldurur. */
  degisince?: (deger: string, tumu: FormDegeri) => Partial<FormDegeri> | Promise<Partial<FormDegeri> | void> | void;
  /** Bu alandan önce yazılan ara başlık. */
  bolum?: string;
  ipucu?: string;
}

export interface FormSecenegi {
  aciklama?: string;
  /** Kaydet: hata fırlatırsa pencere açık kalır ve hata gösterilir. */
  kaydet?: (d: FormDegeri) => Promise<unknown>;
  dugme?: string;
}

/** Ekranların kullandığı pencere ve ileti hizmetleri. */
export interface Arac {
  form: (baslik: string, alanlar: Alan[], ilk: FormDegeri, secenek?: FormSecenegi) => Promise<FormDegeri | null>;
  sec: (baslik: string, secenekler: readonly Secenek[], ilk?: string | null, arama?: string) => Promise<string | null>;
  onay: (soru: string, secenek?: { aciklama?: string; tehlike?: boolean }) => Promise<boolean>;
  bilgi: (baslik: string, bolumler: Bolum[]) => Promise<void>;
  ileti: (metin: string, renk?: Renk) => void;
  /** Alt ekran açar; Esc ile dönülür. */
  ac: (ekran: Ekran) => void;
  git: (modul: string) => void;
  /** Modülün klasik görünümünü bu pencerenin içinde açar. */
  klasikAc: (modul: string) => void;
}

/** Tüm firmalar seçiliyken tek firmaya yazan bir işlemde firma, işlemin içinde sorulur; vazgeçilirse null. */
export async function firmaIste(b: Baglam): Promise<Baglam | null> {
  if (b.firmaId) return b;
  const d = await b.arac.sec("Hangi firma için?", b.firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod}  ${f.unvan}` })));
  const f = d ? b.firmalar.find((x) => x.id === Number(d)) : null;
  return f ? { ...b, firma: f, firmaId: f.id } : null;
}

export interface Baglam {
  firma: Firma | null;
  firmaId: number | null;
  firmalar: Firma[];
  yil: number;
  ay: number;
  /** "2026-12" */
  donem: string;
  bugun: string;
  salt: boolean;
  firmaSec: (id: number | null) => void;
  donemSec: (yil: number, ay: number) => void;
  arac: Arac;
}
