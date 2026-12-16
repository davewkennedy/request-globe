@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo This needs Node.js from https://nodejs.org & pause & exit /b 1)
if not exist node_modules (
  echo Getting the parts it needs. This only happens once.
  call npm install --no-audit --no-fund || (pause & exit /b 1)
)
if not exist dist\index.html node tools\build.mjs || (pause & exit /b 1)
start "Request Globe server" /min node tools\serve.mjs
timeout /t 1 /nobreak >nul
start "" http://127.0.0.1:8260/
