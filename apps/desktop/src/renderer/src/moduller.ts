/**
 * Modül kaydı. Yeni bir modül = bu listeye bir kayıt; sayfası ihtiyaç anında yüklenir (lazy),
 * böylece modül sayısı artsa da açılış hızı değişmez.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { ScanText, Bot, BookOpenText, Wrench, Files, FolderKanban, Shapes, Gauge, Network, ShieldCheck, Banknote, BarChart3, BookOpen, BookOpenCheck, Car, ChartLine, Database, Building2, Calculator, CalendarDays, Contact, Cpu, FileSignature, FileWarning, FileSpreadsheet, Fuel, Gift, Handshake, Import, GitCompareArrows, HandCoins, FolderInput, FileText, HeartPulse, LayoutDashboard, LayoutTemplate, CalendarClock, FileClock, ListChecks, PieChart, Plug, Plug2, Route, Scale, Settings, SlidersHorizontal, Sparkles, Store, Timer, TrendingUp, Trophy, Users, Utensils, Wallet, Workflow, type LucideIcon } from "lucide-react";

export interface Modul {
  id: string;
  baslik: string;
  ikon: LucideIcon;
  sayfa?: LazyExoticComponent<ComponentType>;
  /** Henüz yapılmadıysa menüde "yakında" olarak görünür. */
  faz?: string;
  /** Ekran üst çubuktaki genel Gösterim seçimini (SGK / Kadro lokasyon) izliyorsa true; değilse seçici pasif görünür. */
  gosterim?: boolean;
  /** Seçici pasifken ipucunda gösterilecek neden (yoksa genel "gruplama yok" metni). */
  gosterimNot?: string;
}

