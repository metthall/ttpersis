@echo off
rem TT Persis (SIRKETTE, sunucu bilgisayari): cift tiklayin. Once kendini guncel surume getirir (git), sonra Google Drive klasorundeki dosyayi mevcut veritabaninin yerine koyar.
rem Once sirket verisinin dogrulanmis yedegini alir; son tasimadan beri sirkette veri degismisse DURUR; eski veritabani silinmez (_eski_ adiyla kalir). Yonetici izni ister.
rem Sirkette (Gorev Zamanlayici gorevi varsa) guncelleme icin guncelle.cmd calistirilir; evde git ile main/claude-server dali ileri sarilir.
rem Evde ve sirkette AYNI iki dosya vardir: db-gonder.cmd (cikmadan once) ve db-al.cmd (vardiginizda).
chcp 65001 >nul
setlocal
rem Sunucu Gorev Zamanlayicisi gorevi (sirket) varsa durdurmak icin yonetici izni gerekir; evde (gorev yok) gerekmez.
schtasks /query /tn HRStudioSunucu >nul 2>&1
set "GOREV=%errorlevel%"
net session >nul 2>&1
if "%GOREV%"=="0" if errorlevel 1 (
  echo Yonetici izni isteniyor...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList '%*' -Verb RunAs"
  exit /b
)
if /i not "%~1"=="--guncel" (
  call :guncelle
  if errorlevel 1 ( echo. & pause & exit /b 1 )
  call "%~f0" --guncel %*
  exit /b
)
set "HIZMET=%~dp0"
shift
cd /d "%HIZMET%..\..\.."
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. & pause & exit /b 1 )
node apps\server\scripts\db-tasi.mjs al %1 %2 %3 %4
echo.
pause
exit /b

:guncelle
cd /d "%~dp0..\..\.."
where git >nul 2>&1
if errorlevel 1 ( echo git bulunamadi; guncelleme yapilamadi. & exit /b 1 )
if "%GOREV%"=="0" (
  echo Sirket sunucusu: guncelle.cmd calistiriliyor...
  call "%~dp0guncelle.cmd"
  exit /b 0
)
for /f "delims=" %%b in ('git rev-parse --abbrev-ref HEAD') do set "DAL=%%b"
if /i not "%DAL%"=="main" if /i not "%DAL%"=="claude/server" ( echo Klasor "%DAL%" dalinda; bu arac main ya da claude/server dalinda calisir. & exit /b 1 )
call "%~dp0git-hazir.cmd"
if errorlevel 1 exit /b 1
echo %DAL% dalindan guncelleniyor...
git pull --ff-only origin %DAL%
if errorlevel 1 ( echo Guncelleme basarisiz. & exit /b 1 )
exit /b 0
