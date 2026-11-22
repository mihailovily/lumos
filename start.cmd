@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Run setup.cmd first.
  pause
  exit /b 1
)
if not exist "frontend\dist\index.html" (
  echo Build the interface with setup.cmd first.
  pause
  exit /b 1
)
".venv\Scripts\python.exe" -m lumos.launcher
if errorlevel 1 pause
