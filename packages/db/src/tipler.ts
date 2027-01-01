/**
 * Aylık bordro görünüm tipleri. Bağımlılığı yok: arayüz de (`@bordro/db/tipler`) içe aktarır.
 * Para alanları kuruş (tam sayı); motor sonucu Decimal'leri metin olarak taşır.
 */

import type { PrimGorevi, PrimGorevSatiri, PrimHucresi, PrimMagaza, PrimMagazaTuru, PrimParametre, PrimSonucu } from "@bordro/motor";

/** Kullanıcının bir personel için o aya girdiği puantaj. */
/** Dış bordrodan alınan dönem girdileri. İstisna yalnızca karşılaştırma içindir. */
export interface ZirveAcilis {
  donem: string;
  gun: number;
  ucret: number;
  sekil: string;
  fm1: string;
  fm2: string;
  aylikBrut: number;
  mesaiBrut: number;
  odemeler: Record<string, { net: number; brut: number }>;
  devir: number;
  auDevir: number;
  sgk: SgkBakiye[];
  indirim: number;
  eksikNeden?: string;
  meslek?: string;
  cikisNeden?: string;
  engelOrani?: number;
  bildirim?: { subeId: number; unite: string; eski: string; sira: string; il: string; araci: string;
    sicil: string; ad: string; soyad: string; rapor: string | null };
  netKurus?: number;
  yeniDevirKurus?: number;
  oncekiKalanKurus?: number;
}

export interface PuantajGirdi {
  zirveAcilis?: ZirveAcilis;
  zirveIstisnaKurus?: number;
  /** SGK prim günü (0–30). */
  primGunu: number;
  /** Fazla mesai saatleri, ondalıklı metin ("12.5"). */
  fm1Saat: string;
  fm2Saat: string;
  /** Ödeme tanımı adı -> NET (tanım brütse brüt) tutar, kuruş. */
  odemeler: Record<string, number>;
  /** Kesinti tanımı adı -> tutar, kuruş. */
  kesintiler: Record<string, number>;
  /** true: prim günü elle girildi (izinden hesaplanmaz). Eski kayıtlarda yok = elle. */
  primGunuElle?: boolean;
  /** true: AVANS KESİNTİSİ elle girildi (avans kayıtlarından alınmaz). */
  avansElle?: boolean;
  /** true: BES KESİNTİSİ elle girildi (karttaki BES ayarından hesaplanmaz). */
  besElle?: boolean;
  /** HACİZ/NAFAKA KESİNTİSİ elle girildi (icra dosyası otomasyonu devre dışı). */
  icraElle?: boolean;
  /** Yemek/yol istisnası çalışılan gün (boş: hafta içi iş günü varsayılanı). */
  istisnaGunu?: number;
  /** İHBAR TAZMİNATI / YILLIK İZİN ÜCRETİ elle girildi (çıkış kaydından alınmaz). */
  cikisElle?: boolean;
  /**
   * Her ay tekrarlanan kalemlerden bu ay elle girilenler: "o:<ödeme adı>" / "k:<kesinti adı>".
   * Listede olup tutarı olmayan kalem = elle 0 (tekrar durdu). Eski kayıtlarda yok: girilmiş tekrar kalemleri elle sayılır.
   */
  elleTekrar?: string[];
  /**
   * Bu aya özel ücret (kuruş) ve ücret şekli; boşsa karttaki ücret. Zirve puantaj aktarımı, geçmiş ayın ücreti kartınkinden
   * farklıysa yazar (Excel "Ücret" sütunu güncel ücreti gösterir).
   */
  ucretKurus?: number;
  ucretSekli?: "AYLIK" | "GÜNLÜK";
}

/** Her ay tekrarlanan kalemin önceki aydan gelen değeri. */
export interface TekrarDegeri {
  kurus: number;
  /** Kaynak ay, "YYYY-MM" */
  donem: string;
}

export type DonemDurumu = "TASLAK" | "KİLİTLİ";

export interface SgkBakiye {
  yil: number;
  ay: number;
  kurus: number;
}

export interface SgkDevirOzeti {
  gelen: SgkBakiye[];
  kullanilanKurus: number;
  yeniKurus: number;
  suresiDolanKurus: number;
  kalan: SgkBakiye[];
  /** Çift bordroda ara bakiyeler ay toplamına ikinci kez girmez. */
  ilkSatir: boolean;
  sonSatir: boolean;
}

/** Kapsam sunucuda çözülür; firma/şube işlemi kişi listesi sınırına takılmaz. */
export type BordroKilitHedefi = readonly number[] | { kapsam: "FIRMA" } | { kapsam: "SUBE"; subeId: number };

export interface BordroSatiri {
  personelId: number;
  /** Kapsamdan bağımsız bordro kilidi: kayıtlı hesap korunur ve satır düzenlenemez. */
  kilitli?: boolean;
  /** Gerçek sicil numarası (Kişi Kartı); yoksa null. Dahili `personelId` ekranda sicil diye gösterilmez. */
  sicilNo?: string | null;
  /**
   * Ay içinde çıkıp yeniden girişte (çift bordro) önceki dönemin satırı: o dönemin istihdam_gecmisi id'si.
   * Ayın son dönemi (çoğunlukla kartın dönemi) null.
   */
  istihdamId: number | null;
  /** Ekran/puantaj anahtarı: "personelId" ya da "personelId-istihdamId". */
  anahtar: string;
  ad: string;
  soyad: string;
  subeId: number;
  subeKodu?: string;
  subeAdi: string;
  /** BRD: aylık bordro kodu (Firma-Şube-AAYY-Sicil-Sıra); satırdan türetilir. */
  brd?: string;
  /** Çalışma lokasyonu (kilitli ayda o ayın kaydı; yoksa null). */
  lokasyonId: number | null;
  lokasyonAdi: string;
  grup: string;
  ucretKurus: number;
  tahakkukSekli: string;
  ucretSekli: string;
  iseGiris: string;
  istenCikis: string | null;
  /** O ayın istihdam döneminin çıkış nedeni (SGK kodu). */
  cikisNedeni?: string | null;
  puantaj: PuantajGirdi;
  /** Puantaj DB'de kayıtlı mı (değilse varsayılandır). */
  kayitli: boolean;
  /** Bu ay kullanılan devreden GV / asgari ücret matrahı (metin TL). */
  devirMatrah: string;
  auDevirMatrah: string;
  /** Şema 33 öncesi kilitli satırlarda devir bilgisi yoktur. */
  sgkDevir?: SgkDevirOzeti;
  /** Devrin kaynağı: önceki ayın bordrosu, personel kartı (işe giriş devri) veya yok. */
  devirKaynagi: string;
  /** O ayın izinleri (yoksa null): özet, prim gününden düşen gün, SGK eksik gün nedeni */
  izin: SatirIzni | null;
  /** İzin ve giriş/çıkışa göre otomatik prim günü */
  otomatikGun: number;
  /** O aya düşen avans toplamı (kuruş) */
  avansKurus: number;
  /** Önceki kayıtlı aydan gelen tekrar değerleri ("o:AD" / "k:AD" -> değer). */
  tekrar: Record<string, TekrarDegeri>;
  /** İcra dosyası id -> bu ay kesilen (kuruş). */
  icra?: Record<string, number>;
  /** Yemek/yol istisnasında kullanılan gün. */
  istisnaGunu?: number;
  /** Yasal detay etiketleri (şema değişikliği gerektirmez; personel kartından doldurulur). */
  kanunNo?: string;
  engelliDerece?: 1 | 2 | 3 | null;
  asgariIstisnaUygula?: boolean;
  besUygula?: boolean;
  /** Motor sonucu (Decimal'ler metin); hesap hatasında null. */
  sonuc: Record<string, unknown> | null;
  hata: string | null;
}

export interface PuantajKaydi {
  personelId: number;
  /** Çift bordroda önceki dönemin satırı (BordroSatiri.istihdamId); ayın son satırı için boş. */
  istihdamId?: number | null;
  puantaj: PuantajGirdi;
}

export interface SatirIzni {
  ozet: string;
  eksikGun: number;
  neden: string | null;
}

export interface BordroDonemi {
  firmaId: number;
  yil: number;
  ay: number;
  durum: DonemDurumu;
  kilitZamani: string | null;
  /** Grid sütunları: tanımlı tüm ödeme/kesinti adları (sıralı) ve bu ay kullanılanlar. */
  odemeTanimlari: string[];
  kesintiTanimlari: string[];
  /** Her ay tekrarlanan kalemler: "o:<ödeme>" / "k:<kesinti>" */
  tekrarKalemleri: string[];
  kullanilanOdemeler: string[];
  kullanilanKesintiler: string[];
  satirlar: BordroSatiri[];
  uyarilar: string[];
}

/** Python `zirve.onizle` çıktısındaki bir personel (para alanları kuruş). */
export interface AktarimPersonel {
  cokluSube?: boolean;
  tc_kimlik_no: string;
  ad: string;
  soyad: string;
  cinsiyet: "E" | "K" | null;
  dogum_tarihi: string | null;
  dogum_yeri: string | null;
  ise_giris: string | null;
  isten_cikis: string | null;
  cikis_nedeni: string | null;
  kidem_baslangic: string | null;
  grup: string;
  ucret_kurus: number;
  ucret_tipi: "ASGARİ" | "DİĞER";
  ucret_sekli: "AYLIK" | "GÜNLÜK";
  tahakkuk_sekli: "NET" | "BRÜT";
  kanun_no: string;
  engelli_derece: 1 | 2 | 3 | null;
  sube_kod: string;
  lokasyon_kod?: string | null;
  departman: string | null;
  gorev: string | null;
  ogrenim: string | null;
  telefon: string | null;
  adres: string | null;
  banka_adi?: string | null;
  iban?: string | null;
  /** Zirve "Müşteri No Personel" (PDKS sicil no); boşsa kart korunur */
  sicil_no?: string | null;
  /** SGK meslek kodu NNNN.NN (Excel'in tarihe çevirdikleri düzeltilmiş) */
  meslek_kodu?: string | null;
  eposta?: string | null;
  /** Medeni durum (Zirve E/B); boşsa kart korunur */
  evli?: boolean | null;
  son_donem: string;
  aktarim_devir_kurus: number;
  aktarim_au_devir_kurus: number;
  /** Zirve 'Otomatik BES uygulansın mı' (yoksa kart korunur) */
  bes_uygula?: boolean;
  bes_sekli?: "ORAN" | null;
  /** 3–100 arası oran; Zirve'de yoksa kartın BES şekli/oranı korunur */
  bes_orani?: string | null;
  devir_kaynagi: string | null;
  /** Aynı işverende önceki (bitmiş) çalışma dönemleri; yeniden işe giriş (şema v13). */
  onceki_donemler?: OncekiDonem[];
  /** Zirve "İşe Giriş Dev.Matrahı" / "İşe Giriş Asg.Ücr.D.M." (kartın dönemi; ay içi yeniden girişte ikinci satırın devri) */
  ise_giris_devir_kurus?: number;
  ise_giris_au_devir_kurus?: number;
  /** Sütun eşleştirmesiyle aktarımda eşleşen mantıksal alan anahtarları. */
  eslesen_alanlar?: string[];
  uyarilar: string[];
}

/** Önceki çalışma dönemi; şube/grup/ücret ve işe giriş devirleri dönemin son satırından (şema v15). */
export interface OncekiDonem {
  ise_giris: string;
  isten_cikis: string;
  cikis_nedeni: string | null;
  sube_kod?: string;
  grup?: string;
  ucret_kurus?: number;
  ucret_sekli?: "AYLIK" | "GÜNLÜK";
  ise_giris_devir_kurus?: number;
  ise_giris_au_devir_kurus?: number;
}

export interface AktarimSube {
  /** "Tüm firmalar" aktarımında şubenin firması */
  firmaId?: number;
  kod: string;
  personelSayisi: number;
  isveren_istisna_orani: string;
  oranTespit?: boolean;
}

export interface ZirveOnizleme {
  dosya: string;
  donemler: string[];
  sonDonem: string;
  baslangic: string;
  satirSayisi: number;
  subeler: AktarimSube[];
  personeller: AktarimPersonel[];
  uyarilar: string[];
}

export type AktarimDurumu = "YENİ" | "GÜNCELLE" | "AYNI";

export interface AktarimKisi extends AktarimPersonel {
  durum: AktarimDurumu;
  personelId: number | null;
  lokasyon_id?: number | null;
  lokasyon_ad?: string | null;
  /** Güncellenecek alanların okunur adları */
  farklar: string[];
  /**
   * Excel'de çıkış tarihi yok ama aynı kişi başka bir firmada sonradan girmiş: o girişten bir gün önce.
   * Yalnız öneridir; kullanıcı onaylamadan karta yazılmaz (arayüz onaylayınca `isten_cikis` alanını doldurur).
   */
  onerilenCikis?: string | null;
  /** Önerinin dayandığı firma (kod) ve giriş tarihi */
  onerilenCikisKaynagi?: string | null;
  /** "Tüm firmalar" aktarımında satırın yazılacağı firma; belirsizse null ve `firmaSecenekleri` dolu (kullanıcı seçer, tahmin edilmez). */
  firmaId?: number | null;
  firmaKod?: string | null;
  /** Firmanın nasıl bulunduğu: "şube eşlemesi", "o ay açık kart", "kart", "kullanıcı seçimi" */
  firmaKaynagi?: string | null;
  firmaSecenekleri?: Array<{ id: number; kod: string }>;
}

/** "Tüm firmalar" aktarım önizlemesinde firma başına özet. */
export interface AktarimFirmaOzeti { firmaId: number | null; firmaKod: string; kisi: number; yeni: number; guncelle: number; ayni: number }

export type ZirveAlanEslesme = { sutun: number } | { sabit: string };
export type ZirveEslesme = Record<string, ZirveAlanEslesme>;

export interface ZirveOkumaSecenegi {
  /** "Tüm firmalar" aktarımında belirsiz satırlar için kullanıcının seçtiği firma: anahtar `TC|şube kodu` */
  firmaAtama?: Record<string, number>;
  sayfa?: string | null;
  baslikSatiri?: number;
  eslesme?: ZirveEslesme;
  lokasyonKaynakId?: number | null;
}

export interface ZirveSablon {
  ad: string;
  tur: "aktarim" | "karsilastirma";
  baslikSatiri: number;
  eslesme: Record<string, { baslik: string } | { sabit: string }>;
}

export interface ZirveExcelDosyaOzeti {
  anahtar: string;
  dosya: string;
  sayfalar: string[];
  sayfa: string;
  baslikSatiri: number;
  basliklar: string[];
  ornekler: string[][];
  satirSayisi: number;
  oneri: ZirveEslesme;
}

export interface AktarimOnizleme extends Omit<ZirveOnizleme, "personeller" | "subeler"> {
  /** Yalnız "Tüm firmalar" önizlemesinde: firma başına kaç kişi yazılacak (firması belirsiz olanlar firmaId null satırında) */
  firmaOzeti?: AktarimFirmaOzeti[];
  subeler: Array<AktarimSube & { subeId: number | null; ad: string | null; mevcutOran?: string | null }>;
  personeller: AktarimKisi[];
}

export interface AktarimSonucu {
  eklenen: number;
  guncellenen: number;
  degismeyen: number;
  subeEklenen: number;
  /** Eklenen önceki çalışma dönemi sayısı */
  donemEklenen?: number;
}

/** Personelin firma / SGK işyeri (şube) / kadro lokasyonu: "Tüm firmalar" listelerinde ve Gösterim seçiminde kullanılır. */
export interface PersonelBaglami {
  ad: string;
  soyad: string;
  firma_kod: string;
  sube_kod: string | null;
  lokasyon_ad: string | null;
}

export interface YillikIzinDurumu {
  personelId: number;
  ad: string;
  soyad: string;
  firma_kod?: string;
  sube_kod?: string | null;
  lokasyon_ad?: string | null;
  baslangic: string;
  /** Tamamlanan hizmet yılı */
  kidemYili: number;
  devirGun: number;
  hakEdilen: number;
  /** Bakiyeden düşen toplam gün (kullanılan izin + parası ödenen gün) */
  kullanilan: number;
  /** `kullanilan` içinde parası ödenen gün (yoksa alan gelmez) */
  odenen?: number;
  /** `kullanilan` içinde, aynı kişinin önceki (kapanmış) kartlarında hizmet tarihinden sonra kullanılan gün (firma/işyeri geçişi) */
  oncekiKartGun?: number;
  /** Önceki karttan devirde ödenip ödenmediği anlaşılamayan durumlar (kullanıcıya sorulmalı) */
  oncekiBelirsiz?: string[];
  kalan: number;
  sonrakiHakTarihi: string;
  sonrakiHakGun: number;
}

