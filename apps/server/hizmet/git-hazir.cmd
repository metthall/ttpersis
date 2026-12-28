@echo off
rem TT Persis ortak yardimci (db-gonder.cmd, db-al.cmd cagirir): guncellemeden once yerel degisikligi denetler.
rem npm install, package-lock.json icindeki "peer": true satirlarini siler; BU TEK degisiklikse kendisi geri alinir (kok package-lock.json'daki degisiklikler zaten uzaktaki surumle yeniden yazilir).
rem Baska dosya degismisse dosya adlarini gosterip DURUR (errorlevel 1). Calisma klasoru depo koku olmali.
rem Not: git ciktisi LF ile biter; findstr'in satir sonu ($, /e) ve /r desenleri bunda eslesmez. Bu yuzden sabit metin " package-lock.json" aranir (kokteki dosya satirda bosluktan sonra gelir) ve for /f yerine gecici dosya kullanilir.
setlocal
set "GH=%TEMP%\hrs-git-hazir-%RANDOM%.txt"
git status --porcelain --untracked-files=no | findstr /v /c:" package-lock.json" > "%GH%"
set "BASKA="
for %%A in ("%GH%") do if %%~zA gtr 0 set "BASKA=1"
if defined BASKA (
  echo Yerel degisiklik var; guncelleme yapilamadi. Degisen dosyalar:
  type "%GH%"
  echo Degisiklikleri kaydedin ya da atin.
  del "%GH%" 2>nul
  exit /b 1
)
del "%GH%" 2>nul
git status --porcelain --untracked-files=no | findstr /c:" package-lock.json" >nul
if not errorlevel 1 (
  echo package-lock.json yerelde degismis ^(npm install kaynakli^); eski haline aliniyor.
  git checkout -- package-lock.json
  if errorlevel 1 ( echo package-lock.json geri alinamadi. & exit /b 1 )
)
exit /b 0