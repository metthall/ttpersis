/**
 * Zirve bordro Excel aktarımı ve karşılaştırması için alan tanımları ve otomatik sütun eşleştirme önerisi.
 * Saf modüldür (DB ve motor bağımlılığı yok); arayüz `@bordro/db/zirve-alanlar` ile alır.
 */
import { sade } from "./ice-alanlar.js";
import type { ZirveEslesme } from "./tipler.js";

export { sade } from "./ice-alanlar.js";

export type ZirveAlanTuru = "aktarim" | "karsilastirma";

export interface ZirveAlanTanimi {
  alan: string;
  ad: string;
  grup: string;
  zorunlu?: boolean | "kosullu";
  varsayilanBaslik?: string;
  esAdlar?: string[];
  aciklama?: string;
  sabitOlur?: boolean;
  sabitSecenekler?: string[];
}

export const ZIRVE_AKTARIM_ALANLARI: readonly ZirveAlanTanimi[] = [
  // Temel Bordro & Sicil
  {
    alan: "donem", ad: "Dönem", grup: "Temel Bordro & Sicil", zorunlu: true, varsayilanBaslik: "Dönem",
    esAdlar: ["donem", "bordro donemi", "ay", "yil ay", "bordro ayi"],
  },
  {
    alan: "tc_kimlik_no", ad: "TC kimlik no", grup: "Temel Bordro & Sicil", zorunlu: true, varsayilanBaslik: "Tc Kimlik No",
    esAdlar: ["tc kimlik no", "tc", "tc no", "tckn", "tc kimlik", "kimlik no", "t c kimlik no", "tc kimlik numarasi"],
  },
  {
    alan: "ad_soyad", ad: "Adı Soyadı", grup: "Temel Bordro & Sicil", zorunlu: "kosullu", varsayilanBaslik: "Adı Soyadı",
    aciklama: "Ad ve Soyad ayrı sütunlardaysa boş bırakıp aşağıdakileri seçin",
    esAdlar: ["adi soyadi", "ad soyad", "personel adi soyadi", "personel", "ad ve soyad"],
  },
  {
    alan: "ad", ad: "Ad (ayrı sütunsa)", grup: "Temel Bordro & Sicil", zorunlu: "kosullu",
    esAdlar: ["adi", "isim", "personel adi"],
  },
  {
    alan: "soyad", ad: "Soyad (ayrı sütunsa)", grup: "Temel Bordro & Sicil", zorunlu: "kosullu",
    esAdlar: ["soyadi", "personel soyadi"],
  },
  {
    alan: "ise_giris", ad: "İşe giriş tarihi", grup: "Temel Bordro & Sicil", zorunlu: true, varsayilanBaslik: "İşe Giriş Tar.",
    esAdlar: ["ise giris tar", "ise giris tarihi", "ise giris", "giris tarihi", "ise baslama", "ise baslama tarihi"],
  },
  {
    alan: "sube_kod", ad: "Şube kodu (SGK işyeri)", grup: "Temel Bordro & Sicil", zorunlu: true, varsayilanBaslik: "Şube Kodu",
    sabitOlur: true, esAdlar: ["sube kodu", "sube kod", "sube", "isyeri kodu", "isyeri", "sgk sube"],
  },
  {
    alan: "ucret", ad: "Ücret", grup: "Temel Bordro & Sicil", zorunlu: true, varsayilanBaslik: "Ücret",
    esAdlar: ["ucret", "ucreti", "maas", "net ucret", "brut ucret", "aylik ucret"],
  },
  {
    alan: "ucret_sekli", ad: "Ücret şekli", grup: "Temel Bordro & Sicil", varsayilanBaslik: "Ücret Ş.",
    sabitOlur: true, sabitSecenekler: ["AYLIK", "GÜNLÜK"], aciklama: "Boşsa AYLIK",
    esAdlar: ["ucret s", "ucret sekli", "ucret tipi sekli"],
  },
  {
    alan: "tahakkuk_sekli", ad: "Tahakkuk şekli", grup: "Temel Bordro & Sicil", varsayilanBaslik: "Tahak.Şekli",
    sabitOlur: true, sabitSecenekler: ["NET", "BRÜT"], aciklama: "Boşsa NET",
    esAdlar: ["tahak sekli", "tahakkuk sekli", "tahakkuk", "net brut"],
  },
  {
    alan: "grup", ad: "Personel grubu", grup: "Temel Bordro & Sicil", varsayilanBaslik: "Personel Grubu",
    sabitOlur: true, sabitSecenekler: ["NORMAL", "EMEKLİ", "ENGELLİ", "KAPICI", "ÇIRAK", "YÖNETİM"], aciklama: "Boşsa NORMAL",
    esAdlar: ["personel grubu", "grup", "sigorta grubu"],
  },

  // Devir ve Vergi Matrahları
  {
    alan: "devir_matrah", ad: "Devir GV matrahı", grup: "Devir ve Vergi Matrahları", varsayilanBaslik: "Devir V.Matrahı",
    esAdlar: ["devir v matrahi", "devir matrahi", "kumulatif matrah", "devreden gv matrahi", "gv devir"],
  },
  {
    alan: "gv_matrahi", ad: "Gelir vergisi matrahı", grup: "Devir ve Vergi Matrahları", varsayilanBaslik: "Gelir Ver.Matrahı",
    esAdlar: ["gelir ver matrahi", "gelir vergisi matrahi", "gv matrahi"],
  },
  {
    alan: "au_devir_matrah", ad: "A.Ü. devir matrahı", grup: "Devir ve Vergi Matrahları", varsayilanBaslik: "A.Ü. Devir V.Matrahı",
    esAdlar: ["a u devir v matrahi", "au devir", "au devir matrahi", "asgari ucret devir matrahi"],
  },
  {
    alan: "au_istisna", ad: "A.Ü. vergi istisnası", grup: "Devir ve Vergi Matrahları", varsayilanBaslik: "A.Ü. Ver. İstis.",
    esAdlar: ["a u ver istis", "asgari ucret vergi istisnasi", "au istisna"],
  },
  {
    alan: "ise_giris_devir", ad: "İşe giriş devir matrahı", grup: "Devir ve Vergi Matrahları", varsayilanBaslik: "İşe Giriş Dev.Matrahı",
    esAdlar: ["ise giris dev matrahi", "ise giris devir matrahi"],
  },
  {
    alan: "ise_giris_au_devir", ad: "İşe giriş A.Ü. devir matrahı", grup: "Devir ve Vergi Matrahları", varsayilanBaslik: "İşe Giriş Asg.Ücr.D.M.",
    esAdlar: ["ise giris asg ucr d m", "ise giris au devir"],
  },

  // Lokasyon, Organizasyon ve Çıkış
  {
    alan: "lokasyon", ad: "Çalışma lokasyonu", grup: "Lokasyon, Organizasyon ve Çıkış",
    sabitOlur: true, aciklama: "Lokasyon kodu veya adı (mağaza / merkez / depo)",
    esAdlar: ["lokasyon", "calisma lokasyonu", "lokasyon kodu", "magaza", "magaza kodu", "calisma yeri"],
  },
  {
    alan: "departman", ad: "Departman", grup: "Lokasyon, Organizasyon ve Çıkış", varsayilanBaslik: "Departman (grup)",
    esAdlar: ["departman grup", "departman", "bolum", "birim"],
  },
  {
    alan: "gorev", ad: "Görevi", grup: "Lokasyon, Organizasyon ve Çıkış", varsayilanBaslik: "Görevi",
    esAdlar: ["gorevi", "gorev", "unvan", "pozisyon"],
  },
  {
    alan: "isten_cikis", ad: "İşten çıkış tarihi", grup: "Lokasyon, Organizasyon ve Çıkış", varsayilanBaslik: "İşten Çık.Tar.",
    esAdlar: ["isten cik tar", "isten cikis tarihi", "cikis tarihi", "isten ayrilis"],
  },
  {
    alan: "cikis_nedeni", ad: "İşten çıkış nedeni", grup: "Lokasyon, Organizasyon ve Çıkış", varsayilanBaslik: "İşten Çıkış Nedeni",
    esAdlar: ["isten cikis nedeni", "cikis nedeni", "cikis kodu", "ayrilis nedeni"],
  },
  {
    alan: "kidem_baslangic", ad: "Kıdem başlangıç tarihi", grup: "Lokasyon, Organizasyon ve Çıkış", varsayilanBaslik: "Kıdem Baş.Tarihi",
    esAdlar: ["kidem bas tarihi", "kidem baslangic", "kidem tarihi"],
  },
  {
    alan: "sicil_no", ad: "Sicil no (PDKS / Müşteri No)", grup: "Lokasyon, Organizasyon ve Çıkış", varsayilanBaslik: "Müşteri No Personel",
    esAdlar: ["musteri no personel", "sicil no", "personel no", "kart no"],
  },
  {
    alan: "meslek_kodu", ad: "SGK meslek kodu", grup: "Lokasyon, Organizasyon ve Çıkış", varsayilanBaslik: "Sigortalı Mes. Kodu",
    esAdlar: ["sigortali mes kodu", "sigortali meslek kodu", "meslek kodu", "meslek kod"],
  },

  // SGK, Teşvik, BES ve Geçmiş Dönem Hesabı
  {
    alan: "kanun_no", ad: "Kanun no", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Kanun No",
    sabitOlur: true, aciklama: "Boşsa 05510", esAdlar: ["kanun no", "kanun", "tesvik kanunu"],
  },
  {
    alan: "ucret_tipi", ad: "Ücret tipi (Asgari / Diğer)", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Personelin Ücreti",
    sabitOlur: true, sabitSecenekler: ["DİĞER", "ASGARİ"], esAdlar: ["personelin ucreti", "ucret tipi"],
  },
  {
    alan: "sgk_matrahi", ad: "Sigorta matrahı", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Sigorta Matrahı",
    aciklama: "Şube işveren istisna oranı (%2 / %5) tespiti için", esAdlar: ["sigorta matrahi", "sgk matrahi"],
  },
  {
    alan: "isveren_istisna", ad: "İşveren SGK istisnası", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "İşv.Sgk İstis.",
    esAdlar: ["isv sgk istis", "isveren sgk istisnasi", "isveren istisna"],
  },
  {
    alan: "vergi_indirimi", ad: "Vergi indirimi (Engellilik)", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Vergi İnd.",
    esAdlar: ["vergi ind", "vergi indirimi", "engelli indirimi"],
  },
  {
    alan: "bes_uygula", ad: "Otomatik BES (E/H)", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Personele Otomatik Bes Uygulansın Mı? (e/h):",
    esAdlar: ["personele otomatik bes uygulansin mi e h", "bes uygula", "otomatik bes", "bes e h"],
  },
  {
    alan: "bes_orani", ad: "BES kesinti oranı (%)", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Bes Kesinti Oranı (%) :",
    esAdlar: ["bes kesinti orani", "bes orani", "bes yuzde"],
  },
  {
    alan: "prim_gunu", ad: "Prim günü", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Prim Günü",
    aciklama: "Önceki dönem ücret çözümlemesi için", esAdlar: ["prim gunu", "sgk gunu"],
  },
  {
    alan: "net_ucret", ad: "Net ücret", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Net Ücret",
    esAdlar: ["net ucret", "net odenecek"],
  },
  {
    alan: "sair_kesintiler", ad: "Sair kesintiler", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "Sair Kesintiler",
    esAdlar: ["sair kesintiler"],
  },
  {
    alan: "fm1_tutar", ad: "F.Mesai 1 tutar", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "F.Mesai1 Tutar",
    esAdlar: ["f mesai1 tutar", "fm1 tutar", "fazla mesai 1 tutar"],
  },
  {
    alan: "fm2_tutar", ad: "F.Mesai 2 tutar", grup: "SGK, Teşvik ve BES", varsayilanBaslik: "F.Mesai2 Tutar",
    esAdlar: ["f mesai2 tutar", "fm2 tutar", "fazla mesai 2 tutar"],
  },

  // Kimlik, İletişim ve Banka
  {
    alan: "cinsiyet", ad: "Cinsiyet", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Cinsiyeti",
    esAdlar: ["cinsiyeti", "cinsiyet"],
  },
  {
    alan: "dogum_tarihi", ad: "Doğum tarihi", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Doğum Tarihi",
    esAdlar: ["dogum tarihi", "d tarihi"],
  },
  {
    alan: "dogum_yeri", ad: "Doğum yeri", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Doğum Yeri",
    esAdlar: ["dogum yeri"],
  },
  {
    alan: "evli", ad: "Medeni durumu", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Medeni Durumu",
    esAdlar: ["medeni durumu", "medeni durum", "evli"],
  },
  {
    alan: "ogrenim", ad: "Öğrenim durumu", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Öğrenim Durumu",
    esAdlar: ["ogrenim durumu", "ogrenim", "egitim", "tahsil"],
  },
  {
    alan: "telefon", ad: "Cep telefonu", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Cep Telefonu",
    esAdlar: ["cep telefonu", "telefon", "tel", "gsm"],
  },
  {
    alan: "eposta", ad: "E-posta", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "E - Posta",
    esAdlar: ["e posta", "eposta", "email", "e mail", "mail"],
  },
  {
    alan: "adres", ad: "Adres", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Adres",
    esAdlar: ["adres", "ikametgah"],
  },
  {
    alan: "banka_adi", ad: "Banka adı", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Banka Adı",
    esAdlar: ["banka adi", "banka"],
  },
  {
    alan: "banka_sube_kodu", ad: "Banka şube kodu", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Şube Kodu",
    esAdlar: ["sube kodu", "banka sube kodu", "sube"],
  },
  {
    alan: "banka_hesap_no", ad: "Banka hesap no", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "Banka Hesap No",
    esAdlar: ["banka hesap no", "hesap no", "hesap"],
  },
  {
    alan: "iban", ad: "IBAN", grup: "Kimlik, İletişim ve Banka", varsayilanBaslik: "IBAN",
    esAdlar: ["iban", "iban no", "hesap no iban"],
  },
];

