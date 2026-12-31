/**
 * Excel'den içe aktarma: aktarım türleri, alanları (zorunluluk ve tip), sütun eşleştirme tahmini ve hücre çözümleme.
 * Saf modüldür (DB ve motor bağımlılığı yok); arayüz `@bordro/db/ice-alanlar` ile alır.
 */
import type { IceEslesme, IceTur, IceHucre } from "./tipler.js";

export type AlanTipi = "tc" | "metin" | "tarih" | "donem" | "tutar" | "sayi" | "tamsayi" | "saat" | "secim" | "evethayir" | "iban" | "eposta" | "oran";

export const TIP_ADI: Record<AlanTipi, string> = {
  tc: "TC kimlik no (11 hane)", metin: "metin", tarih: "tarih (GG.AA.YYYY)", donem: "ay (AA.YYYY)", tutar: "tutar (TL)", sayi: "sayı",
  tamsayi: "tam sayı", saat: "saat (12,5 veya 12:30)", secim: "listeden değer", evethayir: "Evet / Hayır", iban: "IBAN", eposta: "e-posta",
  oran: "oran (0,25 · %25 · 1/4)",
};

export interface Secenek {
  deger: string;
  /** Excel'de kabul edilen başka yazımlar */
  esler?: string[];
}

export interface AlanTanimi {
  alan: string;
  ad: string;
  tip: AlanTipi;
  /** true: her satırda gerekli; "yeni": yalnız yeni kayıt açılırken gerekli */
  zorunlu?: boolean | "yeni";
  aciklama?: string;
  /** Sütun başlığı tahmini için başka adlar */
  esAdlar?: string[];
  secenekler?: Secenek[];
  /** tutar/saat/sayi: eksi değer kabul edilir */
  eksiOlur?: boolean;
  grup?: string;
}

export interface TurTanimi {
  tur: IceTur;
  ad: string;
  aciklama: string;
  /** Bu alanlardan en az biri eşleşmeli */
  enAzBiri?: string[];
  alanlar: AlanTanimi[];
}

const TC: AlanTanimi = {
  alan: "tc", ad: "TC kimlik no", tip: "tc", zorunlu: true, esAdlar: ["tc", "tc no", "tckn", "tc kimlik", "kimlik", "kimlik no", "t c kimlik no", "tc kimlik numarasi"],
};
const secim = (...degerler: string[]): Secenek[] => degerler.map((deger) => ({ deger }));

