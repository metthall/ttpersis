@echo off
rem TT Persis (EVDE): cift tiklayin. Programi yalnizca evdeki kopya veritabaniyla (hrstudio_ev) baslatir, tarayiciyi acar.
rem .env.local degismez; sirket ve gelistirme veritabanlarina dokunulmaz.
chcp 65001 >nul
setlocal
cd /d "%~dp0..\..\.."
node apps\server\scripts\evde-baslat.mjs %*
echo.
pause
