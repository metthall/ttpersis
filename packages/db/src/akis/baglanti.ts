/**
 * Dış bağlantılar kataloğu: hangi servisler bağlanır, bağlanırken ne sorulur, bağlanınca hangi işler yapılır.
 * Tek liste üç yeri besler: AI > Bağlantılar ekranı, otomasyonun adımları (katalog.ts) ve agentların araçları. Sunucudaki karşılığı
 * apps/server/src/baglanti/. Yeni iş: buraya tanım, oraya uygulama.
 */
import type { AyarAlani } from "./katalog.js";
import type { Alan, AlanTipi } from "./tipler.js";

export type BaglantiTuru = "notion" | "craft" | "miro" | "telegram" | "mcp" | "http" | "klasor" | "webhook";
export interface BaglantiAlani { ad: string; etiket: string; gizli?: boolean; zorunlu?: boolean; ipucu?: string; ornek?: string }
export interface BaglantiTanimi { ad: string; aciklama: string; /** Bağlanmak için yapılacaklar, sırayla */ adimlar: string[]; sayfa?: string; alanlar: BaglantiAlani[] }

export const BAGLANTI_TURLERI: Record<BaglantiTuru, BaglantiTanimi> = {
  notion: { ad: "Notion", aciklama: "Sayfa ve tablo arar, okur; sayfa açar, tabloya satır ekler", sayfa: "https://app.notion.com/developers/connections",
    adimlar: ["Notion'da Ayarlar > Bağlantılar bölümünden kendinize yeni bir bağlantı (internal) oluşturun ve gizli anahtarını kopyalayın.", "Programın görmesini istediğiniz sayfayı açın, ••• > Bağlantılar menüsünden bu bağlantıyı ekleyin. Altındaki sayfalar da görünür.", "Anahtarı aşağıya yapıştırın."],
    alanlar: [{ ad: "anahtar", etiket: "Gizli anahtar", gizli: true, zorunlu: true, ornek: "ntn_…" }] },
  craft: { ad: "Craft", aciklama: "Craft belgelerini okur ve yazar; araçlarını Craft kendisi verir",
    adimlar: ["Craft'ta Connections sekmesini açın ve yeni bir MCP bağlantısı oluşturun.", "Hangi belgeleri göreceğini ve yazıp yazamayacağını orada seçin.", "Craft'ın verdiği adresi aşağıya yapıştırın. Adres parola gibidir, şifreli saklanır.", "Bağlantıya Craft'ta parola koyduysanız kaydettikten sonra “Giriş yap” ile parolayı girin."],
    alanlar: [{ ad: "gizliAdres", etiket: "MCP adresi", gizli: true, zorunlu: true, ornek: "https://mcp.craft.do/links/…" }] },
  miro: { ad: "Miro", aciklama: "Pano arar, okur; pano açar, yapışkan not ve kart ekler", sayfa: "https://miro.com/app/settings/user-profile/apps",
    adimlar: ["Miro'da profil ayarları > Your apps bölümünden yeni bir uygulama açın; “Expire user authorization token” kutusunu işaretlemeyin.", "İzinlerden boards:read ve boards:write seçin.", "“Install app and get OAuth token” ile ekibinize kurun ve verilen anahtarı aşağıya yapıştırın."],
    alanlar: [{ ad: "anahtar", etiket: "Erişim anahtarı", gizli: true, zorunlu: true }] },
  telegram: { ad: "Telegram", aciklama: "Seçtiğiniz sohbetlere ileti gönderir, gelen iletiyle akış başlatır", sayfa: "https://t.me/BotFather",
    adimlar: ["Telegram'da @BotFather'a /newbot yazıp bir bot oluşturun ve verdiği anahtarı aşağıya yapıştırın.", "Kaydettikten sonra botunuza (ya da botu eklediğiniz gruba) bir ileti yazın.", "Sohbet bir dakika içinde bağlantının altında görünür; izin verdiğiniz sohbetler dışında kimse programa ulaşamaz."],
    alanlar: [{ ad: "anahtar", etiket: "Bot anahtarı", gizli: true, zorunlu: true, ornek: "123456:ABC…" }] },
  mcp: { ad: "MCP sunucusu", aciklama: "MCP destekleyen herhangi bir servisin araçlarını agentlara açar",
    adimlar: ["Servisin MCP adresini yazın.", "Servis anahtar verdiyse yapıştırın; vermediyse boş bırakın, kaydettikten sonra “Giriş yap” ile servisin kendi sayfasından izin verin."],
    alanlar: [{ ad: "adres", etiket: "Adres", zorunlu: true, ornek: "https://ornek.com/mcp" }, { ad: "anahtar", etiket: "Anahtar (varsa)", gizli: true }] },
  http: { ad: "HTTP servisi", aciklama: "API'si olan herhangi bir programdan veri alır, ona veri gönderir",
    adimlar: ["Servisin kök adresini yazın. Akıştaki adımlar yalnız bu adresin altına istek atabilir.", "Anahtar isteyen serviste başlığın adını ve değerini yazın."],
    alanlar: [{ ad: "adres", etiket: "Kök adres", zorunlu: true, ornek: "https://api.ornek.com/v1" }, { ad: "baslik", etiket: "Anahtar başlığı", ornek: "Authorization", ipucu: "Boşsa Authorization" }, { ad: "anahtar", etiket: "Başlığın değeri", gizli: true, ornek: "Bearer …" }] },
  klasor: { ad: "Klasör", aciklama: "Sunucudaki ya da ağdaki bir klasörü izler, dosyalarını okur, içine dosya yazar",
    adimlar: ["Sunucu makinenin gördüğü klasör yolunu yazın. Ağ klasörüyse sunucu hizmetinin hesabı o klasörü açabilmelidir."],
    alanlar: [{ ad: "adres", etiket: "Klasör yolu", zorunlu: true, ornek: "D:\\Gelen" }, { ad: "desen", etiket: "Hangi dosyalar", ornek: "*.xlsx; *.csv", ipucu: "Boşsa bütün dosyalar" }] },
  webhook: { ad: "Webhook", aciklama: "Şirket ağındaki başka bir program bu adrese yazınca akış başlar",
    adimlar: ["Kaydedince size özel bir adres üretilir ve bir kez gösterilir.", "Öteki program bu adrese POST ile JSON gönderir. Adres yalnız şirket ağından çalışır, internete açılmaz."], alanlar: [] },
};
export const mcpMi = (tur: string): boolean => tur === "mcp" || tur === "craft";

