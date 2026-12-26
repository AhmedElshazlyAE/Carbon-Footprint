@echo off
setlocal EnableExtensions
title CarbonMind setup
rem ===========================================================================
rem  CarbonMind setup: (re)builds backend\.venv for THIS computer and installs
rem  the Python packages. Run it on every new laptop, or whenever START reports
rem  a broken environment. A .venv copied from another PC never works.
rem  Asks two questions (saved in backend\.env, START never asks again):
rem    - real CV model? (Y = installs TensorFlow + downloads the model)
rem    - API key of the home PC's AI: always asked (Enter keeps the saved one),
rem      the connection is checked, then it is saved in backend\.env
rem  Does NOT touch Ollama / the LLM gateway.
rem ===========================================================================

cd /d "%~dp0"
set "ROOT=%CD%"
set "BACKEND=%ROOT%\backend"
set "VENV_DIR=%BACKEND%\.venv"
set "VENV_PY=%VENV_DIR%\Scripts\python.exe"

echo.
echo  ==== CarbonMind setup ====
echo.

rem --- Refuse while the backend is running (its files would be locked) -------
netstat -ano | findstr /R /C:"127.0.0.1:8000 .*LISTENING" /C:"0.0.0.0:8000 .*LISTENING" >nul
if not errorlevel 1 goto :running

rem --- Find Python on this computer ------------------------------------------
set "PY="
python --version >nul 2>nul && set "PY=python"
if not defined PY py -3 --version >nul 2>nul && set "PY=py -3"
if not defined PY goto :no_python
for /f "delims=" %%v in ('%PY% --version 2^>^&1') do echo  Using %%v

rem --- Fresh environment -----------------------------------------------------
if not exist "%VENV_DIR%" goto :create_venv
echo  [1/5] Removing the old Python environment...
rmdir /s /q "%VENV_DIR%"
if exist "%VENV_DIR%" goto :locked

:create_venv
echo  [2/5] Creating a new Python environment for this computer...
%PY% -m venv "%VENV_DIR%"
if errorlevel 1 goto :fail

echo  [3/5] Installing Python packages (a few minutes)...
"%VENV_PY%" -m pip install --disable-pip-version-check -q -r "%BACKEND%\requirements.txt"
if errorlevel 1 goto :fail
copy /y "%BACKEND%\requirements.txt" "%VENV_DIR%\requirements.installed" >nul

rem --- Settings file ---------------------------------------------------------
if exist "%BACKEND%\.env" goto :cv_model
copy /y "%BACKEND%\.env.example" "%BACKEND%\.env" >nul
echo  Created backend\.env from .env.example.

:cv_model
echo.
echo  [4/5] CV detection model...
if /i "%~1"=="/auto" goto :cv_auto
rem Asks "Real CV model? (Y/N)", then [5/5] the API key (connection checked, saved in backend\.env)
"%VENV_PY%" "%BACKEND%\setup_wizard.py" ask
goto :done
:cv_auto
rem No questions when START repairs the environment: follow the saved choice
"%VENV_PY%" "%BACKEND%\setup_wizard.py" cv --auto
goto :done

:done
echo.
echo  Setup complete.
if /i "%~1"=="/auto" exit /b 0
echo  Now double-click START_CARBONMIND.bat
echo.
pause
exit /b 0

:running
echo  CarbonMind is running. Run STOP_CARBONMIND.bat first, then run setup again.
goto :fail_end

:no_python
echo  Python 3.11 was not found on this computer.
echo  Install it from https://www.python.org/downloads/ and tick
echo  "Add python.exe to PATH" during setup, then run this again.
goto :fail_end

:locked
echo  Could not delete backend\.venv (a file is in use).
echo  Close the CarbonMind windows / run STOP_CARBONMIND.bat, then try again.
goto :fail_end

:fail
echo.
echo  Setup failed. See the messages above.

:fail_end
if /i "%~1"=="/auto" exit /b 1
echo.
pause
exit /b 1
