# Eski belgelerin envanteri (`hrstudio` deposu)

Yeni depoya **taşınmadı**. Eski depo arşiv olarak durur; gerektiğinde ilgili kısım süzülüp yeni belgeye yazılır. Aşağıda her belgenin ne içerdiği ve yeni yerde nereye girdiği vardır.

| Eski dosya | Boyut | İçerik | Yeni karşılığı |
|---|---|---|---|
| `CLAUDE.md` | 47 KB | Platform geçmişi, 20+ faz notu, kurallar, tüm karışık | `CLAUDE.md` (kurallar) + `arsiv/faz-notlari.md` + `arsiv/tarihce.md` |
| `AGENTS.md` | 8 KB | Codex kuralları | `AGENTS.md` (kısaltıldı) |
| `README.md` | 8 KB | Mimari, deneme, test | `README.md` |
| `docs/yol-haritasi.md` | 54 KB | 10 bölümlü yol haritası, faz ayrıntıları | `yol-haritasi.md` (özet) + `arsiv/faz-notlari.md` |
| `docs/hr-studio-mimarisi.md` | 7 KB | Danışman istemi + modül haritası taslağı (karışık, eski) | `mimari.md` (ilkeler); istem ve taslak alınmadı |
| `docs/yetki-modeli.md` | 5 KB | Yetki kuralları | `yetki-modeli.md` |
| `docs/mimari/calisma-alanlari.md` | 11 KB | Çalışma alanı dilimleri (içerik tipleri, kanallar, takvim, çalışmalar, belgeler) | `arsiv/faz-notlari.md` (özet); ayrıntı gerekirse eski depodan |
| `docs/sunucu/isletme.md` | 37 KB | Eski sunucu işletimi: ayarlar, sertifika, yedek, hizmet, eve alma, taşıma, deneme | `sunucu/` (yeniden tasarlandı); sertifika (§2) ve Database rolü (§5e) ayrıntıları gerekirse eski depodan |
| `docs/sunucu/kabul-listesi.md` | 17 KB | Pilot öncesi kabul listesi, eşitlik tablosu, kararlar | `yol-haritasi.md` (öncelikler) + `acik-noktalar.md` |
| `docs/sunucu/sirket-bilgisayari-kurulum.md` | 12 KB | Sıfırdan Windows kurulumu (Git, Node, PostgreSQL, rol, `.env.local`) | Yeni kurulum betikleri yazılınca yeniden |
| `docs/sunucu/yerel-deneme-kontrolu.md` | 6 KB | Yerel deneme ekran kontrol bulguları | gerekirse eski depodan |
| `docs/sunucu/google-workspace-kurulum.md` | 5 KB | Google Workspace bağlantı kurulumu | `sunucu/baglantilar.md` (kurulum adımları eski depoda) |
| `docs/sunucu/yuk-olcumu.md` | 2 KB | 1.200 personel yük ölçümü | `arsiv/faz-notlari.md` (sonuçlar) |
| `docs/mimari/sunucu-api-esleme.md`, `sunucu-kanal-kapsami.md` | 3+3 KB | SQLite kanalları ↔ PG kanalları eşleme ve kapsam | Taşıma tamamlandıkça gereksiz; gerekirse eski depodan |
| `docs/veritabani/postgresql-olceklenme-referans-kilavuzu.md` | 61 KB | Ölçek riskleri, rapor mimarisi, indeks/JSONB/RLS kararları, ölçüm planı | Özeti `veritabani.md`; tam metin eski depoda (ölçülmemiş öneriler uygulanmış sayılmaz) |
| `docs/veritabani/postgresql-ai-gelistirme-kurallari.md` | 10 KB | Ajanlara verilen PG başlangıç metni | `veritabani.md` |
| `docs/bordro/motor-sartnamesi-v0.3.md` | 3 KB | Net→brüt, FM, çok kalem, 14857 kuralları | `bordro-kurallari.md` |
| `docs/arsiv/bordro-motor-sartnamesi-v0.1/v0.2.md` | 12+9 KB | Eski şartnameler | Tarihsel; gerekirse eski depodan |
| `docs/bordro/zirve-ekran-envanteri.md` | 9 KB | Zirve ekran işlev envanteri | Tarihsel; referans için eski depoda |
| `docs/bordro/test-vakalari.md` | 3 KB | Doğrulama vakaları | `bordro-kurallari.md` doğrulama tablosu |
| `docs/kilavuz/kullanim-kilavuzu.md` | 32 KB | Kullanıcı kılavuzu taslağı (ekranlar değişti) | Yeniden yazılacak (Bölüm 9.1) |
| `docs/arsiv/main-gecisi.md` | 4 KB | Masaüstü→web `main` geçiş planı | `arsiv/tarihce.md` |
| `docs/arsiv/moduller/*` | — | Veri Modeli, Otomasyon, Takvim arşiv modülleri + yama | `arsiv/moduller-arsivi.md` (kod eski depoda) |
| `packages/db-pg/migrations/ESLEME.md` | 15 KB | SQLite→PG tablo eşlemesi | Kodla birlikte taşınır (göç klasörü içinde) |
| `apps/desktop/.../tui/yazi/LISANS.md` | küçük | Yazı tipi lisansı | Kodla birlikte taşınır |
| `/mnt/project-files/belgeler/*` | — | Organizasyon modülü devir notu, puantaj kontrol noktaları, prim excel sütun düzeni | Konuya göre `moduller.md`/`faz-notlari.md`'ye süzülür (taşınmadı) |

Not: yeni repo `docs/` içinde kod klasörlerine verilen **Türkçe adlar** (`rpc/`, `sayfalar/` gibi) eski kodun adlarıdır; yeni sunucu katmanı (`config`, `scripts`, `/admin`) İngilizce adlandırılır.
