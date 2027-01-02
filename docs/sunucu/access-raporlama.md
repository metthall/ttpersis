# Access ile özel sorgu ve rapor

**Durum:** Göç 0108, rapor görünümleri ve hesap açma/kapatma aracı hazırdır. Gerçek sunucuda kurulum ve Microsoft Access bağlantısı henüz denenmedi. PostgreSQL testleri yalnız geçici, uydurma verili kümede çalışır.

**Geliştirme doğrulaması:** Tip kontrolü, Access'e özel 15 PostgreSQL senaryosu (gerekli düzeltmelerden sonra yalnız başarısızlar yeniden çalıştırılarak) ve Windows menü testi geçti. Firma/ücret sınırı, kaynaklara yazma engeli, PUBLIC yetki denetimi, açık parolanın DDL günlüğüne girmemesi ve kapatma/geri alma yolları doğrulandı. Genel testlerde Access dışındaki rapor/bordro testlerinde de başarısızlıklar görüldü; geniş çalışma kullanıcı isteğiyle durduruldu, genel testlerin tamamı geçti sayılmaz. Canlı bağlantı, ODBC tür eşlemesi ve ağ/TLS kurulumu bekliyor.

Veri PostgreSQL'de kalır. Access `.accdb` dosyası kendi sorgularınızı, rapor tasarımlarınızı ve yardımcı tablolarınızı saklar. Bağlı görünümleri yenilediğinizde güncel veriyi okursunuz; ayrıca alınan çevrimdışı kopya kendiliğinden güncellenmez.

## Rapor kaynakları

| Görünüm | Bir satır / benzersiz anahtar | İçerik |
|---|---|---|
| `v_access_personel` | Personel kartı / `personel_id` | Firma, SGK işyeri, güncel lokasyon, sicil, ad-soyad, departman, görev, işe giriş/çıkış |
| `v_access_bordro_satirlari` | Bordro satırı / `bordro_satiri_id` | Dönem işyeri, yıl, ay, puantaj no, durum, personel/istihdam kimliği, güncel sicil/ad-soyad, kayıtlı brüt/net/GV matrahı, hesap zamanı |
| `v_access_bordro_aylik` | Bordro dönemi / `donem_id` | Firma/SGK işyeri/puantaj, ayrı kişi ve satır sayıları, kayıtlı brüt/net/GV matrahı toplamları |

Bordro kaynakları ayrıca **ücret izni** ister. TC, IBAN, iletişim/adres, doğum tarihi, sağlık/ceza, belge içerikleri, bordro JSON'u ve oturum/anahtar tabloları açılmaz. Özel sorgular açılan kolonlarla sınırlıdır.

Para **tam sayı kuruştur**; bordro yeniden hesaplanmaz. Toplamlar `numeric(28,0)` olup kayıpsızdır; kapasite aşımı hata verir. Access'te Double/Single kullanmayın. İlk bağlantıda eşlemeyi doğrulayın: BIGINT → Büyük Sayı; NUMERIC(28,0) → Decimal. Sürücü kayan noktaya çeviriyorsa eşlemeyi düzeltin veya doğrudan geçiş sorgusunda toplamı metin (`::text`) alın. TL gösteriminde sabit duyarlıklı dönüşüm kullanıp kaynak kuruşu koruyun.

Bir kişi aynı dönemde birden fazla istihdam satırında olabilir; kişi ve satır sayısı ayrıdır. İşyerleri/dönemler arasındaki kişi sayılarını toplamak tekil çalışan sayısı vermez. Puantaj numaraları birleştirilmez. TASLAK ve KİLİTLİ dönemler görünür; kesin rapor için `donem_durumu='KİLİTLİ'` süzün. Net ödenecek banka ödemesi, brüt toplam işveren maliyeti değildir.

Personel kaynağı güncel karttır. Bordroda işyeri dönemden, `guncel_*` alanları bugünkü personel kartından gelir; geçmiş mağaza/görev dağılımı güncel karttan türetilmez. Lokasyonsuz kartlar listeden düşmez. Aktifliği rapor tarihiyle süzün.

## Sunucuda hesap açma

Bu adımları **Metin sunucuda çalıştırır**; geliştirmede canlıya bağlanılmaz.

