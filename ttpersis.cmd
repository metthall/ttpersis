@echo off
rem TT Persis yonetim menusu. Tum is ops\ttpersis.ps1 icindedir; bu dosya yalnizca onu baslatir.
rem Menu icin cift tiklayin. Komut satirindan: ttpersis durum | log | ayar | ozel [ad] | yardim
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ops\ttpersis.ps1" %*
set "KOD=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %KOD%
