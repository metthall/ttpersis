<#
 TT Persis sunucusunu GitHub'daki son sürüme günceller (sunucu bilgisayarında çift tıklanan guncelle.cmd bunu çalıştırır).
 Sıra: önkontrol (dal, yerel değişiklik, bağlı kullanıcı) -> şifreli yedek + doğrulama -> git (yalnız ileri sarma) -> npm ci (gerekirse)
       -> web:build -> sunucuyu durdur -> db:migrate -> başlat -> sağlık denetimi.
 Güvenlik: parola/anahtar hiçbir yere yazılmaz (ayarlar .env.local'dan okunur, ekrana basılmaz). Yedek yoksa/doğrulanamazsa HİÇBİR ŞEY değişmez.
 Hata olursa: veritabanına dokunulmadan önceyse eski sürüme DÖNER; veritabanı değiştikten sonraysa OTOMATİK GERİ YÜKLEME YAPMAZ, yedekten dönüş adımlarını gösterir.
 Kullanım:   .\guncelle.ps1            (sorarak)        .\guncelle.ps1 -Evet   (sormadan)      .\guncelle.ps1 -SadeceKontrol  (hiçbir şeyi değiştirmez)
#>
param(
  [string]$DepoKlasoru = "",
  [string]$Dal = "",   # boşsa: klasörün bulunduğu dal (yalnız main ya da claude/server kabul edilir)
  [string]$HizmetAdi = "HRStudioSunucu",
  [switch]$Evet,
  [switch]$SadeceKontrol,
  [switch]$Yukseltilmis      # kendi kendini yönetici olarak yeniden başlattıysa (içeriden verilir; tekrar yükseltmeyi önler)
)
$ErrorActionPreference = "Continue"
. "$PSScriptRoot\ortak.ps1"
if (-not $DepoKlasoru) { $DepoKlasoru = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path }
Set-Location $DepoKlasoru
$kayitKlasoru = Join-Path $DepoKlasoru "kayit"
New-Item -ItemType Directory -Force $kayitKlasoru | Out-Null
$gunluk = Join-Path $kayitKlasoru ("guncelle-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
try { Start-Transcript -Path $gunluk -Force | Out-Null } catch { }

function Baslik([string]$m) { Write-Host ""; Write-Host "== $m" -ForegroundColor Cyan }
function Tamam([string]$m) { Write-Host "   $m" -ForegroundColor Green }
function Uyari([string]$m) { Write-Host "   UYARI: $m" -ForegroundColor Yellow }
function Dur([string]$m, [int]$kod = 1) {
  Write-Host ""; Write-Host "DURDU: $m" -ForegroundColor Red
  Write-Host "Günlük dosyası: $gunluk" -ForegroundColor DarkGray
  try { Stop-Transcript | Out-Null } catch { }
  exit $kod
}
# Yönetici olarak yeniden başlatır: yeni (yükseltilmiş) pencere, iş bitince "bir tuşa basın" diyerek AÇIK KALIR (sonuç okunabilsin). Bu pencere sonucu beklemez-bekler, sonra kapanır.
function Yukselt([string]$neden) {
  Write-Host ""; Write-Host "   $neden" -ForegroundColor Yellow
  if ($Yukseltilmis) { Dur "Yönetici olarak yeniden başlatıldı ama yine de gerekli izin alınamadı. guncelle.cmd dosyasına SAĞ tıklayıp 'Yönetici olarak çalıştır' deyin." }
  Write-Host "   Yönetici izni isteniyor: açılan 'değişiklik yapmasına izin vermek istiyor musunuz?' kutusuna EVET deyin. Güncelleme yeni açılan pencerede sürecek." -ForegroundColor Yellow
  $arg = "/c chcp 65001 >nul & powershell -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Yukseltilmis -DepoKlasoru `"$DepoKlasoru`" -Dal `"$Dal`" -HizmetAdi `"$HizmetAdi`"" + $(if ($Evet) { " -Evet" } else { "" }) + " & echo. & pause"
  try { Stop-Transcript | Out-Null } catch { }
  try {
    $pr = Start-Process -FilePath "cmd.exe" -ArgumentList $arg -Verb RunAs -Wait -PassThru -ErrorAction Stop
    exit 0
  } catch {
    Write-Host ""
    Write-Host "DURDU: Yönetici izni verilmedi (kutuda Hayır dendi ya da bu hesap yönetici değil). Hiçbir şey değiştirilmedi." -ForegroundColor Red
    Write-Host "Çözüm: guncelle.cmd dosyasına sağ tıklayın > 'Yönetici olarak çalıştır'; yönetici şifresi isterse bilgisayarın yöneticisine yaptırın." -ForegroundColor Yellow
    exit 1
  }
}
function Sor([string]$soru) {
  if ($Evet) { Write-Host "   $soru -> Evet (-Evet verildi)"; return $true }
  $c = Read-Host "   $soru (E/H)"
  return ($c -match '^(e|evet|y|yes)$')
}
# .env.local (varsa) ve ortam değişkenlerinden tek değer okur; DEĞER EKRANA YAZILMAZ.
function EnvOku([string]$ad) {
  $v = [Environment]::GetEnvironmentVariable($ad)
  if ($v) { return $v.Trim() }
  $d = Join-Path $DepoKlasoru ".env.local"
  if (Test-Path $d) {
    foreach ($s in Get-Content $d -Encoding UTF8) {
      if ($s -match "^\s*$([regex]::Escape($ad))\s*=\s*(.*?)\s*$") { return $Matches[1].Trim('"', "'") }
    }
  }
  return ""
}
function Npm { & npm.cmd @args 2>&1 | Out-Host; return [int]$LASTEXITCODE }
function Saglik([int]$saniye, [string]$adres, [int]$beklenenSema) {
  # Denetim NODE ile yapılır (saglik-https.mjs): yalnız 127.0.0.1, HTTPS'te GERÇEK sertifika doğrulamasıyla (şirket kökü varsa ona güvenir).
  # (Eskiden Invoke-RestMethod + ServerCertificateValidationCallback kullanılıyordu: Windows PowerShell 5.1'de o geri çağrı runspace'siz iş parçacığında çalışıp
  #  "Gönderme işleminde beklenmeyen hata oluştu" ile HER ZAMAN düşüyordu; sunucu sağlıklı olsa bile.)
  $betik = Join-Path $DepoKlasoru "apps\server\scripts\saglik-https.mjs"
  $bitis = (Get-Date).AddSeconds($saniye)
  $son = ""
  $baglandi = $false      # sunucudan geçerli bir JSON yanıt alındı mı (yanıt yoksa denetim aracı mı, sunucu mu sorunlu ayırt edilemez)
  while ((Get-Date) -lt $bitis) {
    $c = (& node $betik ([string][int]$script:port) 2>&1 | Out-String).Trim()
    try {
      $r = $c | ConvertFrom-Json
      if ($r.ok -and ($beklenenSema -le 0 -or [int]$r.sema -eq $beklenenSema)) { return @{ ok = $true; baglandi = $true; mesaj = "sağlık: ok, şema $($r.sema)" } }
      if ($r.durum) { $baglandi = $true; $son = "durum=$($r.durum) şema=$($r.sema) beklenen=$($r.beklenen)" } else { $son = if ($r.mesaj) { [string]$r.mesaj } else { $c } }
    } catch { $son = $c }
    Start-Sleep -Seconds 3
  }
  return @{ ok = $false; baglandi = $baglandi; mesaj = $son }
}
function Yardimci([string]$komut) {
  $c = & node (Join-Path $DepoKlasoru "apps\server\scripts\guncelle-yardimci.mjs") $komut 2>&1 | Out-String
  try { return ($c.Trim() | ConvertFrom-Json) } catch { return [pscustomobject]@{ durum = "hata"; mesaj = $c.Trim() } }
}

Write-Host "TT Persis sunucu güncelleme aracı" -ForegroundColor White
Write-Host "Klasör: $DepoKlasoru"

# ---------------------------------------------------------------- 1) ÖNKONTROL (hiçbir şey değişmez)
Baslik "1/8 Önkontrol"
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Dur "git kurulu değil. Önce Git for Windows kurulmalı." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Dur "Node.js kurulu değil." }
if (-not (Test-Path (Join-Path $DepoKlasoru ".git"))) { Dur "Bu klasör bir git deposu değil: $DepoKlasoru" }
$simdikiDal = (& git rev-parse --abbrev-ref HEAD 2>$null | Out-String).Trim()
if (-not $Dal) {
  if ($simdikiDal -in @("main", "claude/server")) { $Dal = $simdikiDal } else { Dur "Bu klasör '$simdikiDal' dalında; güncelleme yalnız 'main' ya da 'claude/server' dalında çalışır. Hiçbir şey değiştirilmedi." }
}
if ($simdikiDal -ne $Dal) { Dur "Bu klasör '$simdikiDal' dalında; güncelleme yalnız '$Dal' dalında çalışır. Hiçbir şey değiştirilmedi." }
$degisen = (& git status --porcelain --untracked-files=no 2>$null | Out-String).Trim()
# npm install package-lock.json'daki "peer" satırlarını siler; yalnız bu dosya değiştiyse geri al (başka değişiklik varsa aşağıda durulur)
if ($degisen) {
  $baska = @($degisen -split "`r?`n" | Where-Object { $_.Trim() -and ($_ -notmatch '^..\s+package-lock\.json$') })
  if ($baska.Count -eq 0) {
    Write-Host "package-lock.json yerelde değişmiş (npm install kaynaklı); eski haline alınıyor."
    & git checkout -- package-lock.json
    if ($LASTEXITCODE -ne 0) { Dur "package-lock.json geri alınamadı. Hiçbir şey değiştirilmedi." }
    $degisen = (& git status --porcelain --untracked-files=no 2>$null | Out-String).Trim()
  } else { $degisen = ($baska -join "`n") }
}
if ($degisen) { Dur "Bu bilgisayarda kaydedilmemiş yerel değişiklik var (aşağıdaki dosyalar). Güncelleme dosyalarınızı ezmesin diye durdum, hiçbir şey değiştirilmedi.`n$degisen" }
& cmd /c "git fetch origin $Dal 2>&1" | Out-Host
if ($LASTEXITCODE -ne 0) { Dur "GitHub'a ulaşılamadı (internet bağlantısını kontrol edin). Hiçbir şey değiştirilmedi." }
$eski = (& git rev-parse HEAD | Out-String).Trim()
$yeni = (& git rev-parse "origin/$Dal" | Out-String).Trim()
if ($eski -eq $yeni) { Tamam "Zaten güncel (son sürüm: $($eski.Substring(0,7))). Yapılacak bir şey yok."; try { Stop-Transcript | Out-Null } catch { }; exit 0 }
& git merge-base --is-ancestor $eski $yeni 2>$null
if ($LASTEXITCODE -ne 0) { Dur "Bu bilgisayardaki sürümde GitHub'da olmayan değişiklikler var; otomatik güncelleme yalnız düz ileri sarma yapar. Hiçbir şey değiştirilmedi." }
$kacDegisiklik = (& git rev-list --count "$eski..$yeni" | Out-String).Trim()
Tamam "Bu sürüm: $($eski.Substring(0,7))  ->  yeni sürüm: $($yeni.Substring(0,7))  ($kacDegisiklik değişiklik)"

$port = EnvOku "TT_SERVER_PORT"; if (-not $port) { $port = "8443" }
$dev = EnvOku "TT_DEV_HTTP"; $tls = EnvOku "TT_TLS_CERT"
$adres = $(if ($tls -and $dev -ne "1") { "https" } else { "http" }) + "://127.0.0.1:$port/api/saglik"
$yonetici = Yonetici-Mi
$hizmet = $null; $gorevHatasi = $null
try { $hizmet = Get-ScheduledTask -TaskName $HizmetAdi -ErrorAction Stop }
catch { if ($_.Exception.Message -notmatch "No MSFT_ScheduledTask|bulunamad|not found|does not exist") { $gorevHatasi = $_.Exception.Message } }   # erişim reddi gibi: görev VAR olabilir ama görünmüyor
$dinleyen = $null
try { $dinleyen = Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction Stop | Select-Object -First 1 } catch { }
$elleSunucu = $null
if ($gorevHatasi -and -not $yonetici) { Yukselt "Otomatik başlatma görevi bu pencereden görülemiyor (yönetici izni gerekiyor)." }
if ($hizmet -and -not $yonetici -and -not $SadeceKontrol) { Yukselt "Otomatik başlatma görevi ($HizmetAdi) bulundu; görevi durdurmak için yönetici izni gerekiyor." }
if ($hizmet) { Tamam "Otomatik başlatma görevi bulundu: $HizmetAdi ($($hizmet.State))" }
elseif ($dinleyen) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($dinleyen.OwningProcess)" -ErrorAction SilentlyContinue
  # Yönetici olmayan bir pencere başka hesabın (SYSTEM / yönetici) sürecinin komut satırını göremez: "yabancı program" DEĞİL, yükseltip yeniden bakılır.
  if (-not $yonetici -and (-not $p -or -not $p.CommandLine)) { Yukselt "Port $port'u dinleyen programın ne olduğu bu pencereden görülemiyor (yönetici izni gerekiyor)." }
  if ($p -and ($p.CommandLine -like "*$DepoKlasoru*" -or $p.CommandLine -like "*tsx*" -or $p.CommandLine -like "*apps\server*")) { $elleSunucu = $p; Tamam "Sunucu elle çalışıyor (işlem $($p.ProcessId)); güncellemede kapatılıp yeniden açılacak." }
  else { Dur "Port $port başka bir program tarafından kullanılıyor: $($dinleyen.OwningProcess) numaralı işlem ($($p.Name)); onu kapatmadım. Hiçbir şey değiştirilmedi. Bu sunucunun kendisiyse, hangi yolla başlatıldığını (komut satırı) yazıp bildirin." }
}
else { Tamam "Sunucu şu an çalışmıyor; güncellemeden sonra yeniden açılacak." }

