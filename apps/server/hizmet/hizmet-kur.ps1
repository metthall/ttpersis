<#
 TT Persis sunucusunu "Görev Zamanlayıcı" ile kurar: Windows açılınca, kimse oturum açmadan, SYSTEM hesabıyla kendiliğinden başlar.
 Çift tıklanan hizmet-kur.cmd bunu çalıştırır (yönetici izni ister). Dış program (NSSM vb.) GEREKMEZ.
 Seçenekler: -SadeceKontrol (hiçbir şey kurmaz, yalnız denetimleri yapar; yönetici gerekmez), -Evet (soru sormaz).
 Parola istemez/yazmaz: bağlantı ayarları depo klasöründeki .env.local içindedir.
#>
param([switch]$SadeceKontrol, [switch]$Evet, [string]$DepoKlasoru = "")
$ErrorActionPreference = "Continue"
. "$PSScriptRoot\ortak.ps1"
if (-not $DepoKlasoru) { $DepoKlasoru = Depo-Bul }
$hata = @(); $uyari = @()
function Tamam([string]$m) { Write-Host "   TAMAM: $m" -ForegroundColor Green }
function Sorun([string]$m) { $script:hata += $m; Write-Host "   SORUN: $m" -ForegroundColor Red }
function Dikkat([string]$m) { $script:uyari += $m; Write-Host "   UYARI: $m" -ForegroundColor Yellow }

Write-Host ""
Write-Host "TT Persis sunucusu: Windows açılışında otomatik başlatma kurulumu" -ForegroundColor White
Write-Host "Klasör: $DepoKlasoru"
if (-not $SadeceKontrol -and -not (Yonetici-Mi)) { Write-Host "Yönetici izni gerekiyor (hizmet-kur.cmd'ye çift tıklayın)." -ForegroundColor Red; exit 1 }

Write-Host ""; Write-Host "== Denetimler (hiçbir şey değişmez)" -ForegroundColor Cyan
# 1) ayar dosyası ve HTTPS
$envDosya = Join-Path $DepoKlasoru ".env.local"
if (-not (Test-Path $envDosya)) { Sorun ".env.local yok: veritabanı ve sertifika ayarları orada olmalı ($envDosya)." } else { Tamam ".env.local var." }
$dev = Env-Oku $DepoKlasoru "TT_DEV_HTTP"; $cert = Env-Oku $DepoKlasoru "TT_TLS_CERT"; $key = Env-Oku $DepoKlasoru "TT_TLS_KEY"
if ($dev -eq "1") { Sorun "TT_DEV_HTTP=1 açık (şifresiz deneme modu). Önce hizmet\sertifika-uret.cmd ile HTTPS'i kurun; otomatik başlatma yalnız HTTPS ile kurulur." }
elseif (-not $cert -or -not $key) { Sorun "HTTPS ayarlı değil (TT_TLS_CERT / TT_TLS_KEY yok). Önce hizmet\sertifika-uret.cmd çalıştırın." }
elseif (-not (Test-Path $cert) -or -not (Test-Path $key)) { Sorun "TT_TLS_CERT / TT_TLS_KEY dosyaları bulunamadı (yol yanlış ya da silinmiş). sertifika-uret.cmd'yi yeniden çalıştırın." }
else { Tamam "HTTPS ayarlı ve sertifika dosyaları var." }
$port = Env-Oku $DepoKlasoru "TT_SERVER_PORT"; if (-not $port) { $port = "8443" }
$portSayi = 0; if (-not [int]::TryParse($port, [ref]$portSayi)) { Sorun "TT_SERVER_PORT sayı olmalı." }
foreach ($ad in @("TT_PG_PASSWORD")) { if (-not (Env-Oku $DepoKlasoru $ad)) { Sorun ".env.local içinde $ad yok." } }

