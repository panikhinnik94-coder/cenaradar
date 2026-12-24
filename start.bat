@echo off
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul && (set "PY=py -3") || (set "PY=python")
%PY% --version >nul 2>nul || (echo Установите Python 3.10 или новее: https://www.python.org/downloads/ & pause & exit /b 1)
start "" http://localhost:8000/
%PY% -m radar serve
pause
