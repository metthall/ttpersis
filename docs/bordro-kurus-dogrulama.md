# Bordro kuruş farkları

Kullanıcının açık isteğiyle Python referans motoru ve TS motorunun netten brüte çözümü ve damga yuvarlaması birlikte düzeltildi. Oran, dilim, tavan veya ödeme sırası değiştirilmedi.

## Neden ve davranış

Önceki ters çözüm GV ve asgari istisnayı çoğu durumda kuruşlamadan kullanıyor, nihai bordro ise kuruşluyordu. Damga da toplam ile asgari ücretin farkından tek seferde yuvarlanıyordu. Zirve, toplam vergiyi ve asgari istisnayı ayrı yuvarlayıp çıkarır.

Bu ikisi düzeltildikten sonra kalan 10 kayıtta, aynı neti veren birden fazla kuruş brütü olduğu görüldü. Fark ek ödeme brütündeydi. Hedefe en yakın adaylar arasından küçük brüt seçilince kaynakla brüt ve vergiler de eşleşti. Son adayın ±10 kuruş komşuları Decimal ile ileri hesaplanır; net sonradan elle düzeltilmez.

## Kaynak dosya doğrulaması

- Kullanıcının sağladığı Aralık 2026 XLSX'i salt okunur açıldı; net dolu 732 satır arasından fark listesindeki 119 kayıt benzersiz eşleştirildi.
- `python/tools/zirve_kurus_kontrol.py` kaynakları bellekte işler. Ad, kimlik, ücret, tekil girdi veya tekil sonuç yazmaz; yalnız toplu eşitlik sayıları üretir. Kaynak XLSX ve TSV değiştirilmez; önbellek, ham veri dosyası veya gerçek verili test fikstürü üretilmez.
- Motor girdilerinde dönem, devirler, ödeme ve kesintiler XLSX'ten; tanımlı ücret karşılaştırma listesinden alınır. Kaynakta kırpılmış indirim varsa tutarı karşılayan en düşük derece seçilir; bu, personel kartındaki gerçek dereceyi değiştirmez. SGK devri kaynak ayıyla taşınır.
- Python ve TS'de aylık brüt, toplam brüt, FM brütü, sair ödeme brütü, SGK matrahı, engellilik indirimi, GV matrahı, işçi SGK/işsizlik, GV, asgari istisna, damga, sair kesinti ve net: **119/119 eşit**. Tek tek ek ödeme brütleri de **119/119 eşit**.
- İki motorun bütün sonuç alanları aynı 119 girdide birbirine eşittir. Bu sonuç, tam dosyadaki 732 bordronun tamamının netten brüte yeniden hesaplandığı anlamına gelmez; odaklı kapsam, önceki fark listesidir.

Tekrar çalıştırma (dosya yolları kullanıcı tarafından verilir):

```powershell
python/.venv/Scripts/python.exe python/tools/zirve_kurus_kontrol.py --xlsx <xlsx> --liste <tsv> --yil 2026 --ay 12
```

Eşleşme belirsizse veya kontrol edilen herhangi bir alan farklıysa komut başarısız çıkar. İstisnalar kişisel veri dökümü yapılmadan raporlanır.
Her kaynak satır yalnız bir kez tüketilir; yinelenen liste kaydı veya kaynakta birden fazla aday başarı olarak gösterilmez. Bu durumlar kurgusal kayıtlarla ayrıca sınanır.

## Testler

