@echo off
rem Double-click to run the car factory simulation.
cd /d "%~dp0"
set PY=py
where py >nul 2>nul || set PY=python
%PY% -c "import sys" >nul 2>nul || (echo Python is needed. Get it from python.org, then run this again. & pause & exit /b 1)
%PY% -c "import salabim, greenlet, PIL, matplotlib" >nul 2>nul || (
  echo First run: installing Salabim, greenlet, Pillow and Matplotlib with pip...
  %PY% -m pip install --user -r requirements.txt || (echo The install failed. & pause & exit /b 1)
)
%PY% car_factory.py %*
if errorlevel 1 echo Something went wrong. The message above says what.
pause
