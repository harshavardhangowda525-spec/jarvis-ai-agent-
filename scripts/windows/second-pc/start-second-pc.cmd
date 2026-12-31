@echo off
rem Double-click on the SECOND PC. It copies itself to this PC, then runs hidden and starts by itself when you sign in.
rem No orb, no microphone: it only does what you order through the main PC. Undo: stop-second-pc.cmd
setlocal
title JARVIS - second PC
set "HOMEDIR=%LOCALAPPDATA%\JARVIS-Second-PC"
if /i "%~dp0"=="%HOMEDIR%\" goto :installed
echo Copying JARVIS to this PC...
robocopy "%~dp0." "%HOMEDIR%" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 (echo The copy didn't work. & goto :end)
:installed
cd /d "%HOMEDIR%"
call "%HOMEDIR%\scripts\windows\ensure-node.cmd" || goto :end
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'second[\\/]pc\.mjs' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo Looking for JARVIS on the main PC...
node operator\src\second\pc.mjs --check
if errorlevel 1 (
  echo It will keep trying by itself. Check that JARVIS is running on the main PC and both PCs are on the same Wi-Fi.
)
set "LINK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\JARVIS second PC.vbs"
(
  echo ' Runs JARVIS's second PC helper hidden ^(undo: stop-second-pc.cmd^)
  echo Set sh = CreateObject^("WScript.Shell"^)
  echo sh.CurrentDirectory = "%HOMEDIR%"
  echo sh.Run "cmd /c node operator\src\second\pc.mjs > second-pc.log 2>&1", 0, False
) > "%LINK%"
wscript "%LINK%"
echo.
echo This PC now takes orders from your main PC. Nothing will show on this screen; you can close this window.
:end
echo.
pause
