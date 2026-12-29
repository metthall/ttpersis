# Bağlantılar (connector)

**Durum:** Google Drive yedek kopyası, Google Workspace, veri kaynakları ve dış API/MCP (deneme) yazıldı; durumları `/admin` > Bağlantılar bölümünde görünür. Gmail uyarıları, Telegram, Notion, Miro, Craft ve Multinet **planlı**. Sunucu iki yönde dış sistemlerle konuşur. Metin'e göre bağlantılar için veri kısıtı sorun değildir; **TC ve IBAN gönderilmez, ad ve ücret gidebilir** (Metin, 29 Aralık 2026).

## Yön 1: sunucu MCP sunucusu olur
Dış bir yapay zekâ aracı (Claude vb.) sunucuyu **salt okunur** sorgular. İlk araçlar: `server.status`, `backup.list`, `jobs.failed`, `logs.errors`, `metrics.recent`. Varsayılan kapalıdır; yalnız Yönetici açar. Uç: `/api/v1/mcp` (deneme sürümü yazıldı, bkz. `apps/server/src/api/mcp.ts`). Kimlik anahtarla, her çağrı günlüğe yazılır. AÇIK: şirketin kendi imzaladığı sertifikasıyla bağlantı (`NODE_EXTRA_CA_CERTS` gerekebilir) denenmedi.

## Yön 2: sunucu istemci olur
| Öncelik | Bağlantı | Ne için |
|---|---|---|
| 1 | Claude (Anthropic) | Program içi asistan (yazıldı; API anahtarı `integrations\anthropic-api-key` ya da yalnız üyelik sahibi için `integrations\claude-oauth-token`) |
| 1 | ChatGPT, OpenAI, yerel model | Asistanın modelleri; AI > Modeller ekranından eklenir |
| 1 | Google Drive | Yedek ikinci kopyası |
| 1 | Gmail | Uyarı e-postası (sonra; şimdilik uyarılar ekranda) |
| 2 | Telegram | Anlık uyarı |
| 2 | Notion | Belge/not eşitleme |
| 3 | Miro | Şema/akış panosu |
| 3 | Craft | Not/belge |
| 3 | Multinet | Yemek kartı verisi |
| 3 | Takvim / Sheets | Son tarihler, tablo çıktıları |

Planlanan bağlantılar `integrations\` altında kendi ayarı ve durum dosyasıyla yaşayacak; anahtarları `config\secrets\integrations\` içindedir. `/admin` > Bağlantılar her bağlantının durumunu ve son hatasını gösterir (yalnız okur, `rotalar/baglantilar.ts`); bağlantı kapatılınca sistem diğer işleyişini etkilemez (program bağlantısız eksiksiz çalışır).

## Ortak kurallar
- Bağlantı **önerir ya da taşır**, bordro hesabı yapmaz ve bordroya yazmaz.
- Dışarı giden her çağrı kayıtlıdır (kim, ne zaman, hangi veri türü).
- Yazma yapan bağlantı (ör. Drive'a yedek) yalnız şifreli paket gönderir.
- Dış API (`features.api`) bağlantılardan bağımsızdır: başka programların TT Persis verisini salt okuması için anahtar bazlı uçlardır; ad, TC, IBAN, ücret, vergi, SGK sicil numarası hiçbir uçta yoktur.
