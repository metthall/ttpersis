# SGK devrinde net ücret düzeltmesi

Netten brüte çözüm önceki aylardan kullanılabilir SGK matrahını görmüyordu. Nihai hesap bu matrahın primini kesince net ücret hedefin altında kalıyordu. Motor 0.1.1, devri brütleştirmeye dahil eder; kaynak dönem, FIFO, tavan ve nihai prim/vergi yuvarlamaları korunur. Gelen devir silinmez. Brüt ücretli çalışanın brüt ücreti değişmez.

İlk net kalem sıfır maaştan sonra geliyorsa devir priminin negatif başlangıç etkisi de karşılanır. İstisnalı ödemelerin dilimlerinde de aynı başlangıç uygulanır. Bu rapor SGK düzeltmesi aşamasına aittir. Daha sonraki kuruş düzeltmesi devirsiz hesapları da kapsar; güncel davranış ve karşılaştırma sonuçları `bordro-kurus-dogrulama.md` dosyasındadır.

## Doğrulama

- Son motor testi: 71 geçti, altın veri fikstürüne bağlı 2 test atlandı. 72 kurgusal vakada Python ve TypeScript bütün sonuç alanlarında eşleşti; gruplar, net/brüt, sıfır/kısmi/tam gün ve tavan altı/üstü kapsandı.
- Python ilgili testleri: yeni 13 regresyon ve mevcut 34 motor testi geçti; altın veri bulunmadığından 26 altın test atlandı.
- Son `npm run typecheck` geçti.
- Tam `npm test` içindeki AI, DB ve DB-PG testleri geçti. Sunucudaki işçi iptali ve sertifika testleri ortam kısıtında başarısız oldu; yalnız bu dosyalar kısıt dışında yeniden çalıştırıldığında 4 ve 3 test geçti.
- Geçici ve yalnız kurgusal veri içeren PostgreSQL kümesinde `bordro.pg.test.ts` ve `sgk-rapor.pg.test.ts`: 30 test geçti. Bu sonuç tüm PostgreSQL paketinin çalıştırıldığı anlamına gelmez.
- İlk tam Python çalıştırmasında kapsam dışı `test_pdks.py::test_ham_passgage_raporu` beklentisinde `Evlilik İzni` / `Eİ` farkı vardı. Takip düzeltmesinde test mevcut `Eİ` eşlemesine uyarlandı; evlenme adı, küçük harf/boşluk varyasyonu ve tanınmayan izin uyarısı korundu. Üretim PDKS kodu değişmedi. Son tam Python çalıştırması: 178 geçti, altın veri eksikliği nedeniyle 27 atlandı.

Altın veri olmadan Zirve karşılaştırması doğrulanmış sayılmaz. Kurgusal eşitlik fikstürü `python/tools/sgk_devir_fikstur.py` ile yeniden üretilebilir.

Hedefli işletim doğrulaması uygulamanın mevcut yazma servisiyle yapıldı. İşlem, dönem/kişi kilitlerini ve satır sürümünü kontrol etti; puantaj ve gelen devrin aynı kaldığını, başka bordro satırlarının değişmediğini doğruladı. Eski/yeni hesap uygulamanın denetim izine aynı işlemde yazıldı; kayıt sonrasında bağımsız okuma yapıldı. Kişisel veri bu belgeye veya testlere alınmadı.
