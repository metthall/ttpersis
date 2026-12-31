/**
 * Otomasyon kataloğu: tetikleyiciler, modül olayları ve bütün adım türleri. Paleti, ayar panelini, alan önerilerini ve yayımlama denetimini
 * bu liste besler; sunucudaki karşılıkları apps/server/src/otomasyon/ (kaynaklar.ts, eylemler.ts, olaylar.ts). Yeni adım: buraya tanım, oraya uygulama.
 */
import { BAGLANTI_ISLEMLERI, BAGLANTI_OLAYLARI } from "./baglanti.js";
import type { Alan, AlanTipi } from "./tipler.js";

export const MODULLER = {
  personel: "Personel", izin: "İzin & Avans", puantaj: "Puantaj", bordro: "Bordro", hukuk: "Hukuk İşleri", finans: "Finans", sgk: "SGK",
  taseron: "Taşeron", takvim: "Takvim", calisma: "Çalışma alanları", belge: "Belgeler", rapor: "Raporlar ve Veri Modeli", baglanti: "Bağlantılar", sistem: "Sistem",
} as const;
export type ModulKodu = keyof typeof MODULLER;

export const GRUPLAR = { tetik: "Tetikleyiciler", mantik: "Mantık", donustur: "Dönüştür", veri: "Veri getir", ai: "Yapay zekâ", insan: "İnsana sor", eylem: "Yap" } as const;
export type GrupKodu = keyof typeof GRUPLAR;

const a = (ad: string, etiket: string, tip: AlanTipi = "metin", ornek = ""): Alan => ({ ad, etiket, tip, ornek });

/** Kişisi olan her kayıtta bulunan alanlar. Ücret, sahibinin `alan.ucret` izni yoksa boş gelir. */
export const PERSONEL_ALANLARI: Alan[] = [
  a("personelId", "Personel no", "sayi", "12"), a("firmaId", "Firma no", "sayi", "1"), a("firma", "Firma", "metin", "PA"),
  a("adSoyad", "Ad soyad", "metin", "Personel A"), a("sicilNo", "Sicil no", "metin", "0012"), a("grup", "Grup", "metin", "NORMAL"),
  a("sube", "Şube", "metin", "01 Merkez"), a("lokasyon", "Lokasyon", "metin", "Merkez Mağaza"), a("departman", "Departman", "metin", "Satış"), a("gorev", "Görev", "metin", "Satış Danışmanı"),
  a("cinsiyet", "Cinsiyet (E/K)", "metin", "K"), a("yas", "Yaş", "sayi", "32"), a("kidemYili", "Kıdem (yıl)", "sayi", "3"),
  a("iseGiris", "İşe giriş tarihi", "tarih", "2026-12-01"), a("istenCikis", "İşten çıkış tarihi", "tarih", ""), a("ucret", "Ücret (TL)", "para", "33030.00"),
];
const FIRMA: Alan[] = [a("firmaId", "Firma no", "sayi", "1"), a("firma", "Firma", "metin", "PA")];
const DONEM = a("donem", "Dönem (YYYY-AA)", "metin", "2026-12");

const BELGE: Alan[] = [a("belgeNo", "Belge no", "sayi", "7"), a("dosya", "Dosya", "metin", "rapor.pdf"), a("hedef", "Ne için", "metin", "İzin")];

export interface OlayTanimi { kod: string; ad: string; modul: ModulKodu; aciklama: string; alanlar: Alan[]; izin: string[]; /** Kanal kancası yerine kayıt tablosu izlenir (yarım dakika içinde görülür) */ izlenir?: boolean }
const kisi = (kod: string, ad: string, modul: ModulKodu, aciklama: string, izin: string[], ek: Alan[], izlenir = false): OlayTanimi =>
  ({ kod, ad, modul, aciklama, izin: ["personel.oku", ...izin], alanlar: [...PERSONEL_ALANLARI, ...ek.filter((x) => !PERSONEL_ALANLARI.some((p) => p.ad === x.ad))], ...(izlenir ? { izlenir } : {}) });

