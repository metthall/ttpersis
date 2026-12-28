# Faz notları

Her fazın "ne yapıldı, hangi şema, hangi karar" kaydı. **Eski faz adı** kullanılır; yeni numara için `tarihce.md` tablosuna bak. Güncel kurallar bu dosyada değil, `../` altındaki belgelerdedir. Şema numaraları SQLite göçlerini (v..) ve PostgreSQL göçlerini (00..) gösterir.

## Temel (Faz 1–2, 2026-12-02)
- **Faz 1:** npm workspaces, Electron iskeleti, TS motoru + Python eşitliği, SQLite şeması (v1) + denetim izi, Python işçisi, görüntüleyici kopyası, Firmalar, Ana Sayfa, duman testi.
- **Faz 2 (Kartlar):** v2 (personel ek alanları, `kesinti_tanimi`), genel `kayit:*` kanalları (tablo beyaz listesi + denetim izi; personel şubesi firmaya ait olmalı), Firmalar+Şubeler, Personel listesi + sekmeli kart (RHF+Zod, TC/IBAN kontrolü, tahmini brüt, değişiklik geçmişi), Tanımlar (ödeme/kesinti, genel/firmaya özel, kopyalama; yasal parametreler salt okunur), Ayarlar. shadcn CLI bileşen eklerken ilgisiz `cn` paketini kuruyor: eklendikten sonra paket kaldırılır, içe aktarma `@/lib/utils` yapılır.

## Aylık bordro (Faz 3)
- **3a:** firma-ay ekranı; dönem kaydı şube bazlı. TASLAK her açılışta güncel kart + kayıtlı puantajla yeniden hesaplanır (yazmadan), hücre değişince satır hesaplanıp yazılır; KİLİTLİ kayıtlı sonuçtan gösterilir. Devir: aynı yıl önceki satır → (işe giriş bu yılsa) kart devri → 0 + uyarı. Kilit sırayla (önceki TASLAK ay varsa kilitlenmez; sonraki kilitliyken açılmaz). Varsayılan prim günü: tam ay 30, ay içi giriş/çıkışta fiilî gün. Ödeme tanımı: firmaya özel > genel, en son başlangıç. Excel bloğu Ctrl+V yapıştırma (kendi kodumuz).
- **3b (Çıktılar):** bordro dökümü (A4 yatay, şube bazlı, Zirve tarzı iki satırlı hücre, şube toplamı) + icmal (SGK/muhtasar/maliyet), ücret pusulası (A4'e 2 adet), Excel (exceljs, SUM formüllü). PDF: gizli offscreen pencere + printToPDF (UnknownVizError'a karşı 3 deneme). Taslak çıktılara "TASLAK" damgası.

## Zirve aktarımı (Faz 4)
Python `zirve.onizle` (openpyxl, yazmaz) → `aktarimKarsilastir` (TC ile YENİ/GÜNCELLE/AYNI) → `aktarimUygula` (tek işlem + denetim izi; öncesinde otomatik yedek). v3: `personel.aktarim_donemi`, `aktarim_devir_kurus`, `aktarim_au_devir_kurus`. `devirBul` aynı yılda aktarım ayından önceki satırları yok sayar. Devir: sonraki ay devir = devir + GV matrahı; A.Ü. devir = A.Ü. devir + asgari GV matrahı; Ocak'ta 0. Excel eşlemeleri: "Personelin Ücreti" = ücret tipi; "Departman (grup)" → departman (lokasyon adayı); "Banka Hesap No" IBAN değil, alınmaz; "Sigortalı Mes. Kodu" → meslek kodu (ay ≤12 olanlar tarihe çevrilir: 5223-03-01 → 5223.03); Medeni Durumu E/B → evli. Şube adı/SGK sicili Excel'de yok → "Şube <kod>" açılır. Sonra aktarım sütun eşleştirmeli oldu (`zirve-alanlar.ts`).

## İzin, avans, BES, Database (Faz 5)
- v4–v5: `izin`, `avans`, `personel.yillik_izin_devir_*`, `personel.bes_*`. Eksik gün varsa prim günü = min(30, fiilî gün − eksik); neden kodu RAPOR 01, ÜCRETSİZ 21, DEVAMSIZLIK 15, çok 12. Avans kesinti ayında AVANS KESİNTİSİ. Puantaj bayrakları `primGunuElle`, `avansElle`, `besElle` (bayraksız eski kayıt = gün elle). Kilitli aya dokunan izin/avans reddedilir. Yıllık izin: Pazar + bayram hariç, Cumartesi dahil (AÇIK).
- **Database bölümü (v6):** sol menüde tablolar+kolonlar ağacı, görünümler (`v_personel`, `v_bordro`), ilişki diyagramı, SQL sorgu ve klasörlü `sorgu_sablonu`. `db:sorgu` ayrı salt okunur bağlantı + `query_only` + yetkilendirici (yalnız SELECT/okuma PRAGMA), tek ifade, `:parametre`, en çok 5.000 satır.