$bag = Yardimci "baglanti"
if ($bag.durum -ne "ok") { Dur "Veritabanına bağlanılamadı ($($bag.mesaj)). Yedek alınamayacağı için durdum. Hiçbir şey değiştirilmedi." }
if ($bag.aktif -gt 0) {
  Uyari "Şu an bağlı görünen kullanıcı: $($bag.aktif) kişi ($($bag.kullanicilar -join ', ')). Güncelleme sırasında bağlantıları kesilir; kaydetmedikleri işlem kaybolabilir."
  if (-not (Sor "Yine de devam edilsin mi")) { Dur "Vazgeçildi. Hiçbir şey değiştirilmedi." 0 }
}
# Yedek ayarları: eksikse ne yazılacağını açıkça söyle (hiçbir şey değişmeden dur)
$eksikAyar = @()
$ykl = EnvOku "TT_YEDEK_KLASOR"; $ypr = EnvOku "TT_YEDEK_PAROLA"; $pgb = EnvOku "TT_PG_BIN"
if (-not $ykl) { $eksikAyar += "TT_YEDEK_KLASOR=D:\HRStudioYedek    (yedeklerin yazılacağı klasör; mümkünse ayrı bir disk)" }
if (-not $ypr -or $ypr.Length -lt 16) { $eksikAyar += "TT_YEDEK_PAROLA=...    (en az 16 karakterlik uzun bir parola; yedekleri şifreler, kaybederseniz yedekler açılamaz, güvenli bir yere not edin)" }
$pgDump = $null
if ($pgb) { $pgDump = Join-Path $pgb "pg_dump.exe"; if (-not (Test-Path $pgDump)) { $eksikAyar += "TT_PG_BIN=C:\Program Files\PostgreSQL\17\bin    (şu an yazılan klasörde pg_dump.exe yok: $pgb)" } }
elseif (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) { $eksikAyar += "TT_PG_BIN=C:\Program Files\PostgreSQL\17\bin    (PostgreSQL'in bin klasörü, içinde pg_dump.exe olan; sürüm numarasını kendi kurulumunuza göre yazın)" }
if ($eksikAyar.Count -gt 0) {
  Write-Host ""
  Write-Host "Yedek almadan güncelleme yapmam. $DepoKlasoru\.env.local dosyasını Not Defteri ile açıp şu satır(lar)ı ekleyin:" -ForegroundColor Yellow
  foreach ($e in $eksikAyar) { Write-Host "   $e" -ForegroundColor Yellow }
  Dur "Yedek ayarları eksik. Dosyayı kaydedip bu aracı yeniden çalıştırın. Hiçbir şey değiştirilmedi."
}
$oncekiSema = [int](Yardimci "sema").surum
Tamam "Veritabanı şema sürümü: $oncekiSema"
if ($SadeceKontrol) { Tamam "Önkontroller tamam (-SadeceKontrol: hiçbir şey değiştirilmedi)."; try { Stop-Transcript | Out-Null } catch { }; exit 0 }
if (-not (Sor "Güncelleme başlasın mı")) { Dur "Vazgeçildi. Hiçbir şey değiştirilmedi." 0 }

