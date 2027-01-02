# Bağlantılar (connector)

**Access raporlaması:** AI bağlantılarından bağımsız, firma kapsamlı salt okunur ODBC bağlantısıdır. Göç 0108 ve hesap açma/kapatma aracı hazır; gerçek Access bağlantısı henüz denenmedi. Kurulum: [Access ile özel sorgu ve rapor](access-raporlama.md).

**Durum:** Google Drive yedek kopyası, Google Workspace, veri kaynakları, dış API/MCP (deneme) ve **AI > Bağlantılar** ekranı (Notion, Craft, Miro, Telegram, MCP sunucusu, HTTP servisi, klasör, webhook) yazıldı; durumları `/admin` > Bağlantılar bölümünde görünür. Yeni bağlantılar sahte servislerle sınandı, gerçek hesaplarla henüz denenmedi. Sunucu uyarılarını e-posta/Telegram ile gönderme ve Multinet **planlı**. Sunucu iki yönde dış sistemlerle konuşur. Metin'e göre bağlantılar için veri kısıtı sorun değildir; **TC ve IBAN gönderilmez, ad ve ücret gidebilir** (Metin, 29 Aralık 2026).

## Yön 1: sunucu MCP sunucusu olur
Dış bir yapay zekâ aracı (Claude vb.) sunucuyu **salt okunur** sorgular. İlk araçlar: `server.status`, `backup.list`, `jobs.failed`, `logs.errors`, `metrics.recent`. Varsayılan kapalıdır; yalnız Yönetici açar. Uç: `/api/v1/mcp` (deneme sürümü yazıldı, bkz. `apps/server/src/api/mcp.ts`). Kimlik anahtarla, her çağrı günlüğe yazılır. AÇIK: şirketin kendi imzaladığı sertifikasıyla bağlantı (`NODE_EXTRA_CA_CERTS` gerekebilir) denenmedi.

## Yön 2: sunucu istemci olur
| Öncelik | Bağlantı | Ne için |
|---|---|---|
| 1 | Claude (Anthropic) | Program içi asistan (yazıldı; API anahtarı `integrations\anthropic-api-key` ya da yalnız üyelik sahibi için `integrations\claude-oauth-token`) |
| 1 | ChatGPT, OpenAI, yerel model | Asistanın modelleri; AI > Modeller ekranından eklenir |
| 1 | Google Drive | Yedek ikinci kopyası |
| 2 | Notion, Craft, Miro | Sayfa, tablo, belge ve pano okuma/yazma (yazıldı, AI > Bağlantılar) |
| 2 | Telegram | Seçilen sohbete ileti, gelen iletiyle akış başlatma (yazıldı) |
| 2 | Google Takvim, Tablolar, Drive, gelen e-posta | Akışlarda ve agentlarda okuma/yazma (yazıldı) |
| 2 | MCP sunucusu, HTTP servisi, klasör, webhook | Listede olmayan programlar için genel kapılar (yazıldı) |
| 3 | Sunucu uyarılarını e-posta/Telegram ile gönderme | Planlı; şimdilik uyarılar ekranda |
| 3 | Multinet | Yemek kartı verisi (planlı) |

## AI > Bağlantılar
Ekran `ai.yonet` ister. Bağlantı ekrandan eklenir; anahtar şifreli saklanır (`baglanti.sir`, `kaynak/gizli.ts`) ve hiçbir yanıtta, günlükte, denetim izinde görünmez. Adresi değişen bağlantının anahtarı yeniden yazılır, eski anahtar yeni adrese gitmez.

Açılan bağlantı üç yerde kendiliğinden görünür: otomasyonda adım ve tetikleyici, asistanda okuyan araç, agentlarda okuyan ve yazan araç. Kullanmak `baglanti.kullan` ister (Google işleri kendi `google.*` iznini ister).

