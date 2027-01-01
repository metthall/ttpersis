# Bordro hesap kuralları

Bu belge motorun **bugünkü** kurallarını anlatır. Kural değişikliği yalnız kullanıcı isteğiyle yapılır. Sıra: önce Python referansı (`python/bordro`) ve `test_golden`, sonra TS (`packages/motor`), sonra eşitlik fikstürünü yeniden üret, eşitlik testi geçmeli. Her yeni kuralda önce `python/tools/geri_test.py` ile Excel'e karşı oran ölçülür ve `test_golden.py`'ye eşik eklenir.
Zirve Müşavir yalnız **hesap davranışı** için referanstır. Hesap dışındaki Zirve ekranları kopyalanmaz.

## Temel
- **Net → brüt:** Zirve gibi çalışır. Tüm tahakkuklar NET girilir; hedef net önce kuruşlanır. Brüt, aylık toplam net fonksiyonunun tersi (bisection) ile bulunur. Ters çözüm de nihai bordro gibi SGK, işsizlik, GV, asgari GV istisnası ve damganın kuruşlanmış tutarlarını kullanır. Son adayın iki yanındaki 10 kuruş taranır; nete en yakın aday, eşitlikte küçük brüt seçilir. Kuruş basamaklarının yerel geri adımları nedeniyle yalnız sürekli eksende bulunan ilk brüt yeterli değildir. Bu davranış Metin'in açık isteğiyle Zirve uyumu için uygulanmıştır; oran, dilim, tavan ve ödeme sırası değişmez.
- Net = brüt toplam − işçi SGK − işsizlik − gelir vergisi + asgari GV istisnası − damga − sair kesintiler.
- **GV matrahı** = brüt − SGK − işsizlik − vergi indirimi. GV **kümülatif** matrah üzerinden **dilim geçişli** hesaplanır.
- Para tam sayı kuruş; `decimal.js`, `ROUND_HALF_UP`, 0,01. Float yok.
- **Damga:** kalem bazında hesaplanmaz. `max(r2(damga bazının toplamı × oran) − r2(asgari brüt × oran), 0)` uygulanır; toplamın vergisi ve asgari istisnası ayrı kuruşlanır, sonra çıkarılır. Aynı yöntem ters çözümde de kullanılır. Sonuç kuruşlanmış Decimal'dır.

