@echo off
chcp 65001 >nul
title Diagnostico do OBS (so leitura)
set "NODE=%~dp0node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" "%~dp0obs-cli\diagnostico.mjs"
echo.
pause
