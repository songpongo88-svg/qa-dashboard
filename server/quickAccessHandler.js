import { createSign, randomUUID } from "node:crypto";
import { normalizePermissionUsername, individualPermissionValuesForUser, validateIndividualPermissionValues, individualPermissionRoleMatches } from "../src/lib/individualPermissions.mjs";
import { decodeDocument, getQaAudioManifest, qaAudioRole } from "./qaAudioDownload.js";
import { lockedTagSnapshot, buildLockedTagWrite } from "./qaLockedTagCorrection.js";

const PROJECT = "qa-dashboard-b0b5d";
const FIRESTORE = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents";
const POLICY = "qa-session-policy-2026-07-15-v1";
const INACTIVITY_MS = 2 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;
// Accept an existing, active QA Dashboard session when it satisfies current
// inactivity and revocation checks, even if the old policy label differs.
function activeLegacySession(session, now = Date.now()) {
  const created = Date.parse(session.createdAt);
  const last = Date.parse(session.lastActivityAt);
  const expires = Date.parse(session.expiresAt);
  if (![created,last,expires].every(Number.isFinite)) return false;
  if (created > now+CLOCK_SKEW_MS || last < created || last > now+CLOCK_SKEW_MS) return false;
  if (now-last > INACTIVITY_MS) return false;
  if (expires <= now || expires > last+INACTIVITY_MS+CLOCK_SKEW_MS) return false;
  return true;
}