const ODEME_SUTUNLARI: ReadonlyArray<[string, string, string]> = [
  ["ALACAK İZİN", "Alacak İzin", "Alacak izin"],
  ["DİĞER ÖDEMELER", "Diğer Ödemeler", "Diğer ödemeler"],
  ["EK ÖDEME", "Ek Ödeme", "Ek ödeme"],
  ["FAZLA MESAİ", "Fazla Mesai", "Fazla mesai (ek ödeme)"],
  ["GEÇMİŞ DÖNEM FAZLA MESAİ", "Gçm.Dnm.Fm", "Geçmiş dönem FM"],
  ["GEÇMİŞ DÖNEM TEŞVİK PRİMİ", "Gçm.Dnm.Tşv.Prm", "Geçmiş dönem teşvik primi"],
  ["HUZUR HAKKI", "Huzur Hakkı", "Huzur hakkı"],
  ["İKRAMİYE", "İkramiye", "İkramiye"],
  ["KASA TAZMİNATI", "Kasa Tazminatı", "Kasa tazminatı"],
  ["KİRA YARDIMI", "Kira Yardımı", "Kira yardımı"],
  ["TEŞVİK PRİMİ", "Teşvik Primi", "Teşvik primi"],
  ["UGBT", "Ugbt", "UGBT"],
  ["YABANCI DİL ÜCRETİ", "Yabancı Dil Ücr", "Yabancı dil ücreti"],
  ["YEMEK ÜCRETİ", "Yemek Ücreti", "Yemek ücreti"],
  ["YILLIK İZİN ÜCRETİ", "Yıllık İzin Ücr", "Yıllık izin ücreti"],
  ["YOL ÜCRETİ", "Yol Ücreti", "Yol ücreti"],
];

