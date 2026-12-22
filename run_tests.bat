@echo off
rem Runs the animation tests. Extra arguments are passed to pytest, e.g. run_tests.bat --update-snapshots
setlocal
cd /d "%~dp0"
".venv\Scripts\python.exe" -m pytest %*
set RESULT=%ERRORLEVEL%
rem Keep the window open when started by double-clicking.
echo %CMDCMDLINE% | find /i "%~nx0" >nul && pause
exit /b %RESULT%