/** Firma/işyeri geçişi: aynı kişinin önceki ya da çakışan kartı (özet) */
export interface GecisKartOzeti {
  id: number; firmaId: number; firmaKod: string; firmaAd: string; subeAd: string | null;
  iseGiris: string; istenCikis: string | null; cikisNedeni: string | null;
}
export interface GecisBilgisi {
  /** Kartın işe girişinden önce (ya da o gün) kapanan son kart; yoksa null */
  onceki: (GecisKartOzeti & { ayniFirma: boolean }) | null;
  /** Kıdem başlangıcı işe girişten önce: kıdem önceki karttan devam ediyor */
  kidemDevam: boolean;
  /** Hizmet tarihi (yoksa kıdem, yoksa işe giriş) işe girişten önce */
  hizmetDevam: boolean;
  /** Aynı kişinin başka firmada, bu kartla tarihleri çakışan kartları (eski firmada çıkış girilmemiş olabilir) */
  ciftKartlar: GecisKartOzeti[];
}

// ---- Database bölümü (Faz 5) ----
export interface SemaKolonu {
  ad: string;
  tip: string;
  bosOlamaz: boolean;
  varsayilan: string | null;
  birincilAnahtar: boolean;
}
export interface SemaIliskisi {
  kolon: string;
  hedefTablo: string;
  hedefKolon: string;
  silinince: string;
}
export interface SemaIndeksi {
  ad: string;
  tekil: boolean;
  /** c = CREATE INDEX, u = UNIQUE kısıtı, pk = birincil anahtar */
  kaynak: string;
  kolonlar: string[];
  sql: string | null;
}
export interface SemaNesnesi {
  ad: string;
  tur: "TABLO" | "GÖRÜNÜM";
  sql: string;
  satirSayisi: number | null;
  kolonlar: SemaKolonu[];
  iliskiler: SemaIliskisi[];
  indeksler: SemaIndeksi[];
}
export interface SemaBilgisi {
  surum: number;
  tablolar: SemaNesnesi[];
}
export interface SorguSonucu {
  kolonlar: string[];
  satirlar: unknown[][];
  kesildi: boolean;
  sinir: number;
  sureMs: number;
}

// ---- İşten çıkış (Faz 7) ----

/**
 * SGK işten ayrılış kodları ve varsayılan kıdem / ihbar hakkı (1475 m.14, 4857 m.17 genel kuralı; Yargıtay
 * içtihadıyla değişebilir -> AÇIK, çıkış ekranında değiştirilebilir). Kaynak: SGK 2013/11 sayılı Genelge ve değişiklikleri;
 * 01.04.2021 tarihli 2021/9 sayılı Genelge 29'u kaldırdı, 42–50'yi (4857 m.25/II bentleri) ekledi. 6, 7 ve 29 bilerek yoktur.
 */
export const CIKIS_KODLARI: ReadonlyArray<{ kod: string; ad: string; kidem: boolean; ihbar: boolean }> = [
  { kod: "01", ad: "Deneme süreli iş sözleşmesinin işverence feshi", kidem: false, ihbar: false },
  { kod: "02", ad: "Deneme süreli iş sözleşmesinin işçi tarafından feshi", kidem: false, ihbar: false },
  { kod: "03", ad: "Belirsiz süreli iş sözleşmesinin işçi tarafından feshi (istifa)", kidem: false, ihbar: false },
  { kod: "04", ad: "Belirsiz süreli iş sözleşmesinin işveren tarafından haklı sebep bildirilmeden feshi", kidem: true, ihbar: true },
  { kod: "05", ad: "Belirli süreli iş sözleşmesinin sona ermesi", kidem: true, ihbar: false },
  { kod: "08", ad: "Emeklilik (yaşlılık) veya toptan ödeme nedeniyle", kidem: true, ihbar: false },
  { kod: "09", ad: "Malulen emeklilik nedeniyle", kidem: true, ihbar: false },
  { kod: "10", ad: "Ölüm", kidem: true, ihbar: false },
  { kod: "11", ad: "İş kazası sonucu ölüm", kidem: true, ihbar: false },
  { kod: "12", ad: "Askerlik", kidem: true, ihbar: false },
  { kod: "13", ad: "Kadın işçinin evlenmesi", kidem: true, ihbar: false },
  { kod: "14", ad: "Emeklilik için yaş dışında diğer şartların tamamlanması", kidem: true, ihbar: false },
  { kod: "15", ad: "Toplu işçi çıkarma", kidem: true, ihbar: true },
  { kod: "16", ad: "Sözleşme sona ermeden aynı işverenin diğer işyerine nakil", kidem: false, ihbar: false },
  { kod: "17", ad: "İşyerinin kapanması", kidem: true, ihbar: true },
  { kod: "18", ad: "İşin sona ermesi", kidem: true, ihbar: true },
  { kod: "19", ad: "Mevsim bitimi (iş akdi askıya alınan)", kidem: false, ihbar: false },
  { kod: "20", ad: "Kampanya bitimi (iş akdi askıya alınan)", kidem: false, ihbar: false },
  { kod: "21", ad: "Statü değişikliği", kidem: false, ihbar: false },
  { kod: "22", ad: "Diğer nedenler", kidem: false, ihbar: false },
  { kod: "23", ad: "İşçi tarafından zorunlu nedenle fesih", kidem: true, ihbar: false },
  { kod: "24", ad: "İşçi tarafından sağlık nedeniyle fesih", kidem: true, ihbar: false },
  { kod: "25", ad: "İşçi tarafından işverenin ahlak ve iyiniyet kurallarına aykırı davranışı nedeniyle fesih", kidem: true, ihbar: false },
  { kod: "26", ad: "Disiplin kurulu kararı ile fesih", kidem: false, ihbar: false },
  { kod: "27", ad: "İşveren tarafından zorunlu nedenlerle ve tutukluluk nedeniyle fesih", kidem: true, ihbar: false },
  { kod: "28", ad: "İşveren tarafından sağlık nedeniyle fesih", kidem: true, ihbar: false },
  { kod: "30", ad: "Vize süresinin bitimi", kidem: false, ihbar: false },
  { kod: "31", ad: "Borçlar, Sendikalar, Grev ve Lokavt kanunları kapsamında kendi istek ve kusuru dışında fesih", kidem: false, ihbar: false },
  { kod: "32", ad: "4046 sayılı Kanun m.21 kapsamında özelleştirme nedeniyle fesih", kidem: true, ihbar: true },
  { kod: "33", ad: "Gazeteci tarafından sözleşmenin feshi", kidem: true, ihbar: false },
  { kod: "34", ad: "İşyerinin devri, işin veya işyerinin niteliğinin değişmesi nedeniyle fesih", kidem: true, ihbar: false },
  { kod: "35", ad: "6495 sayılı Kanun nedeniyle devlet memurluğuna geçiş", kidem: false, ihbar: false },
  { kod: "36", ad: "KHK ile işyerinin kapatılması", kidem: false, ihbar: false },
  { kod: "37", ad: "KHK ile kamu görevinden çıkarma", kidem: false, ihbar: false },
  { kod: "38", ad: "Doğum nedeniyle işten ayrılma", kidem: false, ihbar: false },
  { kod: "39", ad: "696 KHK ile kamu işçiliğine geçiş", kidem: false, ihbar: false },
  { kod: "40", ad: "696 KHK ile kamu işçiliğine geçilmemesi sebebiyle çıkış", kidem: false, ihbar: false },
  { kod: "41", ad: "SGK tarafından re'sen işten ayrılış bildirgesi düzenlenen", kidem: false, ihbar: false },
  { kod: "42", ad: "4857 m.25-II-a: yanıltma", kidem: false, ihbar: false },
  { kod: "43", ad: "4857 m.25-II-b: işverene/aile üyesine şeref ve namusa dokunan söz veya davranış", kidem: false, ihbar: false },
  { kod: "44", ad: "4857 m.25-II-c: işyerinde cinsel taciz", kidem: false, ihbar: false },
  { kod: "45", ad: "4857 m.25-II-d: işverene/aile üyesine/işçiye sataşma, sarhoş/uyuşturucu ile işyerine gelme", kidem: false, ihbar: false },
  { kod: "46", ad: "4857 m.25-II-e: hırsızlık, sır ifşası gibi doğruluk ve bağlılığa uymayan davranış", kidem: false, ihbar: false },
  { kod: "47", ad: "4857 m.25-II-f: işyerinde 7 günden fazla hapis cezası gerektiren suç", kidem: false, ihbar: false },
  { kod: "48", ad: "4857 m.25-II-g: izinsiz/haklı nedensiz devamsızlık", kidem: false, ihbar: false },
  { kod: "49", ad: "4857 m.25-II-h: görevleri yapmamakta ısrar", kidem: false, ihbar: false },
  { kod: "50", ad: "4857 m.25-II-ı: kasıt veya ağır ihmalle iş güvenliğini tehlikeye düşürme, zarar", kidem: false, ihbar: false },
];

/** Çıkış ekranı girdisi; boş alanlar varsayılandan doldurulur. Tutarlar kuruş. */
export interface CikisGirdi {
  cikisTarihi: string;
  cikisKodu: string;
  kidemBaslangic?: string | null;
  giydirilmisBrutKurus?: number | null;
  kidemHak?: boolean | null;
  ihbarHak?: boolean | null;
  /** null: yasal süre */
  ihbarGun?: number | null;
  /** Kullanılmayan yıllık izin günü (null: izin kayıtlarından kalan) */
  izinGun?: string | null;
  aciklama?: string | null;
  /**
   * İstisna: ihbar tazminatı Tazminat Bordrosu yerine çıkış ayının ücret bordrosuna yazılsın mı. Verilmezse kayıttaki seçim korunur
   * (yeni kayıtta yazılmaz). Açıkça `true` verilirse o ayın bordrosunda elle değiştirilmiş ihbarın yerine geçer. İzin ücreti her zaman ücret bordrosundadır.
   */
  ihbarBordroyaYaz?: boolean | null;
}

/** Çıkış hesabı (önizleme veya kayıt). Tutarlar metin TL ("1234.56"). */
export interface CikisHesabi {
  personelId: number;
  /** Varsayılanlarla doldurulmuş girdi */
  girdi: Required<CikisGirdi>;
  kayitli: boolean;
  hizmet: { yil: number; ay: number; gun: number };
  /** Giydirilmiş brütün kaynağı (açıklama) */
  brutKaynagi: string;
  kidem: { esasUcret: string; tavan: string; brut: string; damga: string; net: string } | null;
  /** `vergi`: Tazminat Bordrosu'ndaki ihbarın kesintileri ve neti; ihbar ücret bordrosundaysa ya da ay hesaplanamadıysa null. */
  ihbar: { gun: number; yasalGun: number; brut: string; vergi: { gelirVergisi: string; damga: string; net: string } | null } | null;
  izin: { gun: string; tanim: string; tutar: string; netMi: boolean; kalanKayit: number } | null;
  /** Çıkış ayı ücret bordrosu satırı (izin ücreti burada); önizlemede kaydedilmiş gibi hesaplanır */
  bordro: { donem: string; durum: string; brutToplam: string; netOdenecek: string; gelirVergisi: string; damga: string; isciSgk: string } | null;
  /** Kıdem neti + ihbar neti (Tazminat Bordrosu) + çıkış ayı bordro neti */
  toplamOdenecek: string;
  uyarilar: string[];
}

// ---- Beyannameler (Faz 8) ----

export interface IsyeriSicili {
  /** İlk 21 hane (M + iş kolu 4 + ünite yeni 2 + ünite eski 2 + sıra 7 + il 3 + ilçe 2) */
  sicil: string;
  kontrolNo: number;
  araciNo: number;
}

export interface Sigortali {
  sira: number;
  personelId: number;
  /** Bordro satır anahtarı (çift bordroda kişinin iki satırı ayrı sigortalı satırıdır). */
  anahtar: string;
  sigortaliSicil: string | null;
  tckno: string | null;
  ad: string;
  soyad: string;
  /** TL metin ("36237.29") */
  pek: string;
  primIkramiye: string;
  gun: number;
  girisGun: string | null;
  cikisGun: string | null;
  eksikGunSayisi: number;
  eksikGunNedeni: string | null;
  istenCikisNedeni: string | null;
  meslekKod: string | null;
}

export interface Bildirge {
  tahakkuk14857?: { ind5510: string; ind4857: string; istisna: string; prim: string; odenecek: string };
  belgeTuru: number;
  kanun: string;
  sigortalilar: Sigortali[];
  toplamPek: string;
  toplamGun: number;
}

export interface SubeBildirgesi {
  subeId: number;
  subeKod: string;
  subeAd: string;
  isyeri: IsyeriSicili | null;
  bildirgeler: Bildirge[];
  uyarilar: string[];
}

export interface AphbVerisi {
  firmaId: number;
  yil: number;
  ay: number;
  durum: string;
  unvan: string;
  adres: string;
  vergiNo: string | null;
  subeler: SubeBildirgesi[];
  uyarilar: string[];
}

export interface MuhsgkVerisi {
  liste: { basliklar: string[]; satirlar: { anahtar: string; sube: string; alanlar: (string | null)[] }[]; kaynakli: boolean };
  firmaId: number;
  yil: number;
  ay: number;
  durum: string;
  /** Ücret ödemeleri (GV'ye tabi gayrisafi, hesaplanan/istisna/ödenecek GV) — TL metin */
  ucret: { kisi: number; gayrisafi: string; gvMatrahi: string; hesaplananGv: string; asgariIstisna: string; odenecekGv: string };
  damga: { ucretDamgasi: string; kidemDamgasi: string; toplam: string };
  calisanlar: { toplam: number; asgariUcretli: number; diger: number; sgkKapsamDisi: number };
  sgk: Array<{ subeKod: string; subeAd: string; kisi: number; gun: number; pek: string; toplamPrim: string; istisna: string; odenecek: string }>;
  /** e-Bildirge ile bordro karşılaştırması */
  mutabakat: Array<{ kalem: string; bordro: string; beyan: string; fark: string }>;
  uyarilar: string[];
}


// ---- Raporlar (Faz 9) ----

export interface RaporKolonu {
  alan: string;
  baslik: string;
  tur: "metin" | "para" | "sayi" | "tarih";
}

export interface RaporKpi {
  etiket: string;
  deger: string;
  alt?: string;
  vurgu?: "normal" | "iyi" | "uyari" | "tehlike";
}

export interface RaporGrafik {
  baslik: string;
  tur: "bar" | "yatay";
  birim: "para" | "sayi" | "yuzde";
  noktalar: Array<{ etiket: string; deger: number; alt?: string }>;
}

export interface RaporSablonu {
  id: string;
  ad: string;
  tur: string;
  kolonlar: string[];
}

/** Genel rapor tablosu: para alanları "1234.56" metni. */
export interface RaporTablosu {
  baslik: string;
  kolonlar: RaporKolonu[];
  satirlar: Record<string, string | number | null>[];
  toplam: Record<string, string | number | null> | null;
  uyarilar: string[];
  kpiler?: RaporKpi[];
  grafikler?: RaporGrafik[];
}

// ---- Belgeler (Faz 9) ----

export interface SablonTasarimi {
  tarifId?: string;
  tasarimDili: "modern" | "editorial" | "grid" | "minimal" | "brutalist";
  kagitTonu: "white" | "pastel" | "cream" | "slate" | "dark";
  doku: "none" | "dots" | "grid" | "diag";
  vurguSeridi: "none" | "left" | "top" | "frame" | "corner" | "brutal";
  koseYaricapi: 0 | 8 | 14 | 22;
  ustRozet: string;
  qrGoster: boolean;
  muhurGoster: boolean;
  yogunluk: "compact" | "balanced" | "airy";
  vurguRengi: string;
  antetDuzeni: "classic" | "centered" | "minimal" | "none";
  yazi: string;
  boyutPt: number;
  satirAraligi: number;
  kenarMm: number;
  filigran: string;
  isoAltbilgi: boolean;
  iletisimAltbilgi: boolean;
}

export interface StudyoTarifi {
  id: number;
  ad: string;
  tasarim: SablonTasarimi;
  olusturan: string;
  guncelleme: string;
}

export type StudyoBelgeDurumu = "TASLAK" | "INCELEMEDE" | "ONAY_BEKLIYOR" | "YAYINDA" | "REZERV" | "ARSIV";

export interface StudyoBelgeGecmisOgesi {
  zaman: string;
  kullanici: string;
  mesaj: string;
}

export interface StudyoBelge {
  id: number;
  kod: string;
  turKodu: string;
  surecKodu: string;
  ad: string;
  durum: StudyoBelgeDurumu;
  firmaId: number | null;
  firmaKod: string | null;
  firmaUnvan: string | null;
  sablonId: number | null;
  sablonAd: string | null;
  sablonSurum: number | null;
  revizyon: number;
  yayinTarihi: string | null;
  duzenleyen: string;
  onaylayan: string;
  ykOnayli: boolean;
  ykOnayTarihi: string | null;
  ykOnaylayan: string | null;
  kontrolOzeti: string | null;
  mevcutOzet: string;
  kontrolTarihi: string | null;
  kontrolYapan: string | null;
  gecmis: StudyoBelgeGecmisOgesi[];
  olusturma: string;
  guncelleme: string;
}

