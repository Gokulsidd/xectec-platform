<#
.SYNOPSIS
  Cleanly stops and removes the 2 XecTec Control Plane backend NSSM services.
#>

[CmdletBinding()]
param(
  [string]$NssmPath = "nssm.exe"
)

foreach ($svc in @("XecTecControlPlaneWorker", "XecTecControlPlaneAPI")) {
  Write-Host "Removing service $svc..." -ForegroundColor Yellow
  & $NssmPath stop $svc 2>$null | Out-Null
  & $NssmPath remove $svc confirm 2>$null | Out-Null
}

Write-Host "Backend NSSM services removed." -ForegroundColor Green
