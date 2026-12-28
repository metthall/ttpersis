@echo off
rem TT Persis sunucu guncelleme araci: bu dosyaya cift tiklayin. Yedek alir, son surumu indirir, sunucuyu yeniden baslatir.
rem Yonetici izni gerekiyorsa (otomatik baslatma gorevi var ya da sunucuyu baska hesap calistiriyor) araci kendisi yonetici olarak yeniden acar;
rem o pencere is bitince "bir tusa basin" diyerek acik kalir, sonuc (GUNCELLEME TAMAM / DURDU) okunabilir.
chcp 65001 >nul
setlocal
set "BETIK=%~dp0guncelle.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File "%BETIK%" %*
echo.
pause
