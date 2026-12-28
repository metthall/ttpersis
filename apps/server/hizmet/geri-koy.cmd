@echo off
rem TT Persis: cift tiklayin (SIRKETTEKI sunucu bilgisayarinda). Evde calisilan veri paketini guvenle sirkete geri koyar.
rem Sirkette veri degismisse DURUR. Sunucuyu durdurmak icin Yonetici izni ister.
chcp 65001 >nul
setlocal
net session >nul 2>&1
if errorlevel 1 (
  echo Yonetici izni isteniyor...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "%~dp0..\..\.."
node apps\server\scripts\geri-koy.mjs %*
echo.
pause