export const ZIRVE_KARSILASTIRMA_ALANLARI: readonly ZirveAlanTanimi[] = [
  // Temel
  { alan: "donem", ad: "Dönem", grup: "Temel", zorunlu: true, varsayilanBaslik: "Dönem", esAdlar: ["donem", "bordro donemi", "ay"] },
  {
    alan: "tc_kimlik_no", ad: "TC kimlik no", grup: "Temel", zorunlu: true, varsayilanBaslik: "Tc Kimlik No",
    esAdlar: ["tc kimlik no", "tc", "tc no", "tckn", "kimlik no"],
  },
  { alan: "sube_kod", ad: "Şube kodu", grup: "Temel", varsayilanBaslik: "Şube Kodu", sabitOlur: true, esAdlar: ["sube kodu", "sube"] },
  { alan: "ise_giris", ad: "İşe giriş tarihi", grup: "Temel", varsayilanBaslik: "İşe Giriş Tar.", esAdlar: ["ise giris tar", "ise giris"] },
  {
    alan: "grup", ad: "Personel grubu", grup: "Temel", varsayilanBaslik: "Personel Grubu", sabitOlur: true,
    sabitSecenekler: ["NORMAL", "EMEKLİ", "ENGELLİ", "KAPICI", "ÇIRAK", "YÖNETİM"],
  },
  { alan: "ucret", ad: "Ücret", grup: "Temel", varsayilanBaslik: "Ücret", esAdlar: ["ucret", "maas"] },
  { alan: "ucret_sekli", ad: "Ücret şekli", grup: "Temel", varsayilanBaslik: "Ücret Ş.", sabitOlur: true, sabitSecenekler: ["AYLIK", "GÜNLÜK"] },
  { alan: "tahakkuk_sekli", ad: "Tahakkuk şekli", grup: "Temel", varsayilanBaslik: "Tahak.Şekli", sabitOlur: true, sabitSecenekler: ["NET", "BRÜT"] },
  { alan: "devir_matrah", ad: "Devir GV matrahı", grup: "Temel", varsayilanBaslik: "Devir V.Matrahı" },
  { alan: "au_devir_matrah", ad: "A.Ü. devir matrahı", grup: "Temel", varsayilanBaslik: "A.Ü. Devir V.Matrahı" },

  // Puantaj & Fazla Mesai
  { alan: "prim_gunu", ad: "Prim günü", grup: "Puantaj & Fazla Mesai", varsayilanBaslik: "Prim Günü", esAdlar: ["prim gunu", "sgk gunu"] },
  { alan: "fm1_saat", ad: "1. fazla mesai saati", grup: "Puantaj & Fazla Mesai", varsayilanBaslik: "1.Fzl.M.(s)", esAdlar: ["1 fzl m s", "fm1", "fm1 saat"] },
  { alan: "fm2_saat", ad: "2. fazla mesai saati", grup: "Puantaj & Fazla Mesai", varsayilanBaslik: "2.Fzl.M.(s)", esAdlar: ["2 fzl m s", "fm2", "fm2 saat"] },
  { alan: "fm1_tutar", ad: "F.Mesai 1 tutar", grup: "Puantaj & Fazla Mesai", varsayilanBaslik: "F.Mesai1 Tutar" },
  { alan: "fm2_tutar", ad: "F.Mesai 2 tutar", grup: "Puantaj & Fazla Mesai", varsayilanBaslik: "F.Mesai2 Tutar" },

  // Bordro Sonuçları
  { alan: "aylikBrut", ad: "Aylık brüt ücret", grup: "Bordro Sonuçları", varsayilanBaslik: "Aylık Brüt Ücret" },
  { alan: "brutToplam", ad: "Brüt toplam", grup: "Bordro Sonuçları", varsayilanBaslik: "Brüt Toplam" },
  { alan: "sgkMatrahi", ad: "Sigorta matrahı", grup: "Bordro Sonuçları", varsayilanBaslik: "Sigorta Matrahı" },
  { alan: "isciSgk", ad: "İşçi SGK kesintisi", grup: "Bordro Sonuçları", varsayilanBaslik: "Sigorta Kesintisi" },
  { alan: "isciIssizlik", ad: "İşçi işsizlik", grup: "Bordro Sonuçları", varsayilanBaslik: "İşs.Sig.Kes.(işçi)" },
  { alan: "gvMatrahi", ad: "Gelir vergisi matrahı", grup: "Bordro Sonuçları", varsayilanBaslik: "Gelir Ver.Matrahı" },
  { alan: "gelirVergisi", ad: "Gelir vergisi", grup: "Bordro Sonuçları", varsayilanBaslik: "Gelir Vergisi" },
  { alan: "asgariIstisna", ad: "A.Ü. vergi istisnası", grup: "Bordro Sonuçları", varsayilanBaslik: "A.Ü. Ver. İstis." },
  { alan: "damga", ad: "Damga vergisi", grup: "Bordro Sonuçları", varsayilanBaslik: "Damga Vrg." },
  { alan: "sairKesinti", ad: "Sair kesintiler", grup: "Bordro Sonuçları", varsayilanBaslik: "Sair Kesintiler" },
  { alan: "netOdenecek", ad: "Net ücret", grup: "Bordro Sonuçları", varsayilanBaslik: "Net Ücret" },
  { alan: "isverenSgk", ad: "İşveren SGK hissesi", grup: "Bordro Sonuçları", varsayilanBaslik: "İşv.Sgk Hissesi" },
  { alan: "isverenIssizlik", ad: "İşveren işsizlik", grup: "Bordro Sonuçları", varsayilanBaslik: "İşs.Sig.Kes.(işv.)" },
  { alan: "isverenIstisna", ad: "İşveren SGK istisnası", grup: "Bordro Sonuçları", varsayilanBaslik: "İşv.Sgk İstis." },

  // Kesintiler
  { alan: "kesinti_avans", ad: "Avans kesintisi", grup: "Kesintiler", varsayilanBaslik: "Avans Kesintisi" },
  { alan: "kesinti_haciz", ad: "Haciz kesintisi", grup: "Kesintiler", varsayilanBaslik: "Haciz Kesintisi" },
  { alan: "kesinti_nafaka", ad: "Nafaka kesintisi", grup: "Kesintiler", varsayilanBaslik: "Nafaka Kesintis" },
  { alan: "kesinti_bes", ad: "BES kesintisi", grup: "Kesintiler", varsayilanBaslik: "Bes Kesintisi" },

  // Ödemeler
  ...ODEME_SUTUNLARI.map(([kod, baslik, ad]): ZirveAlanTanimi => ({
    alan: `odeme_${kod}`,
    ad,
    grup: "Ödemeler",
    varsayilanBaslik: baslik,
  })),
];

