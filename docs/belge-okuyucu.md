# Belge Okuyucu

Excel, CSV, PDF ve taranmış belgeleri **kullanıcının tanımladığı şablonla** okur. Yapay zekâ kullanılmaz; dosya sunucudan çıkmaz. Onaylanmadan hiçbir kayıt yapılmaz. Yalnız sunucu (web) sürümünde çalışır.

## Akış
1. **Belge gelir:** ekrandan yüklenir, bir ekrandaki **Dosyadan al** düğmesiyle (bilgisayardan ya da bağlı veri kaynağından) seçilir ya da Veri Kaynakları'nda hedefi "Belge Okuyucu" olan klasöre veya Synology NAS (QuickConnect dahil) klasörüne düşer.
2. **Okunur:** Excel (xlsx, xlsm, xls) `python-calamine`, CSV/TXT doğrudan, metinli PDF `pypdfium2`, metinsiz PDF ve PNG/JPG sunucudaki `tesseract.js` (Türkçe dil dosyası npm paketidir, ayrıca program kurulmaz).
3. **Şablon aranır:** başlıkları (tablo) ya da tanıtan yazısı (form) tutan açık şablon uygulanır. Hiçbiri ya da birden çoğu tutarsa **tahmin edilmez**, belge "Elle bakılacak" sekmesine düşer.
4. **Denetlenir:** TC sağlaması, tarih, tutar, kişi eşleşmesi (TC, yoksa sicil), belgedeki ad ile kayıttaki ad.
5. **Önizlenir ve onaylanır:** hatalı satır seçilemez. Adı tutmayan, OCR'da net okunamayan, PDF'te sütunu kesin olmayan ya da belgede başka değeri de bulunan satır seçilmeden gelir ("gözle bakın"). Onay, ekranda görülen sonucun izini taşır: siz bakarken şablon ya da kayıtlar değiştiyse onay reddedilir ve satırlar yenilenir.

## Şablon
Bir kez tanımlanır, aynı düzendeki sonraki belgeler kendiliğinden okunur. Alan kuralları: tabloda **sütun** (başlık adıyla bulunur, sütunun yeri değişebilir), formda **yazının yanındaki** ya da **altındaki** değer, ikisinde de **hep aynı değer**. Şablon değişince bekleyen belgeler yeniden denenir. Şablonlarda kişisel veri tutulmamalıdır.

Şablon adları kırpılmış, Unicode NFC ve Türkçe büyük/küçük harf eşitliğiyle tekildir: `İzin` / `izin`, `ISLAK` / `ıslak` aynı ad sayılır. Göç 0104 bu kuralı `locale=C` kurulumlarında da yeni bir UNIQUE indeksle zorlar; yayımlanmış 0088 indeksi ve kayıtlar değiştirilmez. Önceden bu kurala göre çift ad oluşmuşsa yeni indeks kurulamaz; şablonlar otomatik silinmez veya yeniden adlandırılmaz, kullanıcı adları ayrıştırmalıdır.

## Hedefler
| Yol | Hedefler | Onaylayınca |
|---|---|---|
| Doğrudan kayıt | izin, avans, puantaj, bordro kalemi, icra, kişi, personel, şube, lokasyon | Excel Aktarım'ın (`ice:*`) aynı denetim ve yazma kuralları çalışır: yedek, kilitli ay, denetim izi |
| İlgili ekrana verilir | PDKS, satış, prim kişisel kota, Multinet kart | Satırlar o ekranın beklediği Excel'e çevrilir; kayıt orada onaylanır. Prim kotasında hangi aya alınacağı sorulur. Multinet kartları firma firma verilir. Belge listede "Ekrana verildi" görünür |
| Özlük | özlük belgesi | Dosyanın kendisi, içinde yazan kişinin özlüğüne eklenir. Belgede iki farklı TC varsa okunmaz, "Elle bakılacak"a düşer |

**Dosyadan al** düğmesi: Puantaj, İzin, Avans, Hukuk İşleri, Özlük dosyası, Satış Geçmişi, Multinet kartları; Prim'de adı "Belgeden kota al".

