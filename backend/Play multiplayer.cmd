@echo off
setlocal
cd /d "%~dp0.."
echo Nations Reforged - local multiplayer
echo Keep this window open while playing. Press Ctrl+C to stop.
echo Use a second browser window on this computer to try the invite link.
if not exist "node_modules\.bin\vite.cmd" (
  echo Run npm ci in the project folder first.
  pause
  exit /b 1
)
call npm run dev -- --host 127.0.0.1 --port 5187 --open "/?multiplayer=1"
if errorlevel 1 pause
