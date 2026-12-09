@echo off
rem Double-click: JARVIS (and its corner orb) starts by itself every time you sign in to Windows.
rem Run "autostart.cmd off" to stop that. It only adds / removes one small file in your Startup folder.
setlocal
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "LINK=%STARTUP%\JARVIS.cmd"
if /i "%~1"=="off" (
  del "%LINK%" >nul 2>&1
  rem remember it, so start-jarvis.cmd doesn't add it back
  echo off> "%~dp0.no-autostart"
  echo JARVIS will not start by itself any more.
  goto :end
)
del "%~dp0.no-autostart" >nul 2>&1
set "WHAT=start-jarvis.cmd"
findstr /b /c:"JARVIS_URL=" "%~dp0operator\.env" >nul 2>&1 && set "WHAT=start-helper.cmd"
(
  echo @echo off
  echo rem Starts JARVIS when you sign in ^(made by autostart.cmd^)
  echo start "JARVIS" /min "%~dp0%WHAT%"
) > "%LINK%"
echo Done: JARVIS starts by itself when you sign in (%WHAT%, minimised).
echo The orb appears at the bottom-right a few seconds later. Undo: autostart.cmd off
:end
echo.
pause
