@echo off
rem Double-click to start JARVIS. Fixes "npm is not recognized" by itself
rem (finds or installs Node.js), installs packages if needed, then runs npm run local.
setlocal
cd /d "%~dp0"
title JARVIS
rem At sign-in JARVIS starts silently (no window, no orb) and waits for "Jarvis, wake up".
rem "autostart.cmd off" stops that for good.
set "JV_STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
rem the old sign-in starter showed a window and the orb straight away: replace it with the silent one
if exist "%JV_STARTUP_DIR%\JARVIS.cmd" del "%JV_STARTUP_DIR%\JARVIS.cmd" >nul 2>&1
if not exist "%JV_STARTUP_DIR%\JARVIS.vbs" if not exist "%~dp0.no-autostart" (
  (
    echo ' Starts JARVIS silently when you sign in ^(made by start-jarvis.cmd; undo: autostart.cmd off^)
    echo Set sh = CreateObject^("WScript.Shell"^)
    echo sh.Environment^("Process"^)^("JARVIS_QUIET"^) = "1"
    echo sh.Run "cmd /c """"%~dp0start-jarvis.cmd""""", 0, False
  ) > "%JV_STARTUP_DIR%\JARVIS.vbs"
  echo From now on JARVIS waits quietly after you sign in. Say "Jarvis, wake up" to bring it up.
  echo To stop that: autostart.cmd off
  echo.
)
call "%~dp0scripts\windows\ensure-node.cmd" || goto :fail
if not exist "node_modules\next\package.json" (
  echo Installing JARVIS packages (first time, a few minutes^)...
  call npm install --no-audit --no-fund || goto :fail
)
if "%JARVIS_QUIET%"=="1" (
  call npm run local -- --no-open
  exit /b
)
call npm run local
goto :end
:fail
echo.
echo JARVIS couldn't start - see the message above.
:end
echo.
pause
