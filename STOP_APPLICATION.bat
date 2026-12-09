@echo off
setlocal
cd /d "%~dp0"
title BroadcastHub - Stop Application

echo.
echo ===========================================================================
echo   Stopping Smart Campus Digital Signage ^& Broadcast Management System
echo ===========================================================================
echo.

REM Safely stop ONLY Node/Vite/CMD processes belonging to this project folder
powershell -NoProfile -Command "$proj = '%~dp0'.TrimEnd('\').ToLower(); $procs = Get-CimInstance Win32_Process | Where-Object { ($_.Name -match '^(node|cmd)\.exe$') -and $_.CommandLine -and ($_.CommandLine.ToLower().Contains($proj) -or $_.CommandLine.ToLower().Contains('broadcast-system') -or $_.CommandLine -match 'BroadcastHub (Backend|Frontend)') -and ($_.CommandLine -notmatch 'STOP_APPLICATION\.bat') }; if ($procs.Count -eq 0) { Write-Host '[INFO] No running BroadcastHub frontend/backend processes found.' } else { foreach ($p in $procs) { Write-Host ('[STOP] Stopping PID ' + $p.ProcessId + ' (' + $p.Name + ')'); Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }"

REM Close minimized BroadcastHub cmd windows by exact window title if any remain
taskkill /FI "WINDOWTITLE eq BroadcastHub Backend*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq BroadcastHub Frontend*" /T /F >nul 2>&1

REM Gracefully shut down XAMPP MySQL ONLY if START_APPLICATION.bat started it
if exist "%~dp0.run_mysql.marker" (
    if exist "C:\xampp\mysql\bin\mysqladmin.exe" (
        echo [INFO] Shutting down XAMPP MySQL cleanly...
        "C:\xampp\mysql\bin\mysqladmin.exe" -u root shutdown >nul 2>&1
        ping -n 3 127.0.0.1 >nul
    )
    taskkill /FI "WINDOWTITLE eq BroadcastHub XAMPP MySQL*" /T /F >nul 2>&1
    del /Q "%~dp0.run_mysql.marker" 2>nul
    echo [OK] XAMPP MySQL stopped cleanly.
) else (
    echo [INFO] XAMPP MySQL was not launched by START_APPLICATION.bat; leaving it running.
)

echo.
echo [DONE] BroadcastHub application processes have been stopped safely.
ping -n 2 127.0.0.1 >nul
endlocal
