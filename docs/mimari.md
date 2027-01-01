# Mimari

## Katmanlar
```
Tarayıcı (React)
   │  HTTPS, /api/v1 ve RPC kanalları
Node sunucusu (apps/server)
   ├─ kimlik, oturum, yetki kapısı, denetim izi
   ├─ iş servisleri (bordro, puantaj, prim, satış, hukuk, finans…)
   ├─ yedek zamanlayıcı, veri kaynakları, dış API
   └─ Python işçisi (stdio JSON-RPC): Excel, Word, PDF, PDKS, OCR
PostgreSQL (packages/db-pg)  ← tek veri kaynağı
```
- Sunucu web arayüzünü de servis eder (derlenmiş statik dosyalar, kök `/` adresinde; yönetim sayfası `/admin/`, sunucu işleri `/api/`). Ayrı bir web sitesi yoktur.
- Python işçisi ağ portu açmaz; sunucuyla stdio üzerinden konuşur, **veritabanına yazmaz**, sonuç döndürür, sunucu doğrular ve kaydeder.
- Masaüstü (Electron + SQLite) kodu korunur ama güncel çalışma düzeni değildir. Ortak iş kuralları `packages/db` içindedir.

## Klasörler
| Yol | İçerik |
|---|---|
| `apps/server/src` | `rpc/` kanallar, `rotalar/` HTTP uçları, `yetki/` katalog ve çözücü, `bordro/`, `prim/`, `satis/`, `api/` dış API, `tasima/` SQLite→PG aracı, `yedek-*.ts` |
| `apps/server/hizmet` | Windows kurulum, güncelleme, yedek ve sağlık betikleri (yeni düzende yeniden yazılacak, bkz. `sunucu/`) |
| `apps/desktop/src/renderer/src` | `moduller.ts` modül kaydı, `sayfalar/` ekranlar, `components/` ortak bileşenler, `tui/` terminal arayüzü |
| `apps/desktop/src/shared` | İstemci–sunucu sözleşmesi (`api.ts`), tablo tipleri |
| `packages/motor` | Hesap motoru |
| `packages/db-pg` | Göçler, havuz, göç çalıştırıcı |
| `packages/db` | Ortak iş kuralları, tipler, saf hesaplar (`puantaj-hesap`, `sgk-devir`, `rapor`…) |
| `python/bordro`, `python/isci` | Referans motor; işçi yöntemleri (`@yontem("modul.ad")`) |

## Çekirdek ve modüller
- **Bordro çekirdektir.** Öteki modüller ona tanımlı sözleşmeyle veri akıtır.
- Bazı modüller çekirdekten okur, hesaplar ve sonucu **öneri** olarak geri verir (Mesai Hesabı, Prim, Yan Haklar). Bordroya yalnız **onayla** yazılır; her yazım kaynağıyla izlenir ve geri alınabilir.
- Modüller bordro tablolarına doğrudan yazmaz; yazma çekirdeğin işlevlerinden geçer (denetim izi, kilitli ay denetimi, geri alma orada).
- **Bilinen sapmalar (AÇIK):** mesai onayı bordro puantajını doğrudan yazıyor; ikinci ödeme (`odeme`) ve istihdam (`istihdam`) bordro satırına doğrudan dokunuyor; Zirve aktarımı puantajı doğrudan aktarıyor; Yemek/Multinet'in bordroya yansıma yolu tanımsız; ortak "modül→bordro" sözleşmesi (girdi/çıktı tipleri, kaynak alanı, geri alma kaydı) yazılı değil ve Prim büyümeden önce yazılmalı.

## İlkeler
1. Hesabı yalnız motor yapar. AI ve SQL hesap yapmaz.
2. Para tam sayı kuruş; hesap `decimal.js`, `ROUND_HALF_UP`.
3. Denetim izi her yazımda aynı işlemde yazılır; atlanmaz.
4. Kilitli bordro kayıtlı hesabını korur. Tüm firmalar, firma, şube ve seçili kişiler aynı kişi-ay kilidini kullanır; dar kapsam açılırken diğer kişiler ve sonraki aylar kilitli kalır. Ayrıntı: [Bordro kilitleri](bordro-kilitleri.md).
5. Yetki sunucuda zorlanır; gizli alan yanıta hiç konmaz.
6. Firma kapsamı sunucuda denetlenir; başka firmanın kaydı 404 döner (varlık sızdırılmaz).
7. AI önerir, kullanıcı onaylar; program AI olmadan eksiksiz çalışır. Modele giden her şey `packages/ai/src/suzgec.ts` süzgecinden geçer (TC ve IBAN gitmez).
8. Kişisel veri buluta maskesiz gitmez (KVKK hukuki görüşü AÇIK).

## Arayüz notları
- **Dosya seçme tek kapıdandır:** `lib/dosya-sec.ts`. Web sürümünde her "Excel seç / Dosya seç / Yükle" düğmesi "Dosya nereden alınsın?" menüsünü açar (`web/DosyaKaynagi.tsx`): bu bilgisayar ya da bağlı veri kaynakları. Yeni ekran `<input type="file">` yazmaz. Asistana görüntü ekleme bunun dışındadır.
- **Ortak şerit ve sağ panel:** `components/Serit.tsx` (sekmeli şerit) ve `components/SagPanel.tsx` (Ctrl+J). Yeni modül kendi `SeritSekme[]` ve `PanelSekme[]` tanımını verir. Uygulandığı modüller: Maaş Çalışması, Personel, Aylık Bordro, Puantaj, Finans, Rapor Merkezi, Primler.
- **Terminal arayüzü (önizleme):** klasik arayüzün seçilebilir alternatifi (`renderer/src/tui/`). Her modül için `tui/ekranlar/` altında metin tanımı olmalı; olmayan modül klasik görünümüyle açılır. Vim gezinmesinde `g` ardından `8` (veya boşluk ardından `8`) AI > Şablonlar ekranını açar; tuş tablosunun bütün modülleri kapsaması ve tuşların tekilliği test edilir. Aylık bordro puantaj yazma kuralı hem `tui/puantajYaz.ts` hem `sayfalar/Bordro.tsx` içindedir; biri değişince diğeri de değişir.
- AG Grid **Community** kullanılır (hücre aralığı seçimi, pano ve Excel dışa aktarım ücretli olduğu için kendi kodumuzla). `postSortRows`, `getRowId`, `defaultColDef` sabit olmalı; her çizimde yenilenirse ilk tıkta hücre düzenlenemez.
- Tasarım dili "Editorial": açık/koyu tema, tek mercan vurgu, Inter + IBM Plex Mono, küçük yarıçap, düz yüzey. Değişkenler `index.css`, grid teması `lib/grid.ts`.
