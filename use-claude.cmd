@echo off
rem Make Claude (on this PC, your Claude plan) JARVIS's first brain for every agent; Groq and Gemini stay as the backup.
cd /d "%~dp0"
node scripts\set-brain.mjs claude
pause
