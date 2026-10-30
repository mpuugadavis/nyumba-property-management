@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 before starting Nyumba.
  pause
  exit /b 1
)
if not exist "node_modules\react\package.json" (
  call npm ci
  if errorlevel 1 goto failed
)
if not exist "dist\index.html" (
  call npm run build
  if errorlevel 1 goto failed
)
node scripts/launch-desktop.mjs
if errorlevel 1 goto failed
exit /b 0
:failed
echo Nyumba could not start. Review the message above, then try again.
pause
exit /b 1