## 2026 parametreleri
| | |
|---|---|
| GV dilimleri | 190.000 (%15), 400.000 (%20), 1.500.000 (%27), 5.300.000 (%35), üstü %40 |
| Asgari brüt | 33.030 |
| Asgari net matrah | 28.075,50 |
| SGK tavanı | 297.270 (günlük = /30 × prim günü) |
| Damga | 0,00759 |
| İşçi SGK / işsizlik | %14 / %1 (EMEKLİ işçi %7,5, işsizlik yok) |
| İşveren SGK | %21,75 (EMEKLİ %24,75; 2025'te %20,75) + işveren işsizlik %2 |
| İşveren SGK istisnası | şube bazlı (2026: %2 veya %5) |

2025 dilimleri: 158.000 / 330.000 / 1.200.000 / 4.300.000 (329 Seri No.lu GVGT). 2027 seti 01.01.2027 itibarıyla eklendi; ayrıntı: [2027 yasal parametreleri](parametreler-2027.md).

## Kurallar
- **Asgari GV istisnası** = min(vergi(A.Ü. devir matrahı, 28.075,50), GV). Ayrı kümülatif A.Ü. matrahı tutulur.
- **SGK matrahı** = min(SGK'lı brüt, 297.270 × prim günü / 30).
- **Eksik gün:** Aylık brüt = solve_brut(Ücret × PrimGünü / 30). "Tam brüt × gün/30" yanlıştır.
- **Fazla mesai (net):** Ücret/225 × saat × 1,5 (1. mesai) ve × 1,0 (2. mesai). 225 = 30 × 7,5.
- **Çok kalemli brütleştirme sırası:** maaş → F.Mesai1 → F.Mesai2 → diğer ödemeler **sütun sırasıyla**. Her kalem ay toplamı üzerinden brütleştirilir; ters sıra ~%80 hata verir. Kalem sırası `ODEME_SIRASI` içindedir (FAZLA MESAİ, EK ÖDEME'den sonra).
- **Engellilik indirimi (Zirve uyumu, Metin'in açık isteği):** brütleştirmede vergi indirimi yok sayılır, yalnız nihai GV matrahında uygulanır. Asgari ücret istisnası açıksa otomatik derece indirimi `min(derecenin aylık tutarı, max(indirim öncesi GV matrahı − dönemin tam aylık asgari GV matrahı, 0))` olur. Eksik günde taban günle oranlanmaz. Asgari istisna kapalıysa taban 0'dır; indirim mevcut matrahla sınırlanır. Çalışanın kendisi veya bakmakla yükümlü olduğu engelli yakını için aynı derece tutarı kullanılır; NORMAL grubunda da indirim uygulanır. Bu vergi hakkı tek başına engelli istihdamı/14857 teşviki hakkı doğurmaz. TS'de kaynak bordrodan açıkça verilen `vergiIndirimiTutari` korunur; otomatik derece sınırı bu kaynak tutarı yeniden yorumlamaz.
  - Örnek (kurgusal): Aralık 2026, brüt 42.000 TL, NORMAL grup, 1. derece; indirim öncesi matrah 35.700 TL olduğunda indirim 7.624,50 TL, kalan matrah 28.075,50 TL'dir. Önceki GV devri 750.000 TL ve A.Ü. devri 308.830,50 TL ise net 33.666,63 TL'dir. Prim, damga ve yuvarlama kuralları değiştirilmez.
  - **AÇIK (mevzuat yorumu):** bu sınır kullanıcı tarafından Zirve uyumu için seçilmiştir; tartışmasız mevzuat hükmü olarak sunulmaz. [İSMMMO 18.10.2023 cevabı](https://form.ismmmo.org.tr/danismasorucevap.asp?soruID=153794) asgari ücret indiriminden kalan matrahı esas alır. [319 Seri No.lu Tebliğ m6(1)](https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatNo=39311&MevzuatTertip=5&MevzuatTur=9) indirim → vergi → istisna sırasını anlatır; tabanın yorumu ve ay içi çok satırda sınırın paylaşımı mali müşavirle ayrıca doğrulanmalıdır. Motor mevcut satır bazında tam aylık taban uygular; yeni bir ay içi paylaşım kuralı getirilmez.
  - Kurgusal doğrulama: `python/tests/test_engelli_siniri.py` ve `packages/motor/test/engelli-siniri.test.ts`; Python'dan `python/tools/engelli_fikstur.py` ile üretilen 216 vakada bütün sonuç alanları TS ile karşılaştırılır. Üç derece, NORMAL/ENGELLİ/EMEKLİ, net/brüt, sıfır/kısmi/tam gün, asgari istisna açık/kapalı, dilim geçişi, ek ödeme ve matrah indirimi kapsanır.
- **Ödeme bayrakları:** ödeme tanımında SGK'lı, GV'li, damgalı, net/brüt bayrakları vardır; motor ay toplamını X (toplam), S (SGK'lı), Gh (GV dışı), Dh (damga dışı) olarak izler. Kesinti tanımı SGK/GV/damga matrahından düşebilir (`*_matrah_indirimi`).
- **Kasa Tazminatı** varsayılan SGK'sız; Huzur Hakkı SGK'sız varsayımı 9/10 tuttu (SGK'lı 4/10).
- **Devir:** sonraki ay GV devri = devir + GV matrahı; A.Ü. devri = A.Ü. devri + asgari GV matrahı; Ocak'ta 0. Aynı yıl önceki satır yoksa kart/aktarım devri kullanılır. İkinci satır (ay içi çıkış-giriş) devri dönemin işe giriş devridir.
- **SGK tavan aşımı devri:** kaynak dönemli bakiye; GV devri değildir; son iki ayın bakiyesi toplanmaz.
  - Net ücretin brütleştirilmesinde kullanılabilir SGK devri de prim matrahına katılır. İlk net kalem devirden doğan prim yükünü karşılar; devir silinerek net eşitlenmez. Nihai bordronun mevcut kuruş yuvarlamaları ters çözümde de kullanılır. Tavan kapasitesi ve kaynak ay sırası nihai brüte göre korunur; brüt ücret değişmez.
  - Kurgusal SGK devir eşitliği: `python/tools/sgk_devir_fikstur.py` ile 72 vaka üretilir; `packages/motor/test/sgk-devir-net.test.ts` bütün sonuç alanlarını Python ile karşılaştırır. Altın veri eksikse bu kontrol altın kümenin yerine geçmiş sayılmaz.
  - Kuruş eşitliği: `python/tools/kurus_fikstur.py` 720 kişisel veri içermeyen vaka üretir; 2025/2026, yıl başı/dilim geçişi/yıl sonu, normal/emekli/engelli/GV'siz gruplar, sıfır/kısmi/tam gün, NET/BRÜT, SGK devri ve SGK'lı/SGK'sız ek ödemelerde bütün Python/TS sonuç alanları karşılaştırılır. Engelli 216 ve SGK devir 72 fikstürü de yeni motorla yeniden üretildi.
- **İşveren SGK istisnası (teşvik):** kanun no 14857 = asgari brüt × gün/30 × işveren oranı + aşan matraha şube oranı; 06111/04447 tamamı; 05746 yarısı (AÇIK); grup S/Ç istisnasız. 14857 tahakkuk kontrolünde SGK fişindeki 5510 ve 4857 indirimleri **ayrı yuvarlanır**.
- **Gruplar:** NORMAL; EMEKLİ (işçi %7,5, işveren %24,75); KAPICI (GV/damga yok); ÇIRAK (matrah asgari×%50, işveren 0,04, GV yok); YÖNETİM (SGK yok). KAPICI/ÇIRAK/YÖNETİM oranları AÇIK.
- **Kısmi istisna:** yemek/yol/çocuk/aile/sağlık limitleri BRÜT üzerinden, `istisna_limiti`; iş günü varsayılanı, `puantaj.istisnaGunu`.
- **BES:** `floor(SGK matrahı × oran/100)` tam TL, oran ≥ %3; TUTAR modunda max(tutar, %3). Zorunlu: emekli değil ve 45 yaş altı.
- **İcra/nafaka:** nafaka önce, haciz sıralı 1/4 tam TL, kalan borç girdiden.
- **Prim günü:** tam ay 30; ay içi giriş/çıkışta fiilî gün; eksik gün varsa min(30, fiilî gün − eksik).
- **İşten çıkış:** kıdem (tavan çıkış tarihinden, yalnız damga), ihbar (14/28/42/56 gün; brüt/30 × gün; SGK'sız, GV+damga), kullanılmayan izin (aylık/30 × gün).
  - **Yeni akış:** işten çıkıştaki tazminat tutarı öneridir; kaydedilmesi tek başına tazminat tahakkuku oluşturmaz. Bağımsız Tazminat Bordrosu, planlanan çıkış için de hazırlanabilir. Taslak hesap kesinleştirilince kaynak ayın bordrosuna ve ödeme akışına katılır; yeniden taslağa alınması bağlantı ve ödeme kontrollerine tabidir. Önceki kesin çıkış kayıtları korunur. Ayrıntı: [Tazminat bordroları](tazminat-bordrolari.md).
  - Giydirilmiş ücret önerisi = aylık brüt + yemek + satış operasyon grubunda son 12 aydaki **1.000 TL üzerindeki** seçili brüt teşviklerin ortalaması. Bölen yalnız uygun ay sayısıdır; uygun ay yoksa ortalama sıfırdır. Aylar, dahil etme seçimi ve önerilen tutarlar hesap ekranında düzenlenebilir. Python/TS eşitliği 20 sentetik vakayla sınanır.
  - **Kıdem ve ihbar Tazminat Bordrosu'na, izin ücreti çıkış ayının ücret bordrosuna girer** (Metin, 30 Aralık 2026). Çok istisna durumda ihbar ücret bordrosuna yazılabilir: çıkış kaydındaki istisna kutusu (`cikis_kaydi.ihbar_bordroya_yaz`), varsayılan kapalı. Bu karardan önceki kayıtlar açık kalır; pencerede kutu kaldırılıp kaydedilince ihbar Tazminat Bordrosu'na geçer.
  - İhbarın vergisi = ay ihbarla hesaplanınca çıkan vergi − ihbarsız vergi (`bordro-saf.ts` `tazminatEkle`). Yani toplam vergi, net ve sonraki aya devreden matrah, ihbar ücret bordrosunda olsaydı çıkacak olanla aynıdır. Sonuç bordro satırının `sonuc.tazminat` alanında saklanır ve ayla birlikte kilitlenir.
  - Muhtasar (MuhSGK) ikisini toplar; finansta net kıdem + net ihbar tek "TAZMİNAT" ödemesidir, vergisi vergi ödemesine katılır. Arabuluculuk anlaşmasına yalnız kaynak dönemin kesinleşmiş tazminatı ve ücret bordrosu aktarılır. Taksitler toplam net tutar üzerinden oluşturulur. Tahakkuk kaynağı anlaşma veya ödeme tarihine taşınmaz; muhasebe raporu kaynak dönemi esas alır. Çıkış geri alınır ya da ihbar ücret bordrosuna geçerse ödenmemiş tazminat planı kendiliğinden iptal edilir; ödenmiş bağlantılar düzeltilmeden tutar değiştirilemez. Yeniden işe girişte eski çıkışın tazminatı kendi ayında kalır.
  - Ücret bordrosunda çıkıştan gelen hücreyi boşaltmak ya da 0 yazmak tutarı siler (`cikisElle`); çıkışı geri almak kayıttan gelen tutarları kaldırır, elle yazılmış farklı tutar kalır.
  - **AÇIK (mali müşavir):** çıkış kodu varsayılanları ve Zirve karşılaştırması; kullanılmamış asgari ücret istisnasının ihbara da uygulanması; açık icra/nafaka dosyasında tazminattan kesinti (program uyarır, kesmez); ihbarın MuhSGK'da ücretle aynı satırda beyanı.
- **Puantajdan izin** (Metin, 30 Aralık 2026): R, Üİ, DZ günleri onaylanınca izin kaydı olur ve prim gününden düşer; yalnız kod yazan günler düşer, aradaki hafta tatili düşmez. Uzun doğum izni Üİ yazılır. Dİ (babalık), Cİ (cenaze) ve Eİ (evlilik) ücretlidir, mazeret izni olarak kaydedilir.
  - Yasal süre (4857 ek m.2): babalık 10 gün (7578 s. K. m.16, 01.05.2026'dan; öncesi 5), ölüm ve evlenme 3 gün. Aşan satır uyarılır, kendiliğinden işaretlenmez.
  - **AÇIK:** sürenin iş günü mü takvim günü mü olduğu (kod yazan günler sayılır); 01.05.2026 öncesi doğum.
- **Yıllık izin:** Pazar ve bayram hariç, Cumartesi dahil (AÇIK); dini bayramlar yalnız 2025–2026 tanımlı.

## Doğrulama durumu (altın küme: Zirve 2026, 7.126 satır)
| Ölçüt | Oran |
|---|---|
| Net kimliği, GV matrahı, GV, işçi SGK, işveren hissesi, işveren SGK istisnası | %100 |
| Asgari istisna / damga / SGK matrahı | %99,86 / %99,96 / %98,68 |
| Net→brüt tam ay / kısmi gün / engelli / günlük | %97,67 / %98,65 / %97,7 / %93,7 |
| FM net (1. / 2.) | %98,3 / %98,7 |
| Çok kalemli (6.391 satır), tüm kalemler ±1 TL | %96,9; uçtan uca net ±1 TL %98,0 |
| Tam yıl kişi-ay (7.157/7.157 eşleşti), ±1 TL | net %98,9, brüt %95,8, GV matrahı %96,1, GV %96,8 |

- Eşikler `python/tests/test_golden.py` içindedir. TS motoru Python ile geçmiş ölçümde 14.252 vakada kuruşu kuruşuna eşittir. SGK devri, 14857 ayrı yuvarlama, engellilik indirimi sınırı ve kuruş düzeltmelerinden sonra altın eşitlik fikstürü **yeniden üretilmelidir**; geçmiş ölçümler güncel motorun doğrulaması sayılmaz. `data/TZ2026.xlsx` bulunmadığından eski 7.126 satırlık altın kümenin oranları ve fikstürü yeniden üretilemedi; mevcut eşikler düşürülmedi. Ayrı verilen Aralık XLSX'i ile 119 fark satırı, kişisel veri yazmayan `python/tools/zirve_kurus_kontrol.py` üzerinden bellekte kontrol edildi: iki motorda 14 temel alan ve ek ödeme brütleri 119/119 eşittir. Bu odaklı kontrol 7.126 satırlık tarihsel altın kümenin yerine geçmez. Ayrıntı: `bordro-kurus-dogrulama.md`.
- Kalan sapmaların büyük kısmı Excel `Ücret` sütununun bayat olmasından (geçmiş ayda kişinin güncel ücreti görünür); motor o ayın ücretini net kimliğinden çözer.
- Kasım–Aralık 2025 verisi tutarsızdır (firma bazlı ayar), altın küme dışıdır.
- Altın veri (`data/TZ2026.xlsx`) ve fikstürler depoda yoktur; gerçek makinede çalıştırılır.

## AÇIK noktalar
1. ÇIRAK/YÖNETİM/KAPICI grup oranları, 5746 teşviki, kısmi istisna Temmuz tutarları.
2. Ödeme ayarlarının firma bazlı yapısı; 2025 engelli tutarları (9.900/5.700/2.400) sınanmadı.
3. Kıdem tavanı geçiş ayı (Kasım 2026 ayar ekranında 73.729,87); çıkış kodu varsayılanları; Zirve çıkış bordrosuyla karşılaştırma.
4. İşveren hesap kodu D/S/Ç anlamı (NORMAL/KAPICI=D, EMEKLİ=S, ÇIRAK/YÖNETİM=Ç).
5. BES / icra / nafaka kesinti sırası.
6. Kuruş yuvarlaması için verilen Aralık fark listesindeki 119 satır çözüldü (netle birlikte brüt/vergi/ödeme brütleri). Diğer dönemlerin tarihsel altın karşılaştırması ve brüt tahakkukta FM'nin brüt ücretten hesaplanması (kaynak veri yok) ayrıca doğrulanmalıdır.
7. Günlük ücretli ve EMEKLİ kısmi gün asgari istisna sapmaları.
8. **Eşzamanlı iki şube tek satır** (2 kişi, 24 kişi-ay): kullanıcı kararı bekliyor, değişmedi.
9. Beyanname: 013/015 ayrı satırları, A.Ü. damga istisnası, KAPICI 019.
