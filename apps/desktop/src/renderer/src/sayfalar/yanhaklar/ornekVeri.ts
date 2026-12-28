/** Yan Haklar ve Ücretlendirme önizlemelerinin örnek verisi (uydurmadır). Klasik sayfa ile terminal ekranı aynı kaynağı gösterir. */
import type { RozetTon } from "./YanHaklarOrtak";

export interface OrnekKpi { etiket: string; deger: string; alt: string; ton?: "uyari" | "tehlike" | "yesil" }

export const YOL_SATIRLARI = [
  { sicil: "1001", ad: "Örnek Personel 1", firma: "FIRM_A", lokasyon: "KT10 Ankara Ankamall", yontem: "Ulaşım Kartı / Abonman", model: "Fiili gün × 110 ₺", gun: 26, tutar: "2.860,00", istisna: "Tamamı istisna", ton: "yesil" as RozetTon },
  { sicil: "1004", ad: "Örnek Personel 4", firma: "FIRM_A", lokasyon: "MRKZ Merkez Ofis", yontem: "Servis (Hariç)", model: "—", gun: 22, tutar: "0,00", istisna: "Şirket servisi", ton: "notr" as RozetTon },
  { sicil: "1012", ad: "Örnek Personel 12", firma: "FIRM_B", lokasyon: "KT20 Ankara Metromall", yontem: "Nakit (Bordro)", model: "Sabit aylık", gun: 30, tutar: "3.200,00", istisna: "Bordroya aktarılacak", ton: "uyari" as RozetTon },
  { sicil: "1018", ad: "Örnek Personel 18", firma: "FIRM_C", lokasyon: "KT106 İst.Avr. Axis", yontem: "İstanbulkart", model: "Sabit abonman", gun: 22, tutar: "2.748,00", istisna: "Tamamı istisna", ton: "yesil" as RozetTon },
];

export const YAKIT_SATIRLARI = [
  { plaka: "34 ÖRN 101", ad: "Örnek Bölge Müdürü 1", firma: "FIRM_C", saglayici: "Shell TTS", limit: "18.000,00", harcama: "15.420,00", fark: "−2.580,00", durum: "Limit içi", ton: "yesil" as RozetTon },
  { plaka: "06 ÖRN 204", ad: "Örnek Bölge Müdürü 2", firma: "FIRM_A", saglayici: "Opet Otobil", limit: "15.000,00", harcama: "17.850,00", fark: "+2.850,00", durum: "Limit aşımı — Onay bekliyor", ton: "tehlike" as RozetTon },
  { plaka: "34 ÖRN 309", ad: "Örnek Depo Sorumlusu", firma: "FIRM_B", saglayici: "Shell TTS", limit: "12.000,00", harcama: "11.100,00", fark: "−900,00", durum: "Limit içi", ton: "yesil" as RozetTon },
  { plaka: "16 ÖRN 412", ad: "Örnek Eski Personel", firma: "FIRM_A", saglayici: "Opet Otobil", limit: "0,00", harcama: "2.400,00", fark: "+2.400,00", durum: "Çıkış sonrası harcama!", ton: "tehlike" as RozetTon },
];

export const YOL_KPI: OrnekKpi[] = [
  { etiket: "Yol desteği alan", deger: "488", alt: "124 kişi şirket servisli" },
  { etiket: "Aylık toplam yol", deger: "1.294.600 ₺", alt: "Abonman + nakit" },
  { etiket: "Bordroya nakit giden", deger: "142.800 ₺", alt: "SGK/GV kurallarıyla", ton: "uyari" },
  { etiket: "İstisna kapsamında", deger: "1.151.800 ₺", alt: "Kart / abonman", ton: "yesil" },
];

export const YAKIT_KPI: OrnekKpi[] = [
  { etiket: "Aktif yakıt kartı / plaka", deger: "28", alt: "Shell TTS & Opet Otobil" },
  { etiket: "Aylık yakıt harcaması", deger: "386.400 ₺", alt: "İskonto: %4,5 (−17.388 ₺)" },
  { etiket: "Limit aşımı", deger: "3 araç", alt: "Toplam +5.250 ₺ onay bekliyor", ton: "uyari" },
  { etiket: "Çıkış sonrası harcama", deger: "1 kart", alt: "2.400 ₺ acil bloke", ton: "tehlike" },
];