export interface BaglantiIslemi {
  /** Hem otomasyon adımının hem agent aracının adı */
  kod: string; tur: BaglantiTuru | "google"; ad: string; aciklama: string; yazan: boolean; ayarlar: AyarAlani[]; alanlar: Alan[]; izin: string[];
  /** Sütunları önceden bilinmez; “Alanları getir” ile öğrenilir */
  acik?: boolean;
  /** TC ve IBAN süzgecinden geçmeyen ayarlar (servisin kayıt kimlikleri) */
  kimlikler?: string[];
}
const a = (ad: string, etiket: string, tip: AlanTipi = "metin", ornek = ""): Alan => ({ ad, etiket, tip, ornek });
const m = (ad: string, etiket: string, ek: Partial<AyarAlani> = {}): AyarAlani => ({ ad, etiket, tip: "metin", ...ek });
const Z = { zorunlu: true } as const;
const is = (tur: BaglantiIslemi["tur"], kod: string, ad: string, aciklama: string, yazan: boolean, ayarlar: AyarAlani[], alanlar: Alan[] = [], ek: Partial<BaglantiIslemi> = {}): BaglantiIslemi => ({
  kod, tur, ad, aciklama, yazan, alanlar, izin: ["baglanti.kullan"], ...ek,
  ayarlar: [...(tur === "google" ? [] : [{ ad: "baglantiId", etiket: "Bağlantı", tip: "baglanti" as const, baglantiTuru: tur, ipucu: "Boşsa bu türdeki tek açık bağlantı" }]), ...ayarlar],
});
const ENCOK = (n: number): AyarAlani => ({ ad: "enCok", etiket: "En çok kayıt", tip: "sayi", varsayilan: n });
const NOTION_SAYFA = m("sayfaId", "Sayfa", { ...Z, ipucu: "Sayfanın bağlantısı ya da numarası" }), NOTION_TABLO = m("tabloId", "Tablo", { ...Z, ipucu: "Tablonun bağlantısı ya da numarası" });
const PANO = m("panoId", "Pano", { ...Z, ipucu: "Panonun bağlantısı ya da numarası" }), SHEET = m("tablo", "Google Tablolar bağlantısı", { ...Z, ipucu: "Tarayıcıdaki adres" });