- Yeni kurgusal Python testleri eski davranışta 9 hata verdi; düzeltmeden sonra 10/10 geçti.
- Python tam koşusu: 203 geçti, 27 atlandı. Tarihsel altın dosya bulunmadığından atlananlar geçmiş sayılmadı.
- Sonradan eklenen üç eşleşme güvenliği testi ve 288 kurgusal NET girdide ücret/ödeme/kesintiden bağımsız hedef kimliği kontrolü ayrıca çalıştırılır. Küçük brüt tercihinde alt 10 kuruşun tamamı ileri hesapla sınanır.
- Son eklenen testler geçti: eşleşme/kuruş hedefli koşu 14 test başarılı; bağımsız hedef testi güncel motoru 288 girdide yeniden hesaplayarak da geçti. Önceki tam koşuyla birlikte Python'da 207 benzersiz test başarılıdır (27 atlanan ayrı).
- Python referansından 216 engelli, 72 SGK devir ve yeni 720 kuruş vakası yeniden üretildi. Fikstürlerin tamamı kurgusaldır.
- DB testlerindeki iki eski bir kuruş eksik net beklentisi, hedef neti tam karşılayacak şekilde güncellendi; kaydedilen kuruş tutarı da ayrıca doğrulanır. Test toleransı artırılmadı.
- `npm run typecheck`: bütün çalışma alanları geçti. İlk `npm test` motor 98/2 atlanan, AI 53 başarılı sonucundan sonra DB'deki yukarıdaki iki eski beklentide durdu. Yalnız başarısız iki test yeniden çalıştırılıp geçti; önce geçen DB 386 testi tekrarlanmadı (DB toplamı 388 başarılı/2 atlanan). Sonraki DB-PG birim 14 ve sunucu birim 309 test geçti; sunucuda 1 test atlandı. Genel zincirin ilk çıkışı başarısızdı; sonuçlar paket ve hedefli tekrar olarak kaydedildi.
- Bordro ve test uzmanı denetimleri yapıldı. Karşılaştırma aracında bulunan kaynak satırını tekrar kullanma açığı kapatıldı; kurgusal test ve gerçek listede 119 benzersiz eşleşmeyle doğrulandı. Motor hesabında kritik bulgu kalmadı.
- Geçici PostgreSQL'de DB-PG 21 test geçti. Dört işçili sunucu koşusunda 727 test geçti; tek kurtarma testi 150 saniye, ilgili kapanış kancası 60 saniye sınırına takıldı. İlk hedefli tekrar test adı filtresiyle hiçbir test seçmedi ve başarı sayılmadı. Sonra yalnız başarısız senaryo yeni geçici kümede tek işçiyle, süre/kod değişmeden çalıştırıldı: **1 test geçti** (77 saniye), kapanış kancası da başarılı oldu. Diğer sekiz test önceki koşuda geçtiği için filtreyle dışarıda bırakıldı. Böylece sunucuda 728 benzersiz PostgreSQL testi başarılıdır; isteğe bağlı yük testi (1) atlandı. İki paket toplamı 749 başarılı testtir.
- Kullanılan geçici kümelerin tamamında kapanış doğrulandı: PostgreSQL kapanış kaydı oluştu ve PID dosyası kaldırıldı. Tekrarın çalıştırıcısı gerçek bir testin geçtiğini de denetler; yalnız sıfır çıkış kodu başarı kanıtı sayılmadı.

## Sınırlar

Tarihsel `data/TZ2026.xlsx` (7.126 satır) bu ayrı Aralık dosyasıyla aynı veri kümesi değildir; eski altın eşikleri ve fikstürü yeniden üretilmiş sayılmaz. Gerçek veritabanına bağlanılmaz; kayıtlı bordrolar kendiliğinden yeniden hesaplanmaz. Sunucu işletimi ve güncelleme betikleri değiştirilmedi.

Bu doğrulamalar geliştirme çalışma alanında yapıldı. Yayın kapsamı `codex/bordro-zirve-uyumu` dalında ayrıldı; bordro dışındaki bekleyen değişiklikler yayın kapsamına alınmadı. Main'e geçiş PR üzerinden yapılır.

## Ayrılmış yayın dalının kontrolü

- `origin/main` tabanında yalnız motor, ilgili testler ve belgeler ayrıldı; yereldeki yayımlanmamış arayüz commit'i de kapsama alınmadı.
- `npm run typecheck` tüm paketlerde başarılı. Python'da dört ilgili test dosyası 42/42 başarılı. Gerçek dosyalar salt okunur olarak tekrar kontrol edildi: 119 benzersiz eşleşmede 14 alan, ek ödeme brütleri ve iki motorun bütün sonuçları eşit.
- `npm test`: motor 98 başarılı/2 atlanan, AI 53 başarılı, DB 377 başarılı/2 atlanan, DB-PG birim 14 başarılı. Sunucu ilk koşusunda 275 başarılı, 8 başarısız, 4 atlanan ve sertifika hazırlığında bir hata oluştu. Sistem erişimiyle yalnız başarısız sistem dosyaları tekrarlandı: işçi ve sertifika dosyaları başarılı (7 test); Drive dosyasında önceden geçen bir testle birlikte tekrar toplamı 8 başarılı/6 başarısızdır.
- Genel zincir **yeşil değildir**: mevcut main'deki terminal modülü `aiSablonlar` için eksik kısayol testi (1) ve Drive kopyalama testleri (6) başarısız kalır. İlgili uygulama/test dosyaları ve işletim betiği `origin/main` ile aynıdır; bordro yayınına ilgisiz düzeltmeler eklenmedi. Önceki geliştirme alanının daha geniş test sayıları bu ayrılmış dalın sonucu olarak sunulmaz.
- PostgreSQL sonuçları yukarıdaki geliştirme alanı koşularına aittir; ayrılmış yayın dalında PostgreSQL testleri yeniden çalıştırılmadı.
