/** Veritabanı tablolarının satır tipleri (packages/db/src/migrasyonlar.ts ile uyumlu tutulmalı). */

export interface Zaman {
  olusturma: string;
  guncelleme: string;
}

export const OTOMATIK_BES_KAPSAMLARI = ["OTOMATIK", "DAHIL", "HARIC"] as const;
export type OtomatikBesKapsam = (typeof OTOMATIK_BES_KAPSAMLARI)[number];

export interface Firma extends Zaman {
  id: number;
  kod: string;
  unvan: string;
  /** En çok 4 karakter; BRD bordro kodunda kullanılır (boşsa tanıtıcı adın ilk 4 harfi). */
  kisa_kod: string | null;
  vergi_no: string | null;
  vergi_dairesi: string | null;
  /** GİB vergi dairesi kodu (6 hane). */
  vergi_dairesi_kodu: string | null;
  telefon: string | null;
  eposta: string | null;
  adres: string | null;
  notlar: string | null;
  /** 4632 s. K. ek m.2 otomatik BES (OKS) kapsamı: 5+ sigortalı çalışan eşiği. */
  otomatik_bes: OtomatikBesKapsam;
  aktif: number;
}

export const LOKASYON_BIRIMLERI = ["MAĞAZA", "MERKEZ", "DEPO", "BÖLGE", "DİĞER"] as const;
export const LOKASYON_DURUMLARI = ["NORMAL", "TADİLAT", "YENİ", "KAPALI"] as const;

/** Çalışma lokasyonu (SGK şubesinden ayrı; raporlarda gruplama ve mağaza maliyetleri). */
export interface Lokasyon extends Zaman {
  id: number;
  firma_id: number;
  kod: string;
  ad: string;
  adres: string | null;
  birim: (typeof LOKASYON_BIRIMLERI)[number];
  konsept: string | null;
  kategori: string | null;
  bolge: string | null;
  derece: string | null;
  il: string | null;
  m2: number | null;
  norm_kadro: number | null;
  durum: (typeof LOKASYON_DURUMLARI)[number];
  aktif: number;
}

export interface Sube extends Zaman {
  id: number;
  firma_id: number;
  kod: string;
  ad: string;
  sgk_sicil_no: string | null;
  il: string | null;
  ilce: string | null;
  /** "0.02" | "0.05" | "0" */
  isveren_istisna_orani: string;
  aktif: number;
}

export const GRUPLAR = ["NORMAL", "EMEKLİ", "ENGELLİ", "KAPICI", "ÇIRAK", "YÖNETİM"] as const;
/** Teşvik kanunları (Zirve "Kanun No"); motor isverenIstisnasi kuralı. */
export const KANUNLAR = [
  { deger: "05510", etiket: "05510 — 5 puan (şube oranı)" },
  { deger: "14857", etiket: "14857 — engelli" },
  { deger: "06111", etiket: "06111 — 4447 geç. 10 (tamamı)" },
  { deger: "04447", etiket: "04447 — geç. 10 (tamamı)" },
  { deger: "05746", etiket: "05746 — Ar-Ge (yarısı, AÇIK)" },
  { deger: "00000", etiket: "00000 — teşviksiz" },
] as const;
export const ISTISNA_TURLERI = ["YEMEK", "YOL", "ÇOCUK", "AİLE", "SAĞLIK"] as const;
export const SOZLESME_TURLERI = ["BELİRSİZ", "BELİRLİ", "KISMİ SÜRELİ"] as const;

export const KISI_DURUMLARI = ["AKTİF", "PASİF", "KARA_LİSTE"] as const;

export interface Kisi extends Zaman {
  id: number;
  tc_kimlik_no: string;
  ad: string;
  soyad: string;
  sgk_sicil_no: string | null;
  cinsiyet: "E" | "K" | null;
  dogum_tarihi: string | null;
  dogum_yeri: string | null;
  kan_grubu: string | null;
  baba_adi: string | null;
  ana_adi: string | null;
  ogrenim: string | null;
  telefon: string | null;
  eposta: string | null;
  adres: string | null;
  evli: number;
  cocuk_sayisi: number;
  cocuk_0_6_sayisi: number;
  banka_adi: string | null;
  banka_sube_kodu?: string | null;
  banka_hesap_no?: string | null;
  iban: string | null;
  durum: (typeof KISI_DURUMLARI)[number];
  kara_liste_nedeni: string | null;
  notlar: string | null;
}

