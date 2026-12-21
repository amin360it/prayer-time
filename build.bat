@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js 22+ is required but "node" was not found in PATH.
  exit /b 1
)

echo [1/3] Building i18n...
node SCRIPTS\tools\build-i18n.js
if errorlevel 1 goto :fail

echo [2/3] Building standalone app...
node SCRIPTS\tools\build-app.js
if errorlevel 1 goto :fail

echo [3/3] Verifying assets...
node SCRIPTS\tools\verify-assets.js
if errorlevel 1 goto :fail

echo.
echo Build complete. Deploy the app\ folder.
exit /b 0

:fail
echo.
echo BUILD FAILED.
exit /b 1