# ---------------------------------------------------------------- 2) YEDEK
Baslik "2/8 Şifreli yedek alınıyor ve doğrulanıyor"
$yedekKlasoru = EnvOku "TT_YEDEK_KLASOR"
if (-not $yedekKlasoru) { Dur "TT_YEDEK_KLASOR tanımlı değil; yedek almadan güncelleme yapmam. Hiçbir şey değiştirilmedi." }
$yedekBasla = Get-Date
$null = Npm run yedek -w "@bordro/server"
$yedekKod = $LASTEXITCODE
if ($yedekKod -ne 0 -and $yedekKod -ne 3) { Dur "Yedek alınamadı (kod $yedekKod). Yedek olmadan güncelleme yapmam. Hiçbir şey değiştirilmedi." }
if ($yedekKod -eq 3) { Uyari "Ana yedek alındı ama ikinci kopya (Google Drive / ağ klasörü) yazılamadı." }
$yedekDosya = Get-ChildItem -Path $yedekKlasoru -Filter "hrstudio-*.hryedek" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$shaVar = $yedekDosya -and (Test-Path ($yedekDosya.FullName + ".sha256"))
if (-not $yedekDosya -or -not $shaVar -or $yedekDosya.LastWriteTime -lt $yedekBasla.AddSeconds(-10) -or $yedekDosya.Length -le 0) {
  Dur "Yeni yedek dosyası bulunamadı ya da doğrulanamadı. Hiçbir şey değiştirilmedi."
}
Tamam "Yedek tamam ve doğrulandı: $($yedekDosya.Name) ($([math]::Round($yedekDosya.Length / 1MB, 1)) MB)"

