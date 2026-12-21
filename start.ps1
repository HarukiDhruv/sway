$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:FLUX_HOST=(Get-Content .local/address -Raw).Trim()
node server.js
exit $LASTEXITCODE