## Motorun tamamlanması (Faz 6, 2026-12-02)
- Ödeme tanımı GV/damga E/H motorda; kesinti tanımı matrah bayrakları → `*_matrah_indirimi` (AÇIK). Altın kümede GV'siz/damgasız örnek yok; TS eşitliği ek sentetik fikstürle.
- v7 `tekrar` ("Her ay"): önceki kayıtlı aydan otomatik gelir; `puantaj.elleTekrar` ("o:AD"/"k:AD") elle girilenler (tutarsız = elle 0 = durdu); AVANS/BES kendi otomasyonunda.
- v8 teşvik `isverenIstisnasi` (14857 = asgari brüt×gün/30×işv. oranı + aşan matraha şube oranı [`sube.engelli_asan_istisna`]; 06111/04447 tamamı; 05746 yarısı AÇIK; S/Ç istisnasız) — altın 7.126/7.126.
- Gruplar KAPICI, ÇIRAK, YÖNETİM (AÇIK). Kısmi istisna (`odeme_tanimi.istisna_turu`; 2026 tutarları `ISTISNA_TUTARLARI`; personel evli/çocuk sayıları). İcra/nafaka: `icra_dosyasi` + motor `icra_kesintileri`.
- Kalan sapmalar incelendi: veri kaynaklı (bayat Ücret sütunu), motor kuralı değil.

## İşten çıkış (Faz 7, 2026-12-03)
Motor `cikis` (Python + TS aynı vakalar): kıdem, ihbar, kullanılmayan izin. v9 `cikis_kaydi`; önizle/kaydet/sil; kaydet kartta `isten_cikis`/`cikis_nedeni` yazar. Çıkış ayı bordrosuna otomatik (`puantaj.cikisElle`). SGK çıkış kodları `CIKIS_KODLARI`; varsayılan kıdem/ihbar hakkı AÇIK. Giydirilmiş brüt varsayılanı: son kayıtlı ay aylık brüt × 30/gün + her ay tekrarlanan ödemelerin brütü. Döküm PDF (`cikti/cikis.ts`). Altın kümede çıkış örneği yok; kural mevzuattan.

## Beyannameler (Faz 8)
- `aphbVerisi`/`aphbXml`: e-Bildirge V2 XML, SGK XSD 3.1 (ISYERI 21 hane sicil + kontrol, BORDRO, BILDIRGELER, SIGORTALILAR). Belge türü: EMEKLİ 2, ÇIRAK 7 (AÇIK), YÖNETİM yok, diğer 1. Kanun: EMEKLİ 00000; 05510 + şube oranı 0 → 00000 (altın küme 7.157/7.157). Eksik gün = varsayılan prim günü − prim günü.
- `muhsgkVerisi`/`muhsgkXml`: GİB MUHSGK_22 (ISO-8859-9; matrah 011/012, damga + kıdem damgası, çalışan 000/001, kişi bazlı SGK+GV). Şemalar `python/bordro/semalar/`; duman XML'leri xmlschema ile 0 hata. v10: firma vergi dairesi kodu/telefon/e-posta.
- AÇIK: 013/015 ayrı satırları, A.Ü. damga istisnası, KAPICI 019, Zirve karşılaştırması.

