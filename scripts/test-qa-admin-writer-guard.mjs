import assert from 'node:assert/strict';
import {assertQaAdminWriterSafe} from './qa-admin-writer-guard.mjs';
assert.deepEqual(assertQaAdminWriterSafe({script:'fixture',dryRun:true}),{dryRun:true,directWrite:false});
assert.throws(()=>assertQaAdminWriterSafe({script:'fixture',env:{QA_FAILOVER:'ON'}}),/FAILOVER_NOT_OFF/);
assert.throws(()=>assertQaAdminWriterSafe({script:'fixture',env:{QA_FAILOVER:'OFF',QA_ADMIN_FIRESTORE_WRITE_APPROVAL:'yes'}}),/DIRECT_FIRESTORE_WRITE_DISABLED/);
console.log('PASS admin writer guard: dry-run only; direct Firestore writes have no bypass');