export interface EvrakKaydi {
  id: number;
  evrakNo: string;
  yil: number;
  sira: number;
  firmaId: number | null;
  firmaKod: string | null;
  firmaUnvan: string | null;
  belgeId: number | null;
  sablonId: number | null;
  personelId: number | null;
  personelAd: string | null;
  belgeKodu: string;
  baslik: string;
  muhatap: string;
  birim: string;
  aciklama: string | null;
  olusturan: string;
  olusturma: string;
}

export interface IcKontrolBulgusu {
  seviye: "HATA" | "EKSIK" | "KONTROL";
  belgeId: number;
  kod: string;
  ad: string;
  turKodu: string;
  sablonId: number | null;
  mesaj: string;
  onayTuru: "YK" | "IC_KONTROL" | null;
  ozet: string | null;
}

export interface IcKontrolRaporu {
  ozet: { toplamBelge: number; hata: number; eksik: number; kontrol: number; uyumlu: number };
  bulgular: IcKontrolBulgusu[];
}

export interface StudyoSemaOzeti {
  id: number;
  ad: string;
  firmaId: number | null;
  firmaKod: string | null;
  aciklama: string | null;
  dugumSayisi: number;
  olusturan: string;
  olusturma: string;
  guncelleme: string;
}

export interface StudyoSema extends StudyoSemaOzeti {
  cizim: { nodes: unknown[]; edges: unknown[] };
}

export interface SablonBilgisi {
  /** Belge Stüdyosu'nda hazırlanmış (kaynağı var) mı; sunucu sürümüne özgü, masaüstünde yok. */
  studyo?: boolean;
  tur_kodu?: string;
  surum?: number;
  tasarim?: Partial<SablonTasarimi> | null;
  id: number;
  firma_id: number | null;
  ad: string;
  tur: string;
  dosya_adi: string;
  boyut: number;
  aciklama: string | null;
  aktif: number;
  guncelleme: string;
}

/** Özlük takibi: çalışan başına zorunlu türlerden hangilerinin belgesi var. */
export interface OzlukTakipSatiri {
  personelId: number;
  sicil: string | null;
  ad: string;
  subeAd: string | null;
  lokasyon: string | null;
  gorev: string | null;
  iseGiris: string;
  /** Tür → belge sayısı (olmayan tür yazılmaz) */
  turler: Record<string, number>;
  eksik: string[];
}
export interface OzlukTakibi { zorunlu: string[]; satirlar: OzlukTakipSatiri[] }

export interface OzlukBelgesi {
  id: number;
  kisi_id?: number | null;
  personel_id: number | null;
  ad: string;
  tur: string;
  tarih: string;
  dosya_adi: string;
  boyut: number;
  aciklama: string | null;
  olusturma: string;
}

// ---- Zirve karşılaştırması (Faz 10) ----

/** Python `zirve.karsilastirma`: bir kişi-ay (para kuruş). */
export interface ZirveKisiAy {
  tc: string;
  donem: string;
  subeKodu: string;
  /** Satırın işe giriş tarihi (aynı ayda iki satırı olanları dönemle eşleştirmek için). */
  iseGiris?: string | null;
  grup: string;
  ucret: number;
  devir: number;
  auDevir: number;
  puantaj: {
    primGunu: number;
    fm1Saat: string;
    fm2Saat: string;
    odemeler: Record<string, { net: number; brut: number }>;
    kesintiler: Record<string, number>;
    /** O ayın net kimliğinden çözülen gerçek ücreti (Excel "Ücret" sütunu güncel ücrettir); brüt tahakkukta yok. */
    ayUcreti?: { kurus: number; sekil: "AYLIK" | "GÜNLÜK" } | null;
  } | null;
  /** Motor sonuç alanı -> Zirve değeri (kuruş). */
  zirve: Record<string, number>;
}

export interface ZirveKarsilastirmaVerisi {
  dosya?: string;
  donemler: string[];
  alanlar: string[];
  /** Prim günü / FM sütunları var: puantaj programa aktarılabilir. */
  puantajli: boolean;
  satirlar: ZirveKisiAy[];
  uyarilar: string[];
}

export interface KarsilastirmaSecenekleri {
  bas: string;
  son: string;
  /** Bu kadar kuruşa kadar fark "aynı" sayılır (0 = tam kuruş). */
  toleransKurus: number;
}

export interface KarsilastirmaOzeti {
  alan: string;
  baslik: string;
  uyan: number;
  toplam: number;
}

export interface KarsilastirmaAyi {
  donem: string;
  eslesen: number;
  ayni: number;
  farkli: number;
  yalnizZirve: number;
  yalnizProgram: number;
  hatali: number;
}

export interface KarsilastirmaSonucu {
  ozet: KarsilastirmaOzeti[];
  aylar: KarsilastirmaAyi[];
  /** Fark nedeni tahmini -> kişi-ay sayısı */
  nedenler: Record<string, number>;
  tablo: RaporTablosu;
  uyarilar: string[];
}

export interface PuantajAktarimSonucu {
  aylar: Array<{ donem: string; aktarilan: number; atlanan: number; durum: string }>;
  uyarilar: string[];
}

// ---- Veri kontrolü (Faz 10) ----

export interface KontrolSonucu {
  kod: string;
  baslik: string;
  /** Sorunlu kayıt sayısı (0 = temiz) */
  adet: number;
  /** En çok 20 örnek (kimlik/ad içermez: tablo ve id) */
  ornekler: string[];
  /** HATA = bozuk veri, UYARI = gözden geçirilmeli */
  seviye: "HATA" | "UYARI";
}

/** Personel ekranındaki "son bordrolar" satırı (kayıtlı bordro satırından). */
export interface PersonelBordroOzeti {
  yil: number;
  ay: number;
  /** Çift bordroda ayın önceki istihdam döneminin satırı; son satırda boş. */
  istihdamId: number | null;
  durum: DonemDurumu;
  primGunu: number | null;
  brutToplamKurus: number;
  netOdenecekKurus: number;
}

/** Ana Sayfa: bir firmanın seçili aydaki durumu. */
export interface FirmaAyOzeti {
  firmaId: number;
  kod: string;
  unvan: string;
  sube: number;
  /** Ay içinde çalışan kişi */
  kisi: number;
  /** Bordro satırı kaydedilmiş kişi */
  kayitli: number;
  durum: "BAŞLANMADI" | "TASLAK" | "KISMİ" | "KİLİTLİ";
  giris: number;
  cikis: number;
  ibanEksik: number;
  izin: number;
  avans: number;
}

export interface AnaOzet {
  yil: number;
  ay: number;
  firmalar: FirmaAyOzeti[];
}

export interface SubeAyOzeti {
  subeId: number;
  kod: string;
  ad: string;
  kisi: number;
  kayitli: number;
  durum: FirmaAyOzeti["durum"];
}

export interface AylikTrendSatiri {
  yil: number;
  ay: number;
  kisi: number;
  brutToplamKurus: number | null;
  netOdenecekKurus: number | null;
}

export interface AnaOzetHareket {
  id: number;
  adSoyad: string;
  firmaKisa: string;
  subeAd: string;
  tarih: string;
}

export interface AnaOzetIzinHareketi {
  id: number;
  adSoyad: string;
  firmaKisa: string;
  tur: string;
  baslangic: string;
  bitis: string;
  gun: number;
}

export interface AnaOzetAyrinti {
  yil: number;
  ay: number;
  firmaId: number | null;
  maliyet: {
    brutToplamKurus: number;
    netOdenecekKurus: number;
    kayitSayisi: number;
  } | null;
  trend: AylikTrendSatiri[];
  subeler: SubeAyOzeti[];
  hareketler: {
    girisler: AnaOzetHareket[];
    cikislar: AnaOzetHareket[];
    izinler: AnaOzetIzinHareketi[];
  };
}

// ---- Excel'den içe aktarma (eşleştirmeli) ----

export type IceTur = "sube" | "lokasyon" | "kisi" | "personel" | "izin" | "avans" | "puantaj" | "kalem" | "icra";

/** Python `excel.oku` hücresi; tarih "YYYY-AA-GG", saat "S:DD" metni. */
export type IceHucre = string | number | boolean | null;

export interface IceKaynak {
  dosya: string;
  sayfalar: string[];
  sayfa: string;
  baslikSatiri: number;
  basliklar: string[];
  /** no: Excel satır numarası */
  satirlar: Array<{ no: number; h: IceHucre[] }>;
}

/** Alan -> Excel sütunu (0 tabanlı) ya da tüm satırlar için sabit değer. */
export type IceEslesme = Record<string, { sutun: number } | { sabit: string }>;

export interface IceSecim {
  tur: IceTur;
  eslesme: IceEslesme;
  /** Personelde: var olan kartlar güncellensin mi */
  guncelle: boolean;
  /** Yalnız yeni personel kartlarında boş ücrete giriş döneminin asgari ücret önerisini uygula. */
  bosUcreteAsgari?: boolean;
  /** Personelde: harici lokasyon isim -> ortak kod eşleştirme kaynağı */
  lokasyonKaynakId?: number | null;
  /** Tüm firmalar modunda: şube/firma adıyla da eşleştir (kapalıyken yalnız kodla). */
  adlaEslestir?: boolean;
  /** Tüm firmalar modunda belirsiz satırlar için elle seçilen firma (Excel satır no -> firma id). */
  satirFirma?: Record<number, number>;
}

export type IceDurum = "YENİ" | "YENİDEN İŞE GİRİŞ" | "GÜNCELLE" | "AYNI" | "HATA";

export interface IceSatir {
  asgariUygulandi?: boolean;
  /** Kaydın ilk Excel satır numarası (seçim anahtarı) */
  id: number;
  /** Birleştirilen tüm Excel satırları */
  satirlar: number[];
  durum: IceDurum;
  tc: string;
  kisi: string;
  /** Tüm firmalar modunda satırın çözülen firması (firma kodu) */
  firma?: string;
  /** Firma çözülemedi: seçilebilecek firmalar (id, kod) */
  firmaAdaylari?: Array<{ id: number; kod: string }>;
  /** Yapılacak işlem / değişiklik */
  ozet: string;
  /** Alan -> okunur değer (çözülemeyende ham hücre) */
  degerler: Record<string, string>;
  hatalar: string[];
  uyarilar: string[];
}

/** Eşleştirilen alanın sütun genelinde tip uygunluğu. */
export interface IceAlanOzeti {
  alan: string;
  dolu: number;
  bos: number;
  uyumsuz: number;
  /** "satır 5: «abc» — sayı bekleniyordu" (en çok 3) */
  ornekler: string[];
}

export interface IceDenetim {
  satirlar: IceSatir[];
  alanlar: IceAlanOzeti[];
  /** Eşleştirme eksikleri; doluysa aktarılamaz */
  genelHatalar: string[];
}

export interface IceSonuc {
  eklenen: number;
  yenidenGiris: number;
  guncellenen: number;
  atlanan: number;
}

/** Kayıtlı eşleştirme: sütunlar başlık adıyla saklanır. */
export interface IceSablon {
  ad: string;
  tur: IceTur;
  baslikSatiri: number;
  eslesme: Record<string, { baslik: string } | { sabit: string }>;
}

/* ------------------------------------------------------------------ firma marka kiti */

export interface MarkaAyari {
  /** Vurgu rengi "#RRGGBB"; null = siyah-beyaz çıktı */
  renk: string | null;
  /** Belge altbilgisi (adres, iletişim); satır sonu olabilir */
  altBilgi: string | null;
}

export interface FirmaMarka extends MarkaAyari {
  logo: Uint8Array | null;
  logoTuru: "png" | "jpeg" | null;
}

/* ------------------------------------------------------------------ puantaj (PDKS) */

/** Bir kişi-günün ham basımı. Saatler "SS:DD"; kod = saat yerine yazılan gün kodu (Hİ, Yİ …). */
export interface PdksKayit {
  /** Aylık satırdaki sabit kadro, günlük mağazadan bağımsızdır. */
  kadroLokasyon?: string | null;
  kadroLokasyonKod?: string | null;
  sicil: string;
  ad: string | null;
  gorev: string | null;
  lokasyon: string | null;
  lokasyonKod?: string | null;
  tarih: string;
  giris: string | null;
  cikis: string | null;
  kod: string | null;
}

export type PdksBicim = "AYLIK" | "LISTE";

export type PdksAlanEslesme = { sutun: number } | { onEk: string } | { sabit: string };
export type PdksEslesme = Record<string, PdksAlanEslesme>;

export interface PdksGunGrubu {
  onEk: string;
  ornekBaslik: string;
  gunler: number[];
  ornekler: string[];
}

export interface PdksExcelDosyaOzeti {
  dosya: string;
  sayfalar: Array<{ ad: string; bicim: PdksBicim | null; baslikSatiri: number }>;
  sayfa: string;
  algilananBicim: PdksBicim | null;
  baslikSatiri: number;
  basliklar: string[];
  ornekler: string[][];
  gunGruplari: PdksGunGrubu[];
  satirSayisi: number;
}

export interface PdksOkumaSecenegi {
  bicim: PdksBicim;
  baslikSatiri: number;
  eslesme: PdksEslesme;
  lokasyonKaynakId?: number | null;
}

export interface PdksSablon {
  ad: string;
  bicim: PdksBicim;
  baslikSatiri?: number;
  eslesme: Record<string, { baslik: string } | { onEk: string } | { sabit: string }>;
}

/** Python `pdks.oku` çıktısı. Birden çok sayfa tanındıysa ve sayfa seçilmediyse sayfa = null, kayit yok. */
export interface PdksVeri {
  dosya: string;
  sayfalar: Array<{ ad: string; bicim: PdksBicim }>;
  sayfa: string | null;
  bicim: PdksBicim | null;
  kayitlar: PdksKayit[];
  uyarilar: string[];
}

export interface PdksEslesmeyenLokasyon {
  kod: string;
  ad: string | null;
  gun: number;
  kisi: number;
  kaynak?: "KOD" | "AD";
  /** "Tüm firmalar" aktarımında lokasyonun ilk görüldüğü firma */
  firmaId?: number;
}

/** Puantajdaki izin günlerinden bulunan izin dönemi (kural: `izin-bul.ts`). */
export type PuantajIzinDurumu = "YENİ" | "ÇAKIŞMA" | "KİLİTLİ" | "EŞLEŞMEMİŞ" | "YOK SAYILDI";
export interface PuantajIzinOnerisi {
  firmaId: number;
  firmaKod: string;
  kisiId: number;
  personelId: number | null;
  sicil: string;
  ad: string;
  lokasyon: string | null;
  /** Puantajdaki gün kodu; Dİ, Cİ ve Eİ mazeret izni olarak kaydedilir */
  kod: "Yİ" | "Aİ" | "R" | "Üİ" | "DZ" | "Dİ" | "Cİ" | "Eİ";
  tur: "YILLIK" | "ALACAK" | "RAPOR" | "ÜCRETSİZ" | "DEVAMSIZLIK" | "MAZERET";
  baslangic: string;
  bitis: string;
  /** Bitişten sonra basımı olan ilk gün; puantajda henüz yoksa null */
  isbasi: string | null;
  gun: number;
  durum: PuantajIzinDurumu;
  /** Aktarılamama nedeni */
  neden: string | null;
  /** Yasal süreyi aşıyor; onaylanabilir ama kendiliğinden işaretlenmez */
  uyari: string | null;
  /** Dönemi bölmeyen aradaki gün (ör. "05.12.2026 Rapor") */
  arada: string | null;
}
export interface PuantajIzinSecimi { kisiId: number; tur: "YILLIK" | "ALACAK" | "RAPOR" | "ÜCRETSİZ" | "DEVAMSIZLIK" | "MAZERET"; baslangic: string; bitis: string }
export interface PuantajIzinSonucu { islenen: number; atlanan: Array<{ ad: string; neden: string }> }

export interface PdksKadroOnerisi {
  /** yalnız "Tüm firmalar" aktarımında dolu */
  firmaId?: number;
  personelId: number;
  personelAd: string;
  sicil: string;
  donem: string;
  mevcutLokasyonId: number | null;
  mevcutLokasyon: string | null;
  onerilenLokasyonId: number;
  onerilenLokasyon: string;
  calisilanGun: number;
  toplamGun: number;
  ilkTarih: string;
}

export interface PdksKadroTasimaGirdi {
  personelId: number;
  lokasyonId: number;
  tarih: string;
  aciklama?: string;
}

