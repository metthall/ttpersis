/**
 * Alan düzeyi yetki (web): sunucudaki `apps/server/src/rpc/kayit.ts` maskesinin aynasıdır (yalnız görünüm; asıl denetim sunucuda).
 * Masaüstünde izin listesi yoktur (`window.__izinler` boş) → her alan serbest.
 * Görme izni yok → alan gizli; görme var, değiştirme yok → salt okunur; ikisi de varsa serbest.
 */
export const KOLON_IZNI: Record<string, string[]> = {
  "alan.ucret": ["ucret", "ucret_kurus", "ise_giris_devir", "ise_giris_devir_kurus", "ise_giris_au_devir", "ise_giris_au_devir_kurus", "aktarim_devir_kurus", "aktarim_au_devir_kurus", "bes_tutar_kurus", "bes_tutar"],
  "alan.iban": ["iban", "banka_adi", "banka_sube_kodu", "banka_hesap_no"],
  "alan.tc": ["tc_kimlik_no", "sgk_sicil_no"],
  "alan.saglik": ["engelli_derece", "kan_grubu"],
  "alan.iletisim": ["telefon", "eposta", "adres"],
  "alan.notlar": ["notlar", "kara_liste_nedeni"],
  "alan.dogum": ["dogum_tarihi", "dogum_yeri", "baba_adi", "ana_adi"],
  "alan.aile": ["evli", "cocuk_sayisi", "cocuk_0_6_sayisi"],
  "alan.bes": ["bes_uygula", "bes_tutar_kurus", "bes_tutar", "bes_cikis_tarihi", "bes_sekli", "bes_orani", "bes_oran"],
};

export type AlanDurumu = "serbest" | "salt" | "gizli";

const izinler = (): readonly string[] | null => (window as unknown as { __izinler?: string[] }).__izinler ?? null;

/** Bir kolon/form alanı için görünüm durumu. Birden çok izne bağlıysa en kısıtlayıcı kazanır. */
export function alanDurumu(kolon: string): AlanDurumu {
  const l = izinler();
  if (!l) return "serbest";
  let durum: AlanDurumu = "serbest";
  for (const [izin, kolonlar] of Object.entries(KOLON_IZNI)) {
    if (!kolonlar.includes(kolon)) continue;
    if (!l.includes(izin)) return "gizli";
    if (!l.includes(`${izin}.degistir`)) durum = "salt";
  }
  return durum;
}

/** Güncelleme yükünden kullanıcının yazamayacağı kolonları ayıklar (sunucu zaten reddeder; kullanıcıya boş 403 göstermemek için). */
export function yazilabilir<T extends Record<string, unknown>>(kayit: T): Partial<T> {
  return Object.fromEntries(Object.entries(kayit).filter(([k]) => alanDurumu(k) === "serbest")) as Partial<T>;
}

/** Düğme/işlem izni: izin listesi yoksa (masaüstü) hep açık. */
export function islemIzni(kod: string): boolean {
  const l = izinler();
  return !l || l.includes(kod);
}

/** Bütün firmaları etkileyen kayıtlar (kademe, bant, basamak) için: kullanıcı tüm firmalara yetkili mi? Asıl denetim sunucuda. */
export const grupYetkisi = (): boolean => (window as unknown as { __tumFirmalar?: boolean }).__tumFirmalar !== false;
