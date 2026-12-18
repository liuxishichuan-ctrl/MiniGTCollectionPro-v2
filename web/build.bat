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
echo [MINI GT] Building for production ^(output: dist\^)...
call npm run build
if errorlevel 1 ( echo [MINI GT] Build failed. & pause & exit /b 1 )
echo.
echo [MINI GT] Build finished: dist\
echo [MINI GT] Preview the built app at http://localhost:4173/  ^(Ctrl+C to stop^)
call npm run preview
pause