const personelAlanlari: AlanTanimi[] = [
  { ...TC, grup: "Sicil", aciklama: "Firmadaki kayıtla eşleştirme anahtarı" },
  { alan: "ad", ad: "Ad", tip: "metin", zorunlu: "yeni", grup: "Sicil", esAdlar: ["adi", "isim", "personel adi"] },
  { alan: "soyad", ad: "Soyad", tip: "metin", zorunlu: "yeni", grup: "Sicil", esAdlar: ["soyadi", "personel soyadi"] },
  { alan: "ise_giris", ad: "İşe giriş tarihi", tip: "tarih", zorunlu: "yeni", grup: "Sicil", esAdlar: ["ise giris", "giris tarihi", "ise baslama", "ise baslama tarihi"] },
  { alan: "sube", ad: "Şube (SGK işyeri)", tip: "metin", zorunlu: "yeni", grup: "Sicil", aciklama: "Şube kodu veya adı", esAdlar: ["sube", "sube kodu", "sube adi", "isyeri"] },
  { alan: "isten_cikis", ad: "İşten çıkış tarihi", tip: "tarih", grup: "Sicil", esAdlar: ["cikis tarihi", "isten ayrilis", "ayrilis tarihi"] },
  { alan: "cikis_nedeni", ad: "Çıkış nedeni", tip: "metin", grup: "Sicil", esAdlar: ["cikis kodu", "ayrilis nedeni"] },
  { alan: "kidem_baslangic", ad: "Kıdem başlangıcı", tip: "tarih", grup: "Sicil", esAdlar: ["kidem tarihi"] },
  { alan: "hizmet_tarihi", ad: "Hizmet tarihi (yıllık izin)", tip: "tarih", grup: "Sicil", esAdlar: ["hizmet tarihi", "izin hizmet tarihi"] },
  { alan: "departman", ad: "Departman", tip: "metin", grup: "Sicil", esAdlar: ["bolum", "birim"] },
  { alan: "gorev", ad: "Görev", tip: "metin", grup: "Sicil", esAdlar: ["unvan", "pozisyon", "gorevi"] },
  { alan: "sicil_no", ad: "Sicil no (PDKS)", tip: "metin", grup: "Sicil", esAdlar: ["sicil no", "personel no", "musteri no personel", "musteri personel no"] },
  { alan: "satici_kodu", ad: "Satıcı kodu", tip: "metin", grup: "Sicil", esAdlar: ["satici kodu", "satici kod", "satis kodu", "satici no", "korgun kodu", "korgun satici kodu"] },
  { alan: "kart_id", ad: "Kart ID", tip: "tamsayi", grup: "Sicil", aciklama: "Kayıtlı Liste dışa aktarımındaki kart kimliği; aynı TC'ye ait birden çok kartı birebir eşleştirir", esAdlar: ["kart id", "personel id", "kart no"] },
  { alan: "meslek_kodu", ad: "Meslek kodu", tip: "metin", grup: "Sicil", esAdlar: ["sigortali meslek kodu", "meslek kod"] },
  { alan: "lokasyon", ad: "Çalışma lokasyonu", tip: "metin", grup: "Sicil", aciklama: "Lokasyon kodu veya adı", esAdlar: ["lokasyon", "magaza", "calisma yeri"] },
  {
    alan: "sozlesme_turu", ad: "Sözleşme türü", tip: "secim", grup: "Sicil", secenekler: secim("BELİRSİZ", "BELİRLİ", "KISMİ SÜRELİ"),
    esAdlar: ["sozlesme"],
  },
  { alan: "ucret", ad: "Ücret", tip: "tutar", zorunlu: "yeni", grup: "Ücret", esAdlar: ["maas", "net ucret", "net maas", "brut ucret", "ucreti"] },
  { alan: "tahakkuk_sekli", ad: "Net / Brüt", tip: "secim", grup: "Ücret", secenekler: secim("NET", "BRÜT"), esAdlar: ["tahakkuk", "tahakkuk sekli", "net brut"], aciklama: "Boşsa NET" },
  { alan: "ucret_sekli", ad: "Ücret şekli", tip: "secim", grup: "Ücret", secenekler: secim("AYLIK", "GÜNLÜK"), aciklama: "Boşsa AYLIK" },
  { alan: "ucret_tipi", ad: "Ücret tipi", tip: "secim", grup: "Ücret", secenekler: secim("DİĞER", "ASGARİ"), aciklama: "Boşsa DİĞER" },
  {
    alan: "grup", ad: "Personel grubu", tip: "secim", grup: "Ücret", aciklama: "Boşsa NORMAL", esAdlar: ["grup", "sigorta grubu"],
    secenekler: secim("NORMAL", "EMEKLİ", "ENGELLİ", "KAPICI", "ÇIRAK", "YÖNETİM"),
  },
  { alan: "engelli_derece", ad: "Engelli derecesi", tip: "secim", grup: "Ücret", secenekler: secim("1", "2", "3"), esAdlar: ["engel derecesi", "engellilik"] },
  { alan: "kanun_no", ad: "Kanun no", tip: "metin", grup: "Ücret", aciklama: "5 hane (ör. 05510)", esAdlar: ["kanun", "tesvik kanunu"] },
  { alan: "evli", ad: "Evli", tip: "evethayir", grup: "Ücret", esAdlar: ["medeni durum", "medeni hali"] },
  { alan: "cocuk_sayisi", ad: "Çocuk sayısı", tip: "tamsayi", grup: "Ücret", esAdlar: ["cocuk"] },
  { alan: "cocuk_0_6_sayisi", ad: "0–6 yaş çocuk sayısı", tip: "tamsayi", grup: "Ücret" },
  { alan: "cinsiyet", ad: "Cinsiyet", tip: "secim", grup: "Kimlik", secenekler: [{ deger: "E", esler: ["erkek", "bay"] }, { deger: "K", esler: ["kadin", "bayan"] }] },
  { alan: "dogum_tarihi", ad: "Doğum tarihi", tip: "tarih", grup: "Kimlik", esAdlar: ["d tarihi"] },
  { alan: "dogum_yeri", ad: "Doğum yeri", tip: "metin", grup: "Kimlik" },
  { alan: "baba_adi", ad: "Baba adı", tip: "metin", grup: "Kimlik" },
  { alan: "ana_adi", ad: "Ana adı", tip: "metin", grup: "Kimlik", esAdlar: ["anne adi"] },
  { alan: "sgk_sicil_no", ad: "SGK sicil no", tip: "metin", grup: "Kimlik", esAdlar: ["sigorta sicil no", "ssk no"] },
  { alan: "ogrenim", ad: "Öğrenim", tip: "metin", grup: "Kimlik", esAdlar: ["egitim", "ogrenim durumu", "tahsil"] },
  { alan: "telefon", ad: "Telefon", tip: "metin", grup: "İletişim / Banka", esAdlar: ["tel", "cep telefonu", "gsm"] },
  { alan: "eposta", ad: "E-posta", tip: "eposta", grup: "İletişim / Banka", esAdlar: ["email", "e mail", "mail"] },
  { alan: "adres", ad: "Adres", tip: "metin", grup: "İletişim / Banka" },
  { alan: "banka_adi", ad: "Banka adı", tip: "metin", grup: "İletişim / Banka", esAdlar: ["banka"] },
  { alan: "banka_sube_kodu", ad: "Banka şube kodu", tip: "metin", grup: "İletişim / Banka", esAdlar: ["sube kodu", "banka sube kodu"] },
  { alan: "banka_hesap_no", ad: "Banka hesap no", tip: "metin", grup: "İletişim / Banka", esAdlar: ["hesap no", "banka hesap no"] },
  { alan: "iban", ad: "IBAN", tip: "iban", grup: "İletişim / Banka", esAdlar: ["iban no"] },
  { alan: "notlar", ad: "Notlar", tip: "metin", grup: "İletişim / Banka", esAdlar: ["not", "aciklama"] },
  { alan: "aktarim_donemi", ad: "Devir başlangıç ayı", tip: "donem", grup: "Devirler", aciklama: "Programda hesaplanacak ilk ay" },
  { alan: "aktarim_devir", ad: "Devreden GV matrahı", tip: "tutar", grup: "Devirler", aciklama: "Başlangıç ayına devreden", esAdlar: ["devir matrahi", "kumulatif matrah", "gv devir"] },
  { alan: "aktarim_au_devir", ad: "Devreden asgari ücret matrahı", tip: "tutar", grup: "Devirler", esAdlar: ["au devir"] },
  { alan: "ise_giris_devir", ad: "İşe giriş devir GV matrahı", tip: "tutar", grup: "Devirler", aciklama: "Önceki işverenden devir" },
  { alan: "ise_giris_au_devir", ad: "İşe giriş devir A.Ü. matrahı", tip: "tutar", grup: "Devirler" },
  { alan: "yillik_izin_devir_gun", ad: "Yıllık izin kalan gün", tip: "sayi", eksiOlur: true, grup: "Devirler", esAdlar: ["kalan izin", "izin bakiyesi"] },
  { alan: "yillik_izin_devir_tarihi", ad: "Yıllık izin bakiye tarihi", tip: "tarih", grup: "Devirler", aciklama: "Kalan günün geçerli olduğu tarih" },
];

