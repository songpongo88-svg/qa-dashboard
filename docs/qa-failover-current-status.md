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

## 2 December 2026 — Windows reconciliation evidence (21:47–21:54 Bangkok)

- Zero-read Windows preflight passed every gate: PostgreSQL 17 and Cloudflared were running/automatic, PostgreSQL listened on loopback only, the frozen baseline marker matched, disk space was sufficient, the Google project was `qa-dashboard-b0b5d`, and `QA_FAILOVER=OFF`. Preflight Firestore reads: **0**.
- A pre-reconciliation PostgreSQL custom-format backup restored successfully into a disposable database: 7,126 source documents, 684 evaluations, 570 historical rows, 32 tables, 42 indexes, SHA-256 `FB69BE942764F0D960F28839459795099F5846D1CD69A0C49E1826BB57B72B1B`.
- One guarded authoritative capture completed at source read time `2026-12-02T14:49:43.994Z`: 2,769 documents across all 11 staged datasets, 42 API requests, 2,769 estimated reads, and 684 original-score candidates. The durable daily ledger and advisory lock remained enabled; no retry was made.
- Before reconciliation, the local mirror contained 2,230 paths from those 11 collections: 540 source paths were missing and one local path was extra. The largest gap was 520 `qa_user_sessions` documents.
- The verified snapshot was transactionally upserted into the inactive local mirror. Post-sync path comparison is 2,769 authoritative paths, zero missing paths and one preserved extra path. The extra path was not deleted because hard-delete authority is not yet certified. Total local source documents are now 7,666.
- A post-sync backup restored successfully: 7,666 source documents, 684 evaluations, 570 historical rows, 32 tables, 42 indexes, SHA-256 `4353A8162B43C0A33C8B0027409077BE83A1E4BF31045644514CE42B4C6A7EB6`.
- Offline writer discovery still reports 11 known core writers plus 36 additional candidate files. `QA_NO_BILLING_MIRROR_STATUS=BLOCKED` and `QA_NO_BILLING_GUARANTEE=NOT_PROVEN` remain in force.
- Safety result: standby mode remains `disabled`, `write_frozen=true`, the candidate snapshot is not approved for failover, and `QA_FAILOVER=OFF`. Automatic failover, outage writes, delivery, failback and Production deployment are blocked until writer interception, hard-delete reconciliation, authentication/Storage coverage, fencing and replay tests pass.

## Hard-delete authority checkpoint

- The single extra local path was an expired, non-persistent `qa_evaluation_progress` record (`workflowEdit=false`, mode `evaluation`) last updated on 9 November 2026. It was absent from the complete authoritative 11-dataset snapshot and had expired on the same day.
- The record was not discarded. A transaction first copied its path, path hash, complete original JSON, original hash, source provenance, export batch, authoritative snapshot ID/read time and reason into the private `qa_failover_v1.hard_delete_evidence` table, then removed it from the active local mirror.
- The transaction verified standby mode `disabled`, `write_frozen=true`, an unapproved authoritative snapshot, an expired transient record and source absence before deletion. It rolled back on any mismatch.
- Post-transaction path parity for the 11 staged collections is 2,769 authoritative paths, zero missing and zero extra. The evidence row remains reversible and is inaccessible to `PUBLIC`.
- This closes only the identified stale transient path. It does not certify general hard-delete replication; all-writer interception and durable delete events remain required before failover.

## 3 December 2026 — fenced delivery and replay staging checkpoint

- The 36 additional writer candidates are classified deterministically as 28 runtime writers and 8 admin/build writers. Direct admin Firestore execution is fail-closed; this classification is not yet proof that all 28 runtime writers are routed through the gateway.
- A private authority fence now defaults to source-only and requires writer, parity, authentication, Storage, delete and replay gates before local authority. Epoch and expiring lease checks reject stale or split-brain local writes; `failback_draining` rejects new mutations.
- The Source→Local outbox now requires independent source confirmation, including a verified tombstone for deletes, before delivery. Delivery uses bounded `SKIP LOCKED` leases, signed receipts, idempotent acknowledgement and retry backoff.
- A separate Local→Source failback outbox now durably records locally authoritative mutations. Its PostgreSQL 17 integration test proves idempotent staging, bounded leases, signed source replay acknowledgement and duplicate-ack safety.
- A no-network outage-stage test exercised evaluation save, appeal submission, report creation and progress deletion under local authority with zero source writes, then verified idempotent retries and write blocking during failback drain. This is a server orchestration proof, not production browser E2E.
- The Trusted Mutation Gateway remains internal staging code with no HTTP route, timer, production credential, cloud client or activated Windows transport. `QA_FAILOVER=OFF`; runtime writer wiring, Auth/Storage integration, live continuous sync, browser E2E and final production deployment remain blocked.

## 9 December 2026 — read-only Windows operator preview

Run the preview with the Windows account that owns the existing backup credential.

```powershell
powershell -NoLogo -NoProfile -File .\scripts\Start-QA-Backup-Preview.ps1
```

The launcher queries the existing local mirror in a bounded read-only transaction
and opens a loopback-only browser session. It shows projected evaluation and
appeal summaries, with month and case filters. The displayed timestamp is the
latest local import across those datasets. Late source changes and hard deletes
may be absent. Close the launcher or reopen it after 30 minutes for a new session.

The operator preview uses the existing DPAPI-protected local credential to
read PostgreSQL once. The HTTP server receives projected rows only. No browser
cache, upload, Firestore request, or public route is required.

The current global role/session snapshot omits
`qa_user_permission_overrides`. The audit reports that gap without treating
snapshot coverage as proof of current authorization. Shared access needs
current role overrides, session revocation and enforceable per-user scope.

The transaction helper for local mutations and failback replay now fences the
authority epoch and lease inside the database transaction. It commits the
domain change and replay record together, and the isolated PostgreSQL tests
exercise rollback and duplicate requests. Live writer routing and end-to-end
failback still need verification before this can serve production.

## 10 December 2026 — standby sign-in staging

A private PostgreSQL 17 test implementation validates an enrolled account
without Firestore. It uses randomly salted scrypt password digests, an opaque
session token stored only as a SHA-256 digest, one session per account, and a
30-second explicit takeover. The old token is revoked on takeover. It rejects
stale authority, suspended accounts, expired access and idle sessions,
unaccepted terms, and sessions from a superseded credential revision.

The service only accepts disposable CI databases and has no browser or
production route. It verifies account identity and the local session. Feature
permissions and record scope still require separately verified current
authorization, including individual overrides. A separate authority handoff
for sessions must prevent simultaneous Firestore and PostgreSQL sessions.

Read-only inspection of the connected Supabase migration tables found 23
QA profiles, zero QA password credentials, zero shadow sessions and zero
shadow revocations. Profile presence alone cannot enroll an account. The
existing owner quota recovery on main remains separately scoped. QA Sparks
credentials and settings have not been changed.
