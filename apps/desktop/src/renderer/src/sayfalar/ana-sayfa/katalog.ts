/** 40 Widget'lı Ana Sayfa Kataloğu + 6 Rol Profili. Her izin anahtarı sunucu kataloğuyla uyumludur. */
import {
  Activity, AlertTriangle, BarChart3, Award, Briefcase, Building2, Calculator,
  CalendarCheck, CalendarClock, CalendarDays, CheckSquare, Clock, FileCheck2,
  FileSignature, FileSpreadsheet, FileText, Flame, Gift, Grid3x3, Handshake,
  HeartPulse, History, Layers, LayoutGrid, Lock, PieChart, Radar, Scale,
  Server, ShieldCheck, Sparkles, StickyNote, Store, TrendingUp, Trophy,
  UserCheck, UserPlus, Users, Wallet, Zap,
} from "lucide-react";
import type { AnaWidgetOgesi } from "../../../../shared/api";
import { yeniTasarim } from "../../../../shared/widget-tasarim";
import { islemIzni } from "../../lib/alan-izin";
import type { RolProfili, WidgetId, WidgetKategorisi, WidgetTanimi } from "./tipler";

export const WIDGET_KATEGORILERI: readonly ("Tümü" | WidgetKategorisi)[] = [
  "Tümü",
  "Özet & KPI",
  "Onay & Risk",
  "Bordro & Finans",
  "Mağaza & Op.",
  "İK & Hukuk",
  "Yan Hak & Kariyer",
  "Ofis, AI & Sistem",
];

export const KISAYOL_SECENEKLERI = [
  { id: "puantaj", ad: "Puantaj Tablosu", izin: "puantaj.oku" },
  { id: "bordro", ad: "Aylık Bordro", izin: "bordro.oku" },
  { id: "personel", ad: "Personel Listesi", izin: "personel.oku" },
  { id: "normKadro", ad: "Norm Kadro", izin: "puantaj.oku" },
  { id: "mesai", ad: "Mesai Hesabı", izin: "mesai.oku" },
  { id: "prim", ad: "Prim / İkramiye", izin: "prim.oku" },
  { id: "izin", ad: "İzin & Avans", izin: "izin.oku" },
  { id: "beyanname", ad: "Beyannameler", izin: "beyanname.oku" },
  { id: "rapor", ad: "Rapor Merkezi", izin: "rapor.oku" },
  { id: "yhMultinet", ad: "Multinet / Yemek", izin: "multinet.oku" },
] as const;

