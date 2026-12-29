@echo off
setlocal
set "project=C:\dev\ontology-studio"
if not "%~1"=="" set "project=%~f1"
echo Ontology Studio 1.4.0 - Install project skills
echo Project: "%project%"
if not exist "%project%\." (
  echo Project folder not found. Drag the project folder onto this installer.
  pause
  exit /b 1
)
powershell.exe -NoProfile -File "%~dp0scripts\install.ps1" -Project "%project%"
if errorlevel 1 (
  echo Installation failed. Check the message above.
  pause
  exit /b 1
)
echo Open "%project%" in Codex Desktop and start a new local chat.
echo Type $ontology-studio
pause
