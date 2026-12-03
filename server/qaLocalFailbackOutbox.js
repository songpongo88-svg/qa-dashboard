import {normalizeQaCoreIntent} from './qaCorePrivateOutbox.js';
const fail=code=>{throw Object.assign(new Error(code),{code});};
const worker=/^[A-Za-z0-9_.:-]{8,128}$/;
function enabled(pool,env){
 if(env.QA_CORE_PRIVATE_OUTBOX_STAGING!=='1'||typeof pool?.connect!=='function')
  fail('qa_failback_outbox_disabled');
}

export async function stageQaLocalFailbackMutation({pool,event,actorId,
 authorityEpoch,payloadHash,env=process.env}={}){
 enabled(pool,env);const e=normalizeQaCoreIntent(event);
 if(!/^[A-Za-z0-9_.:@-]{1,200}$/.test(actorId||'')||
    !Number.isSafeInteger(authorityEpoch)||authorityEpoch<1||
    !/^[0-9a-f]{64}$/.test(payloadHash||''))fail('qa_failback_intent_invalid');
 if(e.operation==='upsert'&&payloadHash!==e.payloadHash)fail('qa_failback_payload_hash_mismatch');
 const c=await pool.connect();try{
  const args=[e.operationId,e.documentPath,e.operation,authorityEpoch,actorId,
   e.documentJson===null?null:JSON.stringify(e.documentJson),payloadHash];
  const inserted=await c.query(`INSERT INTO qa_core_replication_stage.failback_outbox
   (operation_id,document_path,operation,authority_epoch,actor_id,document_json,payload_sha256)
   VALUES($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT(operation_id) DO NOTHING RETURNING seq`,args);
  if(inserted.rows?.length)return Object.freeze({durable:true,replay:false});
  const old=(await c.query(`SELECT document_path,operation,authority_epoch,actor_id,
   document_json=$2::jsonb payload_equal,payload_sha256 FROM qa_core_replication_stage.failback_outbox
   WHERE operation_id=$1`,[e.operationId,e.documentJson===null?null:JSON.stringify(e.documentJson)])).rows?.[0];
  if(!old||old.document_path!==e.documentPath||old.operation!==e.operation||
    Number(old.authority_epoch)!==authorityEpoch||old.actor_id!==actorId||
    old.payload_sha256!==payloadHash||(e.operation==='upsert'&&old.payload_equal!==true))
   fail('qa_failback_idempotency_collision');
  return Object.freeze({durable:true,replay:true});
 }finally{c.release();}
}

export async function leaseQaFailbackReplay({pool,workerId,limit=25,leaseMs=30_000,
 env=process.env}={}){
 enabled(pool,env);if(!worker.test(workerId||'')||!Number.isInteger(limit)||limit<1||limit>100||
  !Number.isInteger(leaseMs)||leaseMs<5000||leaseMs>300000)fail('qa_failback_lease_invalid');
 const c=await pool.connect();try{await c.query('BEGIN');
  const rows=await c.query(`WITH picked AS (SELECT seq FROM qa_core_replication_stage.failback_outbox
   WHERE retry_after<=now() AND (replay_state='ready' OR
    (replay_state='leased' AND lease_expires_at<now())) ORDER BY seq FOR UPDATE SKIP LOCKED LIMIT $1)
   UPDATE qa_core_replication_stage.failback_outbox o SET replay_state='leased',lease_owner=$2,
    lease_expires_at=now()+($3::text||' milliseconds')::interval,attempted=attempted+1,updated_at=now()
   FROM picked WHERE o.seq=picked.seq RETURNING o.*`,[limit,workerId,leaseMs]);
  await c.query('COMMIT');return rows.rows;
 }catch(error){await c.query('ROLLBACK').catch(()=>{});throw error;}finally{c.release();}
}

export async function ackQaFailbackReplay({pool,operationId,workerId,receipt,
 env=process.env}={}){
 enabled(pool,env);const c=await pool.connect();try{await c.query('BEGIN');
  const row=(await c.query(`SELECT * FROM qa_core_replication_stage.failback_outbox
   WHERE operation_id=$1 FOR UPDATE`,[operationId])).rows?.[0];
  if(!row)fail('qa_failback_operation_not_found');
  if(row.replay_state==='replayed'){await c.query('COMMIT');return {replayed:true,replay:true};}
  if(row.replay_state!=='leased'||row.lease_owner!==workerId)fail('qa_failback_ack_lease_mismatch');
  if(receipt?.authority!=='qa-source-replay-receipt'||receipt.operationId!==operationId||
   Number(receipt.authorityEpoch)!==Number(row.authority_epoch)||
   receipt.payloadHash!==row.payload_sha256||typeof receipt.sourceRevision!=='string'||!receipt.sourceRevision)
   fail('qa_failback_ack_receipt_invalid');
  await c.query(`UPDATE qa_core_replication_stage.failback_outbox SET replay_state='replayed',
   lease_owner=NULL,lease_expires_at=NULL,source_revision=$2,replayed_at=now(),updated_at=now()
   WHERE operation_id=$1`,[operationId,receipt.sourceRevision]);
  await c.query('COMMIT');return {replayed:true,replay:false};
 }catch(error){await c.query('ROLLBACK').catch(()=>{});throw error;}finally{c.release();}
}