export interface PdksOnizleme {
  kadroDegisen: number;
  kadroKaydiGerekli: boolean;
  kadroEslesmeyen: string[];
  ilkTarih: string;
  sonTarih: string;
  /** kişi-gün sayıları */
  yeni: number;
  degisen: number;
  ayni: number;
  kisiler: Array<{ sicil: string; ad: string; lokasyon: string | null; gun: number; personelId: number | null; kaynak: "KAYITLI" | "SİCİL" | "AD" | null;
    /** "Tüm firmalar" aktarımı: satır ve eşleştirme anahtarı (boşsa sicil), kişinin firması (null = belli değil) ve nedeni */
    anahtar?: string; firmaId?: number | null; firmaKod?: string | null; neden?: "YOK" | "BELİRSİZ" }>;
  /** "Tüm firmalar" aktarımında firma başına kişi ve yazılacak gün */
  firmalar?: Array<{ firmaId: number; kod: string; kisi: number; gun: number }>;
  eslesmeyenLokasyonlar: PdksEslesmeyenLokasyon[];
  kadroOnerileri: PdksKadroOnerisi[];
}

export interface PdksSonuc {
  aktarimId: number;
  yeni: number;
  degisen: number;
  ayni: number;
  kisi: number;
  eslesen: number;
  lokasyonDegisen?: number;
  eslesmeyenLokasyonSayisi?: number;
  /** "Tüm firmalar" aktarımı: yazılan firma sayısı ve firması belli olmadığı için yazılmayan kişi */
  firmaSayisi?: number;
  yazilmayanKisi?: number;
  kadroOnerileri?: PdksKadroOnerisi[];
}

export interface PdksAktarim {
  id: number;
  firma_id: number;
  dosya: string;
  sayfa: string;
  bicim: PdksBicim;
  zaman: string;
  kullanici: string;
  ilk_tarih: string;
  son_tarih: string;
  yeni: number;
  degisen: number;
  ayni: number;
}

export interface PuantajGun {
  giris: string | null;
  cikis: string | null;
  kod: string | null;
  lokasyon: string | null;
  /** Günlük kırpma kararı; saat değiştiyse karar düşer */
  kirpma: import("./puantaj-hesap.js").KirpmaKarari | null;
  /** Elle düzeltilmişse: gerekçe ve ham kayıt */
  duzeltme: PuantajDuzeltmeBilgisi | null;
}

export interface PuantajDuzeltmeBilgisi {
  kaynak: import("./puantaj-hesap.js").DuzeltmeKaynagi;
  bildiren: string | null;
  aciklama: string;
  zaman: string;
  kullanici: string;
  ham: { giris: string | null; cikis: string | null; kod: string | null };
  /** Düzeltmeden sonra aktarılan ham kayıt farklı geldiyse true */
  hamDegisti: boolean;
}

export interface PuantajDuzeltme {
  kisiId: number;
  tarih: string;
  giris: string | null;
  cikis: string | null;
  kod: string | null;
  kaynak: import("./puantaj-hesap.js").DuzeltmeKaynagi;
  bildiren: string | null;
  aciklama: string;
}

export type MesaiBicimi = "ÜCRET" | "İZİN" | "ALMAZ" | "ÖZEL";
export type MesaiKaynagi = "PDKS" | "EXCEL";

/** Mesai çarpan ayarları (yüzde: 150 = ×1,5, 100 = ×1,0). */
export interface MesaiKurallari {
  fazlaSaatYuzde: number;
  resmiTatilYuzde: number;
  /** Açıksa resmi tatilde çalışılan saat (norm süreye kadar) PDKS'den de "tatil saati" olarak gelir; kapalıyken yalnız Excel'den gelir */
  tatilOtomatik?: boolean;
}

/** Mesai biçimi ÖZEL olan kişinin hesap kuralı; `baslangic` YYYY-MM. */
export interface MesaiOzelKural {
  baslangic: string;
  tur: "ÇARPAN" | "SABİT";
  fazlaYuzde: number | null;
  tatilYuzde: number | null;
  ustSinirDk: number | null;
  sabitKurus: number | null;
  aciklama: string | null;
}

export interface MesaiOnayBilgisi {
  kaynak: MesaiKaynagi;
  fazlaDk: number;
  tatilDk: number;
  tutarKurus: number;
  zaman: string;
  kullanici: string;
  /** Onay sonrasında puantaj, mahsup, Excel veya çarpan değiştiyse true */
  degisti: boolean;
}

/** Mesai Hesabı satırı; süreler dakika. */
export interface MesaiSatiri {
  anahtar: string;
  /** Kartla eşleşmemiş PDKS kişisinde null */
  personelId: number | null;
  sicil: string;
  ad: string;
  subeAd?: string | null;
  /** Ayın lokasyonu boşsa karttaki kadro lokasyonu */
  kartLokasyonAd?: string | null;
  lokasyon: string | null;
  bicim: MesaiBicimi | null;
  kaynak: MesaiKaynagi;
  cg: number;
  csDk: number;
  normDk: number;
  molaDk: number;
  /** csDk − (normDk + molaDk) */
  mesaiDk: number;
  /** Hafta tatilinde yapılan, hesaba alınmayan çalışma */
  htDk: number;
  mahsupDk: number;
  /** Ücret olarak ödenecek fazla saat (PDKS: artı − mahsup; Excel: fazla_dk) */
  odenecekDk: number;
  /** Resmi tatil / bayram çalışma saati (Excel; ayar açıksa PDKS) */
  tatilDk: number;
  /** Excel'de saat yerine doğrudan net tutar verildiyse true */
  excelTutarMi: boolean;
  netAylikKurus: number | null;
  tutarKurus: number;
  /** Bordrodaki mevcut FAZLA MESAİ ödeme tutarı (kuruş) */
  bordroTutarKurus: number;
  /** Bordroya onay kaydı */
  onay: MesaiOnayBilgisi | null;
  /** Depodaki eksi saat (tüm aylar) */
  bakiyeDk: number;
  /** Bu ayın depoya yazılacak ve yazılmış eksi saati */
  eksiDk: number;
  depoEksiDk: number;
  eksikBasim: number;
  bekleyenKirpma: number;
  uyarilar: string[];
  /** Biçimi ÖZEL olan kişide bu ay geçerli kural (yoksa null; tutar 0 kalır). Yalnız sunucu */
  ozelKural?: MesaiOzelKural | null;
}

export interface MesaiAyi {
  yil: number;
  ay: number;
  /** Ay bitmeden hesaplanmaz (satirlar boş) */
  bitti: boolean;
  bordroKilitli: boolean;
  kurallar: MesaiKurallari;
  /** Mesai ayı kapatılmışsa kim, ne zaman; kapalı ayda Excel, onay, depo ve mahsup değişmez. Yalnız sunucu */
  kapanis?: { kullanici: string; zaman: string } | null;
  excelAdet: number;
  satirlar: MesaiSatiri[];
}

export interface MesaiExcelEslesme {
  tc?: number | null;
  sicil?: number | null;
  fazlaSaat?: number | null;
  tatilSaat?: number | null;
  tutar?: number | null;
}

export interface MesaiExcelOnizlemeSatiri {
  personelId: number | null;
  tc: string | null;
  sicil: string | null;
  ad: string;
  fazlaDk: number;
  tatilDk: number;
  tutarKurus: number | null;
  hesapTutarKurus: number;
  durum: "YENİ" | "GÜNCELLE" | "HATA";
  notlar: string[];
}

export interface MesaiExcelOnizleme {
  dosya: string;
  sayfa: string;
  genelHatalar: string[];
  satirlar: MesaiExcelOnizlemeSatiri[];
  gecerli: number;
  hatali: number;
}

/* ------------------------------------------------------------------ ikinci ödeme takibi */

export type OdemeSirasi = 1 | 2;
export type EksiKararTuru = "AVANS" | "TAMAMLA";
export type BankaOdemeTuru = "TUMU" | "BIRINCI" | "IKINCI";

export interface OdemeKalemDurumu {
  ad: string;
  netKurus: number;
  varsayilan: OdemeSirasi;
  sira: OdemeSirasi;
  /** Kişi-ay istisnası ile varsayılandan farklıysa true */
  degisti: boolean;
}

export interface OdemeEksiKarar {
  tur: EksiKararTuru;
  avansId: number | null;
  avansKesintiDonemi: string | null;
  avansTutarKurus: number | null;
  tamamlaKalem: string | null;
  tamamlaKurus: number | null;
  zaman: string | null;
  kullanici: string | null;
  /** Mevcut bordro/1. ödeme farkıyla uyumluysa true */
  guncel: boolean;
}

export interface OdemeSatiri {
  personelId: number;
  sicil: string;
  ad: string;
  subeAdi: string;
  sonNetKurus: number;
  kalemler: OdemeKalemDurumu[];
  ikinciKalemNetKurus: number;
  onerilenBirinciKurus: number;
  birinciKurus: number | null;
  birinciZaman: string | null;
  birinciKullanici: string | null;
  ikinciKurus: number;
  eksiKarar: OdemeEksiKarar | null;
  cozulmemisEksi: boolean;
  istisnaSayisi: number;
}

export interface OdemeAyi {
  firmaId: number;
  yil: number;
  ay: number;
  bordroKilitli: boolean;
  netOdemeKalemleri: string[];
  satirlar: OdemeSatiri[];
}

/* ------------------------------------------------------------------ hukuki takip (Faz 10c) */

export type IcraDurumu = "AÇIK" | "CEVAPLANDI" | "KAPANDI";
export type ArabuluculukDurumu = "BAŞVURU" | "GÖRÜŞME" | "ANLAŞMA" | "ANLAŞMAMA" | "KAPANDI";
export type ArabulucuUcretPayi = "İŞVEREN" | "ORTAK" | "PERSONEL";
export type ArabuluculukKalemYonu = "HAKEDİŞ" | "KESİNTİ";
export type ArabuluculukKalemTuru = "KIDEM" | "IHBAR" | "MAAS" | "MESAI" | "YILLIK_IZIN" | "PRIM" | "AVANS" | "HACIZ" | "DIGER";
export type ArabuluculukKalemKaynagi = "BORDRO" | "KIDEM" | "EK";

export interface ArabuluculukKalem {
  id?: number;
  yon: ArabuluculukKalemYonu;
  tur: ArabuluculukKalemTuru;
  ad: string;
  kaynak: ArabuluculukKalemKaynagi;
  tutarKurus: number;
  aciklama: string | null;
  sira: number;
}

export interface ArabuluculukVade {
  id?: number;
  vadeTarihi: string;
  tutarKurus: number;
  odemeTarihi: string | null;
  aciklama: string | null;
  sira: number;
}

export interface ArabuluculukBordroMutabakat {
  donem: string;
  bordroNetKurus: number | null;
  kalemBordroNetKurus: number;
  farkKurus: number | null;
  uyumlu: boolean;
}

export interface IcraTakipSatiri {
  id: number;
  /** "Tüm firmalar" görünümünde dolar (firma, SGK şube, kadro lokasyon). */
  firmaId?: number;
  firmaKod?: string;
  subeKod?: string | null;
  lokasyonAd?: string | null;
  personelId: number;
  personelAd: string;
  sicil: string;
  istenCikis: string | null;
  tur: "HACİZ" | "NAFAKA";
  sira: number;
  icraDairesi: string | null;
  dosyaNo: string | null;
  alacakli: string | null;
  toplamBorcKurus: number | null;
  kesilenKurus: number;
  kalanKurus: number | null;
  oran: string;
  aylikTutarKurus: number | null;
  baslangic: string;
  bitis: string | null;
  aktif: boolean;
  tebligTarihi: string | null;
  cevapSonTarihi: string | null;
  cevapTarihi: string | null;
  cevapKalanGun: number | null;
  durum: IcraDurumu;
  icraIban: string | null;
  aciklama: string | null;
}

export interface ArabuluculukSatiri {
  id: number;
  firmaId: number;
  firmaKod?: string;
  subeKod?: string | null;
  lokasyonAd?: string | null;
  personelId: number | null;
  personelAd: string | null;
  basvurucu: string;
  basvuruTarihi: string;
  arabulucu: string | null;
  buroDosyaNo: string | null;
  toplantiTarihi: string | null;
  toplantiKalanGun: number | null;
  durum: ArabuluculukDurumu;
  anlasmaTarihi: string | null;
  anlasmaTutarKurus: number | null;
  odemeVadesi: string | null;
  odemeKalanGun: number | null;
  odemeTarihi: string | null;
  bordroDonemi: string | null;
  arabulucuUcretPayi: ArabulucuUcretPayi | null;
  arabulucuUcretKurus: number | null;
  hakedisToplamKurus: number;
  kesintiToplamKurus: number;
  vadeToplamKurus: number;
  vadeFarkKurus: number | null;
  kalemler: ArabuluculukKalem[];
  vadeler: ArabuluculukVade[];
  mutabakat: ArabuluculukBordroMutabakat | null;
  aciklama: string | null;
}

export interface ArabuluculukKayitGirdi {
  id?: number | null;
  personelId: number | null;
  basvurucu: string | null;
  basvuruTarihi: string;
  arabulucu: string | null;
  buroDosyaNo: string | null;
  toplantiTarihi: string | null;
  durum: ArabuluculukDurumu;
  anlasmaTarihi: string | null;
  anlasmaTutarKurus: number | null;
  odemeVadesi: string | null;
  odemeTarihi: string | null;
  bordroDonemi: string | null;
  arabulucuUcretPayi: ArabulucuUcretPayi | null;
  arabulucuUcretKurus: number | null;
  aciklama: string | null;
  kalemler: ArabuluculukKalem[];
  vadeler: ArabuluculukVade[];
}

export interface ArabuluculukOneri {
  bordroDonemi: string | null;
  kalemler: ArabuluculukKalem[];
  bordroNetKurus: number | null;
  uyarilar: string[];
}

export interface HukukSuresi {
  anahtar: string;
  kaynak: "İCRA" | "ARABULUCULUK";
  kayitId: number;
  personelId: number | null;
  baslik: string;
  kisi: string;
  tarih: string;
  kalanGun: number;
  tur: "İCRA_CEVAP" | "TOPLANTI" | "ODEME";
}

export interface HukukOzeti {
  bugun: string;
  icralar: IcraTakipSatiri[];
  arabuluculuklar: ArabuluculukSatiri[];
  sureler: HukukSuresi[];
}

export interface PuantajKisiGun {
  kisiId: number;
  tarih: string;
}

export interface PuantajAyKisi {
  kisiId: number;
  sicil: string;
  ad: string;
  lokasyon: string | null;
  gorev: string | null;
  personelId: number | null;
  /** Kartla eşleşmişse SGK şubesi ve karttaki kadro lokasyonu (lokasyon süzgeci) */
  subeAd?: string | null;
  kartLokasyonAd?: string | null;
  personelAd: string | null;
  /** Ayın günleri sırasıyla; kayıt yoksa null */
  gunler: Array<PuantajGun | null>;
}

export interface PuantajAyi {
  yil: number;
  ay: number;
  gunSayisi: number;
  kisiler: PuantajAyKisi[];
  kurallar: import("./puantaj-hesap.js").PuantajKurallari;
  /** Basım verisi olan aylar "YYYY-AA" */
  donemler: string[];
}

// ---- Finans modülü (Faz 10e) ----

export type FinansOdemeTuru =
  | "MAAS_1"
  | "MAAS_2"
  | "TAZMINAT"
  | "ARABULUCULUK"
  | "ARABULUCU_UCRET"
  | "ICRA"
  | "BES"
  | "SGK"
  | "MUHTASAR"
  | "DIGER";

export type FinansOdemeDurumu = "PLANLANDI" | "ONAYLANDI" | "KISMI" | "ODENDI" | "IPTAL";
export type FinansKaynakTuru = "ELLE" | "BORDRO" | "CIKIS" | "ARABULUCULUK" | "ICRA";

export interface FinansHareketSatiri {
  odemeKanali?: 'FINANS_TALIMATI' | 'IK_MAAS_HESABI';
  id: number;
  odemeId: number;
  firmaId: number;
  firmaAd: string;
  odemeBaslik: string;
  odemeTur: FinansOdemeTuru;
  tarih: string;
  tutarKurus: number;
  banka: string | null;
  dekontNo: string | null;
  aciklama: string | null;
  kullanici: string;
  zaman: string;
}

export interface FinansOdemeSatiri {
  id: number;
  firmaId: number;
  firmaKod: string;
  firmaUnvan: string;
  personelId: number | null;
  personelAd: string | null;
  tur: FinansOdemeTuru;
  donem: string | null;
  baslik: string;
  alici: string | null;
  aliciIban: string | null;
  vadeTarihi: string;
  tutarKurus: number;
  odenenKurus: number;
  kalanKurus: number;
  durum: FinansOdemeDurumu;
  odemeTarihi: string | null;
  banka: string | null;
  dekontNo: string | null;
  odemeKodu?: string | null;
  kaynakTuru: FinansKaynakTuru;
  kaynakAnahtar: string | null;
  kaynakId: number | null;
  aciklama: string | null;
  kalanGun: number;
  gecikti: boolean;
  hareketSayisi: number;
}

