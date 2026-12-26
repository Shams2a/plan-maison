@echo off
rem Double-click: gets what the editor needs into this folder, then starts it. Nothing is installed elsewhere on the PC,
rem except the "Plan maison" launcher that tooling/maison.mjs leaves on the Desktop. Safe to run again.
setlocal
chcp 65001 >nul
title Plan maison
set "VERSION=24.24.0"
set "SUM_X64=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
set "SUM_ARM64=e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f"

cd /d "%~dp0"
if not exist package.json goto notunzipped
echo Plan maison
echo La première fois, l'installation prend quelques minutes. Laissez cette fenêtre ouverte.

set "FOLDER=%~dp0.node\v%VERSION%"
if exist "%FOLDER%\node.exe" goto components
echo.
echo 1/3  Téléchargement de Node.js, le programme qui fait tourner l'éditeur...
set "CHIP=x64"
set "SUM=%SUM_X64%"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "CHIP=arm64"
if /i "%PROCESSOR_ARCHITEW6432%"=="ARM64" set "CHIP=arm64"
if "%CHIP%"=="arm64" set "SUM=%SUM_ARM64%"
if exist .node rmdir /s /q .node
mkdir .node
if errorlevel 1 goto nowrite
curl.exe -fL --retry 3 --progress-bar -o .node\node.zip "https://nodejs.org/dist/v%VERSION%/node-v%VERSION%-win-%CHIP%.zip"
if errorlevel 1 goto nodownload
certutil -hashfile .node\node.zip SHA256 | findstr /i "%SUM%" >nul
if errorlevel 1 goto damaged
"%SystemRoot%\System32\tar.exe" -xf .node\node.zip -C .node
if errorlevel 1 goto nounzip
move ".node\node-v%VERSION%-win-%CHIP%" "%FOLDER%" >nul
if errorlevel 1 goto nounzip
del .node\node.zip

:components
set "PATH=%FOLDER%;%PATH%"
if not exist node_modules\.plan-maison-lock goto install
fc /b package-lock.json node_modules\.plan-maison-lock >nul 2>&1
if not errorlevel 1 goto start
:install
echo.
echo 2/3  Téléchargement des composants de l'éditeur...
call npm ci --no-audit --no-fund --loglevel=error
if errorlevel 1 goto nocomponents
copy /y package-lock.json node_modules\.plan-maison-lock >nul

:start
echo.
echo 3/3  Démarrage...
node tooling\maison.mjs
if errorlevel 1 goto stopped
exit /b 0

:notunzipped
echo Le ZIP n'est pas décompressé. Faites un clic droit dessus, choisissez « Extraire tout »,
echo puis relancez ce fichier depuis le nouveau dossier.
goto failed
:nowrite
echo Impossible d'écrire dans ce dossier. Déplacez-le dans Documents, puis recommencez.
goto failed
:nodownload
echo Le téléchargement a échoué. Vérifiez la connexion à Internet, puis recommencez.
goto failed
:damaged
echo Le fichier reçu est abîmé. Recommencez.
goto failed
:nounzip
echo Node.js n'a pas pu être décompressé. Vérifiez qu'il reste de la place sur le disque, puis recommencez.
goto failed
:nocomponents
echo Le téléchargement des composants a échoué. Vérifiez la connexion à Internet, puis recommencez.
goto failed
:stopped
echo Plan maison s'est arrêté. Le message ci-dessus dit pourquoi.
:failed
echo.
if not defined PLAN_MAISON_NO_OPEN pause
exit /b 1
