# Sunucu mimarisi

**Durum (29 Aralık 2026):** ayar düzeni ve `TTPersisDb` kurulumu yazıldı; `TTPersis` hizmeti, `/admin`, monitoring ve 20:00 yedeği planlı. Bu belgede "planlı" yazanı mevcut gibi anlatma. Eski `hizmet/` klasörü kaldırıldı; sağlam betikler `ops/ttpersis.ps1` içine taşındı, yeni düzene göre sonradan yeniden yazılacaktır.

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
DB: settings tablosu       çalışma anında değişen ayarlar (/admin'den)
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

## Windows hizmetleri (`TTPersisDb` yazıldı, `TTPersis` planlı)
| Hizmet | Ne | Not |
|---|---|---|
| `TTPersis` | Node sunucusu, WinSW ile gerçek Windows hizmeti | Hesap `svc_ttpersis`; zamanlanmış görev **değil** |
| `TTPersisDb` | Yeni PostgreSQL 19 hizmeti, port **5433**, yalnız `127.0.0.1` | Eski `postgresql-x64-19` (5432) **dokunulmaz** |

### `TTPersisDb` kurulumu
Menü: `ttpersis.cmd` → 9) Kurulum → 7) denetim, 8) kur, 9) kaldır. **Hizmet kaydı adımı gerçek bir bilgisayarda henüz denenmedi**; geri kalanı geçici klasörde hizmetsiz denendi (29 Aralık 2026).
- **Program dosyaları ortaktır, veri ayrıdır:** kurulu PostgreSQL 19'un `bin` klasörü kullanılır (`TT_PG_BIN`, `runtime\postgres`, Windows kurulumları sırasıyla aranır). O PostgreSQL kaldırılırsa `TTPersisDb` de çalışmaz.
- Veri `data\postgres`, günlük `logs\database` altındadır. Hizmet kendi sanal hesabıyla (`NT SERVICE\TTPersisDb`) çalışır; bu iki klasöre yalnız o hesap, SYSTEM ve yöneticiler erişir.
- Yönetici rolü `ttpersis_admin`; parolası kurulumda **bir kez ekranda** gösterilir, dosyaya yazılmaz. Uygulama rolü `ttpersis_app`, parolası `config\secrets\db-password`.
- `config\server.env` yoksa örnekten oluşturulur (`TT_PORT=8444`); varsa yalnız veritabanı satırları ve `TT_PG_BIN` değişir, eski hali `server.env.onceki` olarak kalır.
- Kurulum hata verirse kendi oluşturduğu kayıt ve yarım veriyi geri alır. Yarıda kesilirse aynı madde yeniden çalıştırılınca baştan yapar.
- Kaldırma yalnız hizmet kaydını siler; veri kalır ve yeniden kurulumda aynı veriyle açılır.

### Eski sistemle yan yana çalışma
Menü eski sistemin görevlerine (`HRStudioSunucu`, `HRStudioSaglik`), `HR Studio` güvenlik duvarı kurallarına ve başka klasördeki sunucu süreçlerine dokunmaz. Yeni görevlerin adı `TTPersisSunucu` ve `TTPersisSaglik`'tır.

- Sunucu geçici olarak **8444**'te açılır, geçişin son günü **8443**'e alınır.
- Eski `HRStudioSunucu` görevi silinmez, **devre dışı** bırakılır. Sağlık kontrolü (hizmeti yeniden başlatma) hizmetin içine yazılır; eski `HRStudioSaglik` görevi gerekmez.
- **Şirket bilgisayarında dokunulmayacaklar:** eski PostgreSQL (5432; bir ekip arkadaşı ağdan kullanıyor), `TamerTanca\IK-Yonetim`, `SunucuListesi`, `TalnexaRecruit` uygulamaları, `Monitoring` adlı zamanlanmış görev (sahibi bilinmiyor), SSH ve AnyDesk. SSH/AnyDesk/eski PostgreSQL'in ağa açık olması geçişten sonra ayrı bir güvenlik adımında ele alınacak.
- Kullanılan portlar: 22 (ssh), 3034/3057/3060, 3443, 7070 (AnyDesk), 11434 (ollama), 445/139 (SMB). Yeni sistem yalnız 8444→8443 ve 5433'ü kullanır.

## Sunucu konsolu `/admin` ve monitoring (planlı)
Yönetim sayfası `/admin` (yalnız `kullanici.yonet`). Ekranlar: **Durum, Ayarlar, Yedekler, İşler, Modüller, Monitoring, Kayıtlar, Bağlantılar.**
- **Monitoring:** bir toplayıcı belirli aralıkla ölçüm yazar (`metrics` tablosu, 30 gün saklanır); `/api/v1/health` ve `/api/v1/ready` uçları; gözcü (watchdog); eşik ve uyarılar sonra. Uyarılar şimdilik **yalnız ekranda**.
- **Tehlikeli işlemler** (güncelleme, geri yükleme, yeniden başlatma) `/admin`'den yapılmaz; yalnız betik/menüden yapılır. `/admin` okur ve ayar değiştirir.
- Ayarlar ekranı DB `settings` tablosunu yönetir: yedek saati (20:00), çalışma saatleri, bildirimler, özellik bayrakları.

## Tek giriş: `ttpersis.cmd` menüsü (yazıldı; Windows'ta yalnız salt okunur maddeler denendi)
Çok sayıda .cmd yerine tek menü: `ttpersis.cmd` → `ops\ttpersis.ps1` (tüm menü tek dosyada). Tehlikeli maddeler onay ister. Durum, log, ayar, yedek, geri yükleme provası, hizmet başlat/durdur çalışır; güncelleme, kurulum, sağlık kontrolü ve güvenlik duvarı da aynı dosyadadır; eve alma `apps\server\scripts\` araçlarını çağırır; veritabanı hizmeti kurulum maddesindedir, `TTPersis` (WinSW) hizmeti planlıdır. Geri yükleme maddesi bilerek yalnız **prova**dır (yedeği deneme veritabanına açar, canlıya dokunmaz).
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