export interface FinansKategoriOzeti {
  tur: FinansOdemeTuru;
  adet: number;
  planlananKurus: number;
  odenenKurus: number;
  kalanKurus: number;
}

export interface FinansAyAkisi {
  ay: string;
  planlananKurus: number;
  odenenKurus: number;
  kalanKurus: number;
  dagilim: Record<FinansOdemeTuru, number>;
}

export interface FinansFiltre {
  firmaId: number | null;
  baslangic?: string | null;
  bitis?: string | null;
  donem?: string | null;
  tur?: FinansOdemeTuru | null;
  durum?: FinansOdemeDurumu | null;
  sadeceAcik?: boolean;
  bugun?: string;
}

export interface FinansOzeti {
  bugun: string;
  toplamPlanlananKurus: number;
  toplamOdenenKurus: number;
  toplamKalanKurus: number;
  gecikenKurus: number;
  gecikenAdet: number;
  buHaftaKurus: number;
  buHaftaAdet: number;
  onayliKurus: number;
  satirlar: FinansOdemeSatiri[];
  kategoriler: FinansKategoriOzeti[];
  ayAkisi: FinansAyAkisi[];
  hareketler: FinansHareketSatiri[];
  uyarilar: string[];
}

export interface FinansSenkronSonucu {
  eklenen: number;
  guncellenen: number;
  atlanan: number;
  farkUyarilari: string[];
}

export interface FinansOdemeGirdi {
  id?: number;
  firmaId: number;
  personelId?: number | null;
  tur: FinansOdemeTuru;
  donem?: string | null;
  baslik: string;
  alici?: string | null;
  aliciIban?: string | null;
  vadeTarihi: string;
  tutarKurus: number;
  durum?: FinansOdemeDurumu;
  banka?: string | null;
  dekontNo?: string | null;
  aciklama?: string | null;
}

export interface FinansHareketGirdi {
  odemeKanali?: 'FINANS_TALIMATI' | 'IK_MAAS_HESABI';
  maasDagilimi?: Array<{personelId:number;tutarKurus:number}>;
  tarih: string;
  tutarKurus: number;
  banka?: string | null;
  dekontNo?: string | null;
  aciklama?: string | null;
}

export type MaasListesiDurumu = "HAZIR" | "IBAN_EKSIK" | "IBAN_HATALI" | "ARABULUCULUK" | "EKSI_FARK" | "SIFIR";
export type MaasListesiIbanDurumu = "GECERLI" | "YOK" | "HATALI";

export interface MaasListesiSatiri {
  personelId: number;
  sicilNo: string;
  adSoyad: string;
  tcKimlikNo: string | null;
  subeAdi: string;
  lokasyonAdi: string;
  departman: string;
  istenCikis: string | null;
  bankaAdi: string | null;
  iban: string | null;
  ibanDurumu: MaasListesiIbanDurumu;
  toplamNetKurus: number;
  birinciKurus: number;
  birinciSabit: boolean;
  ikinciKurus: number;
  odenecekKurus: number;
  durum: MaasListesiDurumu;
  durumNotu: string;
  aciklama: string;
}

export interface MaasListesiGrupOzeti {
  ad: string;
  kisiSayisi: number;
  hazirSayisi: number;
  sorunluSayisi: number;
  birinciKurus: number;
  ikinciKurus: number;
  odenecekKurus: number;
}

export interface MaasListesiFinansBag {
  id: number;
  tur: "MAAS_1" | "MAAS_2";
  durum: FinansOdemeDurumu;
  vadeTarihi: string;
  tutarKurus: number;
  odenenKurus: number;
  odemeTarihi: string | null;
  banka: string | null;
  dekontNo: string | null;
  farkKurus: number;
}

export interface MaasListesiVerisi {
  firmaId: number;
  yil: number;
  ay: number;
  odemeTuru: BankaOdemeTuru;
  bordroDurum: DonemDurumu;
  odenecekKisi: number;
  odenecekToplamKurus: number;
  hazirKisi: number;
  hazirToplamKurus: number;
  ibanSorunluKisi: number;
  ibanSorunluKurus: number;
  arabuluculukHaricKisi: number;
  arabuluculukHaricKurus: number;
  eksiFarkKisi: number;
  sabitlenmemisKisi: number;
  finansBag: MaasListesiFinansBag | null;
  bankaOzeti: MaasListesiGrupOzeti[];
  subeOzeti: MaasListesiGrupOzeti[];
  satirlar: MaasListesiSatiri[];
  uyarilar: string[];
}

// ---- Esnek Çoklu Maaş Ödeme Listesi & Ödeme Kodları (göç 0095) ----
export interface OdemeKoduSatiri {
  id: number;
  kod: string;
  ad: string;
  bankaIslemTipi: string | null;
  varsayilan: boolean;
  aktif: boolean;
  sira: number;
  aciklama: string | null;
}

export interface OdemeKoduGirdi {
  id?: number;
  kod: string;
  ad: string;
  bankaIslemTipi?: string | null;
  varsayilan?: boolean;
  aktif?: boolean;
  sira?: number;
  aciklama?: string | null;
}

export type MaasOdemeKaynagi = "KOK_MAAS" | "BORDRO_NET";
export type MaasOdemeBloke = "YOK" | "KISMI" | "TAM";
export type MaasOdemeEtkinBloke = "YOK" | "KISMI" | "TAM" | "TAM_DEVAM";
export type BankaHesapDurumu = "HAZIR" | "HAZIR_IBAN" | "EKSIK" | "HATALI";

export interface MaasOdemeSutunu {
  id: number;
  firmaId: number;
  yil: number;
  ay: number;
  sira: number;
  odemeTarihi: string;
  odemeKodu: string;
  odemeKoduAd: string;
  bankaIslemTipi: string | null;
  kaynak: MaasOdemeKaynagi;
  baslik: string;
  kilitli: boolean;
  kilitZamani: string | null;
  kilitKullanici: string | null;
  finansOdemeId: number | null;
  finansDurum: FinansOdemeDurumu | null;
  finansOdenenKurus: number;
  finansZamani: string | null;
  aciklama: string | null;
  toplamKurus: number;
  odenecekKisi: number;
  kismiBlokeKisi: number;
  tamBlokeKisi: number;
  bankaEksikKisi: number;
}

export interface MaasOdemeHucre {
  sutunId: number;
  islemKodu: string | null;
  bloke: MaasOdemeBloke;
  etkinBloke: MaasOdemeEtkinBloke;
  otomatikBloke: boolean;
  blokeNedeni: string | null;
  tutarKurus: number;
}

export interface MaasOdemeSatiri {
  donemBlokesi?: boolean;
  mutabakat?: {
    tazminatKurus:number; ekMahsupKurus:number; gerceklesenKurus:number; farkKurus:number;
  };
  personelId: number;
  sicilNo: string;
  adSoyad: string;
  ad: string;
  soyad: string;
  tcKimlikNo: string | null;
  subeId: number;
  subeKodu: string;
  subeAdi: string;
  lokasyonAdi: string;
  departman: string;
  istenCikis: string | null;
  cikisNedeni: string | null;
  nakilMi: boolean;
  arabuluculuk: boolean;
  bankaAdi: string | null;
  bankaSubeKodu: string | null;
  bankaHesapNo: string | null;
  iban: string | null;
  etkinIban: string | null;
  ibanUretildi: boolean;
  bankaDurum: BankaHesapDurumu;
  bankaNotu: string;
  bordroNetKurus: number;
  kokMaasNetKurus: number;
  ekOdemeNetKurus: number;
  toplamOdemeKurus: number;
  kalanNetKurus: number;
  hucreler: Record<number, MaasOdemeHucre>;
}

export interface MaasOdemeGrupOzeti {
  ad: string;
  kisiSayisi: number;
  hazirSayisi: number;
  sorunluSayisi: number;
  bordroNetKurus: number;
  toplamOdemeKurus: number;
  kalanNetKurus: number;
}

export interface MaasOdemeDonemVerisi {
  firmaId: number;
  yil: number;
  ay: number;
  bordroDurum: DonemDurumu;
  sutunlar: MaasOdemeSutunu[];
  satirlar: MaasOdemeSatiri[];
  subeOzeti: MaasOdemeGrupOzeti[];
  bankaOzeti: MaasOdemeGrupOzeti[];
  toplamKisi: number;
  toplamBordroNetKurus: number;
  toplamOdemeKurus: number;
  toplamKalanNetKurus: number;
  bankaEksikKisi: number;
  bankaEksikKurus: number;
  tamBlokeKisi: number;
  kismiBlokeKisi: number;
  arabuluculukHaricKisi: number;
  uyarilar: string[];
}

// ---- Muhasebe ve Maliyet Raporu (Faz 10d, şema v26) ----
export type LokasyonBirim = "MAĞAZA" | "MERKEZ" | "DEPO" | "BÖLGE" | "DİĞER";
export type LokasyonDurum = "NORMAL" | "TADİLAT" | "YENİ" | "KAPALI";

export interface TahakkukSatiri {
  firmaId: number;
  firmaKod: string;
  subeId: number;
  subeKodu?: string;
  subeAdi: string;
  grup: string;
  kisiSayisi: number;
  aylikBrutKurus: number;
  fazlaMesaiBrutKurus: number;
  sairOdemeBrutKurus: number;
  isverenSgkKurus: number;
  isverenIstisnaKurus: number;
  netIsverenSgkKurus: number;
  isverenIssizlikKurus: number;
  odenecekGvKurus: number;
  damgaKurus: number;
  netOdenecekKurus: number;
  netSgkPrimiKurus: number;
  sgkMatrahiKurus: number;
  gvMatrahiKurus: number;
  besKurus: number;
  isverenMaliyetiKurus: number;
}

export interface KesintiSatiri {
  firmaId: number;
  firmaKod: string;
  personelId: number;
  sicilNo: string;
  adSoyad: string;
  grup: string;
  subeAdi: string;
  lokasyonAdi: string;
  departman: string;
  avansKurus: number;
  besKurus: number;
  nafakaKurus: number;
  hacizKurus: number;
  digerKesintiKurus: number;
  toplamKesintiKurus: number;
}

export interface TahakkukKesintiVerisi {
  firmaId: number | null;
  yil: number;
  ay: number;
  tahakkuk: TahakkukSatiri[];
  tahakkukToplam: TahakkukSatiri;
  kesintiler: KesintiSatiri[];
  kesintiToplam: {
    avansKurus: number;
    besKurus: number;
    nafakaKurus: number;
    hacizKurus: number;
    digerKesintiKurus: number;
    toplamKesintiKurus: number;
  };
  uyarilar: string[];
}

export interface MaliyetYanHakSatiri {
  id: number;
  firmaId: number;
  firmaKod: string;
  yil: number;
  ay: number;
  tur: string;
  birim: LokasyonBirim;
  toplamKurus: number;
  indirimKurus: number;
  netKurus: number;
  aciklama: string | null;
}

export interface MaliyetYanHakGirdi {
  id?: number;
  firmaId: number;
  yil: number;
  ay: number;
  tur?: string;
  birim: LokasyonBirim;
  toplamKurus: number;
  indirimKurus?: number;
  aciklama?: string | null;
}

export interface MaliyetTicariSatiri {
  id: number;
  firmaId: number;
  firmaKod: string;
  yil: number;
  ay: number;
  lokasyonId: number | null;
  lokasyonKod: string;
  lokasyonAd: string;
  kanal: "MAGAZA" | "ONLINE";
  ciroKurus: number;
  kotaKurus: number;
  adet: number;
  durum: LokasyonDurum | null;
  aciklama: string | null;
}

export interface MaliyetTicariGirdi {
  firmaId: number;
  yil: number;
  ay: number;
  lokasyonId?: number | null;
  kanal?: "MAGAZA" | "ONLINE";
  ciroKurus: number;
  kotaKurus?: number;
  adet?: number;
  durum?: LokasyonDurum | null;
  aciklama?: string | null;
}

export interface TazminatDokumSatiri {
  kaynak: "CIKIS" | "ARABULUCULUK";
  kaynakId: number;
  yil: number;
  ay: number;
  donem: string;
  firmaId: number;
  firmaKod: string;
  personelId: number | null;
  adSoyad: string;
  neden: string;
  tur: "KIDEM" | "IHBAR" | "ARABULUCU_UCRET";
  bordroyaDahil: boolean;
  netKurus: number;
  damgaKurus: number;
  gvKurus: number;
  toplamKurus: number;
}

export interface KonsolideMetrik {
  bordroKurus: number;
  netOdenecekKurus: number;
  sgkPrimiKurus: number;
  vergiKurus: number;
  gvKurus: number;
  damgaKurus: number;
  kesintilerKurus: number;
  yanHakKurus: number;
  yanHakMagazaKurus: number;
  yanHakMerkezKurus: number;
  yanHakDepoKurus: number;
  yanHakDigerKurus: number;
  tazminatKurus: number;
  kidemKurus: number;
  ihbarKurus: number;
  arabulucuUcretKurus: number;
  toplamMaliyetKurus: number;
  magazaPrimNetKurus: number;
  mesaiNetKurus: number;
  mesaiMagazaNetKurus: number;
  mesaiDepoNetKurus: number;
  mesaiMerkezNetKurus: number;
  ortMesaiSaat: number;
  kisiSayisi: number;
  genelCiroKurus: number;
  magazaCiroKurus: number;
  onlineCiroKurus: number;
  kotaKurus: number;
  kotaAlti80Sayisi: number;
  kotaUstu100Sayisi: number;
  magazaSayisi: number;
  magazaNormalSayisi: number;
  magazaTadilatSayisi: number;
  magazaYeniSayisi: number;
  maliyetCiroOrani: number | null;
  primCiroOrani: number | null;
  kotaBasariOrani: number | null;
}

export interface KonsolideMaliyetVerisi {
  firmaId: number | null;
  yil: number;
  ay: number;
  firmalar: Array<{ firmaId: number; firmaKod: string; firmaUnvan: string; metrik: KonsolideMetrik }>;
  toplam: KonsolideMetrik;
  yanHaklar: MaliyetYanHakSatiri[];
  tazminatlar: TazminatDokumSatiri[];
  uyarilar: string[];
}

export interface DepartmanAyMaliyet {
  departman: string;
  aylar: Array<{ ay: number; maliyetKurus: number; kisiSayisi: number }>;
  toplamMaliyetKurus: number;
  ortKisiSayisi: number;
}

export interface YillikMaliyetVerisi {
  firmaId: number | null;
  yil: number;
  aylar: Array<{ ay: number; kayitli: boolean; metrik: KonsolideMetrik }>;
  toplam: KonsolideMetrik;
  departmanlar: DepartmanAyMaliyet[];
  tazminatlar: TazminatDokumSatiri[];
  uyarilar: string[];
}

export interface ReelMaliyetSatiri {
  firmaId: number;
  firmaKod: string;
  lokasyonId: number | null;
  kod: string;
  ad: string;
  birim: LokasyonBirim;
  konsept: string | null;
  kategori: string | null;
  bolge: string | null;
  derece: string | null;
  il: string | null;
  m2: number | null;
  normKadro: number | null;
  durum: LokasyonDurum;
  kisiSayisi: number;
  ciroKurus: number;
  kotaKurus: number;
  basariOrani: number | null;
  adet: number;
  primNetKurus: number;
  mesaiNetKurus: number;
  ortMesaiSaat: number;
  personelMaliyetiKurus: number;
  pmCiroOrani: number | null;
  mudurKurus: number | null;
  satisMakKurus: number | null;
  satisOrtKurus: number | null;
  kasaKurus: number | null;
  depoKurus: number | null;
}

export type ReelMaliyetDagilimi = "FIILI" | "KADRO";

export interface ReelMaliyetVerisi {
  firmaId: number | null;
  yil: number;
  ay: number;
  dagilim: ReelMaliyetDagilimi;
  satirlar: ReelMaliyetSatiri[];
  toplam: {
    kisiSayisi: number;
    normKadro: number;
    ciroKurus: number;
    kotaKurus: number;
    basariOrani: number | null;
    adet: number;
    primNetKurus: number;
    mesaiNetKurus: number;
    personelMaliyetiKurus: number;
    pmCiroOrani: number | null;
  };
  uyarilar: string[];
}

// ---- Ortak Lokasyon Kataloğu, Tipleri ve Grupları ----

export interface LokasyonTipi {
  id: number;
  kod: string;
  ad: string;
  gruplamali: number;
  coklu_uyelik: number;
  sistem: number;
  aciklama: string | null;
  sira: number;
  aktif: number;
  olusturma: string;
}

export interface LokasyonTipiGirdi {
  kod: string;
  ad: string;
  gruplamali: boolean;
  coklu_uyelik?: boolean;
  aciklama?: string | null;
  sira?: number;
  aktif?: boolean;
}

