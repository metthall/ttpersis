# Yedek, geri yükleme, güncelleme

**Durum: 20:00 zamanlaması yazıldı (menü 9 > 10; server makinede açık), `ttpersis yedek` ve `ttpersis geri-yukle` (prova) çalışır; Google Drive kopyası yazıldı (menü 9 > 11; server makinede açık).** Mevcut eski betikler (`yedek.mjs`, `geri-koy.mjs`, `guncelle.ps1`) davranış olarak temel alınır, yeni düzene göre yeniden yazılır.

## Yedek
- **Ne zaman:** her gün **20:00**, hafta sonu dahil; saat `/admin` > Ayarlar bölümünden değişir. Zamanlamayı sunucu hizmetinin kendisi yapar (`apps/server/src/yedek-zamanlayici.ts`); Windows zamanlanmış görevi yoktur. Sunucu kapalıyken kaçan yedek açılışta telafi edilir, başarısız yedek 15 dakikada bir yeniden denenir. Kurallar: `yedek-plan.ts`, ayarlar: `config.md`.
- **Açmak:** menü 9 > 10 (yönetici). Klasörü, izinleri ve `backup-password` dosyasını hazırlar, hizmeti yeniden başlatır ve ilk yedeği hizmetin almasını bekler.
- **Ne içerir:** bugün yalnız veritabanı dökümü (`pg_dump`); yüklenen dosyalar da veritabanında durduğu için içindedir. `files\` (disk modu) ve `config` eklenmesi planlı. Paket `backup-password` ile **şifrelenir**. Parola ve anahtarlar pakete ve Drive'a yazılmaz.
- **Nerede:** önce yerel `backups\` (7 gün saklanır, süre `/admin` > Ayarlar bölümünden değişir; en yeni 7 yedek yaşına bakılmadan kalır). İkinci kopya şirket hesabının Google Drive'ında, `db_backup\PG_Db` klasöründedir (Metin, 29 Aralık 2026): yedeği olan son 14 günün ve son 8 haftanın en yeni yedeği kalır.
- **Drive kopyası ayrı görev:** Drive uygulaması yalnız `IK GENEL` oturumunda çalıştığı için `TTPersis-DriveCopy` zamanlanmış görevi o kullanıcıyla, oturum açıkken 30 dakikada bir çalışır (oturum açılınca da 3 dakika sonra) ve yeni yedekleri Drive klasörüne kopyalar. Hizmet (`NT SERVICE\TTPersis`) Drive'a yazmaz; görev de parolaları okumaz. Kopya özetle doğrulanır, eskiler ancak kopyalar tamamsa silinir. Klasörde başka dosyalar ya da eski sistemin aynı biçimde adlandırılmış yedekleri olabilir: görev yalnız kendi koyduğu kopyaları siler (liste `drive-durum.json` içinde).
- **Açmak / kapatmak:** menü 9 > 11 / 9 > 12 (yönetici; `IK GENEL` oturumu ve Drive uygulaması açıkken). Drive klasörü kendiliğinden bulunur; farklı bir yer için `TT_DRIVE_KLASOR` (`config.md`).
- **Sınır:** görev dosyayı Drive klasörüne koyar, buluta yüklemeyi Drive uygulaması yapar; yüklemenin bittiği buradan ölçülemez. İlk açılışta drive.google.com'dan gözle denetlenir.
- **Durum:** `backups\drive-durum.json`. Kopya 48 saat yenilenmezse menü 1 ve programdaki genel durum uyarır.
- **Yerel test:** `apps/server/test/drive-kopya.test.ts`, uydurma dosyaları geçici klasörler arasında Windows PowerShell 5.1 ile kopyalar. Alt süreç `PSModulePath` değerini kendi varsayılanından oluşturur; PowerShell 7 modülleri miras alınarak `Get-FileHash` komutunun gizlenmesi engellenir. Gerçek Drive'a ve sunucu ayarlarına başvurulmaz.
- NAS kopyası ertelendi. Yedek, NAS'taki İK/işe alım paylaşımlarına **konmaz**; ayrı paylaşım ve ayrı yedek kullanıcısı gerekirse sonra açılır.
- Uyarı: son yedek çok eskiyse uyarı **yalnız ekranda** (menü 1 Durum, yönetim sayfası > Sunucu ve Genel durum) görünür; e-posta/Telegram sonra (`baglantilar.md`).

## Geri yükleme
- Menü madde 5. Önce **mevcut durum için güvenlik yedeği** alınır, sonra seçilen paket açılır. Veritabanları silinmeden önce onay istenir.
- **Geri yükleme provası ayda bir** yapılır (geçici veritabanına; canlıya dokunmaz). Prova yapılmamış yedek güvenilir sayılmaz. Sonucu yedek klasöründeki `prova-durum.json` dosyasına yazılır; yönetim sayfası > Veritabanı buradan okur, 35 günü geçerse uyarır.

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

## İlk verinin alınması (menü 9 > 13)
Kaynak (Metin, 29 Aralık 2026): eski sistemin 28 Aralık 2026 17:48 yedeği, `ttpersis_dump_org.dump` + `ttpersis_dump_org.kunye.json` (kaynak veritabanı `hrstudio`, şema 73). Metin o saatten sonra eski sisteme veri girmediğini bildirdi; eski sisteme bağlanılmaz.
- **Ne yapar** (`db-tasi.mjs al`): dosyanın boyutunu ve SHA-256 özetini künyeyle karşılaştırır, şimdiki veritabanının dökümünü alır, dosyayı geçici bir veritabanına açar, bütün tabloların satır sayısını künyeyle karşılaştırır, eksik göçleri orada uygular, sonra sunucuyu durdurup veritabanının adını değiştirir, sunucuyu açar ve sağlığına bakar. Bir adım başarısızsa şimdiki veri yerinde kalır ya da geri konur.
- **Hesaplar** (Metin, 29 Aralık 2026): dosyadaki hesapların hiçbiri alınmaz; yalnız bu sunucudaki `admin` kalır, parolası aynıdır (`--yalniz-admin`). Eski hesaplara bağlı iş kayıtları (yüklemeler, çıktılar, çalışma alanları) `admin`'e geçer; denetim izindeki kullanıcı adları metindir, değişmez. Bu sunucunun yedek, cihaz onayı ve dış API ayarları ile onaylı bilgisayarları da burada kalır.
- **Gelmeyenler:** veri kaynağı parolaları ve Google bağlantısı eski sunucudaki `.kaynak-anahtari` dosyasıyla şifrelidir, dosyadan açılamaz; ekrandan yeniden yazılır.
- **Geri dönüş** (menü 9 > 14, `db-tasi.mjs geri`): aktarımdan önceki veritabanı `<ad>_eski_<tarih>` adıyla durur, yerine konur. Hiçbir veritabanı silinmez.
- Dosya şifresizdir ve gerçek kişisel veri içerir: aktarım doğrulanınca indirilen kopya silinir.
- SQLite→PG taşıma aracı (`apps/server/src/tasima`, `veri-tasi.ts`) bu iş için kullanılmaz.
