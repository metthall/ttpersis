@echo off
rem TT Persis: masaustu surumunun bordro.db dosyasini YENI bir PostgreSQL veritabanina tasir (YALNIZ sunucu bilgisayarinda cift tiklayin).
rem Dosyayi pencereye surukleyip birakabilirsiniz. Kaynak dosya ve mevcut veritabanlari degismez; once DENEME, sonra E/H sorulur.
rem Sonraki adimlar (cift tiklayin): veri-gecis.cmd = programi yeni veritabanina baglar; veri-geri-al.cmd = eski ayara doner.
chcp 65001 >nul
setlocal
where node >nul 2>&1
if errorlevel 1 ( echo Node.js bulunamadi. & pause & exit /b 1 )
pushd "%~dp0..\..\.."
node apps\server\scripts\veri-al.mjs %*
popd
echo.
pause
