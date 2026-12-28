@echo off
rem TT Persis (EVDE): cift tiklayin. Once kendini guncel surume getirir (git, main), sonra veritabanini Google Drive klasorune tek dosya olarak yazar (varsa uzerine yazar).
rem Sirkette db-al.cmd bu dosyayi mevcut veritabaninin yerine koyar. Klasor yolu ve veritabani adi ilk calismada sorulur. Dosya sifrelenmez.
chcp 65001 >nul
setlocal
if /i not "%~1"=="--guncel" (
  call :guncelle
  if errorlevel 1 ( echo. & pause & exit /b 1 )
  rem Guncellenen betigi tazeden calistir (calisan .cmd degisirse cmd sasirir)
  call "%~f0" --guncel %*
  exit /b
)
set "HIZMET=%~dp0"
shift
cd /d "%HIZMET%..\..\.."
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. & pause & exit /b 1 )
node apps\server\scripts\db-tasi.mjs gonder %1 %2 %3 %4
echo.
pause
exit /b

:guncelle
cd /d "%~dp0..\..\.."
where git >nul 2>&1
if errorlevel 1 ( echo git bulunamadi; guncelleme yapilamadi. & exit /b 1 )
for /f "delims=" %%b in ('git rev-parse --abbrev-ref HEAD') do set "DAL=%%b"
if /i not "%DAL%"=="main" if /i not "%DAL%"=="claude/server" ( echo Klasor "%DAL%" dalinda; bu arac main dalinda calisir. Once: git switch main & exit /b 1 )
call "%~dp0git-hazir.cmd"
if errorlevel 1 exit /b 1
echo %DAL% dalindan guncelleniyor...
git pull --ff-only origin %DAL%
if errorlevel 1 ( echo Guncelleme basarisiz. & exit /b 1 )
exit /b 0