const subeAlanlari: AlanTanimi[] = [
  { alan: "kod", ad: "Şube kodu", tip: "metin", zorunlu: true, esAdlar: ["kod", "sube kodu", "isyeri kodu"] },
  { alan: "ad", ad: "Şube adı", tip: "metin", zorunlu: "yeni", esAdlar: ["ad", "sube adi", "isyeri adi", "unvan"] },
  { alan: "sgk_sicil_no", ad: "SGK işyeri sicil no", tip: "metin", esAdlar: ["sgk sicil no", "isyeri sicil no", "sgk no", "sicil no"] },
  { alan: "il", ad: "İl", tip: "metin", esAdlar: ["sehir"] },
  { alan: "ilce", ad: "İlçe", tip: "metin" },
  {
    alan: "isveren_istisna_orani", ad: "İşveren SGK istisnası", tip: "secim", aciklama: "Boşsa 0.02 (%2)",
    esAdlar: ["istisna", "istisna orani", "tesvik orani", "sgk istisnasi"],
    secenekler: [
      { deger: "0.05", esler: ["%5", "5", "0,05", "0.05"] },
      { deger: "0.02", esler: ["%2", "2", "0,02", "0.02"] },
      { deger: "0", esler: ["yok", "0", "%0", "0,00"] },
    ],
  },
  { alan: "engelli_asan_istisna", ad: "14857 aşan matraha istisna", tip: "evethayir", esAdlar: ["engelli asan istisna", "14857"],
    aciklama: "Eski dosyalarla uyumluluk için saklanır. 14857 indirimi şube oranından hesaplanır." },
  { alan: "aktif", ad: "Aktif", tip: "evethayir", aciklama: "Boşsa Evet" },
];

const lokasyonAlanlari: AlanTanimi[] = [
  { alan: "kod", ad: "Lokasyon kodu", tip: "metin", zorunlu: true, esAdlar: ["kod", "lokasyon kodu", "magaza kodu"] },
  { alan: "ad", ad: "Lokasyon adı", tip: "metin", zorunlu: "yeni", esAdlar: ["ad", "lokasyon adi", "magaza adi", "calisma yeri"] },
  {
    alan: "birim", ad: "Birim", tip: "secim", aciklama: "Boşsa MAĞAZA",
    secenekler: [
      { deger: "MAĞAZA", esler: ["magaza"] },
      { deger: "MERKEZ" },
      { deger: "DEPO" },
      { deger: "BÖLGE", esler: ["bolge"] },
      { deger: "DİĞER", esler: ["diger"] },
    ],
  },
  { alan: "konsept", ad: "Konsept", tip: "metin" },
  { alan: "kategori", ad: "Kategori", tip: "metin", esAdlar: ["kat"] },
  { alan: "bolge", ad: "Bölge", tip: "metin" },
  { alan: "derece", ad: "Derece", tip: "metin" },
  { alan: "il", ad: "İl", tip: "metin", esAdlar: ["sehir"] },
  { alan: "m2", ad: "Metrekare (m²)", tip: "tamsayi", esAdlar: ["m2", "metrekare", "alan"] },
  { alan: "norm_kadro", ad: "Norm kadro", tip: "tamsayi", esAdlar: ["norm", "kadro"] },
  {
    alan: "durum", ad: "Durum", tip: "secim", aciklama: "Boşsa NORMAL",
    secenekler: [
      { deger: "NORMAL" },
      { deger: "TADİLAT", esler: ["tadilat"] },
      { deger: "YENİ", esler: ["yeni"] },
      { deger: "KAPALI" },
    ],
  },
  { alan: "adres", ad: "Adres", tip: "metin" },
  { alan: "aktif", ad: "Aktif", tip: "evethayir", aciklama: "Boşsa Evet" },
];

