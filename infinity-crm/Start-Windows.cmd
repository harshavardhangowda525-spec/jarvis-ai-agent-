@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 and reopen this file. & pause & exit /b 1)
if not exist node_modules call npm ci
if not exist .env.local call npm run setup
if not exist .next\BUILD_ID call npm run build
if not exist .next\BUILD_ID (pause & exit /b 1)
echo Copy LOCAL_PASSWORD from the file that opens. Keep this file private.
start notepad .env.local
call npm run local
pause
