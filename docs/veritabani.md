# Veritabanı

Göç **0106** bağımsız `tazminat_bordrosu`, kişi bazında gerçekleşen maaş eşlemesi `finans_maas_esleme` ve sütundan bağımsız `maas_donem_bloke` tablolarını ekler. Eski çıkışlar değiştirilmez; yeni çıkışlar öneri olarak işaretlenir. Finans hareketi ödeme kanalı saklar. Kişi/ay tekilliği ve para/durum kısıtları veritabanındadır; durum geçişi ve mutabakat uygulamadadır. Ayrıntı: `tazminat-bordrolari.md`.

Göç **0104**, `belge_okuma_sablonu.ad` için Türkçe harf eşitliği ve NFC normalizasyonu kullanan ek UNIQUE indeks getirir. Kurulumun `locale=C` olması ad tekilliğini bozmaz. Yayımlanmış göç, eski indeks ve kayıtlar değiştirilmez. Yeni kurala göre önceden çift ad varsa göç durur; otomatik veri düzeltmesi yapmaz. Ayrıntı: `belge-okuyucu.md`.

Etkin veritabanı **PostgreSQL**'dir (`packages/db-pg`). SQLite (`packages/db`) eski masaüstü sürümünün katmanıdır; kodu korunur ve SQLite→PostgreSQL taşıma aracı ona dayanır.

## Göç (migration) kuralları
- Göç numaraları **sıralı ve boşluksuzdur.** Eklemeden önce klasörün sonunu oku: PostgreSQL `packages/db-pg/migrations` (son: `0108_access_raporlama.sql`), SQLite `packages/db/src/migrasyonlar.ts` (son: v53). Numara atlanmaz, yeniden kullanılmaz.
- **Yayımlanmış göç değiştirilmez.** Yorum ve boşluk dahil tek karakter bile değişse dosyanın sağlaması (sha256) bozulur ve o göçün uygulandığı her veritabanı "uygulandıktan sonra değiştirilmiş" hatasıyla açılmaz. Toplu "ad değiştir" işlemlerinde `migrations/` hariç tutulur.
- **Yalnız ekleme:** yeni tablo/sütun/indeks, `IF NOT EXISTS`. Sütun/tablo silme, yeniden adlandırma, veri değiştirme/silme yok; gerekirse önce ekle, sonra ayrı sürümde (Metin onayıyla) temizle.
- Gerçek veride çalışacak göç, **dolu bir veritabanında** (uydurma veriyle) denenmeden birleşmez; geri dönüş yolu (yedek) PR açıklamasına yazılır. Eski sürüm yeni sütunu yok sayabilmelidir.
- Şema değişince tip dosyaları (`apps/desktop/src/shared/tablolar.ts`, `packages/db/src/tipler.ts`) ve testler birlikte güncellenir.
- `packages/db-pg/migrations/ESLEME.md` SQLite tablolarının PostgreSQL karşılığını anlatır.
- **Zaman damgaları:** SQLite→PG taşımada saat dilimsiz damgalar `Europe/Istanbul` kabul edilir (SQLite `localtime` varsayılanı); açık `Z`/ofset korunur. Geceyarısı ve ay sınırı `apps/server/test/tasima.pg.test.ts` ile doğrulanır; mevcut kayıtlar geriye dönük değiştirilmez.

