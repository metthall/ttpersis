# Bordro kilitleri

Aylık Bordro kilit menüsünde seçili ay için dört kapsam vardır: tüm firmalar, seçili firma, şube ve seçili kişiler. Ayrı bir “yalnız puantaj değişikliğini kapat” kilidi yoktur. Yıl kısayolları klasik menüden kaldırılmıştır.

Kilit uygulandığında açık bordrolar mevcut hesap servisiyle hesaplanıp kaydedilir. Kilitli satır kayıtlı sonucunu, devrini ve hesapta kullanılan ücret bilgisini korur; kart değişikliği bu hesabı değiştirmez. İşlem yeniden gönderilirse kilitli hesap tekrar hesaplanmaz.

Firma kilitliyken bir kişinin veya şubenin kilidi açılabilir. Üst kilit diğer kişiler için korunur; seçilen kapsam düzenlenebilir hale gelir. Sonraki ayların kilitleri veya hesapları kendiliğinden değiştirilmez. Geçmiş ay değişikliği sonrası sonraki ayların devreden matrahları kullanıcı tarafından kontrol edilmelidir. Ay içindeki bağlı sonraki bordro kilitliyse önceki satır üzerinden dolaylı yazma geri alınır.

Kilit durumu bordro satırında sunucudan gelir. Tablo, kart listesi/kart başlığı, SGK devri, ödeme takibi ve terminalde görünür; ücret sütunundan veya ayrı ve başarısız olursa boş dönen bir sorgudan çıkarılmaz. Uzun menü metinleri satıra bölünür; menü ekran sınırında kaydırılabilir.

Eski kişi kilidi işareti bulunup kayıtlı hesap yoksa canlı tutar kilitli kesin hesap olarak gösterilmez. Satır uyarıyla ve boş hesapla görünür. Aynı kapsamı yeniden kilitlemek, mevcut servisten geçerek hesabı kaydeder; hesap hatası varsa işlem geri alınır.

## Uygulama ve doğrulama

- Mevcut `bordro:kisiKilidi` kanalı kişi dizisine ek olarak `{ kapsam: "FIRMA" }` ve `{ kapsam: "SUBE", subeId }` kabul eder. Firma/şube hedefleri işlem içinde çözülür; 2.000 kişilik dizi sınırı bu kapsamları kısıtlamaz. 2.001 kişilik firma kilitleme ve şubeden açma regresyonu geçti.
- PostgreSQL'de firma-ay yazmaları aynı işlem kilidiyle sıralanır. Kilit işaretleri ve eski/yeni denetim kayıtları toplu yazılır. SQLite da aynı davranışı kendi yazma işlemi içinde uygular. Yayımlanmış göçler değişmedi; yeni göç gerekmedi.
- Eski HTTP dönem güncelleme ucu da aynı motoru, işlem içi sürüm denetimiyle kullanır. Sadece dönem etiketini değiştirip kişi işaretlerini geride bırakmaz.
- Denetim izindeki hesap blokları yalnız ücret görme ve ilgili firmaya erişim izni birlikte varsa gösterilir.
- Tip kontrolü ve web derlemesi doğrulandı. SQLite kilit regresyonları: 8 geçti. PostgreSQL kilit/bordro paketi: 32 geçti; kimlik/eski HTTP yolu: 20 geçti; ödeme, puantaj-izin, alan izni, çıktı ve güvenlik paketleri: 33 geçti. Denetim süzgeci: 4 geçti. Tüm PostgreSQL sınamaları geçici kurgusal kümelerde yapıldı.
- Son tam `npm test`: 835 geçti, mevcut altın veri/fikstür, büyük veri ve OpenSSL koşullarına bağlı 5 test atlandı. Atlananlar bu koşuda geçmiş sayılmaz. Son `npm run typecheck` ve `npm run web:build` başarılıdır.
- Kurgusal önizlemede gerçek menü ve kart bileşenleri Chrome'da açık/koyu temada incelendi: uzun işlem metinleri tam göründü, uzun adın önündeki simge kaybolmadı ve kilitli kart girişleri düzenlemeye kapandı.

Uzman denetimlerindeki eski HTTP yolu, denetim hesabı gizliliği ve eski eksik hesap bulguları regresyonlarla kapatıldı. Altın veri/fikstür gerektiren önceki test sınırlamaları devam eder. Bu işte gerçek bordro kilitleri değiştirilmedi; commit veya push yapılmadı.

Çalışan yerel sunucu `tsx src/index.ts` ile otomatik izleme olmadan açılmıştır. Yeni sunucu davranışının çalışması için bu uygulama sunucusunun yeniden başlatılması, ardından tarayıcının yenilenmesi gerekir. Bu işte çalışan gerçek ortam yeniden başlatılmadı.
