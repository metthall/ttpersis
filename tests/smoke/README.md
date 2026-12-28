# tests/smoke — duman testi

**Durum: planlı.** Güncellemeden sonra "bozulmadı mı?" sorusunu tek komutla cevaplar (menüde "Sağlık testi" maddesi, `ttpersis test`).

Akış: sunucuya bağlan → `/api/v1/ready` → giriş yap → örnek firmada bir bordro hesapla → bir rapor üret → çıkış. Sonuç tek ekranda geçti/kaldı olarak yazılır. **Gerçek veriye yazmaz**; yalnız okur ya da deneme veritabanını kullanır.
Birim ve entegrasyon testleri paketlerin içinde kalır (`npm test`, `npm run test:pg`).
