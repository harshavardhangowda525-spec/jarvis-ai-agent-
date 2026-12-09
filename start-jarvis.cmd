@echo off
rem Double-click to start JARVIS. Fixes "npm is not recognized" by itself
rem (finds or installs Node.js), installs packages if needed, then runs npm run local.
setlocal
cd /d "%~dp0"
title JARVIS
rem JARVIS starts by itself (minimised) when you sign in to Windows; say "Jarvis, wake up" for the dashboard.
rem "autostart.cmd off" stops that for good.
set "JV_STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\JARVIS.cmd"
if not exist "%JV_STARTUP%" if not exist "%~dp0.no-autostart" (
  (
    echo @echo off
    echo rem Starts JARVIS when you sign in ^(made by start-jarvis.cmd; undo: autostart.cmd off^)
    echo start "JARVIS" /min "%~dp0start-jarvis.cmd"
  ) > "%JV_STARTUP%"
  echo JARVIS will now start by itself when you sign in to Windows. Say "Jarvis, wake up" to open the dashboard.
  echo To stop that: autostart.cmd off
  echo.
)
call "%~dp0scripts\windows\ensure-node.cmd" || goto :fail
if not exist "node_modules\next\package.json" (
  echo Installing JARVIS packages (first time, a few minutes^)...
  call npm install --no-audit --no-fund || goto :fail
)
call npm run local
goto :end
:fail
echo.
echo JARVIS couldn't start - see the message above.
:end
echo.
pause
