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
if /i "%~1"=="e2e" (
  if not exist "%LOCALAPPDATA%\ms-playwright" (
    echo [MINI GT] Installing the test browser ^(Chromium, official Playwright download^)...
    call npx playwright install chromium
  )
  node scripts\run-tests.mjs --e2e
) else (
  node scripts\run-tests.mjs
)
set RESULT=%ERRORLEVEL%
echo.
echo [MINI GT] Results are saved in web\TestResults\
pause
exit /b %RESULT%