export const BAGLANTI_ISLEMLERI: BaglantiIslemi[] = [
  is("notion", "notion_ara", "Notion'da ara", "Bağlantıya açılmış Notion sayfalarını ve tablolarını başlığına göre arar", false, [m("arama", "Aranan"), ENCOK(20)],
    [a("notionId", "Notion numarası"), a("baslik", "Başlık", "metin", "Aralık toplantısı"), a("notionTuru", "Tür (SAYFA, TABLO)", "metin", "SAYFA"), a("adres", "Adres"), a("degisme", "Son değişme", "tarih", "2026-12-20")]),
  is("notion", "notion_sayfa_oku", "Notion sayfası oku", "Bir Notion sayfasının yazısını getirir", false, [NOTION_SAYFA], [a("notionId", "Notion numarası"), a("icerik", "Sayfanın yazısı", "metin", "# Aralık toplantısı")], { kimlikler: ["sayfaId"] }),
  is("notion", "notion_tablo_oku", "Notion tablosu oku", "Bir Notion tablosunun satırlarını sütunlarıyla getirir", false, [NOTION_TABLO, ENCOK(200)], [a("notionId", "Notion numarası"), a("adres", "Adres")], { acik: true, kimlikler: ["tabloId"] }),
  is("notion", "notion_sayfa_ac", "Notion sayfası aç", "Bir Notion sayfasının altına yeni sayfa yazar", true, [m("ustSayfa", "Hangi sayfanın altına", { ...Z, ipucu: "Üst sayfanın bağlantısı ya da numarası" }), m("baslik", "Başlık", Z), m("icerik", "Yazı", { tip: "uzun", ipucu: "Markdown yazılabilir: # başlık, - madde" })], [], { kimlikler: ["ustSayfa"] }),
  is("notion", "notion_sayfaya_ekle", "Notion sayfasına ekle", "Var olan bir Notion sayfasının sonuna yazı ekler", true, [NOTION_SAYFA, m("icerik", "Eklenecek yazı", { ...Z, tip: "uzun" })], [], { kimlikler: ["sayfaId"] }),
  is("notion", "notion_tabloya_ekle", "Notion tablosuna satır ekle", "Bir Notion tablosuna yeni satır yazar", true, [NOTION_TABLO, m("baslik", "Başlık sütunu", Z), m("degerler", "Öteki sütunlar", { tip: "uzun", ipucu: "Her satıra bir sütun, örnek: Durum: Bekliyor" }), m("icerik", "Satırın içindeki yazı", { tip: "uzun" })], [], { kimlikler: ["tabloId"] }),

  is("miro", "miro_pano_ara", "Miro panosu ara", "Miro panolarını adına göre arar", false, [m("arama", "Aranan"), ENCOK(20)], [a("panoId", "Pano numarası"), a("panoAdi", "Pano", "metin", "Açılış planı"), a("aciklama", "Açıklama"), a("adres", "Adres")]),
  is("miro", "miro_pano_oku", "Miro panosu oku", "Bir panodaki notları, kartları ve yazıları getirir", false, [PANO, ENCOK(200)], [a("ogeId", "Öğe numarası"), a("ogeTuru", "Tür", "metin", "sticky_note"), a("yazi", "Yazı", "metin", "Vitrin hazır")], { kimlikler: ["panoId"] }),
  is("miro", "miro_pano_ac", "Miro panosu aç", "Yeni bir Miro panosu oluşturur", true, [m("baslik", "Pano adı", Z), m("aciklama", "Açıklama")]),
  is("miro", "miro_not_ekle", "Miro'ya yapışkan not ekle", "Panodaki öğelerin altına yapışkan notlar koyar", true, [PANO, m("notlar", "Notlar", { ...Z, tip: "uzun", ipucu: "Her satır ayrı not olur, en çok 60" }),
    { ad: "renk", etiket: "Renk", tip: "secim", varsayilan: "light_yellow", secenekler: [["light_yellow", "Sarı"], ["light_green", "Yeşil"], ["light_blue", "Mavi"], ["light_pink", "Pembe"], ["orange", "Turuncu"], ["gray", "Gri"]].map(([kod, ad]) => ({ kod: kod!, ad: ad! })) }], [], { kimlikler: ["panoId"] }),
  is("miro", "miro_kart_ekle", "Miro'ya kart ekle", "Panoya başlığı, açıklaması ve son tarihi olan bir kart koyar", true, [PANO, m("baslik", "Başlık", Z), m("aciklama", "Açıklama", { tip: "uzun" }), m("tarih", "Son tarih", { ipucu: "YYYY-AA-GG; boş kalabilir" })], [], { kimlikler: ["panoId"] }),

  is("telegram", "telegram_gonder", "Telegram'a yaz", "İzin verilen bir Telegram sohbetine ileti, fotoğraf veya PDF rapor gönderir", true, [{ ad: "sohbet", etiket: "Sohbet", tip: "sohbet", ipucu: "Boşsa kayıttaki sohbet, o da yoksa izin verilen tek sohbet" }, m("metin", "İleti", { ...Z, tip: "uzun" }), m("raporId", "Görsel rapor eki", { ipucu: "Grafik adımından gelen {raporId}; PNG fotoğraf, PDF belge olarak gider" })], [], { kimlikler: ["sohbet", "raporId"] }),

  is("http", "http_al", "HTTP'den veri al", "HTTP servisinden GET isteğiyle kayıt okur", false, [m("yol", "Adresin devamı", { ipucu: "Örnek: /siparisler?gun={bugun}" })], [], { acik: true }),
  is("http", "http_gonder", "HTTP'ye gönder", "HTTP servisine veri yazar", true, [{ ad: "yontem", etiket: "Yöntem", tip: "secim", varsayilan: "POST", secenekler: ["POST", "PUT", "PATCH", "DELETE"].map((x) => ({ kod: x, ad: x })) }, m("yol", "Adresin devamı"), m("govde", "Gönderilen JSON", { tip: "uzun", ipucu: "Örnek: {\"ad\": \"{adSoyad}\"}. Boşsa kaydın kendisi gönderilir" })]),
  is("mcp", "mcp_cagir", "MCP aracı çalıştır", "Craft'ın ya da bir MCP sunucusunun aracını çalıştırır; yanıtı “sonuç” alanına yazar", true, [{ ad: "arac", etiket: "Araç", tip: "baglantiAraci", ...Z }, m("girdi", "Aracın girdileri", { tip: "uzun", ipucu: "Her satıra bir girdi, örnek: query: {adSoyad}" })]),

  is("klasor", "klasor_listele", "Klasördeki dosyalar", "İzlenen klasördeki dosyaları listeler", false, [ENCOK(500)], [a("dosyaAdi", "Dosya", "metin", "liste.xlsx"), a("boyutKb", "Boyut (KB)", "sayi", "24"), a("degisme", "Değişme günü", "tarih", "2026-12-20")]),
  is("klasor", "klasor_dosya_oku", "Klasörden dosya oku", "Excel ya da CSV dosyasının satırlarını, metin dosyasının yazısını getirir", false, [m("dosyaAdi", "Dosya", { ...Z, ipucu: "Örnek: {dosyaAdi}" }), ENCOK(5000)], [], { acik: true }),
  is("klasor", "klasore_yaz", "Klasöre dosya yaz", "Klasöre metin, CSV veya görsel rapor (PNG/PDF) yazar; aynı adlı dosyanın üstüne yazmaz", true, [m("dosyaAdi", "Dosya adı", { ...Z, ipucu: "Örnek: ozet-{bugun}.txt, rapor-{bugun}.png veya rapor-{bugun}.pdf" }), m("icerik", "Yazı", { tip: "uzun", ipucu: "Metin/CSV dosyası için; görsel rapor yazarken boş bırakılabilir" }), m("raporId", "Görsel rapor eki", { ipucu: "Grafik adımından gelen {raporId}; .png veya .pdf olarak kaydedilir" })], [], { kimlikler: ["raporId"] }),

  is("google", "drive_ara", "Google Drive'da ara", "Kurumsal Drive'daki dosyaları adına göre arar", false, [m("arama", "Aranan"), ENCOK(50)], [a("dosyaId", "Drive numarası"), a("dosyaAdi", "Dosya", "metin", "Kadro.xlsx"), a("adres", "Adres"), a("degisme", "Son değişme", "tarih", "2026-12-20")], { izin: ["google.drive"] }),
  is("google", "drive_dosya_yaz", "Google Drive'a dosya yaz", "Kurumsal Drive'a metin ya da CSV dosyası koyar", true, [m("dosyaAdi", "Dosya adı", Z), m("icerik", "Yazı", { ...Z, tip: "uzun" }), m("klasorId", "Klasör numarası", { ipucu: "Boşsa Google ayarlarındaki varsayılan klasör" })], [], { izin: ["google.drive"], kimlikler: ["klasorId"] }),
  is("google", "google_takvim_oku", "Google Takvim'i oku", "Kurumsal takvimdeki yaklaşan etkinlikleri getirir", false, [{ ad: "gun", etiket: "Önümüzdeki kaç gün", tip: "sayi", varsayilan: 7 }], [a("etkinlik", "Etkinlik", "metin", "Toplantı"), a("baslangic", "Başlangıç", "tarih", "2026-12-20"), a("saat", "Saat", "metin", "10:00"), a("bitis", "Bitiş", "tarih", "2026-12-20"), a("adres", "Adres")], { izin: ["google.takvim"] }),
  is("google", "google_takvime_ekle", "Google Takvim'e ekle", "Kurumsal takvime etkinlik yazar", true, [m("baslik", "Başlık", Z), m("aciklama", "Açıklama", { tip: "uzun" }), m("tarih", "Tarih", { ...Z, ipucu: "YYYY-AA-GG" }), m("saat", "Saat", { ipucu: "09:30 gibi; boşsa tüm gün" }), { ad: "dakika", etiket: "Kaç dakika sürer", tip: "sayi", varsayilan: 60 }], [], { izin: ["google.takvim"] }),
  is("google", "google_tablo_oku", "Google Tablo'yu oku", "Bir Google Tablolar dosyasının satırlarını getirir", false, [SHEET, m("sayfa", "Sayfa adı", { ipucu: "Boşsa bağlantıdaki ya da ilk sayfa" }), ENCOK(5000)], [], { izin: ["google.sheets"], acik: true, kimlikler: ["tablo"] }),
  is("google", "google_tabloya_ekle", "Google Tablo'ya satır ekle", "Bir Google Tablolar sayfasının sonuna satır yazar", true, [SHEET, m("sayfa", "Sayfa adı", { ipucu: "Boşsa bağlantıdaki ya da ilk sayfa" }), m("hucreler", "Hücreler", { ...Z, tip: "uzun", ipucu: "Her satıra bir hücre, soldan sağa" })], [], { izin: ["google.sheets"], kimlikler: ["tablo"] }),
  is("google", "gmail_ara", "Gelen e-postalarda ara", "Kurumsal Gmail kutusunda arar", false, [m("arama", "Aranan", { ...Z, ipucu: "Gmail'deki arama gibi: from:banka newer_than:7d" }), ENCOK(20)], [a("postaId", "E-posta numarası"), a("gonderen", "Gönderen", "metin", "ornek@ornek.com"), a("konu", "Konu", "metin", "Fatura"), a("tarih", "Tarih", "tarih", "2026-12-20"), a("ozet", "Başlangıcı")], { izin: ["google.gmailOku"] }),
  is("google", "gmail_oku", "E-posta oku", "Bir e-postanın yazısını ve eklerinin adlarını getirir", false, [m("postaId", "E-posta numarası", Z)], [a("postaId", "E-posta numarası"), a("gonderen", "Gönderen"), a("konu", "Konu"), a("tarih", "Tarih", "tarih"), a("metin", "Yazısı"), a("ekler", "Ekleri")], { izin: ["google.gmailOku"], kimlikler: ["postaId"] }),
];
const BUL = new Map(BAGLANTI_ISLEMLERI.map((x) => [x.kod, x]));
export const baglantiIslemi = (kod: unknown): BaglantiIslemi | undefined => BUL.get(String(kod));

