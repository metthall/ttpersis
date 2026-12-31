# Otomasyon

AI > Otomasyon ekranı. Bir **akış**, tek tetikleyiciyle başlayan ve kayıt listesini adımdan adıma geçiren bir çizimdir. Kapalı ağda, programın kendi sunucusunda çalışır.

## Kurallar
- **Taslak ve sürüm ayrıdır.** Kaydedilen taslak çalışan akışı değiştirmez; "Yayına al" yeni sürüm yapar ve akışı açar. Eski sürüm taslağa geri alınabilir.
- **Yetki:** akış, yayımlayan kişinin (sahibinin) yetkisiyle okur. Sahibinde olmayan izni isteyen akış yayımlanmaz. Onaylanan iş, **onaylayanın** yetkisiyle yapılır ve denetim izine yazılır. Yanıt vermek için `otomasyon.onayla` gerekir; belli bir kişiye sorulanı yalnız o kişi ya da akışın sahibi yanıtlar.
- **Her zaman onay isteyenler:** e-posta, ödeme planı, izin kaydı, avans kaydı, bordro kalemi. Bordro kalemi bordroya yazmaz, bordro önerisi açar. Görev, belge, takvim, kanal iletisi ve not onaysız yapılabilir; istenirse adımda "Önce bana sor" açılır.
- **Deneme hiçbir yere yazmaz.** Son gerçek kayıtla, yoksa örnek değerlerle yürür; beklemeler geçilir, sorular ilk çıkıştan devam eder.
- **Hata asıl işlemi bozmaz.** Adım yeniden denenebilir, kayıt atlanabilir, "Hata olursa" çıkışından gidilebilir ya da çalışma durur. Duran çalışma kaldığı adımdan sürdürülür; akışın sahibine uyarı düşer.
- TC ve IBAN akış kayıtlarına girmez. Ücret ve tutarlar `alan.ucret` izni olmayana gösterilmez.
- Serbest kod adımı ve internetten gelen tetikleyici yoktur.

## Adımlar
Liste ve ayarları tek yerdedir: `packages/db/src/akis/katalog.ts`.

| Grup | Adımlar |
|---|---|
| Tetikleyiciler | Belirli zaman, programdaki olay (e-posta, Telegram iletisi, klasöre dosya, webhook dahil), yaklaşan tarih, elle ya da başka akıştan, bir akışın hatası |
| Mantık | Koşul, çoklu dal, süz, birleştir, bekle, başka akışı çalıştır, hata ver ve dur |
| Dönüştür | Alan hesapla (formül), grupla ve topla, sırala, ilk kayıtlar, tekrarları at, listeye çevir, grafik rapor üret (`grafikRapor` → PNG/PDF `raporId`) |
| Veri getir | Personel, izin ve avans, puantaj ve mesai, bordro, hukuk, finans, SGK, gelen belgeler, taşeron, görevler, raporlar, Veri Modeli sorguları, veri kontrolü; açık bağlantılardan Notion, Miro, HTTP, klasör, Google |
| Yapay zekâ | Agenta yaptır, modele sor, sınıflandır |
| İnsana sor | Onay iste, seçenekli soru |
| Yap | Uyarı, görev, takvim, kanal iletisi, not, belge, e-posta (Gmail'de `raporId` PNG/PDF eki destekler), ödeme, izin, avans, bordro kalemi; açık bağlantılara yazma (Notion, Miro, Telegram fotoğraf/PDF, HTTP, MCP aracı, klasöre metin/CSV/PNG/PDF, Google). Bağlantıya yazma onaysız çalışır, “Önce bana sor” ile onaya alınır |

Yapay zekâ adımları akış sahibinin yetkisi ve modeliyle çalışır (`ai.kullan` ister); agentın yapacağı işler kendi serbestlik ayarına uyar (`yapay-zeka.md`).

## Çalışma düzeni
- Motor `apps/server/src/otomasyon/motor.ts`; zamanlayıcı 20 saniyede bir bakar, aynı anda en çok 2 çalışma yürütür. **Tek sunucu süreci varsayılır.**
- Her adımdan sonra durum veritabanına yazılır; sunucu kapanıp açılınca çalışma kaldığı yerden sürer. Yazan bir adımın ortasında kapanırsa iş ikinci kez yapılmasın diye çalışma hatayla durur, kararı kullanıcı verir.
- Akış akışı çağırabilir; zincir en çok 8 akıştır, döngü reddedilir.
- Biten çalışmalar 90 gün, adım başına ilk 50 kayıt örneğiyle saklanır.
- `TT_OTOMASYON_ZAMANLAYICI=0` zamanlayıcıyı kapatır (`sunucu/config.md`).
- Eski kurallar (`otomasyon_kurali`) sunucu açılırken akışa çevrilir; eski tablo ve öneriler silinmez.

## Yeni adım eklemek
1. `packages/db/src/akis/katalog.ts` içine tanımı yaz (ayarlar, çıkışlar, eklediği alanlar, izinler).
2. Veri adımıysa `apps/server/src/otomasyon/kaynaklar.ts`, eylemse `eylemler.ts`, yapay zekâ adımıysa `yapay-zeka.ts` içine karşılığını yaz. Var olan kanalı çağır; hesap yazma.
3. Simgesini `sayfalar/otomasyon/ortak.tsx` içine ekle. Ayar paneli katalogdan kendisi oluşur.
4. `apps/server/test/otomasyon.pg.test.ts` katalogdaki her adımın karşılığını ve deneme halinde yazmadığını denetler.
