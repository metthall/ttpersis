# Aylık Bordro Excel aktarımı

**Takip:** Bu notta kayıtlı kalan 10 test hatası daha sonra giderildi; güncel sonuçlar `test-yetki-duzeltmeleri.md` dosyasındadır.

Web ve masaüstü `packages/db/src/cikti-bordro-excel.ts` şablonunu kullanır. Dosyada **Ödeme özeti** ve **Bordro ayrıntısı** bulunur. Net ödenecek motor sonucundan; ödeme ve kesinti kalemleri bordronun puantajından okunur. Ödeme başlığındaki net/brüt bilgisi dönem tanımlarından gelir. Bordro hesabı ve veritabanı göçleri değişmez.

Seçilen kişiler çağıran katmanda süzülür; çift bordro satırları ayrı kalır. Her firma ayrı dosyalanır. Gerçek sicil metin olarak korunur. TC ve IBAN sütunu bulunmaz. Metin hücreleri formüle dönüştürülmez. Para toplamları tam sayı kuruşla hazırlanır; Excel'deki filtre toplamı önbellekli `SUBTOTAL` formülüdür. Tanımlı ücret ve kümülatif matrah toplanmaz.

## Doğrulama — 1 Ocak 2027

- `npm run typecheck`: uygulama paketleri geçti. Yeni testteki ExcelJS/Node Buffer tip uyumsuzluğu giderildikten sonra başarısız olan db kontrolü geçti; eklenen PostgreSQL testi için sunucu kontrolü de geçti.
- `npm run web:build`: geçti.
- Yeni ortak Excel testleri: **3 geçti**. Net/brüt ödeme başlıkları, kesinti ayrıntısı, kuruş toplamı, negatif/sıfır değerler, boş liste, sicil, çift bordro, sabit başlık, filtre ve formül enjeksiyonu denetlendi.
- Geçici PostgreSQL kümesinde `cikti.pg.test.ts`: **6 geçti**. Yeni test, kuyruktan indirilen seçili kişinin Excel'indeki net ve kesinti tutarlarını motor sonucuyla karşılaştırır; diğer kişiler ile TC/IBAN'ın bulunmadığını denetler.
- `npm test`: motor **62 geçti / 2 atlandı**, AI **53 geçti**, db **380 geçti / 2 atlandı**, db-pg **14 geçti**. Sunucuda ilk çalıştırma **303 geçti / 1 başarısız / 4 atlandı** ve bir hazırlık hatası verdi. Sertifika ve süreç kapatma testleri sandbox dışında yalnız başarısız dosyalar yeniden çalıştırıldığında **7/7 geçti**. İlk genel çalıştırma başarılı sayılmamıştır.
- `npm run test:pg`: yalnız yeni geçici kümede çalıştırıldı. db-pg **18/18 geçti**. Genel sunucu çalıştırması eşzamanlı göç kilitleri ve başka modüllerdeki hatalar nedeniyle durduruldu; tam PostgreSQL paketi başarılı sayılmamıştır.
- Genel çalıştırmada hata veren sekiz dosya, yeni geçici kümede sandbox dışında tek işçiyle tekrarlandı: **65 geçti / 10 başarısız**, atlanan yok. Çıktı dosyalarının sızıntı denetimi (`dosya-sizinti.pg.test.ts`), veritabanı yönetimi ve veri taşıma dosyaları geçti. Kalan hatalar AI araç kataloğu, Belge Okuyucu şablon akışı, hazır roller ve yönetim ekranının bağlantı beklentilerindedir; bu Excel değişikliğinde bu modüllere dokunulmadı.
- **Ayrı takip gereken yetki bulgusu:** hazır roller testi, mevcut widget çalışmasının `ozet:widgetTamamenSil` kanalında salt okunur rol için 403 yerine 422 aldığını bildiriyor. Bu iş kapsamında kanal/yetki kaydı değiştirilmedi; genel paket bu bulgu nedeniyle de uygun sayılamaz.
- Uydurma verili örnek dosya Microsoft Excel'de salt okunur açıldı; ödeme özetinin baskı önizlemesi görsel olarak denetlendi.
- Test, güvenlik/KVKK ve bordro uzman denetimleri: engelleyici bulgu yok.

Her iki geçici kümenin kapandığı `pg_ctl status` ile doğrulandı. Gerçek veritabanına bağlanılmadı. Sunucu işletim betikleri ve güncelleme akışı değiştirilmedi.
