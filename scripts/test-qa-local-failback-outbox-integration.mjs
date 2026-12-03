import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
if(process.env.QA_PG_ISOLATED_TEST!=='1'||!process.env.QA_TEST_DATABASE_URL)throw Error('isolated PostgreSQL required');
const {Pool}=await import('pg');const pool=new Pool({connectionString:process.env.QA_TEST_DATABASE_URL});
const env={QA_CORE_PRIVATE_OUTBOX_STAGING:'1'};
const {stageQaLocalFailbackMutation,leaseQaFailbackReplay,ackQaFailbackReplay}=
 await import('../server/qaLocalFailbackOutbox.js');
const event={operationId:'qa-failback-local-20261203-0001',documentPath:'qa_appeal_events/AP000001',
 operation:'upsert',documentJson:{fields:{status:{stringValue:'submitted'}}}};
try{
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
}finally{await pool.end();}