## Belgeler ve raporlar (Faz 9)
v11 `lokasyon` + `personel.lokasyon_id` (bordro satırı ayın lokasyonunu girdi JSON'unda saklar). `rapor.ts` ortak `RaporTablosu`: maliyet (ay/şube/lokasyon/personel), personel listesi, ücret geçmişi, izin/avans dökümü, banka listesi, muhasebe fişi taslağı (hesap kodları AÇIK). v12 `belge_sablonu` + `personel_belgesi` (BLOB; denetim izinde içerik yok), `belgeVerisi` (yazıyla tutar), Python `isci/belge.py` (docxtpl sandbox, DOCX→PDF Word COM/LibreOffice, pypdf birleştir/böl, 5 örnek şablon). AÇIK: şablon metinlerinin hukuki kontrolü. **Rapor Merkezi (9b):** 15 rapor, çoklu firma, grafik, antetli PDF, kayıtlı sütun şablonları.

## Doğrulama ve sağlamlaştırma (Faz 10, Bölüm 9.1)
- **Zirve karşılaştırması:** Python `zirve.karsilastirma` (kişi-ay puantaj + 14 sonuç alanı) → `zirveKarsilastir` (TC eşleşmesi + olası neden), `zirvePuantajAktar` (aylar sırayla, öncesinde yedek).
- **İstihdam geçmişi (v13):** yılda iki kez işe girenler (434 kişi-ay) için `istihdam_gecmisi`; tam yıl 7.157/7.157. v15 çift bordro: ay içinde çıkıp yeniden girişte her dönem ayrı satır (`bordro_satiri.istihdam_id`; satır anahtarı "id" / "id-istihdamId"). İkinci satır GV devri = dönemin işe giriş devri (Zirve "İşe Giriş Dev.Matrahı") yoksa ilk satır devri + GV matrahı; A.Ü. devri ayın başı. Avans/tekrar/icra/çıkış yalnız son satırda.
- **Excel "Ücret" sütunu** kişinin güncel ücretidir (geçmiş ayda bayat): Python `ay_ucreti` o ayın ücretini net kimliğinden çözer → `puantaj.ucretKurus`/`ucretSekli`. Zirve "Fazla Mesai" ek ödeme sütunu → ödeme "FAZLA MESAİ" (v14).
- Ayarlar: geri yükleme, veri kontrolü (`bakim.ts`), günlük. Büyük veri testi `BORDRO_BUYUK=1` (1.200 kişi: taslak ay 0,8 sn, kilit 3,5 sn).
- **Excel Aktarım (eşleştirmeli):** `ice-alanlar.ts` (saf), `ice-aktarim.ts`, Python `excel.oku`; türler: personel, izin, avans, puantaj/mesai, ek ödeme/kesinti, icra. Zorunlu alan çözülemezse satır hata, isteğe bağlı uyarıyla atlanır; aynı dosya ikinci kez kayıt çoğaltmaz. Yeni aktarım türü: `ICE_TURLERI`'ne tür + plan.

## Puantaj, PDKS, Mesai (Faz 10a, Bölüm 3)
- v17–v19: `pdks_aktarim`, `pdks_kisi` (sicil ↔ personel), `pdks_basim` (ham basım değişmez; geçerli = kişi-günün en yüksek id'si), `pdks_duzeltme`, `pdks_kirpma`. Python `pdks.oku` (ay sayfası GİRİŞn/ÇIKIŞn/TARİHn ve Passgage listesi). `puantaj-hesap.ts`: mola ≥9s 1,5 / 3–9s 1, norm 7,5, ay toplamı yarım saate; kurallar `ayar` tablosunda. Kırpma yalnız onaylı günde uygulanır; onayı yalnız yönetici verir. Puantaj bordroya YAZMAZ. v18 `personel.sicil_no` PDKS eşleştirmesinin ilk anahtarı.
- **Mesai Hesabı:** v20–v21 `mesai_depo`, `mesai_excel`, `mesai_onay`; Excel'den saat veya net tutar; seçimli **Onayla → bordroya** (önce yedek, `FAZLA MESAİ` ödeme kalemine yazar, geri alınabilir); eksi depo, elle mahsup; Hİ günü çalışması hesap dışı. Kalan: resmî tatil PDKS sütunu, kişiye özel hesap, lokasyon eşleştirme, ay kapama.
- **İkinci ödeme takibi (v22):** `odeme_tanimi.odeme_sirasi` (1/2) + `bordro_odeme`, `odeme.ts`: 2. ödeme = son net − sabitlenen 1. ödeme; eksi farkta 196 Avans ya da ek ödemeyle tamamlama; **çözülmemiş eksi fark ay kilidini engeller** (yalnız 1. ödemesi sabitlenmiş aylarda).

## Hukuki takip, finans, muhasebe (Faz 10c–10e)
- **10c (v23–v24):** `icra_dosyasi` (tebliğ/cevap/durum/icra IBAN), `arabuluculuk` + kalem + vade; tebliğ +7 gün cevap önerisi; "Bordro & Çıkıştan Getir". Arabuluculuğa giren ayın maaşı banka listesine çıkmaz. AÇIK: İİK m.355 süresi, şablon hukuki kontrolü.
- **10e (v25):** `finans_odeme` + `finans_hareket`: maaş 1./2. ödeme, kıdem, arabuluculuk vadeleri, icra/nafaka, BES, SGK, muhtasar ve serbest ödemeler tek listede (çift sayım korumalı). Ödeme Planı, Maaş Listesi (banka bazlı Excel).
- **10d (v26):** lokasyon nitelikleri (birim/konsept/kategori/bölge/derece/il/m²/norm kadro/durum), `maliyet_yan_hak`, `maliyet_ticari`; Tahakkuk & Kesintiler, Konsolide Maliyet, Mağaza Reel Maliyet; Aylık Kapanış Paketi (6 sekme) ve Yıllık Maliyet Raporu Excel'i.

## Kişi Kartı, SGK devri, eşzamanlı işyeri (v32–v34)
v32 `kisi` (TC ile tekil; `personel.kisi_id`; aynı firmada aynı TC/kişi için en fazla 1 aktif personel kaydı); v33 SGK tavan aşımı devri (`bordro_satiri.sgk_devir`, `sgk-devir.ts`, motor `sgkDevirKalan/Yeni/Kullanilan`; GV devri değildir); v34 aynı kişinin farklı SGK işyerlerinde eşzamanlı istihdamı.

## Sonraki göçler
v35–v36 ortak lokasyon kataloğu ve eşleştirme · v37 Multinet tarife/yükleme/bakiye defteri · v38 gruplu sorgu şablonları · v39 `eksik_gun_onay` · v40 `firma.kisa_kod` · v41 `kisi.sicil_no` (sicil Kişi Kartında tek, tetikleyiciyle yayılır; BR- bordro_no atanmaz) · v42 `personel.norm_kadro_disi` · v43 `norm_kadro_donem` · v44 `kadro_oneri_karar` · v47 `taseron_*`. (v45–v46: web/sunucu dalında `pdks_ay_kadro.gecmis_son_id` vb.; numara çakışması yaşandı.)

## Web/sunucu (PostgreSQL) dönemi
- **Taşeron Personel Takibi:** `taseron_*` tabloları (firma, ilişki [bir firmada birden çok taşeron], yer, sözleşme, **sürüm** = tarihten geçerli parametre JSON'u, personel, puantaj, fatura, SGK liste/satır). Hesap `taseron-hesap.ts` (birim fiyat yere göre, mesai eşik/saat ücreti/yuvarlama, KDV, tevkifat). PG göç 0037, kanallar `taseron:*`, izinler `taseron.oku/yaz`. Gerçek dosyalar repoda yok; testler uydurma veriyle.
- **SGK Raporlu Günler:** PG göç 0047 (`sgk_rapor`, takip no + sıra no tekil); 0048 `sgk_rapor.izin_id` çift aktarımı engeller. Python `isci/sgk_rapor.py` önce PDF metin katmanını, yoksa OCR'ı kullanır. İzne/puantaja/bordroya yalnız önizleme + onayla yazar; eski kuralla aktarılmış izinler `izinDuzelt` ile onayla düzeltilir (elle değişmiş ve kilitli aydakilere dokunulmaz).
- **Prim:** PG göç 0049 (satış belge sayıları); ekran `sayfalar/prim/` (`PrimTablosu`, saf `tabloSuzgec.ts`, `DosyaAl`, `Simulasyon` + `simulasyonHesap.ts`, belge ortalaması, bölge müdürü primi). Kişisel başarı her yerde motorun `kisiselYuzde` yuvarlamasıyla gösterilir.
- **Büyük satış yüklemesi:** PG göç 0062; ürün raporu 8 sn → 0,01 sn, performans 1,5 sn → 0,2 sn; Excel okuma 300 bin satır 149 sn → 22 sn (calamine). Ölçüm betiği `apps/server/scripts/satis-yuk-testi.ts`.
- **Dış API (Faz 8.5):** PG göç 0034; `apps/server/src/api/` (`uclar.ts`, `kapi.ts`, `mcp.ts`). Uçlar: firma, şube, lokasyon, yasal parametre, izin bakiyesi, rapor adları. Varsayılan kapalı.
- **Çalışma alanları:** PG göç 0052–0057 (içerik tipleri, kanallar, takvim, Çalışmalar, Belgeler); Veri Modeli tam modül; eski "Maaş Çalışmaları" menüsü kaldırıldı.
- **Terminal arayüzü (2026-12-23, önizleme):** klasik arayüzün alternatifi; F-tuşları (F1 yardım … F10 seçenekler), vim tuşları isteğe bağlı, hazır görünümler (`tui/gorunum.ts`).
- **Claude Editorial tasarım sistemi (2026-12-20)** ve 8 hazır tema paketi (`lib/tema.ts`); marka kiti (v16 `firma_marka`; PDF antet `cikti/antet.ts`, Word `{{ firma.logo }}`).
