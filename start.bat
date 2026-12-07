@echo off
cd /d "%~dp0"
:loop
node server.js
if %errorlevel%==42 (
  echo Uppdaterad, startar om...
  goto loop
)
pause
