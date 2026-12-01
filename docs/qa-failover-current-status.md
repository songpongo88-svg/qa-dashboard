# QA failover current status

The production application remains Firestore-primary. Windows PostgreSQL is an inactive standby and must remain fail-closed until authentication, continuous replication, write authority, outage CRUD, and failback gates are independently verified.

Run the zero-Firestore-read Windows preflight first:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Invoke-QA-Failover-Windows-Preflight.ps1
```

Only a result of `QA_WINDOWS_PREFLIGHT=READY_FOR_EXPLICIT_RECONCILIATION_RUN` permits considering the separately reviewed reconciliation command. This preflight does not certify live sync, failover, failback, authentication readiness, or data parity.

Never enable `QA_FAILOVER` or local writes from this check. A candidate snapshot remains inactive even after successful reconciliation.

Verify a PostgreSQL custom-format backup by restoring it into a disposable,
uniquely named local database and checking the expected QA structures:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Test-QA-Windows-Backup-Restore.ps1 -BackupPath <backup-file>
```

The verification database is removed after the test. The script uses the
existing DPAPI-protected local PostgreSQL credential and never prints it.