const kisiAlanlari: AlanTanimi[] = [
  { ...TC, grup: "Kimlik", aciklama: "Benzersiz kişi eşleştirme anahtarı" },
  { alan: "ad", ad: "Ad", tip: "metin", zorunlu: "yeni", grup: "Kimlik", esAdlar: ["adi", "isim"] },
  { alan: "soyad", ad: "Soyad", tip: "metin", zorunlu: "yeni", grup: "Kimlik", esAdlar: ["soyadi"] },
  { alan: "sgk_sicil_no", ad: "SGK sicil no", tip: "metin", grup: "Kimlik", esAdlar: ["sigorta sicil no", "ssk no"] },
  { alan: "cinsiyet", ad: "Cinsiyet", tip: "secim", grup: "Kimlik", secenekler: [{ deger: "E", esler: ["erkek", "bay"] }, { deger: "K", esler: ["kadin", "bayan"] }] },
  { alan: "dogum_tarihi", ad: "Doğum tarihi", tip: "tarih", grup: "Kimlik", esAdlar: ["d tarihi"] },
  { alan: "dogum_yeri", ad: "Doğum yeri", tip: "metin", grup: "Kimlik" },
  {
    alan: "kan_grubu", ad: "Kan grubu", tip: "secim", grup: "Kimlik",
    secenekler: [
      { deger: "A Rh+", esler: ["a rh +", "a+", "a pozitif", "a rh pozitif"] },
      { deger: "A Rh-", esler: ["a rh -", "a-", "a negatif", "a rh negatif"] },
      { deger: "B Rh+", esler: ["b rh +", "b+", "b pozitif", "b rh pozitif"] },
      { deger: "B Rh-", esler: ["b rh -", "b-", "b negatif", "b rh negatif"] },
      { deger: "AB Rh+", esler: ["ab rh +", "ab+", "ab pozitif", "ab rh pozitif"] },
      { deger: "AB Rh-", esler: ["ab rh -", "ab-", "ab negatif", "ab rh negatif"] },
      { deger: "0 Rh+", esler: ["0 rh +", "0+", "0 pozitif", "0 rh pozitif", "o rh+", "o+"] },
      { deger: "0 Rh-", esler: ["0 rh -", "0-", "0 negatif", "0 rh negatif", "o rh-", "o-"] },
    ],
  },
  { alan: "baba_adi", ad: "Baba adı", tip: "metin", grup: "Kimlik" },
  { alan: "ana_adi", ad: "Ana adı", tip: "metin", grup: "Kimlik", esAdlar: ["anne adi"] },
  { alan: "ogrenim", ad: "Öğrenim", tip: "metin", grup: "Kimlik", esAdlar: ["egitim", "ogrenim durumu", "tahsil"] },
  { alan: "telefon", ad: "Telefon", tip: "metin", grup: "İletişim / Banka", esAdlar: ["tel", "cep telefonu", "gsm"] },
  { alan: "eposta", ad: "E-posta", tip: "eposta", grup: "İletişim / Banka", esAdlar: ["email", "e mail", "mail"] },
  { alan: "adres", ad: "Adres", tip: "metin", grup: "İletişim / Banka" },
  { alan: "evli", ad: "Evli", tip: "evethayir", grup: "Aile / Banka", esAdlar: ["medeni durum", "medeni hali"] },
  { alan: "cocuk_sayisi", ad: "Çocuk sayısı", tip: "tamsayi", grup: "Aile / Banka", esAdlar: ["cocuk"] },
  { alan: "cocuk_0_6_sayisi", ad: "0–6 yaş çocuk sayısı", tip: "tamsayi", grup: "Aile / Banka" },
  { alan: "banka_adi", ad: "Banka adı", tip: "metin", grup: "Aile / Banka", esAdlar: ["banka"] },
  { alan: "banka_sube_kodu", ad: "Banka şube kodu", tip: "metin", grup: "Aile / Banka", esAdlar: ["sube kodu", "banka sube kodu"] },
  { alan: "banka_hesap_no", ad: "Banka hesap no", tip: "metin", grup: "Aile / Banka", esAdlar: ["hesap no", "banka hesap no"] },
  { alan: "iban", ad: "IBAN", tip: "iban", grup: "Aile / Banka", esAdlar: ["iban no"] },
  {
    alan: "durum", ad: "Durum", tip: "secim", grup: "Durum", aciklama: "Aktif/Pasif otomatik; yalnız Kara Liste elle seçilir",
    secenekler: [{ deger: "PASİF", esler: ["pasif"] }, { deger: "KARA_LİSTE", esler: ["kara liste", "karaliste"] }],
  },
  { alan: "kara_liste_nedeni", ad: "Kara liste nedeni", tip: "metin", grup: "Durum" },
  { alan: "notlar", ad: "Notlar", tip: "metin", grup: "Durum", esAdlar: ["not", "aciklama"] },
];

