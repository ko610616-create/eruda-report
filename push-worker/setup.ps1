param(
 [Parameter(Mandatory=$true)][string]$CredentialPath,
 [Parameter(Mandatory=$true)][string]$OwnerUid,
 [switch]$Start
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js LTS first.' }
$version = & node -p "Number(process.versions.node.split('.')[0])"
if ([int]$version -lt 20) { throw 'Node.js 20 or newer required.' }
$cred = (Resolve-Path -LiteralPath $CredentialPath).Path
if ($cred.StartsWith($PSScriptRoot,[System.StringComparison]::OrdinalIgnoreCase)) { throw 'Keep credentials outside the repository.' }
$env:GOOGLE_APPLICATION_CREDENTIALS = $cred
$env:ERUDA_OWNER_UID = $OwnerUid
$env:ERUDA_PUSH_STATE_DIR = Join-Path $env:LOCALAPPDATA 'ErudaPush'
if (-not (Test-Path (Join-Path $PSScriptRoot 'node_modules/firebase-admin'))) {
 & npm.cmd install firebase-admin --no-audit --no-fund
 if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
}
& node preflight.mjs
if ($LASTEXITCODE -ne 0) { throw 'Preflight failed.' }
if ($Start) {
 Write-Host 'Starting sender. Verify rules and client activation before using -Start.'
 & node sender.mjs
} else { Write-Host 'Preflight only. No notifications sent. Use -Start only after security and activation tests.' }
