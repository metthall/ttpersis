<#
  TT Persis yönetim menüsü (tek dosya).
  Kullanım: menü için çift tıklayın (ttpersis.cmd). Komut satırı: ttpersis durum | log [satir] [-f] | ayar | ozel [ad] | yardim

  Durum: Windows'ta yalnız OKUMA maddeleri denendi (durum, log, ayar, özel betik listesi).
  Tüm menü maddeleri yazıldı; güncelleme, eve alma ve kurulum bu dosyadadır. Sunucu TTPersis (WinSW), veritabanı TTPersisDb Windows hizmetidir.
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
$script:GizliDosyalar = @{ "db-password" = "TT_DB_PASSWORD"; "db-readonly-password" = "TT_DB_READONLY_PASSWORD"; "backup-password" = "TT_BACKUP_PASSWORD"; "integrations\google-client-secret" = "TT_GOOGLE_CLIENT_SECRET"; "integrations\anthropic-api-key" = "TT_ANTHROPIC_API_KEY"; "integrations\claude-oauth-token" = "TT_CLAUDE_OAUTH_TOKEN" }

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
    else { Write-Host "  $ad kurulu değil (menü 9: Kurulum)" }
  }
  $mh = Get-Service -Name $script:ModelHizmet -ErrorAction SilentlyContinue
  if ($mh) { if ($mh.Status -eq "Running") { Tamam "$($script:ModelHizmet) çalışıyor (yerel yapay zekâ modeli)" } else { Uyari "$($script:ModelHizmet) durumu: $($mh.Status) (yalnız yerel model etkilenir)" } }

  $port = Port-Bul $e
  Baslik "Sunucu (port $port)"
  $dinle = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
  if ($dinle) { Tamam "Port $port dinleniyor" } else { Uyari "Port $port dinlenmiyor (sunucu kapalı olabilir)." }
  if (Get-Command node -ErrorAction SilentlyContinue) {
    # Node ile denetlenir: Windows PowerShell 5.1 kendi imzalı sertifikada güvenilir çalışmıyor.
    $c = (& node (Join-Path $script:Repo "apps\server\scripts\saglik-https.mjs") 2>&1 | Out-String).Trim()
    $r = $null; try { $r = $c | ConvertFrom-Json } catch { }
    if ($r -and $r.ok) { Tamam "Sağlık: iyi (veritabanı tabloları $($r.sema)/$($r.beklenen))" }
    elseif ($r -and $r.durum) { Uyari "Sunucu yanıt veriyor ama sağlıklı değil: $($r.durum)" }
    else { Hata "Sunucuya ulaşılamadı: $(if ($r) { $r.mesaj } else { $c })" }
  } else { Uyari "Node.js bulunamadı; sağlık denetlenemedi." }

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
  if (-not $e["TT_BACKUP_DIR"]) { Uyari "Otomatik yedek kapalı. Açmak için: menü 9 > 10 (yönetici)." }
  else {
    $yd = Yedek-Durumu $yedekKlasor
    if ($yd -and -not $yd.tamam) { Uyari "Son yedek çalışması tamamlanamadı: $($yd.hata)" }
    Write-Host "  Otomatik yedek açık (sunucu hizmeti çalışırken). Saati: yönetim sayfası > Ayarlar"
    $dd = Drive-Durumu $yedekKlasor
    if (-not $dd) { Uyari "Google Drive kopyası kapalı: yedekler yalnız bu bilgisayarda. Açmak için: menü 9 > 11 (yönetici)." }
    else {
      $db = if ($dd.sonBasari) { ([datetime]$dd.sonBasari).ToLocalTime() } else { $null }
      if ($dd.tamam -and $db -gt (Get-Date).AddHours(-48)) { Tamam "Google Drive kopyası: $($dd.sonYedek) ($($db.ToString('dd.MM.yyyy HH:mm')) denetlendi)" }
      else { Uyari "Google Drive kopyası güncel değil (son başarılı: $(if ($db) { $db.ToString('dd.MM.yyyy HH:mm') } else { 'yok' })). $($dd.hata) Kopya yalnız Drive kullanıcısının oturumu açıkken yapılır." }
    }
  }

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
  $adaylar += (Join-Path (Sunucu-Kok) "logs")
  $adaylar = @($adaylar | ForEach-Object { (Join-Path $_ "server"); $_ }) + (Join-Path $script:Repo "kayit")   # önce sunucunun kendi günlüğü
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

function Yedek-Durumu([string]$klasor) {
  # yedek.mjs'nin yazdığı son durum (tamam, sonBasari, hata, zaman); yoksa $null.
  try { return ([IO.File]::ReadAllText((Join-Path $klasor "yedek-durum.json")) | ConvertFrom-Json) } catch { return $null }
}

function Yedek-Al {
  # Şifreli yedeği apps\server\scripts\yedek.mjs alır (pg_dump + AES-256-GCM + doğrulama + saklama + varsa ikinci kopya).
  $e = Env-Oku
  Baslik "Yedek al"
  $eksik = @()
  if (-not $e["TT_BACKUP_DIR"]) { $eksik += "TT_BACKUP_DIR" }
  if (-not $e["TT_BACKUP_PASSWORD"] -or $e["TT_BACKUP_PASSWORD"].Length -lt 16) { $eksik += "TT_BACKUP_PASSWORD (en az 16 karakter)" }
  if (-not $e["TT_DB_USER"] -or -not $e["TT_DB_PASSWORD"]) { $eksik += "TT_DB_USER / TT_DB_PASSWORD" }
  if ($eksik.Count -gt 0) { Hata "Ayar eksik: $($eksik -join ', '). Ayar dosyası: $(Env-Dosyasi). İkisini birden hazırlayan madde: menü 9 > 10."; return }
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Hata "Node.js bulunamadı (PATH)."; return }
  if (-not $e["TT_YEDEK_KOPYA_KLASOR"] -and -not (Drive-Durumu $e["TT_BACKUP_DIR"])) { Uyari "TT_YEDEK_KOPYA_KLASOR tanımlı değil: yedek yalnız bu bilgisayarda kalacak (ikinci kopya yok)." }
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
  if (-not $s) { Uyari "'$ad' hizmeti kurulu değil. Kurmak için: menü 9 > 2) Sunucu hizmetini kur."; return }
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

function Veri-Aktar([string]$yon) {
  # Eski sistemin yedek dosyasını (ttpersis_dump_org.dump + künyesi) alır ya da son aktarımı geri alır. Eski sisteme bağlanmaz.
  Baslik $(if ($yon -eq "al") { "Eski sistemin yedeğini bu sunucuya al" } else { "Aktarımı geri al" })
  if (-not (Yonetici-Mi)) { Hata "Yönetici izni yok. Bu pencereyi kapatın, ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır' deyin. Hiçbir şey değiştirilmedi."; return }
  Write-Host "  Veritabanı yönetici kullanıcısı: $($script:DbYonetici)   (parolası sorulacak; TTPersisDb kurulurken gösterilmişti)"
  if ($yon -ne "al") { Node-Betigi "db-tasi.mjs" @("geri"); return }
  Write-Host "  Dosyadaki kullanıcı hesapları alınmaz; yalnız bu sunucudaki admin hesabı kalır."
  $k = (Read-Host "  ttpersis_dump_org.dump ve ttpersis_dump_org.kunye.json dosyalarının klasörü (boş = vazgeç)").Trim().Trim('"')
  if ($k) { Node-Betigi "db-tasi.mjs" @("al", "--yalniz-admin", "--klasor=$k") }
}

function Access-Raporlama([string]$islem) {
  Baslik "Access raporlama hesabı"
  if ($islem -notin "kur", "kapat") { Hata "İşlem kur veya kapat olmalı."; return }
  $rol = (Read-Host "  Hesap adı (tt_access_ ile başlamalı; boş = vazgeç)").Trim()
  if (-not $rol) { return }
  if ($rol -cnotmatch '^tt_access_[a-z0-9_]{1,30}$') { Hata "Geçersiz Access hesap adı."; return }
  $firmalar = ""; $ucret = "0"; $parola = $null
  if ($islem -eq "kur") {
    $firmalar = (Read-Host "  İzin verilen firma kimlikleri (virgülle; ör. 1,2)").Trim()
    if ($firmalar -notmatch '^\s*[1-9][0-9]*\s*(,\s*[1-9][0-9]*\s*)*$') { Hata "Geçerli firma kimliklerini yazın."; return }
    $cevap = (Read-Host "  Bu firmaların ücret/bordro raporları da açılsın mı? (e/H)").Trim()
    if ($cevap -ieq "e") { $ucret = "1" }
    $parola = Read-Host "  Yeni Access parolası (20-128 ASCII karakter; Türkçe harf yok; görünmez)" -AsSecureString
    $tekrar = Read-Host "  Access parolasını tekrar yazın" -AsSecureString
  }
  $yonetici = (Read-Host "  PostgreSQL yönetici hesabı (boş = $($script:DbYonetici))").Trim()
  if (-not $yonetici) { $yonetici = $script:DbYonetici }
  $yonParola = Read-Host "  PostgreSQL yönetici parolası (görünmez)" -AsSecureString
  # Sırlar yalnız alt sürecin ortamında; dosyaya, komut satırına ve çıktıya yazılmaz.
  $adlar = @("TT_DB_ADMIN_USER", "TT_DB_ADMIN_PASSWORD", "TT_ACCESS_ROLE", "TT_ACCESS_PASSWORD", "TT_ACCESS_COMPANIES", "TT_ACCESS_SALARY")
  $once = @{}
  foreach ($ad in $adlar) { $once[$ad] = [Environment]::GetEnvironmentVariable($ad, "Process") }
  function Gizli-Coz($deger) {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($deger)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  }
  try {
    $env:TT_ACCESS_PASSWORD = ""
    if ($islem -eq "kur") {
      $env:TT_ACCESS_PASSWORD = Gizli-Coz $parola
      if ($env:TT_ACCESS_PASSWORD -cne (Gizli-Coz $tekrar)) { Hata "Access parolaları eşleşmiyor; hesap açılmadı."; return }
    }
    $env:TT_DB_ADMIN_USER = $yonetici
    $env:TT_DB_ADMIN_PASSWORD = Gizli-Coz $yonParola
    $env:TT_ACCESS_ROLE = $rol
    $env:TT_ACCESS_COMPANIES = $firmalar
    $env:TT_ACCESS_SALARY = $ucret
    Push-Location $script:Repo
    try {
      & node --import tsx (Join-Path $script:Repo "packages\db-pg\src\access-reporting-cli.ts") $islem
      if ($LASTEXITCODE -ne 0) { throw "Access işlemi tamamlanamadı. Ekrandaki açıklamayı kontrol edin." }
    } finally { Pop-Location }
  } finally {
    foreach ($ad in $adlar) { [Environment]::SetEnvironmentVariable($ad, $once[$ad], "Process") }
    if ($parola) { $parola.Dispose(); $tekrar.Dispose() }
    $yonParola.Dispose()
  }
}

