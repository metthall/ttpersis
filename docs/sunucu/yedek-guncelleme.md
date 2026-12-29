# Yedek, geri yükleme, güncelleme

**Durum: 20:00 zamanlaması yazıldı (menü 9 > 10 açar; server makinede henüz açılmadı), `ttpersis yedek` ve `ttpersis geri-yukle` (prova) çalışır; Drive kopyası planlıdır.** Mevcut eski betikler (`yedek.mjs`, `geri-koy.mjs`, `guncelle.ps1`) davranış olarak temel alınır, yeni düzene göre yeniden yazılır.

## Yedek
- **Ne zaman:** her gün **20:00**, hafta sonu dahil. Zamanlamayı sunucu hizmetinin kendisi yapar (`apps/server/src/yedek-zamanlayici.ts`); Windows zamanlanmış görevi yoktur. Sunucu kapalıyken kaçan yedek açılışta telafi edilir, başarısız yedek 15 dakikada bir yeniden denenir. Kurallar: `yedek-plan.ts`, ayarlar: `config.md`.
- **Açmak:** menü 9 > 10 (yönetici). Klasörü, izinleri ve `backup-password` dosyasını hazırlar, hizmeti yeniden başlatır ve ilk yedeği hizmetin almasını bekler.
- **Ne içerir:** bugün yalnız veritabanı dökümü (`pg_dump`); yüklenen dosyalar da veritabanında durduğu için içindedir. `files\` (disk modu) ve `config` eklenmesi planlı. Paket `backup-password` ile **şifrelenir**. Parola ve anahtarlar pakete ve Drive'a yazılmaz.
- **Nerede:** önce yerel `backups\` (7 gün saklanır; en yeni 7 yedek yaşına bakılmadan kalır). İkinci kopya Google Drive (`G:\Drive'ım\TTPersis-Yedek`; 14 günlük + 8 haftalık saklanır).
- **Drive kopyası ayrı görev:** `G:` yalnız `IK GENEL` oturumunda bağlı olduğu için `TTPersis-DriveCopy` zamanlanmış görevi o kullanıcıyla çalışır ve yerel yedeği Drive klasörüne taşır. Hizmet (`NT SERVICE\TTPersis`) Drive'a yazmaz.
- NAS kopyası ertelendi. Yedek, NAS'taki İK/işe alım paylaşımlarına **konmaz**; ayrı paylaşım ve ayrı yedek kullanıcısı gerekirse sonra açılır.
- Uyarı: son yedek çok eskiyse uyarı **yalnız ekranda** (menü 1 Durum, programdaki genel durum) görünür; e-posta/Telegram sonra (`baglantilar.md`).

## Geri yükleme
- Menü madde 5. Önce **mevcut durum için güvenlik yedeği** alınır, sonra seçilen paket açılır. Veritabanları silinmeden önce onay istenir.
- **Geri yükleme provası ayda bir** yapılır (geçici veritabanına; canlıya dokunmaz). Prova yapılmamış yedek güvenilir sayılmaz.

## Eve alma paketi
Bazen evde çalışmak için gerçek veri eve götürülür. Dosyalar veritabanında olduğu sürece **DB + dosyalar tek pakettir.** Menü madde 6:
- **Hızlı paket:** yalnız veritabanı.
- **Tam paket:** veritabanı + `files\` (disk modundaysa dosyalar da).
Eve alınan veri gerçek kişisel veri içerir: pakete yalnız Metin erişir, repoya, buluta (Drive hariç şifreli yedek) ya da paylaşılan klasörlere konmaz. Evden geri dönüşte paket yeniden şirkete taşınır ve geri yükleme kuralları geçerlidir.

## Dosya depolama (db ↔ disk)
Dosyalar önce **veritabanında** (BYTEA) kalır; temel sistem oturunca isteğe bağlı diske geçilir. `storage.mode` ayarı iki yönlüdür: disk → db ve db → disk taşıma araçla yapılır, veri kaybolmaz, taşıma sonrası sayım doğrulaması çalışır. Disk modunda yedek paketi `files\` klasörünü de içerir.

## Güncelleme (menü madde 4)
1. Ön kontrol (disk, hizmet durumu, bekleyen oturumlar).
2. **Zorunlu yedek.** Yedek alınamazsa güncelleme durur; yedeksiz zorla güncelleme yoktur.
3. Yeni sürüm kodu yeni klasöre alınır, bağımlılıklar kurulur (`npm ci`, Python `uv sync --frozen`), arayüz derlenir.
4. Veritabanı göçleri (yalnız ekleme; dolu veride denenmiş).
5. Hizmet yeni sürüme geçer, **sağlık kontrolü** (`/api/v1/ready`).
6. Sağlık başarısızsa **otomatik geri dönüş**: eski sürüm klasörüne geç, gerekirse yedekten geri yükle.
7. Eski sürüm klasörü saklanır (son 2–3 sürüm).

Dal: şirket bilgisayarı yalnız belirlenen dalı çeker; dal adı değişirse güncelleme bozulur, değişiklik Metin'e bildirilir.

## Göç ve veri kaynağı
Yeni `ttpersis_main` veritabanının ilk verisinin nereden geleceği **AÇIK**: evdeki `ttpersis_main` yedeği mi, şirketteki eski `hrstudio` verisi mi. SQLite→PG taşıma aracı (`apps/server/src/tasima`, `veri-tasi.ts`) ve doğrulama raporu hazırdır; gerçek taşımayı Metin yapar.
