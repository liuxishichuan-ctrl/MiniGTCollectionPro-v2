@echo off
rem MINI GT Collection Pro - Windows test launcher
rem Double-click this file. It runs windows-test.ps1 next to it and keeps the window open.
setlocal
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows-test.ps1" %*
set EXITCODE=%ERRORLEVEL%
echo.
echo Exit code: %EXITCODE%
pause
exit /b %EXITCODE%
