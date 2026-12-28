<# TT Persis otomatik başlatma görevlerini durdurup kaldırır (veritabanına, yedeklere, güvenlik duvarına DOKUNMAZ). Çift tıklanan hizmet-kaldir.cmd çalıştırır. -Evet: soru sormaz. #>
param([switch]$Evet, [string]$DepoKlasoru = "")
$ErrorActionPreference = "Continue"
. "$PSScriptRoot\ortak.ps1"
if (-not $DepoKlasoru) { $DepoKlasoru = Depo-Bul }
if (-not (Yonetici-Mi)) { Write-Host "Yönetici izni gerekiyor (hizmet-kaldir.cmd'ye çift tıklayın)." -ForegroundColor Red; exit 1 }
$g = Get-ScheduledTask -TaskName $script:GorevAdi -ErrorAction SilentlyContinue
$s = Get-ScheduledTask -TaskName $script:SaglikGorevAdi -ErrorAction SilentlyContinue
if (-not $g -and -not $s) { Write-Host "Kurulu TT Persis görevi yok; yapılacak bir şey yok."; exit 0 }
Write-Host "Kaldırılacak: '$($script:GorevAdi)' (sunucu otomatik başlatma) ve '$($script:SaglikGorevAdi)' (sağlık kontrolü). Çalışan sunucu durdurulur."
if (-not $Evet) { $c = Read-Host "Kaldırılsın mı? (E/H)"; if ($c -notmatch '^(e|evet|y|yes)$') { Write-Host "Vazgeçildi."; exit 0 } }
$port = 8443; $p = Env-Oku $DepoKlasoru "TT_SERVER_PORT"; if ($p) { [int]::TryParse($p, [ref]$port) | Out-Null }
if ($s) { Stop-ScheduledTask -TaskName $script:SaglikGorevAdi -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName $script:SaglikGorevAdi -Confirm:$false }
if ($g) { $bos = Sunucuyu-Durdur $DepoKlasoru $port; Unregister-ScheduledTask -TaskName $script:GorevAdi -Confirm:$false; if (-not $bos) { Write-Host "UYARI: Port $port hâlâ dolu; sunucu süreci elle kapatılmalı." -ForegroundColor Yellow } }
Write-Host "Kaldırıldı. Sunucu artık Windows açılışında başlamaz (elle 'npm run server' ile açabilirsiniz). Güvenlik duvarı kuralı için guvenlik-duvari-kaldir.cmd." -ForegroundColor Green
