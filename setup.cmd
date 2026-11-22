@echo off
setlocal
cd /d "%~dp0"
python -c "import sys; assert sys.version_info[:2] == (3,13), 'Python 3.13 required'"
if errorlevel 1 goto :failed
if not exist ".venv\Scripts\python.exe" python -m venv .venv
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" -m pip install -r requirements.lock
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" -m pip install --no-deps -e .
if errorlevel 1 goto :failed
call npm ci --prefix frontend
if errorlevel 1 goto :failed
call npm run build --prefix frontend
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" tools\install_deno.py
if errorlevel 1 echo Deno installation skipped. See Settings in Lumos if YouTube needs it.
echo Ready. Open start.cmd.
pause
exit /b 0
:failed
echo Setup failed. See the message above.
pause
exit /b 1