export const POLICE_SATIRLARI = [
  { sicil: "1001", ad: "Örnek Personel 1", firma: "FIRM_A", plan: "TSS Geniş", kapsam: "Personel", yillik: "18.000,00", aylik: "1.500,00", calisanPay: "0,00", gvIndirim: "225,00", durum: "Aktif", ton: "yesil" as RozetTon },
  { sicil: "1006", ad: "Örnek Personel 6", firma: "FIRM_C", plan: "ÖSS Aile", kapsam: "Personel + Eş + 1 Çocuk", yillik: "64.800,00", aylik: "5.400,00", calisanPay: "1.200,00", gvIndirim: "324,00", durum: "Aktif", ton: "yesil" as RozetTon },
  { sicil: "1029", ad: "Örnek Personel 29", firma: "FIRM_B", plan: "TSS Standart", kapsam: "Personel", yillik: "14.400,00", aylik: "1.200,00", calisanPay: "0,00", gvIndirim: "180,00", durum: "Kıdem tamamlandı — Zeyil", ton: "bilgi" as RozetTon },
  { sicil: "1007", ad: "Örnek Personel 7", firma: "FIRM_A", plan: "TSS Geniş", kapsam: "Personel", yillik: "18.000,00", aylik: "1.500,00", calisanPay: "0,00", gvIndirim: "0,00", durum: "Çıkış — İade takibi", ton: "tehlike" as RozetTon },
];

export const ZEYIL_SATIRLARI = [
  { tarih: "18.11.2026", tur: "Giriş Zeyili", ad: "Örnek Personel 29", firma: "FIRM_B", neden: "6 ay kıdem şartı doldu", iadeEk: "+1.200,00 / ay", durum: "Sigortacıya bildirildi", ton: "bilgi" as RozetTon },
  { tarih: "14.11.2026", tur: "Çıkış İptal", ad: "Örnek Personel 7", firma: "FIRM_A", neden: "İşten çıkış (kod 04)", iadeEk: "−2.250,00 iade", durum: "Prim iadesi bekleniyor", ton: "tehlike" as RozetTon },
  { tarih: "02.11.2026", tur: "Aile Ferdi", ad: "Örnek Personel 6", firma: "FIRM_C", neden: "Yeni doğan bebek ekleme", iadeEk: "+950,00 / ay", durum: "Tamamlandı", ton: "yesil" as RozetTon },
];

export const SAGLIK_KPI: OrnekKpi[] = [
  { etiket: "Sigortalı personel", deger: "214", alt: "Kıdem şartı: ≥ 6 ay (örnek)" },
  { etiket: "Aylık poliçe amortismanı", deger: "368.500 ₺", alt: "Yıllık toplam: 4.422.000 ₺" },
  { etiket: "Beklenen prim iadesi", deger: "11.400 ₺", alt: "4 çıkış iptal zeyili", ton: "uyari" },
  { etiket: "Çıkış iptal uyarısı", deger: "1 kişi", alt: "Poliçede hâlâ aktif görünüyor", ton: "tehlike" },
];

export const KAMPANYALAR = [
  { ad: "Yılbaşı Hediye Çeki 2026", tarih: "Aralık 2026", kapsanan: "734 aktif", birim: "2.500 ₺ / kişi", toplam: "1.835.000 ₺", durum: "Planlandı", ton: "bilgi" as RozetTon },
  { ad: "Kurban Bayramı Paketi", tarih: "Haziran 2026", kapsanan: "702 aktif", birim: "2.000 ₺ / kişi", toplam: "1.404.000 ₺", durum: "Dağıtıldı", ton: "yesil" as RozetTon },
  { ad: "Ramazan Erzak Çeki", tarih: "Mart 2026", kapsanan: "688 aktif", birim: "1.500 ₺ / kişi", toplam: "1.032.000 ₺", durum: "Dağıtıldı", ton: "yesil" as RozetTon },
];

