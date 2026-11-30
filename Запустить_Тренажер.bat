@echo off
chcp 65001 > nul
title Китайский язык — Письменная часть КР (Диктант + Диалоги)
cd /d "%~dp0"
where python >nul 2>&1
if %ERRORLEVEL% equ 0 (
    echo Запуск локального сервера на порту 8090...
    start "" python -m http.server 8090
    timeout /t 1 /nobreak > nul
    start "" http://localhost:8090
) else (
    start "" "%~dp0index.html"
)
