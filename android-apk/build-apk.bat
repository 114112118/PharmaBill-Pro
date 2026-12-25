@echo off
setlocal enabledelayedexpansion

set "SCRIPT_DIR=%~dp0"
set "ROOT_DIR=%SCRIPT_DIR%.."

echo === 1/4 Building PharmaBill Pro web app ===
cd /d "%ROOT_DIR%"
call npm install
if errorlevel 1 exit /b 1
call npm run build
if errorlevel 1 exit /b 1

echo === 2/4 Installing Capacitor Android wrapper dependencies ===
cd /d "%SCRIPT_DIR%"
call npm install
if errorlevel 1 exit /b 1

echo === 3/4 Syncing Android project ===
if not exist "%SCRIPT_DIR%android" (
  call npx cap add android
) else (
  call npx cap sync android
)
if errorlevel 1 exit /b 1

echo === 4/4 Compiling Android APK (Debug) ===
cd /d "%SCRIPT_DIR%android"
call gradlew.bat assembleDebug
if errorlevel 1 exit /b 1

if not exist "%SCRIPT_DIR%output" mkdir "%SCRIPT_DIR%output"
copy /Y "%SCRIPT_DIR%android\app\build\outputs\apk\debug\app-debug.apk" "%SCRIPT_DIR%output\PharmaBill-Pro.apk"

echo.
echo DONE! Your APK is ready at:
echo   %SCRIPT_DIR%output\PharmaBill-Pro.apk
pause
