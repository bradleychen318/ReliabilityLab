@echo off
setlocal
cd /d "%~dp0"
set "reliability_python=python"
where python >nul 2>nul
if errorlevel 1 set "reliability_python=py -3.12"
%reliability_python% -c "import numpy,scipy,openpyxl,matplotlib,docx,reportlab" >nul 2>nul
if not errorlevel 1 goto launch
echo Installing Reliability Lab dependencies...
%reliability_python% -m venv .venv
if errorlevel 1 goto failed
set "reliability_python=.venv\Scripts\python.exe"
%reliability_python% -m pip install -r requirements.txt
if errorlevel 1 goto failed
:launch
%reliability_python% server.py --open
if errorlevel 1 goto failed
exit /b 0
:failed
echo Launch failed. See README.md for setup and troubleshooting.
pause
exit /b 1