1. Normal güncellemeyi yapın ve göç 0108'i doğrulayın. Göç kendi başına hesap açmaz. Mevcut personel/bordro tabloları ve ortak tipler değişmez; yeni yetki tablosu istemciye açılmaz.
2. Firma kimliklerini yönetici olarak uygulamanın Database ekranında okuyun:

   ```sql
   SELECT id, kod, unvan FROM firma ORDER BY id;
   ```

3. `ttpersis.cmd` → **9 Kurulum / onarım → 17 Access raporlama hesabı aç**. Komut karşılığı:

   ```powershell
   .\ttpersis.cmd access-kur
   ```

4. `tt_access_rapor_a` gibi kişisel veri içermeyen yeni hesap adı, virgülle firma kimlikleri ve ücret izni sorulur. 20–128 yazdırılabilir ASCII karakterinden oluşan parola iki kez görünmeden girilir (Türkçe harf kullanmayın; parola yöneticisinin rastgele parolası uygundur). PostgreSQL yönetici hesabı/parolası da sorulur; uygulama hesabına CREATEROLE verilmez.
5. Parolayı güvenli parola yöneticinizde saklayın. Araç dosyaya, çıktıya veya argümana parola yazmaz; PostgreSQL'e yalnız Node kripto kütüphanesiyle üretilen SCRAM doğrulayıcısı gönderilir. Açık parola DDL sorgusuna girmez. SCRAM doğrulayıcısı da sırdır; PostgreSQL günlüklerinin erişimini sınırlandırın. Geçici süreç ortamı sonunda eski haline döner. Hizmeti yeniden başlatmak gerekmez.

Mevcut rol devralınmaz. Geçersiz firma/parola veya geniş PUBLIC yetkisinde işlem geri alınır. PUBLIC üzerinden kaynak tablo/kolon/sekans erişimi, kullanıcı şemasında CREATE, veritabanında CREATE veya çalıştırılabilir SECURITY DEFINER işlevi varsa araç durur; başkalarının yetkilerini değiştirmez. Yeni firmalar hesaba kendiliğinden açılmaz.

## Access bilgisayarında bağlantı

