@echo off
rem Start the AI nature-sound mixer (http://127.0.0.1:8765/).
rem Uses the Stable Audio 3 venv at %USERPROFILE%\sa3\stable-audio-3 unless SA3_PYTHON is set.
cd /d "%~dp0"
set "PY=%USERPROFILE%\sa3\stable-audio-3\.venv\Scripts\python.exe"
if not "%SA3_PYTHON%"=="" set "PY=%SA3_PYTHON%"
if not exist "%PY%" (
  echo Python not found: %PY%
  echo Set SA3_PYTHON to the python.exe of your Stable Audio 3 venv.
  pause
  exit /b 1
)
"%PY%" server.py %*
pause