/** Dışarıdan gelen olaylar; hepsi `baglanti_olayi` tablosundan izlenir. */
const BAG = a("baglanti", "Bağlantının adı", "metin", "Gelen klasörü");
export const BAGLANTI_OLAYLARI: Array<{ kod: string; ad: string; aciklama: string; alanlar: Alan[]; izin: string[] }> = [
  { kod: "gelenEposta", ad: "E-posta geldi", aciklama: "Kurumsal Gmail kutusuna yeni e-posta düşünce (Google ayarlarında gelen e-postaları okuma açık olmalı)", izin: ["google.gmailOku"], alanlar: [a("gonderen", "Gönderen", "metin", "ornek@ornek.com"), a("konu", "Konu", "metin", "Fatura"), a("metin", "Yazısı", "metin", "Merhaba"), a("ekler", "Ekleri", "metin", "fatura.pdf"), a("ekVar", "Eki var", "evet", "EVET"), a("tarih", "Tarih", "tarih", "2026-12-20"), a("postaId", "E-posta numarası")] },
  { kod: "telegramIleti", ad: "Telegram'dan ileti geldi", aciklama: "İzin verilen bir sohbetten botunuza yazılınca", izin: ["baglanti.kullan"], alanlar: [BAG, a("sohbetAdi", "Sohbet", "metin", "İK grubu"), a("sohbet", "Sohbet numarası"), a("gonderen", "Yazan", "metin", "Kullanıcı A"), a("metin", "İleti", "metin", "bugün kim izinli?")] },
  { kod: "klasorDosya", ad: "Klasöre dosya geldi", aciklama: "İzlenen klasöre yeni dosya konunca ya da dosya değişince (bir iki dakika içinde)", izin: ["baglanti.kullan"], alanlar: [BAG, a("dosyaAdi", "Dosya", "metin", "liste.xlsx"), a("boyutKb", "Boyut (KB)", "sayi", "24")] },
  { kod: "webhook", ad: "Webhook çağrıldı", aciklama: "Şirket ağındaki bir program webhook adresinize yazınca; gönderdiği bilgiler alan olur", izin: ["baglanti.kullan"], alanlar: [BAG, a("govde", "Gelen JSON", "metin", "{}")] },
];

// ---------- Ekran ve uçların tipleri ----------
export interface BaglantiAraci { ad: string; baslik: string; aciklama: string; yazan: boolean; /** `yazan` işaretini yönetici elle verdi; yenilemede korunur */ elle?: boolean; sema?: Record<string, unknown> }
export interface TelegramSohbeti { id: string; ad: string; izinli: boolean }
export interface BaglantiOzeti {
  id: number; tur: BaglantiTuru; ad: string; adres: string | null; desen: string | null; baslik: string | null; acik: boolean; /** Kayıtlı gizli alanlar */ sirVar: string[];
  araclar: BaglantiAraci[]; sohbetler: TelegramSohbeti[]; sonBasari: string | null; sonHata: string | null; girisGerekli: boolean;
}
export interface BaglantiCagrisi { id: number; zaman: string; baglanti: string; tur: string; islem: string; yazan: boolean; kullanici: string; ozet: string; tamam: boolean; hata: string | null; ms: number }
