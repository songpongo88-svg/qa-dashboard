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

ALTER TABLE qa_core_replication_stage.authority_fence ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.authority_fence FORCE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.delete_tombstones ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.delete_tombstones FORCE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.storage_manifest ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.storage_manifest FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA qa_core_replication_stage FROM PUBLIC;

COMMIT;
