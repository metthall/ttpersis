# PDKS test düzeltmesi

Ham Passgage raporu testi, evlilik izninin ham adla dönmesini ve tanımsız izin uyarısı üretmesini bekliyordu. Mevcut okuyucu ve puantaj modeli evlilik iznini `Eİ` olarak tanır. Üretim kodu değiştirilmeden eski beklenti düzeltildi.

`Evlilik İzni`, `Evlenme İzni` ve küçük harf/boşluk varyasyonu aynı `Eİ` koduyla doğrulanır. Tanınmayan izinlerin ham kodla gösterilmesi ve uyarısı ayrı bir `Özel İzin` kaydıyla korunur. Saatlik izin, eksik sicil ve yinelenen kayıt kontrolleri de sürer.

## Doğrulama sonuçları

- PDKS: 11 geçti.
- Tam Python paketi: 178 geçti, altın veri eksikliği nedeniyle 27 atlandı.
- `npm run typecheck`: geçti.
- `npm test`: motor 71, AI 53, DB 380, DB-PG 14, sunucu 307 test geçti.
- Varsayılan çalıştırmada atlanan büyük veri testi `BORDRO_BUYUK=1` ile ayrıca geçti.
- Varsayılan PATH'te bulunmayan OpenSSL, yalnız test sürecinin PATH'ine eklenerek HTTPS testi ayrıca çalıştırıldı ve geçti. Sistem PATH'i değiştirilmedi.
- Tam geçici PostgreSQL koşusu: DB-PG 21, sunucu 719 test geçti. Varsayılan kapalı PostgreSQL yük testi de ayrı yeni geçici kümede `TT_YUK=1` ile çalıştırıldı ve geçti.
- Motorun 2 altın fikstür testi ve DB'nin 1 Zirve tam yıl testi gerekli dosyalar olmadığından doğrulanamadı. Bunlar geçmiş sayılmaz.

Sonuç: çalıştırılabilen 1.746 test geçti, başarısız test yok. Eksik altın veri/fikstür nedeniyle toplam 30 test doğrulanamadı (Python 27, motor 2, DB 1). Ayrı koşularda yalnız seçilen teste ait olmayan testlerin süzülmesi bu sayıya dahil değildir.

Tam PostgreSQL koşusunun test süreçleri başarılı çıktı; temizlik betiğinin ilk 60 saniyelik kapanış beklemesi yoğun dosya eşitlemesi nedeniyle doldu. Daha uzun normal kapanış beklemesiyle kümenin kapandığı, PostgreSQL kapanış kaydı ve PID dosyasının kaldırılmasıyla doğrulandı. Yük testinin ayrı geçici kümesi de kapatıldı.

Test uzmanı denetiminde bulgu yok. Testler yalnız kurgusal verilerle yürütüldü; gerçek veritabanına bağlanılmadı.
