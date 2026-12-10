import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
if(process.env.QA_PG_ISOLATED_TEST!=='1'||!process.env.QA_TEST_DATABASE_URL)throw Error('isolated PostgreSQL required');
const {Pool}=await import('pg');const pool=new Pool({connectionString:process.env.QA_TEST_DATABASE_URL});
const env={QA_CORE_PRIVATE_OUTBOX_STAGING:'1'};
const {stageQaLocalFailbackMutation,commitQaLocalFailbackMutation,
 leaseQaFailbackReplay,ackQaFailbackReplay}=
 await import('../server/qaLocalFailbackOutbox.js');
const event={operationId:'qa-failback-local-20261203-0001',documentPath:'qa_appeal_events/AP000001',
 operation:'upsert',documentJson:{fields:{status:{stringValue:'submitted'}}}};
try{
 const { rows: [{ database_name: databaseName }] } = await pool.query(
  'SELECT current_database() AS database_name',
 );
 assert.match(databaseName, /^qa_cutover_ci_[a-z0-9_]+$/, 'use a disposable QA fixture database');
 await pool.query(await readFile(new URL('../migration/qa-core-private-outbox-stage.sql',import.meta.url),'utf8'));
 await pool.query(await readFile(new URL('../migration/qa-failover-authority-fence-stage.sql',import.meta.url),'utf8'));
 const {qaCanonicalDocumentHash}=await import('../server/qaLiveMirrorStage.js');
 const hash=qaCanonicalDocumentHash(event.documentJson);
 assert.deepEqual(await stageQaLocalFailbackMutation({pool,event,actorId:'qa-user-1',authorityEpoch:7,payloadHash:hash,env}),{durable:true,replay:false});
 assert.deepEqual(await stageQaLocalFailbackMutation({pool,event,actorId:'qa-user-1',authorityEpoch:7,payloadHash:hash,env}),{durable:true,replay:true});
 const leased=await leaseQaFailbackReplay({pool,workerId:'source-replay-worker',env});
 assert.equal(leased.length,1);assert.equal(leased[0].operation_id,event.operationId);
 const receipt={authority:'qa-source-replay-receipt',operationId:event.operationId,
  authorityEpoch:7,payloadHash:hash,sourceRevision:'source-revision-7'};
 assert.deepEqual(await ackQaFailbackReplay({pool,operationId:event.operationId,
  workerId:'source-replay-worker',receipt,env}),{replayed:true,replay:false});
 assert.deepEqual(await ackQaFailbackReplay({pool,operationId:event.operationId,
  workerId:'source-replay-worker',receipt,env}),{replayed:true,replay:true});
 const state=(await pool.query('SELECT replay_state,attempted FROM qa_core_replication_stage.failback_outbox WHERE operation_id=$1',[event.operationId])).rows[0];
 assert.deepEqual(state,{replay_state:'replayed',attempted:1});
 console.log('PASS local failback outbox: durable idempotency, SKIP LOCKED lease and source replay ack');

 const leaseId = '8f36a4db-c54f-4f8a-8595-f871dd801a54';
 const isolatedEvent = {
  ...event,
  operationId: 'qa-failback-transaction-20261209-0001',
  documentPath: 'qa_appeal_events/AP-TXN-0001',
 };
 await pool.query(`CREATE TABLE qa_core_replication_stage.local_failback_domain_fixture (
  document_path text PRIMARY KEY, status text NOT NULL
 )`);
 await pool.query(`UPDATE qa_core_replication_stage.authority_fence SET
  authority = 'local', epoch = 7, lease_id = $1,
  lease_expires_at = clock_timestamp() + interval '60 seconds',
  failover_enabled = true, writer_coverage_verified = true, parity_verified = true,
  auth_verified = true, storage_verified = true, delete_verified = true, replay_verified = true
  WHERE singleton`, [leaseId]);
 const request = {
  pool, event: isolatedEvent, actorId: 'qa-user-1', authorityEpoch: 7,
  payloadHash: hash, leaseId, env,
 };
 let writeCalls = 0;
 async function applyMutation(client, mutation) {
  writeCalls++;
  assert.equal(mutation.actorId, 'qa-user-1');
  await client.query(`INSERT INTO qa_core_replication_stage.local_failback_domain_fixture
   (document_path, status) VALUES ($1, $2)`,
  [mutation.documentPath, mutation.documentJson.fields.status.stringValue]);
 }
 await assert.rejects(commitQaLocalFailbackMutation({
  ...request, authorityEpoch: 6, applyMutation,
 }), /qa_authority_epoch_mismatch/);
 await assert.rejects(commitQaLocalFailbackMutation({
  ...request, leaseId: '63d64449-dff0-4876-bf81-cc249b00b879', applyMutation,
 }), /qa_local_authority_lease_mismatch/);
 await assert.rejects(commitQaLocalFailbackMutation({
  ...request, event, applyMutation,
 }), /qa_failback_local_commit_unverified/);
 assert.equal(writeCalls, 0);

 await assert.rejects(commitQaLocalFailbackMutation({
  ...request,
  async applyMutation(client, mutation) {
   await applyMutation(client, mutation);
   throw new Error('domain mutation failed');
  },
 }), /domain mutation failed/);
 const domainResult = () => pool.query(`SELECT status
  FROM qa_core_replication_stage.local_failback_domain_fixture WHERE document_path = $1`,
 [isolatedEvent.documentPath]);
 assert.equal((await domainResult()).rowCount, 0);
 await assert.rejects(commitQaLocalFailbackMutation({
  ...request,
  async applyMutation(client, mutation) {
   await applyMutation(client, mutation);
   // Simulate the lease expiring after the domain write, before publication.
   await client.query(`UPDATE qa_core_replication_stage.authority_fence
    SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE singleton`);
  },
 }), /qa_local_authority_lease_expired/);
 assert.equal((await domainResult()).rowCount, 0);
 assert.equal((await pool.query(`SELECT 1 FROM qa_core_replication_stage.failback_outbox
  WHERE operation_id = $1`, [isolatedEvent.operationId])).rowCount, 0);
 assert.deepEqual(await leaseQaFailbackReplay({ pool, workerId: 'source-replay-worker', env }), []);

 const results = await Promise.all([
  commitQaLocalFailbackMutation({ ...request, applyMutation }),
  commitQaLocalFailbackMutation({ ...request, applyMutation }),
 ]);
 assert.deepEqual(results.map(result => result.replay).sort(), [false, true]);
 assert.ok(results.every(result => result.durable));
 assert.equal(writeCalls, 3);
 assert.deepEqual((await domainResult()).rows, [{ status: 'submitted' }]);
 const transactionLeases = await leaseQaFailbackReplay({ pool, workerId: 'source-replay-worker', env });
 assert.equal(transactionLeases.length, 1);
 assert.equal(transactionLeases[0].operation_id, isolatedEvent.operationId);
 assert.ok(transactionLeases[0].local_committed_at);
 console.log('PASS local failback transaction: fenced atomic write and replay; failed mutation rolled back');
}finally{await pool.end();}
