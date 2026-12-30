# Modüller ve durum

Durum etiketleri: **TAMAM** · **SÜRÜYOR** · **ÖNİZLEME** (yalnız ekran) · **PLANLI** · **ARŞİVDE** (kod `arsiv/` altında). Tarihler ve ayrıntı `yol-haritasi.md` ve `arsiv/faz-notlari.md` içindedir.

## Sol menü
| Grup | Ekranlar |
|---|---|
| Bordro | Aylık Bordro, Primler, Satış Geçmişi, Ücretlendirme |
| Puantaj | Puantaj Tablosu, Mesai Hesabı, Eksik Gün Mutabakatı, Norm Kadro, PDKS İçe Aktar |
| Personel | Personel Listesi, Kişi Kartları, Organizasyon, İş Analizi, Taşeron Personel, İzin & Avans, Tanımlar |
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
| Mesai Hesabı | TAMAM | Önerir; bordroya onayla yazar, geri alınır; ay kapatılabilir |
| Belgeler, özlük dosyası | TAMAM | Şablondan belge, eksik evrak takibi; şablon metinlerinin hukuki kontrolü AÇIK |
| Beyannameler | SÜRÜYOR | e-Bildirge V2 XML, MuhSGK_22; kabul edilen beyannameyle karşılaştırma var, gerçek dosyayla denenmedi |
| Finans, Maaş Listesi, Muhasebe, Hukuk Takibi | TAMAM | Çift sayım korumalı ödeme planı |
| Prim | SÜRÜYOR | Mağaza primleri (satış, kota, belge ortalaması, simülasyon), İkramiye, Merkez–Depo; sonuç öneridir |
| Ücretlendirme | SÜRÜYOR | Zam ve Sıkışma ile Ücret Kararları gerçek veriyle çalışır; Skala, Çizelge, Maliyet Etkisi sekmeleri örnek |
| Satış Geçmişi | TAMAM | Milyonlarca satır; aylık özet tablolarıyla |
| Yan Haklar | TAMAM | Multinet, yol/yakıt, sağlık, hediye, araç/GSM/lojman, kurallar; gerçek veriyle, bordroya yalnız öneri |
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
- **Yapay zekâ asistanı:** çekirdek `packages/ai` (model sağlayıcısı, TC/IBAN süzgeci, döngü, skill'ler), araçlar `apps/server/src/ai/araclar.ts` ve `modul-araclari.ts`, uçlar `rotalar/ai.ts`, panel `components/asistan/`. Araçlar var olan okuma kanallarını soran kullanıcının yetkisiyle çağırır; yazan kanal eklenmez. Gerçek veri tutan her ekranın okuma aracı vardır (puantaj, mesai, prim, satış, hukuk, finans, muhasebe, beyanname, Multinet, yan haklar, eksik evrak, taşeron, organizasyon ve diğerleri); hiçbiri yetmezse `kayitlar` ve Database yetkisi olan kullanıcıda salt okunur `sql_sorgula` kullanılır. **Yeni modül eklenince okuma aracı da `modul-araclari.ts`'e eklenir;** araç listesinin adı, modülü ve açıklaması `ARAC_KATALOGU`'ndadır. Dosya içeriği (doküman, özlük belgesi) okunmaz. **TC ve IBAN hiçbir metinde ve araç sonucunda modele gitmez; ad ve ücret gider** (Metin, 29 Aralık 2026). Yeni skill için `packages/ai/skills/<ad>/SKILL.md` yazmak yeter. **Uzun iş** seçilirse işi Claude Agent yürütür (`packages/ai/src/ajan.ts`): alt görevlere böler, dosya, komut ve internet araçları kapalıdır, aynı anda en çok 3 iş. Kişisel Claude üyeliği yalnız sahibinin hesabında kullanılır (`TT_AI_UYELIK_KULLANICI`); başka hesaplar API anahtarı ister. **Grafik:** `grafik_goster` sohbette çizgi, sütun, pasta ya da tablo gösterir; `veri_modeli_hazirla` Veri Modeli ekranını hazır sorguyla açar (önceki sorgu "Geri" ile döner). İkisi de yalnız sorgu tarifi verir; veriyi ekran, kullanıcının kendi yetkisiyle yeniden okur. Veri Modeli'nde açık olan sorgu, süzgeç, grafik türü ve hata mesajı soruyla birlikte gider. **Görüntü:** `POST /api/ai/goruntu` görüntüyü sunucuda okuyup (tesseract.js, internetsiz) TC, IBAN ve benzeri uzun numaraları karartır; asıl görüntü saklanmaz, karartılmış hâli modele gider ve sohbette kalır, okunamayan görüntü eklenmez. Karartma yazı okumaya dayanır ve kusursuz değildir; panel göndermeden önce önizleme gösterir. Bir soruda en çok 4 görüntü. Terminal arayüzünde panel yoktur. AÇIK: grafik, görüntü ve yanıt kalitesi gerçek Claude ile ölçülmedi.
- **AI > Modeller** (`ai.yonet`): bağlantılar `ai_baglanti` tablosunda, anahtar şifreli durur ve hiçbir yanıtta dönmez; kayıtlı anahtar başka adrese gönderilmez. Liste `apps/server/src/ai/modeller.ts` içinde toplanır, uçlar `rotalar/ai-modeller.ts`. Kullanıcı modeli yazı kutusunun altından seçer; seçilen model yanıt vermezse program başka modele **geçmez**. Sohbet ortasında model değişebilir. **ChatGPT üyeliği** yalnız `TT_AI_UYELIK_KULLANICI` hesabında görünür; resmî Codex bileşeniyle çalışır (`packages/ai/src/chatgpt.ts`), komut, dosya ve internet araçları kapalıdır ve bu her testte gerçek bileşenle sınanır. "Dene" düğmesi modele uydurma bir araç çağırtır, programdan veri göndermez. Yerel model (Ollama, LM Studio) en az 32.768 okuma penceresi ister. AÇIK: gerçek ChatGPT hesabı, OpenAI API ve gerçek yerel modelle denenmedi; yalnız sahte servisle sınandı.
- **Taşeron Personel:** hesap saf fonksiyonlarda (`taseron-hesap.ts`), TS'e özgüdür, Python referansı yoktur. AÇIK: hafta sonu/tatil çarpanı, gece vardiyası, taşeron değişiminde kişi devri, sözleşme PDF saklama, Finans bağlantısı.
- **SGK Raporlu Günler:** artımlı okur (`okundu` boş dosyalar). Taranmış PDF için sunucuya `tesseract`, `pytesseract`, `pypdfium2`, `pillow` kurulu olmalı; yoksa dosya "OCR_YOK" ile işaretlenir. İzin aralığı: başlangıç = yatış varsa o, yoksa rapor başlangıcı; bitiş = raporda yazan tarih, işbaşı = bitişin ertesi günü.
- **Ücretlendirme, Zam ve Sıkışma:** hesap `packages/db/src/ucret-zam.ts` (saf; ekran ve sunucu aynı fonksiyonu kullanır, bordro hesabı değildir), kanallar `apps/server/src/rpc/ucret.ts` (`ucret:*`), ekran `sayfalar/ucret/`. Sıra: yüzde zam → yuvarlama → asgari ücret tabanı → istenirse sıkışma düzeltmesi; elle girilen tutar hepsinin yerine geçer. Yeni asgari ücret, yürürlük yılının parametresi programda yoksa ekranda girilir. Karar yalnız "Onayla ve uygula" ile karta yazılır (önce yedek, tek işlem, personel geçmişi ve denetim izi). **Kart ücreti tarihli değildir ve kilitlenmemiş ay karttan okur;** bu yüzden yürürlükten önceki bütün bordrolar kilitli, yürürlük ayı ve sonrası kilitsiz olmalıdır; kart karardan sonra değiştiyse işlem yapılmaz. Geri alma aynı kurallarla eski tutarı ve ücret tipini döndürür. İzinler: görme `bordro.oku` + `alan.ucret`, taslak `bordro.yaz`, uygulama ve geri alma ayrıca `personel.yaz` + `alan.ucret.degistir`. AÇIK: ay ortası zam, geriye dönük fark, yuvarlama tercihi, kısmi süreliye oranlı taban, çırak ve yönetim grubunun taban dışı sayılması (mali müşavir teyidi), işveren maliyeti.
- **Yan Haklar:** tek tanım `packages/db/src/yan-hak-kayit.ts` (alanlar, doğrulama, ay hesabı), kanallar `apps/server/src/rpc/yan-hak.ts` (`yanhak:*`), ekran `sayfalar/yanhaklar/YanHakEkrani.tsx`. Kayıt elle ya da Excel şablonuyla girilir. Nakit verilen haklar bordroya **öneri** olarak gider; şirketin ödediği tutarlar istenirse Konsolide Maliyet'e aktarılır, nakit olanlar bordro maliyetinde zaten bulunduğu için ayrıca aktarılmaz. Trafik cezası ve limit aşımı yalnız listelenir, ücretten kesilmez. AÇIK: personele yansıtma için yazılı rıza, ay ortası giriş-çıkışta kıst tutar, nakit yardımların SGK ve vergi istisnası.
- **İkramiye ve Merkez–Depo primi:** hesap `packages/db/src/prim-calisma.ts`, kanallar `prim:calisma*`. Tutar sabit, net ücretin yüzdesi ya da elle; performans yüzdesiyle çarpılır. Brüt ya da günlük ücretlide yüzde hesaplanmaz, elle girilir. "Gönder" İKRAMİYE ya da TEŞVİK PRİMİ kalemine öneri yazar; aynı kişi aynı ay ve kalemde iki gönderilmiş çalışmada olamaz.
- **Mesai Hesabı:** resmi tatil saati Excel'den gelir; çarpanlar penceresindeki ayar açılırsa PDKS'den de gelir (varsayılan kapalı). Tatil saati günlük normla sınırlıdır, aşan kısım zaten fazla saattir. Mesai biçimi "Kişiye özel" olan personele kendi çarpanı ve üst sınırı ya da aylık sabit net tutar girilir; kural başladığı aydan geçerlidir. Excel sonucunda her zaman genel çarpan kullanılır. Kapatılan ayda Excel, onay, depo ve mahsup değişmez; ay, kapatıldığı günkü çarpanlarla hesaplanır. AÇIK: İş K. 47 tatilde çalışılan güne bir günlük ücret der, program saatle orantılı hesaplar; arife yarım günleri sayılmaz.
- **Eksik özlük evrakı:** Belgeler > Eksik evrak. Aranan belge türleri ekrandan seçilir (başlangıç: sözleşme, kimlik, sağlık raporu). Kişinin önceki dönemindeki kimlik gibi belgeler sayılır, sözleşme ve çıkış belgesi yalnız kendi dönemi için sayılır. AÇIK: zorunlu belgelerin tam listesi.
- **Beyanname karşılaştırma:** kabul edilmiş beyannamenin dosyası yüklenir, programın aynı ay için ürettiğiyle kişi ve tutar olarak karşılaştırılır; dosya saklanmaz.
- **Prim:** satış, iade, mağaza cirosu ve belge ortalaması Satış Geçmişi'nden gelir. Mağaza kotası, kişisel kota ve online paket her ay ayrı listelerle alınır, her birinin şablonu vardır. Mağaza kotası kişisel toplamdan **türetilmez**; "SATIŞ - KOTA BAŞARI" özet satırı okunmaz (kota iki kat çıkıyordu).
- **Satış yüklemesi:** geçmiş 3-4 milyon satır bir kerelik, sonra ayda ~100 bin. Aylık özet tabloları (`satis_ay_kisi`, `satis_ay_urun_grubu`) yükleme işleminde SQL ile yazılır ve dosyaya `ON DELETE CASCADE` bağlıdır (çift sayım olmaz). Excel okuyucu `python-calamine` kullanır. Çok aylı geçmiş dosyası kitaptaki her ayı ayrı yazar; aynı kitap (SHA-256) ikinci kez sayılmaz. Tek kitap ~1 milyon satıra yakınsa Python işçisi ~2 GB bellek kullanır.
- **Dosya yükleme:** Excel/PDF gibi dosyalar tarayıcıdan yüklenir (CSRF'li, boyut sınırlı), sunucu geçici dosyaya yazar, Python işçisine yol verir, sonucu doğrular. Hedefe göre özel sınır olabilir (ör. haciz Excel'i 64 MB).
