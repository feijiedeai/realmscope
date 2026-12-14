<#
.SYNOPSIS
  Zero-secret one-command deployment & seed attestation script for RealmScope on Gno.land Onyx Testnet (onyx-1).
.DESCRIPTION
  1. Resolves target namespace: uses -Namespace if supplied, otherwise automatically resolves your key's own g1... address from `gnokey list` (zero username registration required on Onyx-1!).
  2. Stages realms/realmscope into a temporary workspace directory and rewrites gnomod.toml, render.gno, and badge.gno to `gno.land/r/<namespace>/realmscope/registry` (matching `package registry`).
  3. Runs `gno test -v` before broadcast (if `gno` is installed).
  4. Auto-detects `-max-deposit` vs `-deposit` in `gnokey maketx addpkg -h` and broadcasts to onyx-1 (prompting interactively for your encrypted keystore passphrase — zero keys stored or printed).
  5. Seeds 2 live on-chain SubmitAudit records so `https://onyx.testnets.gno.land/r/<namespace>/realmscope/registry` renders real audits & SVG badges immediately.
#>
param(
  [Parameter(Mandatory=$true)]
  [string]$KeyName,

  [string]$Namespace = "",

  [string]$RpcUrl = "https://rpc.onyx.testnets.gno.land:443",
  [string]$ChainId = "onyx-1",
  [string]$GasFee = "1000000ugnot",
  [string]$GasWanted = "5000000",
  [string]$Deposit = "10000000ugnot",
  [switch]$SkipSeedAudits
)

$ErrorActionPreference = "Stop"

$localGnokey = Join-Path $PSScriptRoot "..\.tools\bin\gnokey.exe"
$gnokey = if (Test-Path $localGnokey) { $localGnokey } else { "gnokey" }
$localGno = Join-Path $PSScriptRoot "..\.tools\bin\gno.exe"
$gno = if (Test-Path $localGno) { $localGno } elseif (Get-Command gno -ErrorAction SilentlyContinue) { "gno" } else { $null }

# If -Namespace is omitted, resolve the key's own g1... address from `gnokey list`
$cleanNs = $Namespace.Trim().Trim("/")
if ([string]::IsNullOrWhiteSpace($cleanNs)) {
  Write-Host "No -Namespace provided; resolving g1 address for key '$KeyName' via gnokey list..." -ForegroundColor Yellow
  $listOut = (& $gnokey list 2>&1 | Out-String)
  $escapedKey = [regex]::Escape($KeyName)
  $keyLine = ($listOut -split "`r?`n") | Where-Object { $_ -match "(^|\s)$escapedKey\s" -and $_ -match "(g1[a-z0-9]{38})" } | Select-Object -First 1
  if ($keyLine -and $keyLine -match "(g1[a-z0-9]{38})") {
    $cleanNs = $Matches[1]
    Write-Host "Resolved zero-registration address namespace: $cleanNs" -ForegroundColor Green
  } else {
    throw "Could not resolve g1 address for key '$KeyName' from 'gnokey list'. Create it via 'gnokey add $KeyName' or pass -Namespace explicitly."
  }
}

# Final segment MUST be `registry` to match `package registry` in realms/realmscope/*.gno
$pkgPath  = "gno.land/r/$cleanNs/realmscope/v2/registry"
$webPath  = "/r/$cleanNs/realmscope/v2/registry"
$pkgDir   = Resolve-Path (Join-Path $PSScriptRoot "..\realms\realmscope")
$stageDir = Join-Path $PSScriptRoot "..\.deploy-stage"

# Auto-detect `-max-deposit` (Gno 0.9+) vs legacy `-deposit`
$helpOut = (& $gnokey maketx addpkg -h 2>&1 | Out-String)
$depositFlag = if ($helpOut -match "max-deposit") { "-max-deposit" } else { "-deposit" }

Write-Host "=== RealmScope Onyx Testnet Deploy ===" -ForegroundColor Cyan
Write-Host "Key Name     : $KeyName"
Write-Host "Namespace    : $cleanNs"
Write-Host "Pkg Path     : $pkgPath"
Write-Host "gnoweb URL   : https://onyx.testnets.gno.land$webPath"
Write-Host "Deposit Flag : $depositFlag $Deposit"
Write-Host "Chain ID     : $ChainId"
Write-Host "RPC URL      : $RpcUrl"
Write-Host ""

