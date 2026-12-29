# plugins — sunucu eklentileri

**Durum: planlı.** Sunucuya sonradan eklenen, isteğe bağlı parçalar burada durur. Eklenti yoksa ya da kapalıysa uygulama eksiksiz çalışır.

## Kurallar
- Her eklenti kendi klasöründedir ve zorunlu bir `manifest.json` taşır. Manifesti yok, bozuk ya da izni verilmemiş eklenti **yüklenmez**.
- Eklenti **önerir ya da taşır; bordroya yazmaz.** Veriye yalnız manifestinde istediği ve yöneticinin verdiği izinlerle erişir.
- Parola ve anahtar eklentiye yazılmaz; `config\secrets\integrations\` altından okunur. Bağlantı ayarları ve durumları sunucuda `config\integrations\` altındadır, repoda değil.
- `/admin` > Modüller klasördeki eklentileri listeler (yazıldı). Eklentiyi çalıştırma ve açma/kapama planlı.
- Her dış çağrı kayıtlıdır; kişisel veri (TC, IBAN, ücret) maskesiz dışarı gönderilmez.

## Planlı eklentiler
| Klasör | Ne yapar |
|---|---|
| `google-drive-backup/` | Şifreli yedeği Drive klasörüne kopyalar |
| `telegram-alerts/` | Uyarıları Telegram'a gönderir |
| `mcp-server/` | Salt okunur sunucu araçlarını MCP olarak açar (`server.status`, `backup.list`, `jobs.failed`, `logs.errors`, `metrics.recent`) |

Uygulamanın kendi MCP ucu (`/api/v1/mcp`, `apps/server/src/api/mcp.ts`) eklenti değildir, uygulamanın parçasıdır ve orada kalır.

## `manifest.json` örneği
Bkz. `_example/manifest.json`. Alanlar: `id`, `name`, `version`, `description`, `permissions` (istenen izinler), `settings` (okuduğu ayar anahtarları), `enabled` (varsayılan kapalı).
