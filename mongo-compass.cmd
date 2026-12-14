@echo off
rem Double-click: asks for the MFA code (12 h session in [default] of ~/.aws/credentials) and opens MongoDB Compass.
rem Compass connects with "AWS IAM" auth and empty key fields, so it uses that session: no Mongo password.
rem Connection strings (no credentials) are in doc/mongo-compass.md.
cd /d "%~dp0"
call npm run on
if errorlevel 1 (
  echo.
  echo No MFA session: Compass not opened.
  pause
  exit /b 1
)
set "COMPASS=%LOCALAPPDATA%\MongoDBCompass\MongoDBCompass.exe"
if not exist "%COMPASS%" (
  echo MongoDB Compass not found in %COMPASS%. Install it from https://www.mongodb.com/try/download/compass
  pause
  exit /b 1
)
start "" "%COMPASS%"
