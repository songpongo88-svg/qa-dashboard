const id=/^[A-Za-z0-9_.:@-]{16,180}$/;
const fail=code=>{throw Object.assign(new Error(code),{code});};
function enabled(pool,env){if(env.QA_CORE_PRIVATE_OUTBOX_STAGING!=='1'||typeof pool?.connect!=='function')fail('qa_outbox_delivery_disabled');}

export async function confirmQaCoreSourceMutation({pool,operationId,attestSource,env=process.env}={}){
 enabled(pool,env);if(!id.test(operationId||'')||typeof attestSource!=='function')fail('qa_outbox_source_attestation_required');
 const c=await pool.connect();
 try{await c.query('BEGIN');
  const row=(await c.query('SELECT * FROM qa_core_replication_stage.change_outbox WHERE operation_id=$1 FOR UPDATE',[operationId])).rows?.[0];
  if(!row)fail('qa_outbox_operation_not_found');
  if(row.source_state==='source_confirmed'){await c.query('COMMIT');return Object.freeze({confirmed:true,replay:true});}
  if(row.source_state!=='pending'||row.delivery_state!=='waiting')fail('qa_outbox_source_transition_blocked');
  const proof=await attestSource(Object.freeze({operationId,row}));
  if(proof?.authority!=='qa-core-source-confirmation'||proof.operationId!==operationId||
     proof.documentPath!==row.document_path||proof.operation!==row.operation||
     typeof proof.sourceRevision!=='string'||!proof.sourceRevision)
   fail('qa_outbox_source_attestation_invalid');
  if(row.operation==='upsert'&&proof.payloadHash!==row.payload_sha256)fail('qa_outbox_source_hash_mismatch');
  if(row.operation==='delete'&&(proof.sourceAbsent!==true||!/^[0-9a-f]{64}$/.test(proof.tombstoneHash||'')))fail('qa_outbox_delete_tombstone_unverified');
  if(row.operation==='delete')await c.query(`INSERT INTO qa_core_replication_stage.delete_tombstones
   (operation_id,document_path,authority_epoch,source_revision,actor_id,deleted_at,payload_sha256)
   VALUES($1,$2,$3,$4,$5,now(),$6) ON CONFLICT(operation_id) DO NOTHING`,
   [operationId,row.document_path,row.authority_epoch,proof.sourceRevision,row.actor_id,proof.tombstoneHash]);
  await c.query("UPDATE qa_core_replication_stage.change_outbox SET source_state='source_confirmed',delivery_state='ready',source_revision=$2,source_confirmed_at=now(),updated_at=now() WHERE operation_id=$1",[operationId,proof.sourceRevision]);
  await c.query('COMMIT');return Object.freeze({confirmed:true,replay:false});
 }catch(error){await c.query('ROLLBACK').catch(()=>{});throw error;}finally{c.release();}
}

export async function leaseQaCoreDeliveries({pool,workerId,limit=25,leaseMs=30_000,env=process.env}={}){
 enabled(pool,env);if(!/^[A-Za-z0-9_.:-]{8,128}$/.test(workerId||'')||!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(leaseMs)||leaseMs<5000||leaseMs>300000)fail('qa_outbox_lease_invalid');
 const c=await pool.connect();try{await c.query('BEGIN');
  const result=await c.query(`WITH picked AS (SELECT seq FROM qa_core_replication_stage.change_outbox
   WHERE source_state='source_confirmed' AND retry_after<=now() AND
    (delivery_state='ready' OR (delivery_state='leased' AND lease_expires_at<now()))
   ORDER BY seq FOR UPDATE SKIP LOCKED LIMIT $1)
   UPDATE qa_core_replication_stage.change_outbox o SET delivery_state='leased',lease_owner=$2,
    lease_expires_at=now()+($3::text||' milliseconds')::interval,attempted=attempted+1,updated_at=now()
   FROM picked WHERE o.seq=picked.seq RETURNING o.*`,[limit,workerId,leaseMs]);
  await c.query('COMMIT');return result.rows;
 }catch(error){await c.query('ROLLBACK').catch(()=>{});throw error;}finally{c.release();}
}

export async function ackQaCoreDelivery({pool,operationId,workerId,receipt,env=process.env}={}){
 enabled(pool,env);if(!id.test(operationId||'')||typeof receipt!=='object')fail('qa_outbox_ack_invalid');
 const c=await pool.connect();try{await c.query('BEGIN');
  const row=(await c.query(`SELECT o.*,coalesce(o.payload_sha256,t.payload_sha256) delivery_hash
   FROM qa_core_replication_stage.change_outbox o LEFT JOIN qa_core_replication_stage.delete_tombstones t
   ON t.operation_id=o.operation_id WHERE o.operation_id=$1 FOR UPDATE OF o`,[operationId])).rows?.[0];
  if(!row)fail('qa_outbox_operation_not_found');
  if(row.delivery_state==='delivered'){await c.query('COMMIT');return Object.freeze({delivered:true,replay:true});}
  if(row.delivery_state!=='leased'||row.lease_owner!==workerId)fail('qa_outbox_ack_lease_mismatch');
  if(receipt.authority!=='qa-windows-signed-receiver'||receipt.operationId!==operationId||
    Number(receipt.authorityEpoch)!==Number(row.authority_epoch)||receipt.payloadHash!==row.delivery_hash)
   fail('qa_outbox_ack_receipt_invalid');
  await c.query("UPDATE qa_core_replication_stage.change_outbox SET delivery_state='delivered',lease_owner=NULL,lease_expires_at=NULL,delivered_at=now(),updated_at=now() WHERE operation_id=$1",[operationId]);
  await c.query('COMMIT');return Object.freeze({delivered:true,replay:false});
 }catch(error){await c.query('ROLLBACK').catch(()=>{});throw error;}finally{c.release();}
}

export async function retryQaCoreDelivery({pool,operationId,workerId,env=process.env}={}){
 enabled(pool,env);const c=await pool.connect();try{
  const result=await c.query(`UPDATE qa_core_replication_stage.change_outbox SET
   delivery_state=CASE WHEN attempted>=10 THEN 'blocked' ELSE 'ready' END,
   retry_after=now()+make_interval(secs=>LEAST(900,2^LEAST(attempted,9))),
   lease_owner=NULL,lease_expires_at=NULL,updated_at=now()
   WHERE operation_id=$1 AND delivery_state='leased' AND lease_owner=$2 RETURNING delivery_state`,[operationId,workerId]);
  if(result.rows?.length!==1)fail('qa_outbox_retry_lease_mismatch');return result.rows[0];
 }finally{c.release();}
}
