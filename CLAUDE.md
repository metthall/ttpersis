# CLAUDE.md — TT Persis

Bu dosya projeye giren her yapay zekâ oturumunun ilk okuyacağı yerdir. Kısa tutulur: **bugünün kuralları ve nereye bakılacağı.** Tarihçe, faz notları ve eski kararlar `docs/arsiv/` altındadır; ihtiyaç olunca oradan okunur.

## Proje nedir
TT Persis, bir **ayakkabı perakende firmasının** (çok firmalı, ~100 lokasyon) insan kaynakları ve bordro programıdır. Mali müşavirlik ofisi için değildir. Zirve Müşavir yalnız **bordro hesabı için referanstır**; arayüzü kopyalanmaz.
Çalışan yapı: **web arayüzü + Node.js sunucusu + PostgreSQL.** Kullanıcı: Metin Halaç. Kullanıcıya her zaman **Türkçe**, kısa ve sade yaz; ham döküm yapıştırma. Saat dilimi `Europe/Istanbul`. Ekran metinleri Türkçe; yeni sunucu katmanında dosya/klasör/ayar adları İngilizce.

## Önce bunları bil
1. **Şimdilik doğrudan `main`'de çalışılır** (Metin, 29 Aralık 2026: proje henüz başlamadı). Sistem oturunca işler ayrı dallara ve PR'a geçer; geçiş kararını Metin verir. Commit/push için Metin'in onayı beklenir.
2. **Gerçek kişisel veri depoya girmez** (ad, TC, IBAN, gerçek ücret, telefon, e-posta). Örnekler uydurma ("Personel A"). `ttpersis_files/`, `config/server.env`, `config/secrets/`, `.env*`, yedekler ve veritabanı dosyaları git dışıdır.
3. **Bordro hesap kuralları izinsiz değişmez** (oran, tavan, dilim, yuvarlama, sıra). Ayrıntı: `docs/bordro-kurallari.md`.
4. **Yayımlanmış veritabanı göçü değiştirilmez**, yeni göç eklenir. Numaralar sıralıdır. Ayrıntı: `docs/veritabani.md`.
5. **Şirket sunucusuna ve gerçek veritabanına Metin'in onayı olmadan dokunulmaz.** Komutları çalıştırmak yerine Metin'e verirsin; yalnız okuma komutları örnek verilebilir.
6. Emin olmadığın yasal/mali noktada tahmin yürütme; koda ve belgeye **AÇIK** notu yaz.

## Mimari (kısa)
```
Tarayıcı (React)  ──HTTPS──▶  Node sunucusu  ──▶  PostgreSQL
apps/desktop/src/renderer      apps/server        packages/db-pg
                                   │
                                   ├─ packages/motor   TS bordro motoru (hesabı yalnız o yapar)
                                   ├─ packages/db      iki sürümün ortak iş kuralları
                                   ├─ packages/ai      asistan çekirdeği + skill'ler (yalnız okur, hesap yapmaz)
                                   └─ python/          referans motor + Excel/Word/PDF/PDKS işçisi
```
- **Bordro çekirdektir.** Prim, Mesai, Yan Haklar gibi modüller bordroya doğrudan yazmaz; sonuçları **öneridir**, yalnız onayla işlenir.
- Para veritabanında tam sayı **kuruş**tur. Hesap `decimal.js`, `ROUND_HALF_UP`, 0,01.
- TS motoru ile Python referans motoru kuruşu kuruşuna aynı sonucu vermek zorundadır.
- Her veri değişikliği eski/yeni değeriyle **denetim izine** yazılır. Kilitli bordro ayına dokunan değişiklik reddedilir.
- **Yapay zekâya TC ve IBAN gitmez, ad ve ücret gidebilir** (Metin, 29 Aralık 2026). Modele giden her şey `packages/ai/src/suzgec.ts` süzgecinden geçer (ekran görüntüleri `apps/server/src/ai/goruntu.ts` ile karartılır); asistana yazan kanal eklenmez (iş yapan araçlar yalnız agentlara verilir, `docs/yapay-zeka.md`). Kişisel Claude ve ChatGPT üyelikleri yalnız sahibinin hesabına (`TT_AI_UYELIK_KULLANICI`) bağlıdır; diğerleri API anahtarı ya da yerel modelle çalışır (AI > Modeller).
- Yetki sunucuda zorlanır; kapısı olmayan kanal kapalıdır (`docs/yetki-modeli.md`).
- Ayrıntı: `docs/mimari.md`. Modül listesi ve durumlar: `docs/moduller.md`.

