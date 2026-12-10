import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createQaStandbyAuth, hashQaStandbyPassword } from '../server/qaStandbyAuthStage.js';

if (process.env.QA_PG_ISOLATED_TEST !== '1' || !process.env.QA_TEST_DATABASE_URL) {
  throw new Error('isolated PostgreSQL required');
}

const { Pool } = await import('pg');
const pool = new Pool({ connectionString: process.env.QA_TEST_DATABASE_URL });
const env = { QA_PG_ISOLATED_TEST: '1', QA_CORE_PRIVATE_OUTBOX_STAGING: '1' };
const username = 'qa-standby-fixture-' + randomUUID().slice(0, 8);
const password = 'synthetic QA auth fixture password';
const role = 'Quality Assurance';
const requiredTermsRevision = 'fixture-accepted-1';
const leaseId = randomUUID();
let epoch = 11;

const denied = error => error?.code === 'qa_standby_auth_denied' ||
  error?.message === 'qa_standby_auth_denied';

try {
  const { rows: [{ database_name: databaseName }] } = await pool.query(
    'SELECT current_database() AS database_name',
  );
  assert.match(databaseName, /^qa_cutover_ci_[a-z0-9_]+$/, 'use a disposable QA fixture database');
  for (const migration of [
    'qa-core-private-outbox-stage.sql',
    'qa-failover-authority-fence-stage.sql',
    'qa-standby-auth-stage.sql',
  ]) {
    await pool.query(await readFile(new URL('../migration/' + migration, import.meta.url), 'utf8'));
  }

  const protections = await pool.query(`SELECT
    c.relname, c.relrowsecurity, c.relforcerowsecurity,
    EXISTS (SELECT FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner)))
      WHERE grantee = 0) AS public_access
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'qa_core_replication_stage'
      AND c.relname IN ('standby_accounts', 'standby_sessions')
    ORDER BY c.relname`);
  assert.equal(protections.rows.length, 2);
  assert.ok(protections.rows.every(row => row.relrowsecurity && row.relforcerowsecurity && !row.public_access));

  const credentialDigest = await hashQaStandbyPassword(password);
  assert.notEqual(credentialDigest, password);
  assert.notEqual(await hashQaStandbyPassword(password), credentialDigest);
  await pool.query(`INSERT INTO qa_core_replication_stage.standby_accounts
    (username, credential_digest, identity_revision, status, role, terms_revision)
    VALUES ($1, $2, 1, 'active', $3, $4)`,
  [username, credentialDigest, role, requiredTermsRevision]);
  await pool.query(`UPDATE qa_core_replication_stage.authority_fence SET
    authority = 'local', epoch = $1, lease_id = $2,
    lease_expires_at = clock_timestamp() + interval '5 minutes',
    failover_enabled = true, writer_coverage_verified = true, parity_verified = true,
    auth_verified = true, storage_verified = true, delete_verified = true, replay_verified = true
    WHERE singleton`, [epoch, leaseId]);

  assert.throws(() => createQaStandbyAuth({ pool, env: {}, requiredTermsRevision }),
    { code: 'qa_standby_auth_disabled' });
  const auth = createQaStandbyAuth({ pool, env, requiredTermsRevision });
  const call = (method, values = {}) => auth[method]({ username, epoch, leaseId, ...values });
  await assert.rejects(call('login', { password: 'wrong QA password' }), denied);
  await assert.rejects(call('login', { username: username + '-missing', password }), denied);

  const signIns = await Promise.all([call('login', { password }), call('login', { password })]);
  assert.deepEqual(signIns.map(result => result.status).sort(), ['authenticated', 'takeover_required']);
  const initial = signIns.find(result => result.status === 'authenticated');
  const pending = signIns.find(result => result.status === 'takeover_required');
  assert.ok(initial.token);
  assert.ok(pending.confirmation);
  assert.equal(pending.token, undefined);
  assert.ok(Date.parse(pending.expiresAt) < Date.parse(initial.expiresAt));
  const stored = await pool.query(`SELECT token_hash, takeover_hash
    FROM qa_core_replication_stage.standby_sessions WHERE username = $1`, [username]);
  assert.equal(stored.rowCount, 1);
  assert.notEqual(stored.rows[0].token_hash, initial.token);
  assert.notEqual(stored.rows[0].takeover_hash, pending.confirmation);

  const assertAuthorized = async token => {
    assert.deepEqual(await call('authorize', { token }), { username, role });
  };
  await assertAuthorized(initial.token);
  await assert.rejects(call('confirmTakeover', { confirmation: pending.confirmation + 'bad' }), denied);
  await assert.rejects(call('confirmTakeover', {
    username: username + '-wrong-user', confirmation: pending.confirmation,
  }), denied);
  const replacement = await call('confirmTakeover', { confirmation: pending.confirmation });
  assert.equal(replacement.status, 'authenticated');
  assert.notEqual(replacement.token, initial.token);
  await assert.rejects(call('authorize', { token: initial.token }), denied);
  await assert.rejects(call('confirmTakeover', { confirmation: pending.confirmation }), denied);
  await assertAuthorized(replacement.token);

  const expiringChallenge = await call('login', { password });
  assert.equal(expiringChallenge.status, 'takeover_required');
  await pool.query(`UPDATE qa_core_replication_stage.standby_sessions SET
    takeover_expires_at = clock_timestamp() - interval '1 second' WHERE username = $1`, [username]);
  await assert.rejects(call('confirmTakeover', { confirmation: expiringChallenge.confirmation }), denied);
  await assertAuthorized(replacement.token);
  assert.deepEqual(await call('logout', { token: replacement.token }), { revoked: true });
  await assert.rejects(call('authorize', { token: replacement.token }), denied);

  const expiringSession = await call('login', { password });
  assert.equal(expiringSession.status, 'authenticated');
  await pool.query(`UPDATE qa_core_replication_stage.standby_sessions SET
    expires_at = clock_timestamp() - interval '1 second' WHERE username = $1`, [username]);
  await assert.rejects(call('authorize', { token: expiringSession.token }), denied);
  let current = await call('login', { password });
  assert.equal(current.status, 'authenticated');

  await pool.query(`UPDATE qa_core_replication_stage.standby_accounts SET
    terms_revision = 'fixture-older-terms' WHERE username = $1`, [username]);
  await assert.rejects(call('authorize', { token: current.token }), denied);
  await assert.rejects(call('login', { password }), denied);
  await pool.query(`UPDATE qa_core_replication_stage.standby_accounts SET
    terms_revision = $2 WHERE username = $1`, [username, requiredTermsRevision]);
  await assert.rejects(call('authorize', { token: current.token }), denied);
  current = await call('login', { password });
  assert.equal(current.status, 'authenticated');

  await pool.query(`UPDATE qa_core_replication_stage.standby_accounts SET
    suspended_from = clock_timestamp() - interval '1 second',
    suspended_until = clock_timestamp() + interval '1 minute'
    WHERE username = $1`, [username]);
  await assert.rejects(call('authorize', { token: current.token }), denied);
  await assert.rejects(call('login', { password }), denied);
  await pool.query(`UPDATE qa_core_replication_stage.standby_accounts SET
    suspended_from = NULL, suspended_until = NULL, status = 'disabled' WHERE username = $1`, [username]);
  await assert.rejects(call('authorize', { token: current.token }), denied);
  await assert.rejects(call('login', { password }), denied);
  await pool.query(`UPDATE qa_core_replication_stage.standby_accounts SET
    status = 'active', access_expires_at = clock_timestamp() - interval '1 second'
    WHERE username = $1`, [username]);
  await assert.rejects(call('authorize', { token: current.token }), denied);
  await assert.rejects(call('login', { password }), denied);
  await pool.query(`UPDATE qa_core_replication_stage.standby_accounts SET
    access_expires_at = NULL WHERE username = $1`, [username]);

  await assert.rejects(call('authorize', { token: current.token }), denied);
  await assert.rejects(pool.query(
    'UPDATE qa_core_replication_stage.standby_accounts SET identity_revision = 1 WHERE username = $1',
    [username]), /identity revision cannot go backwards/);
  current = await call('login', { password });
  await assertAuthorized(current.token);

  const { rows: [schedule] } = await pool.query(
    "UPDATE qa_core_replication_stage.standby_accounts SET suspended_from = clock_timestamp() + interval '45 seconds' " +
    "WHERE username = $1 RETURNING suspended_from", [username]);
  current = await call('login', { password });
  assert.equal(Date.parse(current.expiresAt), schedule.suspended_from.getTime());
  await assertAuthorized(current.token);
  const { rows: [boundedSession] } = await pool.query(
    'SELECT expires_at FROM qa_core_replication_stage.standby_sessions WHERE username = $1', [username]);
  assert.equal(boundedSession.expires_at.getTime(), schedule.suspended_from.getTime());

  const previousEpoch = epoch++;
  await pool.query('UPDATE qa_core_replication_stage.authority_fence SET epoch = $1 WHERE singleton', [epoch]);
  await assert.rejects(call('authorize', { token: current.token, epoch: previousEpoch }));
  await assert.rejects(call('authorize', { token: current.token }), denied);
  await assert.rejects(call('login', { password, leaseId: randomUUID() }));
  current = await call('login', { password });
  assert.equal(current.status, 'authenticated');
  await assertAuthorized(current.token);
  console.log('PASS QA standby authentication: private tables, single session, takeover, revocation, expiry and fence');
} finally {
  await pool.end();
}
