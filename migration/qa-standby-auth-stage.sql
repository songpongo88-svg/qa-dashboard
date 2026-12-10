BEGIN;

CREATE TABLE IF NOT EXISTS qa_core_replication_stage.standby_accounts (
  username text PRIMARY KEY CHECK (username COLLATE "C" ~ '^[a-z0-9._@-]{2,64}$'),
  credential_digest text NOT NULL CHECK (credential_digest COLLATE "C" ~ '^scrypt-v1:[0-9a-f]{32}:[0-9a-f]{64}$'),
  identity_revision bigint NOT NULL CHECK (identity_revision > 0),
  status text NOT NULL CHECK (status IN ('active', 'suspended', 'disabled')),
  role text NOT NULL CHECK (length(btrim(role)) BETWEEN 1 AND 128),
  terms_revision text NOT NULL CHECK (length(btrim(terms_revision)) BETWEEN 1 AND 128),
  access_expires_at timestamptz,
  suspended_from timestamptz,
  suspended_until timestamptz,
  CHECK (suspended_until IS NULL OR (suspended_from IS NOT NULL AND suspended_until > suspended_from))
);

CREATE TABLE IF NOT EXISTS qa_core_replication_stage.standby_sessions (
  username text PRIMARY KEY REFERENCES qa_core_replication_stage.standby_accounts(username) ON DELETE CASCADE,
  token_hash text NOT NULL CHECK (token_hash COLLATE "C" ~ '^[0-9a-f]{64}$'),
  identity_revision bigint NOT NULL CHECK (identity_revision > 0),
  authority_epoch bigint NOT NULL CHECK (authority_epoch > 0),
  expires_at timestamptz NOT NULL,
  takeover_hash text CHECK (takeover_hash COLLATE "C" ~ '^[0-9a-f]{64}$'),
  takeover_expires_at timestamptz,
  CHECK ((takeover_hash IS NULL) = (takeover_expires_at IS NULL))
);

CREATE OR REPLACE FUNCTION qa_core_replication_stage.advance_standby_identity_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF ROW(NEW.credential_digest, NEW.status, NEW.role, NEW.terms_revision, NEW.access_expires_at,
         NEW.suspended_from, NEW.suspended_until) IS DISTINCT FROM
     ROW(OLD.credential_digest, OLD.status, OLD.role, OLD.terms_revision, OLD.access_expires_at,
         OLD.suspended_from, OLD.suspended_until) THEN
    NEW.identity_revision := greatest(NEW.identity_revision, OLD.identity_revision + 1);
  ELSIF NEW.identity_revision < OLD.identity_revision THEN
    RAISE EXCEPTION 'standby identity revision cannot go backwards';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS standby_account_revision ON qa_core_replication_stage.standby_accounts;
CREATE TRIGGER standby_account_revision
BEFORE UPDATE ON qa_core_replication_stage.standby_accounts
FOR EACH ROW EXECUTE FUNCTION qa_core_replication_stage.advance_standby_identity_revision();
REVOKE ALL ON FUNCTION qa_core_replication_stage.advance_standby_identity_revision() FROM PUBLIC;

ALTER TABLE qa_core_replication_stage.standby_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.standby_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.standby_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_core_replication_stage.standby_sessions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE qa_core_replication_stage.standby_accounts,
  qa_core_replication_stage.standby_sessions FROM PUBLIC;

COMMIT;
