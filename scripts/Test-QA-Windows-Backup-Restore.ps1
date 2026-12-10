[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$BackupPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$db = 'qa_restore_verify_' + (Get-Date -Format 'yyyyMMdd_HHmmss')
$created = $false
$password = $null

function Fail([string]$code) {
  Write-Output ('QA_BACKUP_RESTORE_VERIFY=' + $code)
  throw $code
}

try {
  $resolved = (Resolve-Path -LiteralPath $BackupPath -ErrorAction Stop).Path
  if ([IO.Path]::GetExtension($resolved) -notin @('.backup','.dump')) { Fail 'UNSUPPORTED_ARCHIVE' }
  $item = Get-Item -LiteralPath $resolved
  if ($item.Length -lt 1MB) { Fail 'ARCHIVE_TOO_SMALL' }

  $bin = 'C:\Program Files\PostgreSQL\17\bin'
  $psql = Join-Path $bin 'psql.exe'
  $restore = Join-Path $bin 'pg_restore.exe'
  if (-not (Test-Path -LiteralPath $psql) -or -not (Test-Path -LiteralPath $restore)) {
    Fail 'POSTGRESQL_17_TOOLS_MISSING'
  }
  $secret = Join-Path $env:USERPROFILE 'Documents\QA_Backup\automation\.secrets\postgres-password.dpapi.txt'
  if (-not (Test-Path -LiteralPath $secret)) { Fail 'WINDOWS_PROTECTED_PASSWORD_MISSING' }
  $secure = Get-Content -LiteralPath $secret -Raw | ConvertTo-SecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  $env:PGPASSWORD = $password

  $exists = & $psql -X -w -h 127.0.0.1 -p 5432 -U postgres -d postgres -A -t `
    -c "select 1 from pg_database where datname='$db'"
  if ($LASTEXITCODE -ne 0 -or $exists) { Fail 'TEMP_DATABASE_NAME_COLLISION' }
  & $psql -X -w -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 `
    -c "create database $db" 1>$null
  if ($LASTEXITCODE -ne 0) { Fail 'TEMP_DATABASE_CREATE_FAILED' }
  $created = $true

  & $restore -w -h 127.0.0.1 -p 5432 -U postgres -d $db --no-owner --no-acl `
    --exit-on-error $resolved 1>$null
  if ($LASTEXITCODE -ne 0) { Fail 'PG_RESTORE_FAILED' }

  $sql = @"
select
 (select count(*) from qa_migration_lab.source_documents),
 (select count(*) from qa_migration_lab.source_documents where document_path like 'qa_evaluations/%'),
 (select count(*) from qa_migration_lab.historical_qa_excel_rows),
 (select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')),
 (select count(*) from pg_indexes where schemaname not in ('pg_catalog','information_schema'));
"@
  $summary = & $psql -X -w -h 127.0.0.1 -p 5432 -U postgres -d $db -A -F ',' -t `
    -v ON_ERROR_STOP=1 -c $sql
  if ($LASTEXITCODE -ne 0 -or "$summary" -notmatch '^\d+,\d+,\d+,\d+,\d+$') {
    Fail 'RESTORED_STRUCTURE_INVALID'
  }
  $values = "$summary".Trim().Split(',') | ForEach-Object { [long]$_ }
  if ($values[0] -lt 6968 -or $values[1] -lt 558 -or $values[2] -lt 570 -or
      $values[3] -lt 20 -or $values[4] -lt 20) {
    Fail 'RESTORED_COUNTS_BELOW_VERIFIED_FLOOR'
  }
  Write-Output ('QA_RESTORE_DOCUMENTS=' + $values[0])
  Write-Output ('QA_RESTORE_EVALUATIONS=' + $values[1])
  Write-Output ('QA_RESTORE_HISTORICAL_EXCEL=' + $values[2])
  Write-Output ('QA_RESTORE_TABLES=' + $values[3])
  Write-Output ('QA_RESTORE_INDEXES=' + $values[4])
  Write-Output ('QA_RESTORE_SHA256=' + (Get-FileHash -LiteralPath $resolved -Algorithm SHA256).Hash)
  Write-Output 'QA_BACKUP_RESTORE_VERIFY=PASS'
} catch {
  if ($_.Exception.Message -notlike 'QA_*') {
    Write-Output 'QA_BACKUP_RESTORE_VERIFY=FAILED_CLOSED'
  }
  exit 2
} finally {
  if ($created -and $db -match '^qa_restore_verify_\d{8}_\d{6}$') {
    & $psql -X -w -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 `
      -c "drop database $db" 1>$null 2>$null
  }
  $password = $null
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}
