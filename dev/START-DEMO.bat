@echo off
title SHM Billing - demo starter
cd /d "%~dp0.."
set "ROOT=%CD%"
echo.
echo   SHM Billing - starting the demo on this laptop...
echo.

rem 1. database (port 3307)
"C:\xampp\mysql\bin\mysql.exe" -h127.0.0.1 -P3307 -uroot -pdevroot -e "SELECT 1" >nul 2>&1
if errorlevel 1 (
  echo   - starting the database
  start "SHM database (keep open)" /min "C:\xampp\mysql\bin\mysqld.exe" "--defaults-file=%ROOT%\.dev\mariadb-data\my.ini" --bind-address=127.0.0.1 --console
  powershell -NoProfile -Command "Start-Sleep 6"
) else (
  echo   - database already running
)

rem 2. app server (http://127.0.0.1:8090): PHP API + the built web app (client\dist)
if not exist "%ROOT%\client\dist\index.html" (
  echo   - building the web app ^(first time only^)
  pushd "%ROOT%\client" && call npm install && call npm run build && popd
)
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8090/ -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  echo   - starting the app
  start "SHM app (keep open)" /min "C:\xampp\php\php.exe" -d extension=gd -d extension=zip -d extension=sodium -d upload_max_filesize=8M -d post_max_size=64M -d max_file_uploads=60 -S 127.0.0.1:8090 -t "%ROOT%\server" "%ROOT%\dev\router.php"
  powershell -NoProfile -Command "Start-Sleep 3"
) else (
  echo   - app already running
)

rem 3. check + open the browser
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8090/api/index.php?r=auth/me -TimeoutSec 5 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  echo.
  echo   Something did not start. Close this window and double-click dev\START-DEMO.bat again.
  pause
  exit /b 1
)
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --new-window --start-maximized http://127.0.0.1:8090/
) else (
  start "" http://127.0.0.1:8090/
)
echo.
echo   Ready:  http://127.0.0.1:8090
echo   Log in with the demo shop mobile number and password.
echo.
echo   Keep the two small "SHM ... (keep open)" windows open during the demo.
powershell -NoProfile -Command "Start-Sleep 8"