function Kurulum {
  Baslik "Kurulum / onarım"
  Write-Host "  1) Sunucu hizmeti (TTPersis): denetim (hiçbir şey değişmez)"
  Write-Host "  2) Sunucu hizmetini kur / onar (yönetici gerekir)"
  Write-Host "  3) HTTPS sertifikası üret"
  Write-Host "  4) Güvenlik duvarı kuralını aç   5) Güvenlik duvarı kuralını kaldır"
  Write-Host "  6) Sunucu hizmetini kaldır, veriler kalır (yönetici gerekir)"
  Write-Host "  7) Veritabanı hizmeti (TTPersisDb): denetim (hiçbir şey değişmez)"
  Write-Host "  8) Veritabanı hizmetini kur (yönetici gerekir)"
  Write-Host "  9) Veritabanı hizmetini kaldır, veriler kalır (yönetici gerekir)"
  Write-Host "  10) Otomatik yedeği aç: her gün 20:00 (yönetici gerekir)"
  Write-Host "  11) Yedekleri Google Drive'a kopyala (yönetici gerekir)   12) Drive kopyasını kapat"
  Write-Host "  13) Eski sistemin yedeğini bu sunucuya al (yönetici gerekir)   14) Aktarımı geri al (yönetici gerekir)"
  Write-Host "  15) Yerel yapay zekâ modelini kur (yönetici gerekir)   16) Yerel modeli kaldır (yönetici gerekir)"
  Write-Host "  17) Access raporlama hesabı aç   18) Access raporlama hesabını kapat (PostgreSQL yöneticisi gerekir)"
  Write-Host "  q) Geri"
  Write-Host "  İlk kurulumda sıra: 7, 8 (veritabanı), 3 (sertifika), 1, 2 (sunucu), 10 (yedek), 11 (Drive kopyası)." -ForegroundColor DarkGray
  if (Get-ScheduledTask -TaskName "HRStudioSunucu", "HRStudioSaglik" -ErrorAction SilentlyContinue) { Write-Host "  Eski sistemin zamanlanmış görevi bu bilgisayarda var; bu menü ona dokunmaz." -ForegroundColor DarkGray }
  $s = Read-Host "  Seçim"
  switch ($s) {
    "1" { Alt-Surec "_sunucu-kur" @("-SadeceKontrol") }
    "2" { Alt-Surec "_sunucu-kur" }
    "3" { Node-Betigi "sertifika-uret.mjs" @("--port", [string](Port-Bul (Env-Oku))) }
    "4" { Guvenlik-Duvari "ac" }
    "5" { Guvenlik-Duvari "kaldir" }
    "6" { Alt-Surec "_sunucu-kaldir" }
    "7" { Alt-Surec "_db-kur" @("-SadeceKontrol") }
    "8" { Alt-Surec "_db-kur" }
    "9" { Alt-Surec "_db-kaldir" }
    "10" { Alt-Surec "_yedek-kur" }
    "11" { Alt-Surec "_drive-kur" }
    "12" { Alt-Surec "_drive-kaldir" }
    "13" { Veri-Aktar "al" }
    "14" { Veri-Aktar "geri" }
    "15" { Alt-Surec "_model-kur" }
    "16" { Alt-Surec "_model-kaldir" }
    "17" { Access-Raporlama "kur" }
    "18" { Access-Raporlama "kapat" }
    default { }
  }
}

# ---------------------------------------------------------------- Güncelleme, güvenlik duvarı ve hizmet işleri
# Eski canlı sistemin görevleri (HRStudioSunucu, HRStudioSaglik) aynı bilgisayarda çalışıyor olabilir: bu menü onlara HİÇ dokunmaz.

function Env-Deger([string]$depo, [string]$ad) {
  return ([string](Env-Oku $depo)[$ad]).Trim()
}

function Arg-Var([string]$ad) { return ($script:Arg -contains $ad) }
function Arg-Deger([string]$ad, [string]$varsayilan) {
  $i = [array]::IndexOf($script:Arg, $ad)
  if ($i -ge 0 -and $i + 1 -lt $script:Arg.Count) { return $script:Arg[$i + 1] }
  return $varsayilan
}

