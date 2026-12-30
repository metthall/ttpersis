# Açık noktalar

Kapanınca üstünü çizin ve `kararlar.md`'ye tarihle ekleyin. Bordro kuralı belirsizlikleri `../bordro-kurallari.md` sonunda da özetlidir.

## İş kuralı (Metin / mali müşavir kararı)
1. Eşzamanlı iki şube tek satır mı çift satır mı (2 kişi, 24 kişi-ay).
2. ÇIRAK / YÖNETİM / KAPICI grup oranları; 5746 teşviki; kısmi istisna Temmuz tutarları.
3. Kıdem tavanı geçiş ayı (Kasım 2026'da 73.729,87); çıkış kodu varsayılan hakları (kıdem/ihbar).
4. BES / icra / nafaka kesinti sırası.
5. Yıllık izin: Cumartesi'nin iş günü sayılması; dini bayramlar 2027+.
6. Belge şablonu metinlerinin ve icra/arabuluculuk şablonlarının hukuki kontrolü; İİK m.355 süresi.
7. Kasa Tazminatı gibi ödemelerin firma bazlı SGK bayrağı.
8. Mesai: resmi tatilde çalışılan gün için tam gün ücreti mi, saatle orantılı mı (İş K. 47); arife yarım günleri.
9. Özlük dosyasında aranacak zorunlu belgelerin tam listesi.
10. Mesai: kişiye özel çarpan ×1,5'in altında olabilir mi, üst sınırı aşan saat ne olur (İş K. 41; şimdi yalnız uyarı verilir); Excel'den gelen saatlerde özel çarpan kullanılsın mı; PDKS'den tatil saati hangi aydan başlasın.
11. Resmî tatil takvimi: 2027 dini bayram günlerinin teyidi, 2028 ve sonrası.
12. Yan haklar: nakit hakkın tutarı ay ortasında değişirse hangi tutar ödenir (şimdi kişi atlanır ve uyarılır).
13. İkramiye ve Merkez–Depo primi: ay içinde firma değiştirenin tutarı bölünür mü (şimdi bir kez, son firmasından); hangi tarihteki ücret esas alınır (şimdi çalışma ayının bordro ücreti); ücreti brüt olanda nasıl hesaplanır (şimdi tutar elle girilir).

## Teknik
1. Modül → bordro yazım sözleşmesi yazılı değil (mesai onayı, ödeme, istihdam, Zirve aktarımı doğrudan yazıyor); Prim büyümeden önce.
2. Python/TS eşitlik fikstürünün yeniden üretilmesi (SGK devri ve 14857 ayrı yuvarlama sonrası); altın veri depoda yok.
3. `bordro:yilKilidi` tek işlemde atomik değil.
4. Hesapların iş parçacığına alınması (eşzamanlı yükte liste gecikmesi); çok faktörlü doğrulama; log dönüşümü.
5. Gerçek sertifikayla HTTPS denenmedi; dar ekran/açık tema; birden çok bilgisayardan eşzamanlı kullanım; görüntüleme modunun gerçek ağ klasörüyle denemesi.
6. Dış API/MCP: kendi imzalı sertifikayla Claude bağlantısı; hangi uçların açılacağı.
7. Taşeron: hafta sonu/tatil çarpanı, gece vardiyası, kişi devri, sözleşme PDF saklama (web'de yok), Finans bağlantısı, genel silmenin puantajı da silmesi.
8. SGK raporlu günlerde OCR için sunucuda `tesseract` + `pytesseract` + `pypdfium2` + `pillow` kurulumu.
9. Beyanname: 013/015 ayrı satırları, A.Ü. damga istisnası, KAPICI 019.
10. Ana Sayfa uyarı ve bildirim merkezi içerik listesi (puantaj, bordro, yaklaşan süre) onay bekliyor.
11. KVKK: buluta kişisel veri aktarımı hukuki görüşü (md. 9, 7499 s. Kanun); yan hak kayıtlarının saklama süresi; özel sağlık poliçesi bilgisinin özel nitelikli veri sayılıp sayılmayacağı.
12. ~~Yan Haklar yalnız statik önizleme~~ → YAZILDI (30 Aralık 2026). Kalan sorular: trafik cezası ve limit aşımının personele yansıtılması (yazılı rıza), ay ortası giriş-çıkışta kıst tutar, nakit yardımların SGK ve vergi istisnası.
13. Mesai: `Bordro girişi` rolü kendi kapattığı ayı açabilsin mi.
14. Paket imzalama ve üçüncü taraf lisansları (kurulum paketi, kapsam dahili).

## Yeni sunucu düzeni
1. ~~Yeni `ttpersis_main` verisinin kaynağı~~ → KARAR (29 Aralık 2026): eski sistemin 28 Aralık yedeği (`sunucu/yedek-guncelleme.md`).
2. Google Drive kotası (klasör yolunu menü 9 > 11 kendisi bulur; hesap: şirket hesabı, 29 Aralık 2026 · Metin).
3. Eski `HRStudioSaglik` görevinin kasıtlı devre dışı olup olmadığı.
4. `Monitoring` adlı zamanlanmış görevin sahibi (bilinmiyor; dokunulmaz).
5. Evden bağlanma yolu (AnyDesk / VPN / doğrudan) ve şirket bilgisayarına oturum açan başka kişiler (uyku/yeniden başlatma politikası).
6. SSH/AnyDesk/eski PostgreSQL'in ağa açık olması: geçişten sonra güvenlik adımı.
7. NAS yedeği (ayrı paylaşım, ayrı kullanıcı) ertelendi; uyarıların e-posta/Telegram'a taşınması.
8. `HR_` anahtarlarını bir süre okuyup uyarı veren geçiş katmanı olsun mu.
9. **Yeni repoda:** ilk taşıma dalı ve CI (geçmişsiz başlangıç onaylandı).
