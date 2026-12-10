import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { assertMutationAuthority, validateAuthorityFence } from "./qaFailoverAuthorityFence.js";

const derive = promisify(scrypt);
const kdf = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const digestFormat = /^scrypt-v1:([0-9a-f]{32}):([0-9a-f]{64})$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const fixtureDatabase = /^qa_cutover_ci_[a-z0-9_]+$/;
const denied = () => { throw Object.assign(new Error("QA standby authentication denied"), { code: "qa_standby_auth_denied" }); };
const disabled = () => { throw Object.assign(new Error("QA standby authentication is disabled"), { code: "qa_standby_auth_disabled" }); };

function validPassword(value) {
  return typeof value === "string" && value.length >= 6 && Buffer.byteLength(value, "utf8") <= 512;
}

export async function hashQaStandbyPassword(password) {
  if (!validPassword(password)) denied();
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 32, kdf);
  return "scrypt-v1:" + salt.toString("hex") + ":" + hash.toString("hex");
}

async function verifyPassword(password, credentialDigest) {
  const stored = digestFormat.exec(credentialDigest || "");
  // Spend the same KDF work for unregistered accounts without a credential lookup hit.
  const salt = stored ? Buffer.from(stored[1], "hex") : Buffer.alloc(16);
  const expected = stored ? Buffer.from(stored[2], "hex") : Buffer.alloc(32);
  const computed = await derive(password, salt, 32, kdf);
  return timingSafeEqual(computed, expected) && Boolean(stored);
}

function tokenDigest(token) {
  return createHash("sha256").update(token).digest("hex");
}

function matchesToken(token, stored) {
  if (typeof token !== "string" || !tokenPattern.test(token) || !/^[0-9a-f]{64}$/.test(stored || "")) return false;
  return timingSafeEqual(Buffer.from(tokenDigest(token), "hex"), Buffer.from(stored, "hex"));
}

function identify(value) {
  const username = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[a-z0-9._@-]{2,64}$/.test(username)) denied();
  return username;
}

async function checkFence(client, epoch, leaseId, lock) {
  const { rows: [row] } = await client.query(
    "SELECT epoch, authority, lease_id, lease_expires_at::text, failover_enabled, writer_coverage_verified, " +
    "parity_verified, auth_verified, storage_verified, delete_verified, replay_verified, " +
    "extract(epoch FROM clock_timestamp()) * 1000 AS database_now_ms " +
    "FROM qa_core_replication_stage.authority_fence WHERE singleton" + (lock ? " FOR SHARE" : ""));
  const state = validateAuthorityFence(row, { now: Number(row?.database_now_ms) });
  assertMutationAuthority(state, { target: "local", epoch, leaseId });
}

async function issue(client, account, epoch) {
  const token = randomBytes(32).toString("base64url");
  const { rows: [session] } = await client.query(
    "INSERT INTO qa_core_replication_stage.standby_sessions " +
    "(username, token_hash, identity_revision, authority_epoch, expires_at) " +
    "SELECT $1, $2, $3, $4, least(clock_timestamp() + interval '30 minutes', $5::timestamptz) " +
    "WHERE $5::timestamptz IS NULL OR $5::timestamptz > clock_timestamp() " +
    "ON CONFLICT (username) DO UPDATE SET token_hash = EXCLUDED.token_hash, " +
    "identity_revision = EXCLUDED.identity_revision, authority_epoch = EXCLUDED.authority_epoch, " +
    "expires_at = EXCLUDED.expires_at, takeover_hash = NULL, takeover_expires_at = NULL RETURNING expires_at",
    [account.username, tokenDigest(token), account.identity_revision, epoch, account.session_cap]);
  if (!session) denied();
  return { status: "authenticated", token, expiresAt: new Date(session.expires_at).toISOString() };
}

