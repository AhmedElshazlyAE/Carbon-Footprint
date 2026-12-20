@echo off
setlocal EnableExtensions
title CarbonMind launcher
rem ===========================================================================
rem  CarbonMind one-click start: backend (port 8000) + frontend (port 5173).
rem  Does NOT start Ollama / the LLM gateway; start those yourself.
rem  First run: creates backend\.venv and installs requirements (a few minutes).
rem ===========================================================================

cd /d "%~dp0"
set "ROOT=%CD%"
set "BACKEND=%ROOT%\backend"
set "VENV_PY=%BACKEND%\.venv\Scripts\python.exe"
set "HEALTH_URL=http://127.0.0.1:8000/api/v1/health"
set "APP_URL=http://localhost:5173"

echo.
echo  ==== CarbonMind ====
echo.

rem --- Already running? ------------------------------------------------------
netstat -ano | findstr /R /C:"127.0.0.1:8000 .*LISTENING" /C:"0.0.0.0:8000 .*LISTENING" >nul
if not errorlevel 1 goto :already_running

rem --- Python environment ----------------------------------------------------
if exist "%VENV_PY%" goto :check_requirements

echo  [setup] First run: creating the Python environment...
set "PY="
python --version >nul 2>nul && set "PY=python"
if not defined PY py -3 --version >nul 2>nul && set "PY=py -3"
if not defined PY goto :no_python
%PY% -m venv "%BACKEND%\.venv"
if errorlevel 1 goto :fail

:check_requirements
rem Reinstall packages only when requirements.txt changed since the last install
fc /b "%BACKEND%\requirements.txt" "%BACKEND%\.venv\requirements.installed" >nul 2>nul
if not errorlevel 1 goto :check_env
echo  [setup] Installing Python packages (first run or requirements changed)...
"%VENV_PY%" -m pip install --disable-pip-version-check -q -r "%BACKEND%\requirements.txt"
if errorlevel 1 goto :fail
copy /y "%BACKEND%\requirements.txt" "%BACKEND%\.venv\requirements.installed" >nul

:check_env
if exist "%BACKEND%\.env" goto :start_servers
copy /y "%BACKEND%\.env.example" "%BACKEND%\.env" >nul
echo.
echo  [setup] Created backend\.env from .env.example.
echo          To use your home PC's Gemma, set in backend\.env:
echo            LLM_PROVIDER=ollama
echo            OLLAMA_BASE_URL=https://your-domain.ngrok-free.dev
echo            OLLAMA_API_KEY=your key
echo            DETECTOR_BACKEND=mock
echo          Then close the two server windows and run this again.
echo.

:start_servers
echo  Starting backend  (window "CarbonMind backend")...
start "CarbonMind backend" /D "%BACKEND%" "%VENV_PY%" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
echo  Starting frontend (window "CarbonMind frontend")...
start "CarbonMind frontend" /D "%ROOT%" "%VENV_PY%" -m http.server 5173 --bind 127.0.0.1 --directory frontend

echo  Waiting for the backend to be ready...
set /a TRIES=0
:wait_backend
set /a TRIES+=1
curl -s -o nul "%HEALTH_URL%" >nul 2>nul && goto :ready
if %TRIES% GEQ 90 goto :slow_backend
ping -n 2 127.0.0.1 >nul
goto :wait_backend

:ready
echo.
echo  Backend status:
"%VENV_PY%" -c "import json,urllib.request as u;h=json.load(u.urlopen('%HEALTH_URL%'));print('    LLM      :', h['llm_provider'], '/', h['llm_model'], '/', 'LIVE' if h['llm_live'] else 'NOT LIVE (using built-in answers)');print('    Detector :', h['detector_backend'])"
goto :open_browser

:slow_backend
echo  Backend is not answering yet. Check the "CarbonMind backend" window for errors.

:open_browser
start "" "%APP_URL%"
echo.
echo  CarbonMind is running at %APP_URL%
echo  To stop: run STOP_CARBONMIND.bat, or close the two server windows.
echo.
pause
exit /b 0

:already_running
echo  CarbonMind backend is already running on port 8000. Opening the app...
start "" "%APP_URL%"
ping -n 4 127.0.0.1 >nul
exit /b 0

:no_python
echo  Python 3.11 was not found. Install it from https://www.python.org/downloads/
echo  and tick "Add python.exe to PATH" during setup, then run this again.
pause
exit /b 1

:fail
echo.
echo  Setup failed. See the messages above.
pause
exit /b 1
