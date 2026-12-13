@echo off
rem Double-click to get the latest JARVIS: stops the running JARVIS (incl. the hidden one from sign-in and the orb),
rem updates, and starts it again so the new orb and everything else are live.
setlocal
cd /d "%~dp0"
title JARVIS update
echo Stopping the running JARVIS (orb, WhatsApp window, servers)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$root=(Resolve-Path '.').Path; Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'local\.mjs|run\.mjs|operator|bridge\.mjs|next\\dist|next/dist') -or ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($root)) -or ($_.CommandLine -and $_.CommandLine -match 'wa-data|speaker-data') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 2 /nobreak >nul
rem package-lock.json changes by itself when packages install on this PC - never let that block an update
git checkout -- package-lock.json 2>nul
git pull origin claude/jarvis-ai-agent-1h0a1c || goto :fail
echo.
echo JARVIS is up to date - starting it now...
start "" "%~dp0start-jarvis.cmd"
goto :end
:fail
echo.
echo The update didn't work - see the message above.
:end
echo.
pause
