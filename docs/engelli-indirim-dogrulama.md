# Engellilik indirimi sınırı doğrulaması

Kullanıcının açık isteğiyle otomatik derece indirimi, asgari ücret GV matrahını aşan kısımla sınırlandı. Python ve TS aynı Decimal formülünü kullanır. Kural ve mevzuat yorumuna ilişkin AÇIK notlar `bordro-kurallari.md` içindedir.

## Kapsam

- Python referansı ve TS motoru; kaynak bordrodan TS'ye açıkça verilen indirim tutarı korunur.
- Üç derece; NORMAL grupta engelli yakını hakkı; asgari istisnanın açık/kapalı olması; asgari tabanın altı/eşiti/bir kuruş üstü.
- 2025 dönem parametresi, net brütleştirmenin ve primlerin korunması, GV'siz gruplar, ay içi kalan vergi istisnası tavanı 0/100 TL.
- `python/tools/engelli_fikstur.py` ile 216 kurgusal vaka üretildi. Üç grup, üç derece, NET/BRÜT, 0/17/30 gün, açık/kapalı istisna, ek ödeme, matrah indirimi ve dilim geçişinde bütün sonuç alanları karşılaştırılır.

## Test sonuçları

- Önce Python sınır testleri mevcut davranışta 4 hata verdi; düzeltmeden sonra geçti.
- `npm run typecheck`: bütün çalışma alanları geçti.
- `npm test`: motor 85 geçti/2 atlandı; AI 53 geçti; DB 388 geçti/2 atlandı; DB-PG birim 14 geçti. Sunucuda 305 geçti/4 atlandı; işçi iptali ve sertifika üretimi ortam erişimi nedeniyle başarısız oldu. Yalnız ilgili iki dosya gerekli sistem erişimiyle yeniden çalıştırıldı: 7 test geçti; uygulama/test kodu değiştirilmedi. Genel komutun ilk çıkışı başarısızdı; tekrar bütün paketler koşulmadı.
- Sonradan eklenen 2025 ve ay içi tavan vakalarıyla hedefli son koşu: TS `engelli-siniri.test.ts` 17 geçti; Python `test_engelli_siniri.py` 15 geçti. Önceden geçenlerle birlikte motor 88, Python 193 testtir.
- Python tam koşusu: 190 geçti/27 atlandı; ardından eklenen üç sınır testi de geçti. Komut `python/.venv/Scripts/python.exe -m pytest -q -W ignore` ile mevcut sanal ortamdan çalıştırıldı; uv önbelleği sandbox içinde yazılamadığı için bağımlılık kurulmadı.
- 216 Python/TS eşitlik vakası atlanmadan geçti.
- Geçici PostgreSQL: DB-PG 21 test geçti. İlk sunucu koşusu oturum kesintisinde tamamlanmadı ve geçmiş sayılmadı; DB-PG tekrarlanmadan yeni geçici kümede yalnız sunucu koşusu tamamlandı: 105 dosyada 728 test geçti, isteğe bağlı yük testi atlandı (1). Her iki koşuda `TT_IZOLE_DENEME=1` ve yeni oluşturulan yerel test veritabanı kullanıldı; gerçek ortam ayarları okunmadı.
- Son geçici kümenin normal kapanışı doğrulandı: test çalıştırıcısı 0 ile çıktı, PostgreSQL kapanış kaydı oluştu ve PID dosyası kaldırıldı. Önceki kesilmiş koşunun kümesinde de çalışan sunucu olmadığı `pg_ctl status` ile doğrulandı.

## Sınırlar

- `data/TZ2026.xlsx` yoktur. Altın geri test oranları ve altın fikstürler yeniden üretilemedi. Mevcut eşikler düşürülmedi; atlanan testler geçmiş sayılmadı.
- Bu değişiklikte oran, SGK teşviki, prim, damga ve yuvarlama sırası değiştirilmedi. Zirve ile önceden mevcut kuruş yuvarlama farkları ayrıca değerlendirilmelidir.
- Ay içi birden fazla satıra sınırın paylaşımı yeni bir kuralla çözülmedi; satır bazında tam aylık taban kullanılır ve bu durum ayrıca belgelenmiştir.
- Gerçek veritabanına bağlanılmaz; kaydedilmiş bordrolar kendiliğinden yeniden hesaplanmaz.
- Bu rapor engelli indirimi aşamasının doğrulamasıdır. Sonraki kuruş düzeltmeleri ve birleşik yayın kapsamı için `docs/bordro-kurus-dogrulama.md` geçerlidir; yayın dalı `codex/bordro-zirve-uyumu`dur.
