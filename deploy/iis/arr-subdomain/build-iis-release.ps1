<#
.SYNOPSIS
  Builds production standalone bundles for XecTec Portal, XecTec Admin, and packages
  the FastAPI Control Plane + hardened IIS web.config files into a clean release folder.
  (Excludes xectec-workspace-poc, which is for local development/E2E testing only.)

.EXAMPLE
  .\deploy\iis\build-iis-release.ps1 -OutputDir "C:\XecTec\release" -PortalPort 3000 -AdminPort 3001 -ApiPort 8000
#>

[CmdletBinding()]
param(
  [string]$OutputDir = "C:\XecTec\release",
  [int]$PortalPort = 3000,
  [int]$AdminPort = 3001,
  [int]$ApiPort = 8000
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path

Write-Host "=== Building XecTec IIS Production Release (ARR Subdomain Root Mode) ===" -ForegroundColor Cyan
Write-Host "Repo Root : $RepoRoot"
Write-Host "OutputDir : $OutputDir"

Push-Location $RepoRoot
try {
  $env:NEXT_OUTPUT_STANDALONE = "1"
  $env:NEXT_PUBLIC_BASE_PATH_URL = ""
  $env:NODE_ENV = "production"

  Write-Host "`n[1/4] Building @xectec/portal (standalone)..." -ForegroundColor Yellow
  npm run build:portal
  if ($LASTEXITCODE -ne 0) { throw "Portal build failed." }

  Write-Host "`n[2/4] Building @xectec/admin (standalone)..." -ForegroundColor Yellow
  npm run build:admin
  if ($LASTEXITCODE -ne 0) { throw "Admin build failed." }

  Write-Host "`n[3/4] Assembling release directory..." -ForegroundColor Yellow
  $PortalOut = Join-Path $OutputDir "apps\xectec-portal"
  $AdminOut = Join-Path $OutputDir "apps\xectec-admin"
  $ApiOut = Join-Path $OutputDir "services\xectec-control-plane"
  $SitesOut = Join-Path $OutputDir "iis-sites"
  $LogsOut = Join-Path $OutputDir "logs"

  foreach ($dir in @($PortalOut, $AdminOut, $ApiOut, $SitesOut, $LogsOut)) {
    if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
  }

  # Copy Portal standalone + static assets
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "apps\xectec-portal\.next\standalone\*") $PortalOut
  $PortalStaticDest = Join-Path $PortalOut "apps\xectec-portal\.next\static"
  New-Item -ItemType Directory -Force -Path $PortalStaticDest | Out-Null
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "apps\xectec-portal\.next\static\*") $PortalStaticDest
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "apps\xectec-portal\config") (Join-Path $PortalOut "apps\xectec-portal\config")

  # Copy Admin standalone + static assets
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "apps\xectec-admin\.next\standalone\*") $AdminOut
  $AdminStaticDest = Join-Path $AdminOut "apps\xectec-admin\.next\static"
  New-Item -ItemType Directory -Force -Path $AdminStaticDest | Out-Null
  Copy-Item -Recurse -Force (Join-Path $RepoRoot "apps\xectec-admin\.next\static\*") $AdminStaticDest

  # Copy Control Plane Python sources & migrations (excluding .venv, caches, .env, uploads)
  foreach ($item in @("pyproject.toml", "alembic.ini", "alembic", "scripts", "src")) {
    Copy-Item -Recurse -Force (Join-Path $RepoRoot "services\xectec-control-plane\$item") (Join-Path $ApiOut $item)
  }
  Copy-Item -Force (Join-Path $PSScriptRoot ".env.iis.example") (Join-Path $ApiOut ".env.iis.example")

  Write-Host "`n[4/4] Writing parameterized IIS site web.config files..." -ForegroundColor Yellow
  foreach ($site in @(
    @{ Name = "portal"; FromPort = "3000"; ToPort = "$PortalPort" },
    @{ Name = "admin";  FromPort = "3001"; ToPort = "$AdminPort" },
    @{ Name = "api";    FromPort = "8000"; ToPort = "$ApiPort" }
  )) {
    $destSite = Join-Path $SitesOut $site.Name
    New-Item -ItemType Directory -Force -Path $destSite | Out-Null
    $raw = Get-Content -Raw (Join-Path $PSScriptRoot "sites\$($site.Name)\web.config")
    $updated = $raw.Replace("127.0.0.1:$($site.FromPort)", "127.0.0.1:$($site.ToPort)")
    Set-Content -Path (Join-Path $destSite "web.config") -Value $updated -Encoding UTF8
  }

  Copy-Item -Force (Join-Path $PSScriptRoot "install-services.ps1") $OutputDir
  Copy-Item -Force (Join-Path $PSScriptRoot "install-iis-sites.ps1") $OutputDir
  Copy-Item -Force (Join-Path $PSScriptRoot "uninstall-services.ps1") $OutputDir
  Copy-Item -Force (Join-Path $PSScriptRoot "IIS_DEPLOYMENT_GUIDE.md") $OutputDir

  Write-Host "`nRelease packaged cleanly at: $OutputDir" -ForegroundColor Green
  Write-Host "Next steps:"
  Write-Host "  1. Create Python venv in $ApiOut\.venv and run: pip install ."
  Write-Host "  2. Create $ApiOut\.env from .env.iis.example with generated prod secrets & SMTP."
  Write-Host "  3. Run install-services.ps1 and install-iis-sites.ps1 as Administrator."
}
finally {
  Pop-Location
}
