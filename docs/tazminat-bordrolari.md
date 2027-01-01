# Tazminat, arabulucu ve ödeme mutabakatı

Personel > İşten çıkış ekranındaki yeni kıdem/ihbar hesabı **öneridir**. Çıkış tarihi, nedeni ve izin ücreti kaydedilir; ana tazminat çalışması Bordro > Tazminat bölümündedir. Fiilî çıkış yapılmadan planlanan çıkış tarihiyle de taslak hazırlanır; taslak personel kartını değiştirmez.

## Ekran

- **Tazminat Hesabı:** personel, hesap tarihi, kıdem başlangıcı, çıkış nedeni, kıdem/ihbar hakkı ve ihbar günü düzenlenir. Ücret bileşenleri, 12 aylık teşvik dökümü, kıdem tavanı, hizmet süresi, brütler, GV matrahı/dilimleri, istisna, damga ve netler gösterilir.
- **Tazminat Bordroları:** kaydedilen çalışmalar firma ve dönemle listelenir. Taslak/Kesinleşen filtresi ve kayıt açma vardır. Excel/PDF her firma için ayrı üretilir; taslaklar belirtilir.
- **Kesin tahakkuk dökümü:** kesinleşen bağımsız kayıtlar ve önceki sürümün eski tahakkukları. Taslak ödeme/tahakkuk üretmez.
- **Tazminat Yükü:** mevcut tahmini karşılık raporudur; tekil kaydedilen bordro değildir.

Aynı kişi/ay için bir bağımsız çalışma tutulur; yeni senaryo için o kayıt düzenlenir. Sürüm kontrolü eşzamanlı değişikliğin üzerine yazılmasını önler. Hesap sekmesi değiştirildiğinde kaydedilmemiş form korunur; personel/Yeni hesap geçişinde kullanıcı uyarılır. Çalışmanın firma bağlamı formda açıkça gösterilir.

## Giydirilmiş ücret önerisi

Kullanıcının şirket kuralı: **Aylık brüt ücret + aylık yemek + uygun teşvik aylarının brüt ortalaması.**

- Teşvik yalnız Operasyon Tipi > Mağaza Operasyonu (`OPERASYON/MAGAZA_OP`) üyeliğindeki personelde eklenir.
- Brüt teşvik **1.000 TL üzerinde** olmalıdır; tam 1.000 TL dahil değildir. Dahil işareti kaldırılan ay da dışarıda kalır.
- Uygun brütlerin toplamı yalnız uygun ay sayısına bölünür. Sekiz uygun ayda bölen sekizdir. Uygun ay yoksa ortalama sıfırdır.
- Başlangıç önceki tamamlanmış 12 aydır; “Hesap ayını dahil et” ile aralık bir ay ileri kayar.
- Brüt teşvik kayıtlı bordronun `TEŞVİK PRİMİ` kaleminden gelir; aynı ayın istihdam satırları birlikte değerlendirilir. Kaynak ve düzeltilmiş brüt ayrı görünür.
- Aylık brüt/yemek önerileri ile ayların tutarları ve dahil işaretleri değiştirilebilir. “Kaynak önerilerini yenile” elle yapılan değişiklikleri geri alır.
- Yemek bulunmazsa uyarılır; diğer tekrarlanan yan haklar kendiliğinden giydirilmiş ücrete eklenmez.

Hesap `packages/motor` içindedir; ortalamanın Python referansı `python/bordro/cikis.py` içindedir. Yasal tavan, oran, dilim, ihbar vergilendirme sırası ve mevcut istisna davranışı değişmemiştir. Tanımsız kıdem tavanında motor durur; önceki yılın tavanı kullanılmaz. Mevcut asgari istisna davranışının hukuki teyit notu `bordro-kurallari.md` içinde korunur.

## Durum ve düzeltme

**Taslak → Kesinleşen → Taslak** geçişleri denetim izine yazılır. Kesin kayıt doğrudan değiştirilemez; önce taslağa alınır. Kilitli ücret bordrosuna dokunan değişiklik reddedilir.

