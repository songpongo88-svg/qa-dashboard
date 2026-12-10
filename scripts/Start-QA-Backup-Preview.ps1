[CmdletBinding()]
param([switch]$Check)

$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1')
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$psql = Join-Path $env:ProgramFiles 'PostgreSQL\17\bin\psql.exe'
$credentialPath = Join-Path $env:USERPROFILE 'Documents\QA_Backup\automation\.secrets\postgres-password.dpapi.txt'
$queryPath = Join-Path $PSScriptRoot 'qa-backup-preview.sql'
$serverPath = Join-Path $PSScriptRoot '..\server\qaBackupPreview.js'
foreach ($path in @($psql, $credentialPath, $queryPath, $serverPath)) {
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required local preview file not found: $path" }
}

$previousPassword = $env:PGPASSWORD
$previousEncoding = $env:PGCLIENTENCODING
$previousTimeout = $env:PGCONNECT_TIMEOUT
$previousConsoleEncoding = [Console]::OutputEncoding
$utf8 = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
$secure = (Get-Content -LiteralPath $credentialPath -Raw).Trim() | ConvertTo-SecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)

try {
  try {
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    $env:PGCLIENTENCODING = 'UTF8'
    $env:PGCONNECT_TIMEOUT = '4'
    $snapshot = & $psql -X -w -q -t -A -h 127.0.0.1 -p 5432 -U postgres -d qa_dashboard_lab -v ON_ERROR_STOP=1 -f $queryPath
    if ($LASTEXITCODE -ne 0 -or -not $snapshot) { throw 'Unable to load a local QA snapshot.' }
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    $env:PGCLIENTENCODING = $previousEncoding
    $env:PGCONNECT_TIMEOUT = $previousTimeout
  }

  if ($Check) { $snapshot | & $node $serverPath --check }
  else { $snapshot | & $node $serverPath }
  if ($LASTEXITCODE -ne 0) { throw 'QA Backup Preview did not start.' }
} finally {
  $env:PGPASSWORD = $previousPassword
  [Console]::OutputEncoding = $previousConsoleEncoding
}
