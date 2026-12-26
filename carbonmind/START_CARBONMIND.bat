@echo off
setlocal EnableExtensions
title CarbonMind launcher
rem ===========================================================================
rem  CarbonMind one-click start: backend (port 8000) + frontend (port 5173).
rem  Does NOT start Ollama / the LLM gateway; start those yourself.
rem  If the Python environment is missing or was copied from another computer,
rem  SETUP_CARBONMIND.bat runs automatically first.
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

rem --- Python environment usable on THIS computer? ---------------------------
if not exist "%VENV_PY%" goto :need_setup
"%VENV_PY%" -c "import uvicorn, fastapi, httpx, PIL" >nul 2>nul
if errorlevel 1 goto :broken_env
goto :check_requirements

:broken_env
echo  The Python environment does not work on this computer
echo  (it was probably copied from another PC). Rebuilding it...
:need_setup
call "%ROOT%\SETUP_CARBONMIND.bat" /auto
if errorlevel 1 goto :fail
echo.

:check_requirements
rem Install packages only when requirements.txt changed since the last install
fc /b "%BACKEND%\requirements.txt" "%BACKEND%\.venv\requirements.installed" >nul 2>nul
if not errorlevel 1 goto :check_env
echo  Updating Python packages (requirements.txt changed)...
"%VENV_PY%" -m pip install --disable-pip-version-check -q -r "%BACKEND%\requirements.txt"
if errorlevel 1 goto :fail
copy /y "%BACKEND%\requirements.txt" "%BACKEND%\.venv\requirements.installed" >nul

:check_env
if exist "%BACKEND%\.env" goto :check_model
copy /y "%BACKEND%\.env.example" "%BACKEND%\.env" >nul
echo  Created backend\.env from .env.example (edit it to point at your home PC's LLM).
echo.

:check_model
rem Follows DETECTOR_BACKEND in backend\.env (chosen in SETUP): with the real model,
rem makes sure TensorFlow and the model files are there. Quick when nothing is missing.
"%VENV_PY%" "%BACKEND%\setup_wizard.py" cv --auto

:start_servers
rem cmd /k keeps each window open if the server crashes, so the error stays visible
echo  Starting backend  (window "CarbonMind backend")...
start "CarbonMind backend" /D "%BACKEND%" cmd /k ""%VENV_PY%" -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
echo  Starting frontend (window "CarbonMind frontend")...
start "CarbonMind frontend" /D "%ROOT%" cmd /k ""%VENV_PY%" -m http.server 5173 --bind 127.0.0.1 --directory frontend"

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
pushd "%BACKEND%"
"%VENV_PY%" check_llm.py
popd
start "" "%APP_URL%"
echo.
echo  CarbonMind is running at %APP_URL%
echo  To stop: run STOP_CARBONMIND.bat, or close the two server windows.
echo.
pause
exit /b 0

:slow_backend
echo.
echo  The backend did not start within 90 seconds.
echo  Look at the "CarbonMind backend" window for the error.
echo  If it mentions missing modules or Python, run SETUP_CARBONMIND.bat.
echo.
pause
exit /b 1

:already_running
echo  CarbonMind backend is already running on port 8000. Opening the app...
start "" "%APP_URL%"
ping -n 4 127.0.0.1 >nul
exit /b 0

:fail
echo.
echo  Could not prepare CarbonMind. See the messages above,
echo  or run SETUP_CARBONMIND.bat on its own.
echo.
pause
exit /b 1
