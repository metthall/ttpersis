# 2027 yasal parametreleri

01.01.2027 itibarıyla Python referans motoru ve TS motoru aynı 2027 setini kullanır. Parametreler > SGK & Yasal Parametreler ekranı doğrudan bu seti gösterir; önceki haber önizlemesi kaldırılmıştır. Gerçek veritabanına veya şirket sunucusuna işlem yapılmamıştır. Göç gerekmez.

| Parametre | 2027 değeri (TL) |
|---|---|
| Aylık brüt / SGK taban | 42.966,00 |
| Asgari GV matrahı / normal çalışan net asgari ücret | 36.521,10 |
| SGK tavan (asgari brütün 9 katı) | 386.694,00 |
| Ücret GV dilimleri | 240.000 / 500.000 / 1.900.000 / 6.700.000 / üstü |
| GV oranları | %15 / %20 / %27 / %35 / %40 |
| Engellilik indirimi (1/2/3. derece) | 15.000 / 8.900 / 3.800 |
| Günlük yemek GV / yol GV istisnası | 380 / 200 |
| SGK çocuk / aile istisnası | 859,32 / 4.296,60 |
| Kıdem tazminatı tavanı | **AÇIK — açıklanmadı** |

SGK, işsizlik, damga, grup oranları ve hesap/yuvarlama sırası değişmedi. Asgari ücret desteği bordro hesabından düşülmez; destek koşulları bu işin kapsamında değildir.

Kıdem serisinde 2027-01 değeri `null`dır. Motor açıklanmayan tavanla hesap yapmaz; 2026 tavanını taşımaz. Parametre kanalı, AI okuyucuları, ölçü dili ve otomasyon formülü de bu boş dönemi korur.

Kıdem hakkı olan çıkış önizlemesi, tavan eksikse Türkçe `422 / parametre-eksik` yanıtı verir; kayıt yazılmaz. Eksik yemek/çocuk/aile istisnası bulunan bordro satırı kendi `hata` alanında gösterilir; diğer personelin hesabı sürer. Aynı davranış PostgreSQL ve SQLite satır hazırlığında korunur.

**AÇIK:** 2027 SGK günlük yemek tutarı uygulama genelgesinden, çocuk/aile GV tutarları Ocak memur aylık katsayısından doğrulanmalıdır. Eski tutarlar taşınmaz; bu istisnalar gerekli olduğunda hesap açıklayıcı hatayla durur. İlgili gün/çocuk/eş koşulu yoksa sıfır istisna kullanılabilir. SGK çocuk/aile tutarları mevcut %2/%10 kurallarının yeni asgari ücrete uygulanmasıdır. Kıdem tavanı ve diğer açık tutarlar doğrulanınca iki motora birlikte eklenir.

Kaynaklar (01.01.2027 kontrolü):

- [ÇSGB asgari ücret ve işveren maliyeti](https://www.csgb.gov.tr/tr/poco-pages/asgari-ucret): brüt/net ve prim oranları.
- [Asgari Ücret Kararı 2026/1, RG 25.12.2026/33471](https://www.resmigazete.gov.tr/eskiler/2026/12/20261225-6-1.pdf).
- [337 Seri No.lu GV Genel Tebliği, RG 31.12.2026/33477, 5. mükerrer](https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=MEVZUAT_TEBLIGLER%2FUNIVERSAL%2F2026%2F193_Teblig337.pdf): ücret tarifesi, engellilik, yemek/yol GV istisnası.
- [PwC asgari ücrete bağlı tutarlar](https://www.pwc.com.tr/tr/hizmetlerimiz/vergi/bultenler/2026/asgari-ucret-ve-asgari-ucrete-bagli-tutarlar.html): 5510 m.82 kapsamındaki 9 kat SGK tavanı.

Doğrulama: `python/tests/test_parametre_2027.py`, `packages/motor/test/parametre-2027.test.ts`; 324 kurgusal vakada 6 grup, Ocak/Temmuz/Aralık, 0/17/30 gün, NET/BRÜT, tavanı aşan ücret, dilim geçişi, SGK devri ve ek ödeme için bütün sonuç alanları Python ile karşılaştırılır. Fikstür üretimi: `python/tools/parametre_2027_fikstur.py`. Tarihsel altın veri dosyası bulunmadığından `test_golden` atlanır; bu kontrol onun yerine geçmez.

01.01.2027 doğrulaması:

- `npm run typecheck` ve `npm run web:build` geçti.
- Python: altın veri dışındaki 210 test geçti; altın veri dosyası olmadığından 26 altın test atlandı.
- `npm test`: motor 101, AI 53, DB 388, DB-PG 14, sunucu 317 test geçti. İlk koşudaki işçi iptali ve sertifika testi ortam nedeniyle başarısız oldu; yalnız bu iki dosya OpenSSL yolu eklenmiş ortamda tekrarlandı ve 7 test geçti. Tarihsel veri isteyen motor/DB testleri atlandı; başarı sayılmadı.
- Son eklenen satır yalıtımı testleri (sunucu + SQLite), otomasyon formülünde boş kıdem dönemi ve SQL ölçü dili testleri geçti. SQL ifadesi bellekte geçici SQLite ile yürütülerek 2027 `NULL`, 2026 mevcut tavan doğrulandı.
- Bordro/mevzuat, arayüz ve test uzmanları birer kez denetledi. Bildirilen satır yalıtımı ve genel sunucu hatası bulguları giderildi; regresyon testleri eklendi. Canlı arayüz görüntüsü alınmadı.
- Geçici PostgreSQL: DB-PG 21 test geçti. İlk sunucu koşusunda 743 test geçti; 2027 setinin olmadığını varsayan eski prim testi ve yük altında süre sınırına takılan kurtarma testi başarısız oldu. Eski prim beklentisi artık 2027 uyarısı çıkmamasını denetler. Yalnız bu iki senaryo yeni geçici kümede tek işçiyle tekrarlandı; ikisi de geçti (kurtarma 84 saniyelik dosya koşusunda). Sunucuda toplam 745 benzersiz test, DB-PG ile birlikte **766 test başarılı**; isteğe bağlı yük testi atlandı (1). Yeni HTTP regresyonu da geçti: eksik kıdem tavanı Türkçe 422 döndürür, çıkış yazmaz.
- İlk hedefli tekrarın çok sözcüklü filtresi hiçbir test seçmedi; bu koşu başarı sayılmadı. Düzeltilmiş filtreli çalıştırıcı her senaryoda gerçekten `1 passed` bulunduğunu denetledi. Bütün geçici kümelerin kapanışı ve PID dosyasının kaldırılması doğrulandı; şirket veritabanına bağlanılmadı. Sunucu işletim betikleri ve güncelleme akışı değiştirilmedi.
