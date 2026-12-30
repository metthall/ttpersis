# Sunucu mimarisi

**Durum (29 Aralık 2026):** ayar düzeni, `TTPersisDb` ve `TTPersis` hizmet kurulumları yazıldı; 20:00 yedeği yazıldı (menü 9 > 10); yönetim sayfasının Sunucu, Veritabanı, Kayıtlar, Ayarlar, İşler, Modüller ve Bağlantılar bölümleri yazıldı. Bu belgede "planlı" yazanı mevcut gibi anlatma. Eski `hizmet/` klasörü kaldırıldı; sağlam betikler `ops/ttpersis.ps1` içine taşındı, yeni düzene göre sonradan yeniden yazılacaktır.

## Üç ortam
| Ortam | Yer | Veritabanı |
|---|---|---|
| Ev (geliştirme) | `D:\01-Claude Project\TTPersis_Server` | `ttpersis_main` |
| İş (canlı sunucu) | `C:\Servers\TTPersis_Server` | `ttpersis_main` |
| GitHub | özel repo `TT_Persis` | — |

Proje henüz başlamadığı için şimdilik doğrudan `main`'de çalışılır (Metin, 29 Aralık 2026); sistem oturunca işler ayrı dallara ve PR'a geçer. Eski `hrstudio` düzeni (`C:\hrstudio`, veritabanı `hrstudio`) yeni sistem kanıtlanana kadar çalışır durumda bırakılır.

## Katmanlar
```
config\server.env          ortam ayarları (TT_ önekli, İngilizce, yorumlu)
config\secrets\*           parolalar, anahtarlar (düz dosya, git dışı)
DB: ayar tablosu           çalışma anında değişen ayarlar (/admin'den)
kod varsayılanları         en düşük öncelik
```
Öncelik (düşükten yükseğe): **kod varsayılanı < server.env < işletim sistemi ortam değişkeni < veritabanı çalışma ayarı.** Ayrıntı: `config.md`.

