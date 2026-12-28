@echo off
rem TT Persis: Deneme programini acar: uydurma veriyle ayri veritabani (hrstudio_deneme); gercek veri yok. Kod degisince ekran kendiliginden yenilenir. (Gelistirme bilgisayarinda cift tiklayin.)
chcp 65001 >nul
setlocal
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. nodejs.org adresinden LTS surumunu kurun. & pause & exit /b 1 )
pushd "%~dp0..\..\.."
node apps\server\scripts\deneme-baslat.mjs  %*
popd
echo.
pause