export interface LokasyonGrup {
  id: number;
  tip_id: number;
  ust_id: number | null;
  kod: string;
  ad: string;
  aciklama: string | null;
  aktif: number;
  olusturma: string;
}

export interface LokasyonGrupGirdi {
  tip_id: number;
  ust_id?: number | null;
  kod: string;
  ad: string;
  aciklama?: string | null;
  aktif?: boolean;
}

export interface LokasyonGrupDetay extends LokasyonGrup {
  tipKod: string;
  tipAd: string;
  uyeIds: number[];
}

export interface LokasyonKatalogSatiri {
  id: number;
  firma_id: number;
  firmaKod: string;
  kod: string;
  ad: string;
  birim: LokasyonBirim;
  konsept: string | null;
  kategori: string | null;
  bolge: string | null;
  derece: string | null;
  il: string | null;
  m2: number | null;
  norm_kadro: number | null;
  durum: LokasyonDurum;
  adres: string | null;
  aktif: number;
  gruplar: Array<{ grupId: number; tipId: number; tipAd: string; grupKod: string; grupAd: string }>;
}

export interface LokasyonKaynak {
  id: number;
  ad: string;
  sira: number;
  olusturma: string;
}

export interface LokasyonEslesmeSatiri {
  lokasyonId: number;
  kod: string;
  ad: string;
  firmaKod: string;
  aktif: number;
  /** kaynak_id -> harici lokasyon ismi */
  degerler: Record<number, string>;
}

export interface LokasyonEslesmeTablosu {
  kaynaklar: LokasyonKaynak[];
  satirlar: LokasyonEslesmeSatiri[];
}

export interface LokasyonEslesmeExcelOnizleme {
  dosya: string;
  onerilenAd: string;
  toplamSatir: number;
  eslesen: Array<{ kod: string; ortakAd: string; hariciAd: string; lokasyonId: number }>;
  atlananBos: number;
  bulunamayanKodlar: string[];
  cakisanAdlar: string[];
}

export interface LokasyonEslesmeExcelSonuc {
  kaynakId: number;
  kaynakAd: string;
  yazilan: number;
  atlananBos: number;
  bulunamayanKodlar: string[];
  cakisanAdlar: string[];
}

// ---- Kişi Kartı ve Personel Geçmişi ----

export type KisiDurumu = "AKTİF" | "PASİF" | "KARA_LİSTE";

export interface Kisi {
  id: number;
  tc_kimlik_no: string;
  ad: string;
  soyad: string;
  sicil_no: string | null;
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
  durum: KisiDurumu;
  kara_liste_nedeni: string | null;
  notlar: string | null;
  olusturma: string;
  guncelleme: string;
}

export interface KisiOzeti extends Kisi {
  aktif_personel_sayisi: number;
  toplam_personel_sayisi: number;
  aktif_firmalar: string | null;
  /** Açık işe girişlerin SGK şubeleri / kadro lokasyonları (virgülle) */
  aktif_subeler?: string | null;
  aktif_lokasyonlar?: string | null;
  belge_sayisi: number;
  son_bordro_donemi: string | null;
}

export type KisiGirdi = Partial<Omit<Kisi, "id" | "olusturma" | "guncelleme">> & {
  tc_kimlik_no: string;
  ad: string;
  soyad: string;
};

export interface KisiIstihdamSatiri {
  id: number;
  bordro_no: string | null;
  sicil_no: string | null;
  sgk_sicil_no: string | null;
  firma_id: number;
  firma_kod: string;
  firma_unvan: string;
  sube_id: number;
  sube_kod: string;
  sube_ad: string;
  lokasyon_id: number | null;
  lokasyon_ad: string | null;
  ise_giris: string;
  isten_cikis: string | null;
  cikis_nedeni: string | null;
  gorev: string | null;
  departman: string | null;
  ucret_kurus: number;
  tahakkuk_sekli: string;
  grup: string;
}

export interface KisiTcSonucu {
  kisi: KisiOzeti;
  istihdamlar: KisiIstihdamSatiri[];
}

export interface PersonelIseGirisGirdi {
  firmaId: number;
  kisiId?: number | null;
  kisi: Partial<KisiGirdi>;
  personel: Record<string, string | number | null>;
  karaListeOnay?: boolean;
  karaListedenCikar?: boolean;
}

export type PersonelGecmisTuru = "GİRİŞ" | "LOKASYON" | "ŞUBE" | "GÖREV" | "ÜCRET" | "ÇIKIŞ" | "DİĞER";
export type PersonelGecmisKaynagi = "ELLE" | "PUANTAJ" | "AKTARIM" | "SİSTEM";

export interface PersonelGecmisSatiri {
  id: number;
  personel_id: number;
  tarih: string;
  tur: PersonelGecmisTuru;
  eski_deger: string | null;
  yeni_deger: string | null;
  lokasyon_id: number | null;
  lokasyon_ad?: string | null;
  sube_id: number | null;
  sube_ad?: string | null;
  ucret_kurus: number | null;
  org_gorev_id?: number | null;
  org_gorev_kod?: string | null;
  org_gorev_ad?: string | null;
  org_birim_id?: number | null;
  org_birim_ad?: string | null;
  kaynak: PersonelGecmisKaynagi;
  aciklama: string | null;
  kullanici: string;
  zaman: string;
}

export interface PersonelGecmisGirdi {
  tarih: string;
  tur: PersonelGecmisTuru;
  eski_deger?: string | null;
  yeni_deger?: string | null;
  lokasyon_id?: number | null;
  sube_id?: number | null;
  ucret_kurus?: number | null;
  org_gorev_id?: number | null;
  org_birim_id?: number | null;
  aciklama?: string | null;
  kartiGuncelle?: boolean;
}

// ---- Yan Haklar: Multinet / Yemek Kartı (Faz 6.1, şema v37) ----

export type YemekGrubu = "MAGAZA" | "MERKEZ_DEPO";
export type YolBolgesi = "ISTANBUL" | "ANKARA" | "IZMIR" | "BURSA";
export type YemekYuklemeDurumu = "ONERI" | "ONAYLI";

export interface YanHakTarifeSatiri {
  id: number;
  kalem: "YEMEK" | "YOL";
  grup: YemekGrubu | "";
  bolge: YolBolgesi | "";
  gecerlilikBas: string;
  gunlukKurus: number;
  ustSinirKurus: number | null;
  sabitKurus: number | null;
  aciklama: string | null;
  /** Yalnız sunucu: bu gün sayısı ve üstünde yol doğrudan üst sınırdır (İstanbul 26). */
  tamAyGun?: number;
  /** Yalnız sunucu: virgülle lokasyon adları; yol yalnız adı bunları içeren lokasyonlara verilir (boş = bölgenin tamamı). */
  kapsam?: string;
}

export interface YemekYuklemeSatiri {
  personelId: number;
  sicilNo: string | null;
  ad: string;
  lokasyonId?: number | null;
  lokasyonKod: string | null;
  lokasyonAd: string | null;
  /** SGK işyeri (şube) kodu; Gösterim seçiciyle gruplama için */
  subeKod?: string | null;
  grup: YemekGrubu;
  /** Seçilen puantaj ayındaki fiili gün (yalnız mağaza); puantaj yoksa null */
  fiiliGun: number | null;
  yemekKurus: number;
  yolBolge: YolBolgesi | "";
  yolGun: number;
  yolKurus: number;
  toplamKurus: number;
  /** İçerdeki bakiye; manuel girilen tek kalem */
  mahsupKurus: number;
  yuklenecekKurus: number;
  durum: YemekYuklemeDurumu;
  /** Ay içinde ayrılanların önerileri onay için elle seçilir. */
  ayIcindeAyrildi?: boolean;
  uyarilar: string[];
}

export interface YemekYuklemeOzeti {
  firmaId: number;
  yil: number;
  ay: number;
  /** Mağaza yemek günü için esas alınan puantaj dönemi "YYYY-AA" */
  puantajDonemi: string;
  puantajVar: boolean;
  /** Bugün dahil, seçilen ayda puantaj kaydı bulunan son gün. */
  puantajSonTarih: string | null;
  /** Puantaj ayı bitene kadar ödeme yalnızca önizlenebilir. */
  onayEngeli: string | null;
  satirlar: YemekYuklemeSatiri[];
  toplamYemekKurus: number;
  toplamYolKurus: number;
  toplamMahsupKurus: number;
  toplamYuklenecekKurus: number;
  uyarilar: string[];
}

export interface YemekBakiyeSatiri {
  personelId: number;
  ad: string;
  sicilNo: string | null;
  yil: number;
  ay: number;
  yuklenenKurus: number;
  mahsupKurus: number;
  geriCekimKurus: number;
  kaynak: string;
}

// ---- Eksik gün mutabakatı ----

export type EksikTuru = "RAPOR" | "ÜCRETSİZ" | "DEVAMSIZLIK";
export type EksikGunler = Record<EksikTuru, number>;
export type MutabakatDurumu = "ESIT" | "FARK" | "YALNIZ_PUANTAJ" | "YALNIZ_IZIN" | "ONAYLI" | "ONAY_BAYAT";

export interface MutabakatSatiri {
  personelId: number;
  sicil: string | null;
  ad: string;
  subeAd?: string | null;
  lokasyonAd?: string | null;
  puantaj: EksikGunler;
  izin: EksikGunler;
  /** izin − puantaj, tür bazında */
  fark: EksikGunler;
  durum: MutabakatDurumu;
  belgeIslendi: boolean;
  onay: { zaman: string; kullanici: string; not: string | null } | null;
}

export interface MutabakatOzeti {
  yil: number;
  ay: number;
  satirlar: MutabakatSatiri[];
  sayilar: Record<MutabakatDurumu, number>;
  /** puantajı yüklenmemiş: karşılaştırma yalnız izin tarafını gösterir */
  puantajYok: boolean;
}

export interface PersonelNakilGirdi {
  cikisTarihi: string;
  girisTarihi: string;
  subeId: number;
  lokasyonId?: number | null;
  cikisNedeni?: string | null;
}

export interface NormKadroKisi {
  personelId: number;
  firmaId: number;
  firmaKod: string;
  ad: string;
  soyad: string;
  sicil: string | null;
  lokasyonId: number | null;
  kartLokasyonId?: number | null;
  subeKod: string;
  departman?: string | null;
  gorev: string | null;
  gorevAnahtar?: string | null;
  sozlesmeTuru?: string | null;
  fte?: number;
  etkinFte?: number;
  izinGun?: number;
  uzunIzinli?: boolean;
  disi: number;
  /** Yer nereden geldi: ELLE (kullanıcı), PUANTAJ (o ayın en çok günü), KART (kartın kadro lokasyonu), YOK. */
  kaynak: "ELLE" | "PUANTAJ" | "KART" | "YOK";
  /** Puantaj gün dağılımı metni, örn. "M01 18 gün, M02 4 gün". */
  dagilim: string;
  /** PDKS lokasyon bazlı gün dağılımı (destek matrisi için). */
  calisilanGunler?: Array<{ lokasyonId: number; gun: number }>;
  /** Bu ay bordro/puantajdaki fazla mesai saati. */
  fmSaat?: number;
  /** Yalnız `alan.ucret` + `bordro.oku` izni varsa dolu; aksi halde null. */
  maliyetKurus?: number | null;
}

export interface NormGorevHedefGirdi {
  id: number;
  gorevAnahtar: string;
  gorevAd: string;
  norm: number;
  kaynak: "DONEM" | "KALICI";
}

export interface NormGorevSatiri {
  gorevAnahtar: string;
  gorevAd: string;
  hedefId: number | null;
  norm: number | null;
  kaynak: "DONEM" | "KALICI" | "YOK";
  fiili: number;
  etkinFiili: number;
  uzunIzinliSayisi: number;
  fark: number | null;
}

export interface NormDestekHareketi {
  kaynakId: number;
  kaynakKod: string;
  kaynakAd: string;
  kaynakFirmaKod: string;
  hedefId: number;
  hedefKod: string;
  hedefAd: string;
  hedefFirmaKod: string;
  kisiSayisi: number;
  toplamGun: number;
  kisiler: Array<{ personelId: number; ad: string; gun: number }>;
}

export interface NormDengelemeOnerisi {
  kaynakId: number;
  kaynakKod: string;
  kaynakAd: string;
  kaynakFirmaKod: string;
  kaynakFark: number;
  hedefId: number;
  hedefKod: string;
  hedefAd: string;
  hedefFirmaKod: string;
  hedefFark: number;
  onerilenKisi: number;
  eslesme: "BOLGE" | "IL" | "BIRIM";
  gorevAd: string | null;
  gerekce: string;
}

export interface NormKirilimSatiri {
  etiket: string;
  lokasyonSayisi: number;
  norm: number;
  fiili: number;
  etkinFiili: number;
  fark: number;
  dolulukOrani: number | null;
  m2: number | null;
  m2BasiKisi: number | null;
  fmSaat: number;
  maliyetKurus: number | null;
  farkMaliyetiKurus: number | null;
  acikTalepSayisi: number;
}

export interface NormKadroSatiri {
  id: number;
  firmaId?: number;
  firmaKod: string;
  kod: string;
  ad: string;
  birim: string | null;
  konsept?: string | null;
  kategori?: string | null;
  bolge?: string | null;
  derece?: string | null;
  il?: string | null;
  m2?: number | null;
  durum?: string | null;
  norm: number | null;
  sabitNorm?: number | null;
  hedefKaynak?: "DONEM" | "SABIT" | "YOK";
  hedefNot?: string | null;
  fiili: number;
  etkinFiili?: number;
  toplamFte?: number;
  kismiSureliSayisi?: number;
  uzunIzinliSayisi?: number;
  fark: number;
  dolulukOrani?: number | null;
  gorevKirilimi?: NormGorevSatiri[];
  gizliAcik?: boolean;
  destekAlinanGun?: number;
  destekVerilenGun?: number;
  netDestekGun?: number;
  fmSaat?: number;
  maliyetKurus?: number | null;
  farkMaliyetiKurus?: number | null;
  acikTalepSayisi?: number;
  kisiler: NormKadroKisi[];
}

export interface NormKadroOzeti {
  yil: number;
  ay: number;
  lokasyonlar: NormKadroSatiri[];
  kadrosuz: NormKadroKisi[];
  sayilmayan: NormKadroKisi[];
  toplamNorm: number;
  toplamFiili: number;
  toplamEtkinFiili?: number;
  toplamFte?: number;
  toplamUzunIzinli?: number;
  dolulukOrani?: number | null;
  eksikLokasyonSayisi?: number;
  fazlaLokasyonSayisi?: number;
  eksikKisiToplam?: number;
  fazlaKisiToplam?: number;
  gizliAcikLokasyonSayisi?: number;
  toplamFmSaat?: number;
  toplamMaliyetKurus?: number | null;
  toplamFarkMaliyetiKurus?: number | null;
  genelKisiBasiMaliyetKurus?: number | null;
  acikTalepSayisi?: number;
  ucretGorunur?: boolean;
  kaliciNormYazabilir?: boolean;
  destekHareketleri?: NormDestekHareketi[];
  dengelemeOnerileri?: NormDengelemeOnerisi[];
  gorevSecenekleri?: Array<{ anahtar: string; ad: string; kisi: number }>;
}

export type NormTalepOncelik = "DÜŞÜK" | "NORMAL" | "YÜKSEK" | "ACİL";
export type NormTalepDurum = "TALEP" | "İLANDA" | "GÖRÜŞME" | "TEKLİF" | "KAPANDI" | "İPTAL";

export interface NormTalep {
  id: number;
  lokasyonId: number;
  lokasyonKod: string;
  lokasyonAd: string;
  firmaKod: string;
  bolge: string | null;
  gorevAnahtar: string | null;
  gorevAd: string;
  adet: number;
  oncelik: NormTalepOncelik;
  durum: NormTalepDurum;
  hedefTarih: string | null;
  aciklama: string | null;
  acanKullanici: string;
  guncelleyen: string;
  olusturma: string;
  guncelleme: string;
}

export interface NormTrendNoktasi {
  donem: string;
  yil: number;
  ay: number;
  toplamNorm: number;
  toplamFiili: number;
  toplamEtkinFiili: number;
  dolulukOrani: number | null;
  fmSaat: number;
  maliyetKurus: number | null;
}

export interface NormKararKaydi {
  tur: "KARAR" | "ROTASYON";
  id: number;
  personelId: number;
  personelAd: string;
  sicil: string | null;
  firmaKod: string;
  donem: string | null;
  tarih: string;
  eskiLokasyon: string | null;
  yeniLokasyon: string | null;
  karar: string;
  kaynak: string;
  aciklama: string | null;
  kullanici: string;
}

