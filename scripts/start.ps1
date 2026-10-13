# VisionBridge Windows launcher: builds if needed, starts backend, opens browser.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

if (-not (Test-Path node_modules)) { npm install }
if (-not ((Test-Path dist) -and (Test-Path client/dist))) { npm run build }

$Port = if ($env:PORT) { [int]$env:PORT } else { 4173 }
$Health = "http://127.0.0.1:$Port/api/health"

try {
  Invoke-WebRequest -Uri $Health -TimeoutSec 2 -UseBasicParsing | Out-Null
  Write-Host "VisionBridge is already running at http://127.0.0.1:$Port"
  Start-Process "http://127.0.0.1:$Port"
  exit 0
} catch {}

$proc = Start-Process -FilePath "node" -ArgumentList "dist/server/index.js" -PassThru -WorkingDirectory (Get-Location)
try {
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    try {
      Invoke-WebRequest -Uri $Health -TimeoutSec 2 -UseBasicParsing | Out-Null
      Write-Host "VisionBridge ready at http://127.0.0.1:$Port"
      Start-Process "http://127.0.0.1:$Port"
      Wait-Process -Id $proc.Id
      exit 0
    } catch {}
  }
  Write-Error "Server failed to become healthy on port $Port"
} finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}