export interface PersonelGecmis {
  id: number;
  personel_id: number;
  tarih: string;
  tur: "GİRİŞ" | "LOKASYON" | "ŞUBE" | "GÖREV" | "ÜCRET" | "ÇIKIŞ" | "DİĞER";
  eski_deger: string | null;
  yeni_deger: string | null;
  lokasyon_id: number | null;
  sube_id: number | null;
  ucret_kurus: number | null;
  org_gorev_id?: number | null;
  org_birim_id?: number | null;
  kaynak: "ELLE" | "PUANTAJ" | "AKTARIM" | "SİSTEM";
  aciklama: string | null;
  kullanici: string;
  zaman: string;
}

export interface Personel extends Zaman {
  id: number;
  firma_id: number;
  kisi_id: number | null;
  bordro_no: string | null;
  sube_id: number;
  ad: string;
  soyad: string;
  tc_kimlik_no: string | null;
  /** Firmanın personel numarası (PDKS sicil no) */
  sicil_no: string | null;
  /** Satış / prim dosyalarındaki satıcı kodu (boşsa sicil no kullanılır) */
  satici_kodu: string | null;
  mesai_bicimi: "ÜCRET" | "İZİN" | "ALMAZ" | "ÖZEL";
  sgk_sicil_no: string | null;
  cinsiyet: "E" | "K" | null;
  dogum_tarihi: string | null;
  ise_giris: string;
  isten_cikis: string | null;
  cikis_nedeni: string | null;
  grup: string;
  ucret_kurus: number;
  ucret_tipi: "ASGARİ" | "DİĞER";
  ucret_sekli: "AYLIK" | "GÜNLÜK";
  tahakkuk_sekli: "NET" | "BRÜT";
  kanun_no: string;
  engelli_derece: 1 | 2 | 3 | null;
  ise_giris_devir_kurus: number;
  ise_giris_au_devir_kurus: number;
  asgari_istisna_uygula: number;
  iban: string | null;
  notlar: string | null;
  baba_adi: string | null;
  ana_adi: string | null;
  dogum_yeri: string | null;
  telefon: string | null;
  eposta: string | null;
  adres: string | null;
  ogrenim: string | null;
  banka_adi: string | null;
  banka_sube_kodu?: string | null;
  banka_hesap_no?: string | null;
  departman: string | null;
  lokasyon_id: number | null;
  gorev: string | null;
  org_gorev_id?: number | null;
  org_birim_id?: number | null;
  meslek_kodu: string | null;
  kidem_baslangic: string | null;
  hizmet_tarihi: string | null;
  sozlesme_turu: (typeof SOZLESME_TURLERI)[number];
  aktarim_donemi: string | null;
  aktarim_devir_kurus: number;
  aktarim_au_devir_kurus: number;
  yillik_izin_devir_gun: number;
  yillik_izin_devir_tarihi: string | null;
  norm_kadro_disi: number;
  bes_uygula: number;
  bes_cikis_tarihi: string | null;
  bes_sekli: "ORAN" | "TUTAR" | null;
  bes_orani: string | null;
  bes_tutar_kurus: number | null;
  evli: number;
  cocuk_sayisi: number;
  cocuk_0_6_sayisi: number;
}

export interface OdemeTanimi {
  id: number;
  firma_id: number | null;
  baslangic: string;
  ad: string;
  net_mi: number;
  sgk_li: number;
  sgk_devir_uygun: number;
  gv_li: number;
  damga_li: number;
  /** Kullanılmıyor (her zaman AÜ). */
  sekil: "AÜ" | "GÜ" | "SABİT";
  /** 1: her ay önceki aydan otomatik gelir (sabit ödeme) */
  tekrar: number;
  /** Kısmi istisna türü; null = yok */
  istisna_turu: (typeof ISTISNA_TURLERI)[number] | null;
  /** 1 = ay sonu (1. ödeme), 2 = ay sonrası (2. ödeme: mesai, prim) */
  odeme_sirasi: 1 | 2;
  sira: number;
}

export interface KesintiTanimi {
  id: number;
  firma_id: number | null;
  baslangic: string;
  ad: string;
  sgk_matrahindan: number;
  gv_matrahindan: number;
  damga_matrahindan: number;
  isci_prim_tutarindan: number;
  tekrar: number;
  sira: number;
}

export const IZIN_TURLERI = ["YILLIK", "ALACAK", "MAZERET", "RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"] as const;
export const IZIN_TURU_ADI: Record<(typeof IZIN_TURLERI)[number], string> = {
  YILLIK: "Yıllık izin", ALACAK: "Alacak izin", MAZERET: "Mazeret izni (ücretli)", RAPOR: "Rapor (istirahat)", "ÜCRETSİZ": "Ücretsiz izin", DEVAMSIZLIK: "Devamsızlık",
};

export type IzinKullanimi = "İZİN" | "ÖDEME";
export const IZIN_KULLANIMI_ADI: Record<IzinKullanimi, string> = { "İZİN": "İzin", "ÖDEME": "Ödeme" };

