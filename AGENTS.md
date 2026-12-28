# AGENTS.md — kodlama ajanları için kısa kurallar

Bu dosya Codex ve benzeri ajanlar içindir. **Asıl kural kaynağı `CLAUDE.md`'dir; önce onu oku.** Aşağıdakiler ajanın en çok ihtiyaç duyduğu özet ve ek kurallardır.

- Kullanıcıya Türkçe, kısa yaz. Saat dilimi `Europe/Istanbul`.
- **Dal:** `main`'e doğrudan commit/push yok. Her iş ayrı dalda (`codex/<konu>`), PR ile, Metin Halaç onayıyla. Başkasının dalında force-push yok. `arsiv/*` ve `yedek/*` dalları salt okunurdur.
- **Kişisel veri:** depoya, teste, örneğe, günlüğe gerçek ad/TC/IBAN/ücret/telefon/e-posta yazma. Gerçek veritabanına test için bağlanma; testler geçici veritabanıyla çalışır.
- **Bordro hesabı** yalnız `packages/motor`'dadır. Oran, tavan, dilim, yuvarlama, sıra kullanıcı istemeden değişmez. Python referans motoru ile TS kuruşu kuruşuna eşit kalır. Para = tam sayı kuruş, float yok.
- **Göçler:** yayımlanmış göç değişmez (sağlaması bozulur, göçün uygulandığı her veritabanı açılmaz). Yeni göç = sıradaki numara, `IF NOT EXISTS`, yalnız ekleme. Toplu "ad değiştir" işlemlerinde `migrations/` klasörünü hariç tut. Ayrıntı: `docs/veritabani.md`.
- **Veritabanı / uygulama ayrımı (yeni kod):** biçim, aralık, tekillik, ilişki kuralları veritabanında (`CHECK`, `UNIQUE`, `FOREIGN KEY`); iş mantığı, onay akışı, yetki, dosya üretimi uygulamada. Trigger'a yeni iş kuralı koyma. N+1 yok; süzme/sıralama/sayfalama/toplam SQL'de. Bordro hesabı SQL'e taşınmaz.
- **Sonuçlar öneridir:** Mesai, Prim gibi modüller bordroya yalnız kullanıcı onayıyla yazar. AI hesap yapmaz.
- **Doğrulama (iş bitmeden):** `npm run typecheck`, `npm test`; PostgreSQL gerektirenler için `npm run test:pg` (geçici küme). Sadece başarısız olanı yeniden çalıştır; testi atlayarak yeşil gösterme.
- Arayüz metni, hata mesajı ve belgeler Türkçe. Yeni RPC kanalını hem istemci hem sunucu tarafına, ayrıca yetki kaydına ekle.
- Sunucu betiklerini veya güncelleme akışını değiştirirsen Metin'e haber ver; bozulursa şirket sunucusu güncellenemez.
- PR'da: ne değişti, hangi testler çalıştı, açık riskler.
