@echo off
rem TT Persis: Database ekrani icin SALT OKUNUR PostgreSQL rolunu kurar (YALNIZ sunucu bilgisayarinda cift tiklayin).
rem Tekrar tekrar calistirilabilir (yeni tablo eklenen guncellemelerden sonra da). Rol parolasi rastgele uretilir,
rem ekrana BASILMAZ, gunluge yazilmaz; yalniz .env.local dosyasina (git'e girmez) yazilir.
rem Sizden PostgreSQL YONETICI kullanici adi ve parolasi istenir (parola ekranda gorunmez, hicbir yere yazilmaz).
chcp 65001 >nul
setlocal
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. & pause & exit /b 1 )
pushd "%~dp0..\..\.."
call npm run db-rol-kur -w @bordro/server
set "SONUC=%ERRORLEVEL%"
popd
echo.
if "%SONUC%"=="0" (
  echo Bitti. Simdi sunucuyu yeniden baslatin ^(guncelle.cmd ya da hizmeti yeniden baslatin^), sonra Database ekrani calisir.
) else (
  echo Kurulum tamamlanamadi; .env.local degistirilmedi. Yukaridaki iletiye bakin.
)
pause
exit /b %SONUC%