export interface Izin extends Zaman {
  id: number;
  personel_id: number;
  tur: (typeof IZIN_TURLERI)[number];
  /** ÖDEME (yıllık iznin parası) kaydında boştur */
  baslangic: string | null;
  bitis: string | null;
  gun: number;
  aciklama: string | null;
  /** Yalnız sunucu sürümünde: iznin kullanımı ya da parasının ödenmesi */
  kullanim?: IzinKullanimi;
  /** İşe dönüş günü */
  isbasi?: string | null;
  /** YYYY-AA, yalnız ÖDEME */
  odeme_donemi?: string | null;
  /** Puantajdaki izin günlerinden bulunup onaylandı */
  puantajdan?: boolean;
  /** Geçici form numarası (yalnız yıllık ve alacak izin): FRM-YI-8001-00012 */
  form_no?: string | null;
}

export interface Avans extends Zaman {
  id: number;
  personel_id: number;
  tarih: string;
  tutar_kurus: number;
  kesinti_donemi: string;
  aciklama: string | null;
}

export interface KayitTablolari {
  firma: Firma;
  sube: Sube;
  kisi: Kisi;
  personel: Personel;
  personel_gecmis: PersonelGecmis;
  odeme_tanimi: OdemeTanimi;
  kesinti_tanimi: KesintiTanimi;
  izin: Izin;
  avans: Avans;
  sorgu_sablonu: SorguSablonu;
  icra_dosyasi: IcraDosyasi;
  lokasyon: Lokasyon;
  istihdam_gecmisi: IstihdamGecmisi;
  arabuluculuk: Arabuluculuk;
  finans_odeme: FinansOdeme;
  maliyet_yan_hak: MaliyetYanHak;
  maliyet_ticari: MaliyetTicari;
  taseron_firma: TaseronFirma;
  taseron_iliski: TaseronIliski;
  taseron_yer: TaseronYer;
  taseron_sozlesme: TaseronSozlesme;
  taseron_personel: TaseronPersonel;
  taseron_puantaj: TaseronPuantaj;
}

/** Aynı işverende önceki (bitmiş) çalışma dönemi (şema v13). */
export interface IstihdamGecmisi extends Zaman {
  id: number;
  personel_id: number;
  ise_giris: string;
  isten_cikis: string;
  cikis_nedeni: string | null;
  aciklama: string | null;
  /** Yeniden girişte saklanan çıkış kaydı (JSON) */
  cikis_kaydi: string | null;
}

export const ICRA_DURUMLARI = ["AÇIK", "CEVAPLANDI", "KAPANDI"] as const;
export const ARABULUCULUK_DURUMLARI = ["BAŞVURU", "GÖRÜŞME", "ANLAŞMA", "ANLAŞMAMA", "KAPANDI"] as const;
export const ARABULUCU_UCRET_PAYLARI = ["İŞVEREN", "ORTAK", "PERSONEL"] as const;

export const FINANS_TURLERI = [
  { kod: "MAAS_1", ad: "1. Maaş Ödemesi" },
  { kod: "MAAS_2", ad: "2. Maaş (Mesai/Prim)" },
  { kod: "TAZMINAT", ad: "Kıdem / Tazminat" },
  { kod: "ARABULUCULUK", ad: "Arabuluculuk Vadesi" },
  { kod: "ARABULUCU_UCRET", ad: "Arabulucu Ücreti" },
  { kod: "ICRA", ad: "İcra / Nafaka" },
  { kod: "BES", ad: "BES Kesintisi" },
  { kod: "SGK", ad: "SGK Primi" },
  { kod: "MUHTASAR", ad: "Muhtasar / Vergi" },
  { kod: "DIGER", ad: "Diğer Ödeme" },
] as const;

export const FINANS_DURUMLARI = ["PLANLANDI", "ONAYLANDI", "KISMI", "ODENDI", "IPTAL"] as const;

export interface FinansOdeme extends Zaman {
  id: number;
  firma_id: number;
  personel_id: number | null;
  tur: (typeof FINANS_TURLERI)[number]["kod"];
  donem: string | null;
  baslik: string;
  alici: string | null;
  alici_iban: string | null;
  vade_tarihi: string;
  tutar_kurus: number;
  odenen_kurus: number;
  durum: (typeof FINANS_DURUMLARI)[number];
  odeme_tarihi: string | null;
  banka: string | null;
  dekont_no: string | null;
  kaynak_turu: "ELLE" | "BORDRO" | "CIKIS" | "ARABULUCULUK" | "ICRA";
  kaynak_anahtar: string | null;
  kaynak_id: number | null;
  aciklama: string | null;
}

