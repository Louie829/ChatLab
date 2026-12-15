@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\faye-websocket\package.json" (
  call npm install --ignore-scripts
  if errorlevel 1 exit /b 1
)
node server.cjs --open
if errorlevel 1 pause
