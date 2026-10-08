$ErrorActionPreference = 'Stop'
$runtimeDir = Join-Path $PSScriptRoot 'runtime'
New-Item -ItemType Directory -Force $runtimeDir | Out-Null
Invoke-WebRequest 'https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip' -OutFile (Join-Path $runtimeDir 'python.zip')
Invoke-WebRequest 'https://files.pythonhosted.org/packages/97/bb/7cad1d8108a51c1ba09783185c4eef194077e80db003c6ce8632bd828964/xylib_py_wheels-1.7.3-cp311-cp311-win_amd64.whl' -OutFile (Join-Path $runtimeDir 'xylib.zip')
if ((Get-FileHash (Join-Path $runtimeDir 'xylib.zip') -Algorithm SHA256).Hash.ToLower() -ne '8c890de5752e333166b7fe9c0e8dfb5ace02a4cd3fffe48163ffb87b4c168027') { throw 'xylib wheel checksum mismatch.' }
Expand-Archive -LiteralPath (Join-Path $runtimeDir 'python.zip') -DestinationPath (Join-Path $runtimeDir 'python') -Force
Expand-Archive -LiteralPath (Join-Path $runtimeDir 'xylib.zip') -DestinationPath (Join-Path $runtimeDir 'python') -Force
& (Join-Path $runtimeDir 'python/python.exe') (Join-Path $PSScriptRoot 'bridge.py') --formats
if ($LASTEXITCODE -ne 0) { throw 'xylib runtime validation failed.' }