function Cihaz-Onayi([string]$islem = "", [string]$kod = "") {
  # Cihaz onayı yönetim sayfası > Cihazlar'dan yönetilir; buradan listelenir, onaylanır ve kapatılır (sayfaya girilemezse).
  Baslik "Cihaz onayı"
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { Hata "Node.js bulunamadı."; $script:sonKod = 1; return }
  Push-Location $script:Repo
  try { & $node --import tsx "apps/server/src/cihaz-konsol.ts" $islem $kod; $script:sonKod = $LASTEXITCODE } finally { Pop-Location }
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
  $HizmetAdi = Arg-Deger "-HizmetAdi" $script:SunucuHizmet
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
      $c = (& node $betik ([string][int]$port) 2>&1 | Out-String).Trim()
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
  $hizmet = Sunucu-HizmetBilgi $HizmetAdi
  if ($hizmet -and -not $hizmet.Bizim) { Dur "'$HizmetAdi' hizmeti başka bir programı çalıştırıyor ($($hizmet.Yol)). Hiçbir şey değiştirilmedi." }
  $dinleyen = $null
  try { $dinleyen = Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction Stop | Select-Object -First 1 } catch { }
  $elleSunucu = $null
  if ($hizmet -and -not $yonetici -and -not $SadeceKontrol) { Yukselt "Sunucu hizmetini ($HizmetAdi) durdurmak için yönetici izni gerekiyor." }
  if ($hizmet) { Tamam "Sunucu hizmeti bulundu: $HizmetAdi ($($hizmet.Durum))" }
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
    Write-Host "Yedek almadan güncelleme yapmam. En kolayı: menü 9 > 10) Otomatik yedeği aç. Elle yapmak için ayar dosyasını ($(Join-Path (Sunucu-Kok $DepoKlasoru) 'config\server.env')) Not Defteri ile açıp şunları tamamlayın:" -ForegroundColor Yellow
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
  $sunucuAcikti = ($hizmet -and $hizmet.Durum -eq "Running") -or ($null -ne $elleSunucu)
  function SunucuBaslat {
    if ($hizmet) { Start-Service -Name $HizmetAdi -ErrorAction Stop }
    else { Start-Process -FilePath "cmd.exe" -ArgumentList "/k", "title TT Persis Sunucu && npm run server" -WorkingDirectory $DepoKlasoru | Out-Null }
  }
  $durduruldu = $false
  function SunucuDurdur {
    if ($script:durduruldu) { return }
    if ($hizmet) {
      if (-not (Hizmet-Durdur $HizmetAdi ([int]$port))) { throw "Sunucu durdurulamadı: port $port hâlâ dolu." }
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
    Dur "Güncelleme YAPILAMADI; eski sürüme dönüldü, veriler olduğu gibi. Yedek: $($yedekDosya.Name). Nedeni: $neden"
  }
  function YedektenDonusAdimlari {
    Write-Host ""
    if ($sonraSema -eq $oncekiSema) {
      Write-Host "VERİTABANI DEĞİŞMEDİ (şema $sonraSema); yedekten geri yükleme GEREKMEZ." -ForegroundColor Yellow
      Write-Host "  Önce bakın: ttpersis durum (sunucu sağlıklıysa güncelleme tamamdır) ve menü 7 (günlükler)."
      Write-Host "  Eski kod sürümüne dönmek gerekirse, $DepoKlasoru klasöründe: git reset --hard $($eski.Substring(0,7)) ; npm ci ; npm run web:build ; Restart-Service $HizmetAdi"
      return
    }
    Write-Host "YEDEKTEN DÖNÜŞ ADIMLARI (veritabanı güncelleme sırasında değişti; otomatik geri yükleme YAPILMADI):" -ForegroundColor Yellow
    Write-Host "  Güncelleme öncesi yedek: $($yedekDosya.FullName)"
    Write-Host "  1) Sunucuyu durdurun (yönetici PowerShell: Stop-Service $HizmetAdi)."
    Write-Host "  2) PostgreSQL'de BOŞ yeni bir veritabanı açın (ör. hrstudio_geri; sahibi uygulama rolü)."
    Write-Host "  3) Depo klasöründe şunu çalıştırın (PowerShell): `$env:TT_DB_DENEME_NAME='hrstudio_geri'; npm run geri-yukleme-denemesi -w @bordro/server -- '$($yedekDosya.FullName)'"
    Write-Host "  4) 'GERİ YÜKLEME PROVASI BAŞARILI' yazarsa ayar dosyasında (config\server.env) TT_DB_NAME değerini hrstudio_geri yapın."
    Write-Host "  5) Eski kod sürümüne dönmek için: git reset --hard $($eski.Substring(0,7)) ; npm ci ; npm run web:build ; sunucuyu başlatın."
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
      $arac = Join-Path $DepoKlasoru ".araclar\python"; if (Test-Path $arac) { $env:UV_PYTHON_INSTALL_DIR = $arac; $env:UV_PYTHON_PREFERENCE = "only-managed"; $env:UV_LINK_MODE = "copy" }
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
    Dur "Sağlık denetimi geçmedi. Kod yeni sürümde bırakıldı$(if ($sonraSema -ne $oncekiSema) { '; veritabanı da yeni sürümde' })."
  }
  Tamam $s.mesaj
  Write-Host ""
  Write-Host "GÜNCELLEME TAMAM: $($eski.Substring(0,7)) -> $($yeni.Substring(0,7)); şema $oncekiSema -> $sonraSema." -ForegroundColor Green
  Write-Host "Yedek: $($yedekDosya.Name)    Günlük: $gunluk"
  try { Stop-Transcript | Out-Null } catch { }
  exit 0

}

# ---------------------------------------------------------------- TTPersis: sunucunun Windows hizmeti (WinSW)
$script:SunucuHizmet = "TTPersis"
# WinSW: resmî yayın, sürüm ve SHA-256 sabit (GitHub'ın yayımladığı değer). .NET Framework 4.6.2+ ister; Windows 11'de hazırdır.
$script:WinswSurum = "2.15.0"
$script:WinswAdres = "https://github.com/winsw/winsw/releases/download/v2.15.0/WinSW.NET462.exe"
$script:WinswOzet = "ebe20e08107b2bb0b27125d22aee432018b1a55f33fb2f4d9acc678328d0515b"

function Port-Dinleyen([int]$port) {
  try { return Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop | Select-Object -First 1 } catch { return $null }
}

# Komut satırı bu depo klasöründeki bir programı mı gösteriyor? (tsx yolu file:///D:/...%20... biçiminde de geçer)
function Bizim-Surec([string]$komut, [string]$depo) {
  if (-not $komut) { return $false }
  $k = [Uri]::UnescapeDataString($komut) -replace "/", "\"
  return $k.IndexOf(($depo -replace "/", "\").TrimEnd("\") + "\", [StringComparison]::OrdinalIgnoreCase) -ge 0
}

function Saglik-Bekle([string]$depo, [int]$saniye, [string]$hizmet = "") {
  # $hizmet verilirse: hizmet bu arada kapanırsa süre dolmadan hata döner (açılışta çöken sunucu).
  $node = (Get-Command node -ErrorAction Stop).Source
  $bitis = (Get-Date).AddSeconds($saniye)
  $son = ""
  while ((Get-Date) -lt $bitis) {
    $c = (& $node (Join-Path $depo "apps\server\scripts\saglik-https.mjs") 2>&1 | Out-String).Trim()
    $son = $c
    try { if (($c | ConvertFrom-Json).ok) { return @{ ok = $true; mesaj = $c } } } catch { }
    if ($hizmet -and (Get-Service -Name $hizmet -ErrorAction SilentlyContinue).Status -eq "Stopped") { return @{ ok = $false; mesaj = "sunucu açılırken kapandı" } }
    Start-Sleep -Seconds 3
  }
  return @{ ok = $false; mesaj = $son }
}

function Sunucu-HizmetBilgi([string]$ad = $script:SunucuHizmet) {
  # Hizmet kayıtlıysa bilgisini, bu kurulumun WinSW dosyasını çalıştırıp çalıştırmadığıyla döndürür.
  $h = Get-CimInstance Win32_Service -Filter "Name='$ad'" -ErrorAction SilentlyContinue
  if (-not $h) { return $null }
  $exe = Join-Path (Sunucu-Kok).TrimEnd("\") "runtime\service\$ad.exe"
  return @{ Durum = $h.State; Yol = $h.PathName; Hesap = $h.StartName; Bizim = (([string]$h.PathName).Trim().Trim('"') -ieq $exe) }
}

function Hizmet-Durdur([string]$ad, [int]$port) {
  # Hizmeti durdurur (WinSW önce Ctrl+C gönderir, sunucu düzgün kapanır) ve portun boşalmasını bekler. Başka sürece dokunmaz.
  Stop-Service -Name $ad -ErrorAction Stop
  $bitis = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $bitis -and (Port-Dinleyen $port)) { Start-Sleep -Seconds 1 }
  return -not (Port-Dinleyen $port)
}

function Xml-Kacis([string]$m) { return [Security.SecurityElement]::Escape($m) }

function Winsw-Hazirla([string]$klasor, [string]$exe) {
  # WinSW'yi indirir ve SHA-256 ile doğrular; doğru dosya zaten varsa dokunmaz. O dosyayı çalıştıran hizmet önce durdurulmuş olmalı.
  if ((Test-Path -LiteralPath $exe) -and ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ieq $script:WinswOzet)) { return }
  $indir = Join-Path $klasor "indirilen.tmp"
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = "SilentlyContinue"
    try { Invoke-WebRequest -Uri $script:WinswAdres -OutFile $indir -UseBasicParsing -TimeoutSec 120 -ErrorAction Stop }
    catch { throw "WinSW indirilemedi ($($_.Exception.Message)). İnternet bağlantısını denetleyin: $($script:WinswAdres)" }
    $ozet = (Get-FileHash -LiteralPath $indir -Algorithm SHA256).Hash
    if ($ozet -ine $script:WinswOzet) { throw "İndirilen WinSW dosyası beklenen dosya değil (SHA-256 $ozet); kullanılmadı." }
    Move-Item -LiteralPath $indir $exe -Force -ErrorAction Stop
  } finally { Remove-Item -LiteralPath $indir -Force -ErrorAction SilentlyContinue }
}

function Sunucu-Kur {
  # TTPersis hizmeti: WinSW, node'u doğrudan çalıştırır; hizmete özel parolasız hesap. -SadeceKontrol: yalnız denetler.
  # -HizmetAdi: yalnız deneme (TT_ROOT ile geçici klasör ister).
  $ErrorActionPreference = "Continue"
  $kontrol = Arg-Var "-SadeceKontrol"; $evet = Arg-Var "-Evet"; $ad = Arg-Deger "-HizmetAdi" $script:SunucuHizmet
  $hesap = "NT SERVICE\$ad"
  $kok = (Sunucu-Kok).TrimEnd("\"); $depo = $script:Repo
  $klasor = Join-Path $kok "runtime\service"; $exe = Join-Path $klasor "$ad.exe"; $xml = Join-Path $klasor "$ad.xml"
  $gecici = Join-Path $kok "tmp\server"
  $sorun = @(); $dikkat = 0

  Baslik "${ad}: denetim (hiçbir şey değişmez)"
  Write-Host "  Kök klasör: $kok"
  if ($ad -notmatch "^[A-Za-z][A-Za-z0-9]{2,40}$") { Hata "Geçersiz hizmet adı: $ad"; exit 1 }
  if ($ad -ne $script:SunucuHizmet -and -not $env:TT_ROOT) { Hata "-HizmetAdi yalnız TT_ROOT ile geçici bir klasörde kullanılır."; exit 1 }
  if (-not (Yonetici-Mi)) {
    $m = "Yönetici izni yok. Bu pencereyi kapatın, ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır' deyin."
    if ($kontrol) { Uyari $m; $dikkat++ } else { $sorun += $m }
  }

  # 1) ayarlar ve HTTPS
  $e = Env-Oku
  $envDosya = Join-Path $kok "config\server.env"
  if (Test-Path -LiteralPath $envDosya) { Tamam "Ayar dosyası: $envDosya" } else { $sorun += "Ayar dosyası yok: $envDosya. Önce 8) Veritabanı hizmetini kur maddesi çalışmalı; dosyayı o oluşturur." }
  $port = 0
  if (-not [int]::TryParse([string](Port-Bul $e), [ref]$port) -or $port -lt 1 -or $port -gt 65535) { $sorun += "TT_PORT geçersiz: $($e['TT_PORT'])" }
  $logKok = if ($e["TT_LOG_DIR"]) { $e["TT_LOG_DIR"] } else { Join-Path $kok "logs" }
  $gunluk = Join-Path $logKok "server"
  $cert = $e["TT_TLS_CERT"]; $key = $e["TT_TLS_KEY"]
  $sertifikaYap = "Menüden 9 > 3) HTTPS sertifikası üret maddesini çalıştırın; sorduğunda E deyin."
  if ($e["TT_DEV_HTTP"] -eq "1") { $sorun += "Şifresiz deneme modu açık (TT_DEV_HTTP=1); hizmet yalnız HTTPS ile kurulur. $sertifikaYap" }
  elseif (-not $cert -or -not $key) { $sorun += "HTTPS sertifikası ayarlı değil. $sertifikaYap" }
  elseif (-not (Test-Path -LiteralPath $cert) -or -not (Test-Path -LiteralPath $key)) { $sorun += "Sertifika dosyası bulunamadı ($cert). $sertifikaYap" }
  else {
    try {
      $bitis = (New-Object Security.Cryptography.X509Certificates.X509Certificate2 $cert).NotAfter
      if ($bitis -lt (Get-Date)) { $sorun += "HTTPS sertifikasının süresi dolmuş ($($bitis.ToString('dd.MM.yyyy'))). $sertifikaYap" }
      else { Tamam "HTTPS sertifikası var, bitiş: $($bitis.ToString('dd.MM.yyyy'))" }
    } catch { $sorun += "Sertifika okunamadı ($cert): $($_.Exception.Message) $sertifikaYap" }
  }

  # 2) program
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { $sorun += "Node.js bulunamadı. 'C:\Program Files\nodejs' altına tüm kullanıcılar için kurun." }
  elseif ($node -like "$(Join-Path $env:SystemDrive 'Users')\*") { $sorun += "Node.js bir kullanıcının klasöründe kurulu ($node); hizmet hesabı orayı okuyamaz. Node.js'i 'C:\Program Files\nodejs' altına kurun." }
  else { Tamam "Node.js $((& $node --version 2>$null | Out-String).Trim()): $node" }
  $paketVar = Test-Path -LiteralPath (Join-Path $depo "node_modules\tsx\package.json")
  if ($paketVar) { Tamam "Paketler kurulu." } else { $sorun += "Paketler eksik. $depo klasöründe 'npm ci' çalıştırın." }
  if (Test-Path -LiteralPath (Join-Path $depo "apps\server\public-app\web.html")) { Tamam "Web arayüzü derlenmiş." } else { $sorun += "Web arayüzü derlenmemiş. $depo klasöründe 'npm run web:build' çalıştırın." }
  $net = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full" -ErrorAction SilentlyContinue).Release
  if (-not $net -or $net -lt 394802) { $sorun += ".NET Framework 4.6.2 ya da üstü yok (WinSW ister). Windows Update'i çalıştırın." }

  # 3) veritabanı
  $dbYerel = (-not $e["TT_DB_HOST"]) -or ($e["TT_DB_HOST"] -in "127.0.0.1", "localhost", "::1")
  $dbHizmet = Db-HizmetBilgi
  $bagimli = [bool]($dbYerel -and $dbHizmet -and $dbHizmet.Bizim)
  if ($bagimli) { if ($dbHizmet.Durum -eq "Running") { Tamam "$($script:DbHizmet) çalışıyor; sunucu ondan sonra başlayacak." } else { $sorun += "$($script:DbHizmet) çalışmıyor (durum: $($dbHizmet.Durum)). Önce 8) maddesini çalıştırın." } }
  else { Uyari "$($script:DbHizmet) hizmeti bu klasörde kurulu değil; sunucu, ayar dosyasındaki veritabanına bağlanır."; $dikkat++ }
  if ($node -and $paketVar) {
    $c = (& $node (Join-Path $depo "apps\server\scripts\guncelle-yardimci.mjs") sema 2>&1 | Out-String).Trim()
    $r = $null; try { $r = $c | ConvertFrom-Json } catch { }
    if ($r -and $r.durum -eq "ok") {
      $beklenen = @(Get-ChildItem -LiteralPath (Join-Path $depo "packages\db-pg\migrations") -Filter *.sql).Count
      if ([int]$r.surum -eq $beklenen) { Tamam "Veritabanına bağlanıldı, tablolar güncel ($beklenen/$beklenen)." }
      else { $sorun += "Veritabanı tabloları güncel değil ($($r.surum)/$beklenen). $depo klasöründe 'npm run db:migrate' çalıştırın." }
    } else { $sorun += "Veritabanına bağlanılamadı: $(if ($r) { $r.mesaj } else { $c })" }
  }

  # 4) çakışmalar
  $h = Sunucu-HizmetBilgi $ad
  $calisiyor = $h -and $h.Bizim -and $h.Durum -eq "Running"
  if ($h -and -not $h.Bizim) { $sorun += "'$ad' adlı hizmet başka bir programı çalıştırıyor; dokunmadım: $($h.Yol)" }
  elseif ($h) { Write-Host "  $ad zaten kurulu (durum: $($h.Durum), hesap: $($h.Hesap)). Kurulum onu onarır." }
  else { Tamam "$ad henüz kurulu değil." }
  $gorev = @(Get-ScheduledTask -TaskName "TTPersisSunucu", "TTPersisSaglik" -ErrorAction SilentlyContinue)
  if ($gorev.Count -gt 0) { $sorun += "Yeni sistemin eski usul zamanlanmış görevi var ($($gorev.TaskName -join ', ')); hizmetle çakışır. Yönetici PowerShell'de kaldırın: Unregister-ScheduledTask -TaskName $($gorev.TaskName -join ',')" }
  $d = if ($port) { Port-Dinleyen $port } else { $null }
  if ($d -and -not $calisiyor) { $sorun += "Port $port dolu (işlem $($d.OwningProcess)). O programı ben kapatmam; ne olduğunu öğrenmek için: Get-Process -Id $($d.OwningProcess). Sunucuyu elle açtıysanız penceresini kapatın." }
  elseif (-not $d -and $port) { Tamam "Port $port boş." }
  if ($port -eq 8443 -and (Get-ScheduledTask -TaskName "HRStudioSunucu" -ErrorAction SilentlyContinue)) { $sorun += "TT_PORT=8443 eski sistemin portudur. Geçiş gününe kadar config\server.env içinde TT_PORT=8444 olmalı." }

  # 5) kurulumu engellemeyen eksikler
  if (-not $e["TT_BACKUP_DIR"]) { Uyari "Otomatik yedek kapalı (TT_BACKUP_DIR yok); sunucu çalışır ama yedek almaz. Gerçek veri girmeden önce menüden 9 > 10 ile açın."; $dikkat++ }
  $venv = Join-Path $depo "python\.venv\pyvenv.cfg"
  if (-not (Test-Path -LiteralPath $venv)) { Uyari "Python yardımcı programı kurulu değil; Excel/PDF/PDKS işlemleri çalışmaz. Kurmak için: node apps\server\scripts\python-kur.mjs"; $dikkat++ }
  elseif ((Get-Content -LiteralPath $venv | Where-Object { $_ -match "^home\s*=" }) -like "*$(Join-Path $env:SystemDrive 'Users')\*") { Uyari "Python bir kullanıcının klasöründe kurulu; hizmet hesabı orayı okuyamaz, Excel/PDF/PDKS işlemleri çalışmaz. Düzeltmek için: node apps\server\scripts\python-kur.mjs"; $dikkat++ }

  if ($sorun.Count -gt 0) {
    foreach ($s in $sorun) { Hata $s }
    Write-Host ""; Write-Host "$(if ($kontrol) { 'KURULUMA HAZIR DEĞİL' } else { 'KURULUM YAPILMADI' }), hiçbir şey değişmedi. Yukarıdaki [HATA] satırlarını sırayla düzeltip yeniden çalıştırın." -ForegroundColor Red
    exit 1
  }
  if ($kontrol) { Write-Host ""; Write-Host "Denetim tamam$(if ($dikkat) { " ($dikkat uyarı kurulumu engellemez)" }); hiçbir şey kurulmadı. Sıradaki: 9 > 2) Sunucu hizmetini kur." -ForegroundColor Green; exit 0 }

  Baslik "Yapılacaklar"
  Write-Host "  - Windows hizmeti '$ad': bilgisayar açılınca oturum açılmasa da başlar, çökerse ya da takılırsa kendiliğinden yeniden başlar."
  Write-Host "  - Hesap '$hesap': yalnız bu hizmete ait, parolası yok. Programı ve ayarları okur; günlük, geçici, yedek ve ChatGPT oturum klasörlerine yazar. Mevcut klasör izinleri daraltılmaz."
  Write-Host "  - WinSW $($script:WinswSurum) (hizmeti çalıştıran küçük program) $klasor altına indirilir ve doğrulanır."
  Write-Host "  - Günlükler: $gunluk (10 MB'ta döner, 5 dosya)."
  Write-Host "  - Eski sistemin görevlerine, veritabanı verilerine ve güvenlik duvarına DOKUNULMAZ."
  if (-not $evet) { $o = Read-Host "  Kurulsun mu? (e/H)"; if ($o -ne "e") { Write-Host "  Vazgeçildi. Hiçbir şey değişmedi."; exit 0 } }

  $script:kaydettim = $false; $script:klasorBizim = $false; $script:izinler = @()
  function Izin-Ver([string]$yol, [string]$hak) {
    $c = (& icacls.exe $yol /grant "${hesap}:$hak" /Q 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0) { throw "Klasör izni verilemedi ($yol): $($c.Trim())" }
    $script:izinler += $yol
  }
  function Kurulumu-GeriAl {
    # Yalnız BU çalıştırmada oluşturulanlar; önceden kurulu hizmet kaydı silinmez.
    if (-not $script:kaydettim) { if (-not $h -and $script:klasorBizim) { Remove-Item -LiteralPath $klasor -Recurse -Force -ErrorAction Stop }; return }
    Stop-Service -Name $ad -Force -ErrorAction SilentlyContinue
    foreach ($y in $script:izinler) { & icacls.exe $y /remove:g $hesap /Q 2>&1 | Out-Null }
    & sc.exe delete $ad 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "'$ad' hizmet kaydı silinemedi." }
    $script:kaydettim = $false
    if ($script:klasorBizim) { Start-Sleep -Seconds 2; Remove-Item -LiteralPath $klasor -Recurse -Force -ErrorAction Stop }
  }

  $adim = ""
  try {
    $adim = "Klasörler"
    $script:klasorBizim = -not (Test-Path -LiteralPath $klasor)
    foreach ($k in $klasor, $gunluk, $gecici) { New-Item -ItemType Directory -Force $k -ErrorAction Stop | Out-Null }
    # Hizmeti çalıştıran dosyayı yalnız yöneticiler değiştirebilsin.
    Klasor-Kilitle $klasor @()

    $adim = "WinSW'yi hazırlama"
    if ($h -and $h.Durum -ne "Stopped") { if (-not (Hizmet-Durdur $ad $port)) { throw "Hizmet durdu ama port $port hâlâ dolu." } }
    Winsw-Hazirla $klasor $exe
    Tamam "WinSW $($script:WinswSurum) doğrulandı."

    $adim = "Hizmet ayarını yazma"
    # node doğrudan çalışır (npm yok): WinSW'nin Ctrl+C'si sunucuya ulaşır ve sunucu düzgün kapanır.
    Dosya-Yaz $xml (@(
      '<?xml version="1.0" encoding="utf-8"?>'
      '<!-- ops\ttpersis.ps1 yazar; elle değiştirmeyin (kurulum maddesi üzerine yazar). -->'
      '<service>'
      "  <id>$ad</id>"
      "  <name>$(if ($ad -eq $script:SunucuHizmet) { 'TT Persis Sunucu' } else { $ad })</name>"
      '  <description>TT Persis bordro ve insan kaynakları sunucusu (HTTPS).</description>'
      "  <executable>$(Xml-Kacis $node)</executable>"
      '  <arguments>--import tsx apps/server/src/index.ts</arguments>'
      "  <workingdirectory>$(Xml-Kacis $depo)</workingdirectory>"
      "  <env name=`"TT_ROOT`" value=`"$(Xml-Kacis $kok)`"/>"
      '  <env name="TT_ENV" value="production"/>'
      '  <env name="TT_BEKCI" value="1"/>'
      "  <env name=`"TEMP`" value=`"$(Xml-Kacis $gecici)`"/>"
      "  <env name=`"TMP`" value=`"$(Xml-Kacis $gecici)`"/>"
      '  <startmode>Automatic</startmode>'
      $(if ($bagimli) { "  <depend>$($script:DbHizmet)</depend>" })
      "  <logpath>$(Xml-Kacis $gunluk)</logpath>"
      '  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>5</keepFiles></log>'
      '  <onfailure action="restart" delay="10 sec"/>'
      '  <onfailure action="restart" delay="30 sec"/>'
      '  <onfailure action="restart" delay="60 sec"/>'
      '  <resetfailure>1 hour</resetfailure>'
      '  <stoptimeout>30 sec</stoptimeout>'
      '</service>'
    ) -join "`r`n")

    if (-not $h) {
      $adim = "Windows hizmetini kaydetme"
      $c = (& $exe install 2>&1 | Out-String)
      if ($LASTEXITCODE -ne 0 -or -not (Get-Service -Name $ad -ErrorAction SilentlyContinue)) { throw "Hizmet kaydedilemedi: $($c.Trim())" }
      $script:kaydettim = $true
    }
    $adim = "Hizmet hesabını ayarlama"
    $c = (& sc.exe config $ad obj= $hesap 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0 -or (Sunucu-HizmetBilgi $ad).Hesap -ine $hesap) { throw "Hesap '$hesap' yapılamadı: $($c.Trim())" }
    if ($bagimli) { & sc.exe config $ad depend= $script:DbHizmet 2>&1 | Out-Null }

    $adim = "Klasör izinleri"
    Write-Host "  Klasör izinleri veriliyor (bir iki dakika sürebilir)..."
    # Veri kaynağı parolalarının anahtarı uygulama klasöründedir; hizmet oraya yazmasın diye dosya baştan üretilir.
    $kaynakAnahtar = Join-Path $depo ".kaynak-anahtari"
    if (-not (Test-Path -LiteralPath $kaynakAnahtar)) {
      $b = New-Object byte[] 32; $u = [Security.Cryptography.RandomNumberGenerator]::Create(); try { $u.GetBytes($b) } finally { $u.Dispose() }
      Dosya-Yaz $kaynakAnahtar ([Convert]::ToBase64String($b))
      & icacls.exe $kaynakAnahtar /inheritance:r /grant:r "*S-1-5-32-544:F" "*S-1-5-18:F" "*$([Security.Principal.WindowsIdentity]::GetCurrent().User.Value):F" 2>&1 | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "Anahtar dosyasının izni ayarlanamadı: $kaynakAnahtar" }
    }
    Izin-Ver $klasor "(OI)(CI)RX"
    Izin-Ver $depo "(OI)(CI)RX"
    Izin-Ver $envDosya "R"
    Izin-Ver (Join-Path $kok "config\secrets") "(OI)(CI)RX"
    foreach ($y in $cert, $key, $kaynakAnahtar) { Izin-Ver $y "R" }
    # ChatGPT üyeliği (AI > Modeller) oturumunu kendisi yeniler; hizmet config\secrets altında yalnız bu klasöre yazar.
    $chatgpt = Join-Path $kok "config\secrets\integrations\chatgpt"
    New-Item -ItemType Directory -Force $chatgpt -ErrorAction Stop | Out-Null
    foreach ($y in $gunluk, $gecici, $chatgpt) { Izin-Ver $y "(OI)(CI)M" }
    if ($e["TT_BACKUP_DIR"]) { New-Item -ItemType Directory -Force $e["TT_BACKUP_DIR"] -ErrorAction Stop | Out-Null; Izin-Ver $e["TT_BACKUP_DIR"] "(OI)(CI)M" }
    Tamam "Hesap ve klasör izinleri hazır."

    $adim = "Hizmeti başlatma"
    $basla = Get-Date
    Start-Service -Name $ad -ErrorAction Stop
    Write-Host "  Sunucunun yanıt vermesi bekleniyor (en çok 2 dakika)..."
    $s = Saglik-Bekle $depo 120 $ad
    if (-not $s.ok) { throw "Hizmet başladı ama sunucu sağlıklı yanıt vermedi: $($s.mesaj)" }
    $b = Sunucu-HizmetBilgi $ad
    if ($b.Durum -ne "Running") { throw "Port $port yanıt veriyor ama hizmet çalışmıyor (durum: $($b.Durum))." }
    Tamam "Sunucu çalışıyor (hesap: $($b.Hesap))."
  } catch {
    $neden = $_.Exception.Message
    Write-Host ""; Hata "$adim adımında durdu: $neden"
    foreach ($son in @(Get-ChildItem -LiteralPath $gunluk -Filter "$ad.*.log" -ErrorAction SilentlyContinue | Where-Object { $basla -and $_.LastWriteTime -ge $basla -and $_.Length -gt 0 })) {
      Write-Host "  Günlüğün son satırları ($($son.FullName)):"; Get-Content -LiteralPath $son.FullName -Tail 8 -Encoding UTF8 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "    $_" }
    }
    try {
      Kurulumu-GeriAl
      if ($h) { Write-Host "  Önceden kurulu hizmet kaydına dokunulmadı; hizmet durmuş olabilir (1) Durum maddesine bakın)." -ForegroundColor Yellow }
      else { Write-Host "  Bu denemede oluşturulan hizmet kaydı ve dosyalar geri alındı. Günlükler incelensin diye kaldı: $gunluk" -ForegroundColor Yellow }
      Write-Host "  Veritabanına, ayar dosyasına ve eski sisteme dokunulmadı."
      Write-Host "  Ne yapmalı: yukarıdaki nedeni giderip aynı maddeyi yeniden çalıştırın. Çözülmezse bu ekranın görüntüsünü Claude'a gönderin." -ForegroundColor Yellow
    } catch {
      Hata "Geri alma tamamlanamadı: $($_.Exception.Message)"
      Write-Host "  Ne yapmalı: bilgisayarı yeniden başlatıp 9 > 6) Sunucu hizmetini kaldır maddesini çalıştırın, sonra kurulumu yineleyin." -ForegroundColor Yellow
    }
    exit 1
  }
  Write-Host ""
  Write-Host "KURULUM TAMAM: $ad (https://$($env:COMPUTERNAME.ToLower()):$port/)." -ForegroundColor Green
  Write-Host "  Bilgisayar yeniden başlayınca kendiliğinden açılır. Durdurmak/başlatmak: menü 2. Günlükler: menü 7."
  exit 0
}

