$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (-not (Test-Path 'dist\server.js')) { throw 'Run scripts\install.ps1 first.' }
if (-not $env:PORT) { $env:PORT = '3000' }
Start-Process "http://localhost:$env:PORT"
npm run start