1. **Dosya → Hesap → Access Hakkında** bölümünden 32/64 bit sürümünü öğrenin. Aynı mimaride güncel **PostgreSQL Unicode psqlODBC** sürücüsünü [resmî kaynaktan](https://odbc.postgresql.org/) yükleyin.
2. Aynı mimarideki Windows **ODBC Veri Kaynakları** yöneticisinde Kullanıcı DSN oluşturun. Sunucu, PostgreSQL portu, veritabanı adı ve yeni `tt_access_*` hesabını girin. Web HTTPS portunu veya uygulama hesabını kullanmayın. Parolayı DSN veya `.accdb` içine kaydetmeyin.
3. `.accdb` oluşturun. **Dosya → Seçenekler → Geçerli Veritabanı → Bağlı/İçeri Aktarılan Tablolar İçin BigInt Veri Türünü Destekle** seçeneğini açın. Menü sürüme göre değişebilir; [Microsoft Büyük Sayı belgesine](https://support.microsoft.com/en-us/access/using-the-large-number-data-type) bakın. Bu seçenek eski sürümlerle uyumluluğu etkiler; mevcut dosyanın önce yedeğini alın.
4. **Dış Veri → Yeni Veri Kaynağı → Diğer Kaynaklardan → ODBC Veritabanı** üzerinden **Bağlı tablo oluşturarak veri kaynağına bağlan** seçin, DSN'i açın.
5. Yetkili `v_access_*` görünümlerini bağlayın. Benzersiz kayıt tanımlayıcısı sorulursa tablodaki anahtarı seçin. Access `public_` öneki ekleyebilir; aşağıdaki sorgular için yerel bağlı tabloyu görünüm adıyla adlandırın.
6. Firma kapsamını, sayıları ve örnek bordro kuruşlarını TT Persis ile karşılaştırın. Ham tabloların ve başka firma içeriğinin okunamadığını doğrulayın.

Sürücüde salt okunur seçeneği varsa açın; asıl koruma PostgreSQL yetkileridir. Ham tablo adları katalogda görünebilir ama içerikleri okunamaz. Farklı anda çalışan sorgular aynı anlık görüntüyü garanti etmez; dönem raporunda kilitli ayı kullanın.

### Ağ güvenliği

Access ile PostgreSQL aynı bilgisayardaysa ilk deneme `127.0.0.1` ile yapılabilir. Başka bilgisayardan erişimde yalnız yerel adresi dinlemek yeterli değildir. Web HTTPS sertifikası PostgreSQL bağlantısını kendiliğinden şifrelemez.

Uzak bağlantıda yönetici PostgreSQL TLS/CA kurar; sürücü `verify-full` kullanır. `pg_hba.conf` yalnız ilgili veritabanı + Access hesabı + onaylı istemci IP'sine `hostssl ... scram-sha-256` izni verir; daha geniş eski kurallar da incelenir. Güvenlik duvarı yalnız bu IP'ye açılır; PostgreSQL internet geneline açılmaz. Uzak ağda VPN ve TLS birlikte kullanılır. Araç bu değişiklikleri yapmaz; adres/port/CA belirlenmeden uzak kurulum tamamlanmış sayılmaz.

## Örnek Access sorguları

Güncel kartlardan belirtilen tarihte çalışanlar:

```sql
PARAMETERS [Rapor tarihi] DateTime;
SELECT firma_unvani, lokasyon_adi, sicil_no, ad, soyad, gorev
FROM v_access_personel
WHERE ise_giris <= [Rapor tarihi]
  AND (isten_cikis IS NULL OR isten_cikis >= [Rapor tarihi])
ORDER BY firma_unvani, lokasyon_adi, soyad, ad;
```

Kilitli aylık bordro özeti (kuruş):

```sql
PARAMETERS [Rapor yili] Short, [Rapor ayi] Short;
SELECT firma_unvani, isyeri_adi, puantaj_no,
       personel_sayisi, brut_toplam_kurus, net_odenecek_kurus
FROM v_access_bordro_aylik
WHERE yil = [Rapor yili] AND ay = [Rapor ayi]
  AND donem_durumu = 'KİLİTLİ'
ORDER BY firma_unvani, isyeri_adi, puantaj_no;
```

Sorguyu kaydedip **Oluştur → Rapor Sihirbazı** ile kaynak seçin. Büyük listelerde dönem/firma süzün. Ağır sorguyu sunucuya göndermek için **doğrudan geçiş (pass-through)** kullanılabilir; PostgreSQL SQL'i kullanır, Access parametre sözdizimini kabul etmez. Varsayılan sorgu zaman aşımı 30 saniyedir; hesap oturumunda değiştirilebilir, kesin kaynak kotası değildir.

## Erişim kapatma ve geri dönüş

- **9 → 18** veya `.\ttpersis.cmd access-kapat`: hesabı NOLOGIN yapar, firma/ücret kapsamını kaldırır ve açık bağlantıları keser. Kesilemeyen bağlantıda hata verir; giriş/kapsam zaten kapalıdır. Önceden indirilmiş veriler geri alınamaz.
- Firma/ücret kapsamı veya parola değişecekse eski hesabı kapatıp farklı adla yeni hesap açın; DSN'i güncelleyin. Rol silinmez, adı tekrar devralınmaz.
- Geri dönüşte önce hesabı kapatın. Göç/görünümler silinmez; eski uygulama bunları kullanmadan çalışır. Standart güncelleme öncesi yedek alınır; veritabanı yedeği küme rollerini içermez, geri yüklemede rol kurulumunu yönetici ayrıca değerlendirir.

ODBC sorguları uygulamanın oturum/yetki çözücüsünden geçmez ve `denetim_izi` tablosuna yazılmaz. Her rapor kullanıcısına ayrı hesap verilir; kapsam korumalı `access_rapor_yetki` tablosundan oturum açan `session_user` ile uygulanır. Uygulama kullanıcısı kapatılınca Access hesabı ayrıca kapatılmalıdır. Yerel Access kopyaları ve PDF/Excel çıktıları kişisel veri taşıyabilir; erişimi sınırlı şirket klasöründe tutulur. Okuma günlüğü gerekiyorsa PostgreSQL tarafında, sorgu parametrelerindeki kişisel veriler gözetilerek ayrıca düzenlenir.

Görünümler [PostgreSQL security_barrier](https://www.postgresql.org/docs/current/sql-createview.html) ile korunur. Yeni göçler bu role otomatik ham tablo yetkisi vermez. Sonradan geniş PUBLIC yetkisi veya rol üyeliği verilmemeli; böyle bir değişiklikte güvenlik yeniden denetlenmelidir.
