# Yol haritası

10 bölümlü düzen (kullanıcı onayı, 2026-12-19). Fazlar `bölüm.sıra` numaralanır. Eski belgelerdeki "Faz N" adları **eski numaradır**; karşılıkları `arsiv/tarihce.md` içindedir. Faz ayrıntıları `arsiv/faz-notlari.md`.

| Bölüm | Konu | Durum |
|---|---|---|
| 1 | Temel altyapı, ortak lokasyon kataloğu, Excel/Zirve aktarım ve sütun eşleştirme, Database ekranı | Büyük ölçüde TAMAM |
| 2 | Personel, özlük, istihdam (Kişi Kartı, izin/avans/BES, işten çıkış, belgeler) | 2.4 Belgeler SÜRÜYOR, gerisi TAMAM |
| 3 | Puantaj, PDKS, Mesai | 3.1–3.2 TAMAM, 3.3 Mesai SÜRÜYOR, 3.4 Passgage entegrasyonu PLANLI |
| 4 | Bordro motoru, iki ödeme, beyannameler | 4.1–4.3 TAMAM, 4.4 Beyannameler SÜRÜYOR |
| 5 | Finans, muhasebe, hukuki takip | 5.1–5.3 TAMAM, 5.4 Dış dosya/kurum entegrasyonları (banka biçimleri) PLANLI |
| 6 | Yan haklar, prim | 6.1–6.2 ÖNİZLEME, 6.3 Prim SÜRÜYOR |
| 7 | Raporlama, veri modeli, rapor tasarım editörü | 7.1 TAMAM, 7.2 ARŞİVDE, 7.3–7.4 PLANLI |
| 8 | Ekip erişimi, iş akışı, ofis araçları, dış API | 8.1–8.3 PLANLI, 8.4 ARŞİVDE, 8.5 DENEME |
| 9 | Zirve doğrulama, pilot, kurulum, yıl geçişi, canlı geçiş | 9.1 SÜRÜYOR, 9.2–9.4 PLANLI |
| 10 | Yapay zekâ ve MCP | SÜRÜYOR |

## Bugünkü öncelikler
1. **Yeni sunucu düzeni:** `TT_` ayarları ve `config/` (yazıldı), `TTPersisDb` (server makinede çalışıyor), `TTPersis` WinSW hizmeti (server makinede çalışıyor); 20:00 yedeği (yazıldı, menü 9 > 10); Drive kopyası (yazıldı, menü 9 > 11); yönetim sayfasının bütün bölümleri (Sunucu, Kayıtlar, İşler, Ayarlar, Modüller, Bağlantılar) yazıldı; sırada programı diğer bilgisayarlara açma (güvenlik duvarı) (`sunucu/`).
2. **Pilot (gerçek veri) öncesi kalanlar** (çoğu Metin'in yapacağı iş): gerçek PostgreSQL + ilk yönetici, HTTPS sertifikası, Windows hizmeti ve güvenlik duvarı, ilk gerçek yedek + geri yükleme provası, ikinci yönetici hesabı, izin matrisinin gözden geçirilmesi, SQLite→PG gerçek veri taşıması + Zirve karşılaştırması, bir tam ay kullanıcı kabul denemesi.
3. **Açık iş kuralları** (Metin / mali müşavir kararı): eşzamanlı iki şube tek satır, çırak/yönetim/kapıcı grup oranları, 5746 teşviki, kıdem tavanı geçiş ayı, BES/icra/nafaka kesinti sırası, belge şablonlarının hukuki kontrolü.
4. **Yıl geçişi (Ocak 2027):** yeni parametre seti (önce Python, sonra TS, eşitlik testi), devir sıfırlama.
5. Ana Sayfa uyarı ve bildirim merkezi (puantaj, bordro, yaklaşan süreler tek yerde) — içerik listesi onay bekliyor.

## Planlı büyük işler
- **Bölüm 8.1–8.2:** düzenleyici makine host, diğerleri terminal (canlı salt okunur); kullanıcı/rol/yetki ekranları.
- **Bölüm 9.3:** sunucu için tek kurulum paketi (Node + PostgreSQL + uygulama, yedekten geri yükleyerek kurma). Kapsam yalnız şirket içi, en çok 10 kullanıcı.
- **Bölüm 10:** yazıldı: `packages/ai` (Claude sağlayıcısı, TC/IBAN süzgeci, skill'ler, `ai_kayit`), uygulama içi asistan (sohbette grafik, Veri Modeli'ni hazırlama, ekran görüntüsü okuma) ve uzun işler için Claude Agent. AI menüsü 1. adım yazıldı: Modeller ekranı (ChatGPT üyeliği, OpenAI ve Claude API, yerel model). 2. adım yazıldı: Otomasyon motoru ve tuvali (`otomasyon.md`). 3 ve 4. adım yazıldı: Skill'ler, Araçlar ve Agentlar ekranları, akışta yapay zekâ adımları (`yapay-zeka.md`). 5. adımın bağlantılar bölümü yazıldı: AI > Bağlantılar (`sunucu/baglantilar.md`). Sırada: belge anlama, uygulamanın MCP sunucusu. İlkeler: hesabı yalnız motor yapar, AI önerir, TC ve IBAN modele gitmez, program AI'sız çalışır.
