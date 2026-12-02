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

## 2 December 2026 — evening checkpoint (Bangkok)

- GitHub Actions run 46837073198 passed both no-network-unit and isolated-postgres jobs on commit 77e9e03.
- The offline inventory returned 11 known core collections and 36 additional candidate files. These are candidates, not certified unique collections or proof of intercepted writes. Review authentication, locking, password reset, coaching, schedules, announcements, admin scripts and other writers before cutover.
- No new Windows reconciliation evidence was present in PR #273 at this checkpoint. A clock passing the Pacific reset is not evidence of a completed reconciliation or available quota. The previously reported 7,114 documents are not proof of full parity.
- Next operator gate: run the existing Windows zero-read preflight, use only the previously reviewed bounded reconciliation procedure if eligible, and record source counts, local counts, missing/extra paths, read ledger, backup hash and restore results. Stop on quota or mismatch; preserve the frozen baseline.
- No production deployment, schema change, credentials change or failover activation is authorized by this checkpoint. Keep QA_FAILOVER=OFF until all gates pass.
