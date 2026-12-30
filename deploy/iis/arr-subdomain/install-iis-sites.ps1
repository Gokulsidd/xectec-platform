<#
.SYNOPSIS
  Creates the 3 isolated IIS reverse-proxy sites (Portal, Admin, API) using ARR + URL Rewrite
  and registers required allowedServerVariables.

.EXAMPLE
  .\install-iis-sites.ps1 -ReleaseDir "C:\XecTec\release" `
    -PortalHost "portal.xectec.app" `
    -AdminHost "admin.xectec.app" `
    -ApiHost "api.xectec.app"
#>

[CmdletBinding()]
param(
  [string]$ReleaseDir = "C:\XecTec\release",
  [Parameter(Mandatory = $true)][string]$PortalHost,
  [Parameter(Mandatory = $true)][string]$AdminHost,
  [Parameter(Mandatory = $true)][string]$ApiHost
)

$ErrorActionPreference = "Stop"
Import-Module WebAdministration

Write-Host "[1/3] Enabling IIS Application Request Routing (ARR) Proxy..." -ForegroundColor Yellow
Set-WebConfigurationProperty -PSPath "MACHINE/WEBROOT/APPHOST" `
  -Filter "system.webServer/proxy" -Name "enabled" -Value $true

Write-Host "[2/3] Allowing X-Forwarded server variables in URL Rewrite..." -ForegroundColor Yellow
foreach ($varName in @("HTTP_X_FORWARDED_PROTO", "HTTP_X_FORWARDED_HOST")) {
  $existing = Get-WebConfigurationProperty -PSPath "MACHINE/WEBROOT/APPHOST" `
    -Filter "system.webServer/rewrite/allowedServerVariables" -Name "." |
    Select-Object -ExpandProperty Collection |
    Where-Object { $_.name -eq $varName }
  if (-not $existing) {
    Add-WebConfigurationProperty -PSPath "MACHINE/WEBROOT/APPHOST" `
      -Filter "system.webServer/rewrite/allowedServerVariables" `
      -Name "." -Value @{ name = $varName }
  }
}

Write-Host "[3/3] Creating IIS Sites..." -ForegroundColor Yellow
$sites = @(
  @{ Name = "XecTecPortal"; Host = $PortalHost; Path = (Join-Path $ReleaseDir "iis-sites\portal") },
  @{ Name = "XecTecAdmin";  Host = $AdminHost;  Path = (Join-Path $ReleaseDir "iis-sites\admin") },
  @{ Name = "XecTecApi";    Host = $ApiHost;    Path = (Join-Path $ReleaseDir "iis-sites\api") }
)

foreach ($s in $sites) {
  if (-not (Test-Path $s.Path)) {
    throw "Site folder missing: $($s.Path). Run build-iis-release.ps1 first."
  }
  if (Test-Path "IIS:\Sites\$($s.Name)") {
    Write-Host "Site $($s.Name) already exists - updating physicalPath..." -ForegroundColor DarkYellow
    Set-ItemProperty "IIS:\Sites\$($s.Name)" -Name physicalPath -Value $s.Path
  }
  else {
    New-Website -Name $s.Name -PhysicalPath $s.Path -Port 80 -HostHeader $s.Host | Out-Null
    Write-Host "Created IIS Site $($s.Name) -> $($s.Host)" -ForegroundColor Green
  }
}

Write-Host "`nIIS sites configured! Bind your TLS/SSL certificates on port 443 for:" -ForegroundColor Green
Write-Host "  - https://$PortalHost"
Write-Host "  - https://$AdminHost"
Write-Host "  - https://$ApiHost"
