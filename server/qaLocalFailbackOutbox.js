import {normalizeQaCoreIntent} from './qaCorePrivateOutbox.js';
import {assertMutationAuthority, validateAuthorityFence} from './qaFailoverAuthorityFence.js';
const fail=code=>{throw Object.assign(new Error(code),{code});};
const worker=/^[A-Za-z0-9_.:-]{8,128}$/;
function enabled(pool,env){
 if(env.QA_CORE_PRIVATE_OUTBOX_STAGING!=='1'||typeof pool?.connect!=='function')
  fail('qa_failback_outbox_disabled');
}

function prepareIntent(event, actorId, authorityEpoch, payloadHash) {
  const intent = normalizeQaCoreIntent(event);
  if (!/^[A-Za-z0-9_.:@-]{1,200}$/.test(actorId || '') ||
      !Number.isSafeInteger(authorityEpoch) || authorityEpoch < 1 ||
      !/^[0-9a-f]{64}$/.test(payloadHash || '')) {
    fail('qa_failback_intent_invalid');
  }
  if (intent.operation === 'upsert' && payloadHash !== intent.payloadHash) {
    fail('qa_failback_payload_hash_mismatch');
  }
  return {
    ...intent, actorId, authorityEpoch, payloadHash,
    serializedDocument: intent.documentJson === null ? null : JSON.stringify(intent.documentJson),
  };
}

async function insertIntent(client, intent, { transactional = false } = {}) {
  const { operationId, documentPath, operation, authorityEpoch, actorId, serializedDocument,
    payloadHash } = intent;
  const inserted = await client.query(`INSERT INTO qa_core_replication_stage.failback_outbox
    (operation_id, document_path, operation, authority_epoch, actor_id, document_json, payload_sha256, replay_state)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
    ON CONFLICT (operation_id) DO NOTHING RETURNING seq`,
  [operationId, documentPath, operation, authorityEpoch, actorId, serializedDocument, payloadHash,
    transactional ? 'blocked' : 'ready']);
  if (inserted.rows.length) return false;

  const existing = (await client.query(`SELECT document_path, operation, authority_epoch, actor_id,
    document_json = $2::jsonb AS payload_equal, payload_sha256
    FROM qa_core_replication_stage.failback_outbox WHERE operation_id = $1`,
  [operationId, serializedDocument])).rows[0];
  if (!existing || existing.document_path !== documentPath || existing.operation !== operation ||
      Number(existing.authority_epoch) !== authorityEpoch || existing.actor_id !== actorId ||
      existing.payload_sha256 !== payloadHash ||
      (operation === 'upsert' && existing.payload_equal !== true)) {
    fail('qa_failback_idempotency_collision');
  }
  if (transactional) {
    const committed = await client.query(`SELECT 1
      FROM qa_core_replication_stage.failback_outbox
      WHERE operation_id = $1 AND local_committed_at IS NOT NULL`, [operationId]);
    if (!committed.rows.length) fail('qa_failback_local_commit_unverified');
  }
  return true;
}

export async function stageQaLocalFailbackMutation({
  pool, event, actorId, authorityEpoch, payloadHash, env = process.env,
} = {}) {
  enabled(pool, env);
  const intent = prepareIntent(event, actorId, authorityEpoch, payloadHash);
  const client = await pool.connect();
  try {
    return Object.freeze({ durable: true, replay: await insertIntent(client, intent) });
  } finally {
    client.release();
  }
}

// Internal staging only. The trusted caller authorizes the actor before calling.
// applyMutation must use this transaction for the entire domain write, including
// any application-level permission, lock and revision checks, and must throw on failure.
export async function commitQaLocalFailbackMutation({
  pool, event, actorId, authorityEpoch, payloadHash, leaseId, applyMutation, env = process.env,
} = {}) {
  enabled(pool, env);
  if (typeof applyMutation !== 'function') fail('qa_failback_local_mutation_required');
  const intent = prepareIntent(event, actorId, authorityEpoch, payloadHash);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '5s'");
    // Hold the authority row until commit so a transition cannot race this write.
    const { rows: [row] } = await client.query(`SELECT epoch, authority, lease_id,
      lease_expires_at::text AS lease_expires_at, failover_enabled, writer_coverage_verified,
      parity_verified, auth_verified, storage_verified, delete_verified, replay_verified,
      extract(epoch FROM clock_timestamp()) * 1000 AS database_now_ms
      FROM qa_core_replication_stage.authority_fence WHERE singleton FOR SHARE`);
    const fence = validateAuthorityFence(row, { now: Number(row?.database_now_ms) });
    assertMutationAuthority(fence, { target: 'local', epoch: authorityEpoch, leaseId });

    const replay = await insertIntent(client, intent, { transactional: true });
    if (!replay) {
      const { serializedDocument, ...mutation } = intent;
      await applyMutation(client, Object.freeze({
        ...mutation,
        documentJson: serializedDocument === null ? null : JSON.parse(serializedDocument),
      }));
      // The lease can expire even while the row is locked. Recheck using the
      // database clock before the domain write and replay record become visible.
      const marker = await client.query(`UPDATE qa_core_replication_stage.failback_outbox
        SET local_committed_at = clock_timestamp(), replay_state = 'ready'
        WHERE operation_id = $1 AND replay_state = 'blocked' AND EXISTS (
          SELECT 1 FROM qa_core_replication_stage.authority_fence
          WHERE singleton AND epoch = $2 AND authority = 'local' AND lease_id = $3
            AND lease_expires_at > clock_timestamp()
        ) RETURNING seq`, [intent.operationId, authorityEpoch, leaseId]);
      if (!marker.rows.length) fail('qa_local_authority_lease_expired');
    }
    await client.query('COMMIT');
    return Object.freeze({ durable: true, replay });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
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