# 2) Node, paketler
$nodeKomut = Get-Command node -ErrorAction SilentlyContinue
$nodeKlasor = ""
if (-not $nodeKomut) { Sorun "Node.js bulunamadı." }
else {
  $nodeKlasor = Split-Path $nodeKomut.Source
  Tamam "Node.js: $($nodeKomut.Source)"
  if (-not (Sistem-Erisimi $nodeKomut.Source $false)) { Sorun "SYSTEM hesabı node.exe'ye erişemiyor ($($nodeKomut.Source)). Node.js'i 'C:\Program Files\nodejs' altına tüm kullanıcılar için kurun." }
  elseif ($nodeKomut.Source -like "$env:USERPROFILE*") { Dikkat "Node.js kullanıcı klasörünüzde kurulu; SYSTEM erişemeyebilir. 'C:\Program Files\nodejs' altına kurulması önerilir." }
  if (-not (Test-Path (Join-Path $nodeKlasor "npm.cmd"))) { Sorun "npm.cmd Node.js klasöründe yok ($nodeKlasor)." }
}
if (-not (Test-Path (Join-Path $DepoKlasoru "node_modules"))) { Sorun "node_modules yok: önce 'npm install' çalıştırın." } else { Tamam "Paketler kurulu (node_modules)." }

# 3) SYSTEM erişimi: depo, ayar, anahtar, yedek
if (-not (Sistem-Erisimi $DepoKlasoru $true)) { Sorun "SYSTEM hesabı depo klasörüne yazamıyor (kayit\ günlükleri için gerekli): $DepoKlasoru" } else { Tamam "SYSTEM depo klasörüne erişebiliyor." }
if ((Test-Path $envDosya) -and -not (Sistem-Erisimi $envDosya $false)) { Sorun "SYSTEM hesabı .env.local dosyasını okuyamıyor." }
if ($key -and (Test-Path $key)) { if (Sistem-Erisimi $key $false) { Tamam "SYSTEM sertifika anahtarını okuyabiliyor." } else { Sorun "SYSTEM hesabı sertifika anahtarını okuyamıyor ($key). icacls ile SYSTEM'e okuma izni verin ya da sertifika-uret.cmd'yi yeniden çalıştırın." } }
$yedek = Env-Oku $DepoKlasoru "TT_YEDEK_KLASOR"
if (-not $yedek) { Dikkat "TT_YEDEK_KLASOR tanımlı değil: sunucu yedek ALMAYACAK (güncelleme aracı da yedeksiz durur). .env.local'a ekleyin (docs/sunucu/yedek-guncelleme.md §3)." }
elseif (-not (Test-Path $yedek)) { Dikkat "Yedek klasörü yok ($yedek); ilk yedekte oluşturulur, üst klasöre SYSTEM'in yazabildiğinden emin olun." }
elseif (-not (Sistem-Erisimi $yedek $true)) { Sorun "SYSTEM hesabı yedek klasörüne yazamıyor ($yedek)." } else { Tamam "SYSTEM yedek klasörüne yazabiliyor." }
$kopya = Env-Oku $DepoKlasoru "TT_YEDEK_KOPYA_KLASOR"
if ($kopya) {
  $kopyaSorunlu = $false
  if ($kopya.StartsWith("\\")) { Dikkat "İkinci yedek kopyası ağ paylaşımında ($kopya). Görev SYSTEM ile çalışır ve ağda 'BILGISAYARADI`$' hesabıyla görünür: paylaşıma bu bilgisayar hesabına yazma izni verilmelidir; aksi halde kopya başarısız olur (yedek yine alınır, uyarı verilir)."; $kopyaSorunlu = $true }
  else {
    try {
      $sur = [System.IO.DriveInfo]::new($kopya.Substring(0, 1))
      if ($sur.DriveType -eq "Network") { Dikkat "İkinci yedek kopyası eşlenmiş ağ sürücüsünde ($kopya). Sürücü eşlemeleri oturuma özeldir, SYSTEM göremez: UNC yolunu (\\sunucu\paylaşım) kullanın."; $kopyaSorunlu = $true }
      elseif ($sur.IsReady -and $sur.VolumeLabel -like "*Google*") { Dikkat "İkinci yedek kopyası Google Drive sürücüsünde ($kopya). Bu sürücü yalnız oturum açmış kullanıcının programında vardır; SYSTEM erişemez. Çözüm: kopya klasörünü yerel bir klasör yapın (ör. D:\HRStudioKopya) ve Google Drive'a o klasörü eşitleyin (docs/sunucu/yedek-guncelleme.md §5b)."; $kopyaSorunlu = $true }
    } catch { }
    if (-not $kopyaSorunlu -and $kopya -like "*\Google Drive*") { Dikkat "İkinci yedek kopyası Google Drive klasöründe görünüyor ($kopya); SYSTEM erişemeyebilir. Yerel klasör + Drive eşitleme önerilir (docs/sunucu/yedek-guncelleme.md §5b)." }
    if (-not $kopyaSorunlu -and (Test-Path $kopya) -and -not (Sistem-Erisimi $kopya $true)) { Dikkat "SYSTEM hesabı ikinci kopya klasörüne yazamıyor ($kopya)." }
  }
}