export const GIYIM_HAKLARI = [
  { sicil: "1001", ad: "Örnek Personel 1", lokasyon: "KT10 Ankara Ankamall", donem: "2026 Kış", hak: "6.000,00", kullanilan: "4.200,00", kalan: "1.800,00", durum: "Kullanımda", ton: "yesil" as RozetTon },
  { sicil: "1006", ad: "Örnek Personel 6", lokasyon: "KT106 İst.Avr. Axis", donem: "2026 Kış", hak: "9.000,00", kullanilan: "9.000,00", kalan: "0,00", durum: "Tamamlandı", ton: "notr" as RozetTon },
  { sicil: "1007", ad: "Örnek Personel 7", lokasyon: "KT12 Bursa Korupark", donem: "2026 Kış", hak: "6.000,00", kullanilan: "5.800,00", kalan: "200,00", durum: "Çıkış — Kapalı", ton: "tehlike" as RozetTon },
];

export const OZEL_GUNLER = [
  { tarih: "10.11.2026", tur: "Doğum Yardımı", ad: "Örnek Personel 31", tutar: "5.000,00", vergi: "Brütleştirilmiş (Bordro)", durum: "Ödendi", ton: "yesil" as RozetTon },
  { tarih: "04.11.2026", tur: "Evlilik Desteği", ad: "Örnek Personel 42", tutar: "7.500,00", vergi: "Brütleştirilmiş (Bordro)", durum: "Onaylandı", ton: "bilgi" as RozetTon },
  { tarih: "01.11.2026", tur: "5. Yıl Kıdem Ödülü", ad: "Örnek Personel 15", tutar: "10.000,00", vergi: "Altın / Hediye Çeki", durum: "Teslim bekleniyor", ton: "uyari" as RozetTon },
];

export const HEDIYE_KPI: OrnekKpi[] = [
  { etiket: "Yıllık hediye çeki", deger: "4.271.000 ₺", alt: "3 kampanya (2 dağıtıldı, 1 planlı)" },
  { etiket: "Giyim / alışveriş kullanımı", deger: "%74", alt: "2026 Kış sezonu aktif", ton: "yesil" },
  { etiket: "Özel gün desteği (ay)", deger: "22.500 ₺", alt: "3 kayıt" },
  { etiket: "Teslim tutanağı bekleyen", deger: "18 kişi", alt: "İmza / SMS onayı eksik", ton: "uyari" },
];

export const ARAC_SATIRLARI = [
  { plaka: "34 ÖRN 101", model: "Binek SUV (Kiralık)", ad: "Örnek Bölge Müdürü 1", firma: "FIRM_C", kira: "38.500,00", hgs: "2.450,00", ceza: "0,00", durum: "Aktif zimmet", ton: "yesil" as RozetTon },
  { plaka: "06 ÖRN 204", model: "Binek Sedan (Kiralık)", ad: "Örnek Bölge Müdürü 2", firma: "FIRM_A", kira: "31.000,00", hgs: "1.890,00", ceza: "1.507,00", durum: "Trafik cezası yansıtılacak", ton: "uyari" as RozetTon },
  { plaka: "34 ÖRN 309", model: "Ticari Panelvan (Özmal)", ad: "Örnek Depo Sorumlusu", firma: "FIRM_B", kira: "0,00", hgs: "3.120,00", ceza: "0,00", durum: "Aktif zimmet", ton: "yesil" as RozetTon },
];

export const GSM_SATIRLARI = [
  { hat: "0530 000 00 01", ad: "Örnek Personel 6", firma: "FIRM_C", operator: "Operatör A", limit: "650,00", fatura: "620,00", fark: "—", durum: "Limit içi", ton: "yesil" as RozetTon },
  { hat: "0530 000 00 02", ad: "Örnek Personel 24", firma: "FIRM_A", operator: "Operatör A", limit: "500,00", fatura: "1.140,00", fark: "+640,00", durum: "Aşım — Bordro kesintisi", ton: "uyari" as RozetTon },
  { hat: "0530 000 00 03", ad: "Örnek Eski Personel", firma: "FIRM_B", operator: "Operatör B", limit: "500,00", fatura: "540,00", fark: "+540,00", durum: "Çıkış sonrası aktif!", ton: "tehlike" as RozetTon },
];

export const LOJMAN_SATIRLARI = [
  { ad: "Örnek Bölge Müdürü 3", lokasyon: "KT46 İskenderun", firma: "FIRM_A", sozlesme: "01.05.2026 – 30.04.2027", tutar: "18.000,00", bordro: "KIRA YARDIMI (Brüt)", durum: "Aktif", ton: "yesil" as RozetTon },
  { ad: "Örnek Mağaza Müdürü 9", lokasyon: "KT77 Bodrum", firma: "FIRM_B", sozlesme: "01.06.2026 – 31.10.2026", tutar: "22.000,00", bordro: "Dönemsel Lojman", durum: "Süre doldu", ton: "uyari" as RozetTon },
];

export const ARAC_KPI: OrnekKpi[] = [
  { etiket: "Araç kiralama + HGS/OGS", deger: "642.460 ₺", alt: "28 araç (22 kiralık, 6 özmal)" },
  { etiket: "Kurumsal GSM toplam", deger: "94.200 ₺", alt: "118 aktif hat" },
  { etiket: "GSM / ceza yansıtma", deger: "2.147 ₺", alt: "Bordro kesinti önerisi", ton: "uyari" },
  { etiket: "Çıkış sonrası açık hat", deger: "2 hat", alt: "Devir / iptal bekliyor", ton: "tehlike" },
];

export const KONSOLIDE_SATIRLARI = [
  { tur: "MULTİNET / YEMEK", magaza: "3.920.000", merkez: "18.000", depo: "12.000", bolge: "223.318", toplam: "4.173.318", iskonto: "265.734" },
  { tur: "YOL & ULAŞIM", magaza: "1.084.000", merkez: "0", depo: "162.000", bolge: "48.600", toplam: "1.294.600", iskonto: "0" },
  { tur: "YAKIT KARTI", magaza: "0", merkez: "72.000", depo: "44.000", bolge: "253.012", toplam: "369.012", iskonto: "17.388" },
  { tur: "ÖZEL SAĞLIK / TSS", magaza: "163.500", merkez: "88.000", depo: "46.800", bolge: "65.700", toplam: "364.000", iskonto: "4.500" },
  { tur: "ARAÇ & HGS/OGS", magaza: "0", merkez: "148.000", depo: "92.000", bolge: "402.460", toplam: "642.460", iskonto: "0" },
  { tur: "GSM & LOJMAN", magaza: "68.200", merkez: "24.000", depo: "14.000", bolge: "28.000", toplam: "134.200", iskonto: "0" },
];

export const KACAK_UYARILARI = [
  { ad: "Örnek Personel 7", cikis: "14.11.2026", kalem: "Multinet kartı + TSS poliçesi", tahmini: "5.950,00 ₺" },
  { ad: "Örnek Eski Personel 14", cikis: "28.10.2026", kalem: "Opet yakıt kartı (16 ÖRN 412)", tahmini: "2.400,00 ₺" },
  { ad: "Örnek Eski Personel 22", cikis: "05.11.2026", kalem: "Kurumsal GSM hattı (0530 000 00 03)", tahmini: "540,00 ₺" },
];

export const OZET_KPI: OrnekKpi[] = [
  { etiket: "Brüt yan hak maliyeti", deger: "7.265.212 ₺", alt: "Tüm firmalar · Kasım 2026" },
  { etiket: "Toplam iskonto / iade", deger: "−287.622 ₺", alt: "Multinet + Yakıt + TSS", ton: "yesil" },
  { etiket: "Net yan hak maliyeti", deger: "6.977.590 ₺", alt: "Kişi başı ort. 9.506 ₺" },
  { etiket: "Bordroya gidecek kalem", deger: "164.360 ₺", alt: "İstisna aşımı + nakit yol + kesinti", ton: "uyari" },
  { etiket: "Açık kaçak uyarısı", deger: "3 kişi / 8.890 ₺", alt: "Çıkışı girilmiş ama aktif hak", ton: "tehlike" },
];