export function zirveAlanlari(tur: ZirveAlanTuru): readonly ZirveAlanTanimi[] {
  return tur === "aktarim" ? ZIRVE_AKTARIM_ALANLARI : ZIRVE_KARSILASTIRMA_ALANLARI;
}

/**
 * Excel sütun başlıklarından otomatik Zirve sütun eşleştirmesi önerir.
 * Her sütun en çok bir alana atanır; kullanıcı ekranda istediği gibi değiştirebilir.
 */
export function zirveOtomatikEslestir(tur: ZirveAlanTuru, basliklar: readonly string[]): ZirveEslesme {
  const liste = zirveAlanlari(tur);
  const kirp = basliklar.map((b) => b.trim().toLocaleLowerCase("tr-TR"));
  const sadeBasliklar = basliklar.map(sade);
  const kullanilan = new Set<number>();
  const sonuc: ZirveEslesme = {};

  // 1. geçiş: birebir varsayılan Zirve sütun başlığı (büyük/küçük harf duyarsız)
  for (const a of liste) {
    if (!a.varsayilanBaslik) continue;
    const hedef = a.varsayilanBaslik.trim().toLocaleLowerCase("tr-TR");
    const i = kirp.findIndex((b, idx) => b === hedef && !kullanilan.has(idx));
    if (i >= 0) {
      sonuc[a.alan] = { sutun: i };
      kullanilan.add(i);
    }
  }

  // 2. geçiş: sadeleştirilmiş ad ve eş adlar
  for (const a of liste) {
    if (sonuc[a.alan]) continue;
    if (tur === "aktarim" && (a.alan === "ad" || a.alan === "soyad") && sonuc.ad_soyad) continue;
    const adaylar = [a.varsayilanBaslik, a.ad, ...(a.esAdlar ?? [])].filter((x): x is string => Boolean(x)).map(sade);
    for (const aday of adaylar) {
      if (!aday) continue;
      const i = sadeBasliklar.findIndex((b, idx) => b === aday && !kullanilan.has(idx));
      if (i >= 0) {
        sonuc[a.alan] = { sutun: i };
        kullanilan.add(i);
        break;
      }
    }
  }

  return sonuc;
}

