# TT Persis

Ayakkabı perakende firmaları için insan kaynakları ve bordro programı. **Tarayıcı arayüzü + Node.js sunucusu + PostgreSQL.**

Kural ve bağlam için önce [CLAUDE.md](CLAUDE.md), belge dizini için [docs/README.md](docs/README.md).

## Klasörler
| Klasör | İçerik |
|---|---|
| `apps/server` | Node sunucusu: oturum, yetki, API, denetim izi, yedek, web sunucusu |
| `apps/desktop/src/renderer` | React arayüzü (TypeScript, Tailwind, shadcn/ui, AG Grid); `npm run web:build` ile tarayıcı için derlenir |
| `packages/motor` | Bordro hesap motoru (TypeScript, decimal.js) |
| `packages/db-pg` | PostgreSQL katmanı ve göçler (`migrations/*.sql`) |
| `packages/db` | İki sürümün ortak iş kuralları; eski masaüstü (SQLite) katmanı |
| `python/` | Referans motor (`bordro/`) ve Excel, Word, PDF, PDKS işçisi (`isci/`) |
| `docs/` | Güncel belgeler; `docs/arsiv/` tarihçe |
| `ttpersis_files/` | Metin'in verdiği gerçek dosyalar. **Git dışı**, içeriği depoya girmez |

Masaüstü (Electron + SQLite) kodu silinmedi; web arayüzüyle ortak dosyalar var. `npm run dev` yalnız eski masaüstü geliştirmesini başlatır.

## Yerel deneme (örnek veriyle)
Önkoşullar: Node.js 24+, PostgreSQL araçları (`initdb`, `pg_ctl`, `psql`), Python için `uv`.
```powershell
npm ci
Push-Location python; uv sync --locked; Pop-Location
npm run deneme            # başlat  (npm run deneme:durum, npm run deneme:kapat)
```
- Adres `http://127.0.0.1:8444/` (doluysa sıradaki boş port). Kullanıcı `deneme.yonetici`, yalnız örnek veri için parola `Deneme-Parola-26`.
- Üstte **DENEME VERİTABANI** şeridi görünür. 3 örnek firma, 60 uydurma personel, bağımsız PostgreSQL kümesi (`.araclar/yerel-deneme/`). Gerçek ortama bağlanmaz, `.env.local` okunmaz.

## Gerçek sunucu
Kurulum ve işletim: `docs/sunucu/`. Kısaca: `config/server.env.example`'dan `config/server.env`, parola `config/secrets/db-password` dosyasına, `npm run db:migrate`, `npm run web:build`, `npm run ilk-yonetici -w @bordro/server`, `npm run server`. Yeni düzende (planlı) bunlar tek menüden (`ttpersis.cmd`) yapılır.

## Test
```powershell
npm run typecheck
npm test
npm run web:build
Push-Location python; uv run pytest -q -W ignore; Pop-Location
npm run test:pg           # yalnız geçici test kümesiyle
```
Altın veri dosyaları (`data/`) depoda olmadığı için bazı testler kendi koşuluyla atlanır; sonuç raporunda belirtilir.