export const MODULLER: readonly Modul[] = [
  { id: "ana", baslik: "Ana Sayfa", ikon: LayoutDashboard, sayfa: lazy(() => import("./sayfalar/AnaSayfa")) },
  { id: "firmalar", baslik: "Firmalar", ikon: Building2, sayfa: lazy(() => import("./sayfalar/Firmalar")) },
  { id: "kisiler", baslik: "Kişi Kartları", ikon: Contact, sayfa: lazy(() => import("./sayfalar/KisiKartlari")), gosterim: true },
  { id: "personel", baslik: "Personel Listesi", ikon: Users, sayfa: lazy(() => import("./sayfalar/Personel")), gosterim: true },
  { id: "tanimlar", baslik: "Tanımlar", ikon: ListChecks, sayfa: lazy(() => import("./sayfalar/Tanimlar")) },
  { id: "puantaj", baslik: "Puantaj Tablosu", ikon: CalendarClock, sayfa: lazy(() => import("./sayfalar/Puantaj")), gosterim: true },
  { id: "eksikGun", baslik: "Eksik Gün Mutabakatı", ikon: ListChecks, sayfa: lazy(() => import("./sayfalar/EksikGun")), gosterim: true },
  { id: "normKadro", baslik: "Norm Kadro", ikon: Users, sayfa: lazy(() => import("./sayfalar/NormKadro")), gosterimNot: "Bu ekran her zaman Kadro lokasyon bazlıdır" },
  { id: "mesai", baslik: "Mesai Hesabı", ikon: Timer, sayfa: lazy(() => import("./sayfalar/Mesai")), gosterim: true },
  { id: "pdks", baslik: "PDKS İçe Aktar", ikon: FileClock, sayfa: lazy(() => import("./sayfalar/PdksAktarim")), gosterimNot: "PDKS satırları dosyadaki yerle gelir; kişinin SGK / Kadro yeri Puantaj Tablosu'nda görünür" },
  { id: "bordro", baslik: "Aylık Bordro", ikon: Calculator, sayfa: lazy(() => import("./sayfalar/Bordro")), gosterim: true },
  { id: "tazminat", baslik: "Tazminat", ikon: HandCoins, sayfa: lazy(() => import("./sayfalar/TazminatSayfa")) },
  { id: "prim", baslik: "Prim / İkramiye", ikon: Trophy, sayfa: lazy(() => import("./sayfalar/prim/PrimSayfa")), gosterimNot: "Bu ekran operasyon lokasyon grubu bazlıdır; kapsam seçimi ekranın içindedir" },
  { id: "satisGecmisi", baslik: "Satış Geçmişi", ikon: ChartLine, sayfa: lazy(() => import("./sayfalar/satis/SatisGecmisi")), gosterimNot: "Bu ekran her zaman mağaza (Kadro lokasyon) bazlıdır; mağaza süzgeci ekranın içindedir" },
  { id: "izin", baslik: "İzin & Avans", ikon: CalendarDays, sayfa: lazy(() => import("./sayfalar/IzinAvans")), gosterim: true },
  { id: "veriModeli", baslik: "Veri Modeli", ikon: Shapes, sayfa: lazy(() => import("./sayfalar/VeriModeli")) },
  { id: "calismaAlanlari", baslik: "Çalışma Alanları", ikon: FolderKanban, sayfa: lazy(() => import("./sayfalar/CalismaAlanlari")) },
  { id: "ucretlendirme", baslik: "Ücretlendirme", ikon: TrendingUp, sayfa: lazy(() => import("./sayfalar/UcretlendirmeSayfa")) },
  { id: "kariyer", baslik: "Kariyer ve Yedekleme", ikon: Route, sayfa: lazy(() => import("./sayfalar/KariyerSayfa")) },
  { id: "yhMultinet", baslik: "Multinet / Yemek", ikon: Utensils, sayfa: lazy(() => import("./sayfalar/yanhaklar/MultinetSayfa")), gosterim: true },
  { id: "yhYolYakit", baslik: "Yol & Yakıt", ikon: Fuel, sayfa: lazy(() => import("./sayfalar/yanhaklar/YolYakitSayfa")) },
  { id: "yhSaglik", baslik: "Özel Sağlık / TSS", ikon: HeartPulse, sayfa: lazy(() => import("./sayfalar/yanhaklar/SaglikSayfa")) },
  { id: "yhHediye", baslik: "Hediye & Destekler", ikon: Gift, sayfa: lazy(() => import("./sayfalar/yanhaklar/HediyeDestekSayfa")) },
  { id: "yhAracGsm", baslik: "Araç, GSM & Lojman", ikon: Car, sayfa: lazy(() => import("./sayfalar/yanhaklar/AracGsmLojmanSayfa")) },
  { id: "yhOzet", baslik: "Maliyet & Mutabakat", ikon: PieChart, sayfa: lazy(() => import("./sayfalar/yanhaklar/YanHakOzetSayfa")) },
  { id: "yhKurallar", baslik: "Hak Kuralları", ikon: SlidersHorizontal, sayfa: lazy(() => import("./sayfalar/yanhaklar/YanHakKurallarSayfa")) },
  { id: "beyanname", baslik: "Beyannameler", ikon: FileText, sayfa: lazy(() => import("./sayfalar/Beyannameler")), gosterimNot: "Beyannameler her zaman SGK şubesi bazlıdır" },
  { id: "rapor", baslik: "Rapor Merkezi", ikon: BarChart3, sayfa: lazy(() => import("./sayfalar/Raporlar")), gosterim: true },
  { id: "belge", baslik: "Belgeler", ikon: FileSignature, sayfa: lazy(() => import("./sayfalar/Belgeler")), gosterim: true },
  { id: "organizasyon", baslik: "Organizasyon", ikon: Network, sayfa: lazy(() => import("./sayfalar/Organizasyon")), gosterimNot: "Organizasyon departman → birim → görev ağacıdır, kişi listesi değildir" },
  { id: "isAnalizi", baslik: "İş Analizi", ikon: Gauge, sayfa: lazy(() => import("./sayfalar/IsAnalizi")), gosterimNot: "İş Analizi süreç ve görev bazlıdır, kişi listesi değildir" },
  { id: "taseron", baslik: "Taşeron Personel", ikon: Handshake, sayfa: lazy(() => import("./sayfalar/Taseron")), gosterimNot: "Taşeron personel bordromuzda değildir; yerleri taşeron sözleşmesinde tutulur" },
  { id: "hukuk", baslik: "Hukuk İşleri", ikon: Scale, sayfa: lazy(() => import("./sayfalar/Hukuk")), gosterim: true },
  { id: "finans", baslik: "Finans", ikon: Wallet, sayfa: lazy(() => import("./sayfalar/Finans")) },
  { id: "maasListesi", baslik: "Maaş Listesi", ikon: Banknote, sayfa: lazy(() => import("./sayfalar/MaasListesi")), gosterim: true },
  { id: "tahakkuk", baslik: "Tahakkuk & Kesintiler", ikon: BookOpenCheck, sayfa: lazy(() => import("./sayfalar/TahakkukKesintiler")), gosterim: true },
  { id: "konsolide", baslik: "Konsolide Maliyet", ikon: PieChart, sayfa: lazy(() => import("./sayfalar/KonsolideMaliyet")), gosterimNot: "Bu ekran her zaman Kadro lokasyon bazlıdır" },
  { id: "reelMaliyet", baslik: "Mağaza Reel Maliyet", ikon: Store, sayfa: lazy(() => import("./sayfalar/ReelMaliyet")), gosterimNot: "Bu ekran her zaman Kadro lokasyon bazlıdır" },
  { id: "veriKaynaklari", baslik: "Veri Kaynakları", ikon: FolderInput, sayfa: lazy(() => import("./sayfalar/VeriKaynaklari")) },
  { id: "belgeOkuyucu", baslik: "Belge Okuyucu", ikon: ScanText, sayfa: lazy(() => import("./sayfalar/BelgeOkuyucu")), gosterimNot: "Belgelerin satırları kişiyle eşleşir; yer bilgisi hedef ekranda görünür" },
  { id: "sgkRapor", baslik: "SGK Raporlu Günler", ikon: FileWarning, sayfa: lazy(() => import("./sayfalar/SgkRaporlari")), gosterim: true },
  { id: "iceaktar", baslik: "Excel Aktarım", ikon: Import, sayfa: lazy(() => import("./sayfalar/IceAktarim")), gosterimNot: "Excel Aktarım dosyanın kendi sütunlarını gösterir; yer sütunu eşleştirmede seçilir" },
  { id: "aktarim", baslik: "Zirve Aktarımı", ikon: FileSpreadsheet, sayfa: lazy(() => import("./sayfalar/Aktarim")), gosterim: true },
  { id: "karsilastirma", baslik: "Zirve Karşılaştırma", ikon: GitCompareArrows, sayfa: lazy(() => import("./sayfalar/Karsilastirma")), gosterim: true },
  { id: "parametreler", baslik: "Parametreler", ikon: SlidersHorizontal, sayfa: lazy(() => import("./sayfalar/Parametreler")) },
  { id: "yardim", baslik: "Yardım", ikon: BookOpen, sayfa: lazy(() => import("./sayfalar/Yardim")) },
  { id: "kullaniciYetki", baslik: "Kullanıcılar", ikon: ShieldCheck, sayfa: lazy(() => import("./sayfalar/KullaniciYetki")) },
  { id: "disApi", baslik: "API", ikon: Plug, sayfa: lazy(() => import("./sayfalar/api/ApiYonetim")) },
  { id: "ofisTakvim", baslik: "Takvim", ikon: CalendarDays, sayfa: lazy(() => import("./sayfalar/OfisTakvimi")) },
  { id: "belgeStudyosu", baslik: "Belge Stüdyosu", ikon: FileSignature, sayfa: lazy(() => import("./sayfalar/BelgeStudyosu")) },
  { id: "otomasyon", baslik: "Otomasyon", ikon: Workflow, sayfa: lazy(() => import("./sayfalar/Otomasyon")) },
  { id: "aiAgentlar", baslik: "Agentlar", ikon: Bot, sayfa: lazy(() => import("./sayfalar/ai/Agentlar")) },
  { id: "aiSkiller", baslik: "Skill'ler", ikon: BookOpenText, sayfa: lazy(() => import("./sayfalar/ai/Skiller")) },
  { id: "aiAraclar", baslik: "Araçlar", ikon: Wrench, sayfa: lazy(() => import("./sayfalar/ai/Araclar")) },
  { id: "aiSablonlar", baslik: "Şablonlar", ikon: LayoutTemplate, sayfa: lazy(() => import("./sayfalar/ai/Sablonlar")) },
  { id: "aiBaglantilar", baslik: "Bağlantılar", ikon: Plug2, sayfa: lazy(() => import("./sayfalar/ai/Baglantilar")) },
  { id: "aiModeller", baslik: "Modeller", ikon: Cpu, sayfa: lazy(() => import("./sayfalar/ai/Modeller")) },
  { id: "dokuman", baslik: "Dokümanlar", ikon: Files, sayfa: lazy(() => import("./sayfalar/Dokumanlar")) },
  { id: "ayarlar", baslik: "Ayarlar", ikon: Settings, sayfa: lazy(() => import("./sayfalar/Ayarlar")) },
];

