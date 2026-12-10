BEGIN;

CREATE SCHEMA IF NOT EXISTS qa_failover_v1;

CREATE TABLE IF NOT EXISTS qa_failover_v1.hard_delete_evidence (
  evidence_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_path text NOT NULL,
  document_path_hash text NOT NULL,
  root_collection text NOT NULL,
  original_json text NOT NULL,
  original_hash text NOT NULL,
  source_system text NOT NULL,
  export_batch text NOT NULL,
  source_snapshot_id text NOT NULL,
  source_read_time timestamptz NOT NULL,
  reason text NOT NULL CHECK (reason IN ('authoritative_source_absent_expired_transient')),
  quarantined_at timestamptz NOT NULL DEFAULT now(),
  restored_at timestamptz,
  UNIQUE (document_path, source_snapshot_id)
);

REVOKE ALL ON qa_failover_v1.hard_delete_evidence FROM PUBLIC;

COMMIT;
