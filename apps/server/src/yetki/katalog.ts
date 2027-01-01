/**
 * Yetki kataloğu: TEK kaynak, kodda sabit. Ağaç: modül > ekran > izin; her iznin Türkçe adı ve kısa açıklaması vardır.
 * Alanlar iki ayrı izindir: "X görme" ve "X değiştirme" (kod: `X` ve `X.degistir`); değiştirme, görme olmadan geçerli sayılmaz.
 * Rol / kullanıcıya izin, İZİN GRUPLARI üzerinden verilir (veritabanında; bkz. cozucu.ts). Katalogda olmayan ya da hiçbir grupça
 * verilmemiş anahtar KAPALIDIR. Yeni eklenen madde, `ima` verilmişse o anahtarı VEREN gruplara bir kez 'ver' ile eklenir
 * (ince taneli anahtar eklemek var olan davranışı bozmaz). YONETICI grubu her zaman tüm etkin maddeleri verir.
 */
import { type Havuz, islem } from "@bordro/db-pg";
import { hazirRolleriKur } from "./hazir-roller.js";

export interface KatalogMaddesi { kod: string; ad: string; aciklama: string; modul: string; ekran: string; gerektirir?: string; ima?: string }

type Satir = [kod: string, ad: string, aciklama: string, ima?: string];
const maddeler: KatalogMaddesi[] = [];
function ekran(modul: string, ekranAdi: string, satirlar: Satir[]): void {
  for (const [kod, ad, aciklama, ima] of satirlar) maddeler.push({ kod, ad, aciklama, modul, ekran: ekranAdi, ...(ima ? { ima } : {}) });
}
/** Alan: "görme" (kod) + "değiştirme" (kod.degistir) çifti. */
function alan(modul: string, ekranAdi: string, kod: string, ad: string, aciklama: string, gormeIma?: string, degistirIma = "personel.yaz"): void {
  maddeler.push({ kod, ad: `${ad} görme`, aciklama, modul, ekran: ekranAdi, ...(gormeIma ? { ima: gormeIma } : {}) });
  maddeler.push({ kod: `${kod}.degistir`, ad: `${ad} değiştirme`, aciklama: `${aciklama} (değiştirme; görme izni olmadan geçerli sayılmaz)`, modul, ekran: ekranAdi, gerektirir: kod, ima: degistirIma });
}

ekran("Ana Sayfa", "Kişisel widget kütüphanesi", [
  ["anasayfa.widgetSil", "Kişisel widget tasarımını silme", "Yalnız kendi widget tasarımını kütüphaneden ve bütün kişisel tuvallerinden tamamen siler."],
]);

