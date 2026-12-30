# Sunucu ayarları (config)

**Durum:** `server.env`, `secrets\` ve başlangıç doğrulaması **yazıldı** (okuyucu: `packages/db-pg/src/ayar-dosyasi.mjs`; menü tarafı: `ops/ttpersis.ps1`). Yedek saati, saklama ve telafi süresi `/admin` > Ayarlar bölümünden değişir (`apps/server/src/calisma-ayari.ts`). Tabloda *planlı* yazan anahtarlar henüz kodda yok.

## Beş tür ayar
| Tür | Nerede | Kim değiştirir | Örnek |
|---|---|---|---|
| Varsayılan | Kod | Geliştirici | günlük düzeyi `info` |
| Ortam ayarı | `config\server.env` | Yönetici (dosyadan) | port, veritabanı adresi, klasörler |
| Gizli bilgi | `config\secrets\*` | Yönetici (dosyadan) | veritabanı parolası, yedek parolası |
| Çalışma ayarı | DB `ayar` tablosu | Yönetici (`/admin` > Ayarlar) | yedek saati, saklama süresi |
| Özellik bayrağı | DB `ayar` | Yönetici (`/admin` > Modüller) | dış API açık/kapalı |

Öncelik: **kod varsayılanı < server.env < işletim sistemi ortam değişkeni < DB çalışma ayarı.**

## `server.env` nedir
Elle yazılan düz metin dosyasıdır; Node.js üretmez. Sunucu, araçlar ve menü aynı dosyayı okur. `KEY=değer` satırlarından oluşur, `#` ile başlayan satır yorumdur. Dosya git'e girmez; repoda yalnız `server.env.example` bulunur. Dosyada **parola yazılmaz**; parolalar `config\secrets\` altında sabit adlı dosyalardadır (yazılırsa sunucu açılmaz).

- Kök klasör: `TT_ROOT` ortam değişkeni; yoksa uygulama klasörünün adı `app` ise bir üstü, değilse deponun kendisi.
- Göreli yollar (`config\tls\server.crt`, `backups`) köke göre çözülür.
- `server.env` yoksa depodaki `.env.local` okunur (geliştirici kısayolu; parola orada durabilir). İkisi birden varsa `.env.local` yok sayılır.
- Eski adlı anahtar (`TT_PG_HOST`, `TT_SERVER_PORT` …) görülürse araç durur ve yeni adını yazar.

## Başlangıç doğrulaması (fail-fast)
Sunucu açılırken ayarlar doğrulanır: veritabanı adı/kullanıcısı/parolası eksikse, port ya da `TT_ENV` geçersizse, sertifika ya da parola dosyası okunamıyorsa, yedek klasörü açılamıyorsa veya yedek ayarı yarımsa (klasör var, parola yok) **sunucu açılmaz** ve bütün sorunları birden sade Türkçe yazar. `production` ortamında `TT_DEV_HTTP` reddedilir. `postgres` süper kullanıcısı ile bağlanmak reddedilir.