## Varsayılanlar
- **İlk yönetici hesabının kullanıcı adı `admin`dir** (Metin, 29 Aralık 2026); `yonetici` adı kullanılmaz.
- **Her açılışta "Tüm firmalar" seçilidir.** Firma seçimi kalıcı değildir. Firma isteyen ekran firma seçtirmez: ya birleşik liste + firma sütunu, ya firma başına bölüm gösterir, ya da tek firmaya yazan işlem firmayı işlemin içinde sorar. Resmî çıktılar (APHB, MUHSGK) firma ve işyeri başına **ayrı dosya** üretir; iki firmanın verisi hiçbir dosyada birleşmez.
- Sol menü gruplarının listesi `docs/moduller.md` içindedir; yeni modül `apps/desktop/src/renderer/src/moduller.ts` kaydına eklenir.

## Komutlar
```powershell
npm ci                        # bağımlılıklar
npm run typecheck             # tip kontrolü
npm test                      # motor + ai + db + db-pg + server
npm run test:pg               # PostgreSQL gerektiren testler (yalnız geçici test kümesiyle)
npm run web:build             # arayüz derlemesi
npm run db:migrate            # göçleri uygula
npm run deneme                # örnek verili yerel deneme (deneme:durum, deneme:kapat)
cd python; uv run pytest -q -W ignore      # Python testleri (hızlı: -m "not golden")
```
- Yerel deneme gerçek ortamdan bağımsızdır: kendi PostgreSQL kümesi, uydurma veri, `http://127.0.0.1:8444/`, kullanıcı `deneme.yonetici`. `.env.local` okunmaz.
- Başarısız test yeşil gösterilmez; çalıştırılamayan test PR'da açıkça yazılır.
- Motor kuralı değişirse sıra: Python referansı + `test_golden` → TS → fikstürü yeniden üret → eşitlik testi.

## Uzman denetimi
İş bitince, `main`'e girmeden önce, **yalnız ilgili** uzman alt ajanı **bir kez** çağır (`.claude/agents/`): tutar ya da beyanname → `bordro-mevzuat-uzmani`; yetki, kişisel veri, dışarı giden veri → `guvenlik-kvkk-uzmani`; görünür ekran → `arayuz-uzmani`; çalışan kod → `test-uzmani`; tablo, göç, indeks, ağır sorgu → `veritabani-yoneticisi`. Yalnız belge değiştiyse hiçbiri. Uzman düzeltmez, raporlar; Yüksek bulgu kapanmadan iş bitmiş sayılmaz. Bu kural alt ajan kullanmak için Metin'in açık isteğidir (30 Aralık 2026). Ayrıntı: `docs/uzman-ajanlar.md`.

