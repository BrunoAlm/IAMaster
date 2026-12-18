@echo off
setlocal
cd /d "%~dp0"
call npm run guided
if errorlevel 1 pause
