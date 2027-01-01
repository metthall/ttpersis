# Widget Editörü

Kalıcı **Tamamen sil** işlemi `anasayfa.widgetSil` izni ister. Salt okunur rollerde düğme gösterilmez; doğrudan RPC isteği de 403 döner. İzinli kullanıcı yalnız kendi tasarımını silebilir; başkasının tasarım kimliği 404 döner. Tuvalden kaldırma ve kişisel yerleşim tercihleri kütüphanedeki tasarımı silmez.

Ana Sayfa > **Widget oluştur**, ayrı tam ekran editörü açar. Hazır kütüphanedeki **Özel Widget** da aynı editörü açar. Kaydedilen tasarımlar kütüphanenin **Widget’larım** bölümünde görünür; tuvalden kaldırılınca burada saklanmaya devam eder. **Tuvale ekle** aynı tasarımı yeni bir yerleşim kimliğiyle ekler. Kaydedilen kartın ayar düğmesiyle tekrar düzenlenir; **Kopya olarak ekle** bağımsız bir kart oluşturur. Kart başlığındaki çöp kutusu ve kayıtlı tasarımın editöründeki **Widget’ı kaldır** düğmesiyle onay verilerek yalnız bu tuvaldeki kart ve sekmeleri kaldırılır; kaynak veriler ve diğer tuvaldeki kopyalar korunur. Kaldırma sunucuda kaydedilmeden kart ekrandan düşmez; hata aynı onay penceresinde gösterilir. Kayıt sunucuda tamamlanmadan başarı gösterilmez; hata olursa taslak ekranda kalır. Çıkışta kaydedilmemiş değişiklikler için uyarı vardır.

## Kütüphaneden doğrudan düzenleme

**Widget Kütüphanesi > Widget’larım > Düzenle**, tasarımı tuvale eklemeden açar. Hiçbir tuvalde kullanılmayan widget da düzenlenebilir. **Kaydet ve tüm kullanımları güncelle**, başlık, açıklama, veri, görünüm ve sekmeleri aynı tasarımın bütün kişisel tuval kullanımlarına uygular; yeni kart oluşturmaz. Açık uygulamadaki bütün tuvaller kayıt yanıtıyla yenilenir; başka pencerelerde güncel tasarım yeniden yüklemede alınır. Bağımsız oluşturulmuş kopyalar ve diğer kullanıcıların tasarımları değişmez.

Bu ekrandaki **Varsayılan boyut**, sonraki **Tuvale ekle** işlemlerinde kullanılır. Mevcut kartların konumu ve tuvale özel boyutu korunur. Kaydetme başarısız olursa bütün değişiklikler geri alınır ve taslak editörde kalır. Kaydedilmemiş değişiklikle çıkışta uyarı gösterilir.

## Tasarım

Yeni kartlar **Parçalarla serbest tasarım** ile açılır. Her sekmenin 12 × 12 iç alanına en fazla 24 parça eklenir: değer, iki değer/oran, yüzde halkası, ilerleme çubuğu, rozet, mini çizgi grafiği ve metin. Parça seçilerek sürüklenir; sağ alt tutamacı veya sayısal genişlik/yükseklik alanlarıyla boyutlandırılır. Ok tuşları parçayı taşır; boyut tutamacında ok tuşları ölçüyü değiştirir. Parçalar sınır dışına çıkamaz ve çakışamaz. Çoğaltma boş bir alan bulur; yer yoksa uyarır. Kartın ana sayfadaki 24 sütunluk ölçüsü, bu iç yerleşimden bağımsızdır.

Her parçanın veri kaynağı, metriği, rengi, yazı boyutu ve hizalaması ayrıdır. Değer/oran/rozette ön ek, son ek ve pozitif işaret seçilir. Halka ve çubuk için payda veri alanına ya da sabit hedefe bağlanabilir; para hedefi kuruş girilir ve TL olarak gösterilir. Sıfır/eksik paydada oran yerine “—” gösterilir. Mini grafik kaynağın ilk 100 satırını kullanır; sınırlı kaynaklar parçada açıkça belirtilir. Kaynak ve ücret izinleri hem veri isteğinde hem gösterimde denetlenir.

