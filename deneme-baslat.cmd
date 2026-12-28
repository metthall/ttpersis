@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
node apps\server\scripts\yerel-deneme.mjs baslat
if errorlevel 1 pause
