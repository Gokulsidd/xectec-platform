<#
.SYNOPSIS
  Packages the XecTec Control Plane (FastAPI backend + Alembic migrations + scripts +
  NSSM service installers) into a clean ZIP archive under dist\iis-subapp\ ready to
  extract to C:\XecTec\control-plane on XECTECAPPSERVER.

.EXAMPLE
  .\deploy\iis\iisnode-subapp\package-control-plane.ps1
  .\deploy\iis\iisnode-subapp\package-control-plane.ps1 -OutputDir "C:\XecTec\control-plane" -SkipZip
#>

[CmdletBinding()]
param(
  [string]$OutputDir = "",
  [switch]$SkipZip
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path
$ServiceSrc = Join-Path $RepoRoot "services\xectec-control-plane"
$DistDir = Join-Path $RepoRoot "dist\iis-subapp"

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
  $StageDir = Join-Path $DistDir "_stage_control_plane"
}
else {
  $StageDir = $OutputDir
}

Write-Host "=== Packaging XecTec Control Plane Backend ===" -ForegroundColor Cyan
Write-Host "Source : $ServiceSrc"
Write-Host "Stage  : $StageDir"

if (Test-Path $StageDir) {
  # Preserve an existing .venv or .env if staging directly into C:\XecTec\control-plane
  foreach ($item in @("pyproject.toml", "alembic.ini", "alembic", "scripts", "src")) {
    $target = Join-Path $StageDir $item
    if (Test-Path $target) { Remove-Item -Recurse -Force $target }
  }
}
else {
  New-Item -ItemType Directory -Force -Path $StageDir | Out-Null
}

# Copy Python application sources & migrations (never copies .venv, .env, __pycache__, or uploads)
foreach ($item in @("pyproject.toml", "alembic.ini", "alembic", "scripts", "src")) {
  Copy-Item -Recurse -Force (Join-Path $ServiceSrc $item) (Join-Path $StageDir $item)
}

# Clean any stray __pycache__, *.pyc, or *.egg-info inside staged copy
Get-ChildItem -Path $StageDir -Recurse -Force -Include "__pycache__", "*.pyc", "*.egg-info" -ErrorAction SilentlyContinue |
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

# Include deployment helpers & .env template
Copy-Item -Force (Join-Path $PSScriptRoot ".env.control-plane.example") (Join-Path $StageDir ".env.control-plane.example")
Copy-Item -Force (Join-Path $PSScriptRoot "install-backend-services.ps1") (Join-Path $StageDir "install-backend-services.ps1")
Copy-Item -Force (Join-Path $PSScriptRoot "uninstall-backend-services.ps1") (Join-Path $StageDir "uninstall-backend-services.ps1")

if ($SkipZip) {
  Write-Host "`nBackend staged at: $StageDir" -ForegroundColor Green
  return
}

New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

# Remove older ControlPlane zips
Get-ChildItem -Path $DistDir -Filter "XecTecControlPlane_*.zip" -ErrorAction SilentlyContinue |
  Remove-Item -Force -ErrorAction SilentlyContinue

$timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$zipName = "XecTecControlPlane_$timestamp.zip"
$zipPath = Join-Path $DistDir $zipName
$latestPath = Join-Path $DistDir "XecTecControlPlane_latest.zip"

Push-Location $StageDir
try {
  $entries = Get-ChildItem -Force | Select-Object -ExpandProperty Name
  & tar.exe -a -cf $zipPath @entries
  if ($LASTEXITCODE -ne 0) {
    throw "tar.exe failed with exit code $LASTEXITCODE"
  }
}
finally {
  Pop-Location
}

Copy-Item -Force $zipPath $latestPath

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
  Remove-Item -Recurse -Force $StageDir -ErrorAction SilentlyContinue
}

$sizeMb = [Math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Host "`nCreated $zipName ($sizeMb MB)" -ForegroundColor Green
Write-Host "Output : $zipPath"
Write-Host "Latest : $latestPath"
Write-Host "Extract into C:\XecTec\control-plane on XECTECAPPSERVER."