/** Sol menü grubu: başlığına basınca ekranları açılır (aynı anda tek grup açık). `tek` olan gruplaşmaz, doğrudan ekranı açar. */
export interface MenuGrubu {
  baslik: string;
  ikon: LucideIcon;
  moduller: readonly string[];
  tek?: boolean;
}

/** Database bölümünün modül kimliği (sayfası ve ağacı veritabani/ altında). */
export const DB = "db";

/** Menüde görünen ad ve ikon (Database, MODULLER'de olmadığından ayrıca karşılanır). */
export const modulBilgisi = (id: string): { baslik: string; ikon: LucideIcon } =>
  id === DB ? { baslik: "Database", ikon: Database } : MODULLER.find((m) => m.id === id)!;

const tek = (id: string): MenuGrubu => ({ ...modulBilgisi(id), moduller: [id], tek: true });

/** Persis AI ayrı penceresinde toplanan modüller (ana sol menüde gösterilmez). */
export const AI_MODUL_IDLERI = ["aiAgentlar", "aiSkiller", "aiAraclar", "aiSablonlar", "otomasyon", "aiBaglantilar", "aiModeller"] as const;
export const aiModuluMu = (id: string): boolean => (AI_MODUL_IDLERI as readonly string[]).includes(id);

/** Her modül tam bir grupta yer alır (AI modülleri Persis AI penceresindedir). */
export const MENU: readonly MenuGrubu[] = [
  tek("ana"),
  tek("firmalar"),
  tek("calismaAlanlari"),
  { baslik: "Bordro", ikon: Calculator, moduller: ["bordro", "tazminat", "prim", "satisGecmisi", "ucretlendirme"] },
  { baslik: "Puantaj", ikon: CalendarClock, moduller: ["puantaj", "mesai", "eksikGun", "normKadro", "pdks"] },
  { baslik: "Personel", ikon: Users, moduller: ["personel", "kisiler", "organizasyon", "isAnalizi", "kariyer", "taseron", "izin", "tanimlar"] },
  { baslik: "Yasal İşler", ikon: Scale, moduller: ["beyanname", "hukuk"] },
  { baslik: "Ödemeler", ikon: Wallet, moduller: ["finans", "maasListesi", "tahakkuk", "konsolide", "reelMaliyet"] },
  { baslik: "Yan Haklar", ikon: Gift, moduller: ["yhMultinet", "yhYolYakit", "yhSaglik", "yhHediye", "yhAracGsm", "yhOzet", "yhKurallar"] },
  { baslik: "Ofis Araçları", ikon: Files, moduller: ["ofisTakvim", "belgeStudyosu", "dokuman"] },
  { baslik: "Raporlar", ikon: BarChart3, moduller: ["rapor", "veriModeli", "belge"] },
  { baslik: "Veri Aktarımı", ikon: Import, moduller: ["veriKaynaklari", "belgeOkuyucu", "sgkRapor", "iceaktar", "aktarim", "karsilastirma"] },
  { baslik: "Yönetim", ikon: Settings, moduller: ["kullaniciYetki", "disApi", "parametreler", DB, "ayarlar", "yardim"] },
];

