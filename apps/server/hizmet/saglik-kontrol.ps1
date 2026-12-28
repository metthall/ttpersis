<#
 Sağlık kontrolü (hizmet-kur.cmd'nin kaydettiği 'HRStudioSaglik' görevi 5 dakikada bir, SYSTEM hesabıyla çalıştırır).
 Sunucu HTTPS'te "ok" yanıtı vermezse sunucu görevini yeniden başlatır ve olayı Windows olay günlüğüne (Uygulama, kaynak HRStudioSaglik) yazar.
 Sertifika doğrulaması KAPATILMAZ (şirket kökü varsa ona güvenilir). Açılıştan sonraki ilk 4 dakikada denetim yapılmaz.
#>
param([string]$DepoKlasoru = "")
. "$PSScriptRoot\ortak.ps1"
if (-not $DepoKlasoru) { $DepoKlasoru = Depo-Bul }
$kaynak = "HRStudioSaglik"
if (-not [System.Diagnostics.EventLog]::SourceExists($kaynak)) { New-EventLog -LogName Application -Source $kaynak }
$g = Get-ScheduledTask -TaskName $script:GorevAdi -ErrorAction SilentlyContinue
if (-not $g) { exit 0 }
$bilgi = Get-ScheduledTaskInfo -TaskName $script:GorevAdi
if ($g.State -eq "Running" -and $bilgi.LastRunTime -gt (Get-Date).AddMinutes(-4)) { exit 0 }
$node = (Get-Command node -ErrorAction SilentlyContinue)
if (-not $node) { Write-EventLog -LogName Application -Source $kaynak -EventId 1002 -EntryType Warning -Message "Sağlık kontrolü: node bulunamadı."; exit 1 }
$c = (& $node.Source (Join-Path $DepoKlasoru "apps\server\scripts\saglik-https.mjs") 2>&1 | Out-String).Trim()
$ok = $false; try { $ok = [bool]($c | ConvertFrom-Json).ok } catch { }
if ($ok) {
  # Python yardımcı programı (Excel/PDF/PDKS) eksikse günde bir kez olay günlüğüne uyarı yaz (sunucu yeniden BAŞLATILMAZ; çözüm python-kur.cmd).
  try {
    $pk = (& $node.Source (Join-Path $DepoKlasoru "apps\server\scripts\python-kur.mjs") --kontrol 2>&1 | Out-String).Trim() | ConvertFrom-Json
    $damga = Join-Path $DepoKlasoru "kayit\python-uyari.damga"
    if (-not $pk.ok -and (-not (Test-Path $damga) -or (Get-Item $damga).LastWriteTime -lt (Get-Date).AddDays(-1))) {
      New-Item -ItemType Directory -Force (Split-Path $damga) | Out-Null; Set-Content $damga (Get-Date -Format o)
      Write-EventLog -LogName Application -Source $kaynak -EventId 1003 -EntryType Warning -Message "Excel/PDF/PDKS yardımcı programı (Python) kurulu değil; hizmet klasöründeki python-kur.cmd çalıştırılmalı."
    }
  } catch { }
  exit 0
}
Write-EventLog -LogName Application -Source $kaynak -EventId 1001 -EntryType Warning -Message "Sağlık kontrolü başarısız ($c); sunucu yeniden başlatılıyor."
$port = 8443; $p = Env-Oku $DepoKlasoru "TT_SERVER_PORT"; if ($p) { [int]::TryParse($p, [ref]$port) | Out-Null }
Sunucuyu-Durdur $DepoKlasoru $port | Out-Null
Start-ScheduledTask -TaskName $script:GorevAdi
exit 1
