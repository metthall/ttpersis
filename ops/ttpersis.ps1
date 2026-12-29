<#
  TT Persis yönetim menüsü (tek dosya).
  Kullanım: menü için çift tıklayın (ttpersis.cmd). Komut satırı: ttpersis durum | log [satir] [-f] | ayar | ozel [ad] | yardim

  Durum: Windows'ta yalnız OKUMA maddeleri denendi (durum, log, ayar, özel betik listesi).
  Tüm menü maddeleri yazıldı; güncelleme, eve alma ve kurulum bu dosyadadır (sunucu Görev Zamanlayıcı ile başlar, WinSW hizmeti hâlâ planlı; veritabanı TTPersisDb hizmetidir).
  Kural: parola betiğe yazılmaz; ayarlar config\server.env (yoksa .env.local) dosyasından okunur ve ekranda maskelenir.
#>
param(
  [Parameter(Position = 0)][string]$Komut = "",
  [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Arg = @()
)
$ErrorActionPreference = "Stop"
$script:Repo = Split-Path -Parent $PSScriptRoot

# ---------------------------------------------------------------- Yardımcılar

function Sunucu-Kok([string]$depo = $script:Repo) {
  # Sunucuda uygulama <kök>\app içindedir; depo klasörü "app" ise kök bir üst klasördür.
  if ($env:TT_ROOT) { return $env:TT_ROOT }
  if ((Split-Path -Leaf $depo) -ieq "app") { return (Split-Path -Parent $depo) }
  return $depo
}

function Env-Dosyasi([string]$depo = $script:Repo) {
  $yeni = Join-Path (Sunucu-Kok $depo) "config\server.env"
  if (Test-Path $yeni) { return $yeni }
  $eski = Join-Path $depo ".env.local"
  if (Test-Path $eski) { return $eski }
  return $null
}

# config\secrets altındaki dosya -> ayar adı (Node tarafındaki karşılığı: packages\db-pg\src\ayar-dosyasi.mjs)
$script:GizliDosyalar = @{ "db-password" = "TT_DB_PASSWORD"; "db-readonly-password" = "TT_DB_READONLY_PASSWORD"; "backup-password" = "TT_BACKUP_PASSWORD"; "integrations\google-client-secret" = "TT_GOOGLE_CLIENT_SECRET" }

function Env-Oku([string]$depo = $script:Repo) {
  # KEY=değer satırlarını ve config\secrets dosyalarını okur; yorum (#) ve boş satırları atlar. Ortam değişkeni dosyadan önceliklidir.
  $d = @{}
  $kok = Sunucu-Kok $depo
  $dosya = Env-Dosyasi $depo
  if ($dosya) {
    foreach ($s in (Get-Content -LiteralPath $dosya -Encoding UTF8)) {
      $t = $s.Trim()
      if ($t -eq "" -or $t.StartsWith("#")) { continue }
      $i = $t.IndexOf("=")
      if ($i -lt 1) { continue }
      $d[$t.Substring(0, $i).Trim()] = ($t.Substring($i + 1).Trim() -replace '^(["''])(.*)\1$', '$2')
    }
  }
  foreach ($g in $script:GizliDosyalar.Keys) {
    $y = Join-Path $kok "config\secrets\$g"
    if (Test-Path -LiteralPath $y) { $d[$script:GizliDosyalar[$g]] = ([IO.File]::ReadAllText($y)).TrimEnd("`r", "`n") }
  }
  foreach ($k in "TT_TLS_CERT", "TT_TLS_KEY", "TT_BACKUP_DIR", "TT_LOG_DIR") { if ($d[$k] -and -not [IO.Path]::IsPathRooted($d[$k])) { $d[$k] = Join-Path $kok $d[$k] } }
  foreach ($o in (Get-ChildItem Env:TT_*)) { if ($o.Value) { $d[$o.Name] = $o.Value } }
  return $d
}

function Maskele($ad, $deger) {
  if ($ad -match "PASSWORD|PAROLA|SECRET|KEY|TOKEN|ANAHTAR") {
    if ($deger) { return "********" } else { return "(boş)" }
  }
  return $deger
}

function Baslik($metin) { Write-Host ""; Write-Host "== $metin ==" -ForegroundColor Cyan }
function Tamam($metin) { Write-Host "  [TAMAM] $metin" -ForegroundColor Green }
function Uyari($metin) { Write-Host "  [DİKKAT] $metin" -ForegroundColor Yellow }
function Hata($metin) { Write-Host "  [HATA] $metin" -ForegroundColor Red }
function Planli($ad) { Write-Host ""; Write-Host "  $ad henüz yazılmadı (planlı). Tasarım: docs\sunucu\yedek-guncelleme.md" -ForegroundColor Yellow }

function Port-Bul($e) {
  if ($e["TT_PORT"]) { return [int]$e["TT_PORT"] }
  return 8443
}

# ---------------------------------------------------------------- Okuma maddeleri

function Goster-Durum {
  $e = Env-Oku
  $kok = Sunucu-Kok
  Baslik "Durum"
  Write-Host "  Kök klasör : $kok"
  $d = Env-Dosyasi
  if ($d) { Write-Host "  Ayar dosyası: $d" } else { Uyari "Ayar dosyası bulunamadı (config\server.env ya da .env.local)." }

  Baslik "Hizmetler"
  foreach ($ad in "TTPersis", "TTPersisDb") {
    $h = Get-Service -Name $ad -ErrorAction SilentlyContinue
    if ($h) { if ($h.Status -eq "Running") { Tamam "$ad çalışıyor" } else { Uyari "$ad durumu: $($h.Status)" } }
    else { Write-Host "  $ad kurulu değil (yeni düzende kurulacak)" }
  }

  $port = Port-Bul $e
  Baslik "Sunucu (port $port)"
  $dinle = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
  if ($dinle) { Tamam "Port $port dinleniyor" } else { Uyari "Port $port dinlenmiyor (sunucu kapalı olabilir)." }
  $sema = if ($e["TT_DEV_HTTP"] -eq "1") { "http" } else { "https" }
  $adres = "${sema}://127.0.0.1:$port/api/saglik"
  try {
    # Yalnız yerel adrese ve yalnız bu istek için: kendi imzalı sertifika kabul edilir.
    [System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
    $y = Invoke-WebRequest -Uri $adres -UseBasicParsing -TimeoutSec 5
    Tamam "Sağlık: HTTP $($y.StatusCode) $($y.Content)"
  } catch {
    $r = $_.Exception.Response
    if ($r) { Uyari "Sağlık: HTTP $([int]$r.StatusCode) (sunucu yanıt veriyor ama sağlıklı değil)" } else { Hata "Sunucuya ulaşılamadı: $adres" }
  } finally { [System.Net.ServicePointManager]::ServerCertificateValidationCallback = $null }

  Baslik "Yedek"
  $yedekKlasor = if ($e["TT_BACKUP_DIR"]) { $e["TT_BACKUP_DIR"] } else { Join-Path $kok "backups" }
  if (Test-Path -LiteralPath $yedekKlasor) {
    $son = Get-ChildItem -LiteralPath $yedekKlasor -Recurse -File -Filter *.hryedek -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($son) {
      $yas = [int]((Get-Date) - $son.LastWriteTime).TotalHours
      $metin = "Son yedek: $($son.Name) ($($son.LastWriteTime.ToString('dd.MM.yyyy HH:mm')), $yas saat önce)"
      if ($yas -gt 36) { Uyari $metin } else { Tamam $metin }
    } else { Uyari "Yedek klasörü boş: $yedekKlasor" }
  } else { Uyari "Yedek klasörü yok: $yedekKlasor" }

  Baslik "Disk"
  $sur = (Split-Path -Qualifier $kok)
  if ($sur) {
    $psd = Get-PSDrive -Name $sur.TrimEnd(":") -ErrorAction SilentlyContinue
    if ($psd) {
      $bos = [math]::Round($psd.Free / 1GB, 1)
      $m = "$sur sürücüsünde boş alan: $bos GB"
      if ($bos -lt 20) { Uyari $m } else { Tamam $m }
    }
  }
}

function Goster-Log([int]$Satir = 40, [bool]$Canli = $false) {
  $e = Env-Oku
  $adaylar = @()
  if ($e["TT_LOG_DIR"]) { $adaylar += $e["TT_LOG_DIR"] }
  $adaylar += (Join-Path (Sunucu-Kok) "logs"), (Join-Path $script:Repo "kayit")
  $klasor = $adaylar | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  Baslik "Günlükler"
  if (-not $klasor) { Uyari "Günlük klasörü bulunamadı. Bakılan yerler: $($adaylar -join ', ')"; return }
  $dosya = Get-ChildItem -LiteralPath $klasor -Recurse -File -Include *.log, *.txt -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $dosya) { Uyari "Klasörde günlük dosyası yok: $klasor"; return }
  Write-Host "  Dosya: $($dosya.FullName) (son $Satir satır)"
  if ($Canli) { Get-Content -LiteralPath $dosya.FullName -Encoding UTF8 -Tail $Satir -Wait } else { Get-Content -LiteralPath $dosya.FullName -Encoding UTF8 -Tail $Satir }
}

function Goster-Ayar {
  $e = Env-Oku
  Baslik "Ayarlar (parola ve anahtarlar maskeli)"
  $d = Env-Dosyasi
  if (-not $d) { Uyari "Ayar dosyası yok."; return }
  Write-Host "  Dosya: $d"
  foreach ($k in ($e.Keys | Sort-Object)) { Write-Host ("  {0,-28} {1}" -f $k, (Maskele $k $e[$k])) }
}

function Ozel-Betikler([string]$Ad = "") {
  $kl = Join-Path $script:PSScriptRootOps "custom"
  Baslik "Özel betikler (ops\custom)"
  $liste = @(Get-ChildItem -LiteralPath $kl -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in ".ps1", ".cmd" })
  if ($liste.Count -eq 0) { Write-Host "  ops\custom içinde betik yok. Kendi betiğinizi buraya koyun (ops\README.md)."; return }
  $sec = $null
  if ($Ad) {
    $sec = $liste | Where-Object { $_.BaseName -ieq $Ad -or $_.Name -ieq $Ad } | Select-Object -First 1
    if (-not $sec) { Hata "Bulunamadı: $Ad"; return }
  } else {
    for ($i = 0; $i -lt $liste.Count; $i++) { Write-Host ("  {0}) {1}" -f ($i + 1), $liste[$i].Name) }
    $n = Read-Host "  Çalıştırılacak numara (boş = vazgeç)"
    if (-not $n) { return }
    if ($n -notmatch "^\d+$" -or [int]$n -lt 1 -or [int]$n -gt $liste.Count) { Hata "Geçersiz seçim."; return }
    $sec = $liste[[int]$n - 1]
  }
  $onay = Read-Host "  '$($sec.Name)' çalıştırılsın mı? (e/H)"
  if ($onay -notin "e", "E") { Write-Host "  İptal edildi."; return }
  & $sec.FullName
}
$script:PSScriptRootOps = $PSScriptRoot

