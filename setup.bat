@echo off
title BroadcastHub Setup
echo.
echo ==========================================
echo   BroadcastHub - Setup Script
echo ==========================================
echo.

REM Check if Node.js is installed
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js from https://nodejs.org/
    echo Then restart this script.
    pause
    exit /b 1
)

echo [OK] Node.js found: 
node --version

REM Check if npm is installed
npm --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] npm not found.
    pause
    exit /b 1
)

echo.
echo Installing backend dependencies...
cd backend
call npm install
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Backend install failed.
    pause
    exit /b 1
)
echo [OK] Backend dependencies installed.

echo.
echo Installing frontend dependencies...
cd ..\frontend
call npm install
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Frontend install failed.
    pause
    exit /b 1
)
echo [OK] Frontend dependencies installed.

cd ..
echo.
echo ==========================================
echo   Setup Complete!
echo ==========================================
echo.
echo Next steps:
echo 1. Configure your MySQL database:
echo    - Create database: broadcast_system
echo    - Run: database\schema.sql
echo.
echo 2. Update backend\.env with your DB credentials
echo.
echo 3. Start the application:
echo    - Run start.bat
echo.
pause