let googleToken = "";
let googleTokenExpires = 0;
const fail = (message, status = 403, code = "") => { throw Object.assign(new Error(message), { status, code }); };
const safeName = (value) => String(value || "").trim().toLowerCase();
// The login creates session IDs with a normalized username prefix, which may
// legitimately contain "." or "@"; the previous ASCII-only check rejected them.
const sessionDocPrefix = (username) => safeName(username).replace(/\//g, "__").replace(/\s+/g, "_") + "-";
const isSafeDocumentId = (id) => id.length <= 240 && !/[\/#?\[\]\u0000-\u001f]/u.test(id);
const data = (document) => Object.fromEntries(Object.entries(document?.fields || {}).map(([key, field]) =>
  [key, field?.stringValue ?? field?.booleanValue ?? field?.integerValue ?? ""]));
const b64 = (object) => Buffer.from(JSON.stringify(object)).toString("base64url");

async function getGoogleToken() {
  if (googleToken && Date.now() < googleTokenExpires - 60_000) return googleToken;
  const raw = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) fail("QA session verification is not configured", 503);
  let account;
  try { account = JSON.parse(raw); } catch { fail("QA session credentials are invalid", 503); }
  if (!account?.client_email || !account?.private_key) fail("QA session credentials are incomplete", 503);
  const now = Math.floor(Date.now() / 1000);
  const assertion = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({
    iss: account.client_email, scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  });
  const sign = createSign("RSA-SHA256");
  sign.update(assertion); sign.end();
  const jwt = assertion + "." + sign.sign(String(account.private_key).replace(/\\n/g, "\n")).toString("base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.access_token) fail("QA session provider is temporarily unavailable", 503);
  googleToken = result.access_token;
  googleTokenExpires = Date.now() + Number(result.expires_in || 3600) * 1000;
  return googleToken;
}

async function readDoc(path, token) {
  const response = await fetch(FIRESTORE + "/" + path, {
    headers: { authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (response.status === 404) return null;
  if (response.status === 429) fail("QA session provider has reached its quota", 503, "FIRESTORE_HTTP_429");
  if (!response.ok) fail("QA session validation is unavailable", 503, "FIRESTORE_HTTP_" + response.status);
  return data(await response.json());
}
// User overrides use one dedicated document per account. Reads and writes are
// routed through authenticated server actions, not a client Firestore write.
const INDIVIDUAL_COLLECTION = "qa_user_permission_overrides";
async function readIndividualRecord(username, token) {
  const normalized = normalizePermissionUsername(username);
  const response = await fetch(FIRESTORE + "/" + INDIVIDUAL_COLLECTION + "/" + encodeURIComponent(normalized), {
    headers: { authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (response.status === 404) return { record: null, revision: null };
  if (!response.ok) fail("Individual permission validation unavailable", 503, "FIRESTORE_HTTP_" + response.status);
  const document = await response.json();
  if (typeof document.updateTime !== "string" || !document.updateTime) fail("Individual permission revision unavailable", 503);
  return { record: decodeDocument(document), revision: document.updateTime };
}
function permissionSnapshot(profile, stored) {
  const username = normalizePermissionUsername(profile.username);
  const user = { username, role: profile.role };
  return {
    username, role: profile.role,
    permissions: individualPermissionValuesForUser(user, stored.record),
    revision: stored.revision,
    staleRole: Boolean(stored.record && !individualPermissionRoleMatches(profile.role, stored.record.role)),
    profileAvailable: true,
    status: profile.status,
  };
}
async function readPermissionTarget(targetUsername, token) {
  const target = String(targetUsername || "").trim();
  if (!target || target.length > 100 || !isSafeDocumentId(target)) fail("Invalid target account", 400);
  const profile = await readDoc("qa_user_profiles/" + encodeURIComponent(target.replace(/\s+/g," ")), token);
  if (profile && safeName(profile.username) !== safeName(target)) fail("Target account identity mismatch", 409);
  return profile;
}
function firestoreValue(value) {
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return { integerValue: String(value) };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (value && typeof value === "object") return { mapValue: { fields: firestoreFields(value) } };
  return { stringValue: String(value ?? "") };
}
const firestoreFields = value => Object.fromEntries(Object.entries(value).map(([key,v]) => [key,firestoreValue(v)]));
async function saveIndividualRecord(actor, profile, stored, body, token) {
  if (safeName(profile.status) !== "active") fail("Only active accounts can be edited", 403);
  if (!individualPermissionRoleMatches(profile.role, body.expectedRole)) fail("Role changed; reload permissions", 409);
  if ((body.expectedRevision ?? null) !== stored.revision) fail("Permissions changed; reload before saving", 409);
  let permissions;
  try { permissions = validateIndividualPermissionValues(profile.role, body.permissions); }
  catch (error) { fail(String(error.message || "Invalid permissions"), 400); }
  const before = permissionSnapshot(profile, stored).permissions;
  const updatedAt = new Date().toISOString();
  const username = normalizePermissionUsername(profile.username);
  const record = { username, role: profile.role, permissions, updatedBy: actor.username, updatedAt };
  const changes = Object.keys({...before,...permissions}).filter(key => before[key] !== permissions[key])
    .map(key => ({ key, before: typeof before[key] === "boolean" ? String(before[key]) : "inherit", after: typeof permissions[key] === "boolean" ? String(permissions[key]) : "inherit" }));
  const audit = { event_type: "user_permissions_saved", username: actor.username, timestamp: updatedAt, target_username: username, details: { targetUsername: username, role: profile.role, changes } };
  const namePrefix = "projects/" + PROJECT + "/databases/(default)/documents/";
  // Update the complete overrides document and audit in one atomic commit.
  // Revision precondition prevents overwriting another administrator's edit.
  const response = await fetch(FIRESTORE + ":commit", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ writes: [
      { update: { name: namePrefix + INDIVIDUAL_COLLECTION + "/" + username, fields: firestoreFields(record) },
        currentDocument: stored.revision ? { updateTime: stored.revision } : { exists: false } },
      { update: { name: namePrefix + "qa_access_logs/user-permission-" + randomUUID(), fields: firestoreFields(audit) },
        currentDocument: { exists: false } },
    ] }), signal: AbortSignal.timeout(10000),
  });
  if (response.status === 409 || response.status === 412) fail("Permissions changed; reload before saving", 409);
  if (!response.ok) fail("Individual permission save unavailable", 503, "FIRESTORE_HTTP_" + response.status);
  const result = await response.json();
  const revision = result.writeResults?.[0]?.updateTime;
  if (!revision) fail("Individual permission save response incomplete", 503);
  return permissionSnapshot(profile, { record, revision });
}

async function verifyQaSession(username, sessionId, requireAdmin) {
  const sessionPrefix = sessionDocPrefix(username);
  if (!username || username.length > 100 || !isSafeDocumentId(username) ||
      !sessionId.startsWith(sessionPrefix) || !isSafeDocumentId(sessionId) ||
      sessionId.length < sessionPrefix.length + 10)
    fail("QA Dashboard session identity is missing or malformed", 401, "SESSION_ID_MISSING");
  const token = await getGoogleToken();
  const session = await readDoc("qa_user_sessions/" + encodeURIComponent(sessionId), token);
  if (!session) fail("QA Dashboard session not found", 401, "SESSION_NOT_FOUND");
  if (safeName(session.username) !== username) fail("QA Dashboard session account mismatch", 401, "SESSION_MISMATCH");
  if (session.policyVersion !== POLICY && !activeLegacySession(session))
    fail("QA Dashboard session policy is outdated or inactive", 401, "SESSION_POLICY");
  if (session.status !== "active") fail("QA Dashboard session is revoked", 401, "SESSION_REVOKED");
  const expiry = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiry)) fail("QA Dashboard session expiry invalid", 401, "SESSION_INVALID");
  if (expiry <= Date.now()) fail("QA Dashboard session has expired", 401, "SESSION_EXPIRED");
  // Client sessionStore uses the normalized account ID for revocation control.
  const controlDocId = sessionDocPrefix(username).slice(0, -1);
  const control = await readDoc("qa_user_session_controls/" + encodeURIComponent(controlDocId), token);
  const cutoff = Date.parse(control?.revokedBefore || "");
  if (Number.isFinite(cutoff) && Date.parse(session.createdAt) <= cutoff)
    fail("QA Dashboard session was revoked", 401, "SESSION_REVOKED");
  if (requireAdmin === "individual-self" || requireAdmin === "individual-admin") {
    if (!activeLegacySession(session)) fail("QA Dashboard session is inactive", 401, "SESSION_EXPIRED");
    const profile = await readPermissionTarget(session.username, token);
    if (!profile) {
      if (requireAdmin === "individual-admin") fail("Administrator profile unavailable", 403);
      // Historical accounts with no central profile cannot have a custom grant.
      return { username, profile: null, sessionRole: session.role };
    }
    if (safeName(profile.status) !== "active") fail("Account inactive", 403);
    if (!individualPermissionRoleMatches(profile.role, session.role)) fail("Role changed; sign in again", 403);
    if (requireAdmin === "individual-admin" && (username !== "songpon" || !qaAudioRole(session.role) || !qaAudioRole(profile.role)))
      fail("Only the active QA system owner can edit individual permissions", 403);
    return { username, profile, sessionRole: session.role };
  }
  if (!requireAdmin) return { username, admin: false };
  if (requireAdmin === "audio") {
    if (!activeLegacySession(session)) fail("QA Dashboard session is inactive", 401, "SESSION_EXPIRED");
    const profileId = String(session.username || "").trim().replace(/\//g, "__").replace(/\s+/g, " ");
    const profile = await readDoc("qa_user_profiles/" + encodeURIComponent(profileId), token);
    if (!profile || safeName(profile.username) !== username || !qaAudioRole(session.role) || !qaAudioRole(profile.role) || safeName(profile.status) !== "active")
      fail("Quality Assurance role required", 403);
    // Recheck the authoritative Role setting on every new audio export request.
    // A missing legacy setting preserves the existing QA-only default.
    const permissionResponse = await fetch(FIRESTORE + "/qa_role_permissions/" + encodeURIComponent("Quality Assurance"), {
      headers: { authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    let roleAllowsAudio = true;
    if (permissionResponse.status !== 404) {
      if (!permissionResponse.ok) fail("Audio permission validation unavailable", 503, "FIRESTORE_HTTP_" + permissionResponse.status);
      const roleSettings = decodeDocument(await permissionResponse.json());
      roleAllowsAudio = roleSettings?.permissions?.downloadCaseAudio !== false;
    }
    const individual = await readIndividualRecord(profile.username, token);
    const override = individualPermissionValuesForUser(profile, individual.record).downloadCaseAudio;
    if (!(typeof override === "boolean" ? override : roleAllowsAudio)) fail("Audio download disabled for this account", 403);
    return { username, role: profile.role, audioDownload: true };
  }
  // Match the administrator identity recognized by the Dashboard UI while
  // verifying it against the server-read profile, never client-supplied names.
  const profileDocId = String(session.username || "").trim().replace(/\//g, "__").replace(/\s+/g, " ");
  const profile = await readDoc("qa_user_profiles/" + encodeURIComponent(profileDocId), token);
  const sessionQa = safeName(session.role) === "quality assurance";
  const profileQa = safeName(profile?.role) === "quality assurance";
  const trustedAdmin = username === "songpon" ||
    safeName(profile?.displayName) === "songpon phothong";
  if (!sessionQa || !profile || safeName(profile.username) !== username ||
      !profileQa || profile.status === "Suspended" || !trustedAdmin)
    fail("Only the active QA Dashboard administrator can manage Quick Access links", 403);
  return { username, admin: true };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED" });
  }
  const fetchSite = String(req.headers["sec-fetch-site"] || "");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none")
    return res.status(403).json({ error: "CROSS_ORIGIN_BLOCKED" });
  if (req.headers.origin) {
    try {
      const origin = new URL(req.headers.origin);
      if (origin.protocol !== "https:" || origin.host !== req.headers.host)
        return res.status(403).json({ error: "ORIGIN_MISMATCH" });
    } catch { return res.status(403).json({ error: "ORIGIN_MISMATCH" }); }
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (!body || typeof body !== "object") fail("INVALID_BODY", 400);
    const action = String(body.action || "");
    if (!["list", "create", "update", "delete", "reorder", "qa-audio-download", "qa-user-permissions-read", "qa-user-permissions-save", "qa-locked-tags-read", "qa-locked-tags-save"].includes(action))
      fail("UNKNOWN_ACTION", 400);
    const username = safeName(body.actorUsername);
    if (action === "qa-user-permissions-read" || action === "qa-user-permissions-save") {
      const target = String(body.targetUsername || "").trim();
      const selfRead = action === "qa-user-permissions-read" && (!target || safeName(target) === username);
      const actor = await verifyQaSession(username, String(body.sessionId || ""), selfRead ? "individual-self" : "individual-admin");
      const token = await getGoogleToken();
      const profile = selfRead ? actor.profile : await readPermissionTarget(target, token);
      if (!profile) {
        if (selfRead) return res.status(200).json({ username, role: actor.sessionRole, permissions: {}, revision: null, profileAvailable: false, status: "Active" });
        fail("Target profile not found; create its central account first", 404);
      }
      const stored = await readIndividualRecord(profile.username, token);
      const result = action === "qa-user-permissions-save"
        ? await saveIndividualRecord(actor, profile, stored, body, token)
        : permissionSnapshot(profile, stored);
      return res.status(200).json(result);
    }
    if (action === "qa-locked-tags-read" || action === "qa-locked-tags-save") {
      const actor = await verifyQaSession(username, String(body.sessionId || ""), "individual-self");
      if (!actor.profile || !qaAudioRole(actor.profile.role) || !qaAudioRole(actor.sessionRole))
        fail("Quality Assurance role required",403);
      const id=String(body.evaluationId||""), caseId=String(body.caseId||"");
      // Single case IDs only. Combined/imported case IDs need a separate identity check.
      if (!id || !isSafeDocumentId(id) || !/^AA\\d{3,}$/.test(caseId)) fail("Invalid case identity",400);
      const collection=String(process.env.VITE_FIREBASE_QA_EVALUATION_COLLECTION || process.env.VITE_QA_EVALUATION_TABLE || "qa_evaluations");
      if (!/^[a-zA-Z0-9_-]+$/.test(collection)) fail("Evaluation collection unavailable",503);
      const token=await getGoogleToken();
      const headers={authorization:"Bearer "+token,"content-type":"application/json"};
      const getRaw=async path=>{
        const response=await fetch(FIRESTORE+"/"+path,{headers,cache:"no-store",signal:AbortSignal.timeout(10000)});
        if(response.status===404)return null;
        if(!response.ok)fail("QA Tag data unavailable",503,"FIRESTORE_HTTP_"+response.status);
        return response.json();
      };
      const document=await getRaw(collection+"/"+encodeURIComponent(id));
      const row=decodeDocument(document);
      if(!document || row.case_id!==caseId)fail("Case unavailable or changed",409);
      const month=String(row.evaluation_month_key||row.raw_data_preview?.["Evaluation Month Key"]||row.audit_date||"").slice(0,7);
      let agent=String(row.agent_name||row.target_display_name||"").replace(/\\u00a0/g," ").replace(/\\s+/g," ").trim();
      if(["jirapongwongwangnoi","jirapongwongwaengnoi"].includes(agent.toLowerCase().replace(/[^a-z]/g,"")))agent="Jirapong Wongwangnoi";
      if(!/^\\d{4}-(0[1-9]|1[0-2])$/.test(month)||!agent)fail("Monthly result identity unavailable",409);
      const signature=await getRaw("qa_signature_documents/"+encodeURIComponent((month+"::"+agent).replace(/\\//g,"__")));
      const lock=decodeDocument(signature);
      if(!signature || !(lock.resultLockedAt||lock.result_locked_at||lock.confirmedAt||lock.confirmed_at))fail("Monthly result not confirmed locked; use normal edit",409);
      // Reject any appeal record rather than mutating its original history.
      const appealResponse=await fetch(FIRESTORE+":runQuery",{method:"POST",headers,body:JSON.stringify({structuredQuery:{from:[{collectionId:"qa_appeal_events"}],where:{fieldFilter:{field:{fieldPath:"case_id"},op:"EQUAL",value:{stringValue:caseId}}},limit:1}}),signal:AbortSignal.timeout(10000)});
      if(!appealResponse.ok)fail("Appeal status verification unavailable",503,"FIRESTORE_HTTP_"+appealResponse.status);
      if((await appealResponse.json()).some(x=>x.document))fail("Appeal history exists; this correction is not permitted",409);
      const catalogDoc=await getRaw("qa_system_settings/evaluation_issue_tags");
      const catalog=decodeDocument(catalogDoc)?.tags;
      if(!Array.isArray(catalog))fail("Shared QA Tag catalog unavailable",503);
      if(action==="qa-locked-tags-read")return res.status(200).json(lockedTagSnapshot(document,catalog,caseId));
      const correction=buildLockedTagWrite(document,catalog,caseId,body.expectedRevision,body.changes,body.reason);
      const prefix="projects/"+PROJECT+"/databases/(default)/documents/";
      const now=new Date().toISOString();
      const log={event_type:"qa_locked_tags_corrected",username:actor.username,role:actor.profile.role,timestamp:now,created_at:now,case_id:caseId,details:{evaluationId:id,agentName:agent,monthKey:month,reason:correction.reason,changes:correction.changes}};
      const response=await fetch(FIRESTORE+":commit",{method:"POST",headers,body:JSON.stringify({writes:[
        {update:{name:document.name,fields:correction.fields},updateMask:{fieldPaths:["topics","raw_data_preview"]},currentDocument:{updateTime:document.updateTime}},
        {update:{name:prefix+"qa_access_logs/locked-tags-"+randomUUID(),fields:firestoreFields(log)},currentDocument:{exists:false}},
        {update:{name:prefix+"qa_evaluation_progress/__result_revision::"+encodeURIComponent(actor.username),fields:firestoreFields({resultRevision:true,evaluationId:id,revision:randomUUID(),updatedAt:now})}}
      ]}),signal:AbortSignal.timeout(10000)});
      if(response.status===409||response.status===412)fail("Case changed; reopen before saving",409);
      if(!response.ok)fail("QA Tag correction not saved",503,"FIRESTORE_HTTP_"+response.status);
      const result=await response.json();
      if(!result.writeResults?.[0]?.updateTime)fail("QA Tag save could not be verified",503);
      return res.status(200).json({caseId,revision:result.writeResults[0].updateTime,topics:correction.topics});
    }
    if (action === "qa-audio-download") {
      const actor = await verifyQaSession(username, String(body.sessionId || ""), "audio");
      const token = await getGoogleToken();
      const collection = String(process.env.VITE_FIREBASE_QA_EVALUATION_COLLECTION || process.env.VITE_QA_EVALUATION_TABLE || "qa_evaluations");
      if (!/^[a-zA-Z0-9_-]+$/.test(collection)) fail("Audio collection unavailable", 503);
      const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
      const result = await getQaAudioManifest({
        actor, selections: body.selections,
        readEvaluation: async id => {
          const response = await fetch(FIRESTORE + "/" + collection + "/" + encodeURIComponent(id), {headers,cache:"no-store",signal:AbortSignal.timeout(10000)});
          if (response.status === 404) return null;
          if (!response.ok) fail("Recording source unavailable", 503, "FIRESTORE_HTTP_" + response.status);
          return decodeDocument(await response.json());
        },
        writeLog: async entry => {
          const values = v => Array.isArray(v) ? {arrayValue:{values:v.map(values)}} :
            v && typeof v === "object" ? {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,values(x)]))}} :
            typeof v === "number" ? {integerValue:String(v)} : {stringValue:String(v ?? "")};
          const fields = Object.fromEntries(Object.entries(entry).map(([k,v])=>[k,values(v)]));
          const response = await fetch(FIRESTORE + "/qa_access_logs", {method:"POST",headers,body:JSON.stringify({fields}),signal:AbortSignal.timeout(10000)});
          if (!response.ok) fail("Download audit log unavailable",503,"FIRESTORE_HTTP_"+response.status);
        }
      });
      return res.status(200).json(result);
    }
    const actor = await verifyQaSession(username, String(body.sessionId || ""), action !== "list");
    const bridgeUrl = String(process.env.SPARKS_SUPABASE_BRIDGE_URL || "");
    const bridgeToken = String(process.env.SPARKS_SUPABASE_BRIDGE_TOKEN || "");
    if (!/^https:\/\/[^\s]+\/functions\/v1\/qa-sparks-runtime(?:-preview|-test)?$/.test(bridgeUrl) || bridgeToken.length < 40)
      fail("Quick Access storage is not configured", 503);
    const url = bridgeUrl.replace(/qa-sparks-runtime(?:-preview|-test)?$/, "qa-dashboard-quick-access");
    const response = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json", "x-qa-sparks-server-secret": bridgeToken },
      body: JSON.stringify({ action, actorUsername: actor.username, isAdmin: actor.admin,
        ...(action === "create" || action === "update" ? { link: body.link } : {}),
        ...(action === "update" || action === "delete" ? { id: body.id } : {}),
        ...(action === "reorder" ? { ids: body.ids } : {}) }),
      signal: AbortSignal.timeout(16000),
    });
    const answer = await response.json().catch(() => ({}));
    // A Supabase bridge rejection is not the user's QA Dashboard session expiring.
    if (response.status === 401 || response.status === 403) {
      console.error("Quick Access service-to-service authorization rejected", response.status);
      return res.status(503).json({ error: "QUICK_ACCESS_STORAGE_AUTH_UNAVAILABLE", code: "STORAGE_AUTH_UNAVAILABLE" });
    }
    return res.status(response.status).json(answer);
  } catch (error) {
    const status = Number(error?.status) || 503;
    if (status >= 500) console.error("Quick Access API unavailable", error instanceof Error ? error.name : "unknown");
    const diagnosticCode = String(error?.code || "");
    const safeCode = /^(SESSION_[A-Z_]+|FIRESTORE_HTTP_[1-5][0-9][0-9])$/.test(diagnosticCode);
    if (status === 401 && safeCode) console.warn("Quick Access rejected inactive QA session", diagnosticCode);
    if (status === 503 && safeCode) console.warn("Quick Access storage unavailable", diagnosticCode);
    return res.status(status).json({ error: status >= 500 ? "QUICK_ACCESS_UNAVAILABLE" : String(error?.message || "UNAUTHORIZED"), ...(safeCode ? { code: diagnosticCode } : {}) });
  }
}

