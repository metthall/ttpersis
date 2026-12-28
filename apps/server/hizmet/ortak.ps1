# TT Persis hizmet betikleri için ortak işlevler (nokta ile yüklenir: . "$PSScriptRoot\ortak.ps1"). Değerleri EKRANA YAZMAZ.
$script:GorevAdi = "HRStudioSunucu"
$script:SaglikGorevAdi = "HRStudioSaglik"

function Depo-Bul { return (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path }

function Env-Oku([string]$depo, [string]$ad) {
  $v = [Environment]::GetEnvironmentVariable($ad)
  if ($v) { return $v.Trim() }
  $d = Join-Path $depo ".env.local"
  if (Test-Path $d) {
    foreach ($s in Get-Content $d -Encoding UTF8) {
      if ($s -match "^\s*$([regex]::Escape($ad))\s*=\s*(.*?)\s*$") { return $Matches[1].Trim('"', "'") }
    }
  }
  return ""
}

function Yonetici-Mi {
  return ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# SYSTEM hesabı bu yola okuyabilir/yazabilir mi? (SYSTEM; SYSTEM, Yöneticiler, Kullanıcılar, Kimliği Doğrulanmış Kullanıcılar veya Herkes izinlerinden birini taşır)
function Sistem-Erisimi([string]$yol, [bool]$yazma) {
  try { $acl = Get-Acl -LiteralPath $yol -ErrorAction Stop } catch { return $false }
  $hak = if ($yazma) { [System.Security.AccessControl.FileSystemRights]::WriteData } else { [System.Security.AccessControl.FileSystemRights]::ReadData }
  $sidler = @("S-1-5-18", "S-1-5-32-544", "S-1-5-32-545", "S-1-5-11", "S-1-1-0")
  foreach ($a in $acl.Access) {
    if ($a.AccessControlType -ne "Allow") { continue }
    try { $sid = $a.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } catch { continue }
    if (($sidler -contains $sid) -and (($a.FileSystemRights -band $hak) -ne 0)) { return $true }
  }
  return $false
}

function Port-Dinleyen([int]$port) {
  try { return Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop | Select-Object -First 1 } catch { return $null }
}

# Görev durdurulunca portu hâlâ tutan, DEPO klasörüne ait artık süreç varsa (görevin kendi çocuğu) sonlandırır. Başkasının sürecine dokunmaz.
function Sunucuyu-Durdur([string]$depo, [int]$port) {
  $g = Get-ScheduledTask -TaskName $script:GorevAdi -ErrorAction SilentlyContinue
  if ($g -and $g.State -eq "Running") { Stop-ScheduledTask -TaskName $script:GorevAdi -ErrorAction SilentlyContinue }
  $bitis = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $bitis -and (Port-Dinleyen $port)) { Start-Sleep -Seconds 1 }
  $d = Port-Dinleyen $port
  if ($d) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($d.OwningProcess)" -ErrorAction SilentlyContinue
    if ($p -and $p.Name -like "node*" -and $p.CommandLine -like "*$depo*") {
      Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 2
    }
  }
  return -not (Port-Dinleyen $port)
}

function Saglik-Bekle([string]$depo, [int]$saniye) {
  $node = (Get-Command node -ErrorAction Stop).Source
  $bitis = (Get-Date).AddSeconds($saniye)
  $son = ""
  while ((Get-Date) -lt $bitis) {
    $c = (& $node (Join-Path $depo "apps\server\scripts\saglik-https.mjs") 2>&1 | Out-String).Trim()
    $son = $c
    try { if (($c | ConvertFrom-Json).ok) { return @{ ok = $true; mesaj = $c } } } catch { }
    Start-Sleep -Seconds 3
  }
  return @{ ok = $false; mesaj = $son }
}