## `TT_` anahtarları
| Anahtar | Anlamı | Örnek |
|---|---|---|
| `TT_ENV` | `production` / `development` / `test` | `production` |
| `TT_ROOT` | Sunucu kök klasörü (yalnız işletim sistemi ortam değişkeni; dosyaya yazılmaz) | `C:\Servers\TTPersis_Server` |
| `TT_HOST` | Dinlenen adres | `0.0.0.0` |
| `TT_PORT` | Dinlenen port | `8444` (son gün `8443`) |
| `TT_TLS_CERT` / `TT_TLS_KEY` | HTTPS sertifikası ve anahtarı (PEM); gerçek kullanımda **zorunlu** | `config\tls\server.crt` |
| `TT_DB_HOST` / `TT_DB_PORT` | Veritabanı adresi | `127.0.0.1` / `5433` |
| `TT_DB_NAME` | Veritabanı adı | `ttpersis_main` |
| `TT_DB_USER` | Uygulama rolü | `ttpersis_app` |
| `TT_DB_SERVICE` | Veritabanının Windows hizmet adı; kurulum yazar, boşsa `TTPersisDb`. Evde `ttpersis_home` | `TTPersisDb` |
| `TT_EV_DB` | Evde kullanılacak veritabanı; boşsa `TT_DB_NAME` bir ev adıysa (`ttpersishdb` ya da sonu `_ev`) o kullanılır | — |
| `TT_DB_READONLY_USER` | Database ekranı için salt okunur rol | `ttpersis_ro` |
| `TT_PG_BIN` | `pg_dump`/`pg_restore` klasörü | `C:\Servers\TTPersis_Server\pg\bin` |
| `TT_BACKUP_DIR` | Yerel yedek klasörü | `...\backups` |
| `TT_DRIVE_KLASOR` | Yedeklerin Google Drive klasörü (tam yol); boşsa menü 9 > 11 Drive'ı kendisi bulur | `G:\Drive'ım\db_backup\PG_Db` |
| `TT_FILES_DIR` (planlı) | Disk modunda dosya klasörü | `...\files` |
| `TT_IMPORTS_DIR` (planlı) | Yükleme geçici alanı | `...\imports` |
| `TT_LOG_DIR` | Günlük klasörü; sunucunun kayıtları altındaki `server\` klasöründedir (menü ve yönetim sayfası okur). Değişirse menü 9 > 2 (kur / onar) çalıştırılır | `...\logs` |
| `TT_LOG_LEVEL` (planlı) | `error` / `warn` / `info` / `debug` | `info` |
| `TT_AUTO_MIGRATE` | Açılışta göçleri uygula | `false` (güncelleme betiği çalıştırır) |
| `TT_MIN_CLIENT` | En düşük istemci sürümü; eskisi 426 alır | `0.2.0` |
| `TT_PYTHON` | Python işçisi yolu (boşsa otomatik bulunur) | — |
| `TT_AI_MODEL` | Asistanın kullandığı Claude modeli; boşsa `claude-opus-5-6` | — |
| `TT_AI_UYELIK_KULLANICI` | Claude ve ChatGPT üyeliklerinin sahibi olan program hesabı; üyelikler yalnız onun isteklerinde kullanılır | `admin` |
| `TT_CHATGPT_KLASOR` | ChatGPT oturumunun klasörü; boşsa `config\secrets\integrations\chatgpt` | — |
| `TT_OTOMASYON_ZAMANLAYICI` | `0`: otomasyon akışlarının zamanlayıcısını kapatır; boşsa açık | — |
| `TT_BEKCI` | `1`: takılan sunucuyu sonlandıran bekçiyi açar; yalnız hizmet tanımında (`TTPersis.xml`) verilir | `1` |
| `TT_DEV_HTTP` | Yalnız geliştirme: düz HTTP; yalnız `127.0.0.1` için çalışır | `1` |

## Gizli dosyalar (`config\secrets\`)
| Dosya | İçerik |
|---|---|
| `db-password` | Uygulama rolünün parolası |
| `db-readonly-password` | Salt okunur rolün parolası |
| `backup-password` | Yedek şifresi (≥ 16 karakter) |
| `integrations\google-client-secret` | Google bağlantısının gizli anahtarı |
| `integrations\anthropic-api-key` | Asistanın Claude API anahtarı; `ai.kullan` izni olan herkesin istekleri bununla gider. Yazıldıktan sonra hizmet yeniden başlatılır |
| `integrations\claude-oauth-token` | Kişisel Claude üyeliğinin belirteci (`claude setup-token` üretir, bir yıl geçerli). Yalnız `TT_AI_UYELIK_KULLANICI` hesabının Claude Agent istekleri bununla gider: Anthropic, başkalarının isteklerini kişisel üyelikten geçirmeyi yasaklar. Tanımlı hiçbir model yoksa asistan kapalıdır, program etkilenmez |
| `integrations\chatgpt\` | ChatGPT üyeliğinin oturumu. AI > Modeller ekranından bağlanınca program yazar ve yeniler; elle dosya konmaz. Hizmetin buraya yazma izni gerekir (menü 9 > 2 verir) |
| `session-secret` (planlı) | Oturum imzası |

Ekrandan eklenen model anahtarları (AI > Modeller) dosyada değil, veritabanında şifreli durur; şifre çözme anahtarı `.kaynak-anahtari` dosyasındadır.

Gizli dosyalar düz dosyadır (kullanıcı kararı), yalnız sunucu hizmetinin hesabı (`NT SERVICE\TTPersis`) ve yöneticiler okuyabilir (izni kurulum maddeleri verir). Yedek parolası ve anahtarlar **yedek klasörüne ve Drive'a asla yazılmaz.**

## DB çalışma ayarları (`/admin` > Ayarlar)
`backup.time`, `backup.keep_local_days` ve `backup.catchup_hours` `ayar` tablosundadır. Sayfada değiştirilmemişse `server.env` içindeki `TT_YEDEK_SAATLER`, `TT_YEDEK_SAKLA`, `TT_YEDEK_ESKI_SAAT`, o da yoksa aşağıdaki varsayılan geçerlidir. En yeni 7 yedek hiç silinmez. İkinci klasör yalnız dosyadadır (`TT_YEDEK_KOPYA_KLASOR`).

| Anahtar | Varsayılan | Anlamı |
|---|---|---|
| `backup.time` | `20:00` | Günlük yedek saati; en çok 4 saat, virgülle |
| `backup.keep_local_days` | 7 | Yerel yedek saklama (7–365 gün) |
| `backup.keep_drive_daily` / `backup.keep_drive_weekly` | 14 / 8 | Drive saklama; sabittir, sayfadan değiştirme planlı |
| `backup.catchup_hours` | 12 | 1–168 saat. Son başarılı yedek bu kadar saatten eskiyse açılışta hemen yedek al (bkz. aşağı) |
| `access.device_approval` | kapalı | Cihaz onayı (`/admin` > Cihazlar; `mimari.md`) |
| `work_hours.*` | hafta içi 08:30–18:00 | *planlı* · Çalışma saatleri (uyarıların hangi saatte anlamlı olduğu) |
| `storage.mode` | `db` | *planlı* · Dosya depolama: `db` / `disk` (iki yönlü geçiş) |
| `alerts.screen` | açık | *planlı* · Uyarılar ekrana (bugün hep açık) |
| `features.api` | kapalı | Dış API; `/admin` > Modüller ya da programda Yönetim > API (`ayar` tablosunda kendi anahtarıyla durur) |

### `catchup_hours` (eski `HR_YEDEK_ESKI_SAAT`) ne yapar
Sunucu açılırken son **başarılı** yedeğin yaşına bakılır. Yaş bu değerden büyükse (varsayılan 12 saat) zamanlanmış saati beklemeden hemen bir yedek alınır. Kaçan 20:00 yedeği bu süreye bakılmadan zaten telafi edilir; sunucu açık kaldığı sürece bu kural çalışmaz. Kaynak: `apps/server/src/yedek-zamanlayici.ts`, `yedek-plan.ts`.

## Eski anahtarlardan eşleme
| Eski | Yeni |
|---|---|
| `HR_PG_HOST`, `HR_PG_PORT` | `TT_DB_HOST`, `TT_DB_PORT` |
| `HR_PG_DATABASE`, `HR_PG_USER` | `TT_DB_NAME`, `TT_DB_USER` |
| `HR_PG_PASSWORD` | `secrets\db-password` |
| `HR_PG_BIN` | `TT_PG_BIN` |
| `HR_SERVER_HOST`, `HR_SERVER_PORT` | `TT_HOST`, `TT_PORT` |
| `HR_TLS_CERT`, `HR_TLS_KEY` | `TT_TLS_CERT`, `TT_TLS_KEY` |
| `HR_DEV_HTTP` | `TT_DEV_HTTP` |
| `HR_MIN_ISTEMCI` | `TT_MIN_CLIENT` |
| `HR_YEDEK_KLASOR` | `TT_BACKUP_DIR` |
| `HR_YEDEK_PAROLA` | `secrets\backup-password` |
| `HR_YEDEK_SAKLA` | `backup.keep_local_days` |
| `HR_YEDEK_ESKI_SAAT` | `backup.catchup_hours` |
| `HR_MESAI_*` | `work_hours.*` |
| `HR_PYTHON` | `TT_PYTHON` |

`HR_` anahtarlarını okuyan bir geçiş katmanı yoktur: eski sunucudan geçerken `server.env` bu tabloya göre yeniden yazılır.
