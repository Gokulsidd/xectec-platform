<#
.SYNOPSIS
  Installs and starts the 4 XecTec Windows Services via NSSM:
    - XecTecControlPlaneAPI    (FastAPI Uvicorn on 127.0.0.1:8000)
    - XecTecControlPlaneWorker (Outbox Relay & Trial Lifecycle Worker)
    - XecTecPortal             (Next.js Standalone on 127.0.0.1:3000)
    - XecTecAdmin              (Next.js Standalone on 127.0.0.1:3001)

.NOTES
  Run in an elevated (Administrator) PowerShell prompt.
  Requires NSSM in PATH (or pass -NssmPath), Node.js 22+, and Python 3.12+ venv created under $ReleaseDir\services\xectec-control-plane\.venv.
#>

[CmdletBinding()]
param(
  [string]$ReleaseDir = "C:\XecTec\release",
  [string]$UploadDir = "C:\XecTec\data\uploads",
  [string]$NssmPath = "nssm.exe",
  [string]$NodeExe = "C:\Program Files\nodejs\node.exe",
  [int]$PortalPort = 3000,
  [int]$AdminPort = 3001,
  [int]$ApiPort = 8000,
  [int]$ApiWorkers = 2
)

$ErrorActionPreference = "Stop"

$ApiDir = Join-Path $ReleaseDir "services\xectec-control-plane"
$VenvPython = Join-Path $ApiDir ".venv\Scripts\python.exe"
$VenvAlembic = Join-Path $ApiDir ".venv\Scripts\alembic.exe"
$VenvUvicorn = Join-Path $ApiDir ".venv\Scripts\uvicorn.exe"
$PortalServer = Join-Path $ReleaseDir "apps\xectec-portal\apps\xectec-portal\server.js"
$AdminServer = Join-Path $ReleaseDir "apps\xectec-admin\apps\xectec-admin\server.js"
$LogsDir = Join-Path $ReleaseDir "logs"

foreach ($required in @($VenvPython, $VenvUvicorn, $NodeExe, $PortalServer, $AdminServer)) {
  if (-not (Test-Path $required)) {
    throw "Required runtime file not found: $required"
  }
}

if (-not (Test-Path (Join-Path $ApiDir ".env"))) {
  throw "Missing production .env file at $ApiDir\.env. Copy from .env.iis.example first."
}

New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null
New-Item -ItemType Directory -Force -Path $UploadDir | Out-Null

Write-Host "[1/3] Running database migrations & idempotent catalog seed..." -ForegroundColor Yellow
Push-Location $ApiDir
try {
  & $VenvAlembic upgrade head
  if ($LASTEXITCODE -ne 0) { throw "Alembic migration failed." }
  & $VenvPython scripts\seed.py
  if ($LASTEXITCODE -ne 0) { throw "Catalog seed failed." }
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

  Write-Host "Configuring service: $Name..." -ForegroundColor Cyan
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

Write-Host "`n[2/3] Registering NSSM Windows Services..." -ForegroundColor Yellow

Register-NssmService `
  -Name "XecTecControlPlaneAPI" `
  -DisplayName "XecTec Control Plane API (FastAPI)" `
  -Exe $VenvUvicorn `
  -Args "xectec_cp.main:app --host 127.0.0.1 --port $ApiPort --workers $ApiWorkers --proxy-headers --forwarded-allow-ips 127.0.0.1" `
  -WorkDir $ApiDir `
  -EnvPairs @("UPLOAD_DIR=$UploadDir")

Register-NssmService `
  -Name "XecTecControlPlaneWorker" `
  -DisplayName "XecTec Control Plane Outbox & Lifecycle Worker" `
  -Exe $VenvPython `
  -Args "-m xectec_cp.worker" `
  -WorkDir $ApiDir `
  -EnvPairs @("UPLOAD_DIR=$UploadDir")

$InternalApiUrl = "http://127.0.0.1:$ApiPort"

Register-NssmService `
  -Name "XecTecPortal" `
  -DisplayName "XecTec Customer Portal (Next.js)" `
  -Exe $NodeExe `
  -Args "`"$PortalServer`"" `
  -WorkDir (Join-Path $ReleaseDir "apps\xectec-portal\apps\xectec-portal") `
  -EnvPairs @(
    "NODE_ENV=production",
    "HOSTNAME=127.0.0.1",
    "PORT=$PortalPort",
    "CONTROL_PLANE_INTERNAL_URL=$InternalApiUrl",
    "CONTROL_PLANE_API_URL=$InternalApiUrl"
  )

Register-NssmService `
  -Name "XecTecAdmin" `
  -DisplayName "XecTec Admin Console (Next.js)" `
  -Exe $NodeExe `
  -Args "`"$AdminServer`"" `
  -WorkDir (Join-Path $ReleaseDir "apps\xectec-admin\apps\xectec-admin") `
  -EnvPairs @(
    "NODE_ENV=production",
    "HOSTNAME=127.0.0.1",
    "PORT=$AdminPort",
    "CONTROL_PLANE_INTERNAL_URL=$InternalApiUrl",
    "CONTROL_PLANE_API_URL=$InternalApiUrl"
  )

Write-Host "`n[3/3] Starting all 4 services..." -ForegroundColor Yellow
foreach ($svc in @("XecTecControlPlaneAPI", "XecTecControlPlaneWorker", "XecTecPortal", "XecTecAdmin")) {
  & $NssmPath start $svc
}

Write-Host "`nAll XecTec services registered and started." -ForegroundColor Green
Write-Host "Verify health: http://127.0.0.1:$ApiPort/api/v1/health | http://127.0.0.1:$PortalPort/api/health | http://127.0.0.1:$AdminPort/api/health"
