@echo off
rem Цены магазинов, которые не отвечают серверам GitHub (Sulpak и Alser)
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul && (set "PY=py -3") || (set "PY=python")
git pull --rebase || (pause & exit /b 1)
%PY% -m radar collect --home --source home
git add data/radar.db
git commit -m "Цены с домашнего компьютера"
git push
pause