export const OLAYLAR: OlayTanimi[] = [
  kisi("giris", "İşe giriş yapıldı", "personel", "Personel kartı eklenince ya da yeniden işe girişte", [], []),
  kisi("cikis", "İşten çıkış kaydedildi", "personel", "Personel > İşten çıkış kaydedilince", ["bordro.oku"], [
    a("cikisTarihi", "Çıkış tarihi", "tarih", "2026-12-15"), a("cikisKodu", "SGK çıkış kodu", "metin", "04"), a("kidemHakki", "Kıdem hakkı", "evet", "EVET"),
    a("kidemTutari", "Kıdem tazminatı (TL)", "para", "98500.00"), a("ihbarTutari", "İhbar tazminatı (TL)", "para", "21000.00"),
    a("izinGunu", "Kullanılmayan izin (gün)", "sayi", "6"), a("izinUcreti", "İzin ücreti (TL)", "para", "6600.00")]),
  kisi("kartDegisti", "Ücret, görev ya da yer değişti", "personel", "Personel geçmişine ücret, görev, şube ya da lokasyon değişikliği yazılınca", [], [
    a("degisiklik", "Değişen (ÜCRET, GÖREV, ŞUBE, LOKASYON)", "metin", "ÜCRET"), a("eskiDeger", "Eski değer", "metin", "33030"), a("yeniDeger", "Yeni değer", "metin", "36000"),
    a("degisiklikTarihi", "Geçerlilik tarihi", "tarih", "2026-12-01"), a("kaynak", "Kaynak (ELLE, PUANTAJ, AKTARIM)", "metin", "ELLE")], true),
  kisi("izin", "İzin kaydedildi", "izin", "İzin & Avans ekranında izin eklenince", ["izin.oku"], [
    a("izinTuru", "İzin türü", "metin", "RAPOR"), a("izinGunu", "İzin günü", "sayi", "3"), a("baslangic", "Başlangıç", "tarih", "2026-12-10"), a("bitis", "Bitiş", "tarih", "2026-12-12")]),
  kisi("avans", "Avans kaydedildi", "izin", "Avans eklenince", ["avans.oku"], [
    a("avansTutari", "Avans (TL)", "para", "5000.00"), a("avansTarihi", "Avans tarihi", "tarih", "2026-12-10"), a("kesintiDonemi", "Kesinti dönemi", "metin", "2026-12")], true),
  { kod: "pdks", ad: "PDKS dosyası aktarıldı", modul: "puantaj", aciklama: "Puantaja PDKS dosyası işlenince", izin: ["puantaj.oku"], izlenir: true, alanlar: [...FIRMA,
    a("dosya", "Dosya", "metin", "pdks-aralik.xlsx"), a("ilkTarih", "İlk gün", "tarih", "2026-12-01"), a("sonTarih", "Son gün", "tarih", "2026-12-15"), a("yeniKayit", "Yeni kayıt", "sayi", "240"), a("degisenKayit", "Değişen kayıt", "sayi", "3")] },
  { kod: "kilit", ad: "Ay kilitlendi (firma özeti)", modul: "bordro", aciklama: "Aylık Bordro kilitlenince firma için bir kez", izin: ["bordro.oku", "alan.ucret"], alanlar: [...FIRMA, DONEM,
    a("kisiSayisi", "Kişi sayısı", "sayi", "42"), a("toplamNet", "Toplam net (TL)", "para", "1500000.00"), a("toplamMaliyet", "Toplam maliyet (TL)", "para", "2100000.00")] },
  kisi("kilitKisi", "Ay kilitlendi (her personel)", "bordro", "Aylık Bordro kilitlenince bordrodaki her kişi bir kayıt olur", ["bordro.oku", "alan.ucret"], [DONEM,
    a("net", "Net ödenecek (TL)", "para", "28075.50"), a("brut", "Brüt toplam (TL)", "para", "33030.00"), a("maliyet", "Toplam maliyet (TL)", "para", "40000.00"),
    a("primGunu", "Prim günü", "sayi", "30"), a("fmSaat", "Fazla mesai (saat)", "sayi", "0")]),
  kisi("icra", "İcra / nafaka dosyası eklendi", "hukuk", "Hukuk İşleri ya da personel kartında dosya eklenince", ["hukuk.oku", "alan.icra"], [
    a("icraTuru", "Tür (HACİZ/NAFAKA)", "metin", "HACİZ"), a("borc", "Toplam borç (TL)", "para", "120000.00"), a("tebligTarihi", "Tebliğ tarihi", "tarih", "2026-12-10"), a("dosyaNo", "Dosya no", "metin", "2026/123")]),
  { kod: "arabuluculuk", ad: "Arabuluculuk başvurusu eklendi", modul: "hukuk", aciklama: "Hukuk İşleri'nde arabuluculuk kaydı açılınca", izin: ["hukuk.oku", "alan.ucret"], izlenir: true, alanlar: [...FIRMA,
    a("personelId", "Personel no", "sayi", "12"), a("basvurucu", "Başvurucu", "metin", "Personel A"), a("basvuruTarihi", "Başvuru tarihi", "tarih", "2026-12-10"), a("toplantiTarihi", "Toplantı tarihi", "tarih", "2026-12-20"), a("durum", "Durum", "metin", "BAŞVURU")] },
  { kod: "odendi", ad: "Ödeme yapıldı", modul: "finans", aciklama: "Ödeme Planı'ndaki kayıt ödendi olunca", izin: ["finans.oku", "alan.ucret"], izlenir: true, alanlar: [...FIRMA,
    a("odemeBasligi", "Ödeme", "metin", "SGK primi"), a("odemeTuru", "Tür", "metin", "SGK"), a("alici", "Alıcı", "metin", "SGK"), a("tutar", "Tutar (TL)", "para", "250000.00"), a("vade", "Vade", "tarih", "2026-12-31"), a("odemeTarihi", "Ödeme tarihi", "tarih", "2026-12-30")] },
  kisi("sgkRapor", "SGK iş göremezlik raporu geldi", "sgk", "Rapor klasöründen yeni rapor okununca (personelle eşleşen)", ["sgkrapor.oku", "alan.tc"], [
    a("raporBaslangic", "Rapor başlangıcı", "tarih", "2026-12-10"), a("raporBitis", "Rapor bitişi", "tarih", "2026-12-12"), a("vaka", "Vaka", "metin", "Hastalık"), a("raporDurumu", "Rapor durumu", "metin", "Çalışabilir"), a("izneAktarildi", "İzne aktarıldı", "evet", "HAYIR")], true),
  { kod: "belgeGeldi", ad: "Belge okundu", modul: "belge", aciklama: "Belge Okuyucu izlenen klasöre gelen belgeyi okuyunca (onaya hazır ya da elle bakılacak)", izin: ["belgeoku.oku"], izlenir: true, alanlar: [...FIRMA, ...BELGE,
    a("sablon", "Okuyan şablon", "metin", "SGK raporu"), a("belgeDurumu", "Durum (HAZIR/ELLE_BAK/OKUNAMADI)", "metin", "HAZIR"), a("satirSayisi", "Okunan kayıt", "sayi", "12"), a("neden", "Okunamadıysa nedeni", "metin", "")] },
  { kod: "taseronFatura", ad: "Taşeron faturası girildi", modul: "taseron", aciklama: "Taşeron ekranına fatura kaydedilince", izin: ["taseron.oku"], izlenir: true, alanlar: [...FIRMA,
    a("taseron", "Taşeron", "metin", "Örnek Güvenlik"), a("faturaNo", "Fatura no", "metin", "A-15"), a("faturaTarihi", "Fatura tarihi", "tarih", "2026-12-16"), a("matrah", "Matrah (TL)", "para", "150000.00"), a("odenecek", "Ödenecek (TL)", "para", "165000.00")] },
  { kod: "gorevBitti", ad: "Görev tamamlandı", modul: "calisma", aciklama: "Görebildiğiniz çalışma alanlarında bir görev bitince", izin: ["calisma.oku"], izlenir: true, alanlar: [
    a("gorevNo", "Görev no", "sayi", "8"), a("gorevBasligi", "Görev", "metin", "BES girişini yap"), a("alan", "Çalışma alanı", "metin", "İK ekibi"), a("atanan", "Atanan", "metin", "Kullanıcı A"), a("sonTarih", "Son tarih", "tarih", "2026-12-20")] },
  ...BAGLANTI_OLAYLARI.map((x): OlayTanimi => ({ ...x, modul: "baglanti", izlenir: true })),
];
export const olayBul = (kod: unknown): OlayTanimi | undefined => OLAYLAR.find((o) => o.kod === kod);

/** Yaklaşan tarih tetikleyicisinin konuları. Kayıt, tarihe seçilen gün kalınca bir kez gelir. */
export interface TarihKonusu { kod: string; ad: string; modul: ModulKodu; alanlar: Alan[]; izin: string[] }
const T = [a("tarih", "Tarih", "tarih", "2026-12-20"), a("kalanGun", "Kalan gün", "sayi", "7")];
export const TARIH_KONULARI: TarihKonusu[] = [
  { kod: "deneme", ad: "Deneme süresi bitiyor (2 ay)", modul: "personel", alanlar: [...PERSONEL_ALANLARI, ...T], izin: ["personel.oku"] },
  { kod: "dogum", ad: "Doğum günü", modul: "personel", alanlar: [...PERSONEL_ALANLARI, ...T], izin: ["personel.oku", "alan.dogum"] },
  { kod: "yildonumu", ad: "İşe giriş yıl dönümü", modul: "personel", alanlar: [...PERSONEL_ALANLARI, ...T, a("kacinciYil", "Kaçıncı yıl", "sayi", "5")], izin: ["personel.oku"] },
  { kod: "izinBitis", ad: "İzin bitiyor", modul: "izin", alanlar: [...PERSONEL_ALANLARI, ...T, a("izinTuru", "İzin türü", "metin", "RAPOR")], izin: ["personel.oku", "izin.oku"] },
  { kod: "icraCevap", ad: "İcra cevap süresi doluyor", modul: "hukuk", alanlar: [...PERSONEL_ALANLARI, ...T, a("dosyaNo", "Dosya no", "metin", "2026/123"), a("icraDairesi", "İcra dairesi", "metin", "1. İcra")], izin: ["personel.oku", "hukuk.oku", "alan.icra"] },
  { kod: "arabuluculukToplanti", ad: "Arabuluculuk toplantısı yaklaşıyor", modul: "hukuk", alanlar: [...FIRMA, a("personelId", "Personel no", "sayi", "12"), a("basvurucu", "Başvurucu", "metin", "Personel A"), ...T], izin: ["hukuk.oku", "alan.ucret"] },
  { kod: "odemeVadesi", ad: "Ödeme vadesi geliyor", modul: "finans", alanlar: [...FIRMA, a("odemeBasligi", "Ödeme", "metin", "SGK primi"), a("odemeTuru", "Tür", "metin", "SGK"), a("alici", "Alıcı", "metin", "SGK"), a("kalanTutar", "Kalan tutar (TL)", "para", "250000.00"), ...T], izin: ["finans.oku", "alan.ucret"] },
  { kod: "taseronSozlesme", ad: "Taşeron sözleşmesi bitiyor", modul: "taseron", alanlar: [...FIRMA, a("taseron", "Taşeron", "metin", "Örnek Güvenlik"), a("sozlesme", "Sözleşme", "metin", "2026 sözleşmesi"), a("otomatikUzama", "Otomatik uzar", "evet", "HAYIR"), ...T], izin: ["taseron.oku"] },
  { kod: "gorevSon", ad: "Görevin son günü geliyor", modul: "calisma", alanlar: [a("gorevNo", "Görev no", "sayi", "8"), a("gorevBasligi", "Görev", "metin", "BES girişini yap"), a("alan", "Çalışma alanı", "metin", "İK ekibi"), a("atanan", "Atanan", "metin", "Kullanıcı A"), ...T], izin: ["calisma.oku"] },
];