# ---------------------------------------------------------------- yardımcı: eski sürüme dönüş (yalnız veritabanına dokunulmadan ÖNCE)
$npmCalisti = $false
$sunucuAcikti = ($hizmet -and $hizmet.State -eq "Running") -or ($null -ne $elleSunucu)
function SunucuBaslat {
  if ($hizmet) { Start-ScheduledTask -TaskName $HizmetAdi -ErrorAction Stop }
  else { Start-Process -FilePath "cmd.exe" -ArgumentList "/k", "title TT Persis Sunucu && npm run server" -WorkingDirectory $DepoKlasoru | Out-Null }
}
# Sağlık görevi 5 dakikada bir kapalı sunucuyu yeniden açar: güncelleme bitene kadar kapalı tutulur (yoksa göç sırasında sunucuyu açabilir).
$saglikKapatildi = $false
function SaglikKapat {
  $g = Get-ScheduledTask -TaskName $script:SaglikGorevAdi -ErrorAction SilentlyContinue
  if (-not $g -or $g.State -eq "Disabled") { return }
  Disable-ScheduledTask -TaskName $script:SaglikGorevAdi -ErrorAction Stop | Out-Null
  $script:saglikKapatildi = $true
  Stop-ScheduledTask -TaskName $script:SaglikGorevAdi -ErrorAction SilentlyContinue
}
function SaglikAc {
  if (-not $script:saglikKapatildi) { return }
  try { Enable-ScheduledTask -TaskName $script:SaglikGorevAdi -ErrorAction Stop | Out-Null; $script:saglikKapatildi = $false }
  catch { Uyari "Sağlık görevi yeniden açılamadı. Yönetici PowerShell'de çalıştırın: Enable-ScheduledTask -TaskName $script:SaglikGorevAdi" }
}
$durduruldu = $false
function SunucuDurdur {
  if ($script:durduruldu) { return }
  SaglikKapat
  if ($hizmet) {
    if (-not (Sunucuyu-Durdur $DepoKlasoru ([int]$port))) { throw "Sunucu durdurulamadı: port $port hâlâ dolu." }
  } elseif ($elleSunucu) {
    Stop-Process -Id $elleSunucu.ProcessId -Force -ErrorAction Stop
    Start-Sleep -Seconds 3
  }
  $script:durduruldu = $true
}
function GeriDon([string]$neden) {
  Write-Host ""; Write-Host "SORUN: $neden" -ForegroundColor Red
  Write-Host "Eski sürüme dönülüyor (veritabanına dokunulmadı)..." -ForegroundColor Yellow
  & cmd /c "git reset --hard $eski 2>&1" | Out-Host
  if ($npmCalisti) { $env:ELECTRON_SKIP_BINARY_DOWNLOAD = "1"; $null = Npm ci }
  $null = Npm run web:build
  if ($sunucuAcikti) {
    try { SunucuBaslat } catch { Uyari "Sunucu yeniden başlatılamadı: $($_.Exception.Message)" }
    $s = Saglik 60 $adres $oncekiSema
    if ($s.ok) { Tamam "Eski sürüm çalışıyor ($($s.mesaj))." } else { Uyari "Eski sürüm başlatıldı ama sağlık denetimi geçmedi ($($s.mesaj))." }
  }
  SaglikAc
  Dur "Güncelleme YAPILAMADI; eski sürüme dönüldü, veriler olduğu gibi. Yedek: $($yedekDosya.Name). Nedeni: $neden"
}
function YedektenDonusAdimlari {
  Write-Host ""
  Write-Host "YEDEKTEN DÖNÜŞ ADIMLARI (veritabanı güncelleme sırasında değişti; otomatik geri yükleme YAPILMADI):" -ForegroundColor Yellow
  Write-Host "  Güncelleme öncesi yedek: $($yedekDosya.FullName)"
  Write-Host "  1) Sunucuyu durdurun (otomatik başlatma görevi varsa: Stop-ScheduledTask -TaskName $HizmetAdi)."
  Write-Host "  2) PostgreSQL'de BOŞ yeni bir veritabanı açın (ör. hrstudio_geri; sahibi uygulama rolü)."
  Write-Host "  3) Depo klasöründe şunu çalıştırın (PowerShell): `$env:TT_PG_DENEME_DB='hrstudio_geri'; npm run geri-yukleme-denemesi -w @bordro/server -- '$($yedekDosya.FullName)'"
  Write-Host "  4) 'GERİ YÜKLEME PROVASI BAŞARILI' yazarsa .env.local içinde TT_PG_DATABASE değerini hrstudio_geri yapın."
  Write-Host "  5) Eski kod sürümüne dönmek için: git reset --hard $($eski.Substring(0,7)) ; npm ci ; npm run web:build ; sunucuyu başlatın."
  if ($script:saglikKapatildi) { Write-Host "  6) Sağlık görevi kapalı bırakıldı; sunucu düzelince açın: Enable-ScheduledTask -TaskName $script:SaglikGorevAdi" }
  Write-Host "  Ayrıntı: docs/sunucu/yedek-guncelleme.md > 'Güncelleme' bölümü. Eski veritabanı silinmez, yanında kalır."
}

