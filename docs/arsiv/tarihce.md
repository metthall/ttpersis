# Platform tarihçesi

## Başlangıç: masaüstü tasarımı (2026-12-02)
Proje "Bordro Modülü" adıyla bir **masaüstü uygulaması** olarak başladı:
- **Electron + SQLite** (Electron'un yerleşik `node:sqlite`'ı, WAL; yerel derleme yok, düz SQL göç + küçük tipli katman). SQLite'a tek yazar ana süreçti.
- Arayüz: React + TS, Tailwind + shadcn/ui, **AG Grid Community**, React Hook Form + Zod, TipTap, cmdk, pdf.js.
- **Hesap motoru TypeScript** (`packages/motor`, decimal.js). Python motoru referans olarak kaldı; altın kümede Python ile kuruşu kuruşuna eşit olmak zorunluydu.
- **Python işçisi** ihtiyaç anında başlar, Electron ana süreçle stdio JSON-RPC konuşur (ağ portu yok).
- Kullanıcı modeli: tek düzenleyici + 2 görüntüleyici **gecikmeli salt okunur kopya** (SQLite yedek → ortak klasör). Planlanan: düzenleyici makine host, diğerleri terminal (aynı `api.ts` sözleşmesi ağ üzerinden).
- Para DB'de tam sayı kuruş; denetim izi DB'de, uygulama logu dosyada. Paket yöneticisi npm workspaces.

## Web ve PostgreSQL'e geçiş
Çok kullanıcılı ve çok firmalı kullanım ihtiyacıyla ayrı bir çalışma dalında (`claude/server`) **tarayıcı arayüzü + Node sunucusu + PostgreSQL** yazıldı: oturum, rol/yetki, API, dönem kilidi, denetim izi, yedek, dosya yükleme hattı, SQLite→PostgreSQL taşıma aracı, eşitlik testleri (aynı girdi iki yolda kuruşu kuruşuna karşılaştırıldı).
- 25 Aralık 2026: bu dal `main` oldu. Geçişten önceki `main` (masaüstü) `arsiv/masaustu-main-2026-12-25` dalında ve etiketinde saklandı (`yedek/main-2026-12-23` da durur).
- Masaüstü kodu silinmedi: web arayüzüyle ortak dosyalar var ve ileride istemci bazlı dönüş mümkün.
- `claude/server`, şirket bilgisayarındaki eski `guncelle.cmd` bir kez daha çalışsın diye birkaç hafta `main`'in aynası olarak tutuldu, sonra silinecekti.

## Yol haritası numaralandırması
Önceki dört bölümlü liste 2026-12-19'da **10 bölümlü düzene** çevrildi (fazlar `bölüm.sıra`). Eski belgelerdeki "Faz N" adları eski numaradır:

| Bölüm | Yeni faz ← eski faz |
|---|---|
| 1 Temel | 1.1 ← Faz 1 · 1.2 ← Faz 5 (Database) + 10 · 1.3 ← v35–v36 lokasyon kataloğu/Parametreler · 1.4 ← Excel/Zirve/PDKS sütun eşleştirmeli aktarım |
| 2 Personel | 2.1 ← Faz 2 + v32–v34 (Kişi Kartı) · 2.2 ← Faz 5 (izin/avans/BES) · 2.3 ← Faz 7 · 2.4 ← Faz 9 (belge) + 16 |
| 3 Puantaj | 3.1–3.2 ← Faz 10a-1 · 3.3 ← 10a-2 (Mesai Hesabı) · 3.4 ← 10a-3 (Passgage) |
| 4 Bordro | 4.1 ← Faz 3 + 10 · 4.2 ← Faz 6 · 4.3 ← 10a-2 Dilim 2 · 4.4 ← Faz 8 |
| 5 Finans/Hukuk | 5.1 ← 10c · 5.2 ← 10e · 5.3 ← 10d · 5.4 ← Faz 18 |
| 6 Yan haklar/Prim | 6.1–6.2 Yan Haklar (yeni, yalnız ekran) · 6.3 ← Faz 2.2 (Prim) |
| 7 Raporlama | 7.1 ← Faz 9/9b · 7.2 ← 2.6 (arşivde) · 7.3 ← 2.8 · 7.4 ← Faz 19 |
| 8 Ekip/ofis | 8.1 ← 2.1/13a · 8.2 ← 13b · 8.3 ← 2.3 + 2.4 + 15 · 8.4 ← 2.5 + 2.7 (arşivde) |
| 9 Doğrulama/canlı | 9.1 ← Faz 4 + 10 · 9.2 ← 11 + 12 · 9.3 ← 13 (paketleme) · 9.4 ← 14 + 20 |
| 10 AI/MCP | 10.1 ← 21 · 10.2 ← 22 · 10.3 ← 23 + 24 · 10.4 ← 25 + 26 |

## Yeni repo (28 Aralık 2026)
Sunucu işletimi baştan düzenlenirken proje **temiz bir repoya (`TT_Persis`)** taşınmaya karar verildi: tek repo, geçmişsiz ilk commit, `HR_` yerine `TT_`, "HR Studio" yerine "TT Persis", eski md yığını taşınmadan sıfırdan yazılmış kısa belge seti. Eski `hrstudio` deposu yeni sistem kanıtlanana kadar arşiv/yedek olarak durur. Karar ve gerekçe: `kararlar.md`.

## Çalışma biçimi
Kodu Claude Code, Codex ve Antigravity yazdı; her iş ayrı dalda, `main`'e Claude kontrolü ve kullanıcı onayıyla alındı. Antigravity'de yazılan ve Claude kontrolüyle alınan bölümler: lokasyon kataloğu, PDKS sütun eşleştirme/kadro önerisi, Yan Haklar önizleme, Mesai Hesabı (10a-2), hukuki takip, finans, muhasebe, Rapor Merkezi, Kişi Kartı/SGK devri/eşzamanlı işyeri.