const TEMEL_TURLER: readonly TurTanimi[] = [
  {
    tur: "sube", ad: "SGK İşyeri", alanlar: subeAlanlari,
    aciklama: "Şube / SGK işyerleri. Şube kodu ile eşleşir; yeni şube eklenir, var olan güncellenir.",
  },
  {
    tur: "lokasyon", ad: "Çalışma Lokasyonu", alanlar: lokasyonAlanlari,
    aciklama: "Çalışma lokasyonları (mağaza, merkez, depo). Lokasyon kodu ile eşleşir; yeni eklenir, var olan güncellenir.",
  },
  {
    tur: "kisi", ad: "Kişi Kartları", alanlar: kisiAlanlari,
    aciklama: "Firma bağımsız benzersiz Kişi Kartları. TC kimlik no ile eşleşir; değişiklikler bağlı personel kayıtlarına da yansır.",
  },
  {
    tur: "personel", ad: "Personel", alanlar: personelAlanlari,
    aciklama: "TC kimlik numarasıyla eşleşir. Önceki çıkıştan sonraki girişler yeni çalışma dönemi açar.",
  },
  {
    tur: "izin", ad: "İzin",
    aciklama: "İzin kayıtları. Ücretsiz izin, rapor ve devamsızlık bordroda prim gününden düşer.",
    alanlar: [
      TC,
      { alan: "sube", ad: "SGK lokasyon (şube)", tip: "metin", aciklama: "Aynı kişi birden fazla şubede çalışıyorsa zorunlu: şube kodu veya adı", esAdlar: ["sgk lokasyon", "sgk isyeri", "sube", "sube kodu", "isyeri", "lokasyon"] },
      {
        alan: "tur", ad: "İzin türü", tip: "secim", zorunlu: true, esAdlar: ["tur", "izin turu", "izin tipi"],
        secenekler: [
          { deger: "YILLIK", esler: ["yillik izin", "senelik izin"] }, { deger: "ALACAK", esler: ["alacak izin", "alacak izni"] }, { deger: "MAZERET", esler: ["mazeret izni"] },
          { deger: "RAPOR", esler: ["raporlu", "istirahat", "rapor istirahat", "saglik raporu"] },
          { deger: "ÜCRETSİZ", esler: ["ucretsiz izin"] }, { deger: "DEVAMSIZLIK", esler: ["devamsiz"] },
        ],
      },
      { alan: "baslangic", ad: "Başlangıç tarihi", tip: "tarih", aciklama: "Ödeme dışında zorunlu", esAdlar: ["baslangic", "izin baslangic", "izin baslangic tarihi", "ilk gun"] },
      { alan: "bitis", ad: "Bitiş tarihi", tip: "tarih", aciklama: "Ödeme dışında zorunlu", esAdlar: ["bitis", "izin bitis", "izin bitis tarihi", "son gun"] },
      { alan: "isbasi", ad: "İşbaşı tarihi", tip: "tarih", aciklama: "Boşsa bitişten sonraki ilk iş günü", esAdlar: ["isbasi", "is basi", "is basi tarihi", "ise donus", "ise donus tarihi", "ise baslama tarihi"] },
      {
        alan: "kullanim", ad: "İzin kullanım tipi", tip: "secim", aciklama: "İzin ya da Ödeme (yıllık iznin parası); boşsa İzin", esAdlar: ["kullanim tipi", "kullanim", "kullanim sekli", "izin kullanim sekli"],
        secenekler: [{ deger: "İZİN", esler: ["izin kullanimi", "kullanildi", "kullanim"] }, { deger: "ÖDEME", esler: ["odendi", "ucret", "para", "ucret odemesi", "izin ucreti"] }],
      },
      { alan: "odeme_donemi", ad: "Ödeme ayı", tip: "donem", aciklama: "Yalnız ödemede; boşsa başlangıç tarihinin ayı", esAdlar: ["odeme donemi", "odendigi ay", "odeme tarihi"] },
      { alan: "gun", ad: "Gün sayısı", tip: "sayi", aciklama: "Boşsa programın önerdiği gün", esAdlar: ["gun", "izin gunu", "sure"] },
      { alan: "aciklama", ad: "Açıklama", tip: "metin", esAdlar: ["not"] },
    ],
  },
  {
    tur: "avans", ad: "Avans",
    aciklama: "Avans kayıtları. Kesinti ayının bordrosunda AVANS KESİNTİSİ olarak düşülür.",
    alanlar: [
      TC,
      { alan: "tarih", ad: "Avans tarihi", tip: "tarih", zorunlu: true, esAdlar: ["tarih", "odeme tarihi"] },
      { alan: "tutar", ad: "Tutar", tip: "tutar", zorunlu: true, esAdlar: ["avans", "avans tutari", "miktar"] },
      { alan: "kesinti_donemi", ad: "Kesinti ayı", tip: "donem", aciklama: "Boşsa avans tarihinin ayı", esAdlar: ["kesinti donemi", "kesilecek ay"] },
      { alan: "aciklama", ad: "Açıklama", tip: "metin", esAdlar: ["not"] },
    ],
  },
  {
    tur: "puantaj", ad: "Puantaj / Mesai",
    aciklama: "Aylık prim günü ve fazla mesai. Aynı kişi-ay birden çok satırdaysa mesai saatleri ve tutarı toplanır; bordrodaki değerin yerine yazılır.",
    enAzBiri: ["prim_gunu", "fm1_saat", "fm2_saat", "fm_tutar"],
    alanlar: [
      TC,
      { alan: "donem", ad: "Bordro ayı", tip: "donem", zorunlu: true, esAdlar: ["donem", "ay", "tarih"] },
      { alan: "fm1_saat", ad: "F.Mesai 1 saati (×1,5)", tip: "saat", esAdlar: ["fm1", "fazla mesai 1", "fazla mesai saati", "mesai saati", "mesai", "fm saat"] },
      { alan: "fm2_saat", ad: "F.Mesai 2 saati (×1,0)", tip: "saat", esAdlar: ["fm2", "fazla mesai 2", "resmi tatil mesai"] },
      { alan: "fm_tutar", ad: "Fazla mesai tutarı", tip: "tutar", aciklama: "Saat yerine tutar: FAZLA MESAİ ödemesi", esAdlar: ["mesai tutari", "fazla mesai tutari", "mesai ucreti"] },
      { alan: "prim_gunu", ad: "Prim günü", tip: "tamsayi", aciklama: "0–30", esAdlar: ["gun", "sgk gunu"] },
    ],
  },
  {
    tur: "kalem", ad: "Ek ödeme / Kesinti",
    aciklama: "Aylık bordroya ödeme veya kesinti tutarı. Kalem adı tanımlardaki adla aynı olmalı; aynı kişi-ay-kalem satırları toplanır.",
    alanlar: [
      TC,
      { alan: "donem", ad: "Bordro ayı", tip: "donem", zorunlu: true, esAdlar: ["donem", "ay"] },
      { alan: "kalem", ad: "Ödeme / kesinti adı", tip: "metin", zorunlu: true, esAdlar: ["kalem", "odeme turu", "kesinti turu", "odeme adi", "tur"] },
      { alan: "tutar", ad: "Tutar", tip: "tutar", zorunlu: true, esAdlar: ["miktar", "odeme tutari"] },
    ],
  },
  {
    tur: "icra", ad: "İcra / Nafaka dosyası",
    aciklama: "İcra ve nafaka dosyaları. Bordroda kesinti otomatik hesaplanır.",
    alanlar: [
      TC,
      { alan: "tur", ad: "Dosya türü", tip: "secim", zorunlu: true, secenekler: [{ deger: "HACİZ", esler: ["icra", "maas haczi"] }, { deger: "NAFAKA" }], esAdlar: ["tur", "dosya turu"] },
      { alan: "baslangic", ad: "Başlangıç ayı", tip: "donem", zorunlu: true, esAdlar: ["baslangic", "baslama ayi"] },
      { alan: "bitis", ad: "Bitiş ayı", tip: "donem", esAdlar: ["bitis"] },
      { alan: "toplam_borc", ad: "Toplam borç", tip: "tutar", esAdlar: ["borc", "borc tutari"] },
      { alan: "aylik_tutar", ad: "Aylık tutar", tip: "tutar", aciklama: "Nafakada zorunlu", esAdlar: ["aylik kesinti", "nafaka tutari"] },
      { alan: "oran", ad: "Kesinti oranı", tip: "oran", aciklama: "Boşsa 1/4", esAdlar: ["oran"] },
      { alan: "sira", ad: "Sıra", tip: "tamsayi" },
      { alan: "icra_dairesi", ad: "İcra dairesi", tip: "metin", esAdlar: ["daire"] },
      { alan: "dosya_no", ad: "Dosya no", tip: "metin", esAdlar: ["esas no", "dosya numarasi"] },
      { alan: "alacakli", ad: "Alacaklı", tip: "metin" },
      { alan: "aciklama", ad: "Açıklama", tip: "metin", esAdlar: ["not"] },
    ],
  },
];

