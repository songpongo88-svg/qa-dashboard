import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {QA_SYNC_DATASETS} from '../server/qaLiveMirrorStage.js';

const script=fileURLToPath(new URL('./check-qa-no-billing-source-writers.mjs',import.meta.url));
const expectedAuthorizationCollections=[
  'qa_user_profiles',
  'qa_user_sessions',
  'qa_user_session_controls',
  'qa_role_permissions',
  'qa_user_permission_overrides',
];

const report=JSON.parse(execFileSync(process.execPath,[script,'--json'],{encoding:'utf8'}));
const {authorizationCoverage}=report;
assert.deepEqual(authorizationCoverage.requiredCollections,expectedAuthorizationCollections);
assert.deepEqual(authorizationCoverage.snapshotCoveredCollections,
  expectedAuthorizationCollections.filter(collection=>QA_SYNC_DATASETS.includes(collection)));
assert.deepEqual(authorizationCoverage.missingSnapshotCollections,
  expectedAuthorizationCollections.filter(collection=>!QA_SYNC_DATASETS.includes(collection)));
assert.equal(authorizationCoverage.productionAuthorizationCertified,false);
const coverageStatus=authorizationCoverage.missingSnapshotCollections.length
  ? 'MISSING_COLLECTIONS' : 'COVERED_NOT_VERIFIED';
assert.equal(authorizationCoverage.status,coverageStatus);
assert.equal(report.status,'BLOCKED');
assert.equal(report.failoverEnabled,false);

const lines=execFileSync(process.execPath,[script],{encoding:'utf8'}).split(/\r?\n/);
assert.ok(lines.includes('QA_AUTHORIZATION_SNAPSHOT_COVERAGE='+coverageStatus));
assert.deepEqual(lines.filter(line=>line.startsWith('QA_AUTHORIZATION_MISSING_SNAPSHOT_COLLECTION=')),
  authorizationCoverage.missingSnapshotCollections.map(collection=>'QA_AUTHORIZATION_MISSING_SNAPSHOT_COLLECTION='+collection));
assert.ok(lines.includes('QA_PRODUCTION_AUTHORIZATION_CERTIFIED=NO'));
assert.ok(lines.includes('QA_FAILOVER=OFF'));
console.log('PASS: current authorization collection coverage is reported independently of production authorization.');
