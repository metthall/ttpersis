@echo off
rem TT Persis: cift tiklayin. Evde calismak icin veri paketi hazirlar (sirkette) ya da paketi evde acar. Adim adim sorar.
chcp 65001 >nul
setlocal
cd /d "%~dp0..\..\.."
node apps\server\scripts\eve-al.mjs %*
echo.
pause