export const PROFIL_MATRISI = [
  { profil: "Satış Danışmanı / Kasiyer", multinet: "423 ₺ / gün", yol: "Abonman", tss: "6 ay+", giyim: "6.000 ₺ / sezon", arac: "—", gsm: "—" },
  { profil: "Mağaza Müdürü / Yardımcısı", multinet: "423 ₺ / gün", yol: "Abonman", tss: "İşe girişte", giyim: "9.000 ₺ / sezon", arac: "—", gsm: "500 ₺" },
  { profil: "Bölge Müdürü", multinet: "AÇIK", yol: "Yakıt kartı", tss: "Aile dahil", giyim: "9.000 ₺ / sezon", arac: "Kiralık + HGS", gsm: "650 ₺" },
  { profil: "Merkez Ofis", multinet: "Net 10.000 ₺", yol: "Servis", tss: "6 ay+", giyim: "4.000 ₺ / sezon", arac: "Kademe bazlı", gsm: "500 ₺" },
  { profil: "Depo / Lojistik", multinet: "Net 10.000 ₺", yol: "Servis", tss: "6 ay+", giyim: "İş kıyafeti", arac: "Ortak filo", gsm: "—" },
];

export const KARARLAR: { ad: string; kapsam: string; yontem: string; yururluk: string; kisi: number; durum: string; ton: RozetTon }[] = [
  { ad: "Ocak 2027 asgari ücret uyumu", kapsam: "Tüm firmalar · ASGARİ tipi", yontem: "Asgari ücret", yururluk: "01.01.2027", kisi: 148, durum: "Taslak", ton: "notr" },
  { ad: "Mağaza yıllık zam", kapsam: "Örnek Firma A.Ş. · Mağaza grubu", yontem: "Yüzde %20", yururluk: "01.02.2027", kisi: 62, durum: "Öneri", ton: "uyari" },
  { ad: "Depo kademe taşıma", kapsam: "Örnek Firma A.Ş. · Depo", yontem: "Skala kademesi", yururluk: "01.12.2026", kisi: 14, durum: "Onaylı", ton: "bilgi" },
  { ad: "Yönetici sabit zam", kapsam: "Seçili liste (5 kişi)", yontem: "Sabit +5.000,00 ₺", yururluk: "01.11.2026", kisi: 5, durum: "Uygulandı", ton: "yesil" },
  { ad: "Merkez ofis zam (iptal)", kapsam: "Örnek Firma A.Ş. · Merkez", yontem: "Yüzde %10", yururluk: "01.10.2026", kisi: 21, durum: "İptal", ton: "tehlike" },
];

export const ZAM = [
  { ad: "Personel A", grup: "Mağaza", sekli: "Net · Aylık", eski: 2_800_000, uyari: "" },
  { ad: "Personel B", grup: "Mağaza", sekli: "Net · Aylık", eski: 2_950_000, uyari: "" },
  { ad: "Personel C", grup: "Depo", sekli: "Brüt · Aylık", eski: 3_303_000, uyari: "Asgari ücret tipi: tutar parametreden gelir" },
  { ad: "Personel D", grup: "Merkez", sekli: "Net · Günlük", eski: 110_000, uyari: "Günlük tutar güncellenir" },
  { ad: "Personel E", grup: "Mağaza", sekli: "Net · Aylık", eski: 3_100_000, uyari: "Kilitli aya dokunmuyor: fark önerisi" },
];

export const ORAN = 0.2;

export const SKALA = [
  { grup: "Mağaza Satış Danışmanı", k: [3_303_000, 3_500_000, 3_800_000, 4_200_000] },
  { grup: "Mağaza Sorumlusu", k: [4_200_000, 4_600_000, 5_000_000, 5_500_000] },
  { grup: "Depo Personeli", k: [3_303_000, 3_450_000, 3_700_000, 4_000_000] },
  { grup: "Merkez Ofis", k: [4_500_000, 5_200_000, 6_000_000, 7_000_000] },
];

export const CIZELGE = [
  { bas: "01.01.2025", bit: "31.12.2025", ucret: 2_000_000, kaynak: "Aktarım", ton: "notr" as RozetTon },
  { bas: "01.01.2026", bit: "31.10.2026", ucret: 2_500_000, kaynak: "Karar: yıllık zam", ton: "bilgi" as RozetTon },
  { bas: "01.11.2026", bit: "—", ucret: 3_000_000, kaynak: "Karar: sabit zam", ton: "yesil" as RozetTon },
  { bas: "01.02.2027", bit: "—", ucret: 3_600_000, kaynak: "Planlı (öneri)", ton: "uyari" as RozetTon },
];