export type AyarTipi =
  | "metin" | "uzun" | "sayi" | "saat" | "evet" | "secim" | "firma" | "donem" | "kosullar" | "dallar" | "alan" | "alanListe" | "formuller" | "toplamlar" | "girdiler"
  | "secenekler" | "gunler" | "akis" | "sablon" | "calismaAlani" | "kanal" | "kullanici" | "sorgu" | "olay" | "konu" | "agent" | "model"
  | "baglanti" | "baglantiAraci" | "sohbet";
export interface AyarAlani {
  ad: string; etiket: string; tip: AyarTipi; zorunlu?: boolean; varsayilan?: unknown; ipucu?: string;
  secenekler?: Array<{ kod: string; ad: string }>;
  /** `baglanti` tipinde: yalnız bu türün bağlantıları */
  baglantiTuru?: string;
  /** Alan seçicide yalnız bu tipler */
  alanTipi?: AlanTipi[];
  /** Başka bir ayarın değerine göre görünür */
  goster?: { ad: string; esit: string[] };
}
export interface Cikis { kod: string; ad: string; olumsuz?: boolean }
export interface DugumTanimi {
  kod: string; ad: string; grup: GrupKodu; modul?: ModulKodu; aciklama: string; cikislar: Cikis[]; ayarlar: AyarAlani[];
  /** Kayda eklenen alanlar (ayara bağlı olanlar `ekAlanlar` ile, index.ts) */
  alanlar?: Alan[];
  izin?: string[];
  /** Yazan adım. daima: onaysız çalışmaz · secilir: "Önce bana sor" ayarı var · bilgi: onay kutusuna bilgi düşer */
  onay?: "daima" | "secilir" | "bilgi";
  /** Kayıtta personel olmalı */
  kisi?: boolean;
}

const CIKIS: Cikis = { kod: "cikis", ad: "" };
const YOK: Cikis = { kod: "yok", ad: "Kayıt yoksa", olumsuz: true };
const s = (kod: string, ad: string) => ({ kod, ad });
const FIRMA_AYARI: AyarAlani = { ad: "firma", etiket: "Firma", tip: "firma", varsayilan: "kayit", ipucu: "Kayıttaki firma yoksa akışın firmaları" };
const KIMIN: AyarAlani = { ad: "kimin", etiket: "Kimin", tip: "secim", varsayilan: "kayit", secenekler: [s("kayit", "Kayıttaki personel"), s("hepsi", "Bütün personel")] };
const DONEM_AYARI: AyarAlani = { ad: "donem", etiket: "Ay", tip: "donem", varsayilan: "bu", ipucu: "Bu ay, geçen ay, kayıttaki dönem ya da belirli bir ay" };
const ONAY_AYARI: AyarAlani = { ad: "onay", etiket: "Önce bana sor", tip: "evet", varsayilan: false, ipucu: "Açıksa Onay kutusuna düşer; onaylanınca yapılır" };
const BEKLEME: AyarAlani = { ad: "bekleme", etiket: "Onayı beklemeden akışa devam et", tip: "evet", varsayilan: false };
const ATANAN: AyarAlani = { ad: "atanan", etiket: "Kime sorulsun", tip: "kullanici", ipucu: "Boşsa onay yetkisi olan herkes yanıtlayabilir" };
const SURE: AyarAlani = { ad: "sureGun", etiket: "Kaç gün beklensin", tip: "sayi", ipucu: "Boşsa yanıt gelene kadar bekler" };

const veri = (kod: string, ad: string, modul: ModulKodu, aciklama: string, izin: string[], ayarlar: AyarAlani[], alanlar: Alan[]): DugumTanimi =>
  ({ kod, ad, grup: "veri", modul, aciklama, izin, ayarlar, alanlar, cikislar: [{ kod: "cikis", ad: "Kayıtlar" }, YOK] });
const eylem = (kod: string, ad: string, modul: ModulKodu, aciklama: string, onay: DugumTanimi["onay"], izin: string[], ayarlar: AyarAlani[], kisiGerek = false): DugumTanimi => ({
  kod, ad, grup: "eylem", modul, aciklama, onay, izin, kisi: kisiGerek,
  ayarlar: [...ayarlar, ...(onay === "secilir" ? [ONAY_AYARI, { ...ATANAN, goster: { ad: "onay", esit: ["true"] } }, { ...BEKLEME, goster: { ad: "onay", esit: ["true"] } }] : onay === "daima" ? [ATANAN, BEKLEME] : [ATANAN])],
  cikislar: onay === "bilgi" ? [CIKIS] : [{ kod: "cikis", ad: "Yapılınca" }, { kod: "red", ad: "Reddedilince", olumsuz: true }],
  alanlar: onay === "bilgi" ? [] : [a("sonuc", "Son adımın sonucu", "metin", "Görev #12")],
});

const AI_YANITI = a("aiYaniti", "Yapay zekânın yanıtı", "metin", "3 mağazada fazla mesai sınırı aşıldı");
const AI_MODEL: AyarAlani = { ad: "model", etiket: "Model", tip: "model", ipucu: "Boşsa akış sahibinin ilk modeli" };
const AI_BICIM: AyarAlani = { ad: "bicim", etiket: "Nasıl", tip: "secim", varsayilan: "birlikte", secenekler: [s("birlikte", "Bütün kayıtlar için bir kez"), s("ayri", "Her kayıt için ayrı")], ipucu: "Ayrı seçilirse en çok 200 kayıt; denemede ilk 3 kayıt" };
const AI_CIKANLAR: AyarAlani = { ad: "cikanlar", etiket: "Yanıttan ayrılacak bilgiler", tip: "girdiler", varsayilan: [], ipucu: "Yazarsanız sonraki adımlarda ayrı alan olarak kullanılır" };