- **Notion:** ara, sayfa/tablo oku, sayfa aç, sayfaya ekle, tabloya satır ekle. Yalnız Notion'da bağlantıya açılan sayfalar görünür.
- **Craft ve MCP sunucusu:** araçları servis verir; “Dene ve araçları yenile” listeyi günceller. Okuma olduğunu söylemeyen araç yazan sayılır, ekrandan düzeltilir. Anahtarsız serviste “Giriş yap” (OAuth) kullanılır. AÇIK: bazı servisler şirket içi `http://` adresine dönüşü kabul etmeyebilir; o durumda programa `https` ile girilip denenir ya da servisin anahtarı kullanılır.
- **Miro:** pano ara, oku, aç; yapışkan not ve kart ekle. Yeni öğeler var olanların altına konur.
- **Telegram:** yalnız izin verilen sohbete yazar, yalnız oradan gelen ileti saklanır ve akış başlatır. Yeni sohbet bir dakika içinde ekranda izinsiz olarak görünür.
- **HTTP servisi:** istek yalnız kök adresin altına gider, yönlendirme izlenmez.
- **Klasör:** izler, Excel/CSV/metin okur, yeni dosya yazar; var olan dosyayı değiştirmez ve silmez. Klasör şirket içinde sayılır, TC ve IBAN maskelenmez; bu yüzden OneDrive ya da Drive ile eşitlenen klasör seçilmemelidir. Programın kendi yazdığı dosya olay sayılmaz. Bağlantı kapalıyken konan dosyalar, açılınca olay olmaz.
- **Webhook:** adres bir kez gösterilir, veritabanında yalnız özeti durur. Yalnız şirket ağından, dakikada en çok 120 çağrı. `Idempotency-Key` başlığı aynı çağrının iki kez işlenmesini önler. Cihaz onayı açıksa çağıran bilgisayar da onaylı olmalıdır. Sunucunun önüne aynı makinede vekil ya da tünel konursa bütün istekler içeriden gelmiş görünür ve ağ denetimi işlemez; böyle bir kurulumda webhook açılmamalıdır.
- **Gelen e-posta:** Ayarlar > Google Workspace'te “Gelen e-postaları okuma” açılıp hesap yeniden bağlanır (`gmail.readonly`). Kutu yalnız, sahibinin izni olan açık bir akış bu olayı kullanıyorsa izlenir; akış kapalıyken gelen postalar sonradan işlenmez. Bir turda en çok 1000 posta alınır, fazlasının eskileri atlanır.

Agentın bağlantılara yazması agentın serbestlik ayarına bağlıdır. İstisna: Google Tablo'ya yazma her zaman Onay kutusu'na düşer, çünkü hedef tablonun adresi serbesttir ve dışarıdan gelen kandırıcı bir yazı veriyi yabancı tabloya yönlendirebilir. Servisten dönen yazı da modele gitmeden TC ve IBAN'dan arındırılır.

AÇIK: gelen e-posta metninin 30 gün saklanması ve ad ile ücretin yurt dışındaki servislere gitmesi için KVKK aydınlatma ve aktarım dayanağı hukukçuya sorulmalı.

Gelen olaylar 30 gün (`baglanti_olayi`), çağrı kaydı 90 gün (`baglanti_gunlugu`) saklanır. Çağrı kaydı kimin, ne zaman, hangi alanları gönderdiğini yazar; içeriği yazmaz.

Kod: katalog `packages/db/src/akis/baglanti.ts`; uygulama `apps/server/src/baglanti/` (tek kapı `islemler.ts`: izin, TC/IBAN süzgeci, çağrı kaydı); uçlar `rotalar/dis-baglanti.ts`; agent araçları `ai/baglanti-araclari.ts`. Yeni iş eklemek için kataloğa tanım, `baglanti/` altına uygulama yazılır; ekran, akış adımı ve araç kendiliğinden oluşur.

`/admin` > Bağlantılar her bağlantının durumunu ve son hatasını gösterir (yalnız okur, `rotalar/baglantilar.ts`); bağlantı kapatılınca sistem diğer işleyişini etkilemez (program bağlantısız eksiksiz çalışır).

## Ortak kurallar
- Bağlantı **önerir ya da taşır**, bordro hesabı yapmaz ve bordroya yazmaz.
- Dışarı giden her çağrı kayıtlıdır (kim, ne zaman, hangi veri türü).
- Yazma yapan bağlantı (ör. Drive'a yedek) yalnız şifreli paket gönderir.
- Dış API (`features.api`) bağlantılardan bağımsızdır: başka programların TT Persis verisini salt okuması için anahtar bazlı uçlardır; ad, TC, IBAN, ücret, vergi, SGK sicil numarası hiçbir uçta yoktur.
