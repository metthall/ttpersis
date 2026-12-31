# Yapay zekâ: Persis AI, agentlar, skill'ler, araçlar

Yapay zekâ ekranları ve sohbet, üst çubuktaki **Persis AI** düğmesiyle (`Ctrl I`) açılan bağımsız uygulama penceresinde (`/persis-ai`) toplanır; ana sol menüde ayrı AI grubu yoktur. Yönetim ekranları (Agentlar, Skill'ler, Araçlar, Bağlantılar, Modeller) `ai.yonet`, Otomasyon `otomasyon.oku`, sohbet `ai.kullan` ister ve yalnız sunucu sürümünde açılır. Sol menüde Çalışma Merkezi ile sohbet geçmişi bir arada durur.

| Kavram | Ne demek | Ekran |
|---|---|---|
| Araç | Yapay zekânın programdan bir şey okuduğu ya da iş yaptığı düğme | Persis AI > Araçlar |
| Skill | Bir işin nasıl yapılacağını anlatan yöntem yazısı | Persis AI > Skill'ler |
| Agent | Kendi görevi, araçları, skill'leri ve zamanı olan yardımcı | Persis AI > Agentlar |
| Asistan | Persis AI sohbetindeki varsayılan yardımcı; Agentlar listesinin ilk satırıdır | Persis AI > Agentlar |

## Kurallar
- **Kim neyi kullanacak, ekrandan seçilir.** Asistan ve her agent için araç ve skill işaretlenir. "Sonradan eklenenler kendiliğinden seçilsin" açıksa programa eklenen yeni araç o yardımcıda hemen açılır (asistanda açık gelir), kapalıysa işaretlenmeyi bekler. "Herkese kapat" bütün işaretlerin üstündedir.
- **Asistan yalnız okur.** İş yapan araçlar asistana verilmez; sunucu da reddeder.
- **Yetki:** araç, çalıştıran kişinin yetkisiyle çalışır. Panelde konuşan kişi kendi yetkisi kadarını görür. Zamanlı çalışma, agentı son kaydedenin o andaki yetkisiyle yürür; akıştaki agent, akış sahibinin yetkisiyle.
- **Serbestlik (agent başına):** *Sorarak yapar* her işi Otomasyon > Onay kutusu'na koyar. *Yapar, haber verir* görev, takvim, not, ileti ve belgeyi kendisi yapar. *Yalnız hazırlar* hiçbir yere yazmaz. **E-posta, ödeme, izin, avans ve bordro her durumda onay bekler**; bordro kalemi bordroya yazmaz, bordro önerisi açar.
- **Deneme hiçbir yere yazmaz.** Yapılacak işler listelenir.
- TC ve IBAN modele gitmez, bu tablolara da maskelenerek yazılır. Hesabı yalnız motor yapar.
- Model: panelde her soruda kullanıcı seçer; kendi başına çalışan agentın modeli agentta yazar. Program başka modele kendiliğinden geçmez.
- Bir çalışmanın içeriğini yalnız yetkisiyle yürüdüğü kişi görür; 90 gün saklanır. Skill, araç ve agentın önceki sürümleri tutulur ve düzenleyiciye geri alınabilir.

## Kendi aracını yazmak (kod yazmadan)
- **Veri sorgusu:** otomasyonun "Veri getir" kaynaklarından biri; süzgeç, alan ve sıralama sabitlenir ya da yapay zekâya bırakılır.
- **Hazır aracı uyarla:** var olan bir aracın bazı girdileri sabitlenir.
- **Otomasyon akışı:** "Elle ya da başka akıştan" başlayan yayımlanmış akış. Yazan adımı olan akış yalnız agentlara verilir.

Skill, araç ve agent "Yazıyla kur" ile de hazırlanır: model alanları doldurur, kaydetmek kullanıcıya kalır. Programla gelen skill değiştirilmez; aynı adla kaydedilen kopya onun yerine geçer, silinince programdaki geri gelir.

**Dış servislerin araçları** AI > Bağlantılar ekranından gelir: bağlantı açılınca okuyan araçları asistana ve agentlara, yazan araçları yalnız agentlara eklenir. TC ve IBAN gitmez, her çağrı kayda geçer (`sunucu/baglantilar.md`).

## Sunucuda çalışan yerel model
Server makinede ekran kartı yok (i5, 16 GB bellek), PostgreSQL ve sunucu da aynı makinede. Bu yüzden küçük bir model (Qwen3.5 4B, 3,3 GB) ve **kısa düzen** kullanılır.

- **Kurmak:** `ttpersis.cmd` > 9 > 15 (yönetici). Ollama'nın sabit sürümünü indirip SHA-256 ile doğrular, `TTPersisModel` Windows hizmetini kurar, modeli indirir ve bilgisayarın hızını ölçer. Kaldırmak: 9 > 16. Sonra programda AI > Modeller > Bağlantı ekle > Yerel model, adres `http://localhost:11434`.
- **Sınırlar:** yalnız 127.0.0.1'den erişilir, bulut özellikleri kapalıdır, işlemciyi düşük öncelikle kullanır, aynı anda tek soru yanıtlar, 15 dakika boş kalınca belleği bırakır (kullanırken 4-5 GB).
- **Kısa düzen** (`apps/server/src/ai/hafif.ts`): bağlantının adresi sunucunun kendisiyse açılır. Bütün araç tanımları tek başına yaklaşık 15 bin parçadır ve bu işlemcide dakikalar sürer; onun yerine soruya uyan birkaç araç (agentta en çok 8 okuyan ve 4 yazan, kimlik veren araçlar ayrıca), kısa yönerge, son iki soru ve kısaltılmış araç sonucu gider. Skill listesi, Veri Modeli, grafik, Rapor Merkezi ve SQL araçları bu düzende yoktur (araç listesi 6 ya da daha az olan agentlarda kalır). Kısaltılan sonuçta toplamlar kalır, modele listeden toplam çıkarmaması söylenir, düşen firma olursa adı yazılır. 8.000 karakterden uzun metin reddedilir; "Yazıyla kur" bu modelle çalışmaz. Yetki ve süzgeç aynıdır.
- Yeni araç yazınca kullanıcının diliyle geçen sözcükleri `SOZCUKLER` listesine, örnek sorusunu `apps/server/test/ai-hafif.test.ts` içine ekleyin.
- **Görsel rapor (`gorsel_rapor`):** 13 grafik türüyle (`cubuk`, `halka`, `selale`, `cizgi_bant`, `hedef_halka`, `dagilim_bant`, `kume_aykiri`, `isi_haritasi`, `yogunluk`, `esik_egri`, `basamak_yol`, `agac`, `akis_agi`) koyu neon veya açık baskı PNG/PDF kart raporu üretir (Python işçisi `grafik.uret`). Üretilen dosyalar `ai_gorsel_rapor` tablosunda 90 gün saklanır ve `/api/ai/gorsel-rapor/:id` ucundan yalnız sahibine (ya da aktif onay kaydındaki `otomasyon.onayla` yetkili onaylayıcıya; firma ve `alan.ucret` yetkisi her durumda aranır) verilir. Telegram'a gönderilen ücret içerikli görsel raporlar her zaman onay bekler. Hazır skill'ler: `gorsel-rapor` (`/gorsel`) ve `yonetici-gorsel-ozet` (`/nabiz`). Küçük yerel modelde (`hafif.ts`) ağır araç listesindedir.
- Başka bilgisayardaki yerel model (ekran kartlı) tam düzende çalışır.
- **Denenmedi:** kurulum maddesi gerçek Windows'ta ve model gerçek sorularla henüz denenmedi; hız ve yanıt kalitesi server makinede ölçülecek.

## 340+ Araçlık Katalog, Python Sandbox ve Generative UI
- **Dinamik Araç Kataloğu (`arac_ara` + `arac_calistir`):** `apps/server/src/ai/paketler/` altında 8 uzman paket yer alır (`SGK & Teşvik`, `Vergi, BES & İcra`, `İş Hukuku & Mesai`, `Mevzuat Rehberi`, `Python & Veri Bilimi`, `Perakende & Simülasyon`, `Generative UI & Üretim`, `Belge & Denetim`). Toplam **340+ araç** token bütçesini şişirmemek için doğrudan gönderilmez; çekirdek araçlara ek olarak model önce `arac_ara` ile aracı bulur, sonra `arac_calistir` ile aynı yetki/kapalılık kontrolü ve TC/IBAN süzgeciyle çalıştırır.
- **İzole Python Analiz Sandbox'ı (`python/isci/analiz.py`):** `python_analiz` ve 45 `py_*` aracı `pandas`/`numpy`/`matplotlib` ile çalışır. AST denetimi `os`, `sys`, `subprocess`, ağ, dosya sistemi, `eval`/`exec`/`open` ve `__*__` erişimini reddeder.
- **Generative UI (`etkilesimli_ekran` vb.):** Canlı HTML+CSS+JS kartları `sandbox="allow-scripts"` (`allow-same-origin` yok) ve `connect-src 'none'` CSP'li iframe içinde gösterilir.
- **Ofis & Dosya Üretimi (`ai_cikti`, göç `0098_ai_cikti.sql`):** `excel_uret`, `pdf_rapor_uret`, `docx_rapor_uret`, `pptx_sunum_uret`, `csv_dosya_uret`, `json_dosya_uret`, `html_rapor_dosyasi_uret` ve 12 ileri grafik aracı `/api/ai/cikti/:id` ucundan yalnız sahibine (firma ve `alan.ucret` yetkisiyle, 90 gün saklama) verilir.
- **Sohbete Belge Yükleme (`/api/ai/dosya`):** `.xlsx`, `.xls`, `.csv`, `.pdf`, `.docx`, `.json`, `.xml`, `.txt` (en çok 15 MB, 1 saat TTL) eklenip `yuklenen_dosya_oku` vb. araçlarla TC/IBAN süzülerek incelenebilir.
- **Sohbet `+` Menüsü ve `/`, `@`, `#`, `?`, `!` Kısayolları:** `GET /api/ai/kisayollar` ucu kullanıcının yetkisine göre açık araç özetlerini, erişilebilir firmaları, şablonları ve son 6 ay + yıl dönemlerini döndürür. Seçilen kısayollar renkli rozet olarak toplanır ve `POST /api/ai/sohbet` gövdesinde yapısal `kisayollar` dizisiyle (`<kisayollar>` bloğu, TC/IBAN süzgeçli) iletilir. `/` skill ve model/agent komutları, `@` agent/araç/modül, `#` firma/dönem/birim/şablon/dosya kapsamı, `?` mevzuat/parametre odağı, `!` artefact üretimi veya onaylı taslak (`!skill`, `!arac`, `!otomasyon`) içindir.
- **Merkezi Şablon Kütüphanesi (`Persis AI > Şablonlar`, göç `0099_ai_sablon.sql`):** `ai_sablon` tablosu 6 çıktı biçimini (`xlsx`, `pdf`, `docx`, `pptx`, `grafik`, `ui`) tek ekrandan yönetir (`GET/POST/PUT/DELETE /api/ai/sablonlar`, `POST /api/ai/sablonlar/:id/varsayilan`, `POST /api/ai/sablonlar/cozumle`). Her şablon **Firma Marka Kiti** (`firma_marka`: logo, `#RRGGBB` renk, alt bilgi) ayarlarını otomatik miras alır. Excel/PDF çıktılarında **8 hazır tablo tipi** (`duz`, `kpi`, `gruplu`, `karsilastirma`, `pivot`, `karne`, `ikikat`, `coksekme`) ve 6 tema bulunur. Örnek `.xlsx`/`.docx` dosyalarından stil DNA'sı çıkarılabilir (`ofis.sablon_cozumle`); birebir `.xlsx`/`.docx`/`.pptx` iskelet dosyaları (`≤ 10 MB`) mevcut formül, grafik ve logoyu koruyarak doldurulur. Üretim aracı aktif agentta kapalıysa `!`/`+` menüsünde `Kapalı` rozeti görünür; `arac_ara` yanlış `modul` verildiğinde tüm modüllerde otomatik yeniden arar.
- **Bordro Doğruluğu:** SGK, vergi, kıdem, ihbar, izin, BES, icra ve toplu simülasyon araçları doğrudan `packages/motor` fonksiyonlarını kullanır; mevzuattaki yoruma açık noktalara `acikNot: "AÇIK: ..."` eklenir.

## Kod düzeni
| Yer | İş |
|---|---|
| `packages/db/src/ai-gelistirme.ts` | Ekranla sunucunun ortak tipleri, seçim kuralı |
| `apps/server/src/ai/araclar.ts`, `modul-araclari.ts` | Programla gelen okuma araçları (`gorsel_rapor` dahil) |
| `apps/server/src/ai/gorsel-rapor.ts` | Koyu-neon / açık baskı PNG/PDF görsel rapor üretimi, saklama (`ai_gorsel_rapor`), yetki denetimi ve otomasyon dönüştürücüsü |
| `apps/server/src/ai/eylem-araclari.ts` | Agentların iş yapan araçları (otomasyonun eylem koduna gider; `eposta_hazirla` görsel rapor ekini destekler) |
| `apps/server/src/ai/baglanti-araclari.ts` | Dış bağlantıların araçları |
| `apps/server/src/ai/arac-kumesi.ts` | Bir yardımcıya verilecek araçlar; kendi araçlarının kurulması ve denenmesi |
| `apps/server/src/ai/hedef.ts` | Agent, skill ve kapalı kayıtlarını okur |
| `apps/server/src/ai/agent-motoru.ts` | Arka plan çalışmaları; aynı anda en çok 2, her biri en çok 30 dakika |
| `apps/server/src/otomasyon/yapay-zeka.ts` | Akıştaki "Agenta yaptır", "Modele sor", "Sınıflandır" adımları |
| `apps/server/src/rotalar/ai-gelistirme.ts` | Ekranların uçları |
| `sayfalar/ai/` | Ekranlar |

**Programa yeni araç eklemek:** `modul-araclari.ts` içine yaz, var olan okuma kanalını çağır. Ekrana ayrıca bir şey eklenmez; Araçlar listesinde ve "Kimde hangisi var" tablosunda kendiliğinden görünür.
