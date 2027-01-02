# ops — sunucu işletimi

**Access raporlama:** Kurulum menüsü **9 → 17** (`access-kur`) firma/ücret kapsamlı salt okunur hesap açar; **9 → 18** (`access-kapat`) girişi kapatır ve oturumları keser. Parola dosyaya yazılmaz. Gerçek sunucuda henüz denenmedi; güncelleme akışı değişmez. [Kurulum ve Access bağlantısı](../docs/sunucu/access-raporlama.md).

Sunucuyu kuran, çalıştıran, yedekleyen ve güncelleyen her şey burada. Kökteki `ttpersis.cmd` bu klasördeki `ttpersis.ps1` menüsünü açar.

| Yol | Ne |
|---|---|
| `ttpersis.ps1` | Tüm menü ve işletim işleri (durum, hizmet, yedek, geri yükleme, güncelleme, günlük, eve alma, kurulum/onarım) |
| `custom/` | **Kendi betiklerin.** `.ps1` ve `.cmd` dosyaları menüde "Özel betikler" altında otomatik listelenir |

**Durum:** menünün 9 maddesi yazıldı. Windows'ta (PowerShell 5.1) yalnız salt okunur maddeler denendi (`durum`, `log`, `ayar`, `ozel` listesi; 29 Aralık 2026); **diğerleri henüz denenmedi**. Çalışanlar: `durum`, `log`, `ayar`, `ozel`, `baslat|durdur|yeniden` (TTPersis hizmeti, yönetici), `yedek` (şifreli yedek), `geri-yukle` (yedeği deneme veritabanında sınar; canlıya dokunmaz), `guncelle`, `eve-al`, `kur`. Güncelleme, hizmet kurulumları ve güvenlik duvarı da **aynı dosyadadır**. Güncelleme maddesi sunucu hizmetini durdurup başlatır; bu yol henüz denenmedi. Eve alma `apps/server/scripts/` araçlarını çağırır. Eski `hizmet/` klasörü kaldırıldı. Sözdizimi Linux'ta PowerShell 7 ve Windows'ta PowerShell 5.1 ile doğrulandı. `TTPersisDb` veritabanı hizmeti Kurulum menüsündedir (7 denetim, 8 kur, 9 kaldır). `TTPersis` sunucu hizmeti (WinSW) aynı menüdedir (1 denetim, 2 kur/onar, 6 kaldır; geçici adla gerçek hizmet olarak denendi). Eski sistemin `HRStudio*` görevlerine dokunulmaz. Otomatik yedek (her gün 20:00) aynı menüde 10. maddeyle açılır; zamanlamayı sunucu hizmeti yapar. Yedeklerin Google Drive kopyası 11. maddeyle açılır, 12. maddeyle kapanır (`TTPersis-DriveCopy` görevi; server makinede çalışıyor). Yerel yapay zekâ modeli 15. maddeyle kurulur, 16. maddeyle kaldırılır (`TTPersisModel` hizmeti; gerçek Windows'ta henüz denenmedi, `docs/yapay-zeka.md`). Tasarım: `docs/sunucu/mimari.md`.
Komut satırı: `ttpersis durum`, `ttpersis log 100 -f`, `ttpersis ayar`, `ttpersis ozel <ad>`, `ttpersis yedek`, `ttpersis geri-yukle`, `ttpersis baslat|durdur|yeniden`, `ttpersis guncelle`, `ttpersis eve-al`, `ttpersis kur`.

## Kurallar
- Yeni işletim betiği buraya girer. `apps/server/scripts/` uygulamanın iç Node araçlarıdır; oraya yeni betik konmaz, el ile çalışılmaz.
- Parola ve anahtar betiğe yazılmaz; `config\secrets\` altından okunur.
- Tehlikeli işler (geri yükleme, güncelleme, yeniden başlatma) onay ister.
- Gerçek veriye dokunan bir işlem, önce evde denenmeden şirket sunucusunda çalıştırılmaz.

## Kendi betiğini yazmak (Metin)
Bu bölümü ilk betiğinizi yazarken birlikte dolduracağız: dosya adı kuralı, ayarları nasıl okuyacağı, menüde nasıl göründüğü, örnek bir betik.
