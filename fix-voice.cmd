@echo off
rem Double-click: installs Windows' English (US) speech recognizer so the orb hears "Jarvis" hands-free, all the time.
rem It asks for admin once (Windows needs it to add a speech pack). Your display language does not change.
net session >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs" & exit /b)
title JARVIS voice fix
echo Installing Windows English (US) speech recognition... (a few minutes, needs internet)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Add-WindowsCapability -Online -Name 'Language.Basic~~~en-US~0.0.1.0' | Out-Null; Add-WindowsCapability -Online -Name 'Language.Speech~~~en-US~0.0.1.0' | Out-Null; Add-Type -AssemblyName System.Speech; $r = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers(); if ($r.Count) { $r | %% { 'Ready: ' + $_.Description } } else { 'Not there yet - restart the laptop, then run this again.' }"
echo.
echo Done. Close JARVIS and start it again (start-jarvis.cmd) - say "Jarvis" any time.
pause