## Veritabanı ve uygulama sınırı (yeni kod)
Ölçek: tek firma grubu, az kullanıcı. Kurallar yeni kod içindir; çalışan eski kodu bu gerekçeyle toptan değiştirme.
- **Veritabanında:** biçim, aralık, tekillik, ilişki (`CHECK`, `NOT NULL`, `UNIQUE`, `FOREIGN KEY`). Zod/uygulama doğrulaması bunun yerine geçmez, tamamlar. Türkçe sıralama için `COLLATE "tr-TR-x-icu"`. Tarih aralığı `DATE`/`TIMESTAMPTZ` ile süzülür, metne çevrilip karşılaştırılmaz.
- **Uygulamada:** iş mantığı, hesap, onay akışı, durum geçişi, yetki, dosya üretimi (PDF/Excel), dış API/e-posta, kuyruk. İşlem (transaction) bu işlerle bloklanmaz.
- **Yasak:** trigger'a yeni iş kuralı (trigger yalnız sürüm/`updated_at` ve değiştirilemez denetim koruması içindir); yüzlerce satırlık PL/pgSQL; döngüde tek tek sorgu (N+1: `JOIN`/`CTE`/`= ANY($1)` kullan); filtre/sıralama/sayfalama/toplamı ham veriyi çekip uygulamada yapmak.
- **Bordro hesabı SQL'e taşınmaz.** SQL yalnız veri hazırlar. Ağır raporu SQL'e yeniden yazmak ancak motorla kuruşu kuruşuna eşitlik kanıtıyla yapılır.
- **Mevcut trigger'lar** (sicil yayma, izin form no, hizmet tarihi varsayılanı, sürüm, denetim koruması) çalışır; "çağrısı yok" diye silinmez. Denetim izini uygulama aynı işlemde yazar.
- **Şimdilik yok, ölçmeden ekleme:** `PROCEDURE`, tam metin arama, `DOMAIN`/`ENUM`, bölümleme, RLS, okuma kopyası. Ekran yavaşlarsa önce ölçüm, sonra gerekçeli öneri.
- **İstisna: satış verisi (milyonlarca satır).** Toplama ve süzme veritabanında yapılır. Sık okunan raporlar için yükleme sırasında güncellenen özet tablo kullanılır (yenilenme kapsamı belirtilir, tekrar yüklemede çift sayım olmaz). İndeks kararı aynı büyüklükte yapay veriyle ölçülerek verilir.
- **Para toplamı:** PostgreSQL `SUM(bigint)` numeric döndürür; sürücü numeric'i Number'a çevirir. Yeni para toplamları metin/Decimal veya açık güvenli tamsayı sözleşmesiyle işlenir.

## Tablo notları
- `kullanici_ana_tuval` (göç 0101): kullanıcıya özel adlandırılmış ana ekranlar; kullanıcı × kimlik birincil anahtar, kullanıcı × ad tekilliği, boş düzen desteği. Mevcut `ozet:duzenGetir/duzenKaydet` kanallarıyla aktif düzen ve kişisel tuval anlık görüntüleri tek işlemde saklanır. Eski istemci tuval listesini göndermese bile kayıtlar korunur. Salt okunur SQL rolüne kapalıdır. Geri dönüşte eski uygulama sürümü yeni tabloyu yok sayar; göç ve kayıtlar silinmez.
- `bordro_satiri`: `surum` (iyimser kilit, tetikleyici), `motor_surumu`, `parametre_ozeti` (yeniden üretilebilirlik), `hesap_zamani`, `istihdam_id` (çift bordro), `sgk_devir`.
- `kisi`: TC ile tekil kalıcı kart; aynı firmada aynı TC/kişi için en fazla 1 aktif personel kaydı. Aktif tekillik indeksi `sube_id` içerir (eşzamanlı işyeri).
- `istihdam_gecmisi`: dönemin şube/grup/ücret/işe giriş devri.
- `satis_ay_kisi`, `satis_ay_urun_grubu`: satış yüklemesinde aynı işlemde yazılan aylık özetler.
- `ai_gorsel_rapor`: AI `gorsel_rapor` aracı ve otomasyon `grafikRapor` adımının ürettiği PNG/PDF kart raporları (BYTEA ≤ 15 MB, `spec` JSONB ≤ 2 MB). Ücret ve şirket içi analiz içerebileceği için salt okunur SQL rolüne kapalıdır; 90 günü geçen kayıtlar günde bir partili temizlenir.
- Dosyalar şimdilik veritabanında (BYTEA). Yeni sunucuda dosya depolama ayarı `db` / `disk` iki yönlü geçişlidir (`sunucu/config.md`).
- `yanhak_*` (göç 0085): araç ve hatlar (`varlik`), zimmet, gider, kişi hakları (yol, sağlık, lojman), sağlık zeyili, hediye/giyim/özel gün destekleri, hak kuralları. Bir varlığın aynı anda tek açık zimmeti olur. Plaka ya da hat başka firmaya geçince eski kayda bitiş verilir, yeni firmada yeni kayıt açılır; geçmiş maliyet eski firmada kalır. `yanhak_bordro` bordroya gönderimin sürüm numarasıdır.
- `prim_ozel_calisma`, `prim_ozel_kisi` (göç 0086): İkramiye ve Merkez–Depo primi çalışmaları.
- `mesai_ozel_kural`, `mesai_kapanis` (göç 0087): mesai biçimi "Kişiye özel" olanın hesap kuralı (başladığı aydan geçerli) ve kapatılan mesai ayları (satır varsa ay kapalı; `kurallar` o günkü çarpanları saklar, kapalı ay hep bunlarla hesaplanır).
- `ucret_karari`, `ucret_karari_satiri`: toplu zam kararı ve kişi başına eski/yeni tutar. Durum TASLAK → UYGULANDI → GERI_ALINDI; uygulanmış karar silinmez.
- `ucret_kademesi`, `ucret_bandi`, `gorev_kademesi`: kademeler, yürürlük tarihli net/brüt bantlar, görev → kademe (grup geneli).
- `performans_notu` (kişi × yıl, A–D), `kariyer_adimi`, `kritik_gorev`, `halef_adayi`: Kariyer ve Yedekleme ekranı.
- `otomasyon_akisi`, `otomasyon_surumu`, `otomasyon_calismasi`, `otomasyon_adimi`, `otomasyon_onerisi`: akış taslağı, yayımlanmış sürümler, çalışmalar, adım geçmişi ve onay kutusu (göç 0079). Eski `otomasyon_kurali` kayıtları sunucu açılırken akışa çevrilir, tablo silinmez.
- `ai_skill`, `ai_arac`, `ai_agent`, `ai_kapali`, `ai_surum`, `ai_calisma`: AI ekranlarında yazılan skill, araç ve agentlar, önceki sürümleri ve agent çalışmaları (göç 0080, `yapay-zeka.md`).
- `metrics`: sunucu izleme ölçümleri, dakikada bir satır, 30 gün saklanır (`sunucu/mimari.md`).
- `vt_boyut`, `vt_yavas_sorgu`, `vt_denetim`: günlük tablo boyutları (400 gün), yarım saniyeyi aşan sorguların değerleri silinmiş metni ve günlük sayıları (30 gün), gece çalışan veri bütünlüğü denetiminin sonuçları (90 gün). Yönetim sayfası > Veritabanı bunlardan okur (göç 0083, `sunucu/mimari.md`).
- Denetim izinde dosya içeriği ve parola yoktur.