# ---------------------------------------------------------------- 3) KOD
Baslik "3/8 Yeni sürüm indiriliyor (yalnız ileri sarma)"
& cmd /c "git merge --ff-only origin/$Dal 2>&1" | Out-Host
if ($LASTEXITCODE -ne 0) { & git merge --abort 2>$null; Dur "Yeni sürüm uygulanamadı (git ileri sarma başarısız). Hiçbir şey değişmedi." }
Tamam "Kod güncellendi: $($yeni.Substring(0,7))"

Baslik "4/8 Bağımlılıklar"
$bagDegisti = (& git diff --name-only $eski $yeni -- package-lock.json package.json "apps/*/package.json" "packages/*/package.json" | Out-String).Trim()
if ($bagDegisti -or -not (Test-Path (Join-Path $DepoKlasoru "node_modules"))) {
  # Çalışan sunucu node_modules içindeki programları (esbuild.exe) kilitler; Windows'ta npm ci onları silemez. Önce sunucu kapatılır.
  try { SunucuDurdur; Tamam "Sunucu paket kurulumu için durduruldu." } catch { GeriDon "Sunucu durdurulamadı: $($_.Exception.Message)" }
  $npmCalisti = $true
  # Sunucu bilgisayarında masaüstü uygulaması (Electron) çalıştırılmaz: Electron'un ~100 MB'lık programı indirilmez (indirme hatası/uyarısı da çıkmaz).
  $env:ELECTRON_SKIP_BINARY_DOWNLOAD = "1"
  if ((Npm ci) -ne 0) { GeriDon "npm ci başarısız oldu (bağımlılıklar kurulamadı)." }
  Tamam "npm ci tamam."
} else { Tamam "Bağımlılık dosyaları değişmedi; npm ci atlandı." }

