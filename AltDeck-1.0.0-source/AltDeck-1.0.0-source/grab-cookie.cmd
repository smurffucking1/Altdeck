@echo off
setlocal
cd /d "%~dp0\..\.."

if not exist "node_modules\electron\dist\electron.exe" (
  echo Electron is not installed in this folder.
  echo Run "npm install" in the altdeck folder first.
  pause
  exit /b 1
)

echo Opening the Roblox sign-in window...
echo The cookie will be copied to your clipboard and printed below.
echo.
"node_modules\electron\dist\electron.exe" "tools\cookie-grab\main.cjs"

echo.
echo Done. Clear your clipboard when you are finished.
pause
