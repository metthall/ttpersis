# Modüller ve durum

Durum etiketleri: **TAMAM** · **SÜRÜYOR** · **ÖNİZLEME** (yalnız ekran) · **PLANLI** · **ARŞİVDE** (kod `arsiv/` altında). Tarihler ve ayrıntı `yol-haritasi.md` ve `arsiv/faz-notlari.md` içindedir.

## Sol menü
| Grup | Ekranlar |
|---|---|
| Bordro | Aylık Bordro, Primler, Satış Geçmişi, Ücretlendirme |
| Puantaj | Puantaj Tablosu, Mesai Hesabı, Eksik Gün Mutabakatı, Norm Kadro, PDKS İçe Aktar |
| Personel | Personel Listesi, Kişi Kartları, Organizasyon, İş Analizi, Kariyer ve Yedekleme, Taşeron Personel, İzin & Avans, Tanımlar |
| Yasal İşler | Beyannameler (e-Bildirge, MuhSGK), Hukuk İşleri |
| Ödemeler | Finans, Maaş Listesi, Tahakkuk & Kesintiler, Konsolide Maliyet, Mağaza Reel Maliyet |
| Yan Haklar | Multinet / Yemek, Yol & Yakıt, Özel Sağlık / TSS, Hediye & Destekler, Araç, GSM & Lojman, Maliyet & Mutabakat, Hak Kuralları |
| Ofis Araçları | Takvim, Belge Stüdyosu, Dokümanlar |
| AI | Agentlar, Skill'ler, Araçlar, Otomasyon, Modeller |
| Raporlar | Rapor Merkezi, Veri Modeli, Belgeler |
| Veri Aktarımı | Veri Kaynakları, SGK Raporlu Günler, Excel Aktarım, Zirve Aktarımı, Zirve Karşılaştırma |
| Yönetim | Kullanıcılar, API, Parametreler, Database, Ayarlar, Yardım |

Ayrıca Ana Sayfa, Firmalar ve Çalışma Alanları vardır.

## Durum özeti
| Modül | Durum | Not |
|---|---|---|
| Aylık bordro, çift bordro, çıktılar, ikinci ödeme | TAMAM | Net→brüt motor, dönem kilidi, PDF/Excel çıktı |
| Personel, Kişi Kartı, istihdam geçmişi | TAMAM | TC ile tekil Kişi Kartı; aynı kişi farklı SGK işyerinde eşzamanlı olabilir |
| İzin, avans, BES, işten çıkış | TAMAM | Kıdem/ihbar varsayılanları AÇIK |
| Puantaj, PDKS, istisna, kırpma onayı | TAMAM | PDKS Passgage Excel'inden; bordroya yazmaz |
| Mesai Hesabı | SÜRÜYOR | Önerir; bordroya onayla yazar, geri alınır |
| Beyannameler | SÜRÜYOR | e-Bildirge V2 XML, MuhSGK_22; Zirve karşılaştırması AÇIK |
| Finans, Maaş Listesi, Muhasebe, Hukuk Takibi | TAMAM | Çift sayım korumalı ödeme planı |
| Prim | SÜRÜYOR | Satış, kota, belge ortalaması, simülasyon; sonuç öneridir |
| Ücretlendirme | SÜRÜYOR | Zam (tek oran ya da nota göre), kararlar, kademe ve bantlar, kişi ücret geçmişi; işveren maliyeti AÇIK |
| Kariyer ve Yedekleme | TAMAM | Performans notu, kariyer basamakları, yedekleme planı, işten ayrılma oranı; kartı ve ücreti değiştirmez |
| Satış Geçmişi | TAMAM | Milyonlarca satır; aylık özet tablolarıyla |
| Yan Haklar | ÖNİZLEME (Multinet kısmı çalışır) | Diğerleri yalnız ekran |
| Rapor Merkezi | TAMAM | 15+ rapor, çoklu firma, antetli PDF, kayıtlı şablon |
| Veri Modeli, Takvim | TAMAM | Raporlar ve Ofis Araçları menüsünde |
| Otomasyon | TAMAM | Akış tuvali, çalıştırma motoru, onay kutusu; ayrıntı `otomasyon.md` |
| Taşeron Personel Takibi | TAMAM | Taşeron personel bordromuzda yoktur; puantaj→fatura→SGK mutabakatı izlenir |
| SGK Raporlu Günler | TAMAM | PDF/taramadan okur, izne yalnız onayla aktarır |
| Dış API, MCP ucu | DENEME | Varsayılan kapalı; yalnız Yönetici açar |
| Kullanıcı, rol, yetki | TAMAM | `yetki-modeli.md` |
| Yapay zekâ asistanı ve skill'ler | DENEME | Üst çubuktaki ✨ düğmesi; yalnız okur, tanımlı model yoksa kapalıdır |
| AI > Agentlar, Skill'ler, Araçlar | DENEME | Yardımcı, yöntem ve araç yazma; kimin neyi kullanacağını seçme. Ayrıntı `yapay-zeka.md` |
| AI > Modeller | DENEME | ChatGPT üyeliği, OpenAI API, Claude API, yerel model; asistanda soru başına seçilir |
| AI > Bağlantılar | DENEME | Notion, Craft, Miro, Telegram, MCP, HTTP, klasör, webhook; akışta adım, agentta araç olur. Ayrıntı `sunucu/baglantilar.md` |
| Belge anlama | PLANLI | Öner→onayla ilkesiyle |

