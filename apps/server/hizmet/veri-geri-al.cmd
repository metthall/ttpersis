@echo off
rem TT Persis: Programi veri-gecis.cmd oncesindeki ayara dondurur (veritabanlari silinmez). Yonetici izni gerekirse kendisi ister. (YALNIZ sunucu bilgisayarinda cift tiklayin.)
chcp 65001 >nul
setlocal
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. & pause & exit /b 1 )
pushd "%~dp0..\..\.."
node apps\server\scripts\veri-al.mjs geri-al %*
popd
echo.
pause