Baslik "5/8 Web arayüzü derleniyor"
if ((Npm run web:build) -ne 0) { GeriDon "Web arayüzü derlenemedi." }
Tamam "Derleme tamam."

# Python yardımcı programı (Excel/PDF/PDKS): kuruluysa kütüphaneleri güncel tutar; kurulu değilse güncellemeyi DURDURMAZ, yalnız uyarır.
$pyKontrol = $null
try { $pyKontrol = (& node (Join-Path $DepoKlasoru "apps\server\scripts\python-kur.mjs") --kontrol 2>&1 | Out-String).Trim() | ConvertFrom-Json } catch { }
if ($pyKontrol -and $pyKontrol.ok) {
  $uvYol = (Get-Command uv -ErrorAction SilentlyContinue).Source
  if (-not $uvYol) { foreach ($a in @((Join-Path $DepoKlasoru ".araclar\uv\uv.exe"), (Join-Path $env:USERPROFILE ".local\bin\uv.exe"))) { if (Test-Path $a) { $uvYol = $a; break } } }
  if ($uvYol -and (Test-Path (Join-Path $DepoKlasoru "python\uv.lock"))) {
    $arac = Join-Path $DepoKlasoru ".araclar\python"; if (Test-Path $arac) { $env:UV_PYTHON_INSTALL_DIR = $arac }
    Push-Location (Join-Path $DepoKlasoru "python"); & $uvYol sync --frozen 2>&1 | Out-Host; $uvKod = $LASTEXITCODE; Pop-Location
    if ($uvKod -eq 0) { Tamam "Python kütüphaneleri güncel (uv sync)." } else { Uyari "Python kütüphaneleri güncellenemedi (uv sync). Güncelleme sürüyor; Excel/PDF için gerekirse python-kur.cmd dosyasını çalıştırın." }
  } else { Tamam "Python yardımcı programı kurulu." }
} else {
  Uyari "Excel / PDF / PDKS yardımcı programı (Python) kurulu değil. Güncelleme sürüyor; bu işlemlerin çalışması için hizmet klasöründeki python-kur.cmd dosyasına çift tıklayın (bir kez, internet gerekir)."
}

