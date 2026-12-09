@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title BroadcastHub - One-Click Launcher

echo.
echo ===========================================================================
echo   Smart Campus Digital Signage ^& Centralized Broadcast Management System
echo   One-Click Application Startup
echo ===========================================================================
echo.

REM ---------------------------------------------------------------------------
REM 1. Check required dependencies (Node.js, npm, .env, node_modules)
REM ---------------------------------------------------------------------------
echo [1/5] Checking dependencies...
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo         Download Node.js v18+ from https://nodejs.org/ and restart.
    pause
    exit /b 1
)
where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm was not found in PATH. Please reinstall Node.js.
    pause
    exit /b 1
)
for /f "delims=" %%v in ('node --version') do set NODE_VER=%%v
echo [OK] Node.js detected: %NODE_VER%

if exist "%~dp0backend\.env" goto :env_ready
if not exist "%~dp0backend\.env.example" (
    echo [ERROR] Neither backend\.env nor backend\.env.example was found.
    pause
    exit /b 1
)
copy /Y "%~dp0backend\.env.example" "%~dp0backend\.env" >nul
echo [OK] Created backend\.env from backend\.env.example

:env_ready
echo [OK] backend\.env found

node -e "const fs=require('fs'),p=require('./backend/package.json');const deps=Object.keys({...p.dependencies,...p.devDependencies});process.exit(deps.every(d=>fs.existsSync('./backend/node_modules/'+d+'/package.json'))?0:1)" >nul 2>&1
if not errorlevel 1 goto :backend_deps_ok
echo [INFO] Installing or updating backend dependencies...
pushd "%~dp0backend"
call npm install
if errorlevel 1 (
    popd
    echo [ERROR] Failed to install backend dependencies.
    pause
    exit /b 1
)
popd

:backend_deps_ok
echo [OK] Backend dependencies ready

node -e "const fs=require('fs'),p=require('./frontend/package.json');const deps=Object.keys({...p.dependencies,...p.devDependencies});process.exit(deps.every(d=>fs.existsSync('./frontend/node_modules/'+d+'/package.json'))?0:1)" >nul 2>&1
if not errorlevel 1 goto :frontend_deps_ok
echo [INFO] Installing or updating frontend dependencies...
pushd "%~dp0frontend"
call npm install
if errorlevel 1 (
    popd
    echo [ERROR] Failed to install frontend dependencies.
    pause
    exit /b 1
)
popd

:frontend_deps_ok
echo [OK] Frontend dependencies ready

REM ---------------------------------------------------------------------------
REM 2. Check & start XAMPP MySQL/MariaDB on port 3306
REM ---------------------------------------------------------------------------
echo.
echo [2/5] Checking MySQL database service on port 3306...

sc query MySQL80 2>nul | findstr /I "RUNNING" >nul
if errorlevel 1 goto :check_port_3306

echo [WARN] Windows service MySQL80 is running on port 3306 instead of XAMPP MySQL.
echo [INFO] Attempting to stop MySQL80 service cleanly...
net stop MySQL80 >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Cannot stop MySQL80 without Windows Administrator permission.
    echo         Right-click START_APPLICATION.bat and select Run as administrator,
    echo         OR stop MySQL80 in Windows Services so XAMPP MySQL can use port 3306.
    pause
    exit /b 1
)
echo [OK] Stopped conflicting MySQL80 service.
ping -n 3 127.0.0.1 >nul

:check_port_3306
netstat -ano | findstr ":3306 " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo [OK] MySQL is already running on port 3306
    goto :verify_db
)

if exist "C:\xampp\mysql\bin\mysqld.exe" (
    echo [INFO] Starting XAMPP MySQL/MariaDB...
    echo started> "%~dp0.run_mysql.marker"
    start "BroadcastHub XAMPP MySQL" /MIN cmd /c "C:\xampp\mysql\bin\mysqld.exe --defaults-file=C:\xampp\mysql\bin\my.ini --standalone"
    goto :wait_mysql
)

if exist "C:\xampp\mysql_start.bat" (
    echo [INFO] Starting XAMPP MySQL via mysql_start.bat...
    echo started> "%~dp0.run_mysql.marker"
    start "BroadcastHub XAMPP MySQL" /MIN cmd /c "call C:\xampp\mysql_start.bat"
    goto :wait_mysql
)

echo [ERROR] MySQL is not running on port 3306 and XAMPP MySQL was not found at C:\xampp\mysql.
echo         Please install or start MySQL on port 3306 and try again.
pause
exit /b 1

