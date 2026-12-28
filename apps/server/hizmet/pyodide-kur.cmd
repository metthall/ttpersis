@echo off
rem TT Persis: tarayicida Python (Pyodide) dosyalarini RESMI dagitimdan BIR KEZ indirir (YALNIZ sunucu bilgisayarinda cift tiklayin).
rem Internet yalniz bu adimda gerekir (~100 MB). Dosyalar apps\server\pyodide klasorune konur (git'e girmez); sistemde baska bir sey kurulmaz.
rem Calisirken sunucu dis aga cikmaz; betik yalnizca kullanicinin tarayicisinda, agsiz ve sure sinirli calisir.
chcp 65001 >nul
setlocal
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. & pause & exit /b 1 )
pushd "%~dp0..\..\.."
call npm run pyodide-kur -w @bordro/server
set "SONUC=%ERRORLEVEL%"
popd
echo.
if "%SONUC%"=="0" ( echo Bitti. Tarayicida sayfayi yenileyin; Python betikleri calisir. ) else ( echo Indirme tamamlanamadi. Yukaridaki iletiye bakin. )
pause
