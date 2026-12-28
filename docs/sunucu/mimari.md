# Sunucu mimarisi

**Durum: tasarım kararlaştırıldı, kod henüz yazılmadı (28 Aralık 2026).** Bu belgede "planlı" yazanı mevcut gibi anlatma. Mevcut betikler (`apps/server/hizmet/`) eski düzendedir ve yeni düzene göre yeniden yazılacaktır.

## Üç ortam
| Ortam | Yer | Veritabanı |
|---|---|---|
| Ev (geliştirme) | `D:\01-Claude Project\TTPersis_Server` | `ttpersis_main` |
| İş (canlı sunucu) | `C:\Servers\TTPersis_Server` | `ttpersis_main` |
| GitHub | özel repo `TT_Persis` | — |

`main` test bitene kadar canlıya alınmaz; her iş ayrı dalda ve PR ile ilerler. Eski `hrstudio` düzeni (`C:\hrstudio`, veritabanı `hrstudio`) yeni sistem kanıtlanana kadar çalışır durumda bırakılır.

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
  app\            uygulama kodu (sürüm klasörleri; eski sürüm yanında durur, geri dönüş hızlı)
  config\         server.env, secrets\
  data\           yerel PostgreSQL veri kümesi (TTPersisDb)
  files\          disk modunda yüklenen dosyalar (şimdilik boş; dosyalar veritabanında)
  imports\        Metin'in yüklediği Excel/PDF için geçici alan
  backups\        yerel şifreli yedekler
  logs\           uygulama, hizmet, yedek günlükleri
  runtime\        pid, kilit, durum dosyaları
  scripts\        ttpersis.cmd + tek amaçlı betikler
  integrations\   bağlantı (connector) ayarları ve durumları
  tmp\            geçici dosyalar (yeniden başlatmada temizlenir)
```

## Windows hizmetleri (planlı)
| Hizmet | Ne | Not |
|---|---|---|
| `TTPersis` | Node sunucusu, WinSW ile gerçek Windows hizmeti | Hesap `svc_ttpersis`; zamanlanmış görev **değil** |
| `TTPersisDb` | Yeni PostgreSQL hizmeti, port **5433**, yalnız `127.0.0.1` | Eski `postgresql-x64-19` (5432) **dokunulmaz** |

- Sunucu geçici olarak **8444**'te açılır, geçişin son günü **8443**'e alınır.
- Eski `HRStudioSunucu` görevi silinmez, **devre dışı** bırakılır. Sağlık kontrolü (hizmeti yeniden başlatma) hizmetin içine yazılır; eski `HRStudioSaglik` görevi gerekmez.
- **Şirket bilgisayarında dokunulmayacaklar:** eski PostgreSQL (5432; bir ekip arkadaşı ağdan kullanıyor), `TamerTanca\IK-Yonetim`, `SunucuListesi`, `TalnexaRecruit` uygulamaları, `Monitoring` adlı zamanlanmış görev (sahibi bilinmiyor), SSH ve AnyDesk. SSH/AnyDesk/eski PostgreSQL'in ağa açık olması geçişten sonra ayrı bir güvenlik adımında ele alınacak.
- Kullanılan portlar: 22 (ssh), 3034/3057/3060, 3443, 7070 (AnyDesk), 11434 (ollama), 445/139 (SMB). Yeni sistem yalnız 8444→8443 ve 5433'ü kullanır.

## Sunucu konsolu `/admin` ve monitoring (planlı)
Yönetim sayfası `/admin` (yalnız `kullanici.yonet`). Ekranlar: **Durum, Ayarlar, Yedekler, İşler, Modüller, Monitoring, Kayıtlar, Bağlantılar.**
- **Monitoring:** bir toplayıcı belirli aralıkla ölçüm yazar (`metrics` tablosu, 30 gün saklanır); `/api/v1/health` ve `/api/v1/ready` uçları; gözcü (watchdog); eşik ve uyarılar sonra. Uyarılar şimdilik **yalnız ekranda**.
- **Tehlikeli işlemler** (güncelleme, geri yükleme, yeniden başlatma) `/admin`'den yapılmaz; yalnız betik/menüden yapılır. `/admin` okur ve ayar değiştirir.
- Ayarlar ekranı DB `settings` tablosunu yönetir: yedek saati (20:00), çalışma saatleri, bildirimler, özellik bayrakları.

## Tek giriş: `ttpersis.cmd` menüsü (planlı)
Çok sayıda .cmd yerine tek menü (`scripts\ttpersis.ps1` arkasında). Her madde küçük, tek amaçlı bir betiği çağırır; tehlikeli maddeler onay ister.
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