## Veritabanı adları
- Yeni düzende her ortamda veritabanı adı `ttpersis_main`. Betikler adı yalnız ayardan okur; sabit yazılı canlı ad yoktur.
- Örnek verili yerel deneme kendi kümesini kullanır (`.araclar/yerel-deneme/`) ve gerçek ortama bağlanmaz.

## Database ekranı (salt okunur SQL)

Access raporlaması ayrı hesaplarla çalışır: göç **0108**, korumalı `access_rapor_yetki` tablosu ve `v_access_personel`, `v_access_bordro_satirlari`, `v_access_bordro_aylik` görünümlerini ekler. Firma kapsamı oturum hesabına bağlıdır; bordro kaynakları ücret izni ister. Ham tablolar, TC/IBAN ve iletişim alanları açılmaz. Ortak personel/bordro tipleri değişmez. Kurulum ve sınırlar: [Access raporlama](sunucu/access-raporlama.md).
Yalnız `sql.calistir` + tüm firmalar + tüm `alan.*` izni olan kullanıcıya (varsayılan Yönetici) ve **ayrı salt okunur PostgreSQL rolü** kuruluysa açılır. Parola/oturum/yetki/sır tabloları rolden dışlıdır; her sorgu denetim izine yazılır; tek ifade, en çok 5.000 satır.

## Ölçek ve ileri okuma
Büyüme riskleri, rapor mimarisi (veri tanesi, özet tablo, geçersizleştirme), indeks ve JSONB kararları, ölçüm planı ayrıntılı olarak eski `postgresql-olceklenme-referans-kilavuzu.md` içindedir (eski depoda; `arsiv/eski-belgeler.md`). Ölçülmemiş öneri uygulanmış sayılmaz.

- `kullanici_widget_tasarimi` (göç 0102): kullanıcı × tasarım kimliği birincil anahtar; kişisel kütüphane ve silinmiş kimlikler. Aktif tasarımın ölçü, temel JSON biçimi ve içerik boyutu CHECK ile zorlanır. Tam silme tasarımı ve bütün kişisel tuval kullanımlarını tek işlemde temizler; yalnız kimlik silinmiş işaretiyle korunur, eski istemci kaydı yeniden oluşturamaz. Salt okunur SQL rolüne kapalıdır. Eski widgetlar yeni tabloya kopyalanır; eski düzen kayıtları değiştirilmez.

- Göç 0103: `kullanici_widget_tasarimi` için başlığın kırpılmış olması ve 1–8 sekme aralığı ek CHECK kısıtıyla zorlanır. 0102 dosyasının uygulanmış özeti değiştirilmez. Tasarım güncelleme isteği ile yerleşim kaydı ayrıdır; eski yerleşimler güncel kütüphane tanımını geri çeviremez.