Kesinleşmede ücret ve ihbar vergi hesabının kaynak imzası saklanır. Kaynak değişirse farklı net sessizce kullanılmaz; kullanıcı tazminatı yeniden taslağa alıp kontrol ederek kesinleştirir. Yeniden girişte koruma önceki çalışma döneminin çıkış tarihiyle eşlenir.

Eski tahakkukun yerine ilk taslak açılması ve kesin kaydın taslağa alınması, ödenmemiş doğrudan tazminat planlarını aynı işlemde iptal eder ve kayıtlı bordro sonucunu yeniler. Ödeme varsa hareket düzeltilmeden tahakkuk değişmez. Arabulucu anlaşmasına alınmış tazminat, gerçekleşmiş ödeme yoksa doğrudan taslağa alınabilir veya silinebilir: bağlı anlaşma GÖRÜŞME durumuna döner ve ödenmemiş planlar aynı işlemde iptal edilir. Gerçekleşmiş arabulucu/tazminat ödemesinde değişiklik ve silme reddedilir. Bordro kilidi ayrıca korunur; kilitli ayda önce bordro kilidi açılır.

Eski çıkış kayıtları kullanıcı tarafından kesinleştirilmiş kabul edilmez; Tahakkuk dökümünde “Eski kayıt · onay bekliyor” olarak görünür. Bu tarihsel tutarlar uyumluluk için mevcut tahakkuk kaynaklarında kalır; yeni kesinleştirme yapılmış anlamına gelmez. Satırdaki Düzenle, eski kaydı kullanıcı onayıyla bağımsız taslağa çevirir ve o kaydın etkin tazminat tahakkukunu kaldırır. Giydirilmiş brüt başlangıçta aylık brüt alanına, yemek sıfır ve teşvikler dışarıda olacak şekilde taşınır; açıklamada bileşenlerin ayrıştırılması istenir.

Hesap ekranındaki Sil, bağımsız tazminat kaydını kaldırır; personelin çıkışını ve izin ücretini korur. Eski kayıttan dönüştürülmüş tazminat silinince önceki tahakkuk yeniden doğmaz. Çıkış/arşiv kaydının öneri işareti ve tüm silme/bağlantı değişiklikleri denetim izine yazılır. Kesinleştirme vergi, arabulucu ve ödeme planına kaynak oluşturur; gerçekleşmiş ödeme anlamına gelmez.

## Arabulucu ve dönem

Hakedişler ücret veya kesin tazminat bordrosundan gelir. Ek hakediş önce ilgili bordroya işlenir. Ücret neti ve kıdem/ihbar, anlaşma kesinleşirken kaynaklarıyla karşılaştırılır. Önceden ödenmiş maaş kişiyle eşlenmiş Finans hareketlerinden mahsup önerisi olarak alınır; tekrar ödenmez.

Taksitler toplam net anlaşma tutarına göre hazırlanır; her takside kıdem/ihbar/maaş dağılımı istenmez. Taksit toplamı net anlaşma tutarına eşit olmalıdır.

Kaynak dönem imza ve ödeme tarihinden bağımsızdır. Aralık bordrosunun ocakta imzalanıp şubatta ödenen anlaşması Aralık mutabakatına bağlı kalır. Arabulucu bağlantıları kişi **ve dönemle** süzülür; başka ayın anlaşması bu ayın tazminatını bastırmaz.

## Maaş listesi ve gerçekleşen ödeme

Yeni ayın maaş listesi ödeme sütunu olmadan da hesaplanabilir ücret bordrosundan görünür. Dönem maaş blokesi sütun eklenmeden konulabilir. Arabulucuya alınan kişinin net ücret hakedişi sıfırlanmaz; normal sütunlardan ödemeye çıkmaz.