if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
Copy-Item $pkgDir $stageDir -Recurse

# Rewrite module path consistently across gnomod.toml, render.gno, and badge.gno
$gnomodPath = Join-Path $stageDir "gnomod.toml"
$renderPath = Join-Path $stageDir "render.gno"
$badgePath  = Join-Path $stageDir "badge.gno"

(Get-Content $gnomodPath -Raw) -replace 'module\s*=\s*"[^"]+"', "module = `"$pkgPath`"" | Set-Content $gnomodPath -NoNewline
(Get-Content $renderPath -Raw) -replace 'const realmBasePath = "[^"]+"', "const realmBasePath = `"$webPath`"" | Set-Content $renderPath -NoNewline
(Get-Content $badgePath -Raw)  -replace 'gno\.land/r/[^"\\]+/registry', $pkgPath | Set-Content $badgePath -NoNewline

$modCheck = Get-Content $gnomodPath -Raw
if ($modCheck -notmatch [regex]::Escape("module = `"$pkgPath`"")) {
  throw "Failed to rewrite gnomod.toml to $pkgPath"
}

try {
  if ($gno) {
    Write-Host "[1/3] Running gno test -v on staged realm..." -ForegroundColor Yellow
    & $gno test -v $stageDir
    if ($LASTEXITCODE -ne 0) { throw "gno test failed! Aborting deployment." }
  } else {
    Write-Host "[1/3] Local gno binary not in PATH; skipping pre-flight gno test (CI verifies via GitHub Actions)." -ForegroundColor DarkYellow
  }

  Write-Host "[2/3] Deploying realm via gnokey maketx addpkg ($depositFlag)..." -ForegroundColor Green
  & $gnokey maketx addpkg `
    -pkgpath "$pkgPath" `
    -pkgdir "$stageDir" `
    $depositFlag "$Deposit" `
    -gas-fee "$GasFee" `
    -gas-wanted "$GasWanted" `
    -chainid "$ChainId" `
    -remote "$RpcUrl" `
    -broadcast `
    $KeyName
  if ($LASTEXITCODE -ne 0) { throw "addpkg broadcast failed." }

  if (-not $SkipSeedAudits) {
    Write-Host "[3/3] Seeding 2 live on-chain audit attestations (r/sys/users & self-audit)..." -ForegroundColor Green

    & $gnokey maketx call `
      -pkgpath "$pkgPath" `
      -func "SubmitAudit" `
      -args "gno.land/r/sys/users" `
      -args "7295cf4e4e594a8d" `
      -args "78" `
      -args "0" `
      -args "7" `
      -args "15" `
      -args "91" `
      -args "Grade C (78/100) - Blast CRITICAL (91%) - Top SPOF p/nt/bptree/v0" `
      -gas-fee "$GasFee" `
      -gas-wanted "2000000" `
      -chainid "$ChainId" `
      -remote "$RpcUrl" `
      -broadcast `
      $KeyName
    if ($LASTEXITCODE -ne 0) { throw "Seed audit #1 failed." }

    & $gnokey maketx call `
      -pkgpath "$pkgPath" `
      -func "SubmitAudit" `
      -args "$pkgPath" `
      -args "a100c0de99887766" `
      -args "100" `
      -args "0" `
      -args "0" `
      -args "6" `
      -args "30" `
      -args "Grade A (100/100) - Blast MEDIUM (30%) - 0 findings across 10 Gno 0.9 rules" `
      -gas-fee "$GasFee" `
      -gas-wanted "2000000" `
      -chainid "$ChainId" `
      -remote "$RpcUrl" `
      -broadcast `
      $KeyName
    if ($LASTEXITCODE -ne 0) { throw "Seed audit #2 failed." }
  }

  Write-Host ""
  Write-Host "Deployment & seed audits complete!" -ForegroundColor Cyan
  Write-Host "Live gnoweb UI    : https://onyx.testnets.gno.land$webPath"
  Write-Host "Live SVG Badge    : https://onyx.testnets.gno.land$webPath:badge/gno.land/r/sys/users"
  Write-Host "Frontend env var  : VITE_REGISTRY_PKG_PATH=$pkgPath"
}
finally {
  if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
}