// ── Firmalar ─────────────────────────────────────────────────────────────
ekran("Firmalar", "Firma ve şube", [
  ["firma.oku", "Firma / şube / lokasyonları görme", "Firma, şube ve çalışma lokasyonu listelerini görür (modül düzeyi)."],
  ["firma.ekle", "Firma / şube ekleme", "Yeni firma, şube veya lokasyon açar.", "parametre.yaz"],
  ["firma.guncelle", "Firma / şube değiştirme", "Mevcut firma, şube, lokasyon kaydını değiştirir.", "parametre.yaz"],
  ["firma.sil", "Firma / şube silme", "Firma, şube veya lokasyon kaydını siler.", "parametre.yaz"],
]);
ekran("Firmalar", "Lokasyon kataloğu", [
  ["lokasyon.oku", "Lokasyon kataloğunu görme", "Tip, grup, kaynak ve eşleştirme tablolarını görür.", "firma.oku"],
  ["lokasyon.yaz", "Lokasyon kataloğunu düzenleme", "Tip/grup/kaynak tanımlar, eşleştirme kaydeder, Excel'den toplu eşleştirir.", "parametre.yaz"],
]);
// ── Personel ──────────────────────────────────────────────────────────────
ekran("Personel", "Personel listesi ve kartı", [
  ["personel.oku", "Personel kartlarını görme", "Personel listesi ve kartı (modül düzeyi)."],
  ["personel.yaz", "Personel kartını değiştirme (genel)", "Kartta değişiklik yapma yetkisinin genel anahtarı (ince tanelilerle birlikte aranır)."],
  ["personel.ekle", "Personel ekleme", "Yeni personel kartı açar.", "personel.yaz"],
  ["personel.guncelle", "Personel kartını güncelleme", "Mevcut kartı değiştirir.", "personel.yaz"],
  ["personel.sil", "Personel silme", "Personel kartını siler.", "personel.yaz"],
  ["personel.iseGiris", "İşe giriş / yeniden giriş", "İşe giriş işlemi ve yeni istihdam dönemi açar.", "personel.yaz"],
  ["personel.nakil", "Şube nakli", "Personeli başka şubeye aktarır.", "personel.yaz"],
  ["personel.gecmisYaz", "Ücret/istihdam geçmişi düzenleme", "Geçmiş ücret ve istihdam kayıtlarını ekler/siler.", "personel.yaz"],
]);
ekran("Personel", "Kişi kartları", [
  ["kisi.oku", "Kişi kartlarını görme", "TC ile tekil kalıcı kişi kartlarını görür.", "personel.oku"],
  ["kisi.kaydet", "Kişi kartı ekleme / değiştirme", "Kişi kartını oluşturur veya günceller.", "personel.yaz"],
  ["kisi.sil", "Kişi kartı silme", "Hiçbir istihdamı olmayan kişi kartını siler.", "personel.yaz"],
]);
alan("Personel", "Hassas alanlar", "alan.ucret", "Ücret ve devir tutarları", "Ücret, devir matrahı, BES tutarı, avans/icra tutarları");
alan("Personel", "Hassas alanlar", "alan.iban", "IBAN ve banka", "Personel IBAN, banka adı, icra IBAN");
alan("Personel", "Hassas alanlar", "alan.tc", "TC kimlik ve SGK sicil", "TC kimlik no ve SGK sicil no");
alan("Personel", "Hassas alanlar", "alan.saglik", "Sağlık ve engellilik bilgisi", "Engel derecesi, kan grubu (özel nitelikli kişisel veri)", "personel.oku");
alan("Personel", "Hassas alanlar", "alan.iletisim", "İletişim bilgileri", "Telefon, e-posta, adres", "personel.oku");
alan("Personel", "Hassas alanlar", "alan.notlar", "Özlük notları", "Serbest notlar ve kara liste nedeni", "personel.oku");
alan("Personel", "Hassas alanlar", "alan.dogum", "Doğum ve ana-baba bilgisi", "Doğum tarihi, doğum yeri, ana ve baba adı", "personel.oku");
alan("Personel", "Hassas alanlar", "alan.aile", "Medeni durum ve çocuk sayısı", "Evli/bekâr, çocuk sayısı, 0–6 yaş çocuk sayısı (asgari geçim ve istisna hesabı)", "personel.oku");
alan("Personel", "Hassas alanlar", "alan.bes", "BES bilgileri", "BES uygulaması, oran/tutar, çıkış tarihi (tutar için ayrıca ücret izni gerekir)", "personel.oku");
alan("Personel", "Hassas alanlar", "alan.icra", "İcra / nafaka dosya bilgileri", "Alacaklı, dosya no, icra dairesi, açıklama (tutarlar için ayrıca ücret izni gerekir)", "bordro.oku", "bordro.yaz");
// ── Puantaj / izin / avans ────────────────────────────────────────────────
ekran("İzin ve avans", "İzinler", [
  ["izin.oku", "İzin kayıtlarını görme", "İzin, rapor, ücretsiz izin listesi ve yıllık izin hakedişi.", "bordro.oku"],
  ["izin.ekle", "İzin ekleme", "Yeni izin kaydı açar.", "bordro.yaz"],
  ["izin.guncelle", "İzin değiştirme", "İzin kaydını değiştirir.", "bordro.yaz"],
  ["izin.sil", "İzin silme", "İzin kaydını siler.", "bordro.yaz"],
]);
ekran("İzin ve avans", "Avanslar", [
  ["avans.oku", "Avansları görme", "Avans listesi.", "bordro.oku"],
  ["avans.ekle", "Avans ekleme", "Yeni avans girer; kesinti ayında bordroya otomatik işlenir.", "bordro.yaz"],
  ["avans.guncelle", "Avans değiştirme", "Avans kaydını değiştirir.", "bordro.yaz"],
  ["avans.sil", "Avans silme", "Avans kaydını siler.", "bordro.yaz"],
]);
ekran("Puantaj", "Puantaj ve PDKS", [
  ["puantaj.oku", "Puantaj tablosunu görme", "PDKS puantaj, kırpma ve kadro önerilerini görür.", "bordro.oku"],
  ["puantaj.yaz", "Puantaj / PDKS düzenleme", "PDKS içe aktarır, düzeltme ve kırpma onayı verir.", "bordro.yaz"],
  ["mesai.oku", "Mesai hesabını görme", "Mesai Hesabı listeleri ve depo.", "bordro.oku"],
  ["mesai.onayla", "Mesaiyi bordroya onaylama", "Önerilen fazla mesaiyi onaylayıp bordroya işler / geri alır.", "bordro.yaz"],
  ["mesai.geriAl", "Mesai onayını geri alma", "Bordroya işlenmiş mesai onayını geri alır.", "mesai.onayla"],
  ["puantaj.kirpmaOnayla", "Kırpma ve kadro önerisini onaylama", "PDKS kırpma günlerini ve kadro lokasyonu önerilerini onaylar / reddeder.", "puantaj.yaz"],
  ["eksikgun.onayla", "Eksik gün onaylama", "Eksik gün önerisini onaylayıp bordroya işler.", "puantaj.yaz"],
  ["eksikgun.geriAl", "Eksik gün onayını geri alma", "Onaylanmış eksik gün kaydını geri alır.", "puantaj.yaz"],
]);
// ── Aylık bordro ──────────────────────────────────────────────────────────
ekran("Aylık bordro", "Bordro ekranı", [
  ["bordro.oku", "Bordroyu görme", "Aylık bordro ve geçmiş (modül düzeyi)."],
  ["bordro.yaz", "Bordro dönemini düzenleme", "Puantaj/ödeme/kesinti girişi; dönem düzenleme kilidini alabilir."],
  ["bordro.donemAc", "Yeni dönem açma", "Yeni bordro dönemi açar.", "bordro.yaz"],
  ["bordro.kilitle", "Ayı kilitleme / kilit açma", "Bordro ayını kapatır ve açar (yıl kilidi dahil)."],
  ["odeme.oku", "İkinci ödeme takibini görme", "1. / 2. ödeme tablosu.", "bordro.oku"],
  ["odeme.yaz", "Ödeme sabitleme ve düzeltme", "1. ödemeyi sabitler/açar, eksi farkı çözer, kalem sırasını değiştirir.", "bordro.yaz"],
  ["cikis.oku", "İşten çıkış hesabını görme", "Kıdem / ihbar / izin ücreti önizlemesi.", "bordro.oku"],
  ["cikis.yaz", "İşten çıkış kaydetme", "Çıkış kaydı yazar / siler, kartı günceller.", "bordro.yaz"],
  ["motor.hesapla", "Hızlı hesap", "Hesap motorunu serbest girdiyle çalıştırır (kayıt yazmaz).", "bordro.oku"],
]);
ekran("Aylık bordro", "Çıktılar", [
  ["cikti.dokum", "Bordro dökümü alma", "Bordro dökümü (PDF / Excel).", "rapor.oku"],
  ["cikti.pusula", "Ücret pusulası alma", "Ücret pusulası (PDF).", "rapor.oku"],
  ["cikti.icmal", "İcmal alma", "SGK / muhtasar / maliyet icmalleri.", "rapor.oku"],
  ["cikti.banka", "Banka ödeme listesi alma", "IBAN içerir; ayrıca IBAN alan izni gerekir.", "rapor.oku"],
  ["cikti.cikis", "Çıkış dökümü alma", "İşten çıkış hesap dökümü.", "rapor.oku"],
  ["cikti.beyanname", "Beyanname XML alma", "APHB ve MUHSGK XML dosyaları.", "rapor.oku"],
]);
ekran("Beyannameler", "APHB / MUHSGK", [
  ["beyanname.oku", "Beyanname verisini görme", "APHB ve MUHSGK özet verileri.", "rapor.oku"],
]);
// ── Tanımlar ──────────────────────────────────────────────────────────────
ekran("Tanımlar", "Yasal parametre ve tanımlar", [
  ["parametre.yaz", "Tanım ve yasal parametre değiştirme", "Ödeme/kesinti tanımları; yasal parametre değişikliği çift onaylı talep ile (ikinci onaylayan firma müdürü)."],
]);
// ── Finans / muhasebe / hukuk / rapor ─────────────────────────────────────
ekran("Finans", "Ödeme planı ve maaş listesi", [
  ["finans.oku", "Finans verisini görme", "Ödeme planı, maaş listesi."],
  ["finans.yaz", "Finans kaydı girme", "Ödeme ekler, ödendi işaretler, dekont girer."],
]);
ekran("Muhasebe", "Tahakkuk ve maliyet", [
  ["muhasebe.oku", "Muhasebe / maliyet verisini görme", "Tahakkuk, konsolide maliyet, mağaza reel maliyet."],
  ["muhasebe.indir", "Muhasebe Excel paketlerini indirme", "Aylık kapanış ve yıllık maliyet Excel dosyaları.", "muhasebe.oku"],
  ["muhasebe.yaz", "Muhasebe kaydı girme", "Ticari ve yan hak maliyet girişleri."],
]);
ekran("Bordro", "Prim", [
  ["prim.oku", "Prim tablosu ve raporlarını görme", "Kişi primleri, mağaza başarısı, iade raporu ve sayım borçları (tüm firmalar; ücret görme izni de gerekir).", "bordro.oku"],
  ["prim.yaz", "Prim düzenleme", "Dosya aktarır, hücre değiştirir, satır eşleştirir, sayım kesintisini seçer.", "prim.oku"],
  ["prim.parametre", "Prim parametrelerini değiştirme", "Yeni dönem açar; prim oran, tutar ve sınırlarını değiştirir.", "prim.oku"],
  ["prim.gonder", "Primi bordroya önerme", "Bordroya öneri gönderir ve onaylanmamış öneriyi geri çeker (bordro onayı ayrı izindir).", "prim.oku"],
]);
ekran("Yan Haklar", "Multinet / Yemek Kartı", [
  ["multinet.oku", "Multinet yükleme listesi, bakiye defteri ve tarifeyi görme", "Aylık yükleme listesi, bakiye defteri ve tarife (kişi tutarları dahil).", "muhasebe.oku"],
  ["multinet.yaz", "Multinet mahsup girme", "Kişi bazında manuel mahsup bakiyesi girer.", "muhasebe.yaz"],
  ["multinet.onayla", "Multinet yüklemesini onaylama / maliyete aktarma", "Yükleme listesini onaylar, geri alır ve maliyet kaydına aktarır.", "muhasebe.yaz"],
  ["multinet.kartgor", "Multinet kart numaralarını tam görme", "Kart numaralarının tamamını görür (izin yoksa yalnız son 4 hane)."],
  ["multinet.kartyaz", "Multinet kart numarası girme / Excel'den alma", "Kişiye kart numarası yazar, değiştirir, toplu alır."],
  ["multinet.yukle", "Multinet yükleme Excel'ini indirme", "Onaylı aylık listeden Multinet kart yükleme dosyasını üretir (kart numaraları dosyada tam yer alır)."],
]);
ekran("Yan Haklar", "Yol, sağlık, araç, GSM, lojman ve destekler", [
  ["yanhak.oku", "Yan hakları görme", "Yol, yakıt, sağlık sigortası, hediye ve destek, araç, GSM, lojman kayıtları, aylık maliyet ve hak kuralları. Kişi tutarları göründüğü için ücret görme izni de gerekir.", "muhasebe.oku"],
  ["yanhak.yaz", "Yan hak kaydı girme", "Varlık, zimmet, gider, hak, zeyil, destek ve kural ekler, değiştirir, siler; Excel'den alır.", "muhasebe.yaz"],
  ["yanhak.aktar", "Yan hakları maliyete aktarma / bordroya önerme", "Aylık toplamı Konsolide Maliyet'e yazar; nakit hakları bordroya önerir (bordro onayı ayrı izindir).", "muhasebe.yaz"],
]);
ekran("Taşeron", "Taşeron personel takibi", [
  ["taseron.oku", "Taşeron takibini görme", "Taşeron firmalar, sözleşme, puantaj, fatura ve SGK mutabakatı (taşeron personel bordroda hesaplanmaz).", "bordro.oku"],
  ["taseron.yaz", "Taşeron kaydı girme", "Taşeron, sözleşme/parametre, puantaj, fatura ve SGK listesi kaydeder; dosya yükler.", "bordro.yaz"],
]);
ekran("Ofis Araçları", "Dokümanlar", [
  ["dokuman.oku", "Dokümanları görme", "Word, Excel ve PDF dokümanlarını ve sürüm geçmişini görür, indirir (firmaya özel dokümanlar için firma erişimi gerekir).", "firma.oku"],
  ["dokuman.yaz", "Doküman ekleme ve sürüm yükleme", "Doküman ekler, yeni sürüm yükler, eski sürüme döner, yeniden adlandırır, siler.", "firma.oku"],
]);
ekran("Ofis Araçları", "Takvim", [
  ["takvim.oku", "Ofis takvimini görme", "Tüm takvimi açar: ofis etkinlikleri, üyesi olduğu alanların etkinlik ve görevleri, resmî tatiller. İzin, ödeme vadesi, hukuki süre ve personel tarihleri ayrıca kendi izinlerine (izin.oku, finans.oku, hukuk.oku, personel.oku, alan.dogum) ve firma erişimine göre görünür; kişisel alanlar hiçbir zaman başkasına görünmez."],
  ["takvim.yaz", "Ofis etkinliği ekleme", "Ofis takvimine etkinlik ekler, değiştirir, siler.", "takvim.oku"],
]);
ekran("Ofis Araçları", "Otomasyon", [
  ["otomasyon.oku", "Otomasyon akışlarını ve çalışma geçmişini görme", "Erişebildiği firmaların akışlarını, çalışma geçmişini ve onay kutusunu görür. Çalışmadaki kayıtların içeriği için akışın okuduğu bilgilerin izinleri, tutarlar için alan.ucret ayrıca gerekir.", "firma.oku"],
  ["otomasyon.yaz", "Otomasyon akışı kurma ve yayımlama", "Akış çizer, dener, yayımlar, açar, kapatır, siler. Akış, yayımlayanın yetkisiyle çalışır; yayımlayanda olmayan izni isteyen akış yayımlanmaz. Görev, belge, takvim, not, kanal iletisi ve uyarı onaysız yapılabilir; e-posta, ödeme, izin, avans ve bordro adımları her zaman onay bekler.", "otomasyon.oku"],
  ["otomasyon.onayla", "Otomasyonun sorduklarını yanıtlama", "Onay kutusunda kendisine ya da herkese sorulan işleri onaylar, reddeder, soruları yanıtlar. Onaylanan iş onaylayanın kendi yetkisiyle yapılır (ör. ödeme için finans.yaz).", "otomasyon.oku"],
]);
ekran("Ofis Araçları", "Google Workspace servisleri", [
  ["google.oku", "Google bağlantı durumunu görme", "Kurumsal Google servislerinin bağlı olup olmadığını görür (ayar ve sırları görmez)."],
  ["google.gmail", "Kurumsal Gmail ile e-posta gönderme", "Kullanıcı onayıyla kurumsal Workspace hesabından e-posta gönderir."],
  ["google.drive", "Kurumsal Google Drive kullanma", "Drive klasör/dosyalarını listeler ve dokümanları Drive'a yükler."],
  ["google.takvim", "Kurumsal Google Takvim kullanma", "Ofis takvimini Google Takvim ile eşitler ve etkinlikleri görür."],
  ["google.sheets", "Kurumsal Google Sheets kullanma", "Raporları Google Sheets'e aktarır ve özel Google Sheets tablolarını okur."],
  ["google.gmailOku", "Kurumsal Gmail kutusunu okuma", "Otomasyon, asistan ve agentlar bu izinle kurumsal kutuya gelen e-postaları arar ve okur. Ayrıca Ayarlar > Google Workspace'te bu servis açılmalıdır."],
]);
ekran("Çalışma alanları", "Kişisel ve ekip alanları", [
  ["calisma.oku", "Çalışma alanlarını kullanma", "Kendi kişisel alanını açar; üyesi olduğu ekip alanlarında görev, not ve dosyayı üyelik yetkisi kadar kullanır. Bordro verisi görmek anlamına gelmez.", "firma.oku"],
  ["calisma.ekipYonet", "Ekip alanı kurma ve üyelerini belirleme", "Ekip çalışma alanı açar, siler, üyelerini ve yetkilerini (görüntüle / düzenle) belirler. Kişisel alanı herkes kendisi açar; bu izin gerekmez.", "kullanici.yonet"],
]);
ekran("Veri Modeli", "Model, Keşfet ve kayıtlı sorgular", [
  ["model.oku", "Veri Modelini kullanma", "Model tablolarını görür, Keşfet'te sorgu kurar ve kayıtlı sorguları açar. Hangi tablo ve alanı gördüğü ilgili modül ve alan izinlerine bağlıdır (örn. ücret için alan.ucret); firma kapsamı da uygulanır.", "bordro.oku"],
  ["model.yaz", "Model sorgusu kaydetme", "Kendi sorgusunu kaydeder; düzenleme yetkisi olduğu çalışma alanına sorgu bağlar.", "bordro.yaz"],
]);
ekran("Hukuk işleri", "İcra, nafaka, arabuluculuk", [
  ["hukuk.oku", "Hukuki takip verisini görme", "İcra/nafaka dosyaları, arabuluculuk, yaklaşan süreler."],
  ["hukuk.yaz", "Hukuki takip kaydı girme", "Dosya ve vade kaydeder."],
]);
ekran("Veri Aktarımı", "Veri Kaynakları", [
  ["kaynak.oku", "Veri kaynaklarını görme", "Bağlı kaynakları, bağlantı durumunu ve klasöre gelen dosyaların listesini görür; içeriği görmez.", "personel.yaz"],
  ["kaynak.isle", "Veri kaynağı dosyasını açma ve işaretleme", "Dosyayı ilgili aktarım ekranında açar, işlendi ya da atlandı diye işaretler (o ekranın yazma izni de gerekir). Dosya seçme menüsünde veri kaynaklarını gösterir (TC ve ücret görme izniyle).", "personel.yaz"],
  ["kaynak.yaz", "Veri kaynağı tanımlama", "Klasör, Excel dosyası, veritabanı, Google Sheets, REST API, e-posta ve Synology bağlantılarını tanımlar, dener, siler."],
]);
ekran("Veri Aktarımı", "Belge Okuyucu", [
  ["belgeoku.oku", "Gelen belgeleri görme", "Belge listesini ve şablonları görür. Belgenin içeriği için ayrıca TC/sicil ve ücret görme izni gerekir.", "personel.yaz"],
  ["belgeoku.yaz", "Belge yükleme ve onaylama", "Dosya yükler, şablon seçer, okunan satırları onaylar ya da belgeyi yok sayar. Kayıt için hedef ekranın kendi yazma izni de gerekir.", "personel.yaz"],
  ["belgeoku.sablon", "Belge şablonu tanımlama", "Hangi alanın belgenin neresinden okunacağını belirler, şablonu değiştirir ve siler.", "personel.yaz"],
]);
ekran("Veri Aktarımı", "SGK iş göremezlik raporları", [
  ["sgkrapor.oku", "SGK iş göremezlik raporlarını görme", "Veri Kaynakları klasöründen okunan resmî rapor kayıtlarını (TC, rapor günleri, vaka) görür; TC için ayrıca TC/sicil görme izni gerekir. Sağlık verisidir.", "personel.oku"],
]);
ekran("Personel", "Organizasyon", [
  ["org.oku", "Organizasyon yapısını görme", "Departman, birim, görev, görev tanımı ve kontrol listelerini görür.", "personel.oku"],
  ["org.yaz", "Organizasyon yapısını düzenleme", "Departman/birim/görev açar ve değiştirir, görev tanımı taslağı yazar.", "personel.yaz"],
  ["org.sil", "Organizasyon kaydı silme", "Kullanılmayan departman/birim/görev kaydını siler."],
  ["org.onayla", "Görev tanımını onaylama / yürürlüğe alma", "Görev tanımı sürümünü onaylar, yürürlüğe alır ya da arşivler (hazırlayan kendi tanımını onaylayamaz)."],
]);
ekran("Personel", "Kariyer ve yedekleme", [
  ["kariyer.oku", "Performans notu, kariyer ve yedekleme planını görme", "Performans notlarını, kariyer basamaklarını, terfi adaylarını, yedekleme planını ve işten ayrılma oranını görür. Tutarlar için alan.ucret ayrıca gerekir.", "personel.yaz"],
  ["kariyer.yaz", "Performans notu, kariyer ve yedekleme planı girme", "Not girer; kariyer basamağı, kritik görev ve aday ekler, değiştirir, siler. Kimsenin görevini ya da ücretini değiştirmez.", "personel.yaz"],
]);
ekran("Personel", "İş analizi", [
  ["isa.oku", "İş analizini görme", "Süreç, thread, pipeline ve iş analizi raporunu görür.", "org.oku"],
  ["isa.yaz", "İş analizi kaydı girme", "Süreç, thread ve pipeline açar, değiştirir.", "org.yaz"],
  ["isa.sil", "İş analizi kaydı silme", "Kullanılmayan süreç, thread ve pipeline kaydını siler."],
]);
ekran("Raporlar", "Rapor Merkezi", [
  ["rapor.oku", "Raporları çalıştırma", "Rapor Merkezi ve ana sayfa özetleri."],
  ["rapor.indir", "Raporu Excel / PDF indirme", "Rapor Merkezi çıktılarını dosya olarak indirir.", "rapor.oku"],
  ["rapor.sablon", "Ortak rapor şablonlarını kaydetme ve silme", "Rapor Merkezi'nde sütun şablonu kaydeder / siler (şablonu kullanmak için gerekmez; ortak ayardır, bordro verisini değiştirmez)."],
]);
ekran("Yapay zekâ", "Asistan", [
  ["ai.kullan", "Asistanı kullanma", "Program içinde soru sorar. Asistan ve herkese açık agentlar kullanıcının kendi yetkisiyle çalışır; asistan yalnız okur, agentın yapacağı işler AI > Agentlar ekranındaki ayara göre onaya düşer. ad ve ücret yapay zekâ servisine gider, TC ve IBAN gitmez."],
]);
ekran("Yapay zekâ", "Modeller", [
  ["baglanti.kullan", "Dış bağlantıları kullanma", "Notion, Craft, Miro, Telegram, HTTP, klasör ve MCP bağlantılarını akışlarda, asistanda ve agentlarda kullanır. TC ve IBAN bu servislere gitmez; her çağrı kayda geçer."],
  ["ai.yonet", "Agent, skill, araç ve modelleri yönetme", "Skill, araç ve agent yazar; asistanın ve agentların neyi kullanacağını seçer. Model servislerini, anahtarları, yerel modelleri ve dış bağlantıları (Notion, Craft, Miro, Telegram ve diğerleri) ekler, değiştirir, kaldırır. Kayıtlı anahtar görünmez. Varsayılan yalnız Yönetici."],
]);
// ── Yönetim ───────────────────────────────────────────────────────────────
ekran("Yönetim", "Kullanıcı ve yetki", [
  ["kullanici.yonet", "Kullanıcı yönetimi", "Kullanıcı açma/kapama, parola sıfırlama, firma yetkisi, oturum sonlandırma."],
  ["yetki.yonet", "Rol ve yetki yönetimi", "Özel rol oluşturma, rol izinlerini ve kişiye özel istisnaları değiştirme."],
  ["yedek.yonet", "Yedek yönetimi", "Yedek durumu, alma ve geri yükleme."],
  ["sistem.kontrol", "Veri kontrolünü çalıştırma", "Ayarlar > Veri kontrolü: tutarlılık kuralları (yalnız okur; kayıt kimlikleri gösterir).", "yedek.yonet"],
  ["sistem.gunluk", "Sunucu günlüğünü görme", "Ayarlar > günlük ve yönetim sayfası > Kayıtlar: parola, belirteç, TC, IBAN, e-posta, telefon, IP ve kullanıcı adları silinmiş kayıtlar.", "yedek.yonet"],
  ["sql.calistir", "Salt okunur SQL ekranı (Database)", "Tüm firmaları görür; yalnız SELECT. Ayrıca tüm firmalara ve tüm hassas alan izinlerine sahip olmak ve sunucuda salt okunur rolün kurulu olması gerekir. Varsayılan yalnız Yönetici."],
  ["api.yonet", "Dış API yönetimi", "API'yi açar/kapatır, uygulama anahtarı üretir ve iptal eder, istek günlüğünü görür. Ayrıca tüm firmalara yetki gerekir. Varsayılan yalnız Yönetici."],
  ["google.yonet", "Google Workspace bağlantısını yönetme", "Kurumsal Google Workspace OAuth ayarlarını yapar, hesabı bağlar/keser, varsayılanları seçer ve işlem günlüğünü görür. Tüm firmalara yetki gerekir; varsayılan yalnız Yönetici."],
  ["denetim.oku", "Denetim izini okuma", "Kim neyi ne zaman değiştirdi."],
]);

