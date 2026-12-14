<#
.SYNOPSIS
  Zero-secret one-command deployment script for RealmScope v2 (registry + demo_consumer) on Gno Mainnet (gnoland-1).
.DESCRIPTION
  1. Reuses your existing gnokey key (resolving its g1... address automatically if -Namespace is omitted, zero username fee required).
  2. Checks mainnet balance on https://rpc.gno.land before broadcasting.
  3. Stages realms/realmscope and realms/demo_consumer in a temporary folder, rewriting paths to gno.land/r/<namespace>/realmscope/v2/{registry,demo_consumer} without touching git-tracked files.
  4. Deploys v2/registry first, polls https://gpas.gno.land until GPAS reports passed + live vm/qfile, then deploys v2/demo_consumer and waits for GPAS passed.
  5. Seeds live SubmitAudit attestations and runs ExecuteGuardedAction, then prints the two DoraHacks BUIDL submission lines.
#>
param(
  [Parameter(Mandatory=$true)]
  [string]$KeyName,

  [string]$Namespace = "",
  [string]$RpcUrl = "https://rpc.gno.land:443",
  [string]$ChainId = "gnoland-1",
  [string]$GasFee = "1000000ugnot",
  [string]$GasWanted = "800000000",
  [string]$Deposit = "15000000ugnot",
  [switch]$SkipSeedAudits
)

$ErrorActionPreference = "Stop"

$localGnokey = Join-Path $PSScriptRoot "..\.tools\bin\gnokey.exe"
$gnokey = if (Test-Path $localGnokey) { $localGnokey } else { "gnokey" }
$gpasUrl = "https://gpas.gno.land"
$gnowebUrl = "https://gno.land"

# Resolve g1 address if -Namespace omitted (zero-registration address namespace)
$cleanNs = $Namespace.Trim().Trim("/")
$keyAddr = ""
$listOut = (& $gnokey list 2>&1 | Out-String)
$escapedKey = [regex]::Escape($KeyName)
$keyLine = ($listOut -split "`r?`n") | Where-Object { $_ -match "(^|\s)$escapedKey\s" -and $_ -match "(g1[a-z0-9]{38})" } | Select-Object -First 1
if ($keyLine -and $keyLine -match "(g1[a-z0-9]{38})") {
  $keyAddr = $Matches[1]
}
if ([string]::IsNullOrWhiteSpace($cleanNs)) {
  if (-not $keyAddr) {
    throw "Could not resolve g1 address for key '$KeyName' from 'gnokey list'. Pass -Namespace explicitly or create the key first."
  }
  $cleanNs = $keyAddr
  Write-Host "Resolved zero-registration mainnet namespace: $cleanNs" -ForegroundColor Green
}

$regPath   = "gno.land/r/$cleanNs/realmscope/v2/registry"
$consPath  = "gno.land/r/$cleanNs/realmscope/v2/demo_consumer"
$regWeb    = "/r/$cleanNs/realmscope/v2/registry"
$consWeb   = "/r/$cleanNs/realmscope/v2/demo_consumer"
$stageRoot = Join-Path $PSScriptRoot "..\.deploy-mainnet-stage"
$regStage  = Join-Path $stageRoot "registry"
$consStage = Join-Path $stageRoot "demo_consumer"

$helpOut = (& $gnokey maketx addpkg -h 2>&1 | Out-String)
$depositFlag = if ($helpOut -match "max-deposit") { "-max-deposit" } else { "-deposit" }

function Wait-MainnetGpas {
  param([string]$PkgPath)
  Write-Host "Polling $gpasUrl for $PkgPath (every 15s)..." -ForegroundColor Yellow
  for ($i = 1; $i -le 32; $i++) {
    try {
      $url = "$gpasUrl/?path=$([uri]::EscapeDataString($PkgPath))"
      $resp = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 15
      $plain = ($resp.Content -replace '<[^>]+>', ' ') -replace '\s+', ' '
      if ($plain -match 'does not compile|rejected|failed') {
        throw "Mainnet GPAS rejected ${PkgPath}: $plain"
      }
      if ($plain -match '\bpassed\b|\benabled\b|\bapproved\b') {
        Write-Host "  [poll $i] GPAS PASSED for $PkgPath!" -ForegroundColor Green
        return
      }
      Write-Host "  [poll $i] Pending GPAS approval..."
    } catch {
      Write-Host "  [poll $i] Waiting for GPAS index ($($_.Exception.Message))..."
    }
    Start-Sleep -Seconds 15
  }
  throw "Timed out waiting for GPAS approval of $PkgPath"
}

Write-Host "=== RealmScope Gno Mainnet (gnoland-1) Deploy ===" -ForegroundColor Cyan
Write-Host "Key Name      : $KeyName ($keyAddr)"
Write-Host "Namespace     : $cleanNs"
Write-Host "Registry Path : $regPath"
Write-Host "Consumer Path : $consPath"
Write-Host "Chain ID      : $ChainId"
Write-Host "RPC URL       : $RpcUrl"
Write-Host ""

