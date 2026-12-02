import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

if (process.env.QA_PG_ISOLATED_TEST !== '1') {
  console.log('SKIP hard-delete evidence: isolated PostgreSQL only');
  process.exit(0);
}

const pg = (await import('pg')).default;
const pool = new pg.Pool({connectionString:process.env.QA_TEST_DATABASE_URL});
try {
  await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
  await pool.query('CREATE SCHEMA IF NOT EXISTS qa_failover_v1');
  await pool.query(await fs.readFile(new URL('../migration/qa-hard-delete-evidence-stage.sql', import.meta.url),'utf8'));
  await pool.query(`CREATE SCHEMA IF NOT EXISTS qa_migration_lab;
    CREATE TABLE IF NOT EXISTS qa_migration_lab.source_documents(
      document_path text PRIMARY KEY, original_json text NOT NULL,
      parsed_json jsonb NOT NULL, source_system text NOT NULL,
      export_batch text NOT NULL, original_hash text GENERATED ALWAYS AS (md5(original_json)) STORED,
      imported_at timestamptz NOT NULL DEFAULT now());`);
  const path='qa_evaluation_progress/expired-fixture', original='{"expired":true}';
  await pool.query(`INSERT INTO qa_migration_lab.source_documents
    (document_path,original_json,parsed_json,source_system,export_batch)
    VALUES($1,$2::text,$2::jsonb,'fixture','old') ON CONFLICT(document_path) DO NOTHING`,[path,original]);
  await pool.query('BEGIN');
  try {
    const row=(await pool.query(`SELECT * FROM qa_migration_lab.source_documents
      WHERE document_path=$1 FOR UPDATE`,[path])).rows[0];
    await pool.query(`INSERT INTO qa_failover_v1.hard_delete_evidence
      (document_path,document_path_hash,root_collection,original_json,original_hash,
       source_system,export_batch,source_snapshot_id,source_read_time,reason)
      VALUES($1::text,encode(sha256(convert_to($1::text,'UTF8')),'hex'),'qa_evaluation_progress',$2,$3,$4,$5,$6,$7,
       'authoritative_source_absent_expired_transient')`,
      [path,row.original_json,row.original_hash,row.source_system,row.export_batch,'snapshot-fixture',new Date()]);
    await pool.query('DELETE FROM qa_migration_lab.source_documents WHERE document_path=$1',[path]);
    await pool.query('COMMIT');
  } catch(error) { await pool.query('ROLLBACK'); throw error; }
  assert.equal(Number((await pool.query('SELECT count(*) n FROM qa_migration_lab.source_documents WHERE document_path=$1',[path])).rows[0].n),0);
  const evidence=(await pool.query('SELECT original_json,reason,restored_at FROM qa_failover_v1.hard_delete_evidence WHERE document_path=$1',[path])).rows[0];
  assert.equal(evidence.original_json,original);
  assert.equal(evidence.reason,'authoritative_source_absent_expired_transient');
  assert.equal(evidence.restored_at,null);
  console.log('PASS hard delete: source-absent expired transient is atomically quarantined with reversible evidence');
} finally { await pool.end(); }
