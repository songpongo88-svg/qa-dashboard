[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$stageRoot = Join-Path $env:USERPROFILE 'Documents\QA_Backup\source-stage'
$requiredMarker = Join-Path $stageRoot '.qa-windows-private-signal-stage-commit'
$expectedMarker = 'b4edc5101285d3e85ccafaba9a076c3553756879'
$pacificDay = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId((Get-Date), 'Pacific Standard Time').ToString('yyyyMMdd')
$attemptMarkers = @(
  Join-Path $stageRoot ('.qa-parity-attempt-' + $pacificDay)
  Join-Path $stageRoot ('.qa-reconcile-attempt-' + $pacificDay)
)

$checks = [ordered]@{}
$checks.windows = [Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT
$checks.failover_off = -not $env:QA_FAILOVER -or $env:QA_FAILOVER -ceq 'OFF'
$checks.stage_root = Test-Path -LiteralPath $stageRoot -PathType Container
$checks.baseline_marker = $checks.stage_root -and (Test-Path -LiteralPath $requiredMarker -PathType Leaf) -and ([IO.File]::ReadAllText($requiredMarker).Trim() -ceq $expectedMarker)
$checks.node_pg_driver = Test-Path -LiteralPath (Join-Path $stageRoot 'node_modules\pg\package.json') -PathType Leaf
$checks.node = $null -ne (Get-Command node -ErrorAction SilentlyContinue)
$checks.gcloud = $null -ne (Get-Command gcloud.cmd -ErrorAction SilentlyContinue)
$checks.pg_dump = Test-Path -LiteralPath 'C:\Program Files\PostgreSQL\17\bin\pg_dump.exe' -PathType Leaf

$postgres = Get-CimInstance Win32_Service -Filter "Name='postgresql-x64-17'" -ErrorAction SilentlyContinue
$tunnel = Get-CimInstance Win32_Service -Filter "Name='Cloudflared'" -ErrorAction SilentlyContinue
$checks.postgres_running_auto = $null -ne $postgres -and $postgres.State -eq 'Running' -and $postgres.StartMode -eq 'Auto'
$checks.cloudflared_running_auto = $null -ne $tunnel -and $tunnel.State -eq 'Running' -and $tunnel.StartMode -eq 'Auto'

$listeners = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalPort -eq 5432)
$checks.postgres_loopback_only = $listeners.Count -gt 0 -and @($listeners | Where-Object { $_.LocalAddress -notin @('127.0.0.1', '::1') }).Count -eq 0
$checks.no_pacific_day_attempt = @($attemptMarkers | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf }).Count -eq 0
$checks.disk_free_10gb = (Get-PSDrive -Name C).Free -ge 10GB

$project = ''
if ($checks.gcloud) {
  $project = ((& gcloud.cmd config get-value project --quiet 2>$null) -join '').Trim()
}
$checks.gcloud_project = $project -ceq 'qa-dashboard-b0b5d'

$failed = @($checks.GetEnumerator() | Where-Object { -not $_.Value } | ForEach-Object Key)
$checks.GetEnumerator() | ForEach-Object {
  Write-Output ('QA_PREFLIGHT_{0}={1}' -f $_.Key.ToUpperInvariant(), $(if ($_.Value) { 'PASS' } else { 'FAIL' }))
}
Write-Output 'QA_PREFLIGHT_FIRESTORE_READS=0'
Write-Output 'QA_FAILOVER=OFF'
if ($failed.Count -eq 0) {
  Write-Output 'QA_WINDOWS_PREFLIGHT=READY_FOR_EXPLICIT_RECONCILIATION_RUN'
  exit 0
}
Write-Output ('QA_WINDOWS_PREFLIGHT=BLOCKED:' + ($failed -join ','))
exit 2