if (Test-Path $stageRoot) { Remove-Item $stageRoot -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stageRoot | Out-Null
Copy-Item (Resolve-Path (Join-Path $PSScriptRoot "..\realms\realmscope")) $regStage -Recurse
Copy-Item (Resolve-Path (Join-Path $PSScriptRoot "..\realms\demo_consumer")) $consStage -Recurse
Get-ChildItem $stageRoot -Recurse -Filter "*_test.gno" | Remove-Item -Force

# Rewrite staged files cleanly (never touches git-tracked files)
foreach ($file in (Get-ChildItem $stageRoot -Recurse -File)) {
  $raw = Get-Content $file.FullName -Raw
  $updated = $raw `
    -replace 'gno\.land/r/nym-realmscope001/realmscope/v2/registry', $regPath `
    -replace 'gno\.land/r/nym-realmscope001/realmscope/v2/demo_consumer', $consPath `
    -replace '/r/nym-realmscope001/realmscope/v2/registry', $regWeb `
    -replace '/r/nym-realmscope001/realmscope/v2/demo_consumer', $consWeb
  Set-Content -Path $file.FullName -Value $updated -NoNewline
}

try {
  Write-Host "[1/4] Deploying v2/registry via gnokey maketx addpkg ($depositFlag)..." -ForegroundColor Green
  & $gnokey maketx addpkg `
    -pkgpath "$regPath" `
    -pkgdir "$regStage" `
    $depositFlag "$Deposit" `
    -gas-fee "$GasFee" `
    -gas-wanted "$GasWanted" `
    -chainid "$ChainId" `
    -remote "$RpcUrl" `
    -broadcast `
    $KeyName
  if ($LASTEXITCODE -ne 0) { throw "Registry addpkg failed." }

  Wait-MainnetGpas -PkgPath $regPath

  Write-Host "[2/4] Deploying v2/demo_consumer via gnokey maketx addpkg ($depositFlag)..." -ForegroundColor Green
  & $gnokey maketx addpkg `
    -pkgpath "$consPath" `
    -pkgdir "$consStage" `
    $depositFlag "$Deposit" `
    -gas-fee "$GasFee" `
    -gas-wanted "$GasWanted" `
    -chainid "$ChainId" `
    -remote "$RpcUrl" `
    -broadcast `
    $KeyName
  if ($LASTEXITCODE -ne 0) { throw "Consumer addpkg failed." }

  Wait-MainnetGpas -PkgPath $consPath

  if (-not $SkipSeedAudits) {
    Write-Host "[3/4] Seeding live mainnet SubmitAudit attestations..." -ForegroundColor Green
    & $gnokey maketx call `
      -pkgpath "$regPath" `
      -func "SubmitAudit" `
      -args "gno.land/r/sys/users" `
      -args "7295cf4e4e594a8d" `
      -args "78" -args "0" -args "7" -args "15" -args "91" `
      -args "Grade C (78/100) · Blast CRITICAL (91%) · Verified on gnoland-1" `
      -gas-fee "200000ugnot" -gas-wanted "200000000" `
      -chainid "$ChainId" -remote "$RpcUrl" -broadcast $KeyName
    if ($LASTEXITCODE -ne 0) { throw "Seed audit #1 failed." }

    & $gnokey maketx call `
      -pkgpath "$regPath" `
      -func "SubmitAudit" `
      -args "$regPath" `
      -args "69bbb48331c65435" `
      -args "100" -args "0" -args "0" -args "9" -args "33" `
      -args "Grade A (100/100) · Blast MEDIUM (33%) · Verified on gnoland-1" `
      -gas-fee "200000ugnot" -gas-wanted "200000000" `
      -chainid "$ChainId" -remote "$RpcUrl" -broadcast $KeyName
    if ($LASTEXITCODE -ne 0) { throw "Seed audit #2 failed." }

    Write-Host "[4/4] Running cross-realm ExecuteGuardedAction circuit breaker..." -ForegroundColor Green
    & $gnokey maketx call `
      -pkgpath "$consPath" `
      -func "ExecuteGuardedAction" `
      -args "gno.land/r/sys/users" -args "70" `
      -gas-fee "200000ugnot" -gas-wanted "200000000" `
      -chainid "$ChainId" -remote "$RpcUrl" -broadcast $KeyName
    if ($LASTEXITCODE -ne 0) { throw "ExecuteGuardedAction failed." }
  }

  Write-Host ""
  Write-Host "=== DORAHACKS BUIDL TOP PASTE LINES ===" -ForegroundColor Cyan
  Write-Host "Mainnet deployment link: $gnowebUrl$regWeb"
  Write-Host "Mainnet realm or package path: $regPath"
  Write-Host "Companion consumer link: $gnowebUrl$consWeb"
}
finally {
  if (Test-Path $stageRoot) { Remove-Item $stageRoot -Recurse -Force }
}
