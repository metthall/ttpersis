# Kalan 10 test hatasının düzeltilmesi — 1 Ocak 2027

## Değişiklikler

- **Rol/yetki (2 hata):** `ozet:widgetTamamenSil`, oturum yeterli olan `G()` kapısı yerine `anasayfa.widgetSil` ister. Salt okunur hazır roller bu izni almaz; Müdür, Bordro girişi ve Muhasebe tanımlarında vardır. Özel izin gruplarına otomatik verilmez. Kütüphane ve editör düğmeleri aynı izni izler. Sahiplik ve denetim izi korunur.
- **Belge Okuyucu (5 hata):** `locale=C` altında `lower('İzin')`, `izin` ile eşit sayılmıyordu. Çift şablon oluşunca sonraki belgeler de belirsiz şablona düşüyordu. Yayımlanmış 0088 değiştirilmeden 0104'te ek UNIQUE indeks getirildi. Türkçe I/ı, İ/i ve diğer harfler ile NFC eşitliği veritabanında zorlanır; kayıtlar değiştirilmez.
- **AI testleri (2 hata):** beklentiler genişleyen kataloğa uyarlandı. Modül okuma araçlarının tam çağrı kapsamı korunur; uzman paketler ayrı katalog testlerinde sınanır. Dinamik arama ve yürütme gerçek sohbet yolunda da denenir. Agentın seçmediği aracı meta araç üzerinden çalıştıramadığı ayrıca doğrulanır. Üretimdeki AI araç/yetki kodu değiştirilmedi.
- **Yönetim testi (1 hata):** testin bu bilgisayardaki ChatGPT oturumunu kullanması engellendi; geçici boş oturum klasörü ve açıkça kapalı AI bağımlılığıyla çalışır. Üretimdeki bağlantı durumu değiştirilmedi.
- **Genel güvenlik taraması:** kişisel düzen okuma kanalının modül izni gerektirmeyen, yalnız çağırana ait tercihi/null döndüren sözleşmesi açıkça sınanır. Yöneticinin dolu kişisel notu varken izinsiz kullanıcının hâlâ null aldığı doğrulanır; kanal taramadan çıkarılmaz.

## Doğrulama

- Önceki 10 hatanın bulunduğu beş PostgreSQL dosyası: **63 geçti, atlanan yok**. Yeni izin, sahiplik, denetim, eşzamanlı ad tekilliği ve meta araç sınırı testleri dahildir.
- Yeni göçün dolu eski tabloda ilk kurulumu/tekrarı, mevcut çift adlarda veri koruması ve NFC eşitliği: **3 geçti, atlanan yok**.
- Güncellenen genel güvenlik taraması: **7 geçti, atlanan yok**.
- Genel PostgreSQL çalıştırması tamamlandı: db-pg **18 geçti**; sunucu **105 dosyada 710 geçti / 9 başarısız / 1 atlandı**. Güvenlik dosyasının çalışma sırasında düzeltilen kişisel tercih beklentisi ve toplu yükte 5 saniyelik sorgu sınırına takılan veritabanı izleme dosyası başarısızdı. Yalnız bu dosyalar yeni temiz kümelerde tekrarlandı: güvenlik **7/7**, izleme **8/8 geçti**. İlk genel komut başarılı sayılmadı; dosya tekrarlarında kalıcı hata kalmadı. Yeni göçün üç testiyle db-pg için toplam **21 test** doğrulandı. Atlanan tek PostgreSQL testi ayrıca başarılı sayılmadı.
- `npm run typecheck`: uygulama paketleri geçti; yeni testin optional tip düzeltmesinden sonra sunucu, yeni göç testi eklendikten sonra db-pg ayrıca geçti.
- `npm run web:build`: geçti.
- `npm test`: motor **62 geçti / 2 atlandı**, AI **53 geçti**, db **380 geçti / 2 atlandı**. db-pg'de **13 geçti / 1 başarısız** görüldü; dosya okuma testini engelleyen çalıştırıcıdaki izole ortam bayrağı kaldırılınca yalnız başarısız dosyanın **6 testi geçti**. Sunucuda **303 geçti / 1 başarısız / 4 atlandı** ve sertifika hazırlık hatası görüldü; sandbox nedeniyle OpenSSL/süreç kapatma erişimi alamayan iki dosya sandbox dışında tekrarlandı, **7/7 geçti**. Kod/test atlanarak başarı gösterilmedi. Altın veri gerektiren mevcut testler eksik fikstür nedeniyle atlanır.
- Sunucudaki koşullu HTTPS testi, ayrı çalıştırmada da ortam koşulu nedeniyle atlandı; geçti sayılmadı. Diğer üç sunucu testi bu seçili çalıştırmada filtrelendi; ilk genel çalıştırmadaki başarılı sonuçları korundu.
- Güvenlik/KVKK, arayüz ve test uzman denetimleri: bulgu yok. Veritabanı denetiminin istediği dolu eski tabloda ilk kurulum ve çift ad kontrolleri yeni üç testle tamamlandı.

## Göç ve kapsam

0104 mevcut veride yeni normalizasyona göre çift ad bulursa indeks kurulumu durur; hiçbir şablon otomatik silinmez veya yeniden adlandırılmaz. Böyle bir durumda adlar kullanıcı kararıyla ayrıştırılmalıdır. Bunun gerçek ortamda gerekip gerekmediğine bakılmadı.

Kullanılan bütün geçici kümelerin kapandığı doğrulandı. Gerçek veritabanına bağlanılmadı. Sunucu işletim betikleri ve güncelleme akışı değiştirilmedi. Önceki widget ve bordro Excel çalışmaları korunur. Bu aşamanın ardından bütünleşik yayın doğrulaması `bekleyen-calismalar-dogrulama.md` dosyasında kaydedilmiştir.