# 4) PostgreSQL hizmeti
$pgHost = Env-Oku $DepoKlasoru "TT_PG_HOST"; if (-not $pgHost) { $pgHost = "127.0.0.1" }
$pgHizmetleri = @(Get-Service | Where-Object { $_.Name -like "postgresql*" })
if ($pgHost -in @("127.0.0.1", "localhost", "::1")) {
  if ($pgHizmetleri.Count -eq 0) { Dikkat "Bu bilgisayarda postgresql* adlı Windows hizmeti bulunamadı; veritabanı başka bir yolla açılıyor olabilir. Sunucu görevi, açılışta PostgreSQL'e bağlanabilene kadar bekler/yeniden dener." }
  else {
    foreach ($h in $pgHizmetleri) {
      Tamam "PostgreSQL hizmeti: $($h.Name) ($($h.Status), başlangıç: $($h.StartType))"
      if ($h.StartType -ne "Automatic") { Dikkat "$($h.Name) hizmeti 'Otomatik' değil: bilgisayar açılınca PostgreSQL başlamaz. services.msc'den 'Otomatik' yapın." }
    }
  }
} else { Tamam "Veritabanı başka bilgisayarda ($pgHost); açılışta ona bağlanabilene kadar beklenir." }

# 5) port
if ($portSayi -gt 0) {
  $g = Get-ScheduledTask -TaskName $script:GorevAdi -ErrorAction SilentlyContinue
  $d = Port-Dinleyen $portSayi
  if ($d -and -not ($g -and $g.State -eq "Running")) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($d.OwningProcess)" -ErrorAction SilentlyContinue
    $ad = if ($p) { "$($p.Name) (işlem $($p.ProcessId))" } else { "işlem $($d.OwningProcess)" }
    Sorun "Port $portSayi şu an dolu: $ad. Sunucuyu elle açtığınız pencere varsa onu KAPATIN (Ctrl+C, sonra pencereyi kapatın) ve bu kurulumu yeniden çalıştırın. Ben süreç öldürmem."
  } elseif ($d) { Tamam "Port $portSayi mevcut TT Persis görevi tarafından kullanılıyor (yeniden kurulumda görev önce durdurulur)." }
  else { Tamam "Port $portSayi boş." }
}

Write-Host ""
if ($hata.Count -gt 0) {
  Write-Host "KURULUM YAPILMADI: $($hata.Count) sorun var (yukarıda SORUN satırları). Düzeltip tekrar çalıştırın. Hiçbir şey değiştirilmedi." -ForegroundColor Red
  exit 1
}
if ($SadeceKontrol) { Write-Host "Denetimler tamam (-SadeceKontrol: hiçbir şey kurulmadı)." -ForegroundColor Green; exit 0 }