function Yedek-Al {
  # Şifreli yedeği apps\server\scripts\yedek.mjs alır (pg_dump + AES-256-GCM + doğrulama + saklama + varsa ikinci kopya).
  $e = Env-Oku
  Baslik "Yedek al"
  $eksik = @()
  if (-not $e["TT_BACKUP_DIR"]) { $eksik += "TT_BACKUP_DIR" }
  if (-not $e["TT_BACKUP_PASSWORD"] -or $e["TT_BACKUP_PASSWORD"].Length -lt 16) { $eksik += "TT_BACKUP_PASSWORD (en az 16 karakter)" }
  if (-not $e["TT_DB_USER"] -or -not $e["TT_DB_PASSWORD"]) { $eksik += "TT_DB_USER / TT_DB_PASSWORD" }
  if ($eksik.Count -gt 0) { Hata "Ayar eksik: $($eksik -join ', '). Ayar dosyası: $(Env-Dosyasi)"; return }
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Hata "Node.js bulunamadı (PATH)."; return }
  if (-not $e["TT_YEDEK_KOPYA_KLASOR"]) { Uyari "TT_YEDEK_KOPYA_KLASOR tanımlı değil: yedek yalnız bu bilgisayarda kalacak (ikinci kopya yok)." }
  Write-Host "  Yedek klasörü: $($e['TT_BACKUP_DIR'])"
  Write-Host "  Yedek alınıyor, bekleyin..."
  Push-Location $script:Repo
  try {
    & $node.Source "apps\server\scripts\yedek.mjs"
    $kod = $LASTEXITCODE
  } finally { Pop-Location }
  switch ($kod) {
    0 { Tamam "Yedek tamamlandı. Ayrıntı yukarıda; son yedek için 'durum' maddesine bakın." }
    4 { Uyari "Başka bir yedek zaten çalışıyor; bu çalışma atlandı." }
    default { Hata "Yedek BAŞARISIZ (çıkış kodu $kod). Yukarıdaki mesajı okuyun; gerekirse günlükleri açın (7)." }
  }
}

function Geri-Yukle {
  # GÜVENLİ sürüm: seçilen yedeği BOŞ bir deneme veritabanına açar ve tabloları sayar (apps\server\scripts\geri-yukleme-denemesi.mjs).
  # Canlı veritabanına dokunmaz. Canlıya geri koyma bilerek yok (tasarım: docs\sunucu\yedek-guncelleme.md).
  $e = Env-Oku
  Baslik "Geri yükle (prova: yedek deneme veritabanına açılır)"
  $klasor = $e["TT_BACKUP_DIR"]
  if (-not $klasor -or -not (Test-Path -LiteralPath $klasor)) { Hata "Yedek klasörü yok ya da TT_BACKUP_DIR tanımsız."; return }
  if (-not $e["TT_BACKUP_PASSWORD"]) { Hata "TT_BACKUP_PASSWORD tanımlı değil (yedeği çözmek için gerekir)."; return }
  $deneme = $e["TT_DB_DENEME_NAME"]
  if (-not $deneme) { Hata "TT_DB_DENEME_NAME tanımlı değil. Önce BOŞ bir deneme veritabanı açıp adını bu ayara yazın."; return }
  if ($deneme -eq $e["TT_DB_NAME"]) { Hata "Deneme veritabanı canlı veritabanıyla aynı olamaz. Durduruldu."; return }
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Hata "Node.js bulunamadı (PATH)."; return }
  $liste = @(Get-ChildItem -LiteralPath $klasor -Filter *.hryedek -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 10)
  if ($liste.Count -eq 0) { Hata "Klasörde .hryedek dosyası yok: $klasor"; return }
  Write-Host "  Son yedekler (en yenisi 1):"
  for ($i = 0; $i -lt $liste.Count; $i++) { Write-Host ("   {0}) {1}   {2}   {3:N0} KB" -f ($i + 1), $liste[$i].Name, $liste[$i].LastWriteTime.ToString("dd.MM.yyyy HH:mm"), ($liste[$i].Length / 1KB)) }
  $s = Read-Host "  Hangisi? (Enter = 1, q = vazgeç)"
  if ($s -eq "q") { Write-Host "  Vazgeçildi."; return }
  if (-not $s) { $s = "1" }
  $n = 0
  if (-not [int]::TryParse($s, [ref]$n) -or $n -lt 1 -or $n -gt $liste.Count) { Hata "Geçersiz seçim."; return }
  $yedek = $liste[$n - 1].FullName
  Write-Host "  Seçilen: $($liste[$n - 1].Name)"
  Write-Host "  Hedef (deneme) veritabanı: $deneme   [canlı: $($e['TT_DB_NAME']) - dokunulmaz]" -ForegroundColor Yellow
  Write-Host "  Deneme veritabanındaki mevcut tablolar SİLİNİP yedekle değiştirilir."
  $o = Read-Host "  Devam edilsin mi? (e/H)"
  if ($o -ne "e") { Write-Host "  Vazgeçildi."; return }
  Push-Location $script:Repo
  try { & $node.Source "apps\server\scripts\geri-yukleme-denemesi.mjs" $yedek; $kod = $LASTEXITCODE } finally { Pop-Location }
  if ($kod -eq 0) { Tamam "Prova başarılı: yedek sağlam ve geri yüklenebilir." } else { Hata "Prova BAŞARISIZ (çıkış kodu $kod). Yukarıdaki mesajı okuyun." }
  Write-Host "  Not: canlı veriyi bir yedekle değiştirmek bilerek bu menüde YOK; gerekirse birlikte, adım adım yapılır." -ForegroundColor DarkGray
}

function Yonetici-Mi {
  $k = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  return $k.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Hizmet-Islem($islem) {
  # Sunucu hizmetini (TTPersis) başlatır/durdurur/yeniden başlatır. Veritabanı hizmeti (TTPersisDb) yalnız birlikte istenirse.
  Baslik "Hizmet: $islem"
  $ad = "TTPersis"
  $s = Get-Service -Name $ad -ErrorAction SilentlyContinue
  if (-not $s) { Uyari "'$ad' hizmeti kurulu değil. Hizmet kurulumu henüz yazılmadı (planlı: Kurulum/onarım, madde 9)."; return }
  if (-not (Yonetici-Mi)) { Hata "Bu işlem için ttpersis.cmd'yi 'Yönetici olarak çalıştır' ile açın."; return }
  Write-Host "  Şu an: $($s.Status)"
  if ($islem -ne "baslat") {
    Write-Host "  Sunucu durunca programdaki herkes bağlantısını kaybeder." -ForegroundColor Yellow
    $o = Read-Host "  Devam edilsin mi? (e/H)"
    if ($o -ne "e") { Write-Host "  Vazgeçildi."; return }
  }
  try {
    switch ($islem) {
      "baslat"   { if ($s.Status -ne "Running") { Start-Service -Name $ad } }
      "durdur"   { if ($s.Status -ne "Stopped") { Stop-Service -Name $ad -ErrorAction Stop } }
      "yeniden"  { Restart-Service -Name $ad -ErrorAction Stop }
    }
    $s.Refresh()
    Tamam "Hizmet durumu: $((Get-Service -Name $ad).Status)"
    if ($islem -ne "durdur") { Write-Host "  Sağlık için 1) Durum maddesine bakın." }
  } catch { Hata "Hizmet işlemi başarısız: $($_.Exception.Message)" }
}

function Hizmet-Menu {
  Write-Host ""
  Write-Host "  1) Başlat   2) Durdur   3) Yeniden başlat   q) Geri"
  $s = Read-Host "  Seçim"
  switch ($s) { "1" { Hizmet-Islem "baslat" } "2" { Hizmet-Islem "durdur" } "3" { Hizmet-Islem "yeniden" } default { } }
}

function Alt-Surec([string]$komut, [string[]]$arg = @()) {
  # Uzun işleri ayrı bir PowerShell sürecinde çalıştırır (içlerindeki `exit` menüyü kapatmasın).
  & powershell -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath $komut @arg
}

function Node-Betigi($ad, [string[]]$arg = @()) {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Hata "Node.js bulunamadı (PATH)."; return }
  Push-Location $script:Repo
  try { & $node.Source (Join-Path "apps\server\scripts" $ad) @arg } finally { Pop-Location }
}