export const KATALOG: readonly KatalogMaddesi[] = maddeler;
export const KATALOG_KODLARI: ReadonlySet<string> = new Set(maddeler.map((m) => m.kod));
export const katalogMaddesi = (kod: string): KatalogMaddesi | undefined => maddeler.find((m) => m.kod === kod);

/** Katalog ağacı (istemci için): modül > ekran > maddeler, katalog sırasıyla. */
export function katalogAgaci(): Array<{ modul: string; ekranlar: Array<{ ekran: string; maddeler: KatalogMaddesi[] }> }> {
  const sonuc: Array<{ modul: string; ekranlar: Array<{ ekran: string; maddeler: KatalogMaddesi[] }> }> = [];
  for (const m of maddeler) {
    let mo = sonuc.find((x) => x.modul === m.modul);
    if (!mo) { mo = { modul: m.modul, ekranlar: [] }; sonuc.push(mo); }
    let ek = mo.ekranlar.find((x) => x.ekran === m.ekran);
    if (!ek) { ek = { ekran: m.ekran, maddeler: [] }; mo.ekranlar.push(ek); }
    ek.maddeler.push(m);
  }
  return sonuc;
}

/** Verilen anahtarlara, `ima` zinciriyle bağlı ince taneli anahtarları ekler (testlerde ve geçişte aynı davranışı sağlar). */
export function imaGenislet(anahtarlar: Iterable<string>): string[] {
  const k = new Set(anahtarlar);
  let degisti = true;
  while (degisti) {
    degisti = false;
    for (const m of maddeler) if (m.ima && k.has(m.ima) && !k.has(m.kod)) { k.add(m.kod); degisti = true; }
  }
  return [...k];
}

