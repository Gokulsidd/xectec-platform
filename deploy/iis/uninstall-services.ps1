<#
.SYNOPSIS
  Stops and removes all 4 XecTec NSSM Windows Services cleanly.
#>

[CmdletBinding()]
param(
  [string]$NssmPath = "nssm.exe"
)

foreach ($svc in @("XecTecAdmin", "XecTecPortal", "XecTecControlPlaneWorker", "XecTecControlPlaneAPI")) {
  Write-Host "Removing service $svc..." -ForegroundColor Yellow
  & $NssmPath stop $svc 2>$null | Out-Null
  & $NssmPath remove $svc confirm 2>$null | Out-Null
}

Write-Host "All XecTec NSSM services removed." -ForegroundColor Green
