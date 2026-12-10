import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
if(process.env.QA_PG_ISOLATED_TEST!=='1'){console.log('SKIP outbox delivery: isolated PostgreSQL only');process.exit(0);}
const pg=(await import('pg')).default;
const {confirmQaCoreSourceMutation,leaseQaCoreDeliveries,ackQaCoreDelivery,retryQaCoreDelivery}=await import('../server/qaCoreOutboxDelivery.js');
const pool=new pg.Pool({connectionString:process.env.QA_TEST_DATABASE_URL});
const env={QA_CORE_PRIVATE_OUTBOX_STAGING:'1'};
try{
 await pool.query(await fs.readFile(new URL('../migration/qa-failover-authority-fence-stage.sql',import.meta.url),'utf8'));
 await pool.query(await fs.readFile(new URL('../migration/qa-core-private-outbox-stage.sql',import.meta.url),'utf8'));
 const hash='a'.repeat(64),op='delivery-test-operation-0001';
 await pool.query(`INSERT INTO qa_core_replication_stage.change_outbox
  (operation_id,collection_name,document_path,operation,document_json,payload_sha256,authority_epoch,actor_id)
  VALUES($1,'qa_evaluations','qa_evaluations/fixture','upsert','{"fields":{}}',$2,3,'qa-fixture')`,[op,hash]);
 const proof=()=>({authority:'qa-core-source-confirmation',operationId:op,documentPath:'qa_evaluations/fixture',operation:'upsert',sourceRevision:'rev-1',payloadHash:hash});
 assert.deepEqual(await confirmQaCoreSourceMutation({pool,operationId:op,attestSource:proof,env}),{confirmed:true,replay:false});
 assert.deepEqual(await confirmQaCoreSourceMutation({pool,operationId:op,attestSource:proof,env}),{confirmed:true,replay:true});
 const leased=await leaseQaCoreDeliveries({pool,workerId:'worker-fixture',limit:5,env});
 assert.equal(leased.length,1);assert.equal(leased[0].delivery_state,'leased');
 await assert.rejects(ackQaCoreDelivery({pool,operationId:op,workerId:'wrong-worker',receipt:{},env}),/qa_outbox_ack_lease_mismatch/);
 const receipt={authority:'qa-windows-signed-receiver',operationId:op,authorityEpoch:3,payloadHash:hash};
 assert.deepEqual(await ackQaCoreDelivery({pool,operationId:op,workerId:'worker-fixture',receipt,env}),{delivered:true,replay:false});
 assert.deepEqual(await ackQaCoreDelivery({pool,operationId:op,workerId:'worker-fixture',receipt,env}),{delivered:true,replay:true});
 const del='delivery-delete-operation-0002';
 await pool.query(`INSERT INTO qa_core_replication_stage.change_outbox
  (operation_id,collection_name,document_path,operation,document_json,payload_sha256,authority_epoch,actor_id)
  VALUES($1,'qa_evaluation_progress','qa_evaluation_progress/expired','delete',NULL,NULL,3,'qa-fixture')`,[del]);
 const tombstoneHash='d'.repeat(64);
 const deleteProof=()=>({authority:'qa-core-source-confirmation',operationId:del,documentPath:'qa_evaluation_progress/expired',operation:'delete',sourceRevision:'delete-rev-1',sourceAbsent:false,tombstoneHash});
 await assert.rejects(confirmQaCoreSourceMutation({pool,operationId:del,attestSource:deleteProof,env}),/qa_outbox_delete_tombstone_unverified/);
 assert.deepEqual(await confirmQaCoreSourceMutation({pool,operationId:del,attestSource:async()=>({...await deleteProof(),sourceAbsent:true}),env}),{confirmed:true,replay:false});
 assert.equal((await pool.query('SELECT payload_sha256 FROM qa_core_replication_stage.delete_tombstones WHERE operation_id=$1',[del])).rows[0].payload_sha256,tombstoneHash);
 const retryLease=await leaseQaCoreDeliveries({pool,workerId:'worker-retry',limit:5,env});
 assert.equal(retryLease.length,1);
 assert.equal((await retryQaCoreDelivery({pool,operationId:del,workerId:'worker-retry',env})).delivery_state,'ready');
 const states=(await pool.query('SELECT source_state,delivery_state,count(*)::int n FROM qa_core_replication_stage.change_outbox WHERE operation_id=ANY($1::text[]) GROUP BY 1,2 ORDER BY 2',[[op,del]])).rows;
 assert.deepEqual(states,[{source_state:'source_confirmed',delivery_state:'delivered',n:1},{source_state:'source_confirmed',delivery_state:'ready',n:1}]);
 console.log('PASS durable outbox delivery: source proof, delete tombstone, lease, idempotent ack and retry');
}finally{await pool.end();}
