@echo off
rem TT Persis guvenlik duvari kuralini kaldirir (yonetici izni ister).
chcp 65001 >nul
setlocal
set "PORT=%~1"
if "%PORT%"=="" set "PORT=8443"
net session >nul 2>&1
if errorlevel 1 (
  echo Yonetici izni gerekiyor. Sag tiklayip "Yonetici olarak calistir" secin.
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="HR Studio (%PORT%)" >nul 2>&1
netsh advfirewall firewall delete rule name="TT Persis (%PORT%)"
pause