export const ASGARI = 3_303_000;

export const UYUM = [
  { ad: "Personel F", firma: "Örnek Firma A.Ş.", tipi: "ASGARİ", mevcut: 2_850_000 },
  { ad: "Personel G", firma: "Örnek Firma A.Ş.", tipi: "ASGARİ", mevcut: 2_850_000 },
  { ad: "Personel H", firma: "Örnek Firma 2 Ltd.", tipi: "DİĞER", mevcut: 3_100_000 },
];

export const MALIYET = [
  { birim: "Mağaza", kisi: 62, aylik: 4_650_000, yillik: 55_800_000 },
  { birim: "Depo", kisi: 14, aylik: 980_000, yillik: 11_760_000 },
  { birim: "Merkez", kisi: 21, aylik: 2_100_000, yillik: 25_200_000 },
];

export const UCRET_KPI: OrnekKpi[] = [
  { etiket: "Açık karar", deger: "2", alt: "Taslak + öneri", ton: "uyari" },
  { etiket: "Onay bekleyen", deger: "1", alt: "62 kişi", ton: "uyari" },
  { etiket: "Bu ay uygulanan", deger: "1", alt: "5 kişi", ton: "yesil" },
  { etiket: "Asgari uyum uyarısı", deger: "3", alt: "Ocak 2027 sonrası", ton: "tehlike" },
];

export const SAGLIK_MALIYET = [
  { firma: "FIRM_A", birim: "MAĞAZA", kisi: 112, pay: "168.000,00", iade: "−4.500,00", net: "163.500,00" },
  { firma: "FIRM_A", birim: "MERKEZ", kisi: 44, pay: "88.000,00", iade: "0,00", net: "88.000,00" },
  { firma: "FIRM_B", birim: "DEPO", kisi: 36, pay: "46.800,00", iade: "0,00", net: "46.800,00" },
  { firma: "FIRM_C", birim: "BÖLGE", kisi: 22, pay: "65.700,00", iade: "0,00", net: "65.700,00" },
];

export const BORDRO_AKTARIM = [
  { ad: "Yemek istisna aşımı", tutar: "+21.560 ₺" },
  { ad: "Nakit yol desteği", tutar: "+142.800 ₺" },
  { ad: "GSM / ceza kesintisi", tutar: "−2.147 ₺" },
];

/** Klasik Hak Kuralları kartlarının içeriği: [kart, konu, değer]. */
export const HAK_KURALLARI: [string, string, string][] = [
  ["Multinet Tarifesi", "Mağaza yemek", "423,00 ₺ × fiili gün"],
  ["Multinet Tarifesi", "Merkez / Depo yemek", "Net 10.000,00 ₺"],
  ["Multinet Tarifesi", "Yol (İstanbul)", "139 ₺ / gün, üst 3.628 ₺"],
  ["Multinet Tarifesi", "Yol (Ankara, İzmir)", "35 ₺ / gün, üst 900 ₺"],
  ["Multinet Tarifesi", "Yol (Bursa)", "39 ₺ / gün, üst 1.000 ₺"],
  ["Yükleme Kuralları", "Esas", "Puantaj, SGK'lı firma"],
  ["Yükleme Kuralları", "Ödeme dönemi", "Seçilen puantaj ayı"],
  ["Yükleme Kuralları", "Ödeme onayı", "Puantaj ayı bittikten sonra"],
  ["Yükleme Kuralları", "Merkez/Depo hak ediş", "Takvim günü"],
  ["Yükleme Kuralları", "Bordro / istisna kontrolü", "Yok"],
  ["Yükleme Kuralları", "Kart no / yemekhane", "Yok (ilk sürüm)"],
  ["Otomatik İşlem Tetikleyicileri", "İşe giriş", "Yükleme listesine girer"],
  ["Otomatik İşlem Tetikleyicileri", "6. ay kıdem", "TSS zeyil uyarısı"],
  ["Otomatik İşlem Tetikleyicileri", "İşten çıkış (Merkez/Depo)", "Ayrılış uzlaştırma önerisi"],
];
