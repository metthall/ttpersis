# Uzman alt ajanlar

Depoda Claude Code'un denetim için kullandığı uzmanlar tanımlıdır (`.claude/agents/`). Bunlar programın içindeki AI > Agentlar ile ilgili değildir; yalnız geliştirme sırasında çalışır.

| Uzman | Dosya | Ne zaman çağrılır |
|---|---|---|
| Bordro ve mevzuat | `bordro-mevzuat-uzmani.md` | Tutar, parametre, puantaj/mesai etkisi, çıkış, zam, prim ya da beyanname değişince |
| Güvenlik ve KVKK | `guvenlik-kvkk-uzmani.md` | Kanal, uç, yetki, dosya, çıktı, günlük, dış bağlantı ya da yapay zekâ aracı değişince |
| Arayüz | `arayuz-uzmani.md` | Ekran, tablo, form, pencere ya da menü görünür biçimde değişince |
| Test | `test-uzmani.md` | Çalışan kod değişince, `main`'e girmeden önce |
| Veritabanı | `veritabani-yoneticisi.md` | Tablo, göç, indeks, ağır sorgu, yedek ya da yönetim sayfası > Veritabanı değişince; tasarımda da çağrılabilir |

## Kullanım kuralı
1. **İş bitiminde, bir kez, yalnız ilgili olanlar.** Her denetim kullanım limitinden harcar. Yalnız belge değiştiyse hiçbiri çağrılmaz.
2. Çağıran, uzmana şunları verir: işin bir cümlelik amacı, denetlenecek değişiklik (dal ya da dosyalar), çalışmış testlerin sonucu, varsa ekran görüntüsünün yeri.
3. Uzmanlar yalnız denetler; düzeltmeyi işi yapan oturum yapar. Yüksek bulgular düzeltilmeden iş `main`'e girmez.
4. Düzeltmeden sonra uzman yeniden çağrılmaz; düzeltme testle doğrulanır. Yalnız Yüksek bir bulgunun düzeltmesi büyükse aynı uzman bir kez daha, yalnız o düzeltme için çağrılır.
5. Uzman raporu onay yerine geçmez. Bordro kuralı, mevzuat yorumu ve KVKK kararları Metin'indir; raporun AÇIK bölümü ona iletilir.
6. Metin'e raporun tamamı değil, sonucu ve karar gereken noktalar yazılır.

## Yeni uzman eklemek
`.claude/agents/<ad>.md`: üstte `name`, `description` (ne zaman kullanılır, ne zaman kullanılmaz), `tools` (gereken en az araç), `model: inherit`, `color`. Gövdede sırayla: rol, Önce oku, Neye bakarsın, Nasıl çalışırsın, Sınırlar, Rapor. Sınırlar ve Rapor bölümleri denetçi dört dosyada aynıdır; biri değişirse hepsi değişir. `veritabani-yoneticisi` tasarım da önerdiği için aynı kuralları kendi sözleriyle yazar.