/** İcra (haciz) / nafaka dosyası — bordroda otomatik kesinti (İİK 83) ve cevap/süre takibi. */
export interface IcraDosyasi extends Zaman {
  id: number;
  personel_id: number;
  tur: "HACİZ" | "NAFAKA";
  sira: number;
  icra_dairesi: string | null;
  dosya_no: string | null;
  alacakli: string | null;
  toplam_borc_kurus: number | null;
  oran: string;
  aylik_tutar_kurus: number | null;
  baslangic: string;
  bitis: string | null;
  aktif: number;
  aciklama: string | null;
  teblig_tarihi: string | null;
  cevap_son_tarihi: string | null;
  cevap_tarihi: string | null;
  durum: (typeof ICRA_DURUMLARI)[number];
  icra_iban: string | null;
}

/** Arabuluculuk başvuru / görüşme / anlaşma ve ödeme takibi (Faz 10c). */
export interface Arabuluculuk extends Zaman {
  id: number;
  firma_id: number;
  personel_id: number | null;
  basvurucu: string | null;
  basvuru_tarihi: string;
  arabulucu: string | null;
  buro_dosya_no: string | null;
  toplanti_tarihi: string | null;
  durum: (typeof ARABULUCULUK_DURUMLARI)[number];
  anlasma_tarihi: string | null;
  anlasma_tutar_kurus: number | null;
  odeme_vadesi: string | null;
  odeme_tarihi: string | null;
  bordro_donemi: string | null;
  arabulucu_ucret_payi: (typeof ARABULUCU_UCRET_PAYLARI)[number] | null;
  arabulucu_ucret_kurus: number | null;
  aciklama: string | null;
}

export interface MaliyetYanHak extends Zaman {
  id: number;
  firma_id: number;
  yil: number;
  ay: number;
  tur: string;
  birim: (typeof LOKASYON_BIRIMLERI)[number];
  toplam_kurus: number;
  indirim_kurus: number;
  net_kurus: number;
  aciklama: string | null;
}

export interface MaliyetTicari extends Zaman {
  id: number;
  firma_id: number;
  yil: number;
  ay: number;
  lokasyon_id: number | null;
  kanal: "MAGAZA" | "ONLINE";
  ciro_kurus: number;
  kota_kurus: number;
  adet: number;
  durum: (typeof LOKASYON_DURUMLARI)[number] | null;
  aciklama: string | null;
}

/** Database bölümü: kayıtlı SQL sorgu şablonu */
export interface SorguSablonu {
  id: number;
  klasor: string;
  ad: string;
  aciklama: string | null;
  sql: string;
  olusturma: string;
  guncelleme: string;
}

export type TabloAdi = keyof KayitTablolari;

/** Taşeron personel takibi (şema v46). */
export interface TaseronFirma extends Zaman {
  id: number;
  ad: string;
  vergi_no: string | null;
  sgk_sicil: string | null;
  hizmet_turu: string | null;
  yetkili: string | null;
  telefon: string | null;
  aciklama: string | null;
  aktif: number;
}

export interface TaseronIliski extends Zaman {
  id: number;
  firma_id: number;
  taseron_firma_id: number;
  hizmet: string;
  baslangic: string | null;
  bitis: string | null;
  aktif: number;
  aciklama: string | null;
}

export interface TaseronYer extends Zaman {
  id: number;
  iliski_id: number;
  ad: string;
  grup: string;
  lokasyon_id: number | null;
  aktif: number;
}

export interface TaseronSozlesme extends Zaman {
  id: number;
  iliski_id: number;
  ad: string;
  baslangic: string | null;
  bitis: string | null;
  otomatik_uzama: number;
  dosya_yolu: string | null;
  aciklama: string | null;
}

export interface TaseronPersonel extends Zaman {
  id: number;
  taseron_firma_id: number;
  ad_soyad: string;
  anahtar: string;
  tc: string | null;
  kisi_id: number | null;
  ise_giris: string | null;
  cikis: string | null;
  aktif: number;
  aciklama: string | null;
}

export interface TaseronPuantaj extends Zaman {
  id: number;
  iliski_id: number;
  personel_id: number;
  yer_id: number | null;
  tarih: string;
  giris: string | null;
  cikis: string | null;
  mesai_saat: number | null;
  excel_tutar_kurus: number | null;
  kaynak: string | null;
}

/** PostgreSQL kullanıcıya özel adlandırılmış ana ekran satırı (göç 0101). */
export interface KullaniciAnaTuval {
  kullanici_id: number;
  id: string;
  ad: string;
  duzen: unknown[];
  not_metin: string;
  guncelleme: string | Date;
}
