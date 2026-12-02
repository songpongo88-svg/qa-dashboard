import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
if(process.env.QA_PG_ISOLATED_TEST!=='1'){
 console.log('SKIP authority fence integration: isolated PostgreSQL only');process.exit(0);
}
const pg=(await import('pg')).default,pool=new pg.Pool({connectionString:process.env.QA_TEST_DATABASE_URL});
try{
 await pool.query(await fs.readFile(new URL('../migration/qa-failover-authority-fence-stage.sql',import.meta.url),'utf8'));
 const row=(await pool.query('SELECT * FROM qa_core_replication_stage.authority_fence WHERE singleton=true')).rows[0];
 assert.equal(row.authority,'source');assert.equal(row.failover_enabled,false);assert.equal(Number(row.epoch),1);
 await assert.rejects(pool.query("UPDATE qa_core_replication_stage.authority_fence SET authority='local',lease_expires_at=now()+interval '1 minute' WHERE singleton=true"),/authority_fence_check/);
 const publicAccess=Number((await pool.query("SELECT count(*) n FROM information_schema.role_table_grants WHERE grantee='PUBLIC' AND table_schema='qa_core_replication_stage' AND table_name IN ('authority_fence','delete_tombstones','storage_manifest')")).rows[0].n);
 assert.equal(publicAccess,0);
 assert.equal(Number((await pool.query('SELECT count(*) n FROM qa_core_replication_stage.delete_tombstones')).rows[0].n),0);
 assert.equal(Number((await pool.query('SELECT count(*) n FROM qa_core_replication_stage.storage_manifest')).rows[0].n),0);
 console.log('PASS authority fence PostgreSQL: source-only default, private tables and incomplete-gate local rejection');
}finally{await pool.end();}
