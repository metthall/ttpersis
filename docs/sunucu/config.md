# Sunucu ayarları (config)

**Durum: planlı.** İlk taşımada koddaki anahtarların yalnız öneki değişti (`HR_PG_HOST` → `TT_PG_HOST`, `HR_YEDEK_KLASOR` → `TT_YEDEK_KLASOR` …; sonekler aynı). Aşağıdaki `TT_` anahtarları **hedef** yeni düzendir ve sunucu katmanı yazılırken koda uygulanır. Eski anahtarlar `HR_` önekliydi; eşleme en altta.

## Beş tür ayar
| Tür | Nerede | Kim değiştirir | Örnek |
|---|---|---|---|
| Varsayılan | Kod | Geliştirici | günlük düzeyi `info` |
| Ortam ayarı | `config\server.env` | Yönetici (dosyadan) | port, veritabanı adresi, klasörler |
| Gizli bilgi | `config\secrets\*` | Yönetici (dosyadan) | veritabanı parolası, yedek parolası |
| Çalışma ayarı | DB `settings` tablosu | Yönetici (`/admin`) | yedek saati, çalışma saatleri, bildirimler |
| Özellik bayrağı | DB `settings` | Yönetici (`/admin`) | dış API açık/kapalı |

Öncelik: **kod varsayılanı < server.env < işletim sistemi ortam değişkeni < DB çalışma ayarı.**

## `server.env` nedir
Elle yazılan düz metin dosyasıdır; Node.js üretmez. Sunucu açılırken kod okur (`dotenv` benzeri). `KEY=değer` satırlarından oluşur, `#` ile başlayan satır yorumdur. Dosya git'e girmez; repoda yalnız `server.env.example` bulunur. Dosyada **parola yazılmaz**; parolalar `config\secrets\` altındadır ve ayarda yalnız dosya adı geçer.

## Başlangıç doğrulaması (fail-fast)
Sunucu açılırken her anahtar doğrulanır: zorunlu olan eksikse, tür yanlışsa, klasör yoksa ya da parola dosyası okunamıyorsa **sunucu açılmaz** ve neyin yanlış olduğunu sade Türkçe yazar. `postgres` süper kullanıcısı ile bağlanmak reddedilir.

## `TT_` anahtarları
| Anahtar | Anlamı | Örnek |
|---|---|---|
| `TT_ENV` | `production` / `development` / `test` | `production` |
| `TT_ROOT` | Sunucu kök klasörü | `C:\Servers\TTPersis_Server` |
| `TT_HOST` | Dinlenen adres | `0.0.0.0` |
| `TT_PORT` | Dinlenen port | `8444` (son gün `8443`) |
| `TT_TLS_CERT` / `TT_TLS_KEY` | HTTPS sertifikası ve anahtarı (PEM); gerçek kullanımda **zorunlu** | `config\tls\server.crt` |
| `TT_DB_HOST` / `TT_DB_PORT` | Veritabanı adresi | `127.0.0.1` / `5433` |
| `TT_DB_NAME` | Veritabanı adı | `ttpersis_main` |
| `TT_DB_USER` | Uygulama rolü | `ttpersis_app` |
| `TT_DB_READONLY_USER` | Database ekranı için salt okunur rol | `ttpersis_ro` |
| `TT_PG_BIN` | `pg_dump`/`pg_restore` klasörü | `C:\Servers\TTPersis_Server\pg\bin` |
| `TT_BACKUP_DIR` | Yerel yedek klasörü | `...\backups` |
| `TT_FILES_DIR` | Disk modunda dosya klasörü | `...\files` |
| `TT_IMPORTS_DIR` | Yükleme geçici alanı | `...\imports` |
| `TT_LOG_DIR` | Günlük klasörü | `...\logs` |
| `TT_LOG_LEVEL` | `error` / `warn` / `info` / `debug` | `info` |
| `TT_AUTO_MIGRATE` | Açılışta göçleri uygula | `false` (güncelleme betiği çalıştırır) |
| `TT_MIN_CLIENT` | En düşük istemci sürümü; eskisi 426 alır | `0.2.0` |
| `TT_PYTHON` | Python işçisi yolu (boşsa otomatik bulunur) | — |
| `TT_DEV_HTTP` | Yalnız geliştirme: düz HTTP; yalnız `127.0.0.1` için çalışır | `1` |

## Gizli dosyalar (`config\secrets\`)
| Dosya | İçerik |
|---|---|
| `db-password` | Uygulama rolünün parolası |
| `db-readonly-password` | Salt okunur rolün parolası |
| `backup-password` | Yedek şifresi (≥ 16 karakter) |
| `session-secret` | Oturum imzası |
| `integrations\*` | Bağlantı anahtarları (Drive, Gmail…) |

Gizli dosyalar düz dosyadır (kullanıcı kararı), yalnız `svc_ttpersis` ve yöneticiler okuyabilir. Yedek parolası ve anahtarlar **yedek klasörüne ve Drive'a asla yazılmaz.**

## DB çalışma ayarları (`/admin`)
| Anahtar | Varsayılan | Anlamı |
|---|---|---|
| `backup.time` | `20:00` | Günlük yedek saati |
| `backup.keep_local_days` | 7 | Yerel yedek saklama |
| `backup.keep_drive_daily` / `backup.keep_drive_weekly` | 14 / 8 | Drive saklama |
| `backup.catchup_hours` | 12 | Son başarılı yedek bu kadar saatten eskiyse açılışta hemen yedek al (bkz. aşağı) |
| `work_hours.*` | hafta içi 08:30–18:00 | Çalışma saatleri (uyarıların hangi saatte anlamlı olduğu) |
| `storage.mode` | `db` | Dosya depolama: `db` / `disk` (iki yönlü geçiş) |
| `alerts.screen` | açık | Uyarılar ekrana |
| `features.api` | kapalı | Dış API |

### `catchup_hours` (eski `HR_YEDEK_ESKI_SAAT`) ne yapar
Sunucu açılırken son **başarılı** yedeğin yaşına bakılır. Yaş bu değerden büyükse (varsayılan 12 saat) zamanlanmış saati beklemeden hemen bir yedek alınır. Böylece bilgisayar yedek saatinde kapalıysa ya da hizmet çökmüşse açılışta telafi edilir. Kaynak: `apps/server/src/yedek-zamanlayici.ts`, `yedek-plan.ts`.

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

## Uygulama içi değişiklik
Kod tarafında `HR_` okuyan yerler yeni repoda `TT_` okuyacak şekilde değiştirilir. Eski anahtarı bir süre okuyup uyarı veren geçiş katmanı eklenebilir (karar bekliyor).
