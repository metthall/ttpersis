# Bekleyen çalışmaların birleşik yayını — 1 Ocak 2027

Kullanıcı, önceki bordro PR'ına alınmayan tüm bekleyen değişikliklerin de commit edilip GitHub main dalına alınmasını istedi. Yayın dalı `codex/bekleyen-calismalar`dır; main'e geçiş PR üzerinden yapılır. Önceki bordro düzeltmesi ve doğrulama belgeleri korunur.

## Kapsam

- Ana sayfada kişisel tuvaller, widget kütüphanesi ve parçalarla tasarım editörü; önceki yayımlanmamış widget taşıma stil düzeltmesi.
- Bordro kişi/şube/firma kilitleri, dondurulmuş kayıtlı sonuçlar, eski HTTP ucu ile aynı kilit davranışı ve denetim izi.
- Web ve masaüstünde ortak aylık bordro Excel çıktısı; seçili satırlar ve firma kapsamı korunur, TC/IBAN sütunu üretilmez.
- Widget silme yetkisi, Türkçe şablon adı tekilliği, terminal kısayolu ve sistem/AI/PDKS test düzeltmeleri.
- Yeni 0101–0104 göçleri. Yayımlanmış SQL göçleri değiştirilmedi; sunucu işletim/güncelleme betikleri değişmedi.

## Bu yayın için çalıştırılan kontroller

- `npm run typecheck`: tüm çalışma alanları başarılı.
- `npm test`: **862 geçti, 5 atlandı, hata yok**. Motor 98/2 atlanan; AI 53; DB 388/2 atlanan; DB-PG birim 14; sunucu 309/1 atlanan. Önceki ayrılmış bordro yayınındaki terminal 1 ve Drive 6 hatası bu kapsamdaki düzeltmelerle kapandı.
- Python dizininden `.venv/Scripts/python.exe -m pytest -q -W ignore`: **207 geçti, 27 atlandı**. İlk komut yanlışlıkla depo kökünden çağrıldığı için toplama hatası verdi; test başarısı sayılmadı. Dizin düzeltildi, kaynak kod veya testler değiştirilmedi.
- `npm run web:build`: başarılı. Vite yapılandırma, büyük parça ve modül yönergesi uyarıları sürüyor; derleme hatası yok.
- `git diff --cached --check`: başarılı. Eklenen/değişen dosyalarda gerçek kaynak kişi bilgisi veya sır bulgusu yok; kaynak bordro dosyaları yayın kapsamına alınmadı.
- Aynı kodun önceki geliştirme doğrulamasında geçici PostgreSQL kümelerinde DB-PG 21 ve sunucu 728 benzersiz test başarılıydı; isteğe bağlı yük testi atlandı (1). Yük altında kalan tek kurtarma testi, kod/süre değişmeden tek işçili yeni geçici kümede geçti; küme kapanışları doğrulandı. Bu yayında geçen PostgreSQL testleri yeniden çalıştırılmadı. Ayrıntı `bordro-kurus-dogrulama.md` içindedir.
- Güvenlik/KVKK, veritabanı, arayüz, test ve bordro uzmanları birleşik yayın farkını denetledi: sonuçlar UYGUN, yüksek açık bulgu yok. Veritabanı belgesindeki son göç referansı 0104 olarak düzeltildi.

## Sınırlar ve göç

Altın veri/fikstür bulunmadığından atlanan testler geçmiş sayılmaz. Widget sürükleme/boyutlandırma, dar ekran ve tema görünümü bu yayında ekranda doğrulanmadı. Gerçek veritabanına bağlanılmadı; şirket sunucusuna dağıtım yapılmadı.

0104, yeni Türkçe/NFC normalizasyonuna göre önceden çift şablon adı varsa veri değiştirmeden durur. Bu durumda adlar kullanıcı kararıyla ayrıştırılmalıdır. Göç mevcut indeks veya kayıtları silmez; dağıtım öncesi yedek alınmalı, sorun halinde uygulama önceki sürüme döndürülürken eklenmiş şema ve göç geçmişi korunmalıdır. Gerçek ortamda böyle çift ad bulunup bulunmadığı kontrol edilmedi.
