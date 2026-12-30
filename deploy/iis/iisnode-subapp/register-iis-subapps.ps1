<#
.SYNOPSIS
  Automates IIS Manager setup under Sites -> Default Web Site on XECTECAPPSERVER:
    1. Creates dedicated 'No Managed Code' Application Pools:
         - XecTecPortalPool
         - XecTecAdminPool
    2. Registers IIS Applications under Default Web Site:
         - /XecTecPortal -> $PortalPath (default C:\inetpub\wwwroot\XecTecPortal)
         - /XecTecAdmin  -> $AdminPath  (default C:\inetpub\wwwroot\XecTecAdmin)
    3. Applies least-privilege NTFS permissions (Read+Execute on app root,
       Modify on iisnode\ log directory).

.NOTES
  Run in an elevated (Administrator) PowerShell prompt AFTER extracting
  XecTecPortal_<timestamp>.zip and XecTecAdmin_<timestamp>.zip into their folders.
#>

[CmdletBinding()]
param(
  [string]$SiteName = "Default Web Site",
  [string]$PortalAlias = "XecTecPortal",
  [string]$PortalPath = "C:\inetpub\wwwroot\XecTecPortal",
  [string]$AdminAlias = "XecTecAdmin",
  [string]$AdminPath = "C:\inetpub\wwwroot\XecTecAdmin"
)

$ErrorActionPreference = "Stop"
Import-Module WebAdministration

$apps = @(
  @{ Alias = $PortalAlias; Pool = "${PortalAlias}Pool"; Path = $PortalPath },
  @{ Alias = $AdminAlias;  Pool = "${AdminAlias}Pool";  Path = $AdminPath }
)

foreach ($app in $apps) {
  if (-not (Test-Path (Join-Path $app.Path "server.js"))) {
    throw "Missing server.js in $($app.Path). Extract the ZIP archive first."
  }
  if (-not (Test-Path (Join-Path $app.Path "web.config"))) {
    throw "Missing web.config in $($app.Path). Extract the ZIP archive first."
  }

  # 1. Create or configure No Managed Code Application Pool
  $poolPath = "IIS:\AppPools\$($app.Pool)"
  if (-not (Test-Path $poolPath)) {
    Write-Host "Creating App Pool: $($app.Pool) (No Managed Code)..." -ForegroundColor Cyan
    New-WebAppPool -Name $app.Pool | Out-Null
  }
  else {
    Write-Host "App Pool $($app.Pool) already exists - updating settings..." -ForegroundColor DarkYellow
  }
  Set-ItemProperty $poolPath -Name managedRuntimeVersion -Value ""
  Set-ItemProperty $poolPath -Name managedPipelineMode -Value "Integrated"
  Set-ItemProperty $poolPath -Name startMode -Value "AlwaysRunning"
  Set-ItemProperty $poolPath -Name processModel.idleTimeout -Value ([TimeSpan]::FromMinutes(0))

  # 2. Register or update IIS Application under Default Web Site
  $iisAppPath = "IIS:\Sites\$SiteName\$($app.Alias)"
  if (-not (Test-Path $iisAppPath)) {
    Write-Host "Creating IIS Application: /$($app.Alias) under '$SiteName' -> $($app.Path)" -ForegroundColor Cyan
    New-WebApplication -Site $SiteName -Name $app.Alias -PhysicalPath $app.Path -ApplicationPool $app.Pool | Out-Null
  }
  else {
    Write-Host "Updating IIS Application: /$($app.Alias) -> $($app.Path)" -ForegroundColor DarkYellow
    Set-ItemProperty $iisAppPath -Name physicalPath -Value $app.Path
    Set-ItemProperty $iisAppPath -Name applicationPool -Value $app.Pool
  }

  # 3. Least-privilege NTFS permissions for the App Pool identity
  $identity = "IIS AppPool\$($app.Pool)"
  $iisnodeLogDir = Join-Path $app.Path "iisnode"
  New-Item -ItemType Directory -Force -Path $iisnodeLogDir | Out-Null

  Write-Host "Granting Read & Execute to $identity on $($app.Path)..." -ForegroundColor Gray
  & icacls.exe $app.Path /grant "${identity}:(OI)(CI)(RX)" /T /Q | Out-Null
  Write-Host "Granting Modify to $identity on $iisnodeLogDir (for iisnode logs)..." -ForegroundColor Gray
  & icacls.exe $iisnodeLogDir /grant "${identity}:(OI)(CI)(M)" /T /Q | Out-Null
}

Write-Host "`nIIS Applications configured cleanly under '$SiteName'!" -ForegroundColor Green
Write-Host "  - https://<your-domain>/$PortalAlias/"
Write-Host "  - https://<your-domain>/$AdminAlias/"
