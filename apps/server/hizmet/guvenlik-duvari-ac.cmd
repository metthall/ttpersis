@echo off
rem TT Persis: Windows guvenlik duvarinda YALNIZ sirket ici (yerel alt ag) erisim icin tek bir port kurali ekler. Yonetici izni ister. Internete ACMAZ.
chcp 65001 >nul
setlocal
set "PORT=%~1"
if "%PORT%"=="" set "PORT=8443"
net session >nul 2>&1
if errorlevel 1 (
  echo Yonetici izni gerekiyor. Dosyaya sag tiklayip "Yonetici olarak calistir" secin.
  pause
  exit /b 1
)
echo.
echo TT Persis guvenlik duvari kurali
echo ---------------------------------
echo Eklenecek kural: gelen TCP baglantisi, port %PORT%
echo   - YALNIZ "Etki alani" ve "Ozel" ag profillerinde (Genel/Public agda ACILMAZ)
echo   - YALNIZ yerel alt agdan gelen bilgisayarlara (internetten ERISILEMEZ)
echo Kural adi: TT Persis (%PORT%). Kaldirmak icin: guvenlik-duvari-kaldir.cmd
echo.
set /p ONAY=Kural eklensin mi? Evet icin E yazip Enter'a basin:
if /i not "%ONAY%"=="E" (
  echo Vazgecildi. Hicbir sey degistirilmedi.
  pause
  exit /b 0
)
netsh advfirewall firewall delete rule name="HR Studio (%PORT%)" >nul 2>&1
netsh advfirewall firewall delete rule name="TT Persis (%PORT%)" >nul 2>&1
netsh advfirewall firewall add rule name="TT Persis (%PORT%)" dir=in action=allow protocol=TCP localport=%PORT% profile=domain,private remoteip=localsubnet
if errorlevel 1 (
  echo Kural eklenemedi.
  pause
  exit /b 1
)
echo.
echo Tamam. Bu bilgisayarin ag turu "Genel" ise kural ise yaramaz: Ayarlar ^> Ag ve Internet ^> baglantinin Ozellikleri ^> "Ozel ag" secin.
pause