export interface NormExcelOnizlemeSatiri {
  sayfa: "LOKASYON" | "GOREV";
  satirNo: number;
  kod: string;
  lokasyonAd: string | null;
  gorevAd: string | null;
  mevcutNorm: number | null;
  yeniNorm: number | null;
  notMetni: string | null;
  durum: "YENİ" | "GÜNCELLENECEK" | "AYNI" | "HATA" | "YETKİSİZ";
  mesaj: string | null;
}

export interface NormExcelOnizleme {
  dosyaAdi: string;
  yil: number;
  ay: number;
  kalici: boolean;
  ozet: { yeni: number; guncellenecek: number; ayni: number; hatali: number; yetkisiz: number };
  satirlar: NormExcelOnizlemeSatiri[];
}

export interface NormCiktiSonuc {
  dosyaAdi: string;
  mime: string;
  veri: string;
}

export interface KadroOneriKarari {
  personelId: number;
  donem: string;
  karar: "ONAY" | "RET";
}

/* ---- Multinet kart numarası ve yükleme Excel'i (yalnız sunucu sürümü) ---- */
export interface MultinetKartSatiri {
  personelId: number;
  ad: string;
  sicilNo: string | null;
  /** Son 4 hane görünür: "•••• 1234"; kart yoksa null */
  kartMaske: string | null;
  /** Tam numara yalnız "kartgor" izni olanlara döner */
  kartNo: string | null;
  baslangic: string | null;
  /** Aynı firmada aynı aktif numarayı taşıyan başka kişi var mı (yalnız eski/elle bozulmuş veri için güvenlik ağı) */
  yinelenen: boolean;
  /** İşten ayrılmış kişi (geçmiş ay yüklemesi için kart girilebilir) */
  ayrildi: boolean;
}
export interface MultinetKartGecmisSatiri { id: number; kartMaske: string; baslangic: string; bitis: string | null; neden: string | null; olusturan: string | null }
export interface MultinetKartExcelDosya { anahtar: string; dosya: string; sayfa: string; basliklar: string[]; satirSayisi: number; kartSutunu: number | null; sicilSutunu: number | null; tcSutunu: number | null }
export interface MultinetKartExcelSatiri { satir: number; durum: "YENI" | "DEGISIR" | "AYNI" | "HATA"; kimlik: string; ad: string | null; kartMaske: string | null; personelId: number | null; hata: string | null }
export interface MultinetKartExcelOnizleme { dosya: string; genelHatalar: string[]; satirlar: MultinetKartExcelSatiri[]; yeni: number; degisir: number; ayni: number; hatali: number }
export interface MultinetYuklemeSorunu { personelId: number; ad: string; sicilNo: string | null; sorun: "KART_YOK" | "KART_YINELENEN"; ayrinti: string }
/** Ana yükleme dışındaki yükleme türleri (yalnız sunucu, multinet_ek). */
export type YemekEkTuru = "FARK" | "EK" | "LIMIT" | "PRIM" | "HAFTASONU" | "MAGAZACILIK_GUNU" | "GUN_TAMAMLAMA" | "IL_DISI";
export interface YemekEkSatiri {
  id: number; personelId: number; ad: string; sicilNo: string | null; tur: YemekEkTuru;
  /** gün × günlük = tutar; sabit tutarda ikisi de null */
  gun: number | null; gunlukKurus: number | null; tutarKurus: number; aciklama: string; durum: "ONERI" | "ONAYLI"; kaydeden: string;
}
export interface YemekEkGirdi { tur: YemekEkTuru; personelIdler: number[]; gun: number | null; gunlukKurus: number | null; tutarKurus: number | null; aciklama: string }
export interface MultinetSiparis {
  id: number; yil: number; ay: number; tur: YemekEkTuru | "ANA"; siparisNo: string; siparisTarihi: string; aktifTarihi: string | null; tutarKurus: number; aciklama: string;
  faturaNo: string; faturaTarihi: string | null; faturaKurus: number | null; odenenKurus: number | null;
}
export type MultinetSiparisGirdi = Omit<MultinetSiparis, "id"> & { id: number | null };
/** listeler: programda onaylı yükleme toplamı (ay × tür), siparişle karşılaştırmak için */
export interface MultinetSiparisOzeti { siparisler: MultinetSiparis[]; listeler: Array<{ ay: number; tur: YemekEkTuru | "ANA"; kurus: number }> }
/** Portal bakiye raporu; saklanmaz. ad null = sicil bu firmada yok. yuklenenKurus = o yıl deftere göre net yüklenen. */
export interface MultinetBakiyeRaporu { dosya: string; okunamayan: number; satirlar: Array<{ satir: number; sicilNo: string; ad: string | null; ayrildi: boolean; bakiyeKurus: number; yuklenenKurus: number; sonIslem: string }> }
export interface YanHakTarifeGirdi {
  kalem: "YEMEK" | "YOL"; grup: YemekGrubu | ""; bolge: YolBolgesi | ""; gecerlilikBas: string; gunlukKurus: number; ustSinirKurus: number | null; sabitKurus: number | null; tamAyGun: number | null; kapsam: string;
}
export type MultinetYuklemeTuru = "TOPLAM" | "YEMEK" | "YOL";
export interface MultinetYuklemeKontrolu {
  firmaId: number; yil: number; ay: number;
  /** Yalnız ONAYLI satırlar dosyaya girer */
  onayliSatir: number;
  /** Dosyaya girecek kişi sayısı (tutarı 0 ya da eksi olanlar yazılmaz) */
  kisi: number;
  /** Tür başına dosya toplamı (kuruş) — dosyadaki tutarların toplamıyla kuruşu kuruşuna eşittir */
  toplamKurus: number;
  yemekKurus: number;
  yolKurus: number;
  sifirAtlanan: number;
  sorunlar: MultinetYuklemeSorunu[];
}

/* ---- Multinet Ayrılış Uzlaştırma (yalnız sunucu sürümü) ---- */
export interface YemekAyrilisSatiri {
  personelId: number;
  sicilNo: string | null;
  ad: string;
  lokasyonAd: string | null;
  cikisTarihi: string;
  ayGunu: number;
  kalanGun: number;
  /** Tarihli tarifedeki aylık Merkez/Depo yemek tutarı (ONAYLI satırda onay anındaki sabit değer) */
  aylikKurus: number;
  hakEdilmeyenKurus: number;
  /** Elle girilir (Multinet'ten bakılır); girilmediyse null */
  kartKalanKurus: number | null;
  geriCekimKurus: number | null;
  fazlaKurus: number | null;
  /** Maaştan "MULTİNET KESİNTİSİ" olarak kesilen (ONERI'de tahmin) */
  kesintiKurus: number | null;
  /** Net yetmeyen, kesilemeyen kısım: Açık / 196 Avans */
  acikKurus: number | null;
  acikKapali: boolean;
  acikKapanisNotu: string | null;
  durum: "ONERI" | "ONAYLI";
  uyarilar: string[];
}

/* ---- Modül → bordro sözleşmesi (yalnız sunucu sürümü) ---- */
export type OneriDurumu = "onerildi" | "onaylandi" | "reddedildi" | "geri_alindi" | "dustu";
export interface ModulOnerisiSatiri {
  id: number; modul: string; kaynakId: number; kaynakSurum: number; firmaId: number; personelId: number; istihdamId?: number | null; adSoyad: string; yil: number; ay: number;
  kalem: string; netKurus: number; durum: OneriDurumu; oncekiKurus: number | null; dokumBaglantisi: string;
  oneren: string; oneriZamani: string; kararVeren: string | null; kararZamani: string | null;
}
/** Bordro kalemindeki tutar ile önerinin tutarı farklı (onayda: üstüne yazılsın mı; geri almada: sonradan değişmiş). */
export interface OneriCakismasi { oneriId: number; personelId: number; adSoyad: string; kalem: string; mevcutKurus: number; yeniKurus: number }

/* ---- Prim (yalnız sunucu sürümü; hesap @bordro/motor prim.ts) ---- */
export interface PrimMagazaSatiri extends PrimMagaza { kod: string; adlar: string[]; lokasyonId: number | null; kotasizTablo: number; franchise?: boolean; /** Geçerli yüzde (elle verilmişse o) */ yuzde: string; /** Ciro / kota */ kuralYuzde: string; elleYuzde: string | null; elleYuzdeSebep: string; elleYuzdeKaydeden: string; belge: string | null; mudurCarpani: string; kasaKurus: number; belgePrimiKurus: number }
export interface PrimGorevKaydi extends PrimGorevSatiri { unvan: string; elle: boolean }
/** `yuz`: satır yüzdesi, `myz`: kişiye özel mağaza yüzdesi (1 = %100); ikisi ve satır bazındaki `mud` mağaza kimliğiyle. */
export type PrimDegisenHucre = PrimHucresi | "yuz" | "myz" | "kot";
/** Kişinin bir mağazadaki satışı ve kişisel kotası. `yuzde`: net satış / geçerli kota (kota yoksa null). */
export interface PrimKisiMagazasi { magazaId: number; satisKurus: number; iadeKurus: number; netKurus: number; /** Geçerli kota (elle verilmişse o) */ kotaKurus: number; dosyaKotaKurus: number; yuzde: string | null }
export interface PrimDegisikligi { hucre: PrimDegisenHucre; magazaId: number; verilen: string; kural: string; /** Kaynak veri/parametre değişti: bugünkü kural, değişiklik anındakinden farklı */ kuralDegisti: boolean; sebep: string; kaydeden: string; zaman: string }
export interface PrimRotasyonYeri {
  lokasyonId: number;
  magazaId: number | null;
  ad: string;
  gun: number;
  oran: number;
  magazaYuzde: string | null;
  kadroMu: boolean;
}
export interface PrimRotasyonUyarisi {
  kadroMagazaId: number | null;
  toplamGun: number;
  disGun: number;
  disOran: number;
  yerler: PrimRotasyonYeri[];
}
export interface PrimMudursuzMagaza {
  magazaId: number;
  ad: string;
  yuzde: string;
}
export interface PrimKisiSatiri {
  personelId: number; adSoyad: string; sicil: string; firmaId: number; firmaAd: string; bordroda: boolean; gorevler: PrimGorevKaydi[]; sonuc: PrimSonucu; degisiklikler: PrimDegisikligi[]; magazalar: PrimKisiMagazasi[];
  sayimBorcKurus: number; satisKurus: number; netKurus: number; kotaKurus: number; iadeKendiKurus: number; iadeBaskaKurus: number; onlineUrun: number; onlineKusurlu: number;
  /** Bordroda onaylı prim (yoksa null) */
  onayliKurus: number | null;
  rotasyonlar: PrimRotasyonYeri[];
  rotasyonUyarisi: PrimRotasyonUyarisi | null;
  kotaliMudurUyarisi: boolean;
  /** Personel kartındaki kadro lokasyon adı (mağaza listesiyle eşleşmemişse görünür). */
  kadroLokasyonAd?: string | null;
}
export type PrimSatirTuru = "satis" | "kota" | "online";
export interface PrimEslesmeyen { tur: PrimSatirTuru; id: number; sicil: string; ad: string; magazaAd: string; kurus: number; adet: number; kisiYok: boolean; magazaYok: boolean; oneriPersonelId: number | null; durumNotu?: string | null }
export interface PrimOzelSatisSatiri { id: number; sicil: string; ad: string; magazaAd: string; satisKurus: number; iadeKurus: number; netKurus: number }
export interface PrimKontrolu { kod: string; seviye: "DURDURUR" | "UYARIR"; metin: string; adet: number; ayrinti: string[] }
export interface PrimBolgeMagazaOzeti {
  magazaId: number;
  ad: string;
  ciroKurus: number;
  kotaKurus: number;
  yuzde: string;
  belge: string | null;
}
export interface PrimDestekMagaza extends PrimBolgeMagazaOzeti {
  id: number;
  reelBolge: string | null;
  not: string;
}
export interface PrimAlanMuduru {
  personelId: number;
  adSoyad: string;
  unvan: string;
  firmaAd: string;
  ucretKurus: number;
  primGunu: number;
}
export interface PrimBolgeSatiri {
  bolge: string; magazaSayisi: number; ciroKurus: number; kotaKurus: number; yuzde: string; carpan: string; farkKurus: number; sepetMagaza: number; belgeOrt: string; sepetKurus: number;
  reelMagazalar: PrimBolgeMagazaOzeti[];
  destekMagazalar: PrimDestekMagaza[];
}
export interface PrimLokasyonGrubu {
  id: number;
  tipKod: string;
  tipAd: string;
  kod: string;
  ad: string;
  uyeSayisi: number;
}
export interface PrimOzeti {
  durum: "YOK" | "TASLAK" | "GÖNDERİLDİ"; surum: number; /** null: bu ay için henüz seçilmedi */ sayimKesintisi: boolean | null; kadroZamani: string | null; lokasyonGrupId: number | null; netKurus: number; sayimKurus: number; toplamKurus: number; kuralToplamKurus: number;
  kisiSayisi: number; primliSayisi: number; degisenSayisi: number; kontroller: PrimKontrolu[]; oneri: { bekleyen: number; onayli: number; reddedilen: number; geriAlinan: number };
}
export interface PrimOdemeHedefi {
  hedefPersonelId: number;
  hedefIstihdamId: number | null;
  firmaId: number;
  firmaAd: string;
  subeAd: string;
  donemEtiketi: string;
  tutarKurus: number;
  oneriDurumu: OneriDurumu | null;
}
export interface PrimOdemeDagitimGirdisi {
  hedefPersonelId: number;
  hedefIstihdamId: number | null;
  tutarKurus: number;
}
export interface PrimOdemeSatiri {
  kaynakPersonelId: number;
  adSoyad: string;
  sicil: string;
  netKurus: number;
  sayimKurus: number;
  toplamKurus: number;
  ciftBordro: boolean;
  paylasimTamam: boolean;
  dagitilanKurus: number;
  farkKurus: number;
  hedefler: PrimOdemeHedefi[];
}
export type PrimDuzenlemeAlani = "veriler" | "parametreler" | "gonderim";
export interface PrimAyModu {
  yalitilmis: boolean; acikAlanlar: PrimDuzenlemeAlani[]; surum: number;
  kaynakZamani: string | null; kilitZamani: string | null; kilitleyen: string | null;
}
export interface PrimBolgeGrubu { id: number; ad: string; uyeSayisi: number }
export interface PrimBolgeAktarimSonucu { grup: number; magaza: number; mudur: number; uyarilar: string[] }
export interface PrimAyi {
  ayModu: PrimAyModu;
  yil: number; ay: number; ozet: PrimOzeti; parametreDonemi: string; parametre: PrimParametre; magazalar: PrimMagazaSatiri[]; bolgeler: PrimBolgeSatiri[]; kisiler: PrimKisiSatiri[];
  odemeTablosu: PrimOdemeSatiri[];
  lokasyonGruplari: PrimLokasyonGrubu[];
  mudursuzMagazalar: PrimMudursuzMagaza[];
  alanMudurleri: PrimAlanMuduru[];
  /** Listede olmayan, elle eklenebilecek ay çalışanları */
  digerKisiler: Array<{ id: number; ad: string }>; eslesmeyenler: PrimEslesmeyen[]; onlineSatislar: PrimOzelSatisSatiri[]; franchiseSatislar: PrimOzelSatisSatiri[]; yoksayilan: number;
}
/** Prim / İkramiye karşılama ekranı için üç bloğun özet bilgisi. */
export interface PrimGirisOzeti {
  magaza: {
    sonDonem: { yil: number; ay: number } | null;
    durum: "YOK" | "TASLAK" | "GÖNDERİLDİ";
    kisiSayisi: number;
    primliSayisi: number;
    netKurus: number;
    bekleyenOnay: number;
    onayliSayisi: number;
    toplamCalisma: number;
    kapsamAd: string | null;
  };
  ikramiye: {
    calismaSayisi: number;
    sonDonem: { yil: number; ay: number } | null;
    toplamKurus: number;
    kisiSayisi: number;
  };
  merkezDepo: {
    calismaSayisi: number;
    sonDonem: { yil: number; ay: number } | null;
    toplamKurus: number;
    kisiSayisi: number;
    lokasyonSayisi: number;
    personelSayisi: number;
  };
}
/** Kaydedilmeyen kota denemesi: bütün kotalara yüzde değişim (−5 = %5 düşük), istenen mağazada ayrı değer. Mağaza ve kişisel kotaya aynı oran uygulanır. */
export interface PrimKotaDenemesi { yuzde: number; magazalar: Array<{ magazaId: number; yuzde: number }> }
/** Simülasyon sonucu. `netKurus`: ödenecek net prim (sayım kesintisi düşülmüş). `basari`: kişisel kotası olan mağazalardaki net satış ÷ kota. */
export interface PrimOnizleme { toplamKurus: number; netKurus: number; primliSayisi: number; kisiler: Array<{ personelId: number; netKurus: number; basari: number | null }>; magazalar: Array<{ id: number; yuzde: string }> }
/** Prim sicilinin geçmiş bir aydaki satışı (Satış Geçmişi'nden, bütün mağazaları toplam). */
export interface PrimGecmisAyi { sicil: string; donem: string; satisKurus: number; iadeKurus: number; netKurus: number; kotaKurus: number; basari: number | null; magazalar: string[] }
export type PrimListeTuru = "magaza" | "kisisel" | "online";
export interface PrimParametreDonemi { gecerlilik: string; deger: PrimParametre; surum: number; guncelleyen: string; guncelleme: string | null; /** Bu değerlerle ödemesi onaylanmış ay var: değiştirilemez */ kilitli: boolean }
export interface PrimAktarimSayisi { baslik: string; yeni: number; degisen: number; ayni: number; silinen: number }
export interface PrimAktarimSonucu { dosya: string; sayfalar: PrimAktarimSayisi[]; /** Dosyada dolu gelen kota ve online listeleri */ listeler: PrimListeTuru[]; taninmayan: string[]; uyarilar: string[] }
export interface PrimSayimHareketi { id: number; personelId: number; adSoyad: string; tur: string; kurus: number; donem: string | null; aciklama: string; kaydeden: string; zaman: string }
export interface PrimHucreSonucu { kisi: PrimKisiSatiri | null; ozet: PrimOzeti }
export interface PrimGorevGirdisi { gorev: PrimGorevi; magazaId: number | null; bolge: string | null; ucretKurus: number; primGunu: number; primYuzdesi?: number }
export interface PrimMagazaGirdisi { id: number | null; ad: string; bolge: string | null; tur: PrimMagazaTuru; ciroKurus: number; kotaKurus: number; urunAdedi: number | null; faturaAdedi: number | null; belgeOrt: string | null; kotasizTablo: number; franchise?: boolean; lokasyonId: number | null; elleYuzde: string | null; elleYuzdeSebep: string }