/**
 * Tüm firmaları kapsayan dosyalar için satırın firmasını bulduran isteğe bağlı alanlar.
 * Firma sütunu yoksa şube (SGK işyeri) kodu/adı, o da yoksa TC'nin mevcut kaydı kullanılır; çözülemeyen satır "Firma belirsiz" olur.
 */
const FIRMA_ALANI: AlanTanimi = {
  alan: "firma", ad: "Firma", tip: "metin", grup: "Firma",
  aciklama: "Firma kodu, kısa kodu veya unvanı. Boşsa şube veya TC'den bulunur (üst çubukta Tüm firmalar seçiliyse)",
  esAdlar: ["firma", "firma kodu", "firma adi", "sirket", "isveren", "unvan firma"],
};
const SUBE_ALANI: AlanTanimi = {
  alan: "sube", ad: "SGK lokasyon (şube)", tip: "metin", grup: "Firma",
  aciklama: "Şube kodu veya adı; firmayı ve çok şubeli kişinin kaydını belirler",
  esAdlar: ["sgk lokasyon", "sgk isyeri", "sube", "sube kodu", "sube adi", "isyeri"],
};
const FIRMA_TURLERI = new Set<string>(["personel", "izin", "avans", "icra", "puantaj", "kalem"]);

export const ICE_TURLERI: readonly TurTanimi[] = TEMEL_TURLER.map((t) => {
  if (!FIRMA_TURLERI.has(t.tur)) return t;
  const ek = [FIRMA_ALANI, ...(t.alanlar.some((a) => a.alan === "sube") ? [] : [SUBE_ALANI])];
  return { ...t, alanlar: [...t.alanlar, ...ek] };
});

export function turTanimi(tur: IceTur): TurTanimi {
  const t = ICE_TURLERI.find((x) => x.tur === tur);
  if (!t) throw new Error(`Bilinmeyen aktarım türü: ${tur}`);
  return t;
}

