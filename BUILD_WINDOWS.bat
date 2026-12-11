@echo off
cd /d "%~dp0"
echo ============================================
echo  Budget Assistant - Desktop App Builder
echo ============================================
echo.

where node >nul 2>&1
if %errorlevel% neq 0 (
  echo ERROR: Node.js not found.
  echo Please install Node.js from https://nodejs.org and re-run this script.
  if not defined BA_NO_PAUSE pause
  exit /b 1
)

echo [1/3] Installing dependencies...
call npm install
if %errorlevel% neq 0 ( echo Install failed. & if not defined BA_NO_PAUSE pause & exit /b 1 )

echo.
echo [2/3] Building app...
call npm run build
if %errorlevel% neq 0 ( echo Build failed. & if not defined BA_NO_PAUSE pause & exit /b 1 )

echo.
echo [3/3] Packaging .exe...
if exist release (
  echo Clearing out old installers from the release folder...
  rmdir /s /q release
  if exist release echo Note: some old files are still open in another program and were left in place.
)
call npm run dist:win
if %errorlevel% neq 0 ( echo Packaging failed. & if not defined BA_NO_PAUSE pause & exit /b 1 )

echo.
echo ============================================
echo  SUCCESS! Your app is in the "release" folder.
echo  Look for "Budget Assistant Setup x.x.x.exe"
echo ============================================
if not defined BA_NO_PAUSE pause
exit /b 0