Write-Host "Kurulacak:" -ForegroundColor White
Write-Host "  - Görev '$($script:GorevAdi)': bilgisayar açılınca (30 sn sonra) SYSTEM hesabıyla sunucuyu başlatır; çökerse 1 dakika sonra yeniden başlatır (süre sınırı yok)."
Write-Host "  - Görev '$($script:SaglikGorevAdi)': 5 dakikada bir sunucunun HTTPS sağlığına bakar; yanıt vermezse sunucuyu yeniden başlatır."
Write-Host "  - Günlük: $DepoKlasoru\kayit\sunucu.log (10 MB'ta döner, 5 dosya tutulur)."
Write-Host "  Güvenlik duvarı, veritabanı ve yedeklere DOKUNULMAZ."
if (-not $Evet) { $c = Read-Host "Kurulsun mu? (E/H)"; if ($c -notmatch '^(e|evet|y|yes)$') { Write-Host "Vazgeçildi. Hiçbir şey değiştirilmedi."; exit 0 } }

# --- kurulum
$calistir = Join-Path $PSScriptRoot "hizmet-calistir.cmd"
$mevcut = Get-ScheduledTask -TaskName $script:GorevAdi -ErrorAction SilentlyContinue
if ($mevcut) { Write-Host "Önceki görev bulundu; durdurulup yenisi kuruluyor."; if (-not (Sunucuyu-Durdur $DepoKlasoru $portSayi)) { Write-Host "Port hâlâ dolu; durum: elle açık sunucu olabilir. Kapatıp yeniden deneyin." -ForegroundColor Red; exit 1 } }
$eylem = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"`"$calistir`" `"$nodeKlasor`"`"" -WorkingDirectory $DepoKlasoru
$tetik = New-ScheduledTaskTrigger -AtStartup; $tetik.Delay = "PT30S"
$yetkili = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$ayar = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $script:GorevAdi -Action $eylem -Trigger $tetik -Principal $yetkili -Settings $ayar -Description "TT Persis bordro sunucusu (HTTPS); Windows açılışında başlar." -Force | Out-Null

$saglikBetik = Join-Path $PSScriptRoot "saglik-kontrol.ps1"
$sEylem = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$saglikBetik`" -DepoKlasoru `"$DepoKlasoru`""
$sTetik = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 7300)
$sAyar = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName $script:SaglikGorevAdi -Action $sEylem -Trigger $sTetik -Principal $yetkili -Settings $sAyar -Description "TT Persis sunucusu sağlık kontrolü (5 dakikada bir)." -Force | Out-Null
Write-Host "Görevler kaydedildi." -ForegroundColor Green

Start-ScheduledTask -TaskName $script:GorevAdi
Write-Host "Sunucu başlatıldı; HTTPS sağlık denetimi bekleniyor (en çok 90 sn)..."
$s = Saglik-Bekle $DepoKlasoru 90
if ($s.ok) {
  Write-Host "SONUÇ: Sunucu çalışıyor ve HTTPS sağlık denetimi başarılı. Bilgisayar yeniden başlayınca kendiliğinden açılacak." -ForegroundColor Green
  Write-Host "Test: bilgisayarı yeniden başlatın, oturum AÇMADAN bir başka bilgisayardan https://$($env:COMPUTERNAME.ToLower()):$port/uygulama/ adresini deneyin."
  exit 0
}
Write-Host "SONUÇ: Görev kuruldu ama sunucu 90 sn içinde sağlıklı yanıt vermedi ($($s.mesaj))." -ForegroundColor Red
$log = Join-Path $DepoKlasoru "kayit\sunucu.log"
if (Test-Path $log) { Write-Host "Günlüğün son satırları ($log):"; Get-Content $log -Tail 15 -Encoding UTF8 | ForEach-Object { Write-Host "   $_" } }
Write-Host "Düzelmezse hizmet-kaldir.cmd ile kaldırıp elle 'npm run server' ile hatayı görebilirsiniz."
exit 1