export function createQaStandbyAuth({ pool, env = process.env, requiredTermsRevision } = {}) {
  if (env.QA_PG_ISOLATED_TEST !== "1" || env.QA_CORE_PRIVATE_OUTBOX_STAGING !== "1" ||
      typeof pool?.connect !== "function" || typeof requiredTermsRevision !== "string" ||
      !requiredTermsRevision.trim() || requiredTermsRevision.length > 128) disabled();

  async function withFixture(work) {
    const client = await pool.connect();
    try {
      const { rows: [row] } = await client.query("SELECT current_database() AS database_name");
      if (!fixtureDatabase.test(row?.database_name || "")) disabled();
      return await work(client);
    } finally {
      client.release();
    }
  }

  async function transact(username, epoch, leaseId, work) {
    return withFixture(async client => {
      await client.query("BEGIN");
      try {
        await client.query("SET LOCAL statement_timeout = '5s'");
        await checkFence(client, epoch, leaseId, true);
        // This account lock serializes all session issuance, takeover and revocation.
        const { rows: [account] } = await client.query(
          "SELECT username, credential_digest, identity_revision, role, " +
          "least(access_expires_at, CASE WHEN suspended_from > statement_timestamp() THEN suspended_from END) AS session_cap " +
          "FROM qa_core_replication_stage.standby_accounts WHERE username = $1 " +
          "AND status = 'active' AND terms_revision = $2 AND role <> '' " +
          "AND (access_expires_at IS NULL OR access_expires_at > statement_timestamp()) " +
          "AND (suspended_from IS NULL OR suspended_from > statement_timestamp() OR suspended_until <= statement_timestamp()) " +
          "FOR UPDATE", [username, requiredTermsRevision]);
        if (!account) denied();
        const { rows: [session] } = await client.query(
          "SELECT token_hash, takeover_hash, takeover_expires_at > clock_timestamp() AS can_take_over " +
          "FROM qa_core_replication_stage.standby_sessions WHERE username = $1 " +
          "AND identity_revision = $2 AND authority_epoch = $3 AND expires_at > clock_timestamp()",
          [username, account.identity_revision, epoch]);
        const result = await work(client, account, session);
        await checkFence(client, epoch, leaseId, false);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      }
    });
  }

  return {
    async login({ username, password, epoch, leaseId } = {}) {
      username = identify(username);
      if (!validPassword(password)) denied();
      const credential = await withFixture(async client => {
        await checkFence(client, epoch, leaseId, false);
        const { rows: [row] } = await client.query(
          "SELECT credential_digest, identity_revision FROM qa_core_replication_stage.standby_accounts WHERE username = $1",
          [username]);
        return row;
      });
      if (!await verifyPassword(password, credential?.credential_digest)) denied();

      return transact(username, epoch, leaseId, async (client, account, session) => {
        // The KDF ran before taking locks. A concurrent reset must invalidate its result.
        if (account.credential_digest !== credential.credential_digest ||
            account.identity_revision !== credential.identity_revision) denied();
        if (!session) return issue(client, account, epoch);
        const confirmation = randomBytes(32).toString("base64url");
        const { rows: [challenge] } = await client.query(
          "UPDATE qa_core_replication_stage.standby_sessions " +
          "SET takeover_hash = $2, takeover_expires_at = clock_timestamp() + interval '30 seconds' " +
          "WHERE username = $1 AND expires_at > clock_timestamp() RETURNING takeover_expires_at",
          [username, tokenDigest(confirmation)]);
        if (!challenge) return issue(client, account, epoch);
        return { status: "takeover_required", confirmation, expiresAt: new Date(challenge.takeover_expires_at).toISOString() };
      });
    },

    async confirmTakeover({ username, confirmation, epoch, leaseId } = {}) {
      return transact(identify(username), epoch, leaseId, async (client, account, session) => {
        if (session?.can_take_over !== true || !matchesToken(confirmation, session.takeover_hash)) denied();
        const challenge = await client.query(
          "UPDATE qa_core_replication_stage.standby_sessions SET takeover_hash = NULL, takeover_expires_at = NULL " +
          "WHERE username = $1 AND takeover_expires_at > clock_timestamp() AND expires_at > clock_timestamp()",
          [account.username]);
        if (challenge.rowCount !== 1) denied();
        return issue(client, account, epoch);
      });
    },

    // Verifies the session only. The caller still needs current per-user feature and record scope.
    async authorize({ username, token, epoch, leaseId } = {}) {
      return transact(identify(username), epoch, leaseId, async (client, account, session) => {
        if (!matchesToken(token, session?.token_hash)) denied();
        const renewed = await client.query(
          "UPDATE qa_core_replication_stage.standby_sessions " +
          "SET expires_at = least(clock_timestamp() + interval '30 minutes', $2::timestamptz) " +
          "WHERE username = $1 AND expires_at > clock_timestamp() " +
          "AND ($2::timestamptz IS NULL OR $2::timestamptz > clock_timestamp())",
          [account.username, account.session_cap]);
        if (renewed.rowCount !== 1) denied();
        return { username: account.username, role: account.role };
      });
    },

    async logout({ username, token, epoch, leaseId } = {}) {
      return transact(identify(username), epoch, leaseId, async (client, account, session) => {
        if (!matchesToken(token, session?.token_hash)) denied();
        await client.query("DELETE FROM qa_core_replication_stage.standby_sessions WHERE username = $1", [account.username]);
        return { revoked: true };
      });
    },
  };
}