## Betikler ve klasör sınırı
- **Sunucu işletimi `ops/` altındadır** (menünün tüm maddeleri yazıldı; hepsi tek dosyada (`ops/ttpersis.ps1`); eve alma `apps/server/scripts/` araçlarını çağırır, sunucu hizmeti `TTPersis`, WinSW) (`ttpersis.cmd` + `ops/ttpersis.ps1`, kullanıcının kendi betikleri `ops/custom/`). Yeni işletim betiği buraya girer.
- `apps/server/scripts/` uygulamanın iç Node araçlarıdır; yeni betik ekleme, kullanıcı orada çalışmaz.
- **Eklentiler `plugins/` altındadır** (manifest zorunlu, bordroya yazmaz; ayrıntı `plugins/README.md`).
- Yer tutucu klasörler (planlı): `tests/smoke/`, `templates/`, `seeds/`, `hooks/`, `i18n/`, `docs/runbooks/`; her birinin README'si amacını söyler.
- Eski `apps/server/hizmet/` klasörü kaldırıldı; işleri `ops/ttpersis.ps1` içine taşındı. `ops/` altına ayrı betik dosyası ekleme.

## Yeni sunucu katmanı (planlanan)
**Ayar düzeni yazıldı:** `TT_` anahtarları `config/server.env`'de, parolalar `config/secrets/` altında; tek okuyucu `packages/db-pg/src/ayar-dosyasi.mjs` (menünün karşılığı `ops/ttpersis.ps1` `Env-Oku`), yeni anahtar `docs/sunucu/config.md`'ye de yazılır. **`TTPersisDb` kurulumu yazıldı** (menü 9 > 8; server makinede çalışıyor). **`TTPersis` sunucu hizmeti yazıldı** (WinSW, menü 9 > 1 denetim, 2 kur/onar, 6 kaldır; server makinede çalışıyor). Menü eski sistemin `HRStudio*` görevlerine dokunmaz. **Yönetim sayfası > Sunucu ve izleme yazıldı** (`/admin`, yalnız okur; `rotalar/sunucu-durum.ts`, dakikalık ölçüm `izleme.ts` → `metrics`). **Yönetim sayfası > Veritabanı yazıldı** (`rotalar/veritabani.ts`, arka plan `vt-izleme.ts` → `vt_*` tabloları; sağlık denetimleri, tabloya bakım, gece bütünlük denetimi). **Yönetim sayfası > Kayıtlar yazıldı** (`rotalar/kayitlar.ts`; günlüğün tek okuyucusu `gunluk.ts`). **Ayarlar, İşler, Modüller, Bağlantılar bölümleri yazıldı** (`rotalar/sunucu-ayarlari.ts`, `isler.ts`, `moduller.ts`, `baglantilar.ts`; yedek saati ve saklama `calisma-ayari.ts` üzerinden `ayar` tablosundan okunur; port, veritabanı ve sertifika sayfadan değiştirilmez). **20:00 yedeği yazıldı** (menü 9 > 10 açar; zamanlamayı sunucu yapar: `yedek-zamanlayici.ts`). **Google Drive kopyası yazıldı** (menü 9 > 11, 12 kapatır; `TTPersis-DriveCopy` görevi). Tasarım ve kararlar: `docs/sunucu/`. Bunlar henüz kod değilse belgede "planlı" yazar; planlı olanı mevcut gibi anlatma.

## Belgeler
| Konu | Dosya |
|---|---|
| Belge dizini | `docs/README.md` |
| Mimari | `docs/mimari.md` |
| Modüller ve durum | `docs/moduller.md`, `docs/yol-haritasi.md` |
| Bordro hesap kuralları | `docs/bordro-kurallari.md` |
| Veritabanı ve göçler | `docs/veritabani.md` |
| Yetki | `docs/yetki-modeli.md` |
| Otomasyon | `docs/otomasyon.md` |
| Belge Okuyucu | `docs/belge-okuyucu.md` |
| Asistan, agentlar, skill'ler, araçlar | `docs/yapay-zeka.md` |
| Uzman denetçi alt ajanlar | `docs/uzman-ajanlar.md` |
| Sunucu (mimari, ayarlar, yedek, bağlantılar) | `docs/sunucu/` |
| Tarihçe, faz notları, eski kararlar, açık noktalar | `docs/arsiv/` |

Bir modülü değiştirdiğinde ilgili belgeyi aynı PR'da güncelle.
