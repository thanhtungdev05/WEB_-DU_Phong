@echo off
chcp 65001 >nul
title Server AX3000S (FPT Mesh Router AX3000S)
cd /d "%~dp0"
echo ===================================================
echo   GIA LAP FPT MESH ROUTER AX3000S (V2.0.4)
echo   URL: http://127.0.0.1:8099/
echo   Tai khoan: admin / admin123  (hoac admin / admin)
echo ===================================================
python src\server.py 8099
pause
