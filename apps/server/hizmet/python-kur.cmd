@echo off
rem TT Persis: Excel / PDF / PDKS icin Python yardimci programini kurar (YALNIZ sunucu bilgisayarinda cift tiklayin; bir kez, internet gerekir).
rem uv ve Python depo icindeki .araclar klasorune kurulur; sistemde baska bir sey degismez.
chcp 65001 >nul
setlocal
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. nodejs.org adresinden LTS surumunu kurun. & pause & exit /b 1 )
pushd "%~dp0..\..\.."
node apps\server\scripts\python-kur.mjs
popd
echo.
pause
