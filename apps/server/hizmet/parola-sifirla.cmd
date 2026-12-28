@echo off
rem TT Persis: unutulan kullanici parolasini sifirlar (YALNIZ sunucu bilgisayarinda cift tiklayin). Varsayilan kullanici: yonetici.
rem Baska kullanici icin: komut satirindan  parola-sifirla.cmd kullanici_adi
chcp 65001 >nul
setlocal
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. & pause & exit /b 1 )
set "KULLANICI=%~1"
if "%KULLANICI%"=="" set "KULLANICI=yonetici"
pushd "%~dp0..\..\.."
call npm run parola-sifirla -w @bordro/server -- %KULLANICI%
popd
echo.
pause