/** Karşılaştırma için sadeleştirme: Türkçe küçük harf, aksansız, yalnız harf/rakam, tek boşluk. */
export function sade(s: string): string {
  return s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

/** Sütun başlıklarından eşleştirme tahmini: önce tam ad, sonra eş adlar. Her sütun en çok bir alana. */
export function otomatikEslestir(tur: IceTur, basliklar: readonly string[]): IceEslesme {
  const t = turTanimi(tur);
  const sutunlar = basliklar.map(sade);
  const kullanilan = new Set<number>();
  const sonuc: IceEslesme = {};
  const dene = (adlar: (a: AlanTanimi) => string[]) => {
    for (const a of t.alanlar) {
      if (sonuc[a.alan]) continue;
      for (const ad of adlar(a).map(sade)) {
        const i = sutunlar.findIndex((s, n) => s === ad && !kullanilan.has(n));
        if (i >= 0) {
          sonuc[a.alan] = { sutun: i };
          kullanilan.add(i);
          break;
        }
      }
    }
  };
  dene((a) => [a.ad, a.alan]);
  dene((a) => a.esAdlar ?? []);
  return sonuc;
}

/* ---------------- Hücre çözümleme ---------------- */

export type Cozum =
  | { tamam: true; deger: string | number; uyari?: string }
  | { tamam: false; hata: string };

const ok = (deger: string | number, uyari?: string): Cozum => ({ tamam: true, deger, ...(uyari ? { uyari } : {}) });
const olmaz = (hata: string): Cozum => ({ tamam: false, hata });

export const bosMu = (h: IceHucre | undefined) => h === null || h === undefined || (typeof h === "string" && h.trim() === "");

/** TC kimlik no: 11 hane, ilk hane 0 değil, 10. ve 11. hane kontrol basamakları. */
export function tcKontrol(tc: string): boolean {
  if (!/^[1-9]\d{10}$/.test(tc)) return false;
  const d = [...tc].map(Number);
  const tek = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const cift = d[1]! + d[3]! + d[5]! + d[7]!;
  return d[9] === (((tek * 7 - cift) % 10) + 10) % 10 && d[10] === d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
}

function ibanKontrol(r: string): boolean {
  if (!/^TR\d{24}$/.test(r)) return false;
  const d = (r.slice(4) + r.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const c of d) m = (m * 10 + Number(c)) % 97;
  return m === 1;
}

/**
 * Sayı metni -> "[-]tam.kesir". Virgül varsa Türkçe biçim (nokta binlik); yalnız nokta varsa "1.234.567" binlik,
 * diğerleri ondalık nokta. Geçersizse null.
 */
function sayiCoz(h: IceHucre): string | null {
  if (typeof h === "number") {
    if (!Number.isFinite(h)) return null;
    const s = String(h);
    return /e/i.test(s) ? h.toFixed(6) : s;
  }
  if (typeof h !== "string") return null;
  let s = h.replace(/\s|₺|TL/gi, "");
  if (s.includes(",")) {
    if (!/^-?(\d{1,3}(\.\d{3})+|\d+),\d*$/.test(s)) return null;
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  return /^-?\d+(\.\d*)?$/.test(s) ? s.replace(/\.$/, "") : null;
}

/** Ondalık metin -> 10^basamak ile ölçeklenmiş tam sayı (ROUND_HALF_UP). */
function olcekle(s: string, basamak: number): number {
  const negatif = s.startsWith("-");
  const [tam = "0", kesir = ""] = s.replace("-", "").split(".");
  const k = (kesir + "0".repeat(basamak + 1)).slice(0, basamak + 1);
  let n = Number(tam) * 10 ** basamak + Number(k.slice(0, basamak) || 0);
  if (Number(k[basamak]) >= 5) n += 1;
  return negatif ? -n : n;
}

const iki = (n: number) => String(n).padStart(2, "0");
function tarihYap(y: number, a: number, g: number): string | null {
  const d = new Date(Date.UTC(y, a - 1, g));
  if (y < 1900 || y > 2100 || d.getUTCMonth() !== a - 1 || d.getUTCDate() !== g) return null;
  return `${y}-${iki(a)}-${iki(g)}`;
}

function tarihCoz(h: IceHucre): Cozum {
  if (typeof h === "number") {
    // Excel seri numarası (1900 sistemi)
    if (Number.isFinite(h) && h > 10_000 && h < 80_000) {
      const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(h) * 86_400_000).toISOString().slice(0, 10);
      return ok(t, `sayı olarak gelmiş (${h}), ${t.split("-").reverse().join(".")} tarihine çevrildi`);
    }
    return olmaz("tarih bekleniyordu, sayı geldi");
  }
  const s = String(h).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(s);
  if (m) {
    const t = tarihYap(Number(m[1]), Number(m[2]), Number(m[3]));
    return t ? ok(t) : olmaz("geçersiz tarih");
  }
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  if (m) {
    const t = tarihYap(Number(m[3]), Number(m[2]), Number(m[1]));
    return t ? ok(t) : olmaz("geçersiz tarih");
  }
  return olmaz("tarih bekleniyordu (GG.AA.YYYY)");
}

const AYLAR = ["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"];

function donemCoz(h: IceHucre): Cozum {
  const yap = (y: number, a: number) => (a >= 1 && a <= 12 && y >= 2000 && y <= 2100 ? ok(`${y}-${iki(a)}`) : olmaz("geçersiz ay"));
  if (typeof h === "string") {
    const s = h.trim();
    let m = /^(\d{4})[-./](\d{1,2})$/.exec(s);
    if (m) return yap(Number(m[1]), Number(m[2]));
    m = /^(\d{1,2})[-./](\d{4})$/.exec(s);
    if (m) return yap(Number(m[2]), Number(m[1]));
    m = /^([a-z]+) (\d{4})$/.exec(sade(s));
    if (m && AYLAR.includes(m[1]!)) return yap(Number(m[2]), AYLAR.indexOf(m[1]!) + 1);
  }
  const t = tarihCoz(h);
  return t.tamam ? ok(String(t.deger).slice(0, 7), t.uyari) : olmaz("ay bekleniyordu (AA.YYYY veya tarih)");
}

/**
 * Boş olmayan bir hücreyi alanın tipine çevirir. Dönen değer: tc/metin/secim/iban/eposta/oran metin, tarih "YYYY-AA-GG",
 * donem "YYYY-AA", tutar kuruş (tam sayı), sayi/tamsayi/evethayir sayı, saat "12.5".
 */
export function hucreCoz(a: AlanTanimi, h: IceHucre): Cozum {
  const metin = typeof h === "boolean" ? (h ? "Evet" : "Hayır") : String(h).trim();
  switch (a.tip) {
    case "metin": {
      if (a.alan === "kanun_no") {
        if (!/^\d{1,5}$/.test(metin)) return olmaz("kanun no en çok 5 rakam olmalı");
        return ok(metin.padStart(5, "0"));
      }
      return ok(metin);
    }
    case "tc": {
      const s = metin.replace(/\s/g, "");
      if (!/^\d{11}$/.test(s)) return olmaz("TC kimlik no 11 rakam olmalı");
      return tcKontrol(s) ? ok(s) : olmaz("TC kimlik no kontrol hanesi tutmuyor");
    }
    case "tarih":
      return tarihCoz(h);
    case "donem":
      return donemCoz(h);
    case "tutar": {
      const s = sayiCoz(h);
      if (s === null) return olmaz("tutar bekleniyordu (ör. 28.076,50)");
      const k = olcekle(s, 2);
      if (!Number.isSafeInteger(k)) return olmaz("tutar çok büyük");
      return k < 0 && !a.eksiOlur ? olmaz("tutar eksi olamaz") : ok(k);
    }
    case "sayi":
    case "tamsayi": {
      const s = sayiCoz(h);
      if (s === null) return olmaz("sayı bekleniyordu");
      const n = Number(s);
      if (n < 0 && !a.eksiOlur) return olmaz("eksi olamaz");
      if (a.tip === "tamsayi" && !Number.isInteger(n)) return olmaz("tam sayı bekleniyordu");
      return ok(n);
    }
    case "saat": {
      const m = typeof h === "string" ? /^(\d{1,4}):([0-5]\d)(?::\d\d)?$/.exec(metin) : null;
      if (m) return ok(String(Math.round((Number(m[1]) + Number(m[2]) / 60) * 100) / 100));
      const s = sayiCoz(h);
      if (s === null) return olmaz("saat bekleniyordu (12,5 veya 12:30)");
      const n = olcekle(s, 2) / 100;
      if (n < 0) return olmaz("saat eksi olamaz");
      return n > 744 ? olmaz("saat bir ayda 744'ü geçemez") : ok(String(n));
    }
    case "secim": {
      const ham = metin.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
      const tam = a.secenekler!.find((x) =>
        x.deger.toLocaleLowerCase("tr-TR") === ham || x.esler?.some((e) => e.toLocaleLowerCase("tr-TR") === ham),
      );
      if (tam) return ok(tam.deger);
      if (a.alan === "kan_grubu") {
        const birlesik = ham.replace(/\s+/g, "").replace(/ı/g, "i");
        const kg = a.secenekler!.find((x) =>
          x.deger.toLocaleLowerCase("tr-TR").replace(/\s+/g, "") === birlesik
          || x.esler?.some((e) => e.toLocaleLowerCase("tr-TR").replace(/\s+/g, "").replace(/ı/g, "i") === birlesik),
        );
        return kg ? ok(kg.deger) : olmaz(`geçerli değil (${a.secenekler!.map((x) => x.deger).join(", ")})`);
      }
      const s = sade(metin);
      const se = a.secenekler!.find((x) => sade(x.deger) === s || x.esler?.some((e) => sade(e) === s));
      return se ? ok(se.deger) : olmaz(`geçerli değil (${a.secenekler!.map((x) => x.deger).join(", ")})`);
    }
    case "evethayir": {
      const s = sade(metin);
      if (["evet", "e", "1", "x", "var", "evli"].includes(s)) return ok(1);
      if (["hayir", "h", "0", "yok", "bekar", "b"].includes(s)) return ok(0);
      return olmaz("Evet / Hayır bekleniyordu");
    }
    case "iban": {
      const s = metin.replace(/\s/g, "").toUpperCase();
      return ibanKontrol(s) ? ok(s) : olmaz("IBAN geçersiz (TR + 24 rakam, kontrol hanesi)");
    }
    case "eposta":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(metin) ? ok(metin) : olmaz("e-posta geçersiz");
    case "oran": {
      const kesir = /^(\d+)\/(\d+)$/.exec(metin);
      let n: number;
      if (kesir) n = Number(kesir[1]) / Number(kesir[2]);
      else {
        const s = sayiCoz(metin.replace("%", ""));
        if (s === null) return olmaz("oran bekleniyordu (0,25 · %25 · 1/4)");
        n = Number(s);
        if (metin.includes("%") || n > 1) n /= 100;
      }
      return n > 0 && n <= 1 ? ok(String(Math.round(n * 10_000) / 10_000)) : olmaz("oran 0 ile 1 arasında olmalı");
    }
  }
}

/* ---------------- Satırdan firma çözümü (saf; masaüstü ve sunucu ortak) ---------------- */

export interface FirmaAday { id: number; kod: string; kisa_kod: string | null; unvan: string }
export interface FirmaBaglami {
  /** Kullanıcının erişebildiği aktif firmalar */
  firmalar: FirmaAday[];
  subeler: Array<{ firma_id: number; kod: string; ad: string }>;
  /** TC -> firma id -> o firmada aktif kaydı var mı */
  tcFirmalari: Map<string, Map<number, boolean>>;
  adlaEslestir: boolean;
  /** Elle seçilen firma (Excel satır no -> firma id) */
  satirFirma?: Record<number, number>;
}
export type FirmaSonucu = { firma: FirmaAday } | { hata: string; adaylar: FirmaAday[] };

/** Yalnız açık Firma sütunu: undefined = sütun yok, null = bulunamadı/belirsiz. */
export function acikFirma(b: FirmaBaglami, v: Record<string, string | number>): FirmaAday | null | undefined {
  if (v.firma === undefined) return undefined;
  const k = sade(String(v.firma));
  const e = b.firmalar.filter((f) => sade(f.kod) === k || (f.kisa_kod && sade(f.kisa_kod) === k)
    || (b.adlaEslestir && (sade(f.unvan) === k || sade(f.unvan).includes(k))));
  return e.length === 1 ? e[0]! : null;
}

/**
 * Satırın firmasını bulur. Sıra: elle seçim → Firma sütunu → şube kodu/adı (tek firmada varsa) → TC'nin mevcut kaydı.
 * Birden çok olasılık varsa otomatik karar verilmez; satır "firma belirsiz" olur ve önizlemede seçtirilir.
 */
export function firmaCoz(b: FirmaBaglami, satirNo: number, v: Record<string, string | number>): FirmaSonucu {
  const bul = (idler: Iterable<number>) => { const k = new Set(idler); return b.firmalar.filter((f) => k.has(f.id)); };
  const el = b.satirFirma?.[satirNo];
  if (el != null) {
    const f = b.firmalar.find((x) => x.id === el);
    return f ? { firma: f } : { hata: "Seçilen firma bulunamadı ya da erişiminiz yok", adaylar: b.firmalar };
  }
  if (v.firma !== undefined) {
    const f = acikFirma(b, v);
    return f ? { firma: f } : { hata: `Firma «${String(v.firma)}» bulunamadı veya birden çok firmayla eşleşti`, adaylar: b.firmalar };
  }
  const tc = v.tc === undefined ? null : String(v.tc);
  const tcF = tc ? b.tcFirmalari.get(tc) : undefined;
  if (v.sube !== undefined && v.sube !== "") {
    const k = sade(String(v.sube));
    const izinli = new Set(b.firmalar.map((f) => f.id));
    const adaylar = new Set(b.subeler.filter((x) => izinli.has(x.firma_id) && (sade(x.kod) === k || (b.adlaEslestir && sade(x.ad) === k))).map((x) => x.firma_id));
    if (adaylar.size === 1) return { firma: bul(adaylar)[0]! };
    if (adaylar.size > 1) {
      const ortak = [...adaylar].filter((id) => tcF?.has(id));
      if (ortak.length === 1) return { firma: bul(ortak)[0]! };
      return { hata: `Şube «${String(v.sube)}» birden çok firmada var; firmayı seçin`, adaylar: bul(adaylar) };
    }
  }
  const tcIzinli = tcF ? [...tcF].filter(([id]) => b.firmalar.some((f) => f.id === id)) : [];
  if (tcIzinli.length === 1) return { firma: bul([tcIzinli[0]![0]])[0]! };
  if (tcIzinli.length > 1) {
    const aktifler = tcIzinli.filter(([, a]) => a).map(([id]) => id);
    if (aktifler.length === 1) return { firma: bul(aktifler)[0]! };
    return { hata: "Bu TC birden çok firmada kayıtlı; firmayı seçin", adaylar: bul(tcIzinli.map(([id]) => id)) };
  }
  return { hata: "Firma belirsiz: Firma veya Şube sütununu eşleştirin ya da firmayı seçin", adaylar: b.firmalar };
}
