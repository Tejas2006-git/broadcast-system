@echo off
title Smart Campus Digital Signage and Broadcast Management System
echo.
echo ===================================================================
echo   Smart Campus Digital Signage and Broadcast Management System
echo ===================================================================
echo.

REM Check if MySQL is running on port 3306
netstat -ano | findstr ":3306 " | findstr "LISTENING" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [INFO] MySQL is not detected on port 3306.
    if exist "C:\xampp\mysql_start.bat" (
        echo [INFO] Automatically launching XAMPP MySQL...
        start "XAMPP MySQL" cmd /c "call C:\xampp\mysql_start.bat"
        timeout /t 4 /nobreak >nul
    ) else (
        echo [WARNING] Please make sure XAMPP MySQL is running!
    )
) else (
    echo [OK] MySQL is listening on port 3306.
)

REM Check if port 5000 is already occupied before starting Backend
netstat -ano | findstr ":5000 " | findstr "LISTENING" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [INFO] Port 5000 is already occupied. Checking if it is BroadcastHub Backend...
    powershell -Command "try { $r = Invoke-RestMethod http://127.0.0.1:5000/api/health -TimeoutSec 2; if ($r.service -eq 'broadcast-system-backend') { Write-Host '[OK] BroadcastHub Backend is already running on port 5000.' } else { Write-Host '[WARNING] Another app is occupying port 5000!' } } catch { Write-Host '[WARNING] Another process is occupying port 5000! Run: netstat -ano | findstr :5000' }"
) else (
    echo Starting Backend Server on port 5000...
    start "BroadcastHub Backend" cmd /k "cd /d %~dp0backend && node server.js"
    timeout /t 3 /nobreak >nul
)

REM Check if port 5173 is already occupied before starting Frontend
netstat -ano | findstr ":5173 " | findstr "LISTENING" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Frontend is already running on port 5173.
) else (
    echo Starting Frontend on port 5173...
    start "BroadcastHub Frontend" cmd /k "cd /d %~dp0frontend && npm run dev -- --host"
    timeout /t 3 /nobreak >nul
)

echo.
echo ===================================================================
echo   System is up and running!
echo ===================================================================
echo.
echo   Admin Dashboard: http://localhost:5173
echo   Default Login:   admin / admin123
echo   API Server:      http://localhost:5000/api
echo   Health Check:    http://localhost:5000/api/health
echo.
echo   Sample Display URLs (11 Registered TVs):
echo   http://localhost:5173/display/LED01
echo   http://localhost:5173/display/LED02
echo   ... through /display/LED11
echo.
echo   Opening Admin Dashboard in browser...
start http://localhost:5173
