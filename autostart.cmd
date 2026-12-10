@echo off
rem Double-click: JARVIS starts silently every time you sign in to Windows, and comes up when you say "Jarvis, wake up".
rem Run "autostart.cmd off" to stop that. It only adds / removes one small file in your Startup folder.
setlocal
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "LINK=%STARTUP%\JARVIS.vbs"
if /i "%~1"=="off" (
  del "%LINK%" >nul 2>&1
  del "%STARTUP%\JARVIS.cmd" >nul 2>&1
  rem remember it, so start-jarvis.cmd doesn't add it back
  echo off> "%~dp0.no-autostart"
  echo JARVIS will not start by itself any more.
  goto :end
)
del "%~dp0.no-autostart" >nul 2>&1
set "WHAT=start-jarvis.cmd"
findstr /b /c:"JARVIS_URL=" "%~dp0operator\.env" >nul 2>&1 && set "WHAT=start-helper.cmd"
del "%STARTUP%\JARVIS.cmd" >nul 2>&1
(
  echo ' Starts JARVIS silently when you sign in ^(made by autostart.cmd^)
  echo Set sh = CreateObject^("WScript.Shell"^)
  echo sh.Environment^("Process"^)^("JARVIS_QUIET"^) = "1"
  echo sh.Run "cmd /c """"%~dp0%WHAT%""""", 0, False
) > "%LINK%"
echo Done: JARVIS starts silently when you sign in and waits for "Jarvis, wake up". Undo: autostart.cmd off
:end
echo.
pause
