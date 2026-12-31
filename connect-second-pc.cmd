@echo off
rem Double-click on the MAIN PC to connect your second PC: makes a JARVIS-Second-PC folder on the desktop to copy over.
rem "connect-second-pc.cmd --off" disconnects it, "--new" makes a new key.
setlocal
cd /d "%~dp0"
title JARVIS - connect the second PC
call "%~dp0scripts\windows\ensure-node.cmd" || goto :end
node scripts\second-pc.mjs %*
:end
echo.
pause
