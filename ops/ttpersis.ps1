<#
  TT Persis yönetim menüsü (tek dosya).
  Kullanım: menü için çift tıklayın (ttpersis.cmd). Komut satırı: ttpersis durum | log [satir] [-f] | ayar | ozel [ad] | yardim

  Durum: İSKELET. Yalnız OKUMA maddeleri çalışır (durum, log, ayar, özel betikler).
  Yedek (menü 3) çalışır; geri yükleme, güncelleme, hizmet, eve alma ve kurulum "planlı"dır; bu dosyaya sonra eklenir.
  Kural: parola betiğe yazılmaz; ayarlar config\server.env (yoksa .env.local) dosyasından okunur ve ekranda maskelenir.
#>
param(
  [Parameter(Position = 0)][string]$Komut = "",
  [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Arg = @()
)
$ErrorActionPreference = "Stop"
$script:Repo = Split-Path -Parent $PSScriptRoot

# ---------------------------------------------------------------- Yardımcılar

function Sunucu-Kok {
  # Sunucuda uygulama <kök>\app içindedir; depo klasörü "app" ise kök bir üst klasördür.
  if ($env:TT_ROOT) { return $env:TT_ROOT }
  if ((Split-Path -Leaf $script:Repo) -ieq "app") { return (Split-Path -Parent $script:Repo) }
  return $script:Repo
}

function Env-Dosyasi {
  $yeni = Join-Path (Sunucu-Kok) "config\server.env"
  if (Test-Path $yeni) { return $yeni }
  $eski = Join-Path $script:Repo ".env.local"
  if (Test-Path $eski) { return $eski }
  return $null
}

function Env-Oku {
  # KEY=değer satırlarını okur; yorum (#) ve boş satırları atlar. Ortam değişkeni dosyadan önceliklidir.
  $d = @{}
  $dosya = Env-Dosyasi
  if ($dosya) {
    foreach ($s in (Get-Content -LiteralPath $dosya -Encoding UTF8)) {
      $t = $s.Trim()
      if ($t -eq "" -or $t.StartsWith("#")) { continue }
      $i = $t.IndexOf("=")
      if ($i -lt 1) { continue }
      $d[$t.Substring(0, $i).Trim()] = $t.Substring($i + 1).Trim().Trim('"')
    }
  }
  foreach ($k in @($d.Keys)) { $v = [Environment]::GetEnvironmentVariable($k); if ($v) { $d[$k] = $v } }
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
  foreach ($k in "TT_PORT", "TT_SERVER_PORT") { if ($e[$k]) { return [int]$e[$k] } }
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
  $yedekKlasor = if ($e["TT_YEDEK_KLASOR"]) { $e["TT_YEDEK_KLASOR"] } else { Join-Path $kok "backups" }
  if (Test-Path -LiteralPath $yedekKlasor) {
    $son = Get-ChildItem -LiteralPath $yedekKlasor -Recurse -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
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
  if ($Canli) { Get-Content -LiteralPath $dosya.FullName -Tail $Satir -Wait } else { Get-Content -LiteralPath $dosya.FullName -Tail $Satir }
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
  if (-not $e["TT_YEDEK_KLASOR"]) { $eksik += "TT_YEDEK_KLASOR" }
  if (-not $e["TT_YEDEK_PAROLA"] -or $e["TT_YEDEK_PAROLA"].Length -lt 16) { $eksik += "TT_YEDEK_PAROLA (en az 16 karakter)" }
  if (-not $e["TT_PG_USER"] -or -not $e["TT_PG_PASSWORD"]) { $eksik += "TT_PG_USER / TT_PG_PASSWORD" }
  if ($eksik.Count -gt 0) { Hata "Ayar eksik: $($eksik -join ', '). Ayar dosyası: $(Env-Dosyasi)"; return }
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Hata "Node.js bulunamadı (PATH)."; return }
  if (-not $e["TT_YEDEK_KOPYA_KLASOR"]) { Uyari "TT_YEDEK_KOPYA_KLASOR tanımlı değil: yedek yalnız bu bilgisayarda kalacak (ikinci kopya yok)." }
  Write-Host "  Yedek klasörü: $($e['TT_YEDEK_KLASOR'])"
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

# ---------------------------------------------------------------- Menü

function Yardim {
  Write-Host ""
  Write-Host "  ttpersis                 menüyü açar"
  Write-Host "  ttpersis durum           hizmetler, port, sağlık, son yedek, disk"
  Write-Host "  ttpersis log [satır] [-f] son günlük satırları (-f: canlı izle)"
  Write-Host "  ttpersis ayar            ayarlar (parolalar maskeli)"
  Write-Host "  ttpersis yedek           şifreli yedek alır"
  Write-Host "  ttpersis ozel [ad]       ops\custom içindeki betikleri listeler/çalıştırır"
  Write-Host "  (planlı) baslat | durdur | guncelle | geri-yukle | eve-al | kur"
}

function Menu {
  while ($true) {
    Clear-Host
    Write-Host "================ TT Persis yönetim ================" -ForegroundColor Cyan
    Write-Host "  Kök: $(Sunucu-Kok)"
    Write-Host ""
    Write-Host "  1) Durum"
    Write-Host "  2) Başlat / durdur / yeniden başlat   (planlı)"
    Write-Host "  3) Yedek al"
    Write-Host "  4) Güncelle                            (planlı)"
    Write-Host "  5) Geri yükle                          (planlı)"
    Write-Host "  6) Eve alma paketi                     (planlı)"
    Write-Host "  7) Günlükleri göster"
    Write-Host "  8) Ayarlar"
    Write-Host "  9) Kurulum / onarım                    (planlı)"
    Write-Host "  O) Özel betikler"
    Write-Host "  0) Çıkış"
    Write-Host ""
    $s = (Read-Host "Seçiminiz").Trim()
    switch -Regex ($s) {
      "^1$" { Goster-Durum }
      "^2$" { Planli "Hizmet başlat/durdur" }
      "^3$" { Yedek-Al }
      "^4$" { Planli "Güncelleme" }
      "^5$" { Planli "Geri yükleme" }
      "^6$" { Planli "Eve alma paketi" }
      "^7$" { Goster-Log }
      "^8$" { Goster-Ayar }
      "^9$" { Planli "Kurulum/onarım" }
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
  "ozel" { Ozel-Betikler ($Arg | Select-Object -First 1) }
  { $_ -in "yardim", "help", "-h", "/?" } { Yardim }
  { $_ -in "baslat", "durdur", "guncelle", "geri-yukle", "eve-al", "kur" } { Planli $Komut }
  default { Hata "Bilinmeyen komut: $Komut"; Yardim; exit 1 }
}