const ESKI_KATALOG: readonly WidgetTanimi[] = [
  // ── Özet & KPI (4) ───────────────────────────────────────────────────────
  {
    id: "kpi-personel", ad: "Aktif Personel / Puantaj", kat: "Özet & KPI", ikon: Users,
    aciklama: "Ayda çalışan personel sayısı, puantaj doluluk çubuğu veya izin/avans sayacı.",
    izinler: ["firma.oku"], veriAnahtarlari: [],
    boyutlar: [[3, 1], [4, 1], [6, 1]], varsayilan: [3, 1],
    varsayilanAyar: { baslik: "Aktif Personel", metrik: "puantaj" },
  },
  {
    id: "kpi-maliyet", ad: "Net Ödenecek & Brüt", kat: "Özet & KPI", ikon: Wallet,
    aciklama: "Seçili dönem toplam net ödenecek veya brüt bordro özeti.",
    izinler: ["bordro.oku", "alan.ucret"], veriAnahtarlari: [],
    boyutlar: [[3, 1], [4, 1], [6, 1]], varsayilan: [3, 1],
    varsayilanAyar: { baslik: "Net Ödenecek", gosterim: "net" },
  },
  {
    id: "kpi-kilit", ad: "Bordro Kilit İlerlemesi", kat: "Özet & KPI", ikon: Lock,
    aciklama: "Kilitlenen firmaları halka göstergesiyle özetler.",
    izinler: ["firma.oku"], veriAnahtarlari: [],
    boyutlar: [[3, 1], [4, 1]], varsayilan: [3, 1],
    varsayilanAyar: { baslik: "Kilitlenen Firma" },
  },
  {
    id: "kpi-devir", ad: "Giriş / Çıkış & Devir", kat: "Özet & KPI", ikon: UserPlus,
    aciklama: "Aylık işe giriş, işten çıkış ve net kadro değişim özeti.",
    izinler: ["firma.oku"], veriAnahtarlari: [],
    boyutlar: [[3, 1], [4, 1]], varsayilan: [3, 1],
    varsayilanAyar: { baslik: "Giriş / Çıkış" },
  },

  // ── Onay & Risk (5) ──────────────────────────────────────────────────────
  {
    id: "onay-kuyrugu", ad: "Onay Kuyruğu", kat: "Onay & Risk", ikon: CheckSquare,
    aciklama: "Bekleyen kadro, mesai, prim, yan hak ve otomasyon önerilerini sekmeli listeler.",
    izinler: ["bordro.oku"], veriAnahtarlari: ["onayKuyrugu"],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Onay Kuyruğu" },
  },
  {
    id: "dikkat-radari", ad: "Risk & Dikkat Radarı", kat: "Onay & Risk", ikon: AlertTriangle,
    aciklama: "IBAN eksik, 270s mesai riski, eksik evrak, SGK PDF ve eksik gün uyarıları.",
    izinler: ["firma.oku"], veriAnahtarlari: ["riskEk"],
    boyutlar: [[4, 2], [6, 2], [4, 3]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Dikkat İsteyenler", turler: ["iban", "kadro", "mesai", "evrak", "sgk", "eksik", "izin", "cikis"] },
  },
  {
    id: "deneme-suresi", ad: "Deneme Süresi Takibi", kat: "Onay & Risk", ikon: Clock,
    aciklama: "Yaklaşan 60 günlük deneme süreleri ve belirli süreli sözleşmeler.",
    izinler: ["personel.oku"], veriAnahtarlari: ["denemeSuresi"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Deneme & Sözleşme", limit: 6 },
  },
  {
    id: "aydan-aya-fark", ad: "Aydan Aya Bordro Farkı", kat: "Onay & Risk", ikon: TrendingUp, yeni: true,
    aciklama: "Geçen aydan bu aya şelale (waterfall) fark köprüsü: giriş, çıkış ve diğer farklar.",
    izinler: ["bordro.oku", "alan.ucret"], veriAnahtarlari: ["aydanAyaFark"],
    boyutlar: [[6, 2], [8, 2], [12, 2]], varsayilan: [6, 2],
    varsayilanAyar: { baslik: "Aydan Aya Bordro Farkı", mod: "brut" },
  },
  {
    id: "eksik-evrak", ad: "Özlük Evrak Tamlık Skoru", kat: "Onay & Risk", ikon: FileCheck2, yeni: true,
    aciklama: "Yarım daire tamlık göstergesi ve belge türüne göre eksik evrak listesi.",
    izinler: ["personel.oku"], veriAnahtarlari: ["eksikEvrak"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Özlük Evrak Tamlığı", tur: "Tümü" },
  },

  // ── Bordro & Finans (8) ──────────────────────────────────────────────────
  {
    id: "aylik-akis", ad: "Aylık Bordro Akışı", kat: "Bordro & Finans", ikon: CalendarCheck,
    aciklama: "5 adımlı aylık süreç takibi (İzin → Puantaj → Kontrol → Çıktı → Beyanname).",
    izinler: ["firma.oku"], veriAnahtarlari: [],
    boyutlar: [[6, 1], [8, 1], [12, 1], [8, 2]], varsayilan: [8, 1],
    varsayilanAyar: { baslik: "Aylık Bordro Akışı" },
  },
  {
    id: "trend-grafik", ad: "Çok Aylı Trend Grafiği", kat: "Bordro & Finans", ikon: BarChart3,
    aciklama: "AG Charts etkileşimli sütun grafiği (3/6/12 ay · Brüt/Net, Maliyet, Personel).",
    izinler: ["firma.oku"], veriAnahtarlari: ["trendUzun"],
    boyutlar: [[6, 2], [8, 2], [12, 2], [8, 3]], varsayilan: [8, 2],
    varsayilanAyar: { baslik: "Trend Grafiği", aySayisi: 6, mod: "tutar" },
  },
  {
    id: "hizli-hesap", ad: "Gömülü Hızlı Hesap", kat: "Bordro & Finans", ikon: Calculator,
    aciklama: "Gerçek TS bordro motoruyla kart içinde tekil Net → Brüt hesaplama.",
    izinler: ["bordro.oku", "alan.ucret", "motor.hesapla"], veriAnahtarlari: [],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Hızlı Hesap (Motor)" },
  },
  {
    id: "odeme-takvimi", ad: "Ödeme & Nakit Takvimi", kat: "Bordro & Finans", ikon: FileSpreadsheet,
    aciklama: "Maaş, SGK, muhtasar, icra ve tazminat ödemelerinde ödenen/kalan çubukları.",
    izinler: ["finans.oku", "alan.ucret"], veriAnahtarlari: ["odemeTakvimi"],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Ödeme & Nakit Takvimi" },
  },
  {
    id: "tesvik-kazanci", ad: "SGK Teşvik Kazancı", kat: "Bordro & Finans", ikon: PieChart, yeni: true,
    aciklama: "Kanun numarasına göre SGK işveren teşvik kazançları (ay / yıl toplamı).",
    izinler: ["bordro.oku", "alan.ucret"], veriAnahtarlari: ["tesvik"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "SGK Teşvik Kazancı", donem: "ay" },
  },
  {
    id: "magaza-reel-maliyet", ad: "Mağaza Maliyet / Ciro %", kat: "Bordro & Finans", ikon: Store, yeni: true,
    aciklama: "Hedef referans çizgili mağaza personel maliyeti / ciro kıyas çubukları.",
    izinler: ["muhasebe.oku", "bordro.oku", "alan.ucret"], veriAnahtarlari: ["magazaReel"],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [6, 2],
    varsayilanAyar: { baslik: "Mağaza Maliyet / Ciro %", hedef: 12, filtre: "Tümü" },
  },
  {
    id: "kidem-yuku", ad: "Kıdem & İzin Karşılık Yükü", kat: "Bordro & Finans", ikon: Layers, yeni: true,
    aciklama: "Toplam kıdem karşılığı, izin devir günü ve kıdem dilimi dağılımı.",
    izinler: ["personel.oku"], veriAnahtarlari: ["kidemYuku"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Kıdem & İzin Yükü" },
  },
  {
    id: "beyanname-durum", ad: "Beyanname & Mutabakat Matrisi", kat: "Bordro & Finans", ikon: FileText, yeni: true,
    aciklama: "Firma başına e-Bildirge, MUHSGK, karşılaştırma ve banka hazırlık matrisi.",
    izinler: ["bordro.oku"], veriAnahtarlari: ["beyanname"],
    boyutlar: [[6, 2], [8, 2], [12, 2]], varsayilan: [6, 2],
    varsayilanAyar: { baslik: "Beyanname Matrisi" },
  },

  // ── Mağaza & Op. (6) ─────────────────────────────────────────────────────
  {
    id: "firmalar-tablo", ad: "Firmalar Genel Tablosu", kat: "Mağaza & Op.", ikon: Building2,
    aciklama: "Satıra tıklayınca tüm ana ekranı o firmaya süzen özet tablo.",
    izinler: ["firma.oku"], veriAnahtarlari: [],
    boyutlar: [[6, 2], [8, 2], [12, 2]], varsayilan: [8, 2],
    varsayilanAyar: { baslik: "Firmalar Durumu" },
  },
  {
    id: "norm-kadro", ad: "Norm Kadro Radarı", kat: "Mağaza & Op.", ikon: Radar,
    aciklama: "Eksik/fazla kadrolu mağazalar, fiili/norm çubuğu ve açık işe alım talepleri.",
    izinler: ["puantaj.oku", "lokasyon.oku"], veriAnahtarlari: ["normKadro"],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Norm Kadro Radarı", filtre: "Tümü" },
  },
  {
    id: "prim-kota", ad: "Prim & Mağaza Kota Nabzı", kat: "Mağaza & Op.", ikon: Trophy,
    aciklama: "Onaylı satış verisinden mağaza kota gerçekleşme yüzdeleri.",
    izinler: ["prim.oku", "alan.ucret"], veriAnahtarlari: ["primKota"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Prim & Kota Nabzı", sira: "yuksek" },
  },
  {
    id: "puantaj-isi-haritasi", ad: "Puantaj Isı Haritası", kat: "Mağaza & Op.", ikon: Flame, yeni: true,
    aciklama: "Ayın günlerine göre tıklanabilir yıllık izin / rapor / devamsızlık ısı haritası.",
    izinler: ["puantaj.oku", "izin.oku"], veriAnahtarlari: ["puantajIsi"],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [6, 2],
    varsayilanAyar: { baslik: "Devamsızlık Isı Haritası" },
  },
  {
    id: "sube-durumlari", ad: "Şube Bordro Durumları", kat: "Mağaza & Op.", ikon: Grid3x3, yeni: true,
    aciklama: "Süzülebilir şube kart ızgarası: puantaj ilerlemesi ve kilit durumu.",
    izinler: ["firma.oku"], veriAnahtarlari: ["subelerTumu"],
    boyutlar: [[6, 2], [8, 2], [12, 2]], varsayilan: [6, 2],
    varsayilanAyar: { baslik: "Şube Durumları", filtre: "Tümü" },
  },
  {
    id: "pdks-canli", ad: "PDKS & Kırpma Durumu", kat: "Mağaza & Op.", ikon: CalendarClock, yeni: true,
    aciklama: "Son yüklenen PDKS aktarımı, eşleşmeyen kartlar ve eksik çıkış basımları.",
    izinler: ["puantaj.oku"], veriAnahtarlari: ["pdksDurum"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "PDKS & Kırpma Durumu" },
  },

  // ── İK & Hukuk (5) ───────────────────────────────────────────────────────
  {
    id: "hareketler", ad: "Bu Ayın Hareketleri", kat: "İK & Hukuk", ikon: UserCheck,
    aciklama: "Sekmeli işe giriş, işten çıkış ve izin listesi.",
    izinler: ["personel.oku"], veriAnahtarlari: [],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Bu Ayın Hareketleri", sekme: "giris", limit: 5 },
  },
  {
    id: "hukuk-icra", ad: "Hukuk & İcra Takibi", kat: "İK & Hukuk", ikon: Scale,
    aciklama: "Açık arabuluculuk süreçleri ve aktif icra dosyası özeti.",
    izinler: ["hukuk.oku"], veriAnahtarlari: ["hukukIcra"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Hukuk & İcra" },
  },
  {
    id: "demografi-kadro", ad: "Kadro & Engelli %3 Kotası", kat: "İK & Hukuk", ikon: ShieldCheck, yeni: true,
    aciklama: "Firma başına yasal %3 engelli kotası uyum ölçeri ve sözleşme tipi dağılımı.",
    izinler: ["personel.oku"], veriAnahtarlari: ["demografi"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Kadro & %3 Kotası" },
  },
  {
    id: "taseron-mutabakat", ad: "Taşeron Mutabakat Hattı", kat: "İK & Hukuk", ikon: Handshake, yeni: true,
    aciklama: "Taşeron firma başına 3 aşamalı hat (Puantaj → Fatura → SGK).",
    izinler: ["taseron.oku"], veriAnahtarlari: ["taseron"],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [6, 2],
    varsayilanAyar: { baslik: "Taşeron Mutabakatı" },
  },
  {
    id: "kutlamalar", ad: "Doğum Günü & Kıdem", kat: "İK & Hukuk", ikon: Award, yeni: true,
    aciklama: "Bu ayki doğum günleri (izinle) ve kıdem yıldönümleri; tek tık tebrik kopyala.",
    izinler: ["personel.oku"], veriAnahtarlari: ["kutlamalar"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Doğum Günü & Kıdem", sekme: "kidem" },
  },

  // ── Yan Hak & Kariyer (3) ────────────────────────────────────────────────
  {
    id: "multinet-yanhak", ad: "Yan Haklar & Multinet", kat: "Yan Hak & Kariyer", ikon: Gift, yeni: true,
    aciklama: "Sekmeli Multinet, Yol, Özel Sağlık ve Araç/GSM özetleri.",
    izinler: ["yanhak.oku"], veriAnahtarlari: ["yanhak"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Yan Haklar & Multinet", sekme: "Multinet" },
  },
  {
    id: "ucret-bant", ad: "Ücret Bant & Sıkışma", kat: "Yan Hak & Kariyer", ikon: HeartPulse, yeni: true,
    aciklama: "Kademe başına min–orta–maks net bant aralığı, ortalama nokta ve bant altı uyarıları.",
    izinler: ["bordro.oku", "alan.ucret"], veriAnahtarlari: ["ucretBant"],
    boyutlar: [[6, 2], [8, 2]], varsayilan: [6, 2],
    varsayilanAyar: { baslik: "Ücret Bant Radarı" },
  },
  {
    id: "kariyer-yedekleme", ad: "Kariyer & Yedekleme", kat: "Yan Hak & Kariyer", ikon: Briefcase, yeni: true,
    aciklama: "Kritik görev yedekleme oranları ve yıllık performans harf dağılımı.",
    izinler: ["kariyer.oku"], veriAnahtarlari: ["kariyer"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [6, 2],
    varsayilanAyar: { baslik: "Kariyer & Yedekleme" },
  },

  // ── Ofis, AI & Sistem (9) ────────────────────────────────────────────────
  {
    id: "gorevlerim", ad: "Görevlerim", kat: "Ofis, AI & Sistem", ikon: CheckSquare,
    aciklama: "Çalışma Alanları'ndaki açık görevleriniz; tik atıp tamamlayabilir, hızlı ekleyebilirsiniz.",
    izinler: ["calisma.oku"], veriAnahtarlari: ["gorevlerim"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Görevlerim" },
  },
  {
    id: "takvim-yasal", ad: "Takvim & Yasal Günler", kat: "Ofis, AI & Sistem", ikon: CalendarDays,
    aciklama: "MUHSGK, SGK son günleri ve Ofis Takvimi'ndeki yaklaşan etkinlikler.",
    izinler: ["firma.oku"], veriAnahtarlari: ["takvim"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Takvim & Yasal Günler" },
  },
  {
    id: "hizli-islemler", ad: "Hızlı İşlemler", kat: "Ofis, AI & Sistem", ikon: Zap,
    aciklama: "Kendi seçtiğiniz modül kısayolları (⚙️ içinden özelleştirilir).",
    izinler: [], veriAnahtarlari: [],
    boyutlar: [[3, 1], [4, 1], [4, 2], [6, 1]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Hızlı İşlemler", secili: ["puantaj", "bordro", "personel", "normKadro", "mesai", "prim", "beyanname", "rapor"] },
  },
  {
    id: "persis-ai", ad: "Persis AI Hızlı Sor", kat: "Ofis, AI & Sistem", ikon: Sparkles,
    aciklama: "Hazır analiz çipleri ve tek tık Persis AI penceresi başlatıcısı.",
    izinler: ["ai.kullan"], veriAnahtarlari: [],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Persis AI Hızlı Sor" },
  },
  {
    id: "veri-modeli-kart", ad: "Veri Modeli Sabit Kart", kat: "Ofis, AI & Sistem", ikon: LayoutGrid,
    aciklama: "Departman bazlı kişi / maliyet kırılımı ve kayıtlı Veri Modeli sorgularına geçiş.",
    izinler: ["model.oku"], veriAnahtarlari: ["veriModeli"],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Departman Dağılımı", olcu: "kisi" },
  },
  {
    id: "son-degisiklikler", ad: "Son Değişiklikler", kat: "Ofis, AI & Sistem", ikon: History,
    aciklama: "Tablo süzgeçli denetim izi (kimin ne zaman neyi değiştirdiği).",
    izinler: ["denetim.oku"], veriAnahtarlari: [],
    boyutlar: [[4, 2], [6, 2], [8, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Son Değişiklikler", tablo: "Tümü" },
  },
  {
    id: "hizli-not", ad: "Kişisel Yapışkan Not", kat: "Ofis, AI & Sistem", ikon: StickyNote, yeni: true,
    aciklama: "Kullanıcı hesabınıza kaydedilen kısa kontrol listesi / ay sonu not alanı.",
    izinler: [], veriAnahtarlari: [],
    boyutlar: [[4, 2], [6, 2], [3, 1]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Hızlı Notlarım" },
  },
  {
    id: "belge-studyosu", ad: "Belge Stüdyosu & Evrak", kat: "Ofis, AI & Sistem", ikon: FileSignature, yeni: true,
    aciklama: "Son resmî evrak sayacı, taslak/yayında adedi ve şablon kısayolları.",
    izinler: ["personel.oku"], veriAnahtarlari: ["belgeStudyo"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Belge Stüdyosu" },
  },
  {
    id: "sunucu-kaynaklar", ad: "Sunucu, Yedek & Kaynak", kat: "Ofis, AI & Sistem", ikon: Server, yeni: true,
    aciklama: "PostgreSQL yanıt süresi, bellek, disk, 20:00 yedek ve Drive kopya durumu.",
    izinler: ["kullanici.yonet"], veriAnahtarlari: ["sunucuNabiz"],
    boyutlar: [[4, 2], [6, 2]], varsayilan: [4, 2],
    varsayilanAyar: { baslik: "Sunucu & Yedek Nabzı" },
  },
];

export const WIDGET_KATALOGU: readonly WidgetTanimi[] = [
  { id: "tasarim", ad: "Özel Widget", kat: "Özet & KPI", ikon: LayoutGrid,
    aciklama: "Widget Editörü ile kendi tasarımınızı oluşturun.", izinler: ["firma.oku"], veriAnahtarlari: [],
    boyutlar: [[4, 3], [6, 4], [8, 8], [12, 8], [24, 12]], varsayilan: [6, 4], varsayilanAyar: { izgaraSurumu: 2 } },
  ...ESKI_KATALOG.map((t) => ({ ...t, boyutlar: t.boyutlar.map(([w, h]) => [w * 2, h * 4] as const), varsayilan: [t.varsayilan[0] * 2, t.varsayilan[1] * 4] as const, varsayilanAyar: { ...t.varsayilanAyar, izgaraSurumu: 2 } })),
];

export const WIDGET_HARITASI: Record<WidgetId, WidgetTanimi> = Object.fromEntries(
  WIDGET_KATALOGU.map((w) => [w.id, w]),
) as Record<WidgetId, WidgetTanimi>;

export function widgetIzinliMi(w: WidgetTanimi): boolean {
  if ((w.id === "prim-kota" || w.id === "magaza-reel-maliyet") && (window as unknown as { __tumFirmalar?: boolean }).__tumFirmalar === false) {
    return false;
  }
  return w.izinler.every((iz) => islemIzni(iz));
}

export function yeniOge(wid: WidgetId, w?: number, h?: number, ayar?: Record<string, unknown>, oid?: string): AnaWidgetOgesi {
  const t = WIDGET_HARITASI[wid];
  return {
    oid: oid ?? `${wid}-${Math.random().toString(36).slice(2, 8)}`,
    wid,
    w: w ?? t.varsayilan[0],
    h: h ?? t.varsayilan[1],
    ayar: { ...t.varsayilanAyar, ...(wid === "tasarim" ? { tasarim: yeniTasarim() } : {}), ...(ayar ?? {}) },
  };
}

/** Hazır profillerin eski ölçülerini yalnız tanımlanırken dönüştürür. */
function profilOgesi(wid: WidgetId, w?: number, h?: number, ayar?: Record<string, unknown>, oid?: string): AnaWidgetOgesi {
  return yeniOge(wid, w === undefined ? undefined : w * 2, h === undefined ? undefined : h * 4, ayar, oid);
}

export const ROL_PROFILLERI: readonly RolProfili[] = [
  {
    id: "yonetici",
    ad: "Yönetici Komuta",
    aciklama: "Genel bakış, trend, onay kuyruğu, firmalar ve risk radarı",
    ogeler: [
      profilOgesi("kpi-personel", 3, 1, undefined, "y1"),
      profilOgesi("kpi-maliyet", 3, 1, undefined, "y2"),
      profilOgesi("kpi-kilit", 3, 1, undefined, "y3"),
      profilOgesi("kpi-devir", 3, 1, undefined, "y4"),
      profilOgesi("trend-grafik", 8, 2, { baslik: "Son 6 Ay Trendi" }, "y5"),
      profilOgesi("onay-kuyrugu", 4, 2, undefined, "y6"),
      profilOgesi("firmalar-tablo", 8, 2, undefined, "y7"),
      profilOgesi("dikkat-radari", 4, 2, undefined, "y8"),
      profilOgesi("aydan-aya-fark", 6, 2, undefined, "y9"),
      profilOgesi("tesvik-kazanci", 6, 2, undefined, "y10"),
      profilOgesi("hizli-islemler", 4, 2, undefined, "y11"),
      profilOgesi("takvim-yasal", 4, 2, undefined, "y12"),
      profilOgesi("persis-ai", 4, 2, undefined, "y13"),
    ],
  },
  {
    id: "bordro",
    ad: "Bordro Uzmanı",
    aciklama: "Aylık akış, fark köprüsü, hızlı hesap, beyanname ve şubeler",
    ogeler: [
      profilOgesi("aylik-akis", 8, 1, undefined, "b1"),
      profilOgesi("kpi-kilit", 4, 1, undefined, "b2"),
      profilOgesi("aydan-aya-fark", 6, 2, undefined, "b3"),
      profilOgesi("beyanname-durum", 6, 2, undefined, "b4"),
      profilOgesi("firmalar-tablo", 8, 2, undefined, "b5"),
      profilOgesi("hizli-hesap", 4, 2, undefined, "b6"),
      profilOgesi("tesvik-kazanci", 4, 2, undefined, "b7"),
      profilOgesi("sube-durumlari", 8, 2, undefined, "b8"),
      profilOgesi("dikkat-radari", 4, 2, undefined, "b9"),
      profilOgesi("son-degisiklikler", 8, 2, undefined, "b10"),
    ],
  },
  {
    id: "ik",
    ad: "İK & Mağaza Op.",
    aciklama: "Puantaj ısı haritası, PDKS, norm kadro, eksik evrak ve hareketler",
    ogeler: [
      profilOgesi("kpi-personel", 4, 1, undefined, "k1"),
      profilOgesi("kpi-devir", 4, 1, undefined, "k2"),
      profilOgesi("hizli-islemler", 4, 1, { secili: ["personel", "puantaj", "normKadro", "izin"] }, "k3"),
      profilOgesi("puantaj-isi-haritasi", 6, 2, undefined, "k4"),
      profilOgesi("pdks-canli", 6, 2, undefined, "k5"),
      profilOgesi("norm-kadro", 4, 2, { filtre: "Eksik" }, "k6"),
      profilOgesi("eksik-evrak", 4, 2, undefined, "k7"),
      profilOgesi("demografi-kadro", 4, 2, undefined, "k8"),
      profilOgesi("hareketler", 4, 2, undefined, "k9"),
      profilOgesi("deneme-suresi", 4, 2, undefined, "k10"),
      profilOgesi("kutlamalar", 4, 2, undefined, "k11"),
    ],
  },
  {
    id: "finans",
    ad: "Finans & Yan Haklar",
    aciklama: "Maliyet/ciro, ücret bantları, ödeme takvimi, yan hak ve taşeron",
    ogeler: [
      profilOgesi("kpi-maliyet", 4, 1, { baslik: "Net Ödenecek", gosterim: "net" }, "f1"),
      profilOgesi("kpi-personel", 4, 1, undefined, "f2"),
      profilOgesi("kpi-kilit", 4, 1, undefined, "f3"),
      profilOgesi("magaza-reel-maliyet", 6, 2, undefined, "f4"),
      profilOgesi("ucret-bant", 6, 2, undefined, "f5"),
      profilOgesi("odeme-takvimi", 4, 2, undefined, "f6"),
      profilOgesi("kidem-yuku", 4, 2, undefined, "f7"),
      profilOgesi("multinet-yanhak", 4, 2, undefined, "f8"),
      profilOgesi("taseron-mutabakat", 6, 2, undefined, "f9"),
      profilOgesi("kariyer-yedekleme", 6, 2, undefined, "f10"),
    ],
  },
  {
    id: "sistem",
    ad: "Ofis & Sistem",
    aciklama: "Sunucu/yedek nabzı, Belge Stüdyosu, görevler, notlar ve AI",
    ogeler: [
      profilOgesi("sunucu-kaynaklar", 6, 2, undefined, "s1"),
      profilOgesi("belge-studyosu", 6, 2, undefined, "s2"),
      profilOgesi("persis-ai", 4, 2, undefined, "s3"),
      profilOgesi("gorevlerim", 4, 2, undefined, "s4"),
      profilOgesi("hizli-not", 4, 2, undefined, "s5"),
      profilOgesi("takvim-yasal", 4, 2, undefined, "s6"),
      profilOgesi("veri-modeli-kart", 4, 2, undefined, "s7"),
      profilOgesi("son-degisiklikler", 4, 2, undefined, "s8"),
    ],
  },
  {
    id: "vitrin",
    ad: "Vitrin (40)",
    aciklama: "Erişiminizin olduğu tüm widget türlerini tek ekranda görün",
    ogeler: WIDGET_KATALOGU.filter((t) => t.id !== "tasarim").map((t, i) => profilOgesi(t.id, undefined, undefined, undefined, `v${i + 1}`)),
  },
];

export { Activity };
