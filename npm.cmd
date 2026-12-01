@echo off
setlocal
if not exist "%~dp0.tools\npm\bin\npm-cli.js" goto systemNpm
where node >nul 2>nul
if errorlevel 1 set "PATH=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin;%PATH%"
set "PATH=%~dp0.tools\npm\bin;%PATH%"
node "%~dp0.tools\npm\bin\npm-cli.js" %*
exit /b %errorlevel%

:systemNpm
for /f "delims=" %%I in ('where.exe npm.cmd 2^>nul') do (
  if /i not "%%~fI"=="%~f0" (
    set "NPM_SYSTEM=%%~fI"
    goto runSystemNpm
  )
)
echo npm.cmd was not found on PATH. Install Node.js before building. 1>&2
exit /b 1

:runSystemNpm
call "%NPM_SYSTEM%" %*
exit /b %errorlevel%