export const DUGUMLER: DugumTanimi[] = [
  // ---- Tetikleyiciler ----
  { kod: "zaman", ad: "Belirli zamanda", grup: "tetik", aciklama: "Her gün, haftanın günlerinde, ayın bir gününde ya da belirli aralıkla", cikislar: [CIKIS], ayarlar: [
    { ad: "siklik", etiket: "Ne sıklıkla", tip: "secim", varsayilan: "gunluk", secenekler: [s("gunluk", "Her gün"), s("haftalik", "Haftanın günleri"), s("aylik", "Ayın bir günü"), s("dakika", "Dakikada bir")] },
    { ad: "gunler", etiket: "Günler", tip: "gunler", varsayilan: [1], goster: { ad: "siklik", esit: ["haftalik"] } },
    { ad: "ayGunu", etiket: "Ayın günü", tip: "secim", varsayilan: "28", secenekler: [...Array.from({ length: 31 }, (_, i) => s(String(i + 1), String(i + 1))), s("son", "Son gün")], goster: { ad: "siklik", esit: ["aylik"] }, ipucu: "O ay bu gün yoksa ayın son günü" },
    { ad: "saat", etiket: "Saat", tip: "saat", varsayilan: "09:00", goster: { ad: "siklik", esit: ["gunluk", "haftalik", "aylik"] } },
    { ad: "dakika", etiket: "Kaç dakikada bir", tip: "sayi", varsayilan: 60, goster: { ad: "siklik", esit: ["dakika"] }, ipucu: "En az 5" },
    { ad: "tatil", etiket: "Pazar ya da resmî tatile denk gelirse", tip: "secim", varsayilan: "calis", secenekler: [s("calis", "Yine çalış"), s("atla", "O gün çalışma"), s("sonraki", "Sonraki iş günü çalış")], goster: { ad: "siklik", esit: ["gunluk", "haftalik", "aylik"] } },
    { ad: "kacan", etiket: "Sunucu kapalıyken kaçarsa", tip: "secim", varsayilan: "calis", secenekler: [s("calis", "Açılınca bir kez çalış"), s("atla", "Atla")] },
  ], alanlar: [a("bugun", "Bugün", "tarih", "2026-12-28"), DONEM, a("oncekiDonem", "Önceki dönem", "metin", "2026-11"), a("saat", "Saat", "metin", "09:00")] },
  { kod: "olay", ad: "Programda bir şey olunca", grup: "tetik", aciklama: "İşe giriş, izin, icra, ay kilidi gibi bir olayda", cikislar: [CIKIS], ayarlar: [{ ad: "olay", etiket: "Olay", tip: "olay", zorunlu: true }] },
  { kod: "yaklasan", ad: "Tarih yaklaşınca", grup: "tetik", aciklama: "Deneme süresi, doğum günü, vade ya da cevap süresi yaklaşınca", cikislar: [CIKIS], ayarlar: [
    { ad: "konu", etiket: "Hangi tarih", tip: "konu", zorunlu: true }, { ad: "gun", etiket: "Kaç gün kala", tip: "sayi", varsayilan: 7 }, { ad: "saat", etiket: "Her gün saat kaçta bakılsın", tip: "saat", varsayilan: "09:00" }] },
  { kod: "elle", ad: "Elle ya da başka akıştan", grup: "tetik", aciklama: "Çalıştır düğmesiyle ya da başka bir akışın çağırmasıyla", cikislar: [CIKIS], ayarlar: [{ ad: "girdiler", etiket: "Çalıştırırken sorulacak bilgiler", tip: "girdiler", varsayilan: [] }], alanlar: [a("bugun", "Bugün", "tarih", "2026-12-28"), DONEM] },
  { kod: "hata", ad: "Bir akış hata verince", grup: "tetik", modul: "sistem", aciklama: "Seçilen akış (ya da herhangi biri) hatayla durunca", cikislar: [CIKIS], ayarlar: [{ ad: "akisId", etiket: "Hangi akış", tip: "akis", ipucu: "Boşsa sizin bütün akışlarınız" }],
    alanlar: [a("akisAdi", "Akış", "metin", "Ay sonu denetimi"), a("adim", "Adım", "metin", "Belge üret"), a("hata", "Hata", "metin", "Şablon pasif"), a("calismaNo", "Çalışma no", "sayi", "41")] },
  // ---- Mantık ----
  { kod: "kosul", ad: "Koşul", grup: "mantik", aciklama: "Koşul tutarsa Evet, tutmazsa Hayır çıkışı", cikislar: [{ kod: "evet", ad: "Evet" }, { kod: "hayir", ad: "Hayır", olumsuz: true }], ayarlar: [{ ad: "kosullar", etiket: "Koşullar", tip: "kosullar", zorunlu: true }] },
  { kod: "dal", ad: "Çoklu dal", grup: "mantik", aciklama: "Her kayıt, koşulu tutan ilk dala gider", cikislar: [], ayarlar: [{ ad: "dallar", etiket: "Dallar", tip: "dallar", zorunlu: true }] },
  { kod: "filtre", ad: "Süz", grup: "mantik", aciklama: "Yalnız koşulu tutan kayıtlar geçer", cikislar: [CIKIS], ayarlar: [{ ad: "kosullar", etiket: "Koşullar", tip: "kosullar", zorunlu: true }] },
  { kod: "birlestir", ad: "Birleştir", grup: "mantik", aciklama: "Farklı dallardan gelen kayıtları tek listede toplar; hepsi gelene kadar bekler", cikislar: [CIKIS], ayarlar: [] },
  { kod: "bekle", ad: "Bekle", grup: "mantik", aciklama: "Bir süre, bir saate ya da kayıttaki tarihe kadar bekler", cikislar: [CIKIS], ayarlar: [
    { ad: "bicim", etiket: "Neyi beklesin", tip: "secim", varsayilan: "sure", secenekler: [s("sure", "Belirli bir süre"), s("saat", "Bir sonraki belirli saat"), s("tarih", "Kayıttaki tarih")] },
    { ad: "miktar", etiket: "Süre", tip: "sayi", varsayilan: 1, goster: { ad: "bicim", esit: ["sure"] } },
    { ad: "birim", etiket: "Birim", tip: "secim", varsayilan: "gun", secenekler: [s("dakika", "Dakika"), s("saat", "Saat"), s("gun", "Gün"), s("isGunu", "İş günü")], goster: { ad: "bicim", esit: ["sure"] } },
    { ad: "alan", etiket: "Tarih alanı", tip: "alan", alanTipi: ["tarih"], goster: { ad: "bicim", esit: ["tarih"] } },
    { ad: "fark", etiket: "Kaç gün sonra (eksi: önce)", tip: "sayi", varsayilan: 0, goster: { ad: "bicim", esit: ["tarih"] } },
    { ad: "saat", etiket: "Saat", tip: "saat", varsayilan: "09:00", goster: { ad: "bicim", esit: ["saat", "tarih"] } }] },
  { kod: "altAkis", ad: "Başka akışı çalıştır", grup: "mantik", aciklama: "“Elle ya da başka akıştan” başlayan bir akışı kayıtlarla çağırır", cikislar: [CIKIS], ayarlar: [
    { ad: "akisId", etiket: "Akış", tip: "akis", zorunlu: true }, { ad: "bicim", etiket: "Nasıl", tip: "secim", varsayilan: "birlikte", secenekler: [s("birlikte", "Bütün kayıtlar tek çalışmada"), s("ayri", "Her kayıt için ayrı çalışma")] },
    { ad: "bekle", etiket: "Bitmesini bekle", tip: "evet", varsayilan: true }] },
  { kod: "dur", ad: "Hata ver ve dur", grup: "mantik", aciklama: "Çalışmayı bilerek hatayla durdurur", cikislar: [], ayarlar: [{ ad: "mesaj", etiket: "Hata iletisi", tip: "metin", zorunlu: true }] },
  // ---- Dönüştür ----
  { kod: "hesapla", ad: "Alan hesapla", grup: "donustur", aciklama: "Formülle yeni alan ekler ya da var olanı değiştirir", cikislar: [CIKIS], ayarlar: [{ ad: "alanlar", etiket: "Alanlar", tip: "formuller", zorunlu: true }] },
  { kod: "ozetle", ad: "Grupla ve topla", grup: "donustur", aciklama: "Kayıtları gruplar; sayı, toplam, ortalama, en az, en çok hesaplar", cikislar: [CIKIS], ayarlar: [
    { ad: "grup", etiket: "Şuna göre grupla", tip: "alanListe", varsayilan: [], ipucu: "Boşsa tek satır" }, { ad: "toplamlar", etiket: "Hesaplar", tip: "toplamlar", varsayilan: [] }], alanlar: [a("kayitSayisi", "Kayıt sayısı", "sayi", "12")] },
  { kod: "sirala", ad: "Sırala", grup: "donustur", aciklama: "Kayıtları bir alana göre sıralar", cikislar: [CIKIS], ayarlar: [{ ad: "alan", etiket: "Alan", tip: "alan", zorunlu: true }, { ad: "yon", etiket: "Yön", tip: "secim", varsayilan: "artan", secenekler: [s("artan", "Küçükten büyüğe"), s("azalan", "Büyükten küçüğe")] }] },
  { kod: "sinirla", ad: "İlk kayıtları al", grup: "donustur", aciklama: "Yalnız ilk kayıtlar geçer", cikislar: [CIKIS], ayarlar: [{ ad: "adet", etiket: "Kaç kayıt", tip: "sayi", varsayilan: 10, zorunlu: true }] },
  { kod: "tekille", ad: "Tekrarları at", grup: "donustur", aciklama: "Aynı değeri taşıyan kayıtlardan ilki kalır", cikislar: [CIKIS], ayarlar: [{ ad: "alanlar", etiket: "Karşılaştırılan alanlar", tip: "alanListe", zorunlu: true, varsayilan: [] }] },
  { kod: "liste", ad: "Listeye çevir", grup: "donustur", aciklama: "Bütün kayıtları tek metinde alt alta yazar (ileti, not, e-posta için)", cikislar: [CIKIS], ayarlar: [
    { ad: "satir", etiket: "Her kayıt için satır", tip: "metin", zorunlu: true, varsayilan: "• {adSoyad}" }, { ad: "enCok", etiket: "En çok satır", tip: "sayi", varsayilan: 100 }], alanlar: [a("liste", "Liste", "metin", "• Personel A"), a("kayitSayisi", "Kayıt sayısı", "sayi", "12")] },
  { kod: "grafikRapor", ad: "Grafik rapor üret", grup: "donustur", modul: "rapor", aciklama: "Gelen kayıtlardan koyu neon veya açık baskı PNG/PDF görsel rapor üretir; raporId alanı sonraki adımlarda kullanılır", izin: ["rapor.oku"], cikislar: [CIKIS], ayarlar: [
    { ad: "baslik", etiket: "Rapor başlığı", tip: "metin", zorunlu: true, varsayilan: "Görsel Rapor" },
    { ad: "altBaslik", etiket: "Alt başlık", tip: "metin" },
    { ad: "tur", etiket: "Grafik türü", tip: "secim", varsayilan: "cubuk", secenekler: [s("cubuk", "Çubuk"), s("halka", "Halka (pay dağılımı)"), s("selale", "Şelale (fark köprüsü)"), s("cizgi_bant", "Çizgi ve bant"), s("hedef_halka", "Hedef halkası"), s("dagilim_bant", "Dağılım ve bant"), s("kume_aykiri", "Küme ve aykırı"), s("isi_haritasi", "Isı haritası"), s("yogunluk", "Yoğunluk eğrisi"), s("esik_egri", "Eşik eğrisi"), s("basamak_yol", "Basamak yolu")] },
    { ad: "etiketAlani", etiket: "Etiket / X alanı", tip: "alan", zorunlu: true },
    { ad: "degerAlani", etiket: "Değer / Y alanı", tip: "alan", alanTipi: ["sayi", "para"], zorunlu: true },
    { ad: "grupAlani", etiket: "Grup / sütun alanı", tip: "alan", ipucu: "Isı haritası, küme, yoğunluk veya çoklu çizgi için" },
    { ad: "tema", etiket: "Tema", tip: "secim", varsayilan: "koyu_neon", secenekler: [s("koyu_neon", "Koyu neon"), s("acik_baski", "Açık baskı")] },
    { ad: "bicim", etiket: "Biçim", tip: "secim", varsayilan: "png", secenekler: [s("png", "PNG"), s("pdf", "PDF")] },
  ], alanlar: [a("raporId", "Rapor no", "metin", "00000000-0000-0000-0000-000000000000"), a("dosyaAdi", "Dosya adı", "metin", "rapor.png"), a("bicim", "Biçim", "metin", "png"), a("tema", "Tema", "metin", "koyu_neon"), a("baslik", "Başlık", "metin", "Görsel Rapor"), a("kayitSayisi", "Kayıt sayısı", "sayi", "12")] },
  // ---- Veri ----
  veri("personeller", "Personel listesi", "personel", "Çalışan ya da ayrılan personel", ["personel.oku"], [FIRMA_AYARI, { ad: "durum", etiket: "Kimler", tip: "secim", varsayilan: "calisan", secenekler: [s("calisan", "Çalışanlar"), s("ayrilan", "Ayrılanlar"), s("hepsi", "Hepsi")] }], PERSONEL_ALANLARI),
  { ...veri("personelKarti", "Personel kartı", "personel", "Kayıttaki personelin güncel kart bilgileri", ["personel.oku"], [], PERSONEL_ALANLARI), kisi: true },
  veri("belgeKontrol", "Özlük belgesi kontrolü", "personel", "Adında ya da türünde aranan sözcük geçen belgesi var mı", ["personel.oku"], [FIRMA_AYARI, KIMIN, { ad: "belge", etiket: "Aranan belge", tip: "metin", zorunlu: true, ipucu: "Örnek: sağlık raporu" }],
    [...PERSONEL_ALANLARI, a("belgeVar", "Belge var", "evet", "HAYIR"), a("belgeTarihi", "Belge tarihi", "tarih", "2026-01-05")]),
  veri("izinler", "İzin kayıtları", "izin", "Seçilen aya düşen izinler", ["personel.oku", "izin.oku"], [FIRMA_AYARI, KIMIN, DONEM_AYARI, { ad: "tur", etiket: "Tür", tip: "secim", varsayilan: "", secenekler: [s("", "Hepsi"), ...["YILLIK", "ALACAK", "MAZERET", "RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"].map((x) => s(x, x))] }],
    [...PERSONEL_ALANLARI, a("izinTuru", "İzin türü", "metin", "YILLIK"), a("izinGunu", "İzin günü", "sayi", "5"), a("baslangic", "Başlangıç", "tarih", "2026-12-07"), a("bitis", "Bitiş", "tarih", "2026-12-12")]),
  veri("izinBakiyesi", "Yıllık izin bakiyesi", "izin", "Hak edilen, kullanılan ve kalan yıllık izin", ["personel.oku", "izin.oku"], [FIRMA_AYARI, KIMIN],
    [...PERSONEL_ALANLARI, a("hakGun", "Hak edilen (gün)", "sayi", "28"), a("kullanilanGun", "Kullanılan (gün)", "sayi", "14"), a("kalanGun", "Kalan (gün)", "sayi", "14")]),
  veri("avanslar", "Avanslar", "izin", "Seçilen ay kesilecek avanslar", ["personel.oku", "avans.oku", "alan.ucret"], [FIRMA_AYARI, KIMIN, DONEM_AYARI],
    [...PERSONEL_ALANLARI, a("avansTutari", "Avans (TL)", "para", "5000.00"), a("avansTarihi", "Avans tarihi", "tarih", "2026-12-10"), a("kesintiDonemi", "Kesinti dönemi", "metin", "2026-12")]),
  veri("eksikGun", "Eksik gün farkları", "puantaj", "Puantaj ile izin kayıtları uyuşmayanlar", ["personel.oku", "puantaj.oku", "izin.oku"], [FIRMA_AYARI, DONEM_AYARI, { ad: "yalnizFark", etiket: "Yalnız çözülmemiş farklar", tip: "evet", varsayilan: true }],
    [...PERSONEL_ALANLARI, DONEM, a("farkDurumu", "Durum", "metin", "FARK"), a("puantajEksik", "Puantajda eksik gün", "sayi", "3"), a("izinEksik", "İzinde eksik gün", "sayi", "1")]),
  veri("mesailer", "Fazla mesai", "puantaj", "Ayın mesai hesabı (ay bitince dolar)", ["personel.oku", "mesai.oku", "puantaj.oku", "bordro.oku", "alan.ucret"], [FIRMA_AYARI, DONEM_AYARI],
    [...PERSONEL_ALANLARI, DONEM, a("mesaiSaat", "Fazla mesai (saat)", "sayi", "12.5"), a("tatilSaat", "Tatil mesaisi (saat)", "sayi", "0"), a("mesaiTutari", "Mesai tutarı (TL)", "para", "4200.00"), a("mesaiOnayli", "Bordroya onaylandı", "evet", "HAYIR")]),
  veri("normKadro", "Norm kadro", "puantaj", "Lokasyonların norm ve fiili kişi sayısı", ["puantaj.oku", "lokasyon.oku"], [DONEM_AYARI],
    [a("firma", "Firma", "metin", "PA"), DONEM, a("lokasyon", "Lokasyon", "metin", "Merkez Mağaza"), a("norm", "Norm", "sayi", "8"), a("fiili", "Fiili", "sayi", "6"), a("kadroFarki", "Fark (fiili - norm)", "sayi", "-2")]),
  veri("pdksDurumu", "PDKS durumu", "puantaj", "Firma başına son aktarılan PDKS günü", ["puantaj.oku"], [FIRMA_AYARI], [...FIRMA, a("sonGun", "Son PDKS günü", "tarih", "2026-12-27"), a("gecenGun", "Kaç gün geçti", "sayi", "1"), a("dosya", "Son dosya", "metin", "pdks.xlsx")]),
  veri("ayOzeti", "Ay özeti", "bordro", "Firma başına puantaj ve bordro durumu", ["firma.oku"], [FIRMA_AYARI, DONEM_AYARI],
    [...FIRMA, a("unvan", "Unvan", "metin", "Örnek A.Ş."), DONEM, a("bordroDurumu", "Bordro (BAŞLANMADI, TASLAK, KISMİ, KİLİTLİ)", "metin", "TASLAK"), a("kisiSayisi", "Kişi", "sayi", "42"), a("bordrosuOlan", "Bordrosu hazır", "sayi", "40"), a("girisSayisi", "Giriş", "sayi", "2"), a("cikisSayisi", "Çıkış", "sayi", "1"), a("ibanEksik", "IBAN'ı eksik", "sayi", "0"), a("izinSayisi", "İzin kaydı", "sayi", "6"), a("avansSayisi", "Avans kaydı", "sayi", "3")]),
  veri("bordrolar", "Aylık bordro", "bordro", "Ayın bordro satırları", ["personel.oku", "bordro.oku", "alan.ucret"], [FIRMA_AYARI, KIMIN, DONEM_AYARI],
    [...PERSONEL_ALANLARI, DONEM, a("net", "Net ödenecek (TL)", "para", "28075.50"), a("brut", "Brüt toplam (TL)", "para", "33030.00"), a("maliyet", "Toplam maliyet (TL)", "para", "40000.00"), a("primGunu", "Prim günü", "sayi", "30"), a("fmSaat", "Fazla mesai (saat)", "sayi", "0"), a("yilFmSaat", "Yıl içi fazla mesai (saat)", "sayi", "120"), a("kilitli", "Ay kilitli", "evet", "HAYIR")]),
  veri("bordroOnerileri", "Bekleyen bordro önerileri", "bordro", "Modüllerin bordroya gönderip onay bekleyen tutarları", ["personel.oku", "bordro.oku", "alan.ucret"], [FIRMA_AYARI, DONEM_AYARI],
    [...PERSONEL_ALANLARI, DONEM, a("oneriModulu", "Modül", "metin", "prim"), a("kalem", "Kalem", "metin", "PRİM"), a("oneriTutari", "Net tutar (TL)", "para", "1500.00")]),
  veri("icraDosyalari", "İcra dosyaları", "hukuk", "Açık icra ve nafaka dosyaları", ["personel.oku", "hukuk.oku", "alan.ucret", "alan.icra"], [FIRMA_AYARI, KIMIN],
    [...PERSONEL_ALANLARI, a("icraTuru", "Tür", "metin", "HACİZ"), a("icraDairesi", "İcra dairesi", "metin", "1. İcra"), a("dosyaNo", "Dosya no", "metin", "2026/123"), a("borc", "Toplam borç (TL)", "para", "120000.00"), a("kesilen", "Kesilen (TL)", "para", "20000.00"), a("kalanBorc", "Kalan (TL)", "para", "100000.00"), a("cevapSonTarihi", "Cevap son tarihi", "tarih", "2026-12-20"), a("icraDurumu", "Durum", "metin", "AÇIK")]),
  veri("arabuluculuklar", "Arabuluculuk dosyaları", "hukuk", "Kapanmamış başvurular", ["hukuk.oku", "alan.ucret"], [FIRMA_AYARI],
    [...FIRMA, a("personelId", "Personel no", "sayi", "12"), a("basvurucu", "Başvurucu", "metin", "Personel A"), a("durum", "Durum", "metin", "GÖRÜŞME"), a("toplantiTarihi", "Toplantı tarihi", "tarih", "2026-12-20"), a("anlasmaTutari", "Anlaşma tutarı (TL)", "para", "80000.00"), a("vade", "Ödeme vadesi", "tarih", "2026-12-31")]),
  veri("odemeler", "Ödeme planı", "finans", "Ödenmemiş kayıtlar", ["finans.oku", "alan.ucret"], [FIRMA_AYARI, { ad: "gun", etiket: "Vadesi kaç gün içinde", tip: "sayi", varsayilan: 7, ipucu: "Geçmiş vadeler de gelir; boşsa hepsi" }],
    [...FIRMA, a("odemeBasligi", "Ödeme", "metin", "SGK primi"), a("odemeTuru", "Tür", "metin", "SGK"), a("alici", "Alıcı", "metin", "SGK"), a("vade", "Vade", "tarih", "2026-12-31"), a("vadeyeGun", "Vadeye kalan gün", "sayi", "3"), a("tutar", "Tutar (TL)", "para", "250000.00"), a("kalanTutar", "Kalan (TL)", "para", "250000.00")]),
  veri("sgkRaporlari", "SGK raporları", "sgk", "Son günlerde gelen iş göremezlik raporları", ["personel.oku", "sgkrapor.oku", "alan.tc"], [FIRMA_AYARI, { ad: "gun", etiket: "Son kaç günde gelen", tip: "sayi", varsayilan: 30 }, { ad: "yalnizYeni", etiket: "Yalnız izne aktarılmamış", tip: "evet", varsayilan: true }],
    [...PERSONEL_ALANLARI, a("raporBaslangic", "Rapor başlangıcı", "tarih", "2026-12-10"), a("raporBitis", "Rapor bitişi", "tarih", "2026-12-12"), a("vaka", "Vaka", "metin", "Hastalık"), a("raporDurumu", "Rapor durumu", "metin", "Çalışabilir"), a("izneAktarildi", "İzne aktarıldı", "evet", "HAYIR")]),
  veri("belgeOku", "Belgeyi oku", "belge", "Gelen belgenin satırlarını kayıtlı şablonla okur; kişi ve değer denetimi yapılır, kayıt yapılmaz", ["personel.oku", "belgeoku.oku", "alan.tc", "alan.ucret"], [{ ad: "hangi", etiket: "Hangi belge", tip: "secim", varsayilan: "kayit", secenekler: [s("kayit", "Kayıttaki belge"), s("bekleyen", "Onay bekleyen bütün belgeler")] }], [...PERSONEL_ALANLARI, ...BELGE,
    a("satirYeri", "Belgedeki yeri", "metin", "Satır 5"), a("satirDurumu", "Satır durumu (YENİ, AYNI, HATA…)", "metin", "YENİ"), a("sorun", "Hata ve uyarı", "metin", ""), a("okunan", "Okunan değerler", "metin", "Başlangıç: 10.12.2026"),
    a("okunanBaslangic", "Okunan başlangıç", "tarih", "2026-12-10"), a("okunanBitis", "Okunan bitiş", "tarih", "2026-12-12"), a("okunanTarih", "Okunan tarih", "tarih", "2026-12-10"), a("okunanTutar", "Okunan tutar (TL)", "para", "5000.00")]),
  veri("taseronDonem", "Taşeron dönem kontrolü", "taseron", "Taşeronların son döneminde gün, hesap ve fatura", ["taseron.oku"], [FIRMA_AYARI],
    [...FIRMA, a("taseron", "Taşeron", "metin", "Örnek Güvenlik"), a("donemBasi", "Dönem başı", "tarih", "2026-12-01"), a("gunSayisi", "Gün", "sayi", "120"), a("hesapTutari", "Hesaplanan matrah (TL)", "para", "150000.00"), a("faturaTutari", "Fatura matrahı (TL)", "para", "150000.00"), a("kontrolDurumu", "Durum", "metin", "UYUMLU")]),
  veri("gorevler", "Açık görevler", "calisma", "Görebildiğiniz alanlardaki bitmemiş görevler", ["calisma.oku"], [{ ad: "geciken", etiket: "Yalnız son tarihi geçenler", tip: "evet", varsayilan: false }],
    [a("gorevNo", "Görev no", "sayi", "8"), a("gorevBasligi", "Görev", "metin", "BES girişini yap"), a("alan", "Çalışma alanı", "metin", "İK ekibi"), a("atanan", "Atanan", "metin", "Kullanıcı A"), a("sonTarih", "Son tarih", "tarih", "2026-12-20"), a("gecikenGun", "Geciken gün", "sayi", "2")]),
  { ...veri("rapor", "Rapor", "rapor", "Raporlar ekranındaki bir raporun satırları", ["rapor.oku", "bordro.oku", "alan.ucret"], [FIRMA_AYARI, { ad: "rapor", etiket: "Rapor", tip: "secim", varsayilan: "personel", secenekler: [s("personel", "Personel listesi"), s("maliyet", "Personel maliyeti"), s("izin", "İzin"), s("avans", "Avans"), s("turnover", "Giriş çıkış oranı"), s("karsilik", "Tazminat ve izin yükü"), s("demografi", "Demografi")] }, DONEM_AYARI], []) },
  { ...veri("sorgu", "Veri Modeli sorgusu", "rapor", "Veri Modeli'nde kaydedilmiş bir sorgunun satırları", ["model.oku"], [{ ad: "sorguId", etiket: "Sorgu", tip: "sorgu", zorunlu: true }, FIRMA_AYARI], []) },
  veri("veriKontrol", "Veri kontrolü", "sistem", "Tutarlılık denetiminde sorun bulunan kurallar", ["sistem.kontrol"], [], [a("kural", "Kural", "metin", "Kilitli ayda hiç bordro satırı yok"), a("seviye", "Seviye (HATA/UYARI)", "metin", "UYARI"), a("adet", "Adet", "sayi", "2")]),
  // ---- Bağlantılar (sunucudaki karşılığı apps/server/src/baglanti/) ----
  ...BAGLANTI_ISLEMLERI.map((x) => (x.yazan ? eylem(x.kod, x.ad, "baglanti", x.aciklama, "secilir", x.izin, x.ayarlar) : veri(x.kod, x.ad, "baglanti", x.aciklama, x.izin, x.ayarlar, x.alanlar))),
  // ---- Yapay zekâ (sunucudaki karşılığı otomasyon/yapay-zeka.ts) ----
  { kod: "agent", ad: "Agenta yaptır", grup: "ai", aciklama: "AI > Agentlar'daki bir agent görevi kendi araçlarıyla yapar", izin: ["ai.kullan"], cikislar: [CIKIS], ayarlar: [
    { ad: "agentId", etiket: "Agent", tip: "agent", zorunlu: true }, { ad: "metin", etiket: "Görev", tip: "uzun", zorunlu: true, ipucu: "Gelen kayıtlar agenta ayrıca verilir" }, AI_BICIM, AI_CIKANLAR], alanlar: [AI_YANITI] },
  { kod: "modeleSor", ad: "Modele sor", grup: "ai", aciklama: "Kayıtları modele verip yazı ya da bilgi ister (özetle, yorumla, ayıkla)", izin: ["ai.kullan"], cikislar: [CIKIS], ayarlar: [
    { ad: "metin", etiket: "Ne yapsın", tip: "uzun", zorunlu: true, ipucu: "Gelen kayıtlar modele ayrıca verilir" }, AI_MODEL, AI_BICIM, AI_CIKANLAR], alanlar: [AI_YANITI] },
  { kod: "siniflandir", ad: "Sınıflandır", grup: "ai", aciklama: "Model her kaydı verdiğiniz sınıflardan birine koyar; her sınıf ayrı çıkıştır", izin: ["ai.kullan"], cikislar: [], ayarlar: [
    { ad: "siniflar", etiket: "Sınıflar", tip: "secenekler", zorunlu: true, varsayilan: ["Acil", "Normal"] }, { ad: "metin", etiket: "Neye göre", tip: "uzun", zorunlu: true, ipucu: "Örnek: açıklamada şikâyet varsa Acil" }, AI_MODEL], alanlar: [a("sinif", "Sınıf", "metin", "Acil"), a("sinifNedeni", "Neden", "metin", "Açıklamada şikâyet var")] },
  // ---- İnsan ----
  { kod: "onay", ad: "Onay iste", grup: "insan", aciklama: "Onay kutusuna düşer; akış yanıt gelene kadar bekler", cikislar: [{ kod: "onaylandi", ad: "Onaylandı" }, { kod: "reddedildi", ad: "Reddedildi", olumsuz: true }, { kod: "sureDoldu", ad: "Süre doldu", olumsuz: true }], ayarlar: [
    { ad: "baslik", etiket: "Başlık", tip: "metin", zorunlu: true }, { ad: "metin", etiket: "Ayrıntı", tip: "uzun" }, ATANAN, SURE], alanlar: [a("yanitlayan", "Yanıtlayan", "metin", "Kullanıcı A"), a("yanitNotu", "Yanıt notu", "metin", "Uygundur")] },
  { kod: "sor", ad: "Seçenekli soru sor", grup: "insan", aciklama: "Verdiğiniz seçeneklerden biri seçilir; her seçenek ayrı çıkıştır", cikislar: [], ayarlar: [
    { ad: "baslik", etiket: "Soru", tip: "metin", zorunlu: true }, { ad: "metin", etiket: "Ayrıntı", tip: "uzun" }, { ad: "secenekler", etiket: "Seçenekler", tip: "secenekler", zorunlu: true, varsayilan: ["Evet", "Hayır"] }, ATANAN, SURE], alanlar: [a("cevap", "Cevap", "metin", "Evet"), a("yanitlayan", "Yanıtlayan", "metin", "Kullanıcı A"), a("yanitNotu", "Yanıt notu", "metin", "")] },
  // ---- Eylem ----
  eylem("uyari", "Uyarı göster", "sistem", "Onay kutusuna bilgi düşer; akış beklemez", "bilgi", [], [{ ad: "metin", etiket: "Uyarı", tip: "metin", zorunlu: true }, { ad: "aciklama", etiket: "Ayrıntı", tip: "uzun" }]),
  eylem("gorev", "Görev aç", "calisma", "Çalışma alanının görev panosuna yazar", "secilir", ["calisma.oku"], [
    { ad: "metin", etiket: "Görev", tip: "metin", zorunlu: true }, { ad: "aciklama", etiket: "Ayrıntı", tip: "uzun" }, { ad: "alanId", etiket: "Çalışma alanı", tip: "calismaAlani", ipucu: "Boşsa kişisel alan" },
    { ad: "gorevli", etiket: "Kime", tip: "kullanici", ipucu: "Boşsa onaylayan, onaysızsa akışın sahibi; kişi çalışma alanında olmalı" }, { ad: "gun", etiket: "Son tarih: kaç gün sonra", tip: "sayi", varsayilan: 0, ipucu: "Olayın tarihinden sayılır" }]),
  eylem("takvim", "Takvime ekle", "takvim", "Ofis takvimine tüm gün etkinlik yazar", "secilir", ["takvim.yaz"], [
    { ad: "metin", etiket: "Başlık", tip: "metin", zorunlu: true }, { ad: "aciklama", etiket: "Açıklama", tip: "uzun" }, { ad: "tarih", etiket: "Tarih alanı", tip: "alan", alanTipi: ["tarih"], ipucu: "Boşsa bugün" }, { ad: "gun", etiket: "Kaç gün sonrası", tip: "sayi", varsayilan: 0 }]),
  eylem("ileti", "Kanala yaz", "calisma", "Çalışma alanı kanalına ileti gönderir", "secilir", ["calisma.oku"], [{ ad: "kanalId", etiket: "Kanal", tip: "kanal", zorunlu: true }, { ad: "metin", etiket: "İleti", tip: "uzun", zorunlu: true }]),
  eylem("not", "Not yaz", "calisma", "Çalışma alanına not kaydeder", "secilir", ["calisma.oku"], [{ ad: "alanId", etiket: "Çalışma alanı", tip: "calismaAlani", ipucu: "Boşsa kişisel alan" }, { ad: "metin", etiket: "Başlık", tip: "metin", zorunlu: true }, { ad: "aciklama", etiket: "Not", tip: "uzun", zorunlu: true }]),
  eylem("belge", "Belge üret", "belge", "Word şablonundan belge üretip özlük dosyasına ekler", "secilir", ["personel.oku", "personel.yaz", "alan.tc", "alan.ucret", "alan.iban"], [{ ad: "sablonId", etiket: "Şablon", tip: "sablon", zorunlu: true }], true),
  eylem("eposta", "E-posta", "sistem", "Onaylanınca bağlı Gmail hesabından gönderilir ya da taslak açılır", "daima", [], [
    { ad: "kime", etiket: "Kime", tip: "secim", varsayilan: "personel", secenekler: [s("personel", "Kayıttaki personel"), s("adres", "Belirli adres")] }, { ad: "adres", etiket: "Adres", tip: "metin", goster: { ad: "kime", esit: ["adres"] } },
    { ad: "metin", etiket: "Konu", tip: "metin", zorunlu: true }, { ad: "aciklama", etiket: "İleti", tip: "uzun", zorunlu: true },
    { ad: "yol", etiket: "Nasıl", tip: "secim", varsayilan: "taslak", secenekler: [s("taslak", "Posta programında taslak aç"), s("gmail", "Bağlı Gmail'den gönder")] },
    { ad: "raporId", etiket: "Görsel rapor eki", tip: "metin", ipucu: "Önceki grafik adımından gelen {raporId}", goster: { ad: "yol", esit: ["gmail"] } }]),
  eylem("odeme", "Ödeme planına ekle", "finans", "Finans > Ödeme Planı'na 'Diğer' türünde kayıt yazar", "daima", [], [
    { ad: "metin", etiket: "Ödeme başlığı", tip: "metin", zorunlu: true }, { ad: "aciklama", etiket: "Açıklama", tip: "uzun" }, { ad: "tutar", etiket: "Tutar alanı", tip: "alan", alanTipi: ["para", "sayi"], zorunlu: true }, { ad: "gun", etiket: "Vade: kaç gün sonra", tip: "sayi", varsayilan: 0 }]),
  eylem("izinKaydi", "İzin kaydı öner", "izin", "Onaylanınca İzin & Avans'a izin yazar", "daima", [], [
    { ad: "tur", etiket: "Tür", tip: "secim", varsayilan: "RAPOR", secenekler: ["YILLIK", "ALACAK", "MAZERET", "RAPOR", "ÜCRETSİZ", "DEVAMSIZLIK"].map((x) => s(x, x)) },
    { ad: "baslangic", etiket: "Başlangıç alanı", tip: "alan", alanTipi: ["tarih"], zorunlu: true }, { ad: "bitis", etiket: "Bitiş alanı", tip: "alan", alanTipi: ["tarih"], zorunlu: true }, { ad: "aciklama", etiket: "Açıklama", tip: "metin" }], true),
  eylem("avansKaydi", "Avans kaydı öner", "izin", "Onaylanınca İzin & Avans'a avans yazar", "daima", [], [
    { ad: "tutar", etiket: "Tutar alanı", tip: "alan", alanTipi: ["para", "sayi"], zorunlu: true }, DONEM_AYARI, { ad: "aciklama", etiket: "Açıklama", tip: "metin" }], true),
  eylem("bordroKalemi", "Bordroya tutar öner", "bordro", "Onaylanınca Aylık Bordro > Modül önerileri'ne düşer; bordroya oradan ayrıca onaylanır", "daima", [], [
    { ad: "kalem", etiket: "Bordro kalemi", tip: "metin", zorunlu: true, ipucu: "Bordrodaki ödeme adıyla aynı yazın" }, { ad: "tutar", etiket: "Net tutar alanı", tip: "alan", alanTipi: ["para", "sayi"], zorunlu: true }, DONEM_AYARI], true),
];
const BUL = new Map(DUGUMLER.map((d) => [d.kod, d]));
export const dugumTanimi = (kod: unknown): DugumTanimi | undefined => BUL.get(String(kod));
