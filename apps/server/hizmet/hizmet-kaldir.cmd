@echo off
rem TT Persis: cift tiklayin. Yonetici izni ister, hizmet-kaldir.ps1 dosyasini calistirir. Terminal/PowerShell bilgisi gerekmez.
chcp 65001 >nul
setlocal
net session >nul 2>&1
if errorlevel 1 (
  echo Yonetici izni isteniyor...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0hizmet-kaldir.ps1" %*
echo.
pause