## Yetki ve kişisel veri
- `belgeoku.oku` liste, `belgeoku.yaz` yükleme ve onay, `belgeoku.sablon` şablon tanımlama. İçerik için ayrıca `alan.tc` ve `alan.ucret`; kayıt için hedefin kendi yazma izni gerekir. Şablonu belli belgede alanın kendi görme izni de aranır (izin → `izin.oku`, icra → `alan.icra`, özlük → `personel.oku`, IBAN, sağlık, iletişim, doğum, aile, not alanları → ilgili `alan.*`).
- Klasörün firması varsa belgeyi o firmanın yetkilileri görür. Firması olmayan belgeyi yalnız yükleyen ve tüm firmalara yetkili kullanıcılar görür.
- `belge_gelen` içeriği Database ekranının okuma rolüne kapalıdır. Biten ya da yok sayılan belgenin dosyası 30 gün sonra silinir (günde bir denetlenir), satırı kalır.
- Otomasyona yalnız izinli alanlar verilir (sicil, ad, yer, tarih, dönem, tutar, saat gibi); TC, IBAN, kart no, iletişim, sağlık, aile, doğum bilgisi ve serbest yazılar verilmez. Dosya adındaki uzun rakamlar gizlenir.
- **AÇIK:** şablonu olmayan belgenin ne içerdiği bilinmez; sağlık ya da icra belgesi olabilir. Şimdilik TC ve ücret görme izni olan görür.
- Onaylanmayan ve okunamayan belge **90 gün** sonra kendiliğinden kapanır, dosyası silinir, listede kaydı kalır; denetim izine yazılır (Metin, 30 Aralık 2026; yasal bir süreye dayanmaz). Yeniden açılan belgede süre baştan başlar.
- **AÇIK:** silinen dosya, daha önce alınmış yedeklerin içinde o yedek silinene kadar durur (Drive'daki eski yedekler dahil). Belge dosyaları yedeği büyütür ve doğrudan kayıt onayı tam yedek aldığı için onayı yavaşlatır. Dosyalar yedeğe girsin mi, Metin'in kararı bekleniyor; şimdilik girer.
- Okunamayan klasör belgesi klasöre yeniden konursa baştan okunur.

## Otomasyon
Tetikleyici **Belge okundu** (AI > Bağlantılar'ın "Klasöre dosya geldi" olayından ayrıdır: o yalnız dosyanın geldiğini bildirir, içini okumaz), veri adımı **Belgeyi oku** (yalnız okur ve denetler). Hazır akış: "Klasöre belge gelince haber ver".

## Sınırlar
- Dosya 25 MB, 60 sayfa, OCR için 20 sayfa, 20.000 satır.
- İki satıra bölünmüş sütun başlığı ve alt satıra taşan hücre birleştirilmez. PDF ve resimdeki tabloda başlıklar tek satırda olmalıdır.
- Excel'de şablonun başlıkları birden çok sayfada varsa ilk sayfa alınır, öbürleri ekranda uyarıyla bildirilir (**AÇIK:** hepsi mi alınsın). Gizli sayfa okunmaz.
- CSV'de başlıktan çok sütunlu satır ya da kapanmamış tırnak varsa dosya okunmaz, satır numarası söylenir.
- OCR eğik, soluk ya da el yazısı belgede yanılır; ekranda her zaman uyarı gösterilir.
- Word ve şifreli dosya okunmaz.

## Kod
| Parça | Yer |
|---|---|
| Kurallar (saf): hedefler, şablon uygulama, tipler | `packages/db/src/belge-okuyucu.ts` |
| Dosyadan metin ve tablo | `python/isci/belge_oku.py` |
| OCR, gelen belge, klasör | `apps/server/src/belge-oku/` |
| Kanallar (`belgeoku:*`) | `apps/server/src/rpc/belge-oku.ts` |
| Ekran | `apps/desktop/src/renderer/src/sayfalar/BelgeOkuyucu.tsx`, `belge-oku/`, `components/DosyadanAl.tsx` |
| Tablolar | göç 0088: `belge_okuma_sablonu`, `belge_gelen` |

Yeni hedef: `belge-okuyucu.ts` içine tanım; Excel Aktarım türleri kendiliğinden hedef olur.
