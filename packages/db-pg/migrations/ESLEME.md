# SQLite → PostgreSQL migration eşlemesi

**0108_access_raporlama:** Yalnız PostgreSQL. `access_rapor_yetki` firma/ücret kapsamı tablosu ve `v_access_personel`, `v_access_bordro_satirlari`, `v_access_bordro_aylik` güvenlik bariyerli rapor görünümleri. Bordro hesabı yapılmaz; rol yalnız izinli görünümleri okur. [Kurulum](../../../docs/sunucu/access-raporlama.md).

| PG dosyası | İçerdiği | SQLite karşılığı (son hali) |
|---|---|---|
| 0001_cekirdek | ayar, firma, sube, lokasyon, kisi, personel (+sicil tetikleyicileri), personel_gecmis, istihdam_gecmisi, avans, odeme_tanimi, kesinti_tanimi, parametre_seti, bordro_donemi, bordro_satiri, bordro_odeme, denetim_izi (yalnız ekleme), v_personel, v_bordro | v1–v44'ün birleşik son hali |

Henüz çevrilmeyenler (sonraki dilimler): izin, cikis_kaydi, icra_dosyasi, belge/marka (BLOB→BYTEA), PDKS/puantaj/mesai,
finans, hukuk (arabuluculuk), muhasebe/maliyet, lokasyon katalogu (tip/kaynak/grup/eşleşme), yan hak/Multinet,
norm kadro, kadro öneri, sorgu şablonu. Kimlik/yetki tabloları (kullanıcı, rol, oturum) 3. adımda.

| 0002_kimlik | izin, rol, rol_izin, kullanici, kullanici_firma, oturum, giris_denemesi, donem_kilidi, `surum` sütunu + tetikleyici (10 çekirdek tablo), denetim_izi.olay/ip | SQLite'ta karşılığı yok (tek kullanıcı); sunucuya özgü |

## 0003 — Aylık Bordro çekirdeği
`bordro_satiri`: `surum` (iyimser kilit, tetikleyici), `motor_surumu`, `parametre_ozeti` (yeniden üretilebilirlik), `hesap_zamani`.
Henüz PG'de olmayan bordro bağımlıları (sunucu hesabında yok sayılır, AÇIK): izin, avans otomasyonu, icra_dosyasi, cikis_kaydi, istihdam_gecmisi (çift bordro), SGK devri, tekrar eden kalemler, BES kesintisi.