/** Zorunlu alan eksiklerini okunur Türkçe adlarla döndürür. */
export function zirveZorunluEksikler(tur: ZirveAlanTuru, eslesme: ZirveEslesme): string[] {
  const tanim = new Map(zirveAlanlari(tur).map((a) => [a.alan, a]));
  const eksikler: string[] = [];
  const gecerli = (alan: string) => {
    const e = eslesme[alan];
    if (!e) return false;
    return "sutun" in e ? e.sutun >= 0 : e.sabit.trim().length > 0;
  };

  for (const a of zirveAlanlari(tur)) {
    if (a.zorunlu === true && !gecerli(a.alan)) eksikler.push(a.ad);
  }

  if (tur === "aktarim") {
    const tamAd = gecerli("ad_soyad");
    const ayriAd = gecerli("ad") && gecerli("soyad");
    if (!tamAd && !ayriAd) eksikler.push("Adı Soyadı (veya Ad + Soyad)");
  }

  for (const [alan, v] of Object.entries(eslesme)) {
    if ("sabit" in v && !v.sabit.trim()) {
      const ad = tanim.get(alan)?.ad ?? alan;
      if (!eksikler.includes(ad)) eksikler.push(`${ad} (sabit değer boş)`);
    }
  }

  return eksikler;
}
