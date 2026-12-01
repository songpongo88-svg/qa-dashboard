# QA failover current status

The production application remains Firestore-primary. Windows PostgreSQL is an inactive standby and must remain fail-closed until authentication, continuous replication, write authority, outage CRUD, and failback gates are independently verified.

Run the zero-Firestore-read Windows preflight first:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Invoke-QA-Failover-Windows-Preflight.ps1
```

Only a result of `QA_WINDOWS_PREFLIGHT=READY_FOR_EXPLICIT_RECONCILIATION_RUN` permits considering the separately reviewed reconciliation command. This preflight does not certify live sync, failover, failback, authentication readiness, or data parity.

Never enable `QA_FAILOVER` or local writes from this check. A candidate snapshot remains inactive even after successful reconciliation.