function Guncelle {
  Baslik "Güncelle (GitHub'daki son sürüme)"
  Write-Host "  Sıra: önkontrol, zorunlu şifreli yedek + doğrulama, güncelleme, derleme, göç, başlatma, sağlık denetimi."
  Write-Host "  Yedek alınamazsa HİÇBİR ŞEY değişmez. Veritabanına dokunmadan hata olursa eski sürüme döner."
  Write-Host "  1) Yalnız kontrol (hiçbir şey değişmez)   2) Güncelle   q) Geri"
  $s = Read-Host "  Seçim"
  switch ($s) {
    "1" { Alt-Surec "_guncelle" @("-SadeceKontrol") }
    "2" {
      Write-Host "  Sunucu kısa süre kapanır; herkesin programdan çıktığından emin olun." -ForegroundColor Yellow
      $o = Read-Host "  Devam edilsin mi? (e/H)"
      if ($o -eq "e") { Alt-Surec "_guncelle" } else { Write-Host "  Vazgeçildi." }
    }
    default { }
  }
}

function Eve-Alma {
  Baslik "Eve alma / eve götürme"
  Write-Host "  Evde çalışmak için şirket verisini şifreli pakete alır; evdeki veriyi şirkete geri koyar."
  Write-Host "  1) Paket hazırla   (ŞİRKETTE; veriyi okur, değiştirmez)"
  Write-Host "  2) Paketi aç       (EVDE; yalnız adı _ev ile biten veritabanına yazar)"
  Write-Host "  3) Geri koy        (ŞİRKETTE; evdeki veriyi canlı yapar, önce tam yedek alır, eski veri saklanır)"
  Write-Host "  4) Yarım kalan geri koymayı kurtar"
  Write-Host "  q) Geri"
  $s = Read-Host "  Seçim"
  switch ($s) {
    "1" { Node-Betigi "eve-al.mjs" @("paket") }
    "2" { $k = Read-Host "  Paket klasörü"; if ($k) { Node-Betigi "eve-al.mjs" @("ac", $k) } }
    "3" {
      Write-Host "  Bu işlem şirket verisinin yerine evdeki veriyi koyar. Araç önce tam yedek alır ve eski veriyi silmez." -ForegroundColor Yellow
      $k = Read-Host "  Paket klasörü (boş = vazgeç)"
      if ($k) { Node-Betigi "geri-koy.mjs" @($k) }
    }
    "4" { Node-Betigi "geri-koy.mjs" @("--kurtar") }
    default { }
  }
}

function Kurulum {
  Baslik "Kurulum / onarım"
  Write-Host "  1) Kurulum denetimi (hiçbir şey değişmez)"
  Write-Host "  2) Otomatik başlatmayı kur (yönetici gerekir)"
  Write-Host "  3) HTTPS sertifikası üret"
  Write-Host "  4) Güvenlik duvarı kuralını aç   5) Güvenlik duvarı kuralını kaldır"
  Write-Host "  6) Otomatik başlatmayı KALDIR (yönetici gerekir)"
  Write-Host "  7) Veritabanı hizmeti (TTPersisDb): denetim (hiçbir şey değişmez)"
  Write-Host "  8) Veritabanı hizmetini kur (yönetici gerekir)"
  Write-Host "  9) Veritabanı hizmetini kaldır, veriler kalır (yönetici gerekir)"
  Write-Host "  q) Geri"
  Write-Host "  Not: sunucunun kendi Windows hizmeti (TTPersis) henüz yazılmadı; şimdilik Görev Zamanlayıcı ile başlar." -ForegroundColor DarkGray
  if (Get-ScheduledTask -TaskName "HRStudioSunucu", "HRStudioSaglik" -ErrorAction SilentlyContinue) { Write-Host "  Eski sistemin zamanlanmış görevi bu bilgisayarda var; bu menü ona dokunmaz." -ForegroundColor DarkGray }
  $s = Read-Host "  Seçim"
  switch ($s) {
    "1" { Alt-Surec "_kur" @("-SadeceKontrol") }
    "2" {
      if (-not (Yonetici-Mi)) { Hata "ttpersis.cmd'yi 'Yönetici olarak çalıştır' ile açın."; return }
      Alt-Surec "_kur"
    }
    "3" { Node-Betigi "sertifika-uret.mjs" }
    "4" { Guvenlik-Duvari "ac" }
    "5" { Guvenlik-Duvari "kaldir" }
    "6" { if (-not (Yonetici-Mi)) { Hata "Yönetici gerekir."; return }; Alt-Surec "_kaldir" }
    "7" { Alt-Surec "_db-kur" @("-SadeceKontrol") }
    "8" { Alt-Surec "_db-kur" }
    "9" { Alt-Surec "_db-kaldir" }
    default { }
  }
}

# ---------------------------------------------------------------- Eski hizmet betiklerinden taşınan işler (tek dosya)
# Eski canlı sistemin görevleri (HRStudioSunucu, HRStudioSaglik) aynı bilgisayarda çalışıyor olabilir: bu menü onlara HİÇ dokunmaz.
$script:GorevAdi = "TTPersisSunucu"
$script:SaglikGorevAdi = "TTPersisSaglik"