Net tazminat, ek mahsup, gerçekleşen ödeme ve tahakkuk/ödeme farkı ayrı sütunlardır. Planlanan sütun tutarı gerçekleşmiş ödeme değildir. Ay içinde henüz ödeme yoksa fark görülmesi beklenir.

**Ücret bordrosu neti + kesin tazminat neti − ek mahsuplar − gerçekleşen maaş/tazminat/arabulucu ödemeleri = kalan fark.**

Bordroda düşülmüş kesinti tekrar mahsup edilmez. Önceki maaş ödemesi hem gerçekleşende hem mahsupta ikinci kez düşülmez. Arabulucu taksitleri kaynak döneminin toplam hesabını kapatır.

Finans hareketinde **Finans Talimatı / İK Maaş Hesabı** seçilir. Kısmi toplu maaş ödemesinde kişi tutarları girilir; toplam hareket tutarına eşit olmalı ve kişinin kalanını aşmamalıdır. Tam ödeme kalan kişilere eşlenebilir. Hareket silinince kişi eşlemeleri de geri alınır; denetim izi kalır.

Eski sürümden kalan kişiye eşlenmemiş kısmi toplu maaş hareketi oransal tahmin edilmez; Finans'ta kontrol edilip kişi eşlemesiyle yeniden kaydedilmelidir. Dekont numarası ve ödeme kanalı hareketlerde izlenir; Belge Okuyucu'nun mevcut belge yükleme akışı korunur.

## Teknik sınır

Göç `0106_tazminat_bordrosu.sql` yalnız ekler. İlk uygulanmış içeriği korunur; kişi/ay tekillik indeksi `0107_tazminat_kisi_ay_tekilligi.sql` ile eklenir. Eski çıkış kayıtları veri güncellemesiyle dönüştürülmez. Yeni tablolar: `tazminat_bordrosu`, `finans_maas_esleme`, `maas_donem_bloke`. Para tam sayı kuruştur; trigger'a iş kuralı eklenmez.

106 sağlama uyuşmazlığı düzeltmesinde özgün dosyanın sağlama değeri uygulanmış kayıtla birebir eşleştirildi. `sema_surumu` kaydı değiştirilmedi; yalnız 107 uygulandı. Önce/sonra ilgili tabloların kayıt sayıları eşit kaldı ve ikinci göç çalıştırması değişiklik yapmadan tamamlandı. Geçici kümedeki ek test, dolu tabloda 106 sağlama kaydının ve kayıt içeriğinin korunduğunu, 107'nin tekrar çalışabilirliğini ve ay tekilliğini doğrular.

## Geliştirme doğrulaması

Tip kontrolü, arayüz derlemesi ve 20 sentetik Python/TS eşitlik vakası geçti. Geçici PostgreSQL kümesindeki bağımsız tazminat senaryoları (7 test) ve finans senaryoları (6 test) geçti. Taslak/kesinleşme, uygun ay sayısı, kaynak dönemi, toplam taksit, kısmi maaş eşlemesi, ödenmiş bağlantı koruması ve yeniden işe giriş kapsandı. Genel testlerdeki başarısızlıklar düzeltilerek ilgili testler yeniden çalıştırıldı; son yetki sızıntısı denetimi de geçti. Python altın veri kümesi bulunmadığından altın karşılaştırması atlandı; sentetik eşitlik bunun yerine geçmiş sayılmaz.

Son çıkış önerisi gösterim düzeltmesinden sonraki ek PostgreSQL tekrarı tamamlandı: tazminat ve finans dosyalarının 13 testi geçti. Son tip kontrolü de geçti. Şirket veritabanına bağlanılmadı.

Kanallar istemci sözleşmesi, sunucu ve izin kaydında birlikte tanımlıdır. Eski SQLite masaüstü yeni bağımsız kayıt kanallarını desteklemez; etkin uygulama web + Node + PostgreSQL'dir. Şirket sunucusuna göç veya dağıtım geliştirme doğrulamasının parçası değildir. Sürüm geçişinden önce yedek alınır; eski sürüme dönüşte yeni tablolar silinmez.