**Kilitlenen Firma örneği**; kilitli/aktif firma, açık firma ve yüzde halkasını, **Giriş / Çıkış örneği**; iki renkli değer, net fark rozeti ve devir oranını ayrı düzenlenebilir parçalarla kurar. Örnek seçimi mevcut sekmenin parçalarını değiştirmeden önce onay ister. Kart başlığı ayrıca düzenlenir. **Kart göstergeleri** kaynağı, mevcut firma özetinden seçili firma ve dönem için türetilir: kilit paydasına personeli olan firmalar girer; devir oranı çıkış/personeldir. Bordro tutarı hesaplanmaz.

Kartın başlığı, açıklaması, vurgu rengi ve dış boyutu ortaktır. Serbest tasarımda her parçanın rengi bağımsızdır. Diğer şablonlarda vurgu rengi KPI ve çoklu özet değerlerine, tablo başlıklarına, durum/aşama başlıklarına, seçili sekmeye ve grafiklerin ilk serisine/dilimine uygulanır; diğer grafik renkleri seçilen renkten başlayan paleti izler. En fazla 8 sekmenin her birinde şablon, veri kaynağı, metrikler, etiket filtresi, sıralama, kayıt sınırı ve görünüm bağımsızdır. Sekmeler eklenebilir, çoğaltılabilir, kaldırılabilir ve sıralanabilir. Son sekme kaldırılamaz.

Şablonlar: tek değer/KPI (sade veya mini grafik), çoklu özet, dikey/yatay karşılaştırma, çizgi/alan eğilimi, pasta/halka dağılımı, hedef çubuğu, satır–metrik ısı haritası, tablo, durum kartları, tarihli yaklaşanlar listesi, numaralı aşama listesi, not/açıklama. Aşama listesi durumları gösterir; bir iş akışı çalıştırmaz. Takvim şablonu bu sürümde tarihli listedir; aylık takvim görünümü değildir.

Kaynaklar: firma özeti, aylık eğilim, şube durumları, norm kadro, günlük devamsızlık, evrak eksikleri, teşvik kalemleri, mağaza kotası, maliyet/ciro, kıdem dağılımı, departman dağılımı, görev yedekleme, takvim ve ödeme takvimi. Firma/dönem ana sayfadaki seçimi izler. Eğilim şablonu aylık eğilim veya günlük devamsızlık; takvim şablonu takvim veya ödeme verisi kullanır.

## Değerlerin anlamı

- Bazı mevcut özet kaynakları sunucuda ilk N kayıtla sınırlıdır (şube 48, norm 20, kota 16, maliyet 12, departman 6, kariyer/takvim/ödeme 8). Bu kaynaklarda editörde ve kartta kalıcı kapsam açıklaması gösterilir; KPI/özet ara toplamdır, genel toplam değildir.
- KPI ve çoklu özet, etiket filtresinden geçen tüm satırları kapsar. Görsel kayıt sınırı toplamı kesmez.
- Eğilim ve yüzde metrikleri toplanmaz; eğilimde tarih bakımından en son dönem, yüzdelerde mevcut sıralamadaki son satır gösterilir. Yüzdeler için ağırlıklı birleşik oran hesaplanmaz.
- Eksik veya yetki nedeniyle maskelenmiş değer sıfır olarak gösterilmez. Para mevcut sonuçlardan tam sayı kuruşla toplanır; grafik ekseni ve gösterim TL'ye çevrilir. Bordro hesabı değişmez.
- KPI, hedef ve pay grafiği tek metrik kullanır. Çizgi/çubuk grafiği aynı birimdeki metrikleri birlikte gösterir. Negatif değerler pasta/halka grafiğinde çizilmez.
- Hedef para metriğinde kuruş olarak girilir. Isı haritası mutlak değere göre yoğunluk verir; işaret sayıda korunur.

## Boyut ve kayıt

Masaüstü ızgarası 24 sütundur. Yükseklik satırı 25 px, boşluğu 12 px olduğundan `h` adımlı kart `37 × h − 12` px'dir. Özel kartlar 2–24 sütun ve 3–40 yükseklik adımına ayarlanır. Dar ekranda kartlar okunabilir genişlikte alt alta/iki sütunda akar; yoğun içerik kaydırılır.