:wait_mysql
powershell -NoProfile -Command "$ok=$false; for($i=0; $i -lt 15; $i++){ try { $c = New-Object System.Net.Sockets.TcpClient('127.0.0.1', 3306); $c.Close(); $ok=$true; break } catch { Start-Sleep -Seconds 1 } }; if(-not $ok){ exit 1 }"
if errorlevel 1 (
    del /Q "%~dp0.run_mysql.marker" 2>nul
    echo [ERROR] XAMPP MySQL did not start on port 3306 within 15 seconds.
    echo         Check C:\xampp\mysql\data\mysql_error.log for details.
    pause
    exit /b 1
)
echo [OK] XAMPP MySQL started on port 3306

REM ---------------------------------------------------------------------------
REM 3. Verify backend database connectivity
REM ---------------------------------------------------------------------------
:verify_db
echo.
echo [3/5] Verifying MySQL database connection...
node -e "require('./backend/db.js').testConnection().then(r => process.exit(r.connected ? 0 : 1)).catch(() => process.exit(1))"
if errorlevel 1 (
    echo.
    echo [ERROR] Backend could not connect to the MySQL database.
    echo         Check backend\.env DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME.
    echo         For default XAMPP, DB_USER=root and DB_PASSWORD should be blank.
    pause
    exit /b 1
)

REM ---------------------------------------------------------------------------
REM 4. Start Backend server on port 5000 (avoid duplicates)
REM ---------------------------------------------------------------------------
echo.
echo [4/5] Starting Backend server on port 5000...
netstat -ano | findstr ":5000 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 goto :launch_backend

powershell -NoProfile -Command "try { $r = Invoke-RestMethod http://127.0.0.1:5000/api/health -TimeoutSec 3; if($r.service -eq 'broadcast-system-backend'){ exit 0 } else { exit 2 } } catch { exit 2 }"
if errorlevel 1 (
    echo [ERROR] Port 5000 is occupied by a different application.
    echo         Free port 5000 first using: netstat -ano ^| findstr :5000
    pause
    exit /b 1
)
echo [OK] BroadcastHub Backend is already running on port 5000 - skipping duplicate
goto :start_frontend

:launch_backend
start "BroadcastHub Backend" /MIN cmd /k cd /d "%~dp0backend" ^&^& node server.js
powershell -NoProfile -Command "$ok=$false; for($i=0; $i -lt 15; $i++){ try { $r = Invoke-RestMethod http://127.0.0.1:5000/api/health -TimeoutSec 2; if($r.success){ $ok=$true; break } } catch {}; Start-Sleep -Seconds 1 }; if(-not $ok){ exit 1 }"
if errorlevel 1 (
    echo [ERROR] Backend did not pass health check at http://127.0.0.1:5000/api/health.
    echo         Check the BroadcastHub Backend console window for details.
    pause
    exit /b 1
)
echo [OK] Backend started and healthy at http://localhost:5000/api/health

REM ---------------------------------------------------------------------------
REM 5. Start Frontend server on port 5173 (avoid duplicates) & open browser
REM ---------------------------------------------------------------------------
:start_frontend
echo.
echo [5/5] Starting Frontend server on port 5173...
netstat -ano | findstr ":5173 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 goto :launch_frontend

echo [OK] BroadcastHub Frontend is already running on port 5173 - skipping duplicate
goto :ready_done

:launch_frontend
start "BroadcastHub Frontend" /MIN cmd /k cd /d "%~dp0frontend" ^&^& npm run dev -- --host
powershell -NoProfile -Command "$ok=$false; for($i=0; $i -lt 15; $i++){ try { $r = Invoke-WebRequest http://127.0.0.1:5173 -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){ $ok=$true; break } } catch {}; Start-Sleep -Seconds 1 }; if(-not $ok){ exit 1 }"
if errorlevel 1 (
    echo [ERROR] Frontend did not respond on http://localhost:5173 within 15 seconds.
    echo         Check the BroadcastHub Frontend console window for details.
    pause
    exit /b 1
)
echo [OK] Frontend running at http://localhost:5173

:ready_done
echo.
echo ===========================================================================
echo   BroadcastHub is ready!
echo ===========================================================================
echo   Admin Dashboard : http://localhost:5173
echo   Default Login   : admin / admin123
echo   Backend Health  : http://localhost:5000/api/health
echo   LED Displays    : http://localhost:5173/display/LED01 ... /display/LED11
echo   To stop cleanly : Run STOP_APPLICATION.bat
echo ===========================================================================
echo.
if /I "%~1" NEQ "--no-browser" (
    echo Opening Admin Dashboard in your browser...
    start "" "http://localhost:5173"
)
ping -n 3 127.0.0.1 >nul
endlocal
