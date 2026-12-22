$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 22 or newer from https://nodejs.org, then run this again.' }
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
Write-Host 'Ready. Run scripts\start.ps1 to play.'
