@echo off
rem TT Persis sunucusunu baslatan sarmalayici (Gorev Zamanlayici SYSTEM hesabiyla acilista calistirir). Elle cift tiklanmaz.
rem Arguman 1: node.exe klasoru. Cikti kayit\sunucu.log dosyasina yazilir (parola/belirtec sunucu tarafindan zaten yazilmaz).
setlocal
if not "%~1"=="" set "PATH=%~1;%PATH%"
pushd "%~dp0..\..\.." || exit /b 1
if not exist kayit mkdir kayit
rem Gunluk dondurma: 10 MB ustu ise sunucu.log -> sunucu.1.log (5 dosya tutulur)
if exist kayit\sunucu.log for %%F in (kayit\sunucu.log) do if %%~zF GTR 10485760 call :dondur
echo [%date% %time%] sunucu baslatiliyor >> kayit\sunucu.log
node apps\server\scripts\pg-bekle.mjs >> kayit\sunucu.log 2>&1
call npm.cmd run start -w @bordro/server >> kayit\sunucu.log 2>&1
set "KOD=%errorlevel%"
echo [%date% %time%] sunucu kapandi (kod %KOD%) >> kayit\sunucu.log
popd
exit /b %KOD%

:dondur
del /q kayit\sunucu.5.log 2>nul
if exist kayit\sunucu.4.log move /y kayit\sunucu.4.log kayit\sunucu.5.log >nul
if exist kayit\sunucu.3.log move /y kayit\sunucu.3.log kayit\sunucu.4.log >nul
if exist kayit\sunucu.2.log move /y kayit\sunucu.2.log kayit\sunucu.3.log >nul
if exist kayit\sunucu.1.log move /y kayit\sunucu.1.log kayit\sunucu.2.log >nul
move /y kayit\sunucu.log kayit\sunucu.1.log >nul
exit /b 0