## 0004 personel_izni
SQLite `izin` tablosunun PG karşılığı (PG'de `izin` yetki kataloğu olduğu için ad farklı). gun NUMERIC(7,2).

## 0005 varsayilan_tanimlar
SQLite'ın son halindeki genel (firma_id NULL) ödeme/kesinti tanımları; `ON CONFLICT DO NOTHING`.

## 0006 icra_dosyasi
SQLite `icra_dosyasi` son hali. Tutarlar BIGINT kuruş, aktif BOOLEAN, tarihler DATE; baslangic/bitis 'YYYY-AA' metin.

## 0007 cikis_kaydi
SQLite `cikis_kaydi` karşılığı. kidem_hak/ihbar_hak BOOLEAN, tarihler DATE; izin_gun metin.

## 0008 cikti_isi
SQLite karşılığı yok (yalnız sunucu): çıktı iş kuyruğu + geçici dosya.

## 0009 parametre_talebi
SQLite karşılığı yok (yalnız sunucu): parametre_seti değişikliği için çift onay. Onaylayan talep edenden farklı olmalı (CHECK + uygulama).

## 0010 yukleme
SQLite karşılığı yok (yalnız sunucu): geçici yüklenen dosyalar (amaç, uzantı, sha256, BYTEA); 24 saat sonra temizlenir.

## 0011 lokasyon_katalogu
SQLite v35–v36: lokasyon_tipi (4 varsayılan tip), lokasyon_grup, lokasyon_grup_uye, lokasyon_kaynak (3 varsayılan kaynak), lokasyon_eslesme. 0/1 bayraklar INTEGER (SQLite ile aynı biçim).
PDKS tablolarındaki lokasyon_kod/lokasyon_id sütunları PDKS taşınırken eklenir.

## 0028 modul_onerisi
SQLite karşılığı yok (yalnız sunucu): modüllerin (ilk kullanan Prim) bordroya kişi-ay-kalem net tutar önerileri; onay, red, geri alma ve kalemdeki önceki değer. Kurallar `apps/server/src/bordro/modul-onerisi.ts`.

## 0029 prim
SQLite karşılığı yok (yalnız sunucu): prim parametre dönemleri, ay çalışması, mağaza, görev, satış/kota/online toplamları, elle değişiklik, sonuç ve sayım borcu hareketleri. Satış dökümü saklanmaz; yalnız kişi-mağaza toplamı. Kurallar `packages/motor/src/prim.ts`, servis `apps/server/src/prim/`.

## 0030 prim_sayim_secimi
SQLite karşılığı yok: `prim_calisma.sayim_kesintisi` boş (NULL) olabilir = bu ay için henüz seçilmedi.

## 0031 prim_elle_yuzde
SQLite karşılığı yok: mağaza yüzdesini elle verme (`prim_magaza.elle_yuzde` + sebep, kişi için `prim_degisiklik` 'myz') ve müdür çarpanının mağaza bazında verilmesi.

## 0032 prim_kota_elle
Yalnız PG. `prim_degisiklik.hucre` listesine `kot` (kişisel kota, mağazalı, kuruş) eklendi; dosyadaki kota `prim_kota`'da kalır. Masaüstü (SQLite) karşılığı yoktur.

## 0033 satis_gecmisi
Yalnız PG. Aylık satış dökümünün gün × satıcı × mağaza toplamı, kişisel ve mağaza kotaları; `v_satis`, `v_kisisel_kota`, `v_satis_performans` görünümleri. Masaüstü (SQLite) karşılığı yoktur.

## 0034 dis_api
Yalnız PG. Dış API anahtarları (özet) ve istek günlüğü; `ayar` anahtarları `api.acik`, `api.kapali_gruplar`. Masaüstü (SQLite) karşılığı yoktur.

## 0035 satis_urun
Yalnız PG. Satış dökümünün ürün kırılımı (stok grubu, cinsiyet, varsa ürün kodu/adı) ve `v_satis_urun`. Masaüstü (SQLite) karşılığı yoktur.

## 0036 multinet_siparis
Yalnız PG. Multinet ek yüklemeleri (`multinet_ek`), sipariş/fatura (`multinet_siparis`) ve `yan_hak_tarife.tam_ay_gun` / `kapsam` (İstanbul'da 26 gün ve üstü tavan; İzmir'de yalnız Westpark ve Novada). Masaüstünde yol = min(günlük × gün, üst sınır) olarak kaldı.

## 0038 organizasyon
Yalnız PG. Organizasyon modülü: `org_birim`, `org_gorev`, `org_gorev_tanimi`, `org_gorev_madde`, `org_kod_sayac`, `sgk_meslek_kodu`, `personel.org_gorev_id/org_birim_id`. SQLite karşılığı yok; numara başka dalda alınmışsa birleştirmeden önce çakışmayı kontrol et.

## 0037 taseron
SQLite v47 `taseron_*` tablolarının PG karşılığı (firma, ilişki [eş çalışma], yer, sözleşme, sürüm [JSONB parametre], personel, puantaj, fatura, SGK liste/satır). `aktif` BOOLEAN, tarihler DATE, tutarlar BIGINT kuruş. `surum` (iyimser kilit) sütunu yok.

## 0039 is_analizi
Yalnız PG. İş analizi modülü: `isa_surec`, `isa_thread`, `isa_pipeline`, `isa_pipeline_adim` (org_* tablolarına bağlı). SQLite karşılığı yok; kodlar `org_kod_sayac` ile (P-LD-01, P-LD-01-T01, PL01).

## 0040 veri_kaynagi
Yalnız PG. Veri Kaynakları: `veri_kaynagi`, `veri_kaynagi_dosya` (dosya adı/boyutu/durumu; içerik tutulmaz). SQLite karşılığı yok.

## 0041 veri_kaynagi_canli
Yalnız PG. Kaynak türleri ve kendiliğinden veri çekme: `veri_kaynagi_baglanti` (ayar + şifreli parola), `veri_kaynagi_veri` (son çekilen veri), `veri_kaynagi_calisma` (geçmiş). İlk ikisi okuma rolüne verilmez.

## 0043 izin_odeme
Yalnız PG. `personel_izni.kullanim` (İZİN / ÖDEME), `isbasi`, `odeme_donemi`; ÖDEME'de `baslangic`/`bitis` boştur. SQLite `izin` tablosunda karşılığı yok, masaüstü sürümünde alanlar gösterilmez.

## 0044 puantaj_izin
Yalnız PG. `personel_izni.tur` listesine `ALACAK` (alacak izin, ücretli), `personel_izni.puantajdan` (puantajdan bulunan izin), `puantaj_izin_ret` (yok sayılan öneriler), `personel_izni.form_no` + `form_sira` + `form_sayaci` (geçici FRM-YI / FRM-AI numarası, tetikleyici verir). SQLite `izin` tablosunda karşılığı yok, masaüstü sürümünde gösterilmez.

## 0047 sgk_rapor
Yalnız PG. SGK iş göremezlik raporları (`sgk_rapor`; takip no + sıra no tekil) ve `veri_kaynagi_dosya`ya artımlı okuma sütunları (`okundu`, `okuma_notu`, `rapor_sayisi`); kaynak hedefi `sgk_rapor`. Okuma rolüne verilmez (sağlık verisi). SQLite karşılığı yok.

## 0048 sgk_rapor_izin
Yalnız PG. `sgk_rapor.izin_id` (aktarılan `personel_izni` kaydı; izin silinince boşalır, aynı izne iki rapor bağlanmaz). SQLite karşılığı yok.

## 0049 satis_belge
Yalnız PG. `satis_magaza_belge`: onaylı satış dosyasının mağaza bazında belge ve ürün sayısı (belge ortalaması için). Masaüstü (SQLite) karşılığı yoktur.

## 0050 calisma_alani
Yalnız PG. Çalışma alanları: `calisma_alani` (KISISEL/EKIP), `calisma_alani_uye`, `calisma_gorev`, `calisma_not`, `calisma_dosya`. Masaüstü (SQLite) karşılığı yoktur.

## 0051 veri_modeli
Yalnız PG. `model_sorgu`: Veri Modeli kayıtlı sorguları (yalnız alan kimlikleri JSONB; `alan_id` boşsa kişisel, doluysa çalışma alanı görünümü). Masaüstü (SQLite) karşılığı yoktur.

## 0058 dokuman
Yalnız PG. `dokuman` + `dokuman_surum`: Ofis Araçları > Dokümanlar (Word/Excel/PDF, sürümlü, firma ya da genel). Sürüm içeriği BYTEA; eski sürüme dönüş yeni sürüm ekler. Masaüstü (SQLite) karşılığı yoktur.
## 0052 calisma_icerik
Yalnız PG. `calisma_karar` (karar kaydı), `calisma_form` + `calisma_form_cevap` (form ve cevaplar). Görev panosu tablo istemez. SQLite karşılığı yoktur.

## 0053 calisma_kanal
Yalnız PG. Çalışma alanı kanalları: `calisma_kanal`, `calisma_kanal_uye` (özel kanal), `calisma_kanal_okuma` (okunmamış), `calisma_mesaj`. Var olan ekip alanlarına #genel eklenir. SQLite karşılığı yoktur.

## 0054 takvim_etkinligi
Yalnız PG. Tek takvim tablosu: `alan_id` dolu = çalışma alanı takvimi, boş = ofis takvimi (sonraki dilim). Arşivdeki SQLite `takvim_etkinligi` ile aynı alanlar (+ alan_id, olusturan_id).

## 0056 calisma_tuval
Yalnız PG. Çalışma alanındaki "Çalışmalar" (Maaş Çalışmaları tuvali) belgeleri: yapıt listesi + durum JSON'u metin olarak. `maasli` (içerik maaş verisi taşıyorsa; ücret izni ister) ve `surum` (eşzamanlı yazma denetimi); `kaynak_id` eski `maas_calisma` belgesinden alınan çalışmanın kimliği (çift aktarımı engeller). SQLite karşılığı yoktur.

## 0057 calisma_oge
Yalnız PG. Çalışma alanı genel öğeleri tek tabloda: `tur` EVRAK | ADAY | TOPLANTI | SEMA | SUNUM, türe özgü içerik `veri` JSONB (sunucu doğrular), `durum`/`tarih` süzme için, `surum` eşzamanlı yazma denetimi. SQLite karşılığı yoktur.
## 0055 veri_modeli_tam
Yalnız PG. `model_sorgu`'ya `klasor`, `firma_id`; `gorunum` denetimi tablo/bar/line/donut/kpi (eski `cubuk` → `bar`). Yeni: `olcu_tanimi` (ölçü + kullanıcı fonksiyonu kütüphanesi) ve `model_pano` (pano öğeleri/ayarı JSONB, `alan_id` ile çalışma alanına bağlanabilir). Masaüstü (SQLite) karşılığı: arşivdeki `docs/arsiv/moduller/veri-modeli/` (v-sırası farklı; geri eklenirse bu dosyaya bakılır).

## 0059 belge_studyo
Yalnız PG. `belge_sablonu.studyo_kaynak` (JSONB, boş = Word'de hazırlanıp yüklenmiş şablon): Belge Stüdyosu'nda görsel editörde hazırlanan şablonun TipTap kaynağı. Stüdyoda kaydedilince Word dosyası bu kaynaktan Python işçisiyle (`belge.studyo`) yeniden üretilir; Word dosyası değiştirilirse kaynak silinir. Masaüstü (SQLite) karşılığı yoktur.

## 0060 otomasyon
Yalnız PG (arşivdeki SQLite v27 `otomasyon_kurali` / `otomasyon_onerisi` ile aynı alanlar; akış/eylem/değerler JSONB). Kural yalnız ÖNERİ üretir (`otomasyon_onerisi`); aynı olay + kural + düğüm için tek öneri (UNIQUE). Görev önerisi onaylanınca `calisma_gorev`'e (çalışma alanı görev panosu) yazılır, ödeme önerisi `finans_odeme`'ye (PLANLANDI, ELLE), belge önerisi özlük dosyasına; hiçbiri bordroyu/hesabı değiştirmez. Masaüstü (SQLite) karşılığı: `docs/arsiv/moduller/otomasyon/`.

## 0062 satis_ozet
Yalnız PG. `satis_ay_kisi` (dosya × kişi × mağaza toplamı) ve `satis_ay_urun_grubu` (dosya × ürün grubu × cinsiyet toplamı): büyük satış yüklemesinde (aylık ~100 bin, toplam 3-4 milyon satır) aylık raporlar ayrıntı tablolarını taramasın diye `gecmiseYaz` aynı işlemde özeti de yazar. Dosyaya `ON DELETE CASCADE` bağlıdır (yeniden yükleme/onay/silmede çift sayım olmaz). `v_satis_performans` özetten okur, sütunları aynı. Var olan dosyaların özeti göç sırasında yazılır. Ayrıca `satis_dosya_parca`: geçmiş yüklemesinde (çok aylı ya da aya bölünmüş kitaplar) bekleyen aya eklenen kitapların içerik özeti; aynı kitap iki kez eklenmez.

## 0063 firma_otomatik_bes
SQLite v50 karşılığı. `firma.otomatik_bes` (`OTOMATIK` | `DAHIL` | `HARIC`, varsayılan `OTOMATIK`): 4632 sayılı Kanun Ek Madde 2 ve OKS Yönetmeliği uyarınca (1.1.2019 itibarıyla) 5 ve üzeri sigortalı çalışanı olan işverenler otomatik BES kapsamındadır. `OTOMATIK`: firmanın tüm şubelerindeki aylık tekil sigortalı sayısı (`grup <> 'YÖNETİM'`) 5 ve üzeriyse uygular; `DAHIL`: çalışan sayısı sonradan 5'in altına düşse de yükümlülük sürdüğünden uygular; `HARIC`: kapsam dışı / ertesi takvim yılı başına kadar muaf.

## 0064 organizasyon_grup_seviye
Yalnız PG. Organizasyon ve İş Analizi tablolarında (`org_birim`, `org_gorev`, `isa_surec`, `isa_thread`, `isa_pipeline`) `firma_id` NULL olabilir (firma bağımsız, grup geneli ortak yapı); `firma_id IS NULL` için kısmi tekillik indeksleri ve `org_kod_sayac_genel` sayacı eklendi. `org_gorev.seviye` kısıtı 10 kademeye genişletildi (`UST_YONETIM`, `MUDUR`, `YONETICI`, `SEF_SORUMLU`, `KIDEMLI_UZMAN`, `UZMAN`, `UZMAN_YRD`, `OPERASYON`, `DESTEK`, `OZEL`; eski `YONETIM` → `YONETICI`). SQLite karşılığı yoktur.

## 0065 google_workspace
Yalnız PG. Tek kurumsal Google Workspace hesabının (`Internal` OAuth 2.0 + PKCE) sunucu düzeyinde bağlantısı ve Gmail/Drive/Takvim/Sheets servisleri: `google_baglanti` (tekil satır, sır/belirteçler AES-256-GCM şifreli), `google_oauth_durum` (tek kullanımlık PKCE/state), `google_takvim_eslesme` (idempotent takvim eşitleme), `google_islem_gunlugu` (kullanım günlüğü). Salt okunur SQL rolüne kapalıdır (`DB_DISLANAN`). SQLite karşılığı yoktur.

## 0066 org_gorev_personel
Yalnız PG. Organizasyon görevlerine prim rolü (`org_gorev.prim_rolu`: `SATIS`/`MUDUR`/`KASA`/`DEPO`/`BOLGE`/`DIGER`) ve personel görev geçmişine `personel_gecmis.org_gorev_id` ile `personel_gecmis.org_birim_id` bağları (ve `ix_personel_gecmis_gorev_tarih` kısmi indeksi) eklendi. SQLite karşılığı yoktur.

## 0067 prim_operasyon_kapsam
SQLite v51 karşılığı + PG'ye özgü prim kapsamı. `lokasyon_tipi` tablosuna `OPERASYON` ("Operasyon Tipi") ve altına 4 varsayılan grup (`MAGAZA_OP`, `MERKEZ_OP`, `LOJISTIK_OP`, `DIGER_OP`) eklendi. Yalnız PG'de `prim_calisma.lokasyon_grup_id` eklendi.

## 0068 prim_bolge_destek
Yalnız PG. Bölge / Alan müdürlerinin ay bazında baktığı geçici destek mağazalarını saklar (`prim_bolge_destek`); reel mağazalar `prim_magaza.bolge` üzerinden izlenir. SQLite karşılığı yoktur.

## 0069 prim_odeme_dagitim
Yalnız PG. `modul_onerisi.istihdam_id` eklendi ve tekillik indeksleri `COALESCE(istihdam_id, 0)` ile güncellendi (aynı ayda çıkıp yeniden giren kişinin iki bordro satırına ayrı öneri). Ayrıca çift bordrolu kişilerin net prim paylaşımı için `prim_odeme_dagitim` tablosu eklendi. SQLite karşılığı yoktur.

## 0070 personel_satici_kodu
SQLite v52 karşılığı. `personel.satici_kodu` eklendi ve ilk değeri `sicil_no` alanından kopyalandı; Prim modülü satış/kota/online eşleştirmesinde `satici_kodu` önceliklidir (boşsa `sicil_no`).

## 0071 prim_franchise
Yalnız PG. `prim_magaza.franchise` (`BOOLEAN NOT NULL DEFAULT FALSE`) eklendi ve adı Erzincan içeren mevcut mağazalar `TRUE` olarak işaretlendi. Eşleşmeyen franchise mağaza satışları Prim Tablosu'nda ayrı "Franchise Mağaza" bloğunda gösterilir ve eşleştirme/müdürsüz mağaza/kotasız mağaza engellerinden çıkarılır.

## 0072 prim_gorev_yuzde
Yalnız PG. `prim_gorev.prim_yuzdesi` (`NUMERIC(5,2) NOT NULL DEFAULT 100`, `0..200`) eklendi. MKD görevlerinde (Müdür, Kasa, Depo) hesaplanan kök primin yüzde kaçının ödeneceğini belirler; varsayılan `%100`'dür.




## 0073 icra_kesinti_gecmisi
Yalnız PG. `icra_kesinti` (dosya × ay, elle/Excel ile girilen geçmiş kesinti), `icra_kapama_yazisi` (dosyaya yüklenen kapama yazısı, BYTEA) ve `v_icra_kesinti` görünümü eklendi. Görünüm, bordrodaki `girdi.icra` kesintileriyle `icra_kesinti` kayıtlarını birleştirir (aynı dosya-ayda bordro varsa o geçerlidir); kalan borç artık yalnız bu görünümden okunur.

## 0074 metrics
Yalnız PG. Sunucu izleme ölçümleri: sunucu açıkken dakikada bir satır (veritabanı yanıtı, işlemci, bellek, boş disk, istek ve hata sayısı), 30 gün saklanır. Kişisel veri içermez. Yazan ve okuyan: `apps/server/src/izleme.ts`.

## 0075 cihaz
Yalnız PG. Cihaz onayı: `cihaz` (onaylı ve bekleyen tarayıcılar; anahtarın yalnız özeti) ve `oturum.cihaz_id` (cihaz kaldırılınca oturumu da kapanır). Kullanan: `apps/server/src/cihaz.ts`.

## 0076 ai
Yalnız PG. Yapay zekâ asistanı: `ai_sohbet`, `ai_mesaj` (`icerik` bilerek `JSON`, `JSONB` değil: alan sırası korunur) ve metin içermeyen kullanım kaydı `ai_kayit`. Kullanan: `apps/server/src/rotalar/ai.ts`.

## 0077 ai_bicim
Yalnız PG. `ai_kayit.bicim`: asistanın çalışma biçimi (`hizli` ya da `ajan` = Claude Agent).

## 0078 ai_baglanti
Yalnız PG. AI > Modeller ekranından eklenen model bağlantıları (Claude API, OpenAI API, yerel model). `anahtar` sütunu şifrelidir ve Database ekranının okuma rolüne kapalıdır. Kullanan: `apps/server/src/ai/modeller.ts`, `rotalar/ai-modeller.ts`.

## 0079 otomasyon_akisi
Yalnız PG. Otomasyon akış motoru: `otomasyon_akisi` (taslak çizim, yayımlanan sürüm, sahip), `otomasyon_surumu`, `otomasyon_calismasi` ve `otomasyon_adimi` (adım başına giren/çıkan ilk 50 kayıt; ücret içerebilir, ikisi de Database ekranının okuma rolüne kapalı), `otomasyon_gorulen` (aynı olay iki kez işlenmesin). `otomasyon_onerisi` onay ve soru kayıtlarını da tutar. Eski `otomasyon_kurali` satırları sunucu açılışında akışa çevrilir. Kullanan: `apps/server/src/otomasyon/`.

## 0080 ai_gelistirme
Yalnız PG. AI > Agentlar, Skill'ler, Araçlar: `ai_skill`, `ai_arac`, `ai_kapali` (herkese kapatılanlar), `ai_agent` (asistan da burada tek satırdır; `araclar` ve `skiller` seçimi `{yeni, liste}`), `ai_surum` (önceki hâller), `ai_calisma` (ücret içerebilir, Database ekranının okuma rolüne kapalı). `ai_sohbet.agent_id` eklendi, `ai_kayit.sohbet_id` boş olabilir. Kullanan: `apps/server/src/ai/`, `rotalar/ai-gelistirme.ts`.

## 0081 ucret_karari
Yalnız PG. Ücretlendirme > Zam ve sıkışma: `ucret_karari` (taslak, uygulandı, geri alındı) ve kişi bazında eski/yeni ücret (`ucret_karari_satiri`). Kullanan: `apps/server/src/rpc/ucret.ts`.

## 0082 baglanti
Yalnız PG. AI > Bağlantılar: `baglanti` (Notion, Craft, Miro, Telegram, MCP, HTTP, klasör, webhook; anahtarlar şifreli), `baglanti_gunlugu` (dışarı giden her çağrı, içeriksiz), `baglanti_olayi` (dışarıdan gelenler, 30 gün). Üçü de Database ekranının okuma rolüne kapalıdır. Kullanan: `apps/server/src/baglanti/`, `rotalar/dis-baglanti.ts`.

## 0083 vt_izleme
Yalnız PG. Yönetim sayfası > Veritabanı: `vt_boyut` (günlük tablo boyutu), `vt_yavas_sorgu` (yavaş sorguların günlük toplamı, sabitleri silinmiş metin), `vt_denetim` (veri bütünlüğü sonuçları). Kullanan: `apps/server/src/vt-izleme.ts`, `rotalar/veritabani.ts`.

## 0084 kademe_kariyer
Yalnız PG. Ücretlendirme > Kademe ve bantlar: `ucret_kademesi`, `ucret_bandi` (yürürlük ve net/brüt başına alt, orta, üst), `gorev_kademesi`. Personel > Kariyer ve yedekleme: `performans_notu` (kişi ve yıl başına A-D), `kariyer_adimi`, `kritik_gorev`, `halef_adayi`. Kullanan: `apps/server/src/rpc/ucret-yapi.ts`, `kariyer.ts`. Kademe kodu büyük küçük harfe bakmadan tekildir. Göçten sonra Database ekranının rolü yeniden kurulmadıkça yeni tablolar orada görünmez.

## 0085 yan_hak_kayit
Yalnız PG. Multinet dışındaki yan haklar: `yanhak_varlik`, `yanhak_zimmet`, `yanhak_gider`, `yanhak_hak`, `yanhak_zeyil`, `yanhak_destek`, `yanhak_destek_kisi`, `yanhak_kural`, `yanhak_bordro` (gönderim sürümü). Alan tanımı `packages/db/src/yan-hak-kayit.ts`. Kullanan: `apps/server/src/rpc/yan-hak.ts`.

## 0086 prim_ozel_calisma
Yalnız PG. İkramiye ve Merkez–Depo primi: `prim_ozel_calisma`, `prim_ozel_kisi`. Kullanan: `apps/server/src/rpc/prim-calisma.ts`.

## 0087 mesai_ozel_kapanis
Yalnız PG. `mesai_ozel_kural` (biçimi ÖZEL olan personelin çarpanı, üst sınırı ya da aylık sabit net tutarı) ve `mesai_kapanis` (kapalı mesai ayı). Kullanan: `apps/server/src/rpc/mesai.ts`.

## 0088 belge_okuyucu
Yalnız PG. Belge Okuyucu: `belge_okuma_sablonu` (alan kuralları) ve `belge_gelen` (dosya içeriği ve okunan metin kişisel veri taşır; Database ekranının okuma rolüne kapalı, biten belgede 30, onaylanmayanda 90 gün sonra silinir). `veri_kaynagi.hedef` denetimine `belge` eklenir. Kullanan: `apps/server/src/belge-oku/`, `apps/server/src/rpc/belge-oku.ts`.

## 0089 cikis_ihbar_bordroya_yaz
SQLite v53 karşılığı. `cikis_kaydi.ihbar_bordroya_yaz` BOOLEAN: FALSE (uygulamanın yeni kayıtta yazdığı değer) ihbarı Tazminat Bordrosu'na, TRUE (istisna; eski kayıtlar) ücret bordrosuna gönderir. İhbarın vergileri `bordro_satiri.sonuc.tazminat` içinde saklanır; ayrı tablo yoktur.

## 0090 puantaj_izin_turleri
Yalnız PG. `puantaj_izin_ret.tur` denetimi ve `ix_pdks_basim_izin` rapor, ücretsiz izin, devamsızlık, babalık ve cenaze günlerini de kapsar. Kullanan: `apps/server/src/rpc/puantaj-izin.ts`.

## 0091 puantaj_evlilik_izni
Yalnız PG. `ix_pdks_basim_izin` evlilik iznini (Eİ) de kapsar.

## 0092 ai_gorsel_rapor
Yalnız PG. `ai_gorsel_rapor` tablosu (AI `gorsel_rapor` aracı ve otomasyon `grafikRapor` adımının PNG/PDF görsel raporları; BYTEA ≤ 15 MB, `spec` ≤ 2 MB, `olusturma` indeksiyle günde bir partili 90 günlük temizlik, salt okunur SQL rolüne kapalı). Kullanan: `apps/server/src/ai/gorsel-rapor.ts`, `apps/server/src/rotalar/ai.ts`.

## 0093 prim_ozel_calisma_gelismis
Yalnız PG. `prim_ozel_calisma` tablosuna `senaryo` (BOOLEAN, varsayılan false; bordroya önerilemez) ve `kurallar` (JSONB, varsayılan `{}`) eklendi; `prim_ozel_kisi` tablosuna kişi anlık görüntü sütunları (`kidem_ay`, `calisilan_gun`, `donem_gun`, `dusulen_izin_gun`, `kademe_kod`, `performans_harf`, `brut_ucret_mi`) ve `ix_prim_ozel_calisma_tur_donem` indeksi eklendi. Kullanan: `apps/server/src/rpc/prim-calisma.ts`, `apps/server/src/prim/calisma-analiz.ts`, `apps/server/src/prim/calisma-cikti.ts`.

## 0094 norm_kadro_gelismis
Yalnız PG. Norm Kadro gelişmiş tabloları: `norm_kadro_hedef` (lokasyon ve ay bazlı dönemlik/sezonluk norm hedefi), `norm_kadro_gorev_hedef` (lokasyon × görev kalıcı `(0,0)` veya dönemlik norm hedefi), `norm_kadro_talep` (açık pozisyon / işe alım talepleri). Kullanan: `apps/server/src/kadro/norm-servis.ts`, `apps/server/src/kadro/norm-cikti.ts`, `apps/server/src/rpc/kadro.ts`, `apps/server/src/rpc/gorev-anahtar.ts`.

## 0095 maas_odeme_esnek
Yalnız PG. Esnek çoklu maaş ödeme listesi ve banka hesap alanları: `kisi` ve `personel` tablolarına `banka_sube_kodu` ve `banka_hesap_no`; `odeme_kodu` (sayısal veya alfanümerik ödeme tipi parametresi, varsayılan `335`/`196`/`195`/`HUZ`/`PRM`/`IKR`/`MSA`); `maas_odeme_sayac` (ay + ödeme kodu bazında 4 haneli sıra); `maas_odeme_sutunu` (sınırsız ödeme sütunu, kilitleme ve Finans bağlantısı); `maas_odeme_kalemi` (kişi × sütun benzersiz `FNS-<KOD>-<SICIL>-<SIRA4>` işlem kodu, `YOK`/`KISMI`/`TAM` bloke, kilitli tutar); `finans_odeme.odeme_kodu`. Kullanan: `apps/server/src/rpc/maas-odeme.ts`, `apps/server/src/rpc/finans.ts`.

## 0096 belge_studyo_pro
Yalnız PG. Belge Stüdyosu Pro (Faz 1-3): `belge_sablonu` tablosuna `tur_kodu` (`CHECK` kısıtlı 16 tür kodu), `surum` (`>= 1`) ve `tasarim` (`JSONB` nesne, ≤ 64 KB) sütunları; özel tasarım tarifleri için `studyo_tarif` tablosu. Kullanan: `apps/server/src/rpc/belge-studyo.ts`, `apps/server/src/rpc/belge.ts`.

## 0097 belge_studyo_envanter
Yalnız PG. Belge Stüdyosu Pro (Faz 4-5): `belge_sablonu.tur_kodu` kısıtı 22 kurumsal türe genişletildi; Kurumsal Belge Envanteri (`studyo_belge`), firma + yıl bazlı atomik evrak sayacı (`evrak_sayac`), Resmî Evrak Kayıt Defteri (`evrak_kayit`) ve Belge Mimarisi Whiteboard (`studyo_sema`) tabloları eklendi. Kullanan: `apps/server/src/rpc/belge-studyo.ts`, `apps/server/src/rpc/belge.ts`.

## 0098 ai_cikti
Yalnız PG. Persis AI üretim dosyaları (`xlsx`, `pdf`, `docx`, `pptx`, `csv`, `json`, `html`, `png`): `ai_cikti` tablosu (sahip, firma, ücret işareti, 90 gün saklama, `bicim ↔ mime` kısıtları, salt okunur SQL rolüne kapalı). Kullanan: `apps/server/src/ai/cikti.ts`, `apps/server/src/rotalar/ai.ts`.

## 0099 ai_sablon
Yalnız PG. Persis AI merkezi şablon kütüphanesi: `ai_sablon` tablosu (6 biçim, 8 tablo tipi, 6 tema, öğrenilen stil DNA'sı, birebir iskelet dosya `BYTEA ≤ 10 MB`, `firma_marka` otomatik mirası, biçim başına tekil `varsayilan` indeksi, salt okunur SQL rolüne kapalı). Kullanan: `apps/server/src/ai/sablon.ts`, `apps/server/src/rotalar/ai-sablon.ts`.

## 0100 ana_sayfa_duzen
Yalnız PG. Kullanıcıya özel Ana Sayfa widget düzeni: `kullanici_ana_duzen` tablosu (profil, `JSONB` widget dizisi ≤ 64 KB, kişisel yapışkan not ≤ 4000 kr., salt okunur SQL rolüne kapalı). Kullanan: `apps/server/src/rpc/ana-widget.ts`, `apps/desktop/src/renderer/src/sayfalar/AnaSayfa.tsx`.

## 0102 — Widget Kütüphanesi

Yalnız PG. `kullanici_widget_tasarimi`: kullanıcıya özel kalıcı widget tasarımları; mevcut özel kartları kaybetmeden kopyalama, kalıcı silmede içeriği temizleme ve eski sekmeden yeniden kaydı engelleme. Kanal: `ozet:widgetTamamenSil`; mevcut düzen kayıtları aynı işlem kilidini kullanır.

## 0103 — Widget tasarım kısıtları

0102 özeti korunarak ek CHECK: başlık kırpılmış olmalı, sekme sayısı 1–8. Tekrar çalıştırılabilir ADD CONSTRAINT; mevcut tasarım içeriği değiştirilmez.

## 0104 — Belge şablonu Türkçe ad tekilliği

Yalnız PG. `belge_okuma_sablonu.ad` üzerinde NFC/kırpma ve Türkçe harf eşitliğini `locale=C` altında da sağlayan ek UNIQUE indeks. Eski indeks ve kayıtlar değişmez. Mevcut çift adlar varsa göç veri değiştirmeden durur; adların kullanıcı kararıyla ayrıştırılması gerekir.

## 0105 — Prim ayının yalıtımı

Yalnız PG. `prim_ay_yalitim`: çalışma başına aylık parametre ve dış kaynak kopyası, açık düzenleme bölümleri, sürüm ve kilit bilgisi. PK/FK ve JSON/alan/kilit tutarlılığı CHECK ile korunur; eski kayıtlar göçte değiştirilmez. İlk kullanıcı açma/kilitlemesinde kopyalanır. Salt okunur SQL rolüne kapalıdır. Ayrıntı: `docs/prim-aylari.md`.

## 0106 — Bağımsız tazminat ve ödeme karşılığı

Yalnız PG. `tazminat_bordrosu`: kişi/ayda tek, sürümlü taslak/kesin çalışma ve hesap anlık görüntüsü. `cikis_kaydi.tazminat_oneri` eski kayıtta false kalır; uygulama yeni çıkışı öneri olarak yazar. `finans_hareket.odeme_kanali`, `finans_maas_esleme` ve `maas_donem_bloke` ödeme kanalı, kişi karşılığı ve sütundan bağımsız bloke içindir. Eski veri değiştirilmez. Ayrıntı: `docs/tazminat-bordrolari.md`.

## 0107 — Tazminat kişi/ay tekilliği

İlk uygulanmış 0106 içeriği ve sağlama kaydı korunur. Sonradan eklenen kişi/ay tekillik indeksi ayrı göçte `IF NOT EXISTS` ile oluşturulur. Mevcut çift kayıt varsa göç veri silmeden durur.