# ---------------------------------------------------------------- 4) DURDUR + GÖÇ
Baslik "6/8 Sunucu durduruluyor"
try { SunucuDurdur; Tamam "Sunucu durduruldu." } catch { GeriDon "Sunucu durdurulamadı: $($_.Exception.Message)" }

Baslik "7/8 Veritabanı güncelleniyor (göç)"
$goc = Npm run db:migrate
$sonraSema = [int](Yardimci "sema").surum
if ($goc -ne 0) {
  if ($sonraSema -eq $oncekiSema) { GeriDon "Veritabanı göçü başarısız oldu (veritabanında değişiklik olmadı)." }
  Write-Host ""; Write-Host "SORUN: Veritabanı göçü yarıda kaldı (şema $oncekiSema -> $sonraSema)." -ForegroundColor Red
  Write-Host "Sunucu BAŞLATILMADI; veriyi korumak için otomatik geri yükleme yapılmadı." -ForegroundColor Red
  YedektenDonusAdimlari
  Dur "Güncelleme yarım kaldı. Lütfen yukarıdaki adımları izleyin ya da çıktıyı destekten isteyin."
}
Tamam "Veritabanı şeması: $oncekiSema -> $sonraSema"

# ---------------------------------------------------------------- 5) BAŞLAT + SAĞLIK
Baslik "8/8 Sunucu başlatılıyor ve sağlık denetimi"
try { SunucuBaslat } catch { Write-Host "SORUN: Sunucu başlatılamadı: $($_.Exception.Message)" -ForegroundColor Red; YedektenDonusAdimlari; Dur "Sunucu başlatılamadı." }
$s = Saglik 90 $adres $sonraSema
if (-not $s.ok) {
  Write-Host "SORUN: Sunucu açıldı ama sağlık denetimi geçmedi ($($s.mesaj))." -ForegroundColor Red
  if (-not $s.baglandi) {
    Write-Host "   ÖNCE TARAYICIDAN KONTROL EDİN: $adres adresine ($(if ($adres -like 'https*') { 'ya da sunucunun normal adresine' } else { 'tarayıcıdan' })) girip program açılıyorsa sunucu SAĞLIKLIDIR, yalnız bu denetim aracı bağlanamamış demektir; geri dönüş yapmayın." -ForegroundColor Yellow
    Write-Host "   Program tarayıcıda da açılmıyorsa aşağıdaki geri dönüş adımlarını izleyin." -ForegroundColor Yellow
  }
  YedektenDonusAdimlari
  Dur "Sağlık denetimi geçmedi. Veritabanı yeni sürümde olduğu için kodu otomatik eski sürüme çevirmedim."
}
Tamam $s.mesaj
SaglikAc
Write-Host ""
Write-Host "GÜNCELLEME TAMAM: $($eski.Substring(0,7)) -> $($yeni.Substring(0,7)); şema $oncekiSema -> $sonraSema." -ForegroundColor Green
Write-Host "Yedek: $($yedekDosya.Name)    Günlük: $gunluk"
try { Stop-Transcript | Out-Null } catch { }
exit 0