function Env-Deger([string]$depo, [string]$ad) {
  return ([string](Env-Oku $depo)[$ad]).Trim()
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

# Komut satırı bu depo klasöründeki bir programı mı gösteriyor? (tsx yolu file:///D:/...%20... biçiminde de geçer)
function Bizim-Surec([string]$komut, [string]$depo) {
  if (-not $komut) { return $false }
  $k = [Uri]::UnescapeDataString($komut) -replace "/", "\"
  return $k.IndexOf(($depo -replace "/", "\").TrimEnd("\") + "\", [StringComparison]::OrdinalIgnoreCase) -ge 0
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
    if ($p -and $p.Name -like "node*" -and (Bizim-Surec $p.CommandLine $depo)) {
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

function Arg-Var([string]$ad) { return ($script:Arg -contains $ad) }
function Arg-Deger([string]$ad, [string]$varsayilan) {
  $i = [array]::IndexOf($script:Arg, $ad)
  if ($i -ge 0 -and $i + 1 -lt $script:Arg.Count) { return $script:Arg[$i + 1] }
  return $varsayilan
}

function Sunucu-Calistir {
  # Zamanlanmış görev açılışta çağırır (`_sunucu <node klasörü>`): PostgreSQL'i bekler, sunucuyu başlatır, çıktıyı kayit\sunucu.log'a yazar (10 MB'ta döner, 5 dosya).
  $nodeKlasor = if ($script:Arg.Count -gt 0) { $script:Arg[0] } else { "" }
  if ($nodeKlasor) { $env:PATH = "$nodeKlasor;$env:PATH" }
  Set-Location $script:Repo
  $kayit = Join-Path $script:Repo "kayit"; New-Item -ItemType Directory -Force $kayit | Out-Null
  $log = Join-Path $kayit "sunucu.log"
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 10485760) {
    Remove-Item (Join-Path $kayit "sunucu.5.log") -Force -ErrorAction SilentlyContinue
    foreach ($n in 4..1) { $a = Join-Path $kayit "sunucu.$n.log"; if (Test-Path $a) { Move-Item $a (Join-Path $kayit ("sunucu.$($n + 1).log")) -Force } }
    Move-Item $log (Join-Path $kayit "sunucu.1.log") -Force
  }
  Add-Content -Path $log -Value "[$(Get-Date -Format 'dd.MM.yyyy HH:mm:ss')] sunucu baslatiliyor"
  & cmd.exe /c "node apps\server\scripts\pg-bekle.mjs >> kayit\sunucu.log 2>&1"
  & cmd.exe /c "npm.cmd run start -w @bordro/server >> kayit\sunucu.log 2>&1"
  $kod = $LASTEXITCODE
  Add-Content -Path $log -Value "[$(Get-Date -Format 'dd.MM.yyyy HH:mm:ss')] sunucu kapandi (kod $kod)"
  exit $kod
}

function Guvenlik-Duvari($islem) {
  Baslik "Güvenlik duvarı: $islem"
  if (-not (Yonetici-Mi)) { Hata "Yönetici gerekir (ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır')."; return }
  $port = Port-Bul (Env-Oku)
  if ($islem -eq "ac") {
    Write-Host "  Eklenecek kural: gelen TCP, port $port; YALNIZ Etki alanı/Özel ağ profilleri ve YALNIZ yerel alt ağdan gelenler. İnternete AÇILMAZ."
    $o = Read-Host "  Kural eklensin mi? (e/H)"
    if ($o -ne "e") { Write-Host "  Vazgeçildi."; return }
    & netsh advfirewall firewall delete rule name="TT Persis ($port)" 2>&1 | Out-Null
    & netsh advfirewall firewall add rule name="TT Persis ($port)" dir=in action=allow protocol=TCP localport=$port profile=domain,private remoteip=localsubnet
    if ($LASTEXITCODE -eq 0) { Tamam "Kural eklendi. Ağ türü 'Genel' ise kural işe yaramaz: bağlantıyı 'Özel ağ' yapın." } else { Hata "Kural eklenemedi." }
  } else {
    & netsh advfirewall firewall delete rule name="TT Persis ($port)"
  }
}

function Guncelle-Calistir {
  # GitHub'daki son sürüme güncelleme. Sıra: önkontrol, şifreli yedek + doğrulama, git ileri sarma, npm ci, web:build, durdur, db:migrate, başlat, sağlık.
  # Yedek yoksa/doğrulanamazsa HİÇBİR ŞEY değişmez. Veritabanından önce hata olursa eski sürüme döner; sonra olursa otomatik geri yükleme YAPMAZ, adımları gösterir.
  $ErrorActionPreference = "Continue"
  $DepoKlasoru = Arg-Deger "-DepoKlasoru" $script:Repo
  $Dal = Arg-Deger "-Dal" ""
  $HizmetAdi = Arg-Deger "-HizmetAdi" $script:GorevAdi
  $Evet = Arg-Var "-Evet"; $SadeceKontrol = Arg-Var "-SadeceKontrol"; $Yukseltilmis = Arg-Var "-Yukseltilmis"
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
    if ($Yukseltilmis) { Dur "Yönetici olarak yeniden başlatıldı ama yine de gerekli izin alınamadı. ttpersis.cmd'ye SAĞ tıklayıp 'Yönetici olarak çalıştır' deyin." }
    Write-Host "   Yönetici izni isteniyor: açılan 'değişiklik yapmasına izin vermek istiyor musunuz?' kutusuna EVET deyin. Güncelleme yeni açılan pencerede sürecek." -ForegroundColor Yellow
    $arg = "/c chcp 65001 >nul & powershell -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" _guncelle -Yukseltilmis -DepoKlasoru `"$DepoKlasoru`" -Dal `"$Dal`" -HizmetAdi `"$HizmetAdi`"" + $(if ($Evet) { " -Evet" } else { "" }) + " & echo. & pause"
    try { Stop-Transcript | Out-Null } catch { }
    try {
      $pr = Start-Process -FilePath "cmd.exe" -ArgumentList $arg -Verb RunAs -Wait -PassThru -ErrorAction Stop
      exit 0
    } catch {
      Write-Host ""
      Write-Host "DURDU: Yönetici izni verilmedi (kutuda Hayır dendi ya da bu hesap yönetici değil). Hiçbir şey değiştirilmedi." -ForegroundColor Red
      Write-Host "Çözüm: ttpersis.cmd'ye sağ tıklayın > 'Yönetici olarak çalıştır'; yönetici şifresi isterse bilgisayarın yöneticisine yaptırın." -ForegroundColor Yellow
      exit 1
    }
  }
  function Sor([string]$soru) {
    if ($Evet) { Write-Host "   $soru -> Evet (-Evet verildi)"; return $true }
    $c = Read-Host "   $soru (E/H)"
    return ($c -match '^(e|evet|y|yes)$')
  }
  # Tek ayar okur; DEĞER EKRANA YAZILMAZ.
  function EnvOku([string]$ad) { return (Env-Deger $DepoKlasoru $ad) }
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

  $port = EnvOku "TT_PORT"; if (-not $port) { $port = "8443" }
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
    if ($p -and (Bizim-Surec $p.CommandLine $DepoKlasoru)) { $elleSunucu = $p; Tamam "Sunucu elle çalışıyor (işlem $($p.ProcessId)); güncellemede kapatılıp yeniden açılacak." }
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
  $ykl = EnvOku "TT_BACKUP_DIR"; $ypr = EnvOku "TT_BACKUP_PASSWORD"; $pgb = EnvOku "TT_PG_BIN"
  if (-not $ykl) { $eksikAyar += "TT_BACKUP_DIR=D:\TTPersisYedek    (yedeklerin yazılacağı klasör; mümkünse ayrı bir disk)" }
  if (-not $ypr -or $ypr.Length -lt 16) { $eksikAyar += "config\secrets\backup-password dosyası    (tek satır: en az 16 karakterlik uzun bir parola; yedekleri şifreler, kaybederseniz yedekler açılamaz, güvenli bir yere not edin)" }
  $pgDump = $null
  if ($pgb) { $pgDump = Join-Path $pgb "pg_dump.exe"; if (-not (Test-Path $pgDump)) { $eksikAyar += "TT_PG_BIN=C:\Program Files\PostgreSQL\17\bin    (şu an yazılan klasörde pg_dump.exe yok: $pgb)" } }
  elseif (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) { $eksikAyar += "TT_PG_BIN=C:\Program Files\PostgreSQL\17\bin    (PostgreSQL'in bin klasörü, içinde pg_dump.exe olan; sürüm numarasını kendi kurulumunuza göre yazın)" }
  if ($eksikAyar.Count -gt 0) {
    Write-Host ""
    Write-Host "Yedek almadan güncelleme yapmam. Ayar dosyasını ($(Join-Path (Sunucu-Kok $DepoKlasoru) 'config\server.env')) Not Defteri ile açıp şunları tamamlayın:" -ForegroundColor Yellow
    foreach ($e in $eksikAyar) { Write-Host "   $e" -ForegroundColor Yellow }
    Dur "Yedek ayarları eksik. Dosyayı kaydedip bu aracı yeniden çalıştırın. Hiçbir şey değiştirilmedi."
  }
  $oncekiSema = [int](Yardimci "sema").surum
  Tamam "Veritabanı şema sürümü: $oncekiSema"
  if ($SadeceKontrol) { Tamam "Önkontroller tamam (-SadeceKontrol: hiçbir şey değiştirilmedi)."; try { Stop-Transcript | Out-Null } catch { }; exit 0 }
  if (-not (Sor "Güncelleme başlasın mı")) { Dur "Vazgeçildi. Hiçbir şey değiştirilmedi." 0 }

  # ---------------------------------------------------------------- 2) YEDEK
  Baslik "2/8 Şifreli yedek alınıyor ve doğrulanıyor"
  $yedekKlasoru = EnvOku "TT_BACKUP_DIR"
  if (-not $yedekKlasoru) { Dur "TT_BACKUP_DIR tanımlı değil; yedek almadan güncelleme yapmam. Hiçbir şey değiştirilmedi." }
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
    Write-Host "  3) Depo klasöründe şunu çalıştırın (PowerShell): `$env:TT_DB_DENEME_NAME='hrstudio_geri'; npm run geri-yukleme-denemesi -w @bordro/server -- '$($yedekDosya.FullName)'"
    Write-Host "  4) 'GERİ YÜKLEME PROVASI BAŞARILI' yazarsa ayar dosyasında (config\server.env) TT_DB_NAME değerini hrstudio_geri yapın."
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
    Uyari "Excel / PDF / PDKS yardımcı programı (Python) kurulu değil. Güncelleme sürüyor; bu işlemlerin çalışması için 'node apps\server\scripts\python-kur.mjs' komutunu çalıştırın (bir kez, internet gerekir)."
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

}

function Otomatik-Baslatma-Kur {
  # Görev Zamanlayıcı ile otomatik başlatma + 5 dakikalık sağlık kontrolü kurar (SYSTEM hesabı, yönetici gerekir). WinSW hizmetleri planlı.
  $ErrorActionPreference = "Continue"
  $DepoKlasoru = Arg-Deger "-DepoKlasoru" $script:Repo
  $SadeceKontrol = Arg-Var "-SadeceKontrol"; $Evet = Arg-Var "-Evet"
  $hata = @(); $uyari = @()
  function Tamam([string]$m) { Write-Host "   TAMAM: $m" -ForegroundColor Green }
  function Sorun([string]$m) { $script:hata += $m; Write-Host "   SORUN: $m" -ForegroundColor Red }
  function Dikkat([string]$m) { $script:uyari += $m; Write-Host "   UYARI: $m" -ForegroundColor Yellow }

  Write-Host ""
  Write-Host "TT Persis sunucusu: Windows açılışında otomatik başlatma kurulumu" -ForegroundColor White
  Write-Host "Klasör: $DepoKlasoru"
  if (-not $SadeceKontrol -and -not (Yonetici-Mi)) { Write-Host "Yönetici izni gerekiyor (ttpersis.cmd > Kurulum ile açın)." -ForegroundColor Red; exit 1 }

  Write-Host ""; Write-Host "== Denetimler (hiçbir şey değişmez)" -ForegroundColor Cyan
  # 1) ayar dosyası ve HTTPS
  $envDosya = Env-Dosyasi $DepoKlasoru
  if (-not $envDosya) { Sorun "Ayar dosyası yok: config\server.env.example dosyasını $(Join-Path (Sunucu-Kok $DepoKlasoru) 'config\server.env') adıyla kopyalayıp doldurun." } else { Tamam "Ayar dosyası var: $envDosya" }
  $dev = Env-Deger $DepoKlasoru "TT_DEV_HTTP"; $cert = Env-Deger $DepoKlasoru "TT_TLS_CERT"; $key = Env-Deger $DepoKlasoru "TT_TLS_KEY"
  if ($dev -eq "1") { Sorun "TT_DEV_HTTP=1 açık (şifresiz deneme modu). Önce ttpersis.cmd > Kurulum > sertifika ile HTTPS'i kurun; otomatik başlatma yalnız HTTPS ile kurulur." }
  elseif (-not $cert -or -not $key) { Sorun "HTTPS ayarlı değil (TT_TLS_CERT / TT_TLS_KEY yok). Önce ttpersis.cmd > Kurulum > sertifika üretin." }
  elseif (-not (Test-Path $cert) -or -not (Test-Path $key)) { Sorun "TT_TLS_CERT / TT_TLS_KEY dosyaları bulunamadı (yol yanlış ya da silinmiş). Kurulum > sertifika üretimini yeniden çalıştırın." }
  else { Tamam "HTTPS ayarlı ve sertifika dosyaları var." }
  $port = Env-Deger $DepoKlasoru "TT_PORT"; if (-not $port) { $port = "8443" }
  $portSayi = 0; if (-not [int]::TryParse($port, [ref]$portSayi)) { Sorun "TT_PORT sayı olmalı." }
  foreach ($ad in @("TT_DB_PASSWORD")) { if (-not (Env-Deger $DepoKlasoru $ad)) { Sorun "$ad yok (config\secrets\db-password dosyasına yazın)." } }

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
  if ($envDosya -and -not (Sistem-Erisimi $envDosya $false)) { Sorun "SYSTEM hesabı ayar dosyasını okuyamıyor ($envDosya)." }
  foreach ($g in $script:GizliDosyalar.Keys) { $y = Join-Path (Sunucu-Kok $DepoKlasoru) "config\secrets\$g"; if ((Test-Path $y) -and -not (Sistem-Erisimi $y $false)) { Sorun "SYSTEM hesabı config\secrets\$g dosyasını okuyamıyor." } }
  if ($key -and (Test-Path $key)) { if (Sistem-Erisimi $key $false) { Tamam "SYSTEM sertifika anahtarını okuyabiliyor." } else { Sorun "SYSTEM hesabı sertifika anahtarını okuyamıyor ($key). icacls ile SYSTEM'e okuma izni verin ya da Kurulum > sertifika üretimini yeniden çalıştırın." } }
  $yedek = Env-Deger $DepoKlasoru "TT_BACKUP_DIR"
  if (-not $yedek) { Dikkat "TT_BACKUP_DIR tanımlı değil: sunucu yedek ALMAYACAK (güncelleme aracı da yedeksiz durur). Ayar dosyasına ekleyin (docs/sunucu/yedek-guncelleme.md §3)." }
  elseif (-not (Test-Path $yedek)) { Dikkat "Yedek klasörü yok ($yedek); ilk yedekte oluşturulur, üst klasöre SYSTEM'in yazabildiğinden emin olun." }
  elseif (-not (Sistem-Erisimi $yedek $true)) { Sorun "SYSTEM hesabı yedek klasörüne yazamıyor ($yedek)." } else { Tamam "SYSTEM yedek klasörüne yazabiliyor." }
  $kopya = Env-Deger $DepoKlasoru "TT_YEDEK_KOPYA_KLASOR"
  if ($kopya) {
    $kopyaSorunlu = $false
    if ($kopya.StartsWith("\\")) { Dikkat "İkinci yedek kopyası ağ paylaşımında ($kopya). Görev SYSTEM ile çalışır ve ağda 'BILGISAYARADI`$' hesabıyla görünür: paylaşıma bu bilgisayar hesabına yazma izni verilmelidir; aksi halde kopya başarısız olur (yedek yine alınır, uyarı verilir)."; $kopyaSorunlu = $true }
    else {
      try {
        $sur = [System.IO.DriveInfo]::new($kopya.Substring(0, 1))
        if ($sur.DriveType -eq "Network") { Dikkat "İkinci yedek kopyası eşlenmiş ağ sürücüsünde ($kopya). Sürücü eşlemeleri oturuma özeldir, SYSTEM göremez: UNC yolunu (\\sunucu\paylaşım) kullanın."; $kopyaSorunlu = $true }
        elseif ($sur.IsReady -and $sur.VolumeLabel -like "*Google*") { Dikkat "İkinci yedek kopyası Google Drive sürücüsünde ($kopya). Bu sürücü yalnız oturum açmış kullanıcının programında vardır; SYSTEM erişemez. Çözüm: kopya klasörünü yerel bir klasör yapın (ör. D:\TTPersisKopya) ve Google Drive'a o klasörü eşitleyin (docs/sunucu/yedek-guncelleme.md §5b)."; $kopyaSorunlu = $true }
      } catch { }
      if (-not $kopyaSorunlu -and $kopya -like "*\Google Drive*") { Dikkat "İkinci yedek kopyası Google Drive klasöründe görünüyor ($kopya); SYSTEM erişemeyebilir. Yerel klasör + Drive eşitleme önerilir (docs/sunucu/yedek-guncelleme.md §5b)." }
      if (-not $kopyaSorunlu -and (Test-Path $kopya) -and -not (Sistem-Erisimi $kopya $true)) { Dikkat "SYSTEM hesabı ikinci kopya klasörüne yazamıyor ($kopya)." }
    }
  }

  # 4) PostgreSQL hizmeti
  $pgHost = Env-Deger $DepoKlasoru "TT_DB_HOST"; if (-not $pgHost) { $pgHost = "127.0.0.1" }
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
  $ttps1 = $PSCommandPath
  $mevcut = Get-ScheduledTask -TaskName $script:GorevAdi -ErrorAction SilentlyContinue
  if ($mevcut) { Write-Host "Önceki görev bulundu; durdurulup yenisi kuruluyor."; if (-not (Sunucuyu-Durdur $DepoKlasoru $portSayi)) { Write-Host "Port hâlâ dolu; durum: elle açık sunucu olabilir. Kapatıp yeniden deneyin." -ForegroundColor Red; exit 1 } }
  $eylem = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$ttps1`" _sunucu `"$nodeKlasor`"" -WorkingDirectory $DepoKlasoru
  $tetik = New-ScheduledTaskTrigger -AtStartup; $tetik.Delay = "PT30S"
  $yetkili = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  $ayar = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $script:GorevAdi -Action $eylem -Trigger $tetik -Principal $yetkili -Settings $ayar -Description "TT Persis bordro sunucusu (HTTPS); Windows açılışında başlar." -Force | Out-Null

  $sEylem = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$ttps1`" _saglik -DepoKlasoru `"$DepoKlasoru`""
  $sTetik = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 7300)
  $sAyar = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
  Register-ScheduledTask -TaskName $script:SaglikGorevAdi -Action $sEylem -Trigger $sTetik -Principal $yetkili -Settings $sAyar -Description "TT Persis sunucusu sağlık kontrolü (5 dakikada bir)." -Force | Out-Null
  Write-Host "Görevler kaydedildi." -ForegroundColor Green

  Start-ScheduledTask -TaskName $script:GorevAdi
  Write-Host "Sunucu başlatıldı; HTTPS sağlık denetimi bekleniyor (en çok 90 sn)..."
  $s = Saglik-Bekle $DepoKlasoru 90
  if ($s.ok) {
    Write-Host "SONUÇ: Sunucu çalışıyor ve HTTPS sağlık denetimi başarılı. Bilgisayar yeniden başlayınca kendiliğinden açılacak." -ForegroundColor Green
    Write-Host "Test: bilgisayarı yeniden başlatın, oturum AÇMADAN bir başka bilgisayardan https://$($env:COMPUTERNAME.ToLower()):$port/ adresini deneyin."
    exit 0
  }
  Write-Host "SONUÇ: Görev kuruldu ama sunucu 90 sn içinde sağlıklı yanıt vermedi ($($s.mesaj))." -ForegroundColor Red
  $log = Join-Path $DepoKlasoru "kayit\sunucu.log"
  if (Test-Path $log) { Write-Host "Günlüğün son satırları ($log):"; Get-Content $log -Tail 15 -Encoding UTF8 | ForEach-Object { Write-Host "   $_" } }
  Write-Host "Düzelmezse ttpersis.cmd > Kurulum > Kaldır ile kaldırıp elle 'npm run server' ile hatayı görebilirsiniz."
  exit 1

}

function Saglik-Kontrol {
  $ErrorActionPreference = "Continue"
  # Zamanlanmış görev 5 dakikada bir çağırır (`_saglik`): sunucu HTTPS'te yanıt vermezse yeniden başlatır, olayı Windows olay günlüğüne yazar.
  $DepoKlasoru = Arg-Deger "-DepoKlasoru" $script:Repo
  $kaynak = "TTPersisSaglik"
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
    # Python yardımcı programı (Excel/PDF/PDKS) eksikse günde bir kez olay günlüğüne uyarı yaz (sunucu yeniden BAŞLATILMAZ; çözüm: node apps\server\scripts\python-kur.mjs).
    try {
      $pk = (& $node.Source (Join-Path $DepoKlasoru "apps\server\scripts\python-kur.mjs") --kontrol 2>&1 | Out-String).Trim() | ConvertFrom-Json
      $damga = Join-Path $DepoKlasoru "kayit\python-uyari.damga"
      if (-not $pk.ok -and (-not (Test-Path $damga) -or (Get-Item $damga).LastWriteTime -lt (Get-Date).AddDays(-1))) {
        New-Item -ItemType Directory -Force (Split-Path $damga) | Out-Null; Set-Content $damga (Get-Date -Format o)
        Write-EventLog -LogName Application -Source $kaynak -EventId 1003 -EntryType Warning -Message "Excel/PDF/PDKS yardımcı programı (Python) kurulu değil; python-kur.mjs çalıştırılmalı."
      }
    } catch { }
    exit 0
  }
  Write-EventLog -LogName Application -Source $kaynak -EventId 1001 -EntryType Warning -Message "Sağlık kontrolü başarısız ($c); sunucu yeniden başlatılıyor."
  $port = 8443; $p = Env-Deger $DepoKlasoru "TT_PORT"; if ($p) { [int]::TryParse($p, [ref]$port) | Out-Null }
  Sunucuyu-Durdur $DepoKlasoru $port | Out-Null
  Start-ScheduledTask -TaskName $script:GorevAdi
  exit 1

}

function Otomatik-Baslatma-Kaldir {
  $ErrorActionPreference = "Continue"
  # Otomatik başlatma görevlerini durdurup kaldırır (veritabanına, yedeklere, güvenlik duvarına DOKUNMAZ).
  $DepoKlasoru = Arg-Deger "-DepoKlasoru" $script:Repo
  $Evet = Arg-Var "-Evet"
  if (-not (Yonetici-Mi)) { Write-Host "Yönetici izni gerekiyor (yönetici olarak açın)." -ForegroundColor Red; exit 1 }
  $g = Get-ScheduledTask -TaskName $script:GorevAdi -ErrorAction SilentlyContinue
  $s = Get-ScheduledTask -TaskName $script:SaglikGorevAdi -ErrorAction SilentlyContinue
  if (-not $g -and -not $s) { Write-Host "Kurulu TT Persis görevi yok; yapılacak bir şey yok."; exit 0 }
  Write-Host "Kaldırılacak: '$($script:GorevAdi)' (sunucu otomatik başlatma) ve '$($script:SaglikGorevAdi)' (sağlık kontrolü). Çalışan sunucu durdurulur."
  if (-not $Evet) { $c = Read-Host "Kaldırılsın mı? (E/H)"; if ($c -notmatch '^(e|evet|y|yes)$') { Write-Host "Vazgeçildi."; exit 0 } }
  $port = 8443; $p = Env-Deger $DepoKlasoru "TT_PORT"; if ($p) { [int]::TryParse($p, [ref]$port) | Out-Null }
  if ($s) { Stop-ScheduledTask -TaskName $script:SaglikGorevAdi -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName $script:SaglikGorevAdi -Confirm:$false }
  if ($g) { $bos = Sunucuyu-Durdur $DepoKlasoru $port; Unregister-ScheduledTask -TaskName $script:GorevAdi -Confirm:$false; if (-not $bos) { Write-Host "UYARI: Port $port hâlâ dolu; sunucu süreci elle kapatılmalı." -ForegroundColor Yellow } }
  Write-Host "Kaldırıldı. Sunucu artık Windows açılışında başlamaz (elle 'npm run server' ile açabilirsiniz). Güvenlik duvarı kuralı için Kurulum > güvenlik duvarı kaldır." -ForegroundColor Green

}

# ---------------------------------------------------------------- TTPersisDb: programın kendi PostgreSQL hizmeti
$script:DbHizmet = "TTPersisDb"
$script:DbYonetici = "ttpersis_admin"

function Pg19-Bul {
  # PostgreSQL 19 programlarının klasörü: ayardaki TT_PG_BIN, kök\runtime\postgres, Windows'taki kurulumlar. Yalnız program dosyaları kullanılır.
  $aday = @()
  $a = (Env-Oku)["TT_PG_BIN"]; if ($a) { $aday += $a }
  $aday += @(Get-ChildItem -Path (Join-Path (Sunucu-Kok) "runtime\postgres\*\bin") -Directory -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
  foreach ($k in @(Get-ChildItem "HKLM:\SOFTWARE\PostgreSQL\Installations" -ErrorAction SilentlyContinue)) {
    $t = $k.GetValue("Base Directory"); if ($t) { $aday += (Join-Path $t "bin") }
  }
  if ($env:ProgramFiles) { $aday += (Join-Path $env:ProgramFiles "PostgreSQL\19\bin") }
  foreach ($b in $aday) {
    $tam = $true
    foreach ($p in "initdb", "pg_ctl", "postgres", "psql", "pg_isready") { if (-not (Test-Path -LiteralPath (Join-Path $b "$p.exe"))) { $tam = $false } }
    if (-not $tam) { continue }
    $s = (& (Join-Path $b "postgres.exe") --version 2>$null | Out-String)
    if ($s -match "\)\s+19[.\s]") { return $b }
  }
  return $null
}

function Db-HizmetBilgi {
  # Hizmet kayıtlıysa bilgisini, bu kurulumun veri klasörünü kullanıp kullanmadığıyla döndürür.
  $h = Get-CimInstance Win32_Service -Filter "Name='$($script:DbHizmet)'" -ErrorAction SilentlyContinue
  if (-not $h) { return $null }
  $veri = (Join-Path (Sunucu-Kok) "data\postgres").TrimEnd("\")
  $bizim = (([string]$h.PathName) -replace "/", "\").IndexOf("`"$veri`"", [StringComparison]::OrdinalIgnoreCase) -ge 0
  return @{ Durum = $h.State; Yol = $h.PathName; Bizim = $bizim }
}

function Parola-Uret {
  $b = New-Object byte[] 24
  $r = [Security.Cryptography.RandomNumberGenerator]::Create(); try { $r.GetBytes($b) } finally { $r.Dispose() }
  return -join ($b | ForEach-Object { $_.ToString("x2") })
}

function Dosya-Yaz([string]$yol, [string]$metin) { [IO.File]::WriteAllText($yol, $metin, (New-Object Text.UTF8Encoding($false))) }

function Klasor-Kilitle([string]$yol, [string[]]$hesaplar) {
  # Devralınan izinleri kaldırır; yalnız Yöneticiler, SYSTEM ve verilen hesaplar erişir. (SID: Türkçe Windows'ta grup adları farklıdır.)
  $izin = @("*S-1-5-32-544:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F") + @($hesaplar | ForEach-Object { "${_}:(OI)(CI)F" })
  $c = (& icacls.exe $yol /inheritance:r /grant:r @izin 2>&1 | Out-String)
  if ($LASTEXITCODE -ne 0) { throw "Klasör izni verilemedi ($yol): $($c.Trim())" }
}

function Ayar-Yaz([string]$dosya, $degerler) {
  # server.env içindeki satırları yerinde değiştirir (başında # olan örnek satır dahil), olmayanı sona ekler.
  $satirlar = New-Object Collections.Generic.List[string]
  foreach ($s in [IO.File]::ReadAllLines($dosya)) { $satirlar.Add($s) }
  foreach ($ad in $degerler.Keys) {
    $i = $satirlar.FindIndex([Predicate[string]] { param($x) $x -match "^\s*$ad\s*=" })
    if ($i -lt 0) { $i = $satirlar.FindIndex([Predicate[string]] { param($x) $x -match "^\s*#\s*$ad\s*=" }) }
    if ($i -ge 0) { $satirlar[$i] = "$ad=$($degerler[$ad])" } else { $satirlar.Add("$ad=$($degerler[$ad])") }
  }
  Dosya-Yaz $dosya (($satirlar -join "`r`n") + "`r`n")
}

function Db-Kur {
  # Ayrı veri klasörü (kök\data\postgres), yalnız 127.0.0.1, port 5433. Kurulu başka PostgreSQL hizmetine, verisine ve ayarına dokunmaz.
  # -SadeceKontrol: yalnız denetler. -HizmetsizDeneme: Windows hizmeti kaydetmeden dener (TT_ROOT ile geçici bir klasör ister).
  $ErrorActionPreference = "Continue"
  $kontrol = Arg-Var "-SadeceKontrol"; $deneme = Arg-Var "-HizmetsizDeneme"; $evet = Arg-Var "-Evet"
  $env:LC_ALL = "C"
  $kok = (Sunucu-Kok).TrimEnd("\")
  $veri = Join-Path $kok "data\postgres"; $gunluk = Join-Path $kok "logs\database"; $config = Join-Path $kok "config"
  $yarim = Join-Path $kok "data\.ttpersisdb-yarim"
  $parolaDosyasi = Join-Path $config "secrets\db-password"; $envDosya = Join-Path $config "server.env"
  $ben = "*" + [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $sorun = @()

  Baslik "TTPersisDb: denetim (hiçbir şey değişmez)"
  Write-Host "  Kök klasör: $kok"
  if ($deneme -and -not $env:TT_ROOT) { Hata "-HizmetsizDeneme yalnız TT_ROOT ile geçici bir klasörde çalışır."; exit 1 }
  if (-not $deneme -and -not (Yonetici-Mi)) {
    $m = "Yönetici izni yok. Bu pencereyi kapatın, ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır' deyin."
    if ($kontrol) { Uyari $m } else { $sorun += $m }
  }

  $bin = Pg19-Bul
  if ($bin) { Tamam "PostgreSQL 19 programları: $bin" }
  else { $sorun += "PostgreSQL 19 programları bulunamadı. Kuruluysa bin klasörünü config\server.env içine TT_PG_BIN=... olarak yazın; kurulu değilse PostgreSQL 19'u kurun." }

  $e = Env-Oku
  $port = 5433
  $ad = "ttpersis_main"; $kullanici = "ttpersis_app"
  if ($e["TT_DB_NAME"] -and $e["TT_DB_NAME"] -ne "ttpersis_dev") { $ad = $e["TT_DB_NAME"] }
  if ($e["TT_DB_USER"]) { $kullanici = $e["TT_DB_USER"] }
  foreach ($x in $ad, $kullanici) { if ($x -cnotmatch "^[a-z][a-z0-9_]{0,62}$") { $sorun += "Ayardaki '$x' adı kullanılamaz (küçük harf, rakam ve alt çizgi olmalı): $(Env-Dosyasi)" } }
  if ($kullanici -in "postgres", $script:DbYonetici) { $sorun += "TT_DB_USER '$kullanici' olamaz; uygulama yönetici hesabıyla bağlanmaz. ttpersis_app yazın." }

  $h = Db-HizmetBilgi
  $yarimVar = Test-Path -LiteralPath $yarim
  $dolu = (Test-Path -LiteralPath $veri) -and @(Get-ChildItem -LiteralPath $veri -Force -ErrorAction SilentlyContinue).Count -gt 0
  $mevcutVeri = $false
  if ($h -and -not $h.Bizim) { $sorun += "'$($script:DbHizmet)' adlı hizmet başka bir klasörü kullanıyor; dokunmadım: $($h.Yol)" }
  elseif ($h -and -not $yarimVar) {
    if ($h.Durum -eq "Running") { Tamam "$($script:DbHizmet) zaten kurulu ve çalışıyor; yapılacak bir şey yok."; exit 0 }
    Uyari "$($script:DbHizmet) kurulu ama çalışmıyor (durum: $($h.Durum))."
    if ($kontrol) { exit 1 }
    if ($sorun.Count -eq 0) {
      try { Start-Service -Name $script:DbHizmet -ErrorAction Stop; Tamam "$($script:DbHizmet) başlatıldı."; exit 0 }
      catch { $sorun += "Hizmet başlamadı: $($_.Exception.Message) Günlük: $gunluk" }
    }
  }
  if ($yarimVar) { Uyari "Önceki kurulum yarıda kalmış. Kurulum başlarsa yarım veri klasörü silinip baştan yapılır: $veri" }
  elseif ($dolu) {
    $surum = Join-Path $veri "PG_VERSION"
    if ((Test-Path -LiteralPath $surum) -and ([IO.File]::ReadAllText($surum).Trim() -eq "19")) {
      $mevcutVeri = $true
      Tamam "Veri klasöründe mevcut bir veritabanı var; SİLİNMEZ, hizmet ona bağlanır: $veri"
      $oto = Join-Path $veri "postgresql.auto.conf"
      if ((Test-Path -LiteralPath $oto) -and ([IO.File]::ReadAllText($oto) -match "(?m)^\s*port\s*=\s*'?(\d+)")) { $port = [int]$Matches[1] }
    } else { $sorun += "Veri klasörü boş değil ve PostgreSQL 19 verisi değil; dokunmadım: $veri" }
  } else { Tamam "Veri klasörü boş: $veri" }

  $d = Port-Dinleyen $port
  if ($d -and -not ($yarimVar -and $h)) { $sorun += "Port $port dolu (işlem $($d.OwningProcess)). O programı ben kapatmam; ne olduğunu öğrenmek için: Get-Process -Id $($d.OwningProcess)" }
  elseif (-not $d) { Tamam "Port $port boş." }

  $eskiEnv = Test-Path -LiteralPath $envDosya
  if (-not $eskiEnv -and -not (Test-Path -LiteralPath (Join-Path $script:Repo "config\server.env.example"))) { $sorun += "config\server.env.example bulunamadı; depo eksik klonlanmış olabilir." }
  if (-not $eskiEnv -and (Test-Path -LiteralPath (Join-Path $script:Repo ".env.local"))) { Uyari ".env.local bulundu. Kurulum config\server.env oluşturur ve ondan sonra .env.local okunmaz." }

  if ($sorun.Count -gt 0) {
    foreach ($s in $sorun) { Hata $s }
    Write-Host ""; Write-Host "KURULUM YAPILMADI, hiçbir şey değişmedi. Yukarıdaki [HATA] satırlarını düzeltip yeniden çalıştırın." -ForegroundColor Red
    exit 1
  }
  if ($kontrol) { Write-Host ""; Write-Host "Denetim tamam; hiçbir şey kurulmadı." -ForegroundColor Green; exit 0 }

  Baslik "Yapılacaklar"
  Write-Host "  - Windows hizmeti '$($script:DbHizmet)': bilgisayar açılınca başlar, yalnız bu bilgisayardan erişilir (127.0.0.1:$port)."
  if (-not $mevcutVeri) {
    Write-Host "  - Veritabanı '$ad' ve uygulama kullanıcısı '$kullanici' oluşturulur."
    Write-Host "  - Uygulama parolası $parolaDosyasi dosyasına yazılır."
    Write-Host "  - $envDosya $(if ($eskiEnv) { 'içindeki veritabanı satırları değişir (eski hali server.env.onceki olarak kalır)' } else { 'örnekten oluşturulur (sunucu portu 8444)' })."
  }
  Write-Host "  - Kurulu diğer PostgreSQL hizmetlerine, verilerine ve güvenlik duvarına DOKUNULMAZ."
  if (-not $evet) { $o = Read-Host "  Kurulsun mu? (e/H)"; if ($o -ne "e") { Write-Host "  Vazgeçildi. Hiçbir şey değişmedi."; exit 0 } }

  $psql = Join-Path $bin "psql.exe"; $pgctl = Join-Path $bin "pg_ctl.exe"
  $script:dbKaydettim = [bool]($yarimVar -and $h); $script:dbVeriBizim = $yarimVar; $script:dbParolaBizim = $false

  function DbDurdur {
    if ($script:dbKaydettim) {
      Stop-Service -Name $script:DbHizmet -Force -ErrorAction SilentlyContinue
      & $pgctl unregister -N $script:DbHizmet 2>&1 | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "'$($script:DbHizmet)' hizmet kaydı silinemedi." }
      $script:dbKaydettim = $false
    } elseif ($deneme -and (Test-Path -LiteralPath (Join-Path $veri "postmaster.pid"))) { & $pgctl -D $veri -m fast -w stop 2>&1 | Out-Null }
  }
  function DbGeriAl {
    # Yalnız BU kurulumun oluşturduklarını geri alır.
    DbDurdur
    if ($script:dbVeriBizim) {
      if (Test-Path -LiteralPath $veri) { Remove-Item -LiteralPath $veri -Recurse -Force -ErrorAction Stop }
      Remove-Item -LiteralPath $yarim -Force -ErrorAction SilentlyContinue
      $script:dbVeriBizim = $false
    }
    if ($script:dbParolaBizim) { Remove-Item -LiteralPath $parolaDosyasi -Force -ErrorAction SilentlyContinue; $script:dbParolaBizim = $false }
  }
  function Sql([string]$metin, [string]$kim, [string]$parola, [string]$db) {
    $env:PGPASSWORD = $parola
    try { $c = ($metin | & $psql -X -q -A -t -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $port -U $kim -d $db 2>&1 | Out-String).Trim(); $k = $LASTEXITCODE }
    finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
    if ($k -ne 0) { throw "Veritabanı komutu başarısız: $c" }
    return $c
  }

  $adim = ""
  try {
    if ($yarimVar) { $adim = "Yarım kurulumu temizleme"; DbGeriAl }

    $adim = "Klasörler"
    foreach ($k in (Split-Path $veri), $gunluk, (Split-Path $parolaDosyasi)) { New-Item -ItemType Directory -Force $k -ErrorAction Stop | Out-Null }
    Klasor-Kilitle (Join-Path $config "secrets") @($ben)

    if (-not $mevcutVeri) {
      $adim = "Parolalar"
      $uygParola = ""
      if (Test-Path -LiteralPath $parolaDosyasi) { $uygParola = [IO.File]::ReadAllText($parolaDosyasi).Trim() }
      if (-not $uygParola) { $uygParola = Parola-Uret; Dosya-Yaz $parolaDosyasi $uygParola; $script:dbParolaBizim = $true }
      if ($uygParola -match "['\\\r\n]" -or $uygParola -match "[^\x20-\x7e]") { throw "db-password dosyasındaki parola tırnak, ters bölü ya da Türkçe karakter içeriyor. Dosyayı silip yeniden çalıştırın; yeni parola üretilir." }
      $yonParola = Parola-Uret
      Write-Host ""
      Write-Host "  VERİTABANI YÖNETİCİ PAROLASI (yalnız şimdi gösterilir, hiçbir dosyaya yazılmaz):" -ForegroundColor Yellow
      Write-Host "    kullanıcı: $($script:DbYonetici)"
      Write-Host "    parola   : $yonParola"
      Write-Host "  Parola yöneticinize kaydedin. Geri yükleme ve bakım işlerinde gerekir."
      if (-not $evet) { Read-Host "  Kaydettikten sonra Enter" | Out-Null }

      $adim = "Veri klasörünü hazırlama (initdb)"
      Dosya-Yaz $yarim "kurulum suruyor"
      $script:dbVeriBizim = $true
      New-Item -ItemType Directory -Force $veri -ErrorAction Stop | Out-Null
      Klasor-Kilitle $veri @($ben)
      $pw = Join-Path $config "secrets\.initdb"
      Dosya-Yaz $pw $yonParola
      try { $c = (& (Join-Path $bin "initdb.exe") -D $veri -U $script:DbYonetici "--pwfile=$pw" --auth=scram-sha-256 --encoding=UTF8 --locale=C 2>&1 | Out-String); $k = $LASTEXITCODE }
      finally { Remove-Item -LiteralPath $pw -Force -ErrorAction SilentlyContinue }
      if ($k -ne 0) { throw "initdb çıkış kodu ${k}: $($c.Trim())" }
      $ayar = @(
        "listen_addresses = '127.0.0.1'", "port = $port", "password_encryption = 'scram-sha-256'", "timezone = 'Europe/Istanbul'", "log_timezone = 'Europe/Istanbul'",
        "logging_collector = on", "log_directory = '$(($gunluk -replace '\\', '/') -replace "'", "''")'", "log_filename = 'postgres-%a.log'", "log_truncate_on_rotation = on", "log_rotation_age = '1d'", "log_rotation_size = 0"
      )
      Dosya-Yaz (Join-Path $veri "postgresql.auto.conf") (($ayar -join "`n") + "`n")
      Tamam "Veri klasörü hazır."
    }

    if ($deneme) {
      $adim = "Başlatma (hizmetsiz deneme)"
      Start-Process -FilePath $pgctl -ArgumentList "-D", "`"$veri`"", "-W", "start" -WindowStyle Hidden
    } else {
      $adim = "Windows hizmetini kaydetme"
      # Hizmete özel sanal hesap: parolası yoktur, eski PostgreSQL'in hesabıyla (NetworkService) ortak hakkı olmaz.
      $hesap = "NT SERVICE\$($script:DbHizmet)"
      $c = (& $pgctl register -N $script:DbHizmet -U $hesap -D $veri -S auto -w 2>&1 | Out-String)
      if ($LASTEXITCODE -ne 0) { throw "Hizmet kaydedilemedi: $($c.Trim())" }
      $script:dbKaydettim = $true
      Klasor-Kilitle $veri @($hesap)
      Klasor-Kilitle $gunluk @($hesap)
      & sc.exe failure $script:DbHizmet reset= 86400 actions= restart/60000/restart/60000/restart/300000 2>&1 | Out-Null
      if ($LASTEXITCODE -ne 0) { Uyari "Çökünce yeniden başlatma ayarı yazılamadı; hizmet yine de çalışır." }
      $adim = "Hizmeti başlatma"
      Start-Service -Name $script:DbHizmet -ErrorAction Stop
    }
    $hazir = $false
    for ($i = 0; $i -lt 60 -and -not $hazir; $i++) {
      & (Join-Path $bin "pg_isready.exe") -q -h 127.0.0.1 -p $port 2>&1 | Out-Null
      if ($LASTEXITCODE -eq 0) { $hazir = $true } else { Start-Sleep -Seconds 1 }
    }
    if (-not $hazir) { throw "Veritabanı 60 saniyede yanıt vermedi." }
    Tamam "Veritabanı çalışıyor: 127.0.0.1:$port"

    if (-not $mevcutVeri) {
      $adim = "Kullanıcı ve veritabanı oluşturma"
      Sql "CREATE ROLE $kullanici LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '$uygParola';`nCREATE DATABASE $ad OWNER $kullanici;" $script:DbYonetici $yonParola "postgres" | Out-Null
      $adim = "Uygulama kullanıcısıyla bağlantı denemesi"
      $s = Sql "SELECT current_user || ' / ' || current_database() || ' / ' || current_setting('server_version');" $kullanici $uygParola $ad
      Tamam "Bağlantı denendi: $s"
      Remove-Item -LiteralPath $yarim -Force -ErrorAction Stop
      $script:dbVeriBizim = $false; $script:dbParolaBizim = $false
    }
  } catch {
    $neden = $_.Exception.Message
    Write-Host ""; Hata "$adim adımında durdu: $neden"
    $son = Get-ChildItem -LiteralPath $gunluk -Filter *.log -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($son) { Write-Host "  Veritabanı günlüğünün son satırları ($($son.FullName)):"; Get-Content -LiteralPath $son.FullName -Tail 5 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "    $_" } }
    try {
      DbGeriAl
      Write-Host "  Bu denemede oluşturulan hizmet kaydı ve yarım veri geri alındı. Mevcut veriye ve diğer PostgreSQL'e dokunulmadı." -ForegroundColor Yellow
      Write-Host "  Ne yapmalı: yukarıdaki nedeni giderip aynı maddeyi yeniden çalıştırın. Çözülmezse bu ekranın görüntüsünü Claude'a gönderin (yönetici parolası görünüyorsa kapatın)." -ForegroundColor Yellow
    } catch {
      Hata "Geri alma tamamlanamadı: $($_.Exception.Message)"
      Write-Host "  Ne yapmalı: bilgisayarı yeniden başlatıp aynı maddeyi yeniden çalıştırın; yarım kurulumu kendisi temizler." -ForegroundColor Yellow
    }
    exit 1
  }

  if (-not $mevcutVeri) {
    $yeni = [ordered]@{ TT_DB_HOST = "127.0.0.1"; TT_DB_PORT = "$port"; TT_DB_NAME = $ad; TT_DB_USER = $kullanici; TT_PG_BIN = $bin }
    try {
      if ($eskiEnv) { Copy-Item -LiteralPath $envDosya "$envDosya.onceki" -Force -ErrorAction Stop }
      else { Copy-Item -LiteralPath (Join-Path $script:Repo "config\server.env.example") $envDosya -ErrorAction Stop; $yeni["TT_PORT"] = "8444" }
      Ayar-Yaz $envDosya $yeni
      Tamam "Ayarlar yazıldı: $envDosya"
    } catch {
      Hata "Veritabanı kuruldu ama ayar dosyası yazılamadı: $($_.Exception.Message)"
      Write-Host "  Ne yapmalı: $envDosya dosyasına şu satırları elle yazın:" -ForegroundColor Yellow
      foreach ($k in $yeni.Keys) { Write-Host "    $k=$($yeni[$k])" }
      exit 1
    }
  }
  Write-Host ""
  Write-Host "KURULUM TAMAM: $($script:DbHizmet) (127.0.0.1:$port, veritabanı $ad)." -ForegroundColor Green
  Write-Host "  Sıradaki: $($script:Repo) klasöründe 'npm ci' ve 'npm run db:migrate' (tabloları oluşturur)."
  exit 0
}

function Db-Kaldir {
  # Yalnız hizmet kaydını kaldırır; veri klasörü, yedekler ve ayarlar kalır.
  $ErrorActionPreference = "Continue"
  Baslik "TTPersisDb hizmetini kaldır"
  if (-not (Yonetici-Mi)) { Hata "Yönetici gerekir (ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır')."; exit 1 }
  $h = Db-HizmetBilgi
  if (-not $h) { Write-Host "  $($script:DbHizmet) kurulu değil; yapılacak bir şey yok."; exit 0 }
  if (-not $h.Bizim) { Hata "'$($script:DbHizmet)' başka bir klasörü kullanıyor; dokunmadım: $($h.Yol)"; exit 1 }
  Write-Host "  Veritabanı durur; program çalışıyorsa herkes bağlantısını kaybeder." -ForegroundColor Yellow
  Write-Host "  Veriler SİLİNMEZ: $(Join-Path (Sunucu-Kok) 'data\postgres'). Kurulumu yeniden çalıştırınca aynı veriyle devam eder."
  $o = Read-Host "  Kaldırılsın mı? (e/H)"
  if ($o -ne "e") { Write-Host "  Vazgeçildi."; exit 0 }
  try { if ($h.Durum -ne "Stopped") { Stop-Service -Name $script:DbHizmet -Force -ErrorAction Stop } }
  catch { Hata "Hizmet durdurulamadı: $($_.Exception.Message) Programı kapatıp yeniden deneyin; hiçbir şey kaldırılmadı."; exit 1 }
  $c = (& sc.exe delete $script:DbHizmet 2>&1 | Out-String)
  if ($LASTEXITCODE -ne 0) { Hata "Hizmet kaydı silinemedi: $($c.Trim())"; exit 1 }
  Tamam "$($script:DbHizmet) kaldırıldı; veri klasörü yerinde."
  exit 0
}

# ---------------------------------------------------------------- Menü

function Yardim {
  Write-Host ""
  Write-Host "  ttpersis                 menüyü açar"
  Write-Host "  ttpersis durum           hizmetler, port, sağlık, son yedek, disk"
  Write-Host "  ttpersis log [satır] [-f] son günlük satırları (-f: canlı izle)"
  Write-Host "  ttpersis ayar            ayarlar (parolalar maskeli)"
  Write-Host "  ttpersis baslat|durdur|yeniden   sunucu hizmeti (yönetici)"
  Write-Host "  ttpersis yedek           şifreli yedek alır"
  Write-Host "  ttpersis geri-yukle      yedeği deneme veritabanına açıp sınar (canlıya dokunmaz)"
  Write-Host "  ttpersis ozel [ad]       ops\custom içindeki betikleri listeler/çalıştırır"
  Write-Host "  guncelle | eve-al | kur"
}

function Menu {
  while ($true) {
    Clear-Host
    Write-Host "================ TT Persis yönetim ================" -ForegroundColor Cyan
    Write-Host "  Kök: $(Sunucu-Kok)"
    Write-Host ""
    Write-Host "  1) Durum"
    Write-Host "  2) Başlat / durdur / yeniden başlat"
    Write-Host "  3) Yedek al"
    Write-Host "  4) Güncelle"
    Write-Host "  5) Geri yükle (prova)"
    Write-Host "  6) Eve alma paketi"
    Write-Host "  7) Günlükleri göster"
    Write-Host "  8) Ayarlar"
    Write-Host "  9) Kurulum / onarım"
    Write-Host "  O) Özel betikler"
    Write-Host "  0) Çıkış"
    Write-Host ""
    $s = (Read-Host "Seçiminiz").Trim()
    switch -Regex ($s) {
      "^1$" { Goster-Durum }
      "^2$" { Hizmet-Menu }
      "^3$" { Yedek-Al }
      "^4$" { Guncelle }
      "^5$" { Geri-Yukle }
      "^6$" { Eve-Alma }
      "^7$" { Goster-Log }
      "^8$" { Goster-Ayar }
      "^9$" { Kurulum }
      "^[oO]$" { Ozel-Betikler }
      "^0$" { return }
      default { Hata "Geçersiz seçim." }
    }
    Write-Host ""
    Read-Host "Menüye dönmek için Enter"
  }
}

# ---------------------------------------------------------------- Giriş noktası

switch ($Komut.ToLowerInvariant()) {
  "" { Menu }
  "menu" { Menu }
  "durum" { Goster-Durum }
  "log" {
    $sat = 40; $canli = $false
    foreach ($a in $Arg) { if ($a -eq "-f") { $canli = $true } elseif ($a -match "^\d+$") { $sat = [int]$a } }
    Goster-Log $sat $canli
  }
  "ayar" { Goster-Ayar }
  "yedek" { Yedek-Al }
  "baslat" { Hizmet-Islem "baslat" }
  "durdur" { Hizmet-Islem "durdur" }
  "yeniden" { Hizmet-Islem "yeniden" }
  "geri-yukle" { Geri-Yukle }
  "ozel" { Ozel-Betikler ($Arg | Select-Object -First 1) }
  { $_ -in "yardim", "help", "-h", "/?" } { Yardim }
  "guncelle" { Guncelle }
  "_guncelle" { Guncelle-Calistir }
  "_kur" { Otomatik-Baslatma-Kur }
  "_kaldir" { Otomatik-Baslatma-Kaldir }
  "_saglik" { Saglik-Kontrol }
  "_db-kur" { Db-Kur }
  "_db-kaldir" { Db-Kaldir }
  "_sunucu" { Sunucu-Calistir }
  "eve-al" { Eve-Alma }
  "kur" { Kurulum }
  default { Hata "Bilinmeyen komut: $Komut"; Yardim; exit 1 }
}