Eski kayıtların genişliği ve yatay konumu 2, yüksekliği ve düşey konumu 4 ölçeğinde çevrilir; `ayar.izgaraSurumu = 2` tekrar dönüşümü önler. Hazır profiller aynı oranda uyarlanır. Yayımlanmış göçlere dokunulmaz.

Tasarım `AnaWidgetOgesi.ayar.tasarim` içinde, mevcut kullanıcı düzeni ve kişisel tuval kayıtlarıyla saklanır. Kişisel kütüphane `kullanici_widget_tasarimi` tablosundadır (göç 0102). Mevcut 60 kart/64 KB düzen sınırı geçerlidir. Sunucu ortak şemayla kaynak, metrik, sekme ve boyutları doğrular. Veri mevcut `ozet:ana` ve `ozet:widgetVeri` kanallarından gelir; kaynak ve alan izinleri ile firma kapsamı sunucuda korunur. Serbest SQL/JavaScript ve HTML çalıştırılmaz; not düz metindir.

## Sonraki kapsam

Şelale/katkı grafiği, dağılım/baloncuk grafiği, aylık takvim, başka kartları seçimle süzme, kayıtlı Veri Modeli sorgularını bağlama ve kullanıcı tanımlı eksen/gruplama bu sürümde yoktur. Mevcut özel işlevli hazır widget'lar korunur.


## Kütüphaneden ve tüm tuvallere eklenen kullanımlardan tamamen silme

**Widget Kütüphanesi > Widget’larım > Tamamen sil** veya kayıtlı widget editöründeki **Tamamen sil**, geri alınamayan işlemi ayrı bir onay penceresinde gösterir. Yüklü düzenlerdeki tuval/kart sayısı belirtilir. Onayda sunucu, hesabın bütün kişisel tuval kayıtlarını ve aktif düzenini tarayarak ortak tasarım kimliğine bağlı tüm kartları tek işlemde siler; diğer sekmelerden eklenmiş kullanımlar da kapsanır. Kütüphanedeki tasarım içeriği ve boyutları temizlenir. İşlem başarısızsa tüm değişiklikler geri alınır.

`ozet:widgetTamamenSil` kanalı oturum sahibinin kimliğiyle çalışır; başka kullanıcı kimliği kabul etmez. Serbest SQL okuma rolü kütüphane tablosuna erişemez. Eski sekmelerin silinen tasarımı yeniden kaydetmesini engellemek için yalnız kullanıcı/tasarım kimliği ve silinmiş durumu saklanır; tasarım içeriği saklanmaz. Denetim izine başlık/not/içerik yerine kimlik ve içerik özeti yazılır.

Kütüphane tasarımı yalnız editörden açık bir tasarım kaydı gönderildiğinde güncellenir. Normal konum/boyut kaydı, başka tuvaldeki eski gömülü tasarımı kütüphanenin üzerine yazmaz; okunurken bağlı kartların içeriği güncel kütüphane tasarımından çözülür. Her kartın yerleşim boyutları korunur.

Yerleşim kimliği (`oid`) her eklemede farklıdır. `ayar.tasarimId` aynı tasarımın bütün kullanımlarını bağlar; eski kartlarda `oid` ortak tasarım kimliği olarak kullanılır. Eski editörün kimliği düşürerek bilinmeyen bir kullanım kimliğiyle tasarım oluşturması 409 ile reddedilir; kullanıcıdan güncel editör için sayfayı yenilemesi istenir. Göç, mevcut özel kartları kütüphaneye kopyalar; eski düzen ve tuval içeriklerini değiştirmez. **Kopya olarak ekle** bağımsız tasarım kimliği oluşturur; özgün widget silindiğinde bu bağımsız tasarım korunur. Hazır şablonlar ve başka kullanıcıların tasarımları silinmez.

Kütüphane 0102 göçüyle, ek biçim ve sekme sayısı kontrolleri ayrı 0103 göçüyle eklenmiştir; uygulanmış göçlerin özetleri korunur. Sunuculu web arayüzü bu kütüphaneyi destekler; eski çevrimdışı masaüstü katmanı tam silme için web arayüzüne yönlendiren açık hata döndürür.