## Klasör düzeni (sunucu kökü)
```
C:\Servers\TTPersis_Server\
  app\             kodun temiz kopyası (git). Güncellemede değişir, içine veri yazılmaz; eski sürüm klasörü yanında durur
  config\          server.env, secrets\, tls\ (sertifikalar), integrations\ (bağlantı ayarları)
  data\postgres\   PostgreSQL veri klasörü (yalnız TTPersisDb kullanır)
  files\           disk modunda yüklenen/üretilen dosyalar (şimdilik boş; dosyalar veritabanında)
    documents\     özlük ve personel belgeleri   <company>\<year>\<record-id>
    uploads\       yüklenen Excel/PDF            <type>\<year>\<month>
    exports\       üretilen çıktılar (PDF, Excel, XML)
    templates\     belge şablonları
    branding\      logolar
  imports\         otomatik okunan giriş klasörleri
    payroll\  pdks\  sales\  bonus\  sgk\
      incoming\   processed\   failed\
  backups\
    db\            daily\ weekly\ monthly\
    files\         files klasörünün kopyaları
    config\        ayar yedekleri
  logs\            server\ database\ worker\ integrations\
  runtime\         kurulu araçlar: node\ python\ postgres\ (sürüm klasörleriyle); pid ve kilit dosyaları
  integrations\    başka uygulamalar (her biri kendi klasöründe)
  tmp\             geçici dosyalar (günlük temizlenir)
```
- İşletim betikleri sunucuda ayrı `scripts\` klasöründe **durmaz**: `app\ops\` içindedir (`ttpersis.cmd` + `ops\ttpersis.ps1`, kullanıcının betikleri `ops\custom\`).
- `files\` klasörü şimdilik kullanılmaz: dosyalar önce veritabanında kalır, `storage.mode` ayarıyla (`db`/`disk`) iki yönlü geçilir. Yapı hazır olsun diye baştan açılır.
- `imports\` klasörleri **otomatik veri kaynağıdır:** dosya `incoming\`'e düşünce sunucu okur, başarılıysa `processed\`, hatalıysa `failed\` (hata nedeniyle yan dosyayla) klasörüne taşır. Ayrıntı ve ilk dosya türleri AÇIK.
- Eve alma paketi ve yedek `files\` klasörünü de kapsar.
- **Kök yol:** iş bilgisayarında `C:\Servers\TTPersis_Server`, evde `D:\01-Claude Project\TTPersis_Server`. (Eski taslaktaki `D:\TTPersis` yolu terk edildi.)

## Depo klasörleri (kod tarafı)
`ops/` (işletim betikleri), `plugins/` (eklentiler), `tests/smoke/` (duman testi), `templates/` (şablonlar), `seeds/` (örnek ve ilk kurulum verisi), `hooks/` (olay betikleri), `i18n/`, `docs/runbooks/`. Hepsi şimdilik yer tutucudur; her klasörün README'si durumunu söyler.

## Windows hizmetleri
| Hizmet | Ne | Not |
|---|---|---|
| `TTPersis` | Node sunucusu, WinSW ile gerçek Windows hizmeti | Hesap `NT SERVICE\TTPersis`; zamanlanmış görev **değil** |
| `TTPersisDb` | Yeni PostgreSQL 19 hizmeti, port **5433**, yalnız `127.0.0.1` | Eski `postgresql-x64-19` (5432) **dokunulmaz** |

### `TTPersisDb` kurulumu
Menü: `ttpersis.cmd` → 9) Kurulum → 7) denetim, 8) kur, 9) kaldır. Server makinede kuruldu ve çalışıyor (29 Aralık 2026).
- **Program dosyaları ortaktır, veri ayrıdır:** kurulu PostgreSQL 19'un `bin` klasörü kullanılır (`TT_PG_BIN`, `runtime\postgres`, Windows kurulumları sırasıyla aranır). O PostgreSQL kaldırılırsa `TTPersisDb` de çalışmaz.
- Veri `data\postgres`, günlük `logs\database` altındadır. Hizmet kendi sanal hesabıyla (`NT SERVICE\TTPersisDb`) çalışır; bu iki klasöre yalnız o hesap, SYSTEM ve yöneticiler erişir.
- Yönetici rolü `ttpersis_admin`; parolası kurulumda **bir kez ekranda** gösterilir, dosyaya yazılmaz. Uygulama rolü `ttpersis_app`, parolası `config\secrets\db-password`.
- `config\server.env` yoksa örnekten oluşturulur (`TT_PORT=8444`); varsa yalnız veritabanı satırları ve `TT_PG_BIN` değişir, eski hali `server.env.onceki` olarak kalır.
- Kurulum hata verirse kendi oluşturduğu kayıt ve yarım veriyi geri alır. Yarıda kesilirse aynı madde yeniden çalıştırılınca baştan yapar.
- Kaldırma yalnız hizmet kaydını siler; veri kalır ve yeniden kurulumda aynı veriyle açılır.
- **Ev bilgisayarı** (Metin, 30 Aralık 2026): `ttpersis.cmd ev-kur` aynı kurulumu `ttpersis_home` hizmeti ve `ttpersishdb` veritabanıyla yapar (`-SadeceKontrol` yalnız denetler). `TTPersis` ya da `TTPersisDb` hizmeti olan bilgisayarda çalışmaz.

### `TTPersis` kurulumu
Menü: `ttpersis.cmd` → 9) Kurulum → 1) denetim, 2) kur / onar, 6) kaldır. Şirketteki geliştirme bilgisayarında geçici adla (`TTPersisDeneme`) kurulup denendi ve silindi (29 Aralık 2026); server makinede kuruldu ve çalışıyor (29 Aralık 2026); bilgisayar yeniden başlatılarak henüz denenmedi.
- **Ön koşullar (denetim söyler):** `TTPersisDb` çalışıyor, tablolar güncel, web arayüzü derlenmiş, HTTPS sertifikası üretilmiş (9 > 3), port boş.
- **WinSW 2.15.0** (`WinSW.NET462.exe`) resmî GitHub sayfasından indirilir; SHA-256 değeri betikte sabittir, uymazsa kullanılmaz. Dosyalar `runtime\service\` altındadır; bu klasörü yalnız yöneticiler değiştirebilir. `TTPersis.xml` dosyasını kurulum yazar, elle değiştirilmez.
- **Hesap `NT SERVICE\TTPersis`:** Windows'un yalnız bu hizmete verdiği parolasız hesap (karar: Metin, 29 Aralık 2026; önceki `svc_ttpersis` kararının yerine). Programı, ayarları ve parolaları okur; `logs\server`, `tmp\server` ve yedek klasörüne yazar. Kurulum mevcut klasör izinlerini daraltmaz: `app\` klasörüne bu bilgisayarda oturum açabilen herkes yazabiliyorsa öyle kalır (AÇIK, güvenlik adımında ele alınacak).
- Node doğrudan çalışır (npm yok); durdurmada sunucu düzgün kapanır. `TTPersisDb` kurulu ise ondan sonra başlar. Hizmette `TT_ENV=production` geçerlidir.
- **Yeniden başlatma:** sunucu çökerse 10, 30, sonra 60 saniye arayla yeniden başlar. Takılırsa (yaklaşık 3 dakikadan uzun süre hiç yanıt vermezse) hizmetin içindeki bekçi (`apps/server/src/bekci.mjs`) süreci sonlandırır ve hizmet yeniden başlar. Veritabanı kapalıyken bekçi karışmaz.
- Günlük: `logs\server\TTPersis.out.log` (sunucu), `.err.log` (hatalar), `.wrapper.log` (WinSW); 10 MB'ta döner.
- Kurulum hata verirse kendi oluşturduğu hizmet kaydını, izinleri ve dosyaları geri alır, günlükleri bırakır. Kaldırma yalnız hizmeti siler; veri, ayar ve günlük kalır.

### Cihaz onayı
Programa yalnız onaylı bilgisayarlardan girilmesi için (Metin, 29 Aralık 2026; IP listesi yerine, çünkü PC'lerin IP'si sabit değil). **`/admin` > Cihazlar**; başlangıçta kapalıdır. Kod: `apps/server/src/cihaz.ts`, uçlar `rotalar/cihaz.ts`, tablo `cihaz` (0075).
- **Akış:** tanınmayan bilgisayar giriş formu yerine onay sayfasını görür, bir ad yazar, 6 haneli kod alır. Yönetici Cihazlar'da kodu karşılaştırıp onaylar; o sayfa kendiliğinden girişe döner. Kaldırılan cihazın oturumu hemen kapanır.
- **Kapı sunucudadır ve her şeyden önce gelir** (`sunucu.ts`): sayfalar, giriş, bütün `/api/*` uçları, Dış API ve sağlık ucu dahil. Yalnız onay sayfası, onun dosyaları ve `/api/cihaz/durum|istek` açıktır. Kullanıcı adı ve parola ayrıca gerekir.
- **Cihaz anahtarı** rastgele 256 bittir; tarayıcıda `HttpOnly`, `Secure`, `SameSite=Lax` çerezde (`tt_cihaz`), veritabanında yalnız SHA-256 özetiyle durur. Bekleyen istek 24 saat geçerlidir; aynı IP'den en çok 5, toplam 50 istek bekleyebilir.
- **Kilitli kalmamak için:** sunucu bilgisayarın kendisi her zaman girer (gerçek bağlantı adresine bakılır, başlıklara güvenilmez). Onayı açan kişinin tarayıcısı aynı anda onaylanır. Sunucu bilgisayarında `ttpersis cihaz` listeler, `ttpersis cihaz onayla KOD` onaylar, `ttpersis cihaz kapat` kapatır (en geç 30 saniyede geçerli).
- **Sınırları:** onay bilgisayara değil **tarayıcıya** verilir (başka tarayıcı, başka Windows kullanıcısı, gizli pencere ya da silinen çerez yeniden onay ister). Tarayıcı olmayan istemciler (Dış API kullanan programlar, masaüstü istemci) onay açıkken yalnız sunucu bilgisayarından çalışır.
- Denetim izi: `CIHAZ_ONAYI_DEGISTI`, `CIHAZ_ONAYLANDI`, `CIHAZ_REDDEDILDI`, `CIHAZ_KALDIRILDI`. Yeni istek ayrıca Kayıtlar'da görünür.
- Server makinede Özel ağ için Windows güvenlik duvarı **kapalıdır** (29 Aralık 2026); menü 9 > 4 kuralı bu yüzden orada bir şey sınırlamaz. Duvarı açmak makinedeki diğer programları kesebilir; ayrı ele alınacak (AÇIK).

### Eski sistemle yan yana çalışma
Menü eski sistemin görevlerine (`HRStudioSunucu`, `HRStudioSaglik`), `HR Studio` güvenlik duvarı kurallarına ve başka klasördeki sunucu süreçlerine dokunmaz. Yeni sistem zamanlanmış görev kurmaz; önceki `TTPersisSunucu`/`TTPersisSaglik` görev kodu kaldırıldı.

- Sunucu geçici olarak **8444**'te açılır, geçişin son günü **8443**'e alınır.
- Eski `HRStudioSunucu` görevi silinmez, **devre dışı** bırakılır. Sağlık kontrolü hizmetin içindedir (bekçi); eski `HRStudioSaglik` görevi gerekmez.
- **Şirket bilgisayarında dokunulmayacaklar:** eski PostgreSQL (5432; bir ekip arkadaşı ağdan kullanıyor), `TamerTanca\IK-Yonetim`, `SunucuListesi`, `TalnexaRecruit` uygulamaları, `Monitoring` adlı zamanlanmış görev (sahibi bilinmiyor), SSH ve AnyDesk. SSH/AnyDesk/eski PostgreSQL'in ağa açık olması geçişten sonra ayrı bir güvenlik adımında ele alınacak.
- Kullanılan portlar: 22 (ssh), 3034/3057/3060, 3443, 7070 (AnyDesk), 11434 (ollama), 445/139 (SMB). Yeni sistem yalnız 8444→8443 ve 5433'ü kullanır.

## Sunucu konsolu `/admin` ve izleme
Yönetim sayfası `/admin` (yalnız `kullanici.yonet`), ekrandaki adı **Sunucu Yönetimi**. Giriş ekranı programınkinden bilerek ayrıdır (Metin, 29 Aralık 2026): koyu sunucu kabini, sunucu ve veritabanı göstergeleri `/api/saglik`tan. Hesap ve oturum programla ortaktır.

### Sunucu bölümü (yazıldı)
Durum, Yedekler ve Monitoring ekranları tek bölümde toplandı: **`/admin` > Sunucu.** Yalnız okur; 30 saniyede bir yenilenir. Uç: `GET /api/sunucu-durum?gun=1|7|30` (`rotalar/sunucu-durum.ts`); parola, anahtar ve klasör yolu dönmez.
- **Üst satır:** her şey yolunda mı, değilse ne yapılacağı. Uyarı nedenleri: yedek kapalı, alınmamış ya da başarısız; Drive kopyası kapalı ya da 48 saattir yenilenmemiş; boş disk 20 GB'ın altında; HTTPS sertifikasının bitmesine 30 günden az kalmış.
- **Kartlar:** hizmet, veritabanı, disk, son yedek, Google Drive kopyası, sertifika. Altında yedek listesi.
- **İzleme:** sunucu açıkken dakikada bir ölçüm (`izleme.ts` → `metrics`, 30 gün): yanıt süresi, veritabanı yanıtı, işlemci, boş bellek, istek ve hata sayısı. Sağlık yoklamaları istek sayılmaz.
- **Kesintiler:** eksik ölçümden bulunur (3 dakikadan uzun boşluk ya da sunucu sürecinin değişmesi). Sunucu kapalıyken ölçüm yazılmadığı için süre yaklaşıktır.
- **Sınır:** sayfayı sunucunun kendisi verir. Sunucu ya da veritabanı kapalıyken sayfa yeniden açılamaz; açık duran sayfa hangisinin yanıt vermediğini yazar. O durumda sunucu makinede menü 1 (Durum) kullanılır.
- Sağlık ucu `/api/saglik`tır (bekçi ve güncelleme kullanır); ayrıca `/api/v1/health` ve `/ready` açılmadı. Uyarılar **yalnız ekranda**dır; e-posta/Telegram sonra (`baglantilar.md`).

### Veritabanı bölümü (yazıldı)
**`/admin` > Veritabanı:** sorun büyümeden görünsün diye performans, kapasite, bakım, yedek ve geri yükleme, veri bütünlüğü, güvenlik ve yapı değişikliklerini denetler. Dikkat isteyen konular sayfanın üstünde ve sol menüde sayılır. Uçlar: `GET /api/veritabani`, `GET /api/veritabani/ozet` (`rotalar/veritabani.ts`); arka plan toplayıcısı `vt-izleme.ts`.
- **Toplama:** sunucu açıkken dakikada bir uyanır. Yavaş sorgu (yarım saniye ve üstü) değerleri silinerek yazılır; tablo boyutları günde bir; bütünlük denetimi gece 02.00–06.00 arasında, sunucu geceleri kapalıysa 36 saat sonra gündüz. Ölçüm en çok dakikada bir yapılır, her sorgu 5 saniyede kesilir.
- **Eylemler:** **Bakım yap** (`VACUUM ANALYZE`, `yedek.yonet`; veriyi değiştirmez, aynı anda tek tablo) ve **Şimdi denetle** (`sistem.kontrol`). İkisi de denetim izine yazılır. İndeks silme, sunucu ayarı değiştirme gibi işlemler sayfadan yapılmaz.
- **Okunamayan değer** iyi sayılmaz, "Bilinmiyor" yazılır. Program süper kullanıcıyla bağlanmaz.

| Uyarı | Eşik | Gerekçe |
|---|---|---|
| Yavaş sorgu | 7 günde en az 5 kez ve ortalama 1 sn | Tek seferlik ağır rapor uyarı üretmesin |
| İndeks adayı | 100 bin satırı aşan tablo, günde 50 kezden çok baştan sona okuma | Küçük tabloda indeks yarar sağlamaz |
| Bağlantı | %70 dikkat, %90 sorun | Dolunca program açılmaz |
| Disk | 20 GB altı ya da 90 gün dikkat; 5 GB altı ya da 30 gün sorun | En az 14 günlük düzenli azalma yoksa tahmin verilmez |
| Temizlik | Ölü satır, kendiliğinden bakım eşiğinin 2 katı ve en az 10 bin | Normal bekleme uyarı olmasın |
| İşlem numarası yaşı | 500 milyon dikkat, 1 milyar sorun | Kendiliğinden bakım 200 milyonda başlar, sınır 2 milyar |
| Geri yükleme denemesi | 35 gün | Ayda bir deneme kuralı |

### Kayıtlar bölümü (yazıldı)
**`/admin` > Kayıtlar:** sunucunun hataları, uyarıları ve olayları; 24 saat / 7 gün / 30 gün, arama. Yalnız okur. Uç: `GET /api/sunucu-kayitlari?gun=1|7|30&tur=sorun|tumu` (`rotalar/kayitlar.ts`); `kullanici.yonet` ve `sistem.gunluk` birlikte gerekir.
- **Kaynak:** `logs\server\` altındaki `TTPersis*.out.log` ve `.err.log` (dönen eski dosyalar dahil). Tek okuyucu `gunluk.ts`; programdaki Ayarlar > Sunucu günlüğü de aynı yeri okur (önceden artık yazılmayan `kayit\sunucu.log` dosyasına bakıyordu).
- **Gösterilmeyen:** olağan istekler. 5xx ile biten istek hata sayılır. Art arda aynı kayıt tek satırda, adediyle görünür. En çok 500 satır.
- **Gizlilik:** parola, belirteç, TC, IBAN, e-posta, telefon, IP, kullanıcı adı ve klasör yolları silinir; çökme çıktısından yalnız hata cümlesi ve kod yeri alınır. Serbest metindeki kişi adı tanınamaz; bu yüzden günlüğe ad yazılmaz.
- Her okuma denetim izine yazılır (`SUNUCU_GUNLUGU_GORULDU`); ekran bu yüzden kendiliğinden yenilenmez.
- **Sınır:** veritabanının ve WinSW'nin kendi günlükleri burada yoktur. Dosyalar 10 MB'ta döner; yoğun kullanımda eski kayıtlar 30 günden önce silinebilir, ekran okunan en eski kaydı yazar.

### Ayarlar bölümü (yazıldı)
**`/admin` > Ayarlar:** yedek saati, yerel saklama süresi ve açılışta telafi süresi değişir. Uç: `GET` / `PUT /api/sunucu-ayarlari` (`rotalar/sunucu-ayarlari.ts`); değiştirmek `yedek.yonet` ister, denetim izine yazılır (`SUNUCU_AYARI_DEGISTI`).
- Değerler `ayar` tablosundadır (`calisma-ayari.ts`); sunucu dakikada bir okur, yeniden başlatma gerekmez. Bozuk değer yok sayılır, yedek durmaz.
- Port, veritabanı, sertifika ve parolalar **yalnız gösterilir**; sunucuyu erişilemez yapabildikleri için dosyadan değişir. Parola ve anahtar için yalnız "Tanımlı" yazar, klasör yolu görünmez.
- Çalışma saatleri ve bildirim ayarı yoktur: bunları kullanan kod henüz yazılmadı.

### İşler bölümü (yazıldı)
**`/admin` > İşler:** yedek, Drive kopyası, veri kaynaklarını okuma ve sunucu ölçümünün son çalışması ve durumu; veri kaynakları; çıktı kuyruğu (sürenler ve son 7 günün hataları). Uç: `GET /api/isler`. Tek eylem **Şimdi yedek al**dır (programdaki `uygulama:yedekAl`). Kaynak ve çıktılar yalnız kişinin yetkili olduğu firmalardan gelir; dosya adı görünmez.

### Modüller bölümü (yazıldı)
**`/admin` > Modüller:** sunucunun isteğe bağlı parçaları (açık/kapalı ve nasıl değiştiği), `plugins/` altındaki eklentiler ve program modüllerinin durumu. Uç: `GET /api/moduller`. Tek eylem Dış API'yi açıp kapatmaktır (`api.yonet`, tüm firmalar). Modül durumunun tek kaynağı `docs/moduller.md` "Durum özeti" tablosudur; sayfa onu okur. Program modülünü herkes için kapatma yoktur; ekranı kimin göreceği rollerden belirlenir.

### Bağlantılar bölümü (yazıldı)
**`/admin` > Bağlantılar:** Drive yedek kopyası, Google Workspace, Dış API ve veri kaynaklarının durumu ve son hatası; planlanan bağlantılar. Yalnız okur. Uç: `GET /api/baglantilar`. Parola, anahtar, belirteç ve adres dönmez.

### Ortak kural
- **Tehlikeli işlemler** (güncelleme, geri yükleme, yeniden başlatma) `/admin`'den yapılmaz; yalnız betik/menüden yapılır. `/admin` okur, ayar değiştirir; yedek alma, tablo bakımı ve bütünlük denetimi gibi veriyi değiştirmeyen işleri başlatır.

## Tek giriş: `ttpersis.cmd` menüsü (yazıldı; Windows'ta yalnız salt okunur maddeler denendi)
Çok sayıda .cmd yerine tek menü: `ttpersis.cmd` → `ops\ttpersis.ps1` (tüm menü tek dosyada). Tehlikeli maddeler onay ister. Durum, log, ayar, yedek, geri yükleme provası, hizmet başlat/durdur çalışır; güncelleme, kurulum ve güvenlik duvarı da aynı dosyadadır; eve alma `apps\server\scripts\` araçlarını çağırır; iki hizmetin kurulumu da kurulum maddesindedir. Geri yükleme maddesi bilerek yalnız **prova**dır (yedeği deneme veritabanına açar, canlıya dokunmaz).
| # | Madde |
|---|---|
| 1 | Durum |
| 2 | Başlat / durdur / yeniden başlat |
| 3 | Yedek al |
| 4 | Güncelle |
| 5 | Geri yükle |
| 6 | Eve alma paketi |
| 7 | Günlükleri göster |
| 8 | Ayarlar |
| 9 | Kurulum / onarım |
| 0 | Çıkış |

Eski betiklerin yeni karşılıkları: `hizmet-kur` → install, `guncelle` → update, `saglik-kontrol` → healthcheck, `yedek.mjs` → backup, `geri-koy.mjs` → restore. Eski aktarım betikleri (db-al, db-gonder, veri-al, veri-gecis, eve-al, evde-baslat…) arşive gider.

## Gerçek veriyle çalışma kuralları
- Göçler yalnız ekleme yapar (`../veritabani.md`). `guncelle` yedek almadan ilerlemez; yedeksiz zorla güncelleme yoktur.
- Betikler veritabanı adını yalnız ayardan (`TT_DB_NAME`) okur.
- Kayıtlı yönetici parolası bir kez ekranda gösterilir; günlüğe ve yedeğe yazılmaz.
- Deneme veritabanı (`deneme` ile açılan) ekranda kırmızı "DENEME VERİTABANI" şeridi gösterir ve gerçek ortamdan tamamen ayrıdır.

## Python işçisi
Excel, PDF, Word, PDKS ve OCR için Python gerekir. Sunucuda `uv` ile kurulur (depo içindeki `.araclar\uv`; hangi hesap çalıştırırsa çalıştırsın hizmet erişebilsin diye kullanıcı profiline değil). İşçi sırayla `TT_PYTHON`, `python\.venv`, `.araclar\uv`, kullanıcı `uv`, PATH'teki `uv` ile başlatılır; hiçbiri yoksa 503 `isci-calismiyor` döner.

## Bilgisayar notları (iş makinesi)
Windows 11 Pro, i5-14400, 15,7 GB RAM; C: ~349 GB boş. Google Drive `G:` eşitlemesi **yalnız `IK GENEL` oturumunda** vardır (bu yüzden Drive kopyası ayrı görevle çalışır, `yedek-guncelleme.md`). `X:` ve `Z:` Synology NAS paylaşımlarıdır (İK/işe alım klasörleri); **yedek oraya konmaz.**
Bilgisayarın uyku/yeniden başlatma politikası ve kimlerin oturum açtığı henüz netleşmedi (AÇIK).
