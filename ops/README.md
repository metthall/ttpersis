# ops — sunucu işletimi

Sunucuyu kuran, çalıştıran, yedekleyen ve güncelleyen her şey burada. Kökteki `ttpersis.cmd` bu klasördeki `ttpersis.ps1` menüsünü açar.

| Yol | Ne |
|---|---|
| `ttpersis.ps1` | Tüm menü ve işletim işleri (durum, hizmet, yedek, geri yükleme, güncelleme, günlük, eve alma, kurulum/onarım) |
| `custom/` | **Kendi betiklerin.** `.ps1` ve `.cmd` dosyaları menüde "Özel betikler" altında otomatik listelenir |

**Durum:** iskelet çalışır: `durum`, `log`, `ayar`, `ozel` (okuma) ve `yedek` (şifreli yedek alır) ve `geri-yukle` (yedeği deneme veritabanında sınar). Canlıya geri koyma, güncelleme, hizmet, eve alma ve kurulum maddeleri "planlı" yazar. Tasarım: `docs/sunucu/mimari.md`.
Komut satırı: `ttpersis durum`, `ttpersis log 100 -f`, `ttpersis ayar`, `ttpersis ozel <ad>`.

## Kurallar
- Yeni işletim betiği buraya girer. `apps/server/scripts/` uygulamanın iç Node araçlarıdır; oraya yeni betik konmaz, el ile çalışılmaz.
- Parola ve anahtar betiğe yazılmaz; `config\secrets\` altından okunur.
- Tehlikeli işler (geri yükleme, güncelleme, yeniden başlatma) onay ister.
- Gerçek veriye dokunan bir işlem, önce evde denenmeden şirket sunucusunda çalıştırılmaz.

## Kendi betiğini yazmak (Metin)
Bu bölümü ilk betiğinizi yazarken birlikte dolduracağız: dosya adı kuralı, ayarları nasıl okuyacağı, menüde nasıl göründüğü, örnek bir betik.
