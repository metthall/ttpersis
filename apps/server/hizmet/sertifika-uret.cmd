@echo off
rem TT Persis: sirket ici HTTPS sertifikasi uretir (server PC'de cift tiklayin). Ek secenekler: --ad sunucum.sirket.local --ip 192.168.1.50 --port 8443
chcp 65001 >nul
setlocal
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. Node.js kurulu olmali. & pause & exit /b 1 )
node "%~dp0..\scripts\sertifika-uret.mjs" %*
echo.
pause
