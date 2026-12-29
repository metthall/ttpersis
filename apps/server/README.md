# @bordro/server — TT Persis sunucusu (PostgreSQL)

Güncel web sunucusu: kimlik/yetki, uygulama API'si ve `/` altındaki ortak React arayüzünü sunar. Başlangıç ve örnek verili bağımsız deneme için [ana README](../../README.md) dosyasını kullanın.

## Kurulum (geliştirme)
1. PostgreSQL'de `hrstudio_dev` veritabanı ve `hrstudio_dev` rolü var (süper kullanıcı `postgres` uygulamada KULLANILMAZ).
2. `config/server.env.example` → `config/server.env` kopyalayıp doldurun; veritabanı parolasını `config/secrets/db-password` dosyasına yazın (ikisi de git'e girmez). Ayrıntı: `docs/sunucu/config.md`.
3. `npm ci`, Python klasöründe `uv sync --locked`, ardından kökte `npm run web:build`.
4. Şemayı kurun: `npm run db:migrate`. Sürüm numarası mevcut göç dosyalarıyla belirlenir.
5. Sertifika (isteğe bağlı): `node apps/server/scripts/dev-sertifika.mjs`, sonra `config/server.env`'de `TT_TLS_CERT`/`TT_TLS_KEY` verin ve `TT_DEV_HTTP`'yi kaldırın.
6. Başlatın: `npm run server`. `/api/saglik` yanıtında `durum=ok` ve `sema=beklenen` olmalıdır; arayüz kök `/` adresindedir.

## Kurallar
- Ayarlar `config/server.env` + `config/secrets/` (ortam değişkeni üstündür); koda adres/parola yok. Hatalı ayarda sunucu açılmaz, bütün sorunları birden yazar. Loglara parola basılmaz.
- HTTP yalnız loopback + `TT_DEV_HTTP=1`; loopback dışında TLS zorunlu.
- Şema yalnız `packages/db-pg/migrations/*.sql` ile kurulur; uygulanmış dosya değiştirilemez (sağlama toplamı).
- Testler: `npm test` (PostgreSQL gerekmez), `npm run test:pg` (ortam değişkenleri tanımlıysa gerçek PostgreSQL; her test kendi şemasında çalışır).

## Kimlik ve yetki (adım 3)
- İlk yönetici: `npm run ilk-yonetici -w @bordro/server` (yalnız kullanıcı tablosu boşsa; kullanıcı adı `admin`; tabloda yalnız eski `yonetici` varsa adını `admin` yapar; geçici parola konsola BİR KEZ yazılır, ilk girişte değiştirilir).
- Giriş: `POST /api/oturum {kullaniciAdi, parola}` → HttpOnly+SameSite=Strict çerez (+ `belirtec`/`csrf` gövdede; Electron `Authorization: Bearer` kullanır, çerezle yazmada `x-csrf-token` gerekir).
- Roller: YONETICI, BORDRO_SORUMLUSU, MUHASEBE, HUKUK, GORUNTULEYICI, FIRMA_GORUNTULEYICI (izin matrisi `0002_kimlik.sql`). Ücret/IBAN/TC alanı ayrı izin. Firma yetkisi kullanıcı başına (veya tüm firmalar).
- Parola scrypt; 5 hatalı girişte 15 dk kilit; IP başına 10 dk'da 20 hatalı giriş → 429. Oturum: PostgreSQL'de, boşta 30 dk / mutlak 12 sa.
- Dönem kilidi: `POST/PUT/DELETE /api/kilit` (varsayılan 10 dk, `ayar.kilit.sure_dk`). Kayıt sürümü: `surum` sütunu, uyuşmazlıkta 409.
- İzinsiz erişim 403 + `denetim_izi` (olay `IZIN_YOK`); kimlik olayları da yalnız-ekleme denetim izinde.

## Giriş sayfası
`npm run server` açıkken tarayıcıda `http://127.0.0.1:8443/` (yalnız yerel geliştirmede `TT_DEV_HTTP=1`). Ana uygulama `public-app/` web derlemesidir. Kök `/` adresindeki `public/` sayfası giriş ve kullanıcı/yetki yönetimi için korunur. Port/TLS `.env.local` ile değişebilir.
