# Karar günlüğü

Tarih · karar veren · karar. Güncel kurallar `CLAUDE.md` ve ilgili belgededir; burası gerekçenin kaydıdır.

## Ürün ve mimari
- **2026-12-02 · Metin:** Zirve'nin yalnız **bordro işlevi** referanstır; arayüzü kopyalanmaz. Ödeme şekli (hep A.Ü.) ve Zirve ek ödeme cetveli kullanılmaz. Çok puantajlı ay kullanılmaz.
- **2026-12-19 · Metin:** Yol haritası 10 bölümlü düzen.
- **2026-12-22 · Metin:** **Bordro çekirdektir**, öteki modüller ona tanımlı sözleşmeyle veri akıtır; modül sonucu öneridir, bordroya yalnız onayla yazılır.
- **2026-12-22 · Metin:** Sunucu kurulum paketi kapsamı yalnız şirket içi, en çok 10 kullanıcı; satış/dış dağıtım yok.
- **2026-12-26 · Metin:** **Her açılışta ve her ekranda "Tüm firmalar"**; firma seçimi kalıcı değil; resmî çıktılar firma ve işyeri başına ayrı dosya.
- **2026-12-25 · Metin:** SGK raporlu günlerde izin aralığı: başlangıç = hastane yatışı varsa o, yoksa rapor başlangıcı; bitiş = rapordaki bitiş tarihi; işbaşı = bitişin ertesi günü (eski "bitiş −1 gün" kuralı kalktı).
- **Eşzamanlı iki şube:** kullanıcı kararı bekleniyor; tek satır kalıyor.

## Güvenlik ve veri
- **2026-12-29 · Metin:** Yapay zekâya **TC ve IBAN gitmez, ad ve ücret gider.** Önceki "kişisel veri maskesiz gitmez" kuralının yerine geçer.
- **2026-12-21 · Metin:** Parametre çift onayı kalır; ikinci onaylayan şirket müdürü.
- **2026-12-21 · Metin:** Yedeğin ikinci kopyası Google Drive'a gider; yalnız şifreli yedek, parola/anahtar oraya asla yazılmaz.
- **Her zaman:** başka firmanın kaydına dokunma girişimi 404 döner; sunucuda şube/lokasyon aynı firmaya ait olmak zorundadır (masaüstünden daha sıkı).
- **Her zaman:** depoda gerçek kişisel veri yok; `ttpersis_files/` git dışı.

## Platform
- **2026-12-25:** `main` = web + sunucu + PostgreSQL. Masaüstü sürümü arşiv dalında; kodu silinmedi.
- **2026-12-26 (Satış yükleme):** satış özetleri aylık tablolara yükleme işleminde yazılır; Excel okuyucu `python-calamine`.

## Yeni sunucu düzeni (28 Aralık 2026 · Metin)
| Konu | Karar |
|---|---|
| Önek | `TT_` (eski `HR_` yerine) |
| Gizli bilgiler | Düz dosyalar (`config\secrets\`) |
| Modüller | Modül manifesti zorunlu |
| API | `/api/v1` |
| Yedek / zamanlanmış işler | Her gün 20:00 |
| Yönetim sayfası | `/admin` |
| Dosyalar | Önce veritabanında; `db`/`disk` ayarı iki yönlü; disk sonra |
| Uyarılar | Şimdilik yalnız ekranda |
| Yedek ikinci kopyası | Google Drive (`G:\Drive'ım`); NAS ertelendi |
| Sunucu hizmeti | WinSW, hizmet adı `TTPersis`, hesap `NT SERVICE\TTPersis` (parolasız; 29 Aralık 2026'da `svc_ttpersis` yerine; zamanlanmış görev değil) |
| Veritabanı hizmeti | Ayrı `TTPersisDb`, port 5433, yalnız `127.0.0.1`; eski PostgreSQL'e dokunulmaz |
| Port | Geçici 8444, son gün 8443 |
| Eski hizmet | `HRStudioSunucu` devre dışı bırakılır, silinmez |
| Çalıştırma | Çok sayıda .cmd yerine tek menü `ttpersis.cmd` |
| Yollar | Ev `D:\01-Claude Project\TTPersis_Server`, iş `C:\Servers\TTPersis_Server`, veritabanı her ikisinde `ttpersis_main` |
| Bağlantılar | Notion, Miro, Craft, Google Workspace vb. planlanır (`sunucu/baglantilar.md`); veri kısıtı sorun değil |

## Yeni repo (28 Aralık 2026 · Metin)
- Ayrı bir "sunucu kabuğu" reposu yerine **tek temiz repo** (`TT_Persis`) kurulur; Metin `hrstudio`'dan tamamen çıkmak istiyor.
- **Geçmişsiz başlangıç ONAYLANDI (2026-12-28, Metin):** tek ilk commit, eski commit geçmişi taşınmaz (eski adlar ve eski veri riski); `hrstudio` kayıt olarak durur. Kod, klasör ve tablo adları Türkçe kalır (risk alınmaz); yalnız `HR_` → `TT_` ve program adı değişir.
- Eski md'ler taşınmaz; yeni kısa belge seti sıfırdan yazılır, tarihçe `docs/arsiv/` altında düzenli tutulur.
- Metin'in verdiği dosyalar için git dışı `ttpersis_files/` (alt klasörler `prim`, `zirve`, `beyanname`, `diger`, `sunucu`).