## Modül notları (bilinmesi gerekenler)
- **Veri Modeli, bordro kaynağı:** "Ayın lokasyonu", ili ve birimi, kişinin o ay çalıştığı yeri verir (bordro satırında saklı lokasyon, yoksa karttaki). Kaydedilmemiş taslak aylar görünmez.
- **Yapay zekâ asistanı:** çekirdek `packages/ai` (model sağlayıcısı, TC/IBAN süzgeci, döngü, skill'ler), araçlar `apps/server/src/ai/araclar.ts` ve `modul-araclari.ts`, uçlar `rotalar/ai.ts`, panel `components/asistan/`. Araçlar var olan okuma kanallarını soran kullanıcının yetkisiyle çağırır; yazan kanal eklenmez. Gerçek veri tutan her ekranın okuma aracı vardır (puantaj, mesai, prim, satış, hukuk, finans, muhasebe, beyanname, Multinet, taşeron, organizasyon ve diğerleri); hiçbiri yetmezse `kayitlar` ve Database yetkisi olan kullanıcıda salt okunur `sql_sorgula` kullanılır. **Yeni modül eklenince okuma aracı da `modul-araclari.ts`'e eklenir;** araç listesinin adı, modülü ve açıklaması `ARAC_KATALOGU`'ndadır. Dosya içeriği (doküman, özlük belgesi) okunmaz. **TC ve IBAN hiçbir metinde ve araç sonucunda modele gitmez; ad ve ücret gider** (Metin, 29 Aralık 2026). Yeni skill için `packages/ai/skills/<ad>/SKILL.md` yazmak yeter. **Uzun iş** seçilirse işi Claude Agent yürütür (`packages/ai/src/ajan.ts`): alt görevlere böler, dosya, komut ve internet araçları kapalıdır, aynı anda en çok 3 iş. Kişisel Claude üyeliği yalnız sahibinin hesabında kullanılır (`TT_AI_UYELIK_KULLANICI`); başka hesaplar API anahtarı ister. **Grafik:** `grafik_goster` sohbette çizgi, sütun, pasta ya da tablo gösterir; `veri_modeli_hazirla` Veri Modeli ekranını hazır sorguyla açar (önceki sorgu "Geri" ile döner). İkisi de yalnız sorgu tarifi verir; veriyi ekran, kullanıcının kendi yetkisiyle yeniden okur. Veri Modeli'nde açık olan sorgu, süzgeç, grafik türü ve hata mesajı soruyla birlikte gider. **Görüntü:** `POST /api/ai/goruntu` görüntüyü sunucuda okuyup (tesseract.js, internetsiz) TC, IBAN ve benzeri uzun numaraları karartır; asıl görüntü saklanmaz, karartılmış hâli modele gider ve sohbette kalır, okunamayan görüntü eklenmez. Karartma yazı okumaya dayanır ve kusursuz değildir; panel göndermeden önce önizleme gösterir. Bir soruda en çok 4 görüntü. Terminal arayüzünde panel yoktur. AÇIK: grafik, görüntü ve yanıt kalitesi gerçek Claude ile ölçülmedi.
- **AI > Modeller** (`ai.yonet`): bağlantılar `ai_baglanti` tablosunda, anahtar şifreli durur ve hiçbir yanıtta dönmez; kayıtlı anahtar başka adrese gönderilmez. Liste `apps/server/src/ai/modeller.ts` içinde toplanır, uçlar `rotalar/ai-modeller.ts`. Kullanıcı modeli yazı kutusunun altından seçer; seçilen model yanıt vermezse program başka modele **geçmez**. Sohbet ortasında model değişebilir. **ChatGPT üyeliği** yalnız `TT_AI_UYELIK_KULLANICI` hesabında görünür; resmî Codex bileşeniyle çalışır (`packages/ai/src/chatgpt.ts`), komut, dosya ve internet araçları kapalıdır ve bu her testte gerçek bileşenle sınanır. "Dene" düğmesi modele uydurma bir araç çağırtır, programdan veri göndermez. Yerel model (Ollama, LM Studio) en az 32.768 okuma penceresi ister. AÇIK: gerçek ChatGPT hesabı, OpenAI API ve gerçek yerel modelle denenmedi; yalnız sahte servisle sınandı.
- **Taşeron Personel:** hesap saf fonksiyonlarda (`taseron-hesap.ts`), TS'e özgüdür, Python referansı yoktur. AÇIK: hafta sonu/tatil çarpanı, gece vardiyası, taşeron değişiminde kişi devri, sözleşme PDF saklama, Finans bağlantısı.
- **SGK Raporlu Günler:** artımlı okur (`okundu` boş dosyalar). Taranmış PDF için sunucuya `tesseract`, `pytesseract`, `pypdfium2`, `pillow` kurulu olmalı; yoksa dosya "OCR_YOK" ile işaretlenir. İzin aralığı: başlangıç = yatış varsa o, yoksa rapor başlangıcı; bitiş = raporda yazan tarih, işbaşı = bitişin ertesi günü.
- **Ücretlendirme, Zam ve Sıkışma:** hesap `packages/db/src/ucret-zam.ts` (saf; ekran ve sunucu aynı fonksiyonu kullanır, bordro hesabı değildir), kanallar `apps/server/src/rpc/ucret.ts` (`ucret:*`), ekran `sayfalar/ucret/`. Sıra: yüzde zam → yuvarlama → asgari ücret tabanı → istenirse sıkışma düzeltmesi; elle girilen tutar hepsinin yerine geçer. Yeni asgari ücret, yürürlük yılının parametresi programda yoksa ekranda girilir. Karar yalnız "Onayla ve uygula" ile karta yazılır (önce yedek, tek işlem, personel geçmişi ve denetim izi). **Kart ücreti tarihli değildir ve kilitlenmemiş ay karttan okur;** bu yüzden yürürlükten önceki bütün bordrolar kilitli, yürürlük ayı ve sonrası kilitsiz olmalıdır; kart karardan sonra değiştiyse işlem yapılmaz. Geri alma aynı kurallarla eski tutarı ve ücret tipini döndürür. İzinler: görme `bordro.oku` + `alan.ucret`, taslak `bordro.yaz`, uygulama ve geri alma ayrıca `personel.yaz` + `alan.ucret.degistir`. AÇIK: ay ortası zam, geriye dönük fark, yuvarlama tercihi, kısmi süreliye oranlı taban, çırak ve yönetim grubunun taban dışı sayılması (mali müşavir teyidi), işveren maliyeti.
- **Ücretlendirme, Kademe ve Bantlar:** saf kurallar `packages/db/src/ucret-bant.ts`, kanallar `apps/server/src/rpc/ucret-yapi.ts`. Kademe, bant ve görev eşlemesi grup genelidir; görev, adının sadeleşmiş hâliyle eşleşir (`rpc/gorev-anahtar.ts`, anahtarı hep veritabanı üretir). Bant yürürlük tarihlidir, net ve brüt ayrıdır, çeviri yapılmaz.
- **Performans notuna göre zam:** `ayar.matris` doluysa oran, yürürlükten önceki yılın notu × zamdan önceki bant konumu (orta oranı 0,90 altı / 0,90–1,10 / üstü) tablosundan okunur. Notu olmayan tek oranı, bandı olmayan orta sütunu alır. Kısmi sürelinin ücreti orantılı olduğu için bantla karşılaştırılmaz, orta sütunu alır (AÇIK: hangi oran). Taslaktan sonra not ya da bant değişirse karar uygulanmaz, taslak yeniden kaydedilir. Notu olan asgari ücretli de notunun karşılığını alır; asgari ücret tabanı herkese uygulanır. `kariyer.oku` izni olmayan nota göre zam kaydedemez ve nota göre hazırlanmış kararın ayrıntısını göremez. Tablodaki ilk oranlar araştırma raporunun örneğidir, resmî kural değildir.
- **Kariyer ve Yedekleme:** `packages/db/src/kariyer.ts`, `apps/server/src/rpc/kariyer.ts` (`kariyer:*`), ekran `sayfalar/kariyer/`. İzinler `kariyer.oku` / `kariyer.yaz` (varsayılan: `personel.yaz` olan gruplar; hazır rollerden yalnız Müdür ve Bordro girişi), tutarlar ayrıca `alan.ucret`. Görevdeki süre, geçmişteki son görev değişikliğinden, yoksa kıdem başlangıcından sayılır. Ayrılma oranı Rapor Merkezi'ndeki devirle aynı tanımı kullanır, ama nakil, statü değişikliği ve devir (16, 21, 34) ile başka kartı süren kişiyi saymaz. AÇIK: çıkış kodlarının "kendi isteği / işveren / diğer" sınıflaması, 34 kodunun nakil sayılması, terfi artışı (%15) ve ayrılma riski ölçütü öneridir. Kademe, bant, görev eşlemesi ve basamak bütün firmaları etkilediği için yalnız tüm firmalara yetkili kullanıcı değiştirir. Nakilde not eski kartta kalır ve yeni karttan da okunur; eski firmaya yetkisi olmayan yazılı açıklamayı görmez. Organizasyon'da görev adı değişince bağlar yeni ada taşınır (`gorevAdiTasi`). Not ve halef tabloları Yönetim > Database ekranına kapalıdır (`DB_DISLANAN`). AÇIK (KVKK): not ve halef kayıtlarının saklama süresi, ayrılmış kişinin notunun silinmesi (ekranda yalnız çalışanlar listelenir), aydınlatma metni, not harfi ile halef adaylığının yapay zekâya gitmesi (yazılı açıklama gitmez).
- **Prim:** satış, iade, mağaza cirosu ve belge ortalaması Satış Geçmişi'nden gelir. Mağaza kotası, kişisel kota ve online paket her ay ayrı listelerle alınır, her birinin şablonu vardır. Mağaza kotası kişisel toplamdan **türetilmez**; "SATIŞ - KOTA BAŞARI" özet satırı okunmaz (kota iki kat çıkıyordu).
- **Satış yüklemesi:** geçmiş 3-4 milyon satır bir kerelik, sonra ayda ~100 bin. Aylık özet tabloları (`satis_ay_kisi`, `satis_ay_urun_grubu`) yükleme işleminde SQL ile yazılır ve dosyaya `ON DELETE CASCADE` bağlıdır (çift sayım olmaz). Excel okuyucu `python-calamine` kullanır. Çok aylı geçmiş dosyası kitaptaki her ayı ayrı yazar; aynı kitap (SHA-256) ikinci kez sayılmaz. Tek kitap ~1 milyon satıra yakınsa Python işçisi ~2 GB bellek kullanır.
- **Dosya yükleme:** Excel/PDF gibi dosyalar tarayıcıdan yüklenir (CSRF'li, boyut sınırlı), sunucu geçici dosyaya yazar, Python işçisine yol verir, sonucu doğrular. Hedefe göre özel sınır olabilir (ör. haciz Excel'i 64 MB).
