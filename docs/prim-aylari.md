# Mağaza primi: aya özel çalışma ve kilit

Mağaza Primleri her ay için ayrı çalışır. Ay ilk kez düzenlemeye açıldığında veya kilitlendiğinde geçerli prim parametreleri ile kişi/ücret bilgileri, lokasyon eşleşmeleri, operasyon kapsamı, fiili çalışma günleri, ödeme hedefleri ve sayım borçları o aya kopyalanır. Önceki aylardan başlangıç için kullanılacak mağaza tercihleri ve sicil eşleşmeleri de o anda kopyalanır; daha sonraki aylardan okunmaz. Sonraki kaynak değişiklikleri bu kopyayı yenilemez. Dosya tekrar yüklemesi ve müdür atama/kaldırma da bu aylık kişi/lokasyon/ücret kopyasını kullanır. Kadro, satış, kota, bölge ve elle düzeltme kayıtları zaten ayın kendi tablolarındadır. Bordro onay durumları güncel gösterilir; onaylı bordro kendiliğinden değiştirilmez.

## Kullanım

1. İlgili ayda **Düzenleme modunu aç** seçilir. İhtiyaç duyulan bölümler işaretlenir: **Prim verileri**, **Hesap parametreleri**, **Bordroya gönderim**. Mod yönetimi `prim.yaz`, her bölüm kendi işlem iznini ayrıca gerektirir.
2. **Kadroyu personel listesinden al** ile ayın kadrosu alınır. İlk alımda Parametreler > Lokasyonlar > Gruplama bölümündeki **Bölge Müdürü** tipinin grupları ve mağazaları da aya kopyalanır. Mağaza listesinde henüz satış/kotası olmayan grup mağazaları sıfır girdilerle eklenir; motorun mevcut mağaza sayma kuralı korunur.
3. Mevcut ayda grupları ayrıca almak veya bilinçli yenilemek için **Bölge müdürü primi > Bölge Müdürü gruplarından al** kullanılır. Grup adı kadrodaki tek bir bölge müdürünün adıyla eşleşirse kişi de bağlanır. Eşleşmeyen kişi için uyarı verilir ve kişinin bölgesi elle seçilebilir. Aynı mağazanın iki grupta bulunması veya aynı adlı gruplar/birden fazla kişi belirsizliği işlemi durdurur.
4. İş bitince **Ayı kilitle** seçilir. Görüntüleme modunda bütün aylık yazmalar ve bordroya gönderim sunucuda engellenir. Kilit yalnız düğmeleri gizleyen bir arayüz tercihi değildir.
5. Yeniden açarken yalnız gereken bölümler seçilir. Açma işlemi kaynakları yenilemez. Parametre kaydı yalnız seçili ayı değiştirir; önceki/sonraki ayları değiştiren bir dönem kaydı oluşturmaz.

**Kadro yenileme** bilinçli kaynak yenilemesidir: kişi bilgileri, eşleşmeler, kapsam, fiili günler ve bordro hedefleri güncel kaynaklardan tekrar kopyalanır. Önceden alınmış bölge üyelikleri ve ayın parametreleri korunur. Sayım borcu ayrıca **Sayım borcu > Bu ayın borçlarını yenile** ile alınır. Sayım ekranındaki güncel borç defteri, ayın hesabındaki kopyadan ayrı ve açıkça güncel olarak gösterilir. Bordro onayı sırasında canlı borç bakiyesinin yeterliliği denetlenmeye devam eder.

## Mevcut aylara geçiş

0105 göçü eski ayların verilerini değiştirmez. Henüz kopyası olmayan eski ayda **bağımsızlaştırılmadı** uyarısı görünür. İlk açma/kilitleme o anda mevcut bilgileri saklar; geçmişte kaybolmuş bir kaynak durumunu geri oluşturmaz. Eski istemcilerin henüz bağımsızlaştırılmamış aylarla çalışması geçiş için korunur. Kopyası oluşmuş ayda eski istemci de sunucudaki kilidi aşamaz.

Kayıt `prim_ay_yalitim` tablosundadır. Açma/kilitleme, ilk kopya, parametre ve borç yenilemeleri denetim izine yazılır. Kaynak/borç/bölge yenilemelerinin eski ve yeni değerleri denetimin korunan `hesaplar` alanında saklanır; bu alan yalnız ücret görme izni ve tüm firma erişimiyle görünür. Tutarlı kaynak kopyası için prim RPC işlemleri `REPEATABLE READ` kullanır; aynı ayın yazmaları çalışma satırında sıralanır. Mod ve veri yazmaları gönderim sürümünü artırmadan çalışma satırının MVCC sürümünü değiştirir; eski görüntüyle kilitte bekleyen yazar reddedilir. Mod ve parametre kayıtları ayrıca istemci sürümünü denetler. Kişi bilgisi içeren aylık kopya salt okunur SQL rolüne açılmaz.

Terminal görünümünde de aynı ay modu, bölüm seçimi, kilitleme, toplu bölge aktarımı ve aylık parametre kanalları kullanılır. Klasik görünümde parametre taslağı sekme değişince korunur; ay/mod değiştirmeden önce kaydedilmemiş taslak için açık vazgeçme onayı alınır. Başka kullanıcı ayı değiştirirse taslak silinmez, eski başlangıç sürümüyle kaydetme isteği çatışma olarak reddedilir.

Geri dönüşte güncellemeden önceki şifreli yedek ve eski uygulama sürümü kullanılır. Göç/tablo silinmez. Eski sürüm yeni tabloyu tanımadığından uygulama kilidini uygulayamaz; kilit koruması gereken ortamda eski sürüm yazmaya açılmamalıdır.
