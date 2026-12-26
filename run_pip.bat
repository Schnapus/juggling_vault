@echo off
rem Runs the animation tests. Extra arguments are passed to pytest, e.g. run_tests.bat --update-snapshots
setlocal
cd /d "%~dp0"
".venv\Scripts\python.exe" -m pip requirements.txt
