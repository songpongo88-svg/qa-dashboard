BEGIN;

CREATE SCHEMA IF NOT EXISTS qa_core_replication_stage;
REVOKE ALL ON SCHEMA qa_core_replication_stage FROM PUBLIC;

CREATE TABLE IF NOT EXISTS qa_core_replication_stage.authority_fence (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  epoch bigint NOT NULL DEFAULT 1 CHECK (epoch > 0),
  authority text NOT NULL DEFAULT 'source' CHECK (authority IN ('source','local','failback_draining')),
  lease_id uuid NOT NULL DEFAULT gen_random_uuid(),
  lease_expires_at timestamptz NOT NULL DEFAULT 'infinity',
  failover_enabled boolean NOT NULL DEFAULT false,
  writer_coverage_verified boolean NOT NULL DEFAULT false,
  parity_verified boolean NOT NULL DEFAULT false,
  auth_verified boolean NOT NULL DEFAULT false,
  storage_verified boolean NOT NULL DEFAULT false,
  delete_verified boolean NOT NULL DEFAULT false,
  replay_verified boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (authority='source' OR (failover_enabled AND writer_coverage_verified
    AND parity_verified AND auth_verified AND storage_verified
    AND delete_verified AND replay_verified)),
  CHECK (authority<>'local' OR lease_expires_at<>'infinity'::timestamptz)
);

INSERT INTO qa_core_replication_stage.authority_fence(singleton)
VALUES(true) ON CONFLICT(singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS qa_core_replication_stage.delete_tombstones (
  operation_id text PRIMARY KEY,
  document_path text NOT NULL,
  authority_epoch bigint NOT NULL CHECK (authority_epoch > 0),
  source_revision text NOT NULL,
  actor_id text NOT NULL,
  deleted_at timestamptz NOT NULL,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS qa_core_replication_stage.storage_manifest (
  operation_id text PRIMARY KEY,
  object_path text NOT NULL,
  authority_epoch bigint NOT NULL CHECK (authority_epoch > 0),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  byte_length bigint NOT NULL CHECK (byte_length >= 0),
  state text NOT NULL CHECK (state IN ('pending','source_confirmed','local_confirmed','delete_confirmed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS qa_core_replication_stage.failback_outbox (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operation_id text NOT NULL UNIQUE CHECK (length(operation_id) BETWEEN 16 AND 180),
  document_path text NOT NULL CHECK (length(document_path) <= 950),
  operation text NOT NULL CHECK (operation IN ('upsert','delete')),
  authority_epoch bigint NOT NULL CHECK (authority_epoch > 0),
  actor_id text NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 200),
  document_json jsonb,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  replay_state text NOT NULL DEFAULT 'ready'
    CHECK (replay_state IN ('ready','leased','replayed','blocked')),
  attempted integer NOT NULL DEFAULT 0 CHECK (attempted BETWEEN 0 AND 100000),
  retry_after timestamptz NOT NULL DEFAULT now(),
  lease_owner text, lease_expires_at timestamptz,
  source_revision text, replayed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((operation='delete' AND document_json IS NULL)
    OR (operation='upsert' AND jsonb_typeof(document_json)='object')),
  CHECK ((replay_state='leased' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (replay_state<>'leased' AND lease_owner IS NULL AND lease_expires_at IS NULL))
);
ALTER TABLE qa_core_replication_stage.failback_outbox
 ADD COLUMN IF NOT EXISTS local_committed_at timestamptz;
CREATE INDEX IF NOT EXISTS qa_failback_outbox_replay_idx
 ON qa_core_replication_stage.failback_outbox(retry_after,seq)
 WHERE replay_state IN ('ready','leased');

ALTER TABLE qa_core_replication_stage.authority_fence ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.authority_fence FORCE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.delete_tombstones ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.delete_tombstones FORCE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.storage_manifest ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.storage_manifest FORCE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.failback_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.failback_outbox FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA qa_core_replication_stage FROM PUBLIC;

COMMIT;
