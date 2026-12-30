<#
.SYNOPSIS
  Installs and starts the 2 backend XecTec Windows Services via NSSM for the
  IIS Default Web Site (iisnode) topology:
    - XecTecControlPlaneAPI    (FastAPI Uvicorn on 127.0.0.1:8000)
    - XecTecControlPlaneWorker (Outbox Relay & Trial Lifecycle Worker)

  (Portal & Admin frontends run directly under IIS Default Web Site via iisnode,
  so no Node.js NSSM services are needed in this topology.)

.NOTES
  Run in an elevated (Administrator) PowerShell prompt on XECTECAPPSERVER.
  Prerequisites:
    1. Python 3.12+ venv created at $ControlPlaneDir\.venv with `pip install .`
    2. Production .env configured at $ControlPlaneDir\.env
    3. NSSM installed and available in PATH (or pass -NssmPath)
#>

[CmdletBinding()]
param(
  [string]$ControlPlaneDir = "C:\XecTec\control-plane",
  [string]$UploadDir = "C:\XecTec\data\uploads",
  [string]$LogsDir = "C:\XecTec\logs",
  [string]$NssmPath = "nssm.exe",
  [int]$ApiPort = 8000,
  [int]$ApiWorkers = 2,
  [switch]$SkipSeed
)

$ErrorActionPreference = "Stop"

$VenvPython = Join-Path $ControlPlaneDir ".venv\Scripts\python.exe"
$VenvAlembic = Join-Path $ControlPlaneDir ".venv\Scripts\alembic.exe"
$VenvUvicorn = Join-Path $ControlPlaneDir ".venv\Scripts\uvicorn.exe"
$EnvFile = Join-Path $ControlPlaneDir ".env"

foreach ($required in @($VenvPython, $VenvAlembic, $VenvUvicorn)) {
  if (-not (Test-Path $required)) {
    throw "Required Python venv executable not found: $required. Create .venv and run 'pip install .' first."
  }
}

if (-not (Test-Path $EnvFile)) {
  throw "Missing production .env file at $EnvFile. Copy .env.control-plane.example to .env and fill in production secrets first."
}

New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null
New-Item -ItemType Directory -Force -Path $UploadDir | Out-Null

Write-Host "[1/3] Running Alembic database migrations..." -ForegroundColor Yellow
Push-Location $ControlPlaneDir
try {
  & $VenvAlembic upgrade head
  if ($LASTEXITCODE -ne 0) { throw "Alembic migration failed." }

  if (-not $SkipSeed) {
    Write-Host "      Running idempotent catalog & bootstrap seed..." -ForegroundColor Yellow
    & $VenvPython scripts\seed.py
    if ($LASTEXITCODE -ne 0) { throw "Database seed failed." }
  }
}
finally {
  Pop-Location
}

function Register-NssmService {
  param(
    [string]$Name,
    [string]$DisplayName,
    [string]$Exe,
    [string]$Args,
    [string]$WorkDir,
    [string[]]$EnvPairs
  )

  Write-Host "Configuring NSSM service: $Name..." -ForegroundColor Cyan
  & $NssmPath stop $Name 2>$null | Out-Null
  & $NssmPath remove $Name confirm 2>$null | Out-Null

  & $NssmPath install $Name $Exe $Args
  if ($LASTEXITCODE -ne 0) { throw "Failed to install service $Name" }

  & $NssmPath set $Name DisplayName $DisplayName
  & $NssmPath set $Name AppDirectory $WorkDir
  & $NssmPath set $Name Start SERVICE_AUTO_START
  & $NssmPath set $Name AppStdout (Join-Path $LogsDir "$Name.out.log")
  & $NssmPath set $Name AppStderr (Join-Path $LogsDir "$Name.err.log")
  & $NssmPath set $Name AppRotateFiles 1
  & $NssmPath set $Name AppRotateOnline 1
  & $NssmPath set $Name AppRotateBytes 10485760
  & $NssmPath set $Name AppExit Default Restart
  & $NssmPath set $Name AppRestartDelay 5000

  if ($EnvPairs -and $EnvPairs.Count -gt 0) {
    & $NssmPath set $Name AppEnvironmentExtra @EnvPairs
  }
}

Write-Host "`n[2/3] Registering backend NSSM Windows Services..." -ForegroundColor Yellow

Register-NssmService `
  -Name "XecTecControlPlaneAPI" `
  -DisplayName "XecTec Control Plane API (FastAPI)" `
  -Exe $VenvUvicorn `
  -Args "xectec_cp.main:app --host 127.0.0.1 --port $ApiPort --workers $ApiWorkers --proxy-headers --forwarded-allow-ips 127.0.0.1" `
  -WorkDir $ControlPlaneDir `
  -EnvPairs @("UPLOAD_DIR=$UploadDir")

Register-NssmService `
  -Name "XecTecControlPlaneWorker" `
  -DisplayName "XecTec Control Plane Outbox & Lifecycle Worker" `
  -Exe $VenvPython `
  -Args "-m xectec_cp.worker" `
  -WorkDir $ControlPlaneDir `
  -EnvPairs @("UPLOAD_DIR=$UploadDir")

Write-Host "`n[3/3] Starting backend services..." -ForegroundColor Yellow
foreach ($svc in @("XecTecControlPlaneAPI", "XecTecControlPlaneWorker")) {
  & $NssmPath start $svc
}

Start-Sleep -Seconds 2
Write-Host "`nChecking local health endpoint http://127.0.0.1:$ApiPort/api/v1/health ..." -ForegroundColor Cyan
try {
  $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$ApiPort/api/v1/health" -TimeoutSec 5
  Write-Host "Control Plane Healthy: $($resp | ConvertTo-Json -Compress)" -ForegroundColor Green
}
catch {
  Write-Warning "Health probe did not respond yet. Check logs at $LogsDir\XecTecControlPlaneAPI.err.log"
}