/* ---- Satış geçmişi (yalnız sunucu sürümü; göç 0033) ---- */
export type SatisDosyaTuru = "satis" | "kota" | "magaza";
/** Yüklenen ay kümesi. `oncekiKurus`: bekleyen dosyada, aynı ayın şu an geçerli toplamı (yoksa null). */
export interface SatisDosyasi { id: number; donem: string; tur: SatisDosyaTuru; durum: "BEKLİYOR" | "ONAYLI"; dosyaAdi: string; satir: number; kisi: number; magaza: number; toplamKurus: number; oncekiKurus: number | null; uyari: string; kaydeden: string; zaman: string }
export interface SatisDosyaOkuma { dosya: string; okunan: SatisDosyasi[] }
/** Aylık diziler `aylar` ile aynı sıradadır; kuruş. */
export interface SatisKisisi { kisi: string; sicil: string; ad: string; personelId: number | null; calisiyor: boolean; magaza: string; net: number[]; kota: number[]; /** Kotası olduğu mağazalardaki net satış: başarı bunun kotaya oranıdır */ kotaliNet: number[] }
export interface SatisMagazasi { id: number; ad: string; net: number[]; kota: number[]; satici: number }
export interface SatisPerformansi { aylar: string[]; tumAylar: string[]; kisiler: SatisKisisi[]; magazalar: SatisMagazasi[] }
export interface SatisKisiAyi { donem: string; magaza: string; satisKurus: number; iadeKurus: number; netKurus: number; urun: number; belge: number; kotaKurus: number; basari: string | null }
/** Kişinin bir günde bir üründen net satışı. `urun`: dosyada ürün kodu/adı varsa. */
export interface SatisGunUrunu { tarih: string; magaza: string; grup: string; cinsiyet: string; urun: string; adet: number; iadeKurus: number; netKurus: number }
export interface SatisUrunGrubu { grup: string; cinsiyet: string; adet: number[]; net: number[] }
export interface SatisUrunOzeti { aylar: string[]; gruplar: SatisUrunGrubu[] }

// ── Dış API (yalnız sunucu) ───────────────────────────────────────────────
export type ApiGrubu = "firma" | "parametre" | "izin" | "rapor" | "bordro";
/** Deneme kapsamı: hepsi düşük kişisel veri düzeyinde (ad, TC, IBAN, ücret yok). */
export const API_GRUPLARI: ReadonlyArray<{ kod: ApiGrubu; ad: string; aciklama: string; uclar: string[] }> = [
  { kod: "firma", ad: "Firma, şube, lokasyon", aciklama: "Kod, ad ve il; vergi ve SGK sicil numarası yok", uclar: ["/firmalar", "/firmalar/{firma}/subeler", "/firmalar/{firma}/lokasyonlar"] },
  { kod: "parametre", ad: "Yasal parametreler", aciklama: "Asgari ücret, SGK tavanı, vergi dilimleri", uclar: ["/parametreler/{yıl}"] },
  { kod: "izin", ad: "İzin bakiyesi", aciklama: "Personel numarasıyla hak, kullanılan, kalan gün; ad yok", uclar: ["/personel/{no}/izin-bakiye"] },
  { kod: "rapor", ad: "Rapor listesi", aciklama: "Yalnız rapor adları, içerik yok", uclar: ["/raporlar"] },
  { kod: "bordro", ad: "Aylık bordro (TC ve ücret)", aciklama: "Ad soyad, TC, ücret, brüt, kesintiler, net ve maliyet; IBAN ve icra yok. Claude'a verilmez.", uclar: ["/firmalar/{firma}/bordro/{yıl}/{ay}"] },
];
export interface ApiAnahtarGirdisi { ad: string; /** null = tüm firmalar */ firmalar: number[] | null; gruplar: ApiGrubu[]; dakikaSiniri: number; bitis: string }
export interface ApiAnahtarSatiri extends ApiAnahtarGirdisi { id: number; onek: string; durum: "ETKIN" | "BITIYOR" | "BITTI" | "IPTAL"; olusturan: string; sonIstek: string | null }
export interface ApiYeniAnahtar { id: number; anahtar: string }
export interface ApiOzeti {
  acik: boolean; /** ayri: salt okunur rol; deneme: uydurma veritabanı; yok: API açılamaz */ baglanti: "ayri" | "deneme" | "yok"; https: boolean;
  son24: { istek: number; hata: number; engel: number };
  gruplar: Array<(typeof API_GRUPLARI)[number] & { acik: boolean }>; anahtarlar: ApiAnahtarSatiri[];
}
export interface ApiGunlukSatiri { id: number; zaman: string; uygulama: string | null; uc: string; firma: string | null; kayit: number; kod: number; ms: number }

// ---------------------------------------------------------------- Taşeron personel takibi (şema v47)

export type TaseronHesapBirimi = "GUN" | "SAAT" | "AYLIK_SABIT";
export type TaseronMesaiYuvarlama = "YOK" | "TAM" | "YARIM";

export interface TaseronMesaiAyari {
  acik: boolean;
  /** Bu saatten sonraki çıkış mesai sayılır (HH:MM). */
  esikCikis: string;
  saatUcretiKurus: number;
  yuvarlama: TaseronMesaiYuvarlama;
  /** Pazar günü mesai saat ücreti çarpanı (varsayılan 1). "%100 ek" = 2. */
  pazarCarpan?: number;
  /** Resmî tatil günü mesai saat ücreti çarpanı (varsayılan 1). */
  tatilCarpan?: number;
}

/** Taşeronun fiyat teklifi (günlük, kişi başı; para kuruş): personele ödenenler + yasal kesintiler = günlük maliyet; + hizmet bedeli = günlük fatura. */
export interface TaseronTeklif {
  netKurus: number;
  yolKurus: number;
  yemekKurus: number;
  kiyafetKurus: number;
  isgKurus: number;
  /** Teklifteki diğer personel gideri (varsa). */
  digerPersonelKurus: number;
  /** Yasal kesintiler: teklifte yazıldığı gibi tutar olarak girilir (işçi + işveren payları). */
  sgkIsciKurus: number;
  issizlikIsciKurus: number;
  gvKurus: number;
  damgaKurus: number;
  sgkIsverenKurus: number;
  issizlikIsverenKurus: number;
  /** Diğer giderler (ör. İŞKUR istihdam teşviki kalemi). */
  digerGiderKurus: number;
  /** Hizmet bedeli oranı (% olarak, ör. 14). */
  hizmetBedeliYuzde: number;
}

/** Sözleşme sürümünün hesap parametreleri (JSON olarak `taseron_surum.parametre`). Para: kuruş. */
export interface TaseronParametreleri {
  hesapBirimi: TaseronHesapBirimi;
  /** Fiyat grubu → birim fiyat (kuruş): GUN = kişi/gün, SAAT = kişi/saat, AYLIK_SABIT = kişi/dönem. */
  fiyatlarKurus: Record<string, number>;
  mesai: TaseronMesaiAyari;
  /** Fiyat grubu (ör. lokasyon) bazında mesai kuralı: verilen alanlar `mesai`yi ezer, verilmeyenler varsayılandan gelir. */
  mesaiGrup?: Record<string, Partial<TaseronMesaiAyari>>;
  /** Resmî tatil günleri (YYYY-AA-GG); bu günlerdeki mesai `tatilCarpan` ile çarpılır. Yıllık elle güncellenir. */
  resmiTatiller?: string[];
  /** Cumartesi/Pazar günlerinde gün (saat) ücreti çarpanı; 1 = fark yok (AÇIK: sözleşmeye göre). */
  haftaSonuCarpan: number;
  kdvOrani: number;
  /** KDV tevkifatı (ör. 9/10, 606 İşgücü temin); yoksa null. */
  tevkifat: { pay: number; payda: number } | null;
  /** İsteğe bağlı: fiyat grubu → teklif dökümü. Fiyat (fiyatlarKurus) hesabı yine kayıtlı fiyattan yapılır; teklif doğrulama/izleme içindir. */
  teklif?: Record<string, TaseronTeklif>;
}

export interface TaseronPuantajGirdisi {
  personelId: number;
  ad: string;
  yerId: number | null;
  yer: string;
  grup: string;
  tarih: string;
  giris: string | null;
  cikis: string | null;
  mesaiSaat: number | null;
}

export interface TaseronHesapSatiri {
  personelId: number;
  ad: string;
  yer: string;
  grup: string;
  gun: number;
  mesaiSaat: number;
  gunTutarKurus: number;
  mesaiTutarKurus: number;
  toplamKurus: number;
}

export interface TaseronHesapSonucu {
  satirlar: TaseronHesapSatiri[];
  toplamGun: number;
  toplamMesaiSaat: number;
  gunTutarKurus: number;
  mesaiTutarKurus: number;
  matrahKurus: number;
  kdvKurus: number;
  tevkifatKurus: number;
  odenecekKurus: number;
  uyarilar: string[];
}

export interface TaseronFirmaSatiri {
  iliskiId: number;
  firmaId: number;
  taseronFirmaId: number;
  taseron: string;
  hizmet: string;
  vergiNo: string | null;
  aktif: boolean;
  baslangic: string | null;
  bitis: string | null;
  yerler: { id: number; ad: string; grup: string; lokasyonId: number | null }[];
  surumSayisi: number;
  aktifSurum: string | null;
  personelSayisi: number;
}

export interface TaseronSurumu {
  id: number;
  iliskiId: number;
  sozlesmeId: number | null;
  gecerliFrom: string;
  aciklama: string | null;
  parametre: TaseronParametreleri;
}

export interface TaseronSozlesmeSatiri {
  id: number;
  iliskiId: number;
  ad: string;
  baslangic: string | null;
  bitis: string | null;
  otomatikUzama: boolean;
  dosyaYolu: string | null;
  aciklama: string | null;
  kalanGun: number | null;
}

export interface TaseronOzeti {
  iliskiler: TaseronFirmaSatiri[];
  sozlesmeler: TaseronSozlesmeSatiri[];
  surumler: TaseronSurumu[];
  donem: { bas: string; bit: string };
  donemler: TaseronDonemOzeti[];
}

export interface TaseronDonemOzeti {
  iliskiId: number;
  taseron: string;
  gun: number;
  kisi: number;
  hesapMatrahKurus: number | null;
  fatura: TaseronFaturaSatiri | null;
  durum: "FATURA_YOK" | "UYUMLU" | "FARKLI" | "PUANTAJ_YOK" | "PARAMETRE_YOK";
}

export interface TaseronFaturaSatiri {
  id: number;
  iliskiId: number;
  bas: string;
  bit: string;
  faturaNo: string | null;
  tarih: string | null;
  matrahKurus: number;
  kdvKurus: number;
  tevkifatKurus: number;
  odenecekKurus: number;
  aciklama: string | null;
}

export interface TaseronFaturaGirdisi {
  iliskiId: number;
  bas: string;
  bit: string;
  faturaNo: string | null;
  tarih: string | null;
  matrahKurus: number;
  kdvKurus: number;
  tevkifatKurus: number;
  odenecekKurus: number;
  aciklama?: string | null;
}

export interface TaseronPuantajSatiri {
  id: number;
  personelId: number;
  ad: string;
  yerId: number | null;
  yer: string;
  tarih: string;
  giris: string | null;
  cikis: string | null;
  mesaiSaat: number | null;
  hesapMesaiSaat: number;
  gunTutarKurus: number;
  mesaiTutarKurus: number;
  toplamKurus: number;
  excelTutarKurus: number | null;
}

export interface TaseronDonemHesabi {
  iliskiId: number;
  bas: string;
  bit: string;
  surum: TaseronSurumu | null;
  hesap: TaseronHesapSonucu | null;
  satirlar: TaseronPuantajSatiri[];
  fatura: TaseronFaturaSatiri | null;
  /** Fatura − hesap (kuruş); fatura yoksa null. */
  fark: { matrahKurus: number; kdvKurus: number; tevkifatKurus: number; odenecekKurus: number } | null;
}

/** Excel'den okunan ham puantaj satırı (Python `taseron.puantaj_oku`). */
export interface TaseronExcelSatiri {
  sayfa: string;
  tarih: string;
  ad: string;
  yer: string;
  giris: string | null;
  cikis: string | null;
  mesaiSaat: number | null;
  excelTutarKurus: number | null;
}

export interface TaseronPuantajDosyasi {
  sayfalar: { ad: string; satir: number; excelToplamKurus: number }[];
  satirlar: TaseronExcelSatiri[];
}

export interface TaseronYerEslesmesi {
  /** Dosyadaki yer adı → var olan yer (yerId) ya da yeni yer (grup ile). */
  ad: string;
  yerId: number | null;
  grup: string;
}

export interface TaseronPuantajOnizleme {
  satir: number;
  bas: string;
  bit: string;
  excelToplamKurus: number;
  yerler: { ad: string; satir: number; yerId: number | null; grup: string }[];
  kisiler: { ad: string; gun: number; var: boolean }[];
  mukerrer: { ad: string; tarih: string; yer: string; adet: number }[];
  mevcutSatir: number;
}

export interface TaseronSgkDosyasi {
  donem: string;
  belgeCesidi: string | null;
  isyeriSicil: string | null;
  unvan: string | null;
  satirlar: {
    sno: number; tc: string; ad: string; soyad: string; ucretKurus: number; ikramiyeKurus: number;
    primGun: number; eksikGun: number; girisGg: number; cikisGg: number; cikisNedeni: string; eksikGunNedeni: string; meslekKodu: string;
  }[];
}

export interface TaseronFaturaDosyasi {
  faturaNo: string | null;
  tarih: string | null;
  alici: string | null;
  matrahKurus: number | null;
  kdvOrani: number | null;
  kdvKurus: number | null;
  tevkifatYuzde: number | null;
  tevkifatKurus: number | null;
  odenecekKurus: number | null;
}

export interface TaseronSgkMutabakatSatiri {
  ad: string;
  tc: string | null;
  puantajGun: number;
  sgkPrimGun: number;
  fark: number;
  sgkUcretKurus: number;
  belge: string;
  durum: "UYUMLU" | "SGK_FAZLA" | "PUANTAJ_FAZLA" | "SGK_YOK" | "PUANTAJ_YOK" | "SIFIR_GUN";
}

export interface TaseronSgkMutabakati {
  iliskiId: number;
  donem: string;
  listeler: { belgeCesidi: string; satir: number }[];
  satirlar: TaseronSgkMutabakatSatiri[];
  ozet: { uyumlu: number; fark: number; sifirGun: number; puantajdaSgkYok: number };
}

/** Bordro dökümü PDF tasarımları (şablonlar: cikti-sablon.ts). */
export type BordroCiktiTasarimi =
  | "klasik_yatay"
  | "ozet_dikey"
  | "detayli_yatay"
  | "kisi_bordro_dikey"
  | "nokta_vuruslu";

/** PostgreSQL kullanıcıya özel adlandırılmış ana ekran satırı (göç 0101). */
export interface KullaniciAnaTuval {
  kullanici_id: number;
  id: string;
  ad: string;
  duzen: unknown[];
  not_metin: string;
  guncelleme: string | Date;
}