/**
 * Menü görünürlüğü (yalnız web/sunucu sürümünde; masaüstünde izin listesi yoktur, hepsi görünür): modülün "görme" izni yoksa menüde gösterilmez.
 * Bu yalnız kolaylıktır; asıl yetki denetimi sunucudadır. Listede olmayan modül her zaman görünür.
 */
const MODUL_IZNI: Record<string, string> = {
  calismaAlanlari: "calisma.oku", dokuman: "dokuman.oku", ofisTakvim: "takvim.oku", belgeStudyosu: "personel.oku", otomasyon: "otomasyon.oku", veriModeli: "model.oku", firmalar: "firma.oku", organizasyon: "org.oku", veriKaynaklari: "kaynak.oku", belgeOkuyucu: "belgeoku.oku", sgkRapor: "sgkrapor.oku", isAnalizi: "isa.oku", personel: "personel.oku", kisiler: "kisi.oku", puantaj: "puantaj.oku", normKadro: "puantaj.oku", eksikGun: "puantaj.oku",
  mesai: "mesai.oku", pdks: "puantaj.yaz", bordro: "bordro.oku", tazminat: "rapor.oku", prim: "prim.oku", satisGecmisi: "prim.oku", izin: "izin.oku", ucretlendirme: "bordro.oku", kariyer: "kariyer.oku",
  taseron: "taseron.oku", yhMultinet: "multinet.oku", yhYolYakit: "yanhak.oku", yhSaglik: "yanhak.oku", yhHediye: "yanhak.oku", yhAracGsm: "yanhak.oku", yhOzet: "yanhak.oku", yhKurallar: "yanhak.oku", beyanname: "beyanname.oku", hukuk: "hukuk.oku", finans: "finans.oku", maasListesi: "finans.oku",
  tahakkuk: "muhasebe.oku", konsolide: "muhasebe.oku", reelMaliyet: "muhasebe.oku", rapor: "rapor.oku", iceaktar: "personel.yaz", kullaniciYetki: "kullanici.yonet", disApi: "api.yonet", aiModeller: "ai.yonet", aiBaglantilar: "ai.yonet", aiAgentlar: "ai.yonet", aiSkiller: "ai.yonet", aiAraclar: "ai.yonet", aiSablonlar: "ai.yonet",
};
/** Modül, ana okuma kanalları için ek izinler de ister (yoksa ekran açılışta 403 alıp boş kalırdı): menüde görünmez. */
const MODUL_EK_IZIN: Record<string, string[]> = {
  mesai: ["bordro.oku", "alan.ucret"], normKadro: ["lokasyon.oku"], tazminat: ["bordro.oku", "alan.ucret", "cikis.oku"], prim: ["alan.ucret"], ucretlendirme: ["alan.ucret"], karsilastirma: ["bordro.oku", "alan.ucret"], aktarim: ["personel.yaz", "alan.ucret"], sgkRapor: ["alan.tc", "kaynak.oku"],
  yhYolYakit: ["alan.ucret"], yhSaglik: ["alan.ucret"], yhHediye: ["alan.ucret"], yhAracGsm: ["alan.ucret"], yhOzet: ["alan.ucret"], yhKurallar: ["alan.ucret"],
};
export const kullaniciIzinleri = (): readonly string[] | null => (window as unknown as { __izinler?: string[] }).__izinler ?? null;
/** Sunucu sürümünde (PostgreSQL) karşılığı henüz olmayan modüller: web'de menüde gösterilmez (masaüstünde hepsi açık). Şu an yok. */
const SUNUCUDA_YOK = new Set<string>();
/** Yalnız sunucu/web sürümünde olan modüller: masaüstünde (izin listesi yok) menüde gösterilmez. */
const SADECE_WEB = new Set<string>(["organizasyon", "isAnalizi", "veriKaynaklari", "belgeOkuyucu", "sgkRapor", "calismaAlanlari", "veriModeli", "dokuman", "ofisTakvim", "belgeStudyosu", "otomasyon", "aiModeller", "aiBaglantilar", "aiAgentlar", "aiSkiller", "aiAraclar", "aiSablonlar", "ucretlendirme", "kariyer", "yhYolYakit", "yhSaglik", "yhHediye", "yhAracGsm", "yhOzet", "yhKurallar"]);
/** Database ekranı: `sql.calistir` + tüm hassas alan izinleri (sunucu ayrıca tüm firmalar ve salt okunur rol kurulumunu ister). */
const DB_ALAN_IZINLERI = ["alan.ucret", "alan.iban", "alan.tc", "alan.saglik", "alan.iletisim", "alan.notlar", "alan.dogum", "alan.aile", "alan.bes", "alan.icra"];
export function modulGorunur(id: string, izinler: readonly string[] | null = kullaniciIzinleri()): boolean {
  if (izinler && SUNUCUDA_YOK.has(id)) return false;
  if (!izinler && SADECE_WEB.has(id)) return false;
  if (!izinler && (id === "kullaniciYetki" || id === "disApi")) return false;   // masaüstünde kullanıcı/rol yok; yalnız sunucu sürümünde
  if (izinler && id === DB) return izinler.includes("sql.calistir") && DB_ALAN_IZINLERI.every((i) => izinler.includes(i));
  const gerek = MODUL_IZNI[id];
  if (izinler && (MODUL_EK_IZIN[id] ?? []).some((i) => !izinler.includes(i))) return false;
  return !izinler || !gerek || izinler.includes(gerek);
}
/** MENU'nün, kullanıcının göremediği modüller ayıklanmış hâli; boş kalan grup atılır. */
export function gorunenMenu(izinler: readonly string[] | null = kullaniciIzinleri()): MenuGrubu[] {
  return MENU.map((g) => ({ ...g, moduller: g.moduller.filter((id) => modulGorunur(id, izinler)) })).filter((g) => g.moduller.length > 0);
}
/** Persis AI penceresinde kullanıcının erişebildiği yönetim modülleri. */
export function gorunenAiModulleri(izinler: readonly string[] | null = kullaniciIzinleri()): Modul[] {
  return AI_MODUL_IDLERI.map((id) => MODULLER.find((m) => m.id === id)!).filter((m) => modulGorunur(m.id, izinler));
}
/** Terminal arayüzü menüsü: ana menü + erişilebilen Persis AI / Otomasyon ekranları (vim kısayolları da buradan denetlenir). */
export function gorunenTuiMenu(izinler: readonly string[] | null = kullaniciIzinleri()): MenuGrubu[] {
  const temel = gorunenMenu(izinler);
  const ai = gorunenAiModulleri(izinler).map((m) => m.id);
  return ai.length ? [...temel, { baslik: "AI", ikon: Sparkles, moduller: ai }] : temel;
}
/** Üst çubuktaki Persis AI düğmesinin görünürlüğü (sohbet izni veya herhangi bir AI yönetim modülü izni). */
export function persisAiGorunur(izinler: readonly string[] | null = kullaniciIzinleri()): boolean {
  return Boolean(izinler && (izinler.includes("ai.kullan") || gorunenAiModulleri(izinler).length > 0));
}
