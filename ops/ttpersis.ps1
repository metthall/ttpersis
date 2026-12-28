<#
  TT Persis yönetim menüsü (tek dosya).
  Kullanım: menü için çift tıklayın (ttpersis.cmd). Komut satırı: ttpersis durum | log [satir] [-f] | ayar | ozel [ad] | yardim

  Durum: İSKELET. Yalnız OKUMA maddeleri çalışır (durum, log, ayar, özel betikler).
  Tüm menü maddeleri yazıldı; güncelleme, eve alma ve kurulum şimdilik eski hizmet\ betiklerini çağırır (WinSW hizmetleri hâlâ planlı).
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

function Geri-Yukle {
  # GÜVENLİ sürüm: seçilen yedeği BOŞ bir deneme veritabanına açar ve tabloları sayar (apps\server\scripts\geri-yukleme-denemesi.mjs).
  # Canlı veritabanına dokunmaz. Canlıya geri koyma bilerek yok (tasarım: docs\sunucu\yedek-guncelleme.md).
  $e = Env-Oku
  Baslik "Geri yükle (prova: yedek deneme veritabanına açılır)"
  $klasor = $e["TT_YEDEK_KLASOR"]
  if (-not $klasor -or -not (Test-Path -LiteralPath $klasor)) { Hata "Yedek klasörü yok ya da TT_YEDEK_KLASOR tanımsız."; return }
  if (-not $e["TT_YEDEK_PAROLA"]) { Hata "TT_YEDEK_PAROLA tanımlı değil (yedeği çözmek için gerekir)."; return }
  $deneme = $e["TT_PG_DENEME_DB"]
  if (-not $deneme) { Hata "TT_PG_DENEME_DB tanımlı değil. Önce BOŞ bir deneme veritabanı açıp adını bu ayara yazın."; return }
  if ($deneme -eq $e["TT_PG_DATABASE"]) { Hata "Deneme veritabanı canlı veritabanıyla aynı olamaz. Durduruldu."; return }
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
  Write-Host "  Hedef (deneme) veritabanı: $deneme   [canlı: $($e['TT_PG_DATABASE']) - dokunulmaz]" -ForegroundColor Yellow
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

function Hizmet-Betigi($ad, [string[]]$arg = @()) {
  # Eski hizmet\ klasöründeki sağlam betikleri çalıştırır (ops yazılınca bunlar buraya taşınacak).
  $yol = Join-Path $script:Repo "apps\server\hizmet\$ad"
  if (-not (Test-Path -LiteralPath $yol)) { Hata "Betik yok: $yol"; return }
  & powershell -NoProfile -ExecutionPolicy Bypass -File $yol @arg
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
    "1" { Hizmet-Betigi "guncelle.ps1" @("-SadeceKontrol") }
    "2" {
      Write-Host "  Sunucu kısa süre kapanır; herkesin programdan çıktığından emin olun." -ForegroundColor Yellow
      $o = Read-Host "  Devam edilsin mi? (e/H)"
      if ($o -eq "e") { Hizmet-Betigi "guncelle.ps1" } else { Write-Host "  Vazgeçildi." }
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
  Write-Host "  q) Geri"
  Write-Host "  Not: WinSW hizmeti (TTPersis, TTPersisDb) henüz yazılmadı; şimdilik Görev Zamanlayıcı ile kurulur." -ForegroundColor DarkGray
  $s = Read-Host "  Seçim"
  switch ($s) {
    "1" { Hizmet-Betigi "hizmet-kur.ps1" @("-SadeceKontrol") }
    "2" {
      if (-not (Yonetici-Mi)) { Hata "ttpersis.cmd'yi 'Yönetici olarak çalıştır' ile açın."; return }
      Hizmet-Betigi "hizmet-kur.ps1"
    }
    "3" { Node-Betigi "sertifika-uret.mjs" }
    "4" { if (-not (Yonetici-Mi)) { Hata "Yönetici gerekir."; return }; & cmd /c (Join-Path $script:Repo "apps\server\hizmet\guvenlik-duvari-ac.cmd") }
    "5" { if (-not (Yonetici-Mi)) { Hata "Yönetici gerekir."; return }; & cmd /c (Join-Path $script:Repo "apps\server\hizmet\guvenlik-duvari-kaldir.cmd") }
    default { }
  }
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
  "eve-al" { Eve-Alma }
  "kur" { Kurulum }
  default { Hata "Bilinmeyen komut: $Komut"; Yardim; exit 1 }
}