function Sunucu-Kaldir {
  # Hizmet kaydını ve WinSW dosyalarını kaldırır; program, ayarlar, veritabanı, yedekler ve günlükler kalır.
  $ErrorActionPreference = "Continue"
  $ad = Arg-Deger "-HizmetAdi" $script:SunucuHizmet
  Baslik "$ad hizmetini kaldır"
  if (-not (Yonetici-Mi)) { Hata "Yönetici gerekir (ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır')."; exit 1 }
  $h = Sunucu-HizmetBilgi $ad
  if (-not $h) { Write-Host "  $ad kurulu değil; yapılacak bir şey yok."; exit 0 }
  if (-not $h.Bizim) { Hata "'$ad' başka bir programı çalıştırıyor; dokunmadım: $($h.Yol)"; exit 1 }
  Write-Host "  Sunucu kapanır; programdaki herkes bağlantısını kaybeder. Veriler, ayarlar ve günlükler SİLİNMEZ." -ForegroundColor Yellow
  if (-not (Arg-Var "-Evet")) { $o = Read-Host "  Kaldırılsın mı? (e/H)"; if ($o -ne "e") { Write-Host "  Vazgeçildi."; exit 0 } }
  try { if ($h.Durum -ne "Stopped") { Stop-Service -Name $ad -Force -ErrorAction Stop } }
  catch { Hata "Hizmet durdurulamadı: $($_.Exception.Message) Hiçbir şey kaldırılmadı; yeniden deneyin."; exit 1 }
  $c = (& sc.exe delete $ad 2>&1 | Out-String)
  if ($LASTEXITCODE -ne 0) { Hata "Hizmet kaydı silinemedi: $($c.Trim())"; exit 1 }
  Start-Sleep -Seconds 2
  $klasor = Join-Path (Sunucu-Kok).TrimEnd("\") "runtime\service"
  foreach ($u in "exe", "xml") { Remove-Item -LiteralPath (Join-Path $klasor "$ad.$u") -Force -ErrorAction SilentlyContinue }
  Tamam "$ad kaldırıldı; program, veriler ve günlükler yerinde."
  exit 0
}

function Yedek-Kur {
  # Her gün 20:00 yedeğini açar: klasör, şifreleme parolası, klasör izni, ayar satırı; hizmeti yeniden başlatır ve İLK YEDEĞİ HİZMETİN almasını bekler.
  # Zamanlamayı sunucunun kendisi yapar (apps\server\src\yedek-zamanlayici.ts); Windows zamanlanmış görevi oluşturulmaz.
  $ErrorActionPreference = "Continue"
  $evet = Arg-Var "-Evet"; $ad = Arg-Deger "-HizmetAdi" $script:SunucuHizmet
  $kok = (Sunucu-Kok).TrimEnd("\"); $e = Env-Oku
  $envDosya = Join-Path $kok "config\server.env"; $parolaDosyasi = Join-Path $kok "config\secrets\backup-password"
  $klasor = if ($e["TT_BACKUP_DIR"]) { $e["TT_BACKUP_DIR"] } else { Join-Path $kok "backups" }
  $hesap = "NT SERVICE\$ad"; $sorun = @()

  Baslik "Otomatik yedek (her gün 20:00): denetim"
  if (-not (Yonetici-Mi)) { $sorun += "Yönetici izni yok. ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır' deyin." }
  if (-not (Test-Path -LiteralPath $envDosya)) { $sorun += "Ayar dosyası yok: $envDosya" }
  $h = Sunucu-HizmetBilgi $ad
  if (-not $h) { $sorun += "$ad hizmeti kurulu değil. Önce 9 > 2) Sunucu hizmetini kur." }
  elseif (-not $h.Bizim) { $sorun += "'$ad' adlı hizmet başka bir programı çalıştırıyor; dokunmadım: $($h.Yol)" }
  $pgDump = if ($e["TT_PG_BIN"]) { Join-Path $e["TT_PG_BIN"] "pg_dump.exe" } else { $null }
  if (-not $pgDump -or -not (Test-Path -LiteralPath $pgDump)) { $sorun += "pg_dump.exe bulunamadı. $envDosya içindeki TT_PG_BIN, PostgreSQL 19'un bin klasörünü göstermeli." }
  $parolaVar = Test-Path -LiteralPath $parolaDosyasi
  if ($parolaVar -and ([string]$e["TT_BACKUP_PASSWORD"]).Length -lt 16) { $sorun += "Yedek parolası 16 karakterden kısa: $parolaDosyasi" }
  if ($sorun.Count -gt 0) {
    foreach ($s in $sorun) { Hata $s }
    Write-Host ""; Write-Host "YAPILMADI, hiçbir şey değişmedi. Yukarıdaki [HATA] satırlarını düzeltip yeniden çalıştırın." -ForegroundColor Red
    exit 1
  }

  Baslik "Yapılacaklar"
  Write-Host "  - Yedek klasörü: $klasor"
  Write-Host "  - Yedek parolası: $(if ($parolaVar) { 'zaten var, DEĞİŞMEZ' } else { "üretilir, $parolaDosyasi dosyasına yazılır ve bir kez gösterilir" })."
  Write-Host "  - Sunucu yeniden başlar; programdaki herkesin bağlantısı kısa süre kesilir."
  Write-Host "  - Yedek her gün 20:00'de alınır, 7 gün saklanır. Bilgisayar o saatte kapalıysa açılınca alınır."
  Write-Host "  - Veritabanındaki verilere ve eski sisteme DOKUNULMAZ."
  if (-not $evet) { $o = Read-Host "  Açılsın mı? (e/H)"; if ($o -ne "e") { Write-Host "  Vazgeçildi. Hiçbir şey değişmedi."; exit 0 } }

  $eskiMetin = [IO.File]::ReadAllText($envDosya); $parolaBizim = $false; $ayarBizim = $false; $durdu = $false
  $adim = ""
  try {
    $adim = "Yedek klasörü"
    $klasorYeni = -not (Test-Path -LiteralPath $klasor)
    New-Item -ItemType Directory -Force $klasor -ErrorAction Stop | Out-Null
    # Yeni klasörü yalnız yöneticiler, bu kullanıcı ve hizmet görür; var olan klasörün izinleri daraltılmaz.
    if ($klasorYeni) { Klasor-Kilitle $klasor @("*" + [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) }
    $c = (& icacls.exe $klasor /grant "${hesap}:(OI)(CI)M" /Q 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0) { throw "Klasör izni verilemedi: $($c.Trim())" }
    Tamam "Klasör hazır: $klasor"

    if (-not $parolaVar) {
      $adim = "Yedek parolası"
      $parola = Parola-Uret
      Dosya-Yaz $parolaDosyasi $parola; $parolaBizim = $true
      Write-Host ""
      Write-Host "  YEDEK PAROLASI (yalnız şimdi gösterilir):" -ForegroundColor Yellow
      Write-Host "    $parola"
      Write-Host "  Bu bilgisayarın DIŞINDA bir yere (parola yöneticisi) kaydedin. Bilgisayar bozulursa yedekler yalnız bu parolayla açılır; kaybolursa AÇILAMAZ." -ForegroundColor Yellow
      if (-not $evet) { Read-Host "  Kaydettikten sonra Enter" | Out-Null }
    }
    $adim = "Ayarı yazma"
    if (-not $e["TT_BACKUP_DIR"]) { Ayar-Yaz $envDosya ([ordered]@{ TT_BACKUP_DIR = $klasor }); $ayarBizim = $true }

    $adim = "Sunucuyu yeniden başlatma"
    $basla = Get-Date; $onceki = Yedek-Durumu $klasor
    $durdu = $true
    if ($h.Durum -ne "Stopped" -and -not (Hizmet-Durdur $ad (Port-Bul $e))) { throw "Hizmet durdu ama port $(Port-Bul $e) hâlâ dolu." }
    Start-Service -Name $ad -ErrorAction Stop
    Write-Host "  Sunucunun yanıt vermesi bekleniyor (en çok 2 dakika)..."
    $s = Saglik-Bekle $script:Repo 120 $ad
    if (-not $s.ok) { throw "Sunucu sağlıklı yanıt vermedi: $($s.mesaj)" }
    Tamam "Sunucu çalışıyor."
  } catch {
    Write-Host ""; Hata "$adim adımında durdu: $($_.Exception.Message)"
    # Bu parolayla şifrelenmiş yedek oluştuysa parola SİLİNMEZ.
    $yedekVar = @(Get-ChildItem -LiteralPath $klasor -Filter *.hryedek -ErrorAction SilentlyContinue).Count -gt 0
    if ($parolaBizim -and $yedekVar) { Uyari "Bu parolayla yedek alınmış; ayarlar yerinde bırakıldı." }
    else {
      try {
        if ($ayarBizim) { Dosya-Yaz $envDosya $eskiMetin }
        if ($parolaBizim) { Remove-Item -LiteralPath $parolaDosyasi -Force -ErrorAction Stop }
        if ($durdu) { Stop-Service -Name $ad -Force -ErrorAction SilentlyContinue; Start-Service -Name $ad -ErrorAction Stop }
        Write-Host "  Ayarlar eski haline döndü$(if ($parolaBizim) { '; gösterilen parola geçersizdir, silin' })." -ForegroundColor Yellow
      } catch { Hata "Geri alma tamamlanamadı: $($_.Exception.Message)" }
    }
    Write-Host "  Ne yapmalı: bu ekranın görüntüsünü (parola görünüyorsa kapatarak) Claude'a gönderin." -ForegroundColor Yellow
    exit 1
  }

  # İlk yedeği hizmetin kendisi alır; böylece izinler ve pg_dump gerçek hesapla denenmiş olur.
  $sonBasari = if ($onceki -and $onceki.sonBasari) { ([datetime]$onceki.sonBasari).ToLocalTime() } else { $null }
  $y = $null
  if (-not $sonBasari -or $sonBasari -lt $basla.AddHours(-12)) {
    Write-Host "  Hizmetin ilk yedeği alması bekleniyor (en çok 5 dakika)..."
    $bitis = (Get-Date).AddMinutes(5)
    while ((Get-Date) -lt $bitis) {
      $y = Yedek-Durumu $klasor
      if ($y -and ([datetime]$y.zaman).ToLocalTime() -ge $basla) { break }
      $y = $null; Start-Sleep -Seconds 3
    }
    if (-not $y -or -not $y.sonBasari -or ([datetime]$y.sonBasari).ToLocalTime() -lt $basla) {
      Hata "Otomatik yedek açıldı ama ilk yedek alınamadı$(if ($y) { ": $($y.hata)" } else { ' (5 dakikada sonuç gelmedi)' }). Sunucu 15 dakikada bir yeniden dener."
      Write-Host "  Ne yapmalı: menü 7 (günlükler) ekranının görüntüsünü Claude'a gönderin." -ForegroundColor Yellow
      exit 1
    }
    Tamam "İlk yedek alındı ve doğrulandı: $($y.dosya)"
  } else { Tamam "Son yedek yeni ($($sonBasari.ToString('dd.MM.yyyy HH:mm'))); şimdi yenisi gerekmedi." }
  Write-Host ""
  Write-Host "OTOMATİK YEDEK AÇIK: klasör $klasor. Saati yönetim sayfası > Ayarlar bölümünde görünür ve oradan değişir (değiştirilmediyse 20:00)." -ForegroundColor Green
  Write-Host "  Son yedeği görmek için: menü 1) Durum."
  exit 0
}

# ---------------------------------------------------------------- Yedeklerin Google Drive kopyası
# Drive uygulaması yalnız kullanıcının kendi oturumunda çalışır; hizmet (NT SERVICE\TTPersis) göremez. Bu yüzden kopyayı o kullanıcının
# zamanlanmış görevi yapar (_drive-kopya), sonucu yedek klasöründeki drive-durum.json dosyasına yazar; sunucu ve menü 1 oradan okur.
$script:DriveGorev = "TTPersis-DriveCopy"
$script:DriveKlasor = "db_backup\PG_Db"   # Drive ana klasörüne göre (Metin). Üst klasör var olmalı; ikisinde de başka dosyalar olabilir

function Drive-Durumu([string]$klasor) {
  try { return ([IO.File]::ReadAllText((Join-Path $klasor "drive-durum.json")) | ConvertFrom-Json) } catch { return $null }
}

function Drive-Saklanacak([string[]]$adlar) {
  # Drive'da kalacaklar: yedeği olan son 14 günün ve son 8 haftanın (pazartesi başlar) en yeni yedeği. Takvime değil var olan yedeklere bakar: yedek durursa klasör boşalmaz.
  $gunler = @{}; $haftalar = @{}
  foreach ($a in ($adlar | Sort-Object -Descending)) {
    $t = [datetime]::ParseExact($a.Substring(9, 8), "yyyyMMdd", [Globalization.CultureInfo]::InvariantCulture)
    $g = $t.ToString("yyyyMMdd"); $h = $t.AddDays(-(([int]$t.DayOfWeek + 6) % 7)).ToString("yyyyMMdd")
    if (-not $gunler.ContainsKey($g) -and $gunler.Count -lt 14) { $gunler[$g] = $a }
    if (-not $haftalar.ContainsKey($h) -and $haftalar.Count -lt 8) { $haftalar[$h] = $a }
  }
  return @(@($gunler.Values) + @($haftalar.Values) | Sort-Object -Unique)
}

function Drive-Bul {
  # Açık Drive uygulamasının ana klasörü (sürücü harfi ya da kullanıcı klasörü). Birden çok hesap bağlıysa tahmin etmez.
  $kokler = @([IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -ne "Network" -and $_.IsReady } | ForEach-Object { $_.Name }) + @($env:USERPROFILE)
  $bulunan = @(foreach ($k in $kokler) { foreach ($n in "Drive'ım", "Drive$([char]0x2019)ım", "My Drive") { $y = Join-Path $k $n; if (Test-Path -LiteralPath $y -PathType Container) { $y } } })
  if ($bulunan.Count -eq 0) { throw "Google Drive klasörü bulunamadı (Drive'ım / My Drive). Drive uygulamasında oturum açık mı?" }
  if ($bulunan.Count -gt 1) { throw "Birden çok Google Drive klasörü var: $($bulunan -join ', '). Kullanılacak klasörü config\server.env içine TT_DRIVE_KLASOR=... olarak yazıp menü 9 > 11'i yeniden çalıştırın." }
  return (Join-Path $bulunan[0] $script:DriveKlasor)
}

function Drive-Kopya {
  # Zamanlanmış görevin işi. Yalnız şifreli yedek ve özetini kopyalar; parola ve ayar dosyalarını okumaz.
  $ErrorActionPreference = "Stop"
  $kaynak = Arg-Deger "-Kaynak" ""; $hedef = Arg-Deger "-Hedef" ""
  if (-not $kaynak) { Hata "-Kaynak verilmedi."; exit 2 }
  $desen = "^hrstudio-\d{8}-\d{6}\.hryedek$"
  $onceki = Drive-Durumu $kaynak
  $d = [ordered]@{ tamam = $false; zaman = ""; sonBasari = $(if ($onceki) { $onceki.sonBasari } else { $null }); sonYedek = $(if ($onceki) { $onceki.sonYedek } else { $null }); hedef = $hedef; adet = 0; hata = $null; kopyalar = @() }
  try {
    # Uygulama kapalıyken klasöre yazılan dosya buluta gitmez; başarılı sayılmasın.
    if (-not (Arg-Var "-Deneme")) {
      $oturum = [Diagnostics.Process]::GetCurrentProcess().SessionId
      if (-not (Get-Process -Name GoogleDriveFS -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $oturum })) { throw "Google Drive uygulaması bu oturumda açık değil." }
    }
    if (-not $hedef) { $hedef = Drive-Bul }
    $d.hedef = $hedef
    if (-not (Test-Path -LiteralPath (Split-Path -Parent $hedef) -PathType Container)) { throw "Google Drive klasörüne ulaşılamadı: $(Split-Path -Parent $hedef)" }
    if (-not (Test-Path -LiteralPath $hedef)) { New-Item -ItemType Directory -Path $hedef | Out-Null }
    $yerel = @(Get-ChildItem -LiteralPath $kaynak -File | Where-Object { $_.Name -match $desen })
    if ($yerel.Count -eq 0) { throw "Kopyalanacak yedek yok: $kaynak" }
    Get-ChildItem -LiteralPath $hedef -File | Where-Object { $_.Name -match "^ttpersis-hrstudio-\d{8}-\d{6}\.parca$" } | Remove-Item -Force
    $uzak = @{}; foreach ($f in (Get-ChildItem -LiteralPath $hedef -File)) { if ($f.Name -match $desen) { $uzak[$f.Name] = $f.Length } }
    # Eski sistemin yedekleri de aynı biçimde adlandırılır ve bu klasörde durabilir: yalnız bu görevin koyduğu (kopyalar listesi) ya da burada aslı olan dosyalar bizimdir.
    $kayitli = @(if ($onceki -and $onceki.hedef -eq $hedef) { $onceki.kopyalar })
    $bizim = @($uzak.Keys | Where-Object { $kayitli -contains $_ -or $yerel.Name -contains $_ })
    $d.kopyalar = $bizim
    $kalacak = @(Drive-Saklanacak @(@($yerel | ForEach-Object { $_.Name }) + $bizim | Sort-Object -Unique))
    foreach ($f in ($yerel | Sort-Object Name)) {
      if ($kalacak -notcontains $f.Name -or ($uzak.ContainsKey($f.Name) -and $uzak[$f.Name] -eq $f.Length)) { continue }
      $son = Join-Path $hedef $f.Name; $parca = Join-Path $hedef "ttpersis-$($f.BaseName).parca"
      Copy-Item -LiteralPath $f.FullName -Destination $parca -Force
      if ((Get-FileHash -LiteralPath $parca -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash) { Remove-Item -LiteralPath $parca -Force; throw "Kopya aslıyla aynı değil: $($f.Name)" }
      if (Test-Path -LiteralPath "$($f.FullName).sha256") { Copy-Item -LiteralPath "$($f.FullName).sha256" -Destination "$son.sha256" -Force }
      Move-Item -LiteralPath $parca -Destination $son -Force
      $d.kopyalar = @(@($d.kopyalar) + $f.Name | Sort-Object -Unique)
      Write-Host "  Kopyalandı: $($f.Name)"
    }
    # Eskiler yalnız bütün kopyalar tamamsa ve yalnız bizim kopyalardan silinir.
    foreach ($a in $bizim) { if ($kalacak -notcontains $a) { Remove-Item -LiteralPath (Join-Path $hedef $a) -Force; Remove-Item -LiteralPath (Join-Path $hedef "$a.sha256") -Force -ErrorAction SilentlyContinue } }
    $d.kopyalar = $kalacak; $d.tamam = $true; $d.adet = $kalacak.Count; $d.sonYedek = ($yerel | Sort-Object Name | Select-Object -Last 1).Name
    $d.sonBasari = (Get-Date).ToUniversalTime().ToString("o")
  } catch {
    $d.hata = $_.Exception.Message; Hata $d.hata
    if (@($d.kopyalar).Count -eq 0 -and $onceki -and $onceki.hedef) { $d.hedef = $onceki.hedef; $d.kopyalar = @($onceki.kopyalar | Where-Object { $_ }) }   # Drive kapalıyken liste unutulmaz
  }
  $d.zaman = (Get-Date).ToUniversalTime().ToString("o")
  try { Dosya-Yaz (Join-Path $kaynak "drive-durum.json") ($d | ConvertTo-Json -Compress) } catch { Hata "Durum yazılamadı: $($_.Exception.Message)"; exit 1 }
  if (-not $d.tamam) { exit 1 }
  Tamam "Google Drive kopyası güncel: $($d.adet) yedek, $hedef"
  exit 0
}

function Drive-Kur {
  # Kopyalama görevini, Google Drive uygulamasını çalıştıran kullanıcı adına kurar ve ilk kopyanın sonucunu bekler.
  $ErrorActionPreference = "Continue"
  $e = Env-Oku; $klasor = $e["TT_BACKUP_DIR"]; $hedef = ([string]$e["TT_DRIVE_KLASOR"]).TrimEnd("\"); $sorun = @(); $kisi = $null
  Baslik "Yedeklerin Google Drive kopyası: denetim"
  if (-not (Yonetici-Mi)) { $sorun += "Yönetici izni yok. ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır' deyin." }
  else {
    $kisiler = @(Get-Process -Name GoogleDriveFS -IncludeUserName -ErrorAction SilentlyContinue | ForEach-Object { $_.UserName } | Where-Object { $_ } | Sort-Object -Unique)
    if ($kisiler.Count -eq 0) { $sorun += "Google Drive uygulaması açık değil. Drive'ın bağlı olduğu kullanıcıyla (IK GENEL) oturum açıp uygulamayı başlatın." }
    elseif ($kisiler.Count -gt 1) { $sorun += "Google Drive birden çok kullanıcıda açık ($($kisiler -join ', ')). Yalnız yedeğin gideceği kullanıcıda açık kalsın." }
    else { $kisi = $kisiler[0] }
  }
  if (-not $klasor) { $sorun += "Otomatik yedek açık değil. Önce menü 9 > 10." }
  elseif (@(Get-ChildItem -LiteralPath $klasor -Filter *.hryedek -File -ErrorAction SilentlyContinue).Count -eq 0) { $sorun += "Yedek klasöründe yedek yok: $klasor" }
  if ($hedef -and -not [IO.Path]::IsPathRooted($hedef)) { $sorun += "TT_DRIVE_KLASOR tam yol olmalı (ör. G:\Drive'ım\db_backup\PG_Db)." }
  if ($sorun.Count -gt 0) {
    foreach ($s in $sorun) { Hata $s }
    Write-Host ""; Write-Host "YAPILMADI, hiçbir şey değişmedi. Yukarıdaki [HATA] satırlarını düzeltip yeniden çalıştırın." -ForegroundColor Red
    exit 1
  }
  $klasor = $klasor.TrimEnd("\")
  Baslik "Yapılacaklar"
  Write-Host "  - Drive kullanıcısı: $kisi (yedek, bu kullanıcının Drive uygulamasında açık olan Google hesabına gider)"
  Write-Host "  - Hedef: $(if ($hedef) { $hedef } else { "Google Drive içinde $($script:DriveKlasor)" })"
  Write-Host "  - Yalnız şifreli yedekler kopyalanır; parola kopyalanmaz."
  Write-Host "  - '$($script:DriveGorev)' görevi, $kisi oturumu açıkken 30 dakikada bir yeni yedek var mı bakar."
  Write-Host "  - Drive'da son 14 günün ve son 8 haftanın birer yedeği kalır; daha eski kopyalar silinir. Klasördeki başka dosyalara dokunulmaz."
  Write-Host "  - $kisi yedek klasörünü okuyabilir hale gelir. Sunucu yeniden başlamaz."
  if (-not (Arg-Var "-Evet")) { $o = Read-Host "  Açılsın mı? (e/H)"; if ($o -ne "e") { Write-Host "  Vazgeçildi. Hiçbir şey değişmedi."; exit 0 } }

  $durum = Join-Path $klasor "drive-durum.json"; $durumYeni = -not (Test-Path -LiteralPath $durum)
  try {
    $sid = (New-Object Security.Principal.NTAccount($kisi)).Translate([Security.Principal.SecurityIdentifier]).Value
    if ($durumYeni) { Dosya-Yaz $durum '{"tamam":null}' }
    # Kullanıcı yedekleri yalnız okur; yazabildiği tek dosya durum dosyasıdır.
    foreach ($i in @(@($klasor, "*${sid}:(OI)(CI)RX"), @($durum, "*${sid}:M"))) {
      $c = (& icacls.exe $i[0] /grant $i[1] /Q 2>&1 | Out-String)
      if ($LASTEXITCODE -ne 0) { throw "İzin verilemedi ($($i[0])): $($c.Trim())" }
    }
    # conhost --headless: görev çalışırken ekranda pencere açılmaz.
    $arg = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" _drive-kopya -Kaynak `"$klasor`""
    if ($hedef) { $arg += " -Hedef `"$hedef`"" }
    $eylem = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot "System32\conhost.exe") -Argument $arg
    $oturumda = New-ScheduledTaskTrigger -AtLogOn -User $kisi; $oturumda.Delay = "PT3M"
    $tekrar = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(10) -RepetitionInterval (New-TimeSpan -Minutes 30)
    $ayar = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
    $kim = New-ScheduledTaskPrincipal -UserId $kisi -LogonType Interactive -RunLevel Limited
    $basla = Get-Date
    Register-ScheduledTask -TaskName $script:DriveGorev -Action $eylem -Trigger $oturumda, $tekrar -Settings $ayar -Principal $kim -Description "TT Persis: şifreli yedekleri Google Drive klasörüne kopyalar (menü 9 > 11)." -Force -ErrorAction Stop | Out-Null
    Start-ScheduledTask -TaskName $script:DriveGorev -ErrorAction Stop
  } catch {
    Hata "Kurulamadı: $($_.Exception.Message)"
    if ($durumYeni) { Unregister-ScheduledTask -TaskName $script:DriveGorev -Confirm:$false -ErrorAction SilentlyContinue; Remove-Item -LiteralPath $durum -Force -ErrorAction SilentlyContinue }
    Write-Host "  Ne yapmalı: bu ekranın görüntüsünü Claude'a gönderin." -ForegroundColor Yellow
    exit 1
  }
  Write-Host "  Görev kuruldu; ilk kopya bekleniyor (en çok 10 dakika)..."
  $bitis = (Get-Date).AddMinutes(10); $y = $null
  while ((Get-Date) -lt $bitis) {
    $y = Drive-Durumu $klasor
    if ($y -and $y.zaman -and ([datetime]$y.zaman).ToLocalTime() -ge $basla) { break }
    $y = $null; Start-Sleep -Seconds 3
  }
  if (-not $y -or -not $y.tamam) {
    Hata "Görev kuruldu ama ilk kopya yapılamadı: $(if ($y) { $y.hata } else { '10 dakikada sonuç gelmedi' }) 30 dakikada bir yeniden dener."
    Write-Host "  Ne yapmalı: bu ekranın görüntüsünü Claude'a gönderin." -ForegroundColor Yellow
    exit 1
  }
  Write-Host ""
  Write-Host "GOOGLE DRIVE KOPYASI AÇIK: $($y.adet) yedek, $($y.hedef)" -ForegroundColor Green
  Write-Host "  Son adım: tarayıcıdan drive.google.com'u açıp $(Split-Path -Leaf (Split-Path -Parent $y.hedef)) > $(Split-Path -Leaf $y.hedef) klasöründe $($y.sonYedek) dosyasını gördüğünüzü denetleyin."
  Write-Host "  (Bu araç dosyayı Drive klasörüne koyar; buluta yüklemeyi Drive uygulaması yapar.)"
  exit 0
}

function Drive-Kaldir {
  $ErrorActionPreference = "Continue"
  Baslik "Google Drive kopyasını kapat"
  if (-not (Yonetici-Mi)) { Hata "Yönetici gerekir (ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır')."; exit 1 }
  Write-Host "  Kopyalama görevi kaldırılır. Bilgisayardaki ve Drive'daki yedekler SİLİNMEZ."
  if (-not (Arg-Var "-Evet")) { $o = Read-Host "  Kapatılsın mı? (e/H)"; if ($o -ne "e") { Write-Host "  Vazgeçildi."; exit 0 } }
  if (Get-ScheduledTask -TaskName $script:DriveGorev -ErrorAction SilentlyContinue) {
    try { Unregister-ScheduledTask -TaskName $script:DriveGorev -Confirm:$false -ErrorAction Stop } catch { Hata "Görev kaldırılamadı: $($_.Exception.Message)"; exit 1 }
  }
  $klasor = (Env-Oku)["TT_BACKUP_DIR"]
  if ($klasor) { Remove-Item -LiteralPath (Join-Path $klasor "drive-durum.json") -Force -ErrorAction SilentlyContinue }
  Tamam "Google Drive kopyası kapalı."
  exit 0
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
  if (Sunucu-HizmetBilgi) { Hata "Sunucu hizmeti ($($script:SunucuHizmet)) veritabanına bağlı. Önce 6) maddesiyle onu kaldırın."; exit 1 }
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

# ---------------------------------------------------------------- TTPersisModel: sunucuda çalışan yerel yapay zekâ modeli (Ollama)
# Ekran kartsız i5 ve 16 GB bellek için: tek model, tek soru, kısa okuma penceresi, düşük işlemci önceliği. Yalnız bu bilgisayardan erişilir.
$script:ModelHizmet = "TTPersisModel"
$script:ModelPort = 11434
$script:ModelAdi = "qwen3.5:4b-q4_K_M"
$script:ModelOzet = "d8b0f5e9760c"   # ollama.com/library/qwen3.5/tags, 29.12.2026
$script:ModelBaglam = 16384   # apps\server\src\ai\hafif.ts HAFIF_BAGLAM ile aynı
# Ollama: resmî yayın, sürüm ve SHA-256 sabit (GitHub'ın yayımladığı değer).
$script:OllamaSurum = "0.40.26"
$script:OllamaAdres = "https://github.com/ollama/ollama/releases/download/v0.40.26/ollama-windows-amd64.zip"
$script:OllamaOzet = "29af00634c3e9122d0c48bc4973b96b5a1fd62ce359b0a25043c36c522bfc891"

function Model-Hazir([int]$saniye) {
  $bitis = (Get-Date).AddSeconds($saniye)
  while ((Get-Date) -lt $bitis) {
    try { return (Invoke-RestMethod -Uri "http://127.0.0.1:$($script:ModelPort)/api/version" -TimeoutSec 5 -ErrorAction Stop).version } catch { Start-Sleep -Seconds 2 }
  }
  return $null
}

function Ollama-Ac([string]$zip, [string]$hedef) {
  # Ekran kartı kitaplıkları (cuda, rocm, mlx, vulkan) açılmaz: bu makinede işe yaramaz, birkaç GB yer kaplar.
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $z = [IO.Compression.ZipFile]::OpenRead($zip)
  try {
    $kokYol = [IO.Path]::GetFullPath($hedef).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
    foreach ($g in $z.Entries) {
      if (-not $g.Name -or $g.FullName -match "(^|[\\/])(cuda|rocm|mlx|vulkan)[^\\/]*[\\/]") { continue }
      $yol = [IO.Path]::GetFullPath((Join-Path $hedef $g.FullName))
      if (-not $yol.StartsWith($kokYol, [StringComparison]::OrdinalIgnoreCase)) { throw "Pakette beklenmeyen dosya yolu: $($g.FullName)" }
      New-Item -ItemType Directory -Force (Split-Path $yol) -ErrorAction Stop | Out-Null
      [IO.Compression.ZipFileExtensions]::ExtractToFile($g, $yol, $true)
    }
  } finally { $z.Dispose() }
}

function Model-Olc {
  # Programın göndereceği boya yakın bir metin okutur ve bu bilgisayarın gerçek hızını ölçer.
  $metin = ((1..60 | ForEach-Object { "Personel $_ kasım ayında $(160 + $_ % 40) saat çalıştı, $($_ % 5) gün yıllık izin kullandı." }) -join " ") + " Bu listede kaç kişi var? İki cümleyle yanıtla."
  $govde = @{ model = $script:ModelAdi; stream = $false; think = $false; messages = @(@{ role = "user"; content = $metin }); options = @{ num_predict = 80 } } | ConvertTo-Json -Depth 5
  $y = Invoke-RestMethod -Uri "http://127.0.0.1:$($script:ModelPort)/api/chat" -Method Post -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($govde)) -TimeoutSec 900 -ErrorAction Stop
  if (-not $y.prompt_eval_duration -or -not $y.eval_duration) { throw "Model yanıtında ölçüm yok." }
  return @{ oku = $y.prompt_eval_count / ($y.prompt_eval_duration / 1e9); yaz = $y.eval_count / ($y.eval_duration / 1e9) }
}

function Model-Ayari([string]$ollama, [string]$ana, [string]$gunluk) {
  # Hizmet dosyası (WinSW). OLLAMA_*: yalnız bu bilgisayar, tek model, tek soru, bulut kapalı.
  $ortam = [ordered]@{
    OLLAMA_HOST = "127.0.0.1:$($script:ModelPort)"; OLLAMA_MODELS = (Join-Path $ana "models"); USERPROFILE = (Join-Path $ana "home"); HOME = (Join-Path $ana "home"); OLLAMA_NO_CLOUD = "1"
    OLLAMA_CONTEXT_LENGTH = $script:ModelBaglam; OLLAMA_NUM_PARALLEL = "1"; OLLAMA_MAX_LOADED_MODELS = "1"; OLLAMA_MAX_QUEUE = "4"; OLLAMA_KEEP_ALIVE = "15m"
  }
  return (@(
    '<?xml version="1.0" encoding="utf-8"?>'
    '<!-- ops\ttpersis.ps1 yazar; elle değiştirmeyin (kurulum maddesi üzerine yazar). -->'
    '<service>'
    "  <id>$($script:ModelHizmet)</id>"
    '  <name>TT Persis Yerel Model</name>'
    '  <description>TT Persis asistanının bu bilgisayarda çalışan yapay zekâ modeli (Ollama).</description>'
    "  <executable>$(Xml-Kacis $ollama)</executable>"
    '  <arguments>serve</arguments>'
    "  <workingdirectory>$(Xml-Kacis $ana)</workingdirectory>"
    $(foreach ($k in $ortam.Keys) { "  <env name=`"$k`" value=`"$(Xml-Kacis ([string]$ortam[$k]))`"/>" })
    '  <priority>belownormal</priority>'
    '  <startmode>Automatic</startmode>'
    "  <logpath>$(Xml-Kacis $gunluk)</logpath>"
    '  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>3</keepFiles></log>'
    '  <onfailure action="restart" delay="30 sec"/>'
    '  <resetfailure>1 hour</resetfailure>'
    '  <stoptimeout>20 sec</stoptimeout>'
    '</service>'
  ) -join "`r`n")
}

function Model-Kur {
  $ErrorActionPreference = "Continue"
  $ad = $script:ModelHizmet; $hesap = "NT SERVICE\$ad"; $port = $script:ModelPort
  $kok = (Sunucu-Kok).TrimEnd("\"); $e = Env-Oku
  $servis = Join-Path $kok "runtime\service"; $exe = Join-Path $servis "$ad.exe"; $xml = Join-Path $servis "$ad.xml"
  $ana = Join-Path $kok "runtime\model"; $bin = Join-Path $ana "bin"; $modeller = Join-Path $ana "models"; $ev = Join-Path $ana "home"
  $ollama = Join-Path $bin "ollama.exe"; $damga = Join-Path $ana "surum.txt"; $zip = Join-Path $ana "indirilen.zip"
  $gunluk = Join-Path $(if ($e["TT_LOG_DIR"]) { $e["TT_LOG_DIR"] } else { Join-Path $kok "logs" }) "model"
  $sorun = @()

  Baslik "Yerel yapay zekâ modeli: denetim (hiçbir şey değişmez)"
  if (-not (Yonetici-Mi)) { $sorun += "Yönetici izni yok. ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır' deyin." }
  $os = Get-CimInstance Win32_OperatingSystem
  $toplam = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1); $bosBellek = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
  Write-Host "  İşlemci: $((Get-CimInstance Win32_Processor | Select-Object -First 1).Name)"
  if ($toplam -lt 12) { $sorun += "Bellek $toplam GB. Model, veritabanı ve sunucunun yanında çalışmak için en az 12 GB ister." }
  else { Tamam "Bellek $toplam GB, şu an boş: $bosBellek GB (model çalışırken 4-5 GB kullanır)." }
  if ($bosBellek -lt 6) { Uyari "Boş bellek az. Açık programları kapatın; yoksa soru sorulduğunda bilgisayar yavaşlar." }
  $kurulu = (Test-Path -LiteralPath $ollama) -and (Test-Path -LiteralPath $damga) -and ((Get-Content -LiteralPath $damga -Raw).Trim() -eq $script:OllamaSurum)
  $bosDisk = [math]::Round((Get-PSDrive -Name (Split-Path -Qualifier $kok).TrimEnd(":")).Free / 1GB, 1); $gerek = if ($kurulu) { 6 } else { 12 }
  if ($bosDisk -lt $gerek) { $sorun += "Diskte $bosDisk GB boş yer var; en az $gerek GB gerekir." } else { Tamam "Diskte boş yer: $bosDisk GB" }
  $h = Sunucu-HizmetBilgi $ad
  if ($h -and -not $h.Bizim) { $sorun += "'$ad' adlı hizmet başka bir programı çalıştırıyor; dokunmadım: $($h.Yol)" }
  $d = Port-Dinleyen $port
  if ($d -and -not ($h -and $h.Bizim -and $h.Durum -eq "Running")) { $sorun += "Port $port dolu (işlem $($d.OwningProcess)). Bu bilgisayarda Ollama ayrıca kuruluysa saat yanındaki simgesinden kapatın (Quit Ollama) ve başlangıçtan kaldırın." }
  if (-not (Get-Command curl.exe -ErrorAction SilentlyContinue)) { $sorun += "curl.exe bulunamadı (Windows 10 1803 ve sonrasında hazır gelir)." }
  if ($sorun.Count -gt 0) {
    foreach ($s in $sorun) { Hata $s }
    Write-Host ""; Write-Host "KURULUM YAPILMADI, hiçbir şey değişmedi. Yukarıdaki [HATA] satırlarını düzeltip yeniden çalıştırın." -ForegroundColor Red
    exit 1
  }

  Baslik "Yapılacaklar"
  if (-not $kurulu) { Write-Host "  - Ollama $($script:OllamaSurum) indirilir (1,7 GB) ve doğrulanır; ekran kartı dosyaları açılmaz." }
  Write-Host "  - $($script:ModelAdi) modeli indirilir (3,3 GB; daha önce indiyse yeniden inmez)."
  Write-Host "  - Windows hizmeti '$ad': yalnız bu bilgisayardan erişilir (127.0.0.1:$port), işlemciyi düşük öncelikle kullanır,"
  Write-Host "    aynı anda tek soru yanıtlar, 15 dakika soru gelmezse belleği boşaltır."
  Write-Host "  - Dosyalar: $ana   Günlükler: $gunluk"
  Write-Host "  - TTPersis ve TTPersisDb hizmetlerine, veritabanına ve güvenlik duvarına DOKUNULMAZ."
  if (-not (Arg-Var "-Evet")) { $o = Read-Host "  Kurulsun mu? (e/H)"; if ($o -ne "e") { Write-Host "  Vazgeçildi. Hiçbir şey değişmedi."; exit 0 } }

  $adim = ""; $kaydettim = $false
  try {
    $adim = "Klasörler"
    foreach ($k in $servis, $ana, $modeller, $ev, $gunluk) { New-Item -ItemType Directory -Force $k -ErrorAction Stop | Out-Null }
    # İçlerindeki programlar yönetici olarak da çalışır: indirmeden önce yalnız yöneticilere açılır (hizmetlerin açık izinleri durur).
    foreach ($k in $servis, $ana) { Klasor-Kilitle $k @() }

    if (-not $kurulu) {
      $adim = "Ollama'yı indirme"
      # Yarım kalan indirme kaldığı yerden sürer.
      $tamamlandi = (Test-Path -LiteralPath $zip) -and ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ieq $script:OllamaOzet)
      if (-not $tamamlandi) {
        & curl.exe -L --fail --retry 5 -C - -o $zip $script:OllamaAdres
        if ($LASTEXITCODE -ne 0) { throw "İndirilemedi (curl $LASTEXITCODE). İnternet bağlantısını denetleyip aynı maddeyi yeniden çalıştırın; kaldığı yerden sürer." }
        $ozet = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
        if ($ozet -ine $script:OllamaOzet) { Remove-Item -LiteralPath $zip -Force; throw "İndirilen dosya beklenen dosya değil (SHA-256 $ozet); silindi, kullanılmadı." }
      }
      Tamam "Ollama $($script:OllamaSurum) doğrulandı."
      $adim = "Ollama'yı açma"
      if ($h -and $h.Durum -ne "Stopped") { if (-not (Hizmet-Durdur $ad $port)) { throw "Hizmet durdu ama port $port hâlâ dolu." } }
      Remove-Item -LiteralPath $damga -Force -ErrorAction SilentlyContinue
      if (Test-Path -LiteralPath $bin) { Remove-Item -LiteralPath $bin -Recurse -Force -ErrorAction Stop }
      Ollama-Ac $zip $bin
      if (-not (Test-Path -LiteralPath $ollama)) { throw "Pakette ollama.exe bulunamadı." }
      Dosya-Yaz $damga $script:OllamaSurum
      Remove-Item -LiteralPath $zip -Force
    }

    $adim = "Hizmeti kurma"
    $simdi = Sunucu-HizmetBilgi $ad
    if ($simdi -and $simdi.Durum -ne "Stopped") { if (-not (Hizmet-Durdur $ad $port)) { throw "Hizmet durdu ama port $port hâlâ dolu." } }
    Winsw-Hazirla $servis $exe
    Dosya-Yaz $xml (Model-Ayari $ollama $ana $gunluk)
    if (-not $simdi) {
      $c = (& $exe install 2>&1 | Out-String)
      if ($LASTEXITCODE -ne 0 -or -not (Get-Service -Name $ad -ErrorAction SilentlyContinue)) { throw "Hizmet kaydedilemedi: $($c.Trim())" }
      $kaydettim = $true
    }
    $c = (& sc.exe config $ad obj= $hesap 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0) { throw "Hesap '$hesap' yapılamadı: $($c.Trim())" }
    foreach ($y in @(@($servis, "RX"), @($ana, "RX"), @($modeller, "M"), @($ev, "M"), @($gunluk, "M"))) {
      $c = (& icacls.exe $y[0] /grant "${hesap}:(OI)(CI)$($y[1])" /Q 2>&1 | Out-String)
      if ($LASTEXITCODE -ne 0) { throw "Klasör izni verilemedi ($($y[0])): $($c.Trim())" }
    }
    $adim = "Hizmeti başlatma"
    Start-Service -Name $ad -ErrorAction Stop
    $surum = Model-Hazir 60
    if (-not $surum) { throw "Hizmet başladı ama bir dakikada yanıt vermedi. Günlük: $gunluk" }
    Tamam "Hizmet çalışıyor (Ollama $surum)."

    $adim = "Modeli indirme"
    $env:OLLAMA_HOST = "127.0.0.1:$port"
    & $ollama pull $script:ModelAdi
    if ($LASTEXITCODE -ne 0) { throw "Model indirilemedi. İnternet bağlantısını denetleyip aynı maddeyi yeniden çalıştırın; kaldığı yerden sürer." }
    $inen = (Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/tags" -TimeoutSec 30 -ErrorAction Stop).models | Where-Object { $_.name -eq $script:ModelAdi }
    if (-not $inen) { throw "İndirilen model listede görünmüyor." }
    if (-not (([string]$inen.digest) -replace "^sha256:", "").StartsWith($script:ModelOzet)) { Uyari "Modelin içeriği bu sürüm hazırlanırken yayımlanandan farklı (yayıncı güncellemiş olabilir). Bu satırı Claude'a iletin." }
    Tamam "Model hazır: $($script:ModelAdi)"
  } catch {
    Write-Host ""; Hata "$adim adımında durdu: $($_.Exception.Message)"
    if ($kaydettim -and $adim -ne "Modeli indirme") {
      Stop-Service -Name $ad -Force -ErrorAction SilentlyContinue; & sc.exe delete $ad 2>&1 | Out-Null
      Write-Host "  Bu denemede oluşturulan hizmet kaydı geri alındı." -ForegroundColor Yellow
    }
    Write-Host "  TT Persis bundan etkilenmez. Ne yapmalı: nedeni giderip aynı maddeyi yeniden çalıştırın. Çözülmezse bu ekranın görüntüsünü Claude'a gönderin." -ForegroundColor Yellow
    exit 1
  }

  Baslik "Hız ölçümü (birkaç dakika sürebilir)"
  try {
    $o = Model-Olc
    # Kısa düzende bir soru: yaklaşık 3.500 parça okuma, 250 parça yazma.
    $sn = [int](3500 / $o.oku + 250 / $o.yaz)
    Write-Host ("  Okuma: saniyede {0:N0} parça   Yazma: saniyede {1:N0} parça" -f $o.oku, $o.yaz)
    $m = "Asistana sorulan bir soru bu bilgisayarda yaklaşık $([math]::Max(1, [math]::Round($sn / 60))) dakika sürer."
    if ($sn -gt 300) { Uyari "$m Bu makine için yavaş; kısa işler dışında başka model kullanın." } else { Tamam $m }
  } catch { Uyari "Hız ölçülemedi: $($_.Exception.Message) Model kurulu; programdaki Dene düğmesiyle sınayın." }
  Write-Host ""
  Write-Host "KURULUM TAMAM. Son adım programda (yönetici hesabıyla):" -ForegroundColor Green
  Write-Host "  1. AI > Modeller > Bağlantı ekle, Servis: Yerel model. Adres http://localhost:$port olarak kalsın."
  Write-Host "  2. Modelleri getir, $($script:ModelAdi) işaretli olsun, Kaydet."
  Write-Host "  3. Modelin yanındaki Dene düğmesine basın."
  exit 0
}

function Model-Kaldir {
  $ErrorActionPreference = "Continue"
  $ad = $script:ModelHizmet; $kok = (Sunucu-Kok).TrimEnd("\"); $ana = Join-Path $kok "runtime\model"
  Baslik "Yerel yapay zekâ modelini kaldır"
  if (-not (Yonetici-Mi)) { Hata "Yönetici gerekir (ttpersis.cmd'ye sağ tıklayıp 'Yönetici olarak çalıştır')."; exit 1 }
  $h = Sunucu-HizmetBilgi $ad
  if (-not $h -and -not (Test-Path -LiteralPath $ana)) { Write-Host "  Kurulu değil; yapılacak bir şey yok."; exit 0 }
  if ($h -and -not $h.Bizim) { Hata "'$ad' başka bir programı çalıştırıyor; dokunmadım: $($h.Yol)"; exit 1 }
  Write-Host "  Hizmet ve indirilen model dosyaları silinir ($ana). TT Persis ve verileri etkilenmez; model yeniden indirilebilir."
  if (-not (Arg-Var "-Evet")) { $o = Read-Host "  Kaldırılsın mı? (e/H)"; if ($o -ne "e") { Write-Host "  Vazgeçildi."; exit 0 } }
  try {
    if ($h) {
      if ($h.Durum -ne "Stopped") { Stop-Service -Name $ad -Force -ErrorAction Stop }
      $c = (& sc.exe delete $ad 2>&1 | Out-String); if ($LASTEXITCODE -ne 0) { throw "Hizmet kaydı silinemedi: $($c.Trim())" }
      Start-Sleep -Seconds 2
      foreach ($u in "exe", "xml") { Remove-Item -LiteralPath (Join-Path $kok "runtime\service\$ad.$u") -Force -ErrorAction SilentlyContinue }
    }
    if (Test-Path -LiteralPath $ana) { Remove-Item -LiteralPath $ana -Recurse -Force -ErrorAction Stop }
  } catch { Hata "Kaldırma tamamlanamadı: $($_.Exception.Message) Aynı maddeyi yeniden çalıştırın."; exit 1 }
  Tamam "Kaldırıldı. Programda AI > Modeller ekranından bağlantısını da kaldırın."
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
  Write-Host "  ttpersis cihaz           onaylı ve bekleyen bilgisayarlar (cihaz onayla KOD | cihaz kapat)"
  Write-Host "  ttpersis access-kur|access-kapat   salt okunur Access hesabı (bilgileri sorar)"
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
  "access-kur" { Access-Raporlama "kur" }
  "access-kapat" { Access-Raporlama "kapat" }
  "cihaz" { Cihaz-Onayi ([string]($Arg | Select-Object -First 1)) ([string]($Arg | Select-Object -Skip 1 -First 1)); exit $script:sonKod }
  "yedek" { Yedek-Al }
  "baslat" { Hizmet-Islem "baslat" }
  "durdur" { Hizmet-Islem "durdur" }
  "yeniden" { Hizmet-Islem "yeniden" }
  "geri-yukle" { Geri-Yukle }
  "ozel" { Ozel-Betikler ($Arg | Select-Object -First 1) }
  { $_ -in "yardim", "help", "-h", "/?" } { Yardim }
  "guncelle" { Guncelle }
  "_guncelle" { Guncelle-Calistir }
  "_sunucu-kur" { Sunucu-Kur }
  "_sunucu-kaldir" { Sunucu-Kaldir }
  "_db-kur" { Db-Kur }
  "_model-kur" { Model-Kur }
  "_model-kaldir" { Model-Kaldir }
  "_yedek-kur" { Yedek-Kur }
  "_db-kaldir" { Db-Kaldir }
  "_drive-kur" { Drive-Kur }
  "_drive-kopya" { Drive-Kopya }
  "_drive-kaldir" { Drive-Kaldir }
  "eve-al" { Eve-Alma }
  "kur" { Kurulum }
  default { Hata "Bilinmeyen komut: $Komut"; Yardim; exit 1 }
}
