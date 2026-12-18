@echo off
setlocal
chcp 65001 > nul
cd /d "%~dp0"
where node > nul 2> nul
if errorlevel 1 (
  echo [MINI GT] Node.js is not installed.
  echo Install Node.js LTS ^(22.12 or later^) and open a new Command Prompt:
  echo   winget install --id OpenJS.NodeJS.LTS -e --source winget
  echo Or download it from https://nodejs.org/
  pause
  exit /b 2
)
node scripts\check-env.mjs
if errorlevel 1 ( pause & exit /b 2 )
if not exist node_modules (
  echo [MINI GT] Installing packages ^(first time only^)...
  call npm ci
  if errorlevel 1 ( echo [MINI GT] npm ci failed. & pause & exit /b 1 )
)
echo.
echo [MINI GT] Starting the app. Your browser will open http://localhost:5173/
echo [MINI GT] To use it on your iPhone on the same Wi-Fi, open the "Network" address shown below.
echo [MINI GT] Press Ctrl+C to stop.
echo.
call npm run dev -- --open
pause
