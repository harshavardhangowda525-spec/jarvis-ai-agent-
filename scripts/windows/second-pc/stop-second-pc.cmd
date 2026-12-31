@echo off
rem Stops JARVIS on the SECOND PC and stops it starting by itself. Double-click start-second-pc.cmd to turn it back on.
setlocal
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\JARVIS second PC.vbs" >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'second[\\/]pc\.mjs' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo JARVIS is off on this PC.
echo.
pause