/**
 * Katalogu `izin` tablosuna eşitler (açılışta çağrılır; idempotent).
 * - Yeni madde: eklenir; `ima` varsa o anahtarı 'ver' ile içeren gruplara aynı şekilde eklenir.
 * - Katalogdan kalkan madde: silinmez, `aktif = false` olur (etkin izin sayılmaz).
 * - YONETICI grubu: tüm etkin maddeler 'ver' (yasak satırı kalmaz).
 */
export async function katalogEsitle(db: Havuz): Promise<{ eklenen: number; pasif: number }> {
  return islem(db, async (q) => {
    const var_ = new Set((await q.query<{ kod: string }>("SELECT kod FROM izin")).rows.map((r) => r.kod));
    let eklenen = 0;
    for (const [i, m] of maddeler.entries()) {
      const v = [m.kod, m.aciklama, m.ad, m.modul, m.ekran, m.gerektirir ?? null, i];
      if (!var_.has(m.kod)) {
        await q.query("INSERT INTO izin (kod, aciklama, ad, modul, ekran, gerektirir, sira, aktif) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE)", v);
        eklenen++;
        if (m.ima) await q.query("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT grup_id, $1, 'ver' FROM izin_grubu_izin WHERE izin_kod = $2 AND durum = 'ver' ON CONFLICT DO NOTHING", [m.kod, m.ima]);
      } else {
        await q.query("UPDATE izin SET aciklama=$2, ad=$3, modul=$4, ekran=$5, gerektirir=$6, sira=$7, aktif=TRUE WHERE kod=$1", v);
      }
    }
    const pasif = (await q.query("UPDATE izin SET aktif = FALSE WHERE aktif AND kod <> ALL($1::text[])", [[...KATALOG_KODLARI]])).rowCount ?? 0;
    // Bir kerelik geçiş: sağlık/iletişim/notlar izinleri önceden vardı ama kayıt kanalında zorlanmıyordu (herkes personel.oku ile görüyordu).
    // Zorlama açılırken mevcut grupların etkin yetkisi aynı kalsın diye, personel.oku (görme) / personel.yaz (değiştirme) verenlere eklenir.
    // Yasak satırlarına dokunulmaz (ON CONFLICT DO NOTHING). Yönetici bu işaretten sonra grubu isterse kaldırabilir; işaret tekrarını önler.
    if (!(await q.query("SELECT 1 FROM ayar WHERE anahtar = 'katalog_geri_doldur_alanlar_v1'")).rowCount) {
      await q.query(`INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum)
        SELECT g.grup_id, k.kod, 'ver' FROM izin_grubu_izin g
          JOIN (VALUES ('alan.saglik','personel.oku'),('alan.iletisim','personel.oku'),('alan.notlar','personel.oku'),
                       ('alan.saglik.degistir','personel.yaz'),('alan.iletisim.degistir','personel.yaz'),('alan.notlar.degistir','personel.yaz')) AS k(kod, kaynak)
            ON g.izin_kod = k.kaynak AND g.durum = 'ver'
          JOIN izin i ON i.kod = k.kod
        ON CONFLICT (grup_id, izin_kod) DO NOTHING`);
      await q.query("INSERT INTO ayar (anahtar, deger) VALUES ('katalog_geri_doldur_alanlar_v1', '1') ON CONFLICT (anahtar) DO NOTHING");
    }
    // Bir kerelik geçiş: rapor.sablon yeni izin. Yalnız rapor görüp hiçbir şey yazamayan (görüntüleme) gruplar kapalı kalır; rapor.oku ile birlikte
    // bordro/muhasebe/personel yazma izni olan (rapor hazırlayan) gruplara verilir. Var olan yasak satırlarına dokunulmaz (ON CONFLICT DO NOTHING).
    if (!(await q.query("SELECT 1 FROM ayar WHERE anahtar = 'katalog_geri_doldur_rapor_sablon_v1'")).rowCount) {
      await q.query(`INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum)
        SELECT DISTINCT r.grup_id, 'rapor.sablon', 'ver' FROM izin_grubu_izin r
          JOIN izin_grubu_izin y ON y.grup_id = r.grup_id AND y.durum = 'ver' AND y.izin_kod IN ('bordro.yaz', 'muhasebe.yaz', 'personel.yaz')
          JOIN izin i ON i.kod = 'rapor.sablon'
         WHERE r.izin_kod = 'rapor.oku' AND r.durum = 'ver'
        ON CONFLICT (grup_id, izin_kod) DO NOTHING`);
      await q.query("INSERT INTO ayar (anahtar, deger) VALUES ('katalog_geri_doldur_rapor_sablon_v1', '1') ON CONFLICT (anahtar) DO NOTHING");
    }
    const yg = (await q.query<{ id: number }>("SELECT id FROM izin_grubu WHERE kod = 'G_YONETICI'")).rows[0];
    if (yg) {
      await q.query("INSERT INTO izin_grubu_izin (grup_id, izin_kod, durum) SELECT $1, kod, 'ver' FROM izin WHERE aktif ON CONFLICT (grup_id, izin_kod) DO UPDATE SET durum = 'ver'", [yg.id]);
    }
    return { eklenen, pasif };
  }).then(async (sonuc) => { await hazirRolleriKur(db); return sonuc; });
}
