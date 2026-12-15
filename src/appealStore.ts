import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  limit as firestoreLimit,
  orderBy,
  query,
  setDoc,
  runTransaction,
  where,
} from "firebase/firestore";
import { firebaseDb } from "./firebaseClient";
import { fetchDashboardRevision } from "./dashboardRevision";
import { assertFirestoreReadAllowed, isFirestoreQuotaError, noteFirestoreReadError, invalidateFirestoreReads, recordFirestoreSnapshotDocs } from "./firestoreReadPolicy";
import { canonicalizeAgentName } from "./lib/agentIdentity";
import { checkAppealSourceCases } from "./appealCaseAvailability";
import { fetchStoredEvaluationsForCases } from "./evaluationStore";
import { canonicalAgentIdentityKey } from "./lib/agentIdentity";
import { monthlyResultScope, MonthlyResultLockCheckError, prepareMonthlyResultReferences, readMonthlyResultReferences, touchMonthlyResults } from "./monthlyResultLockStore";

export type AppealLogUser = {
  username?: string;
  displayName?: string;
  role?: string;
  agentName?: string;
  loginAt?: string;
} | null;

export type AppealLogEvent = {
  id?: string;
  created_at?: string;
  event_type: string;
  username?: string;
  display_name?: string;
  role?: string;
  agent_name?: string;
  tab?: string;
  case_id?: string;
  target_agent?: string;
  details?: Record<string, unknown>;
  user_agent?: string;
  page_url?: string;
  session_login_at?: string;
  source_case_unavailable?: boolean;
};

type FetchOptions = number | {
  limit?: number;
  offset?: number;
  cacheTtlMs?: number;
  forceRefresh?: boolean;
  requestId?: string;
  caseId?: string;
};

const APPEAL_EVENTS_COLLECTION = "qa_appeal_events";
const DEFAULT_APPEAL_EVENT_LIMIT = 500;
const MAX_APPEAL_EVENT_LIMIT = 2000;
const APPEAL_EVENT_READ_CACHE_TTL_MS = 5 * 60 * 1000;

export const APPEAL_EVENT_TYPES = new Set([
  "appeal_request_submitted",
  "appeal_request_reviewed",
  "appeal_request_reset",
  "appeal_internal_message",
  "appeal_additional_round_opened",
  "appeal_additional_round_cancelled",
  "appeal_additional_round_expired",
  "appeal_additional_evidence_submitted",
  "appeal_additional_access_requested",
  "appeal_additional_access_decided",
  "appeal_submission_edit_started",
  "appeal_submission_draft_saved",
  "appeal_submission_resubmitted",
  "appeal_additional_reason_option_added",
  "appeal_case_override_added",
  "appeal_case_override_removed",
]);

type CachedAppealEventRequest = {
  expiresAt: number;
  promise: Promise<AppealLogEvent[]>;
};

const appealEventReadCache = new Map<string, CachedAppealEventRequest>();
// Share identical unscoped Firestore snapshots across consumers with different
// event-type filters. Explicit approval/request checks remain server-scoped.
type RecentAppealSnapshot = Pick<Awaited<ReturnType<typeof getDocs>>, "docs"> & { fromCache?: boolean };
type RecentAppealRead = {
  expiresAt: number;
  pending: boolean;
  forced: boolean;
  promise: Promise<RecentAppealSnapshot>;
};
const appealCollectionSnapshotCache = new Map<number, RecentAppealRead>();

function recentAppealSnapshot(maxDocs: number, forceRefresh: boolean): Promise<RecentAppealSnapshot> {
  const now = Date.now();
  // A larger ordered snapshot covers the same prefix. Never widen a
  // request's returned document range or use this for scoped approval checks.
  const reusable = [...appealCollectionSnapshotCache.entries()]
    .filter(([limit, entry]) => limit >= maxDocs &&
      (forceRefresh ? entry.pending && entry.forced : entry.pending || entry.expiresAt > now))
    .sort(([a], [b]) => a - b)[0];
  if (reusable) return reusable[1].promise.then(snapshot => ({ docs: snapshot.docs.slice(0, maxDocs), fromCache: snapshot.fromCache }));
  assertFirestoreReadAllowed();
  const entry: RecentAppealRead = {
    expiresAt: 0, pending: true, forced: forceRefresh,
    promise: Promise.resolve().then(() => getDocs(query(
      collection(firebaseDb, APPEAL_EVENTS_COLLECTION),
      orderBy("created_at", "desc"),
      firestoreLimit(maxDocs)
    ))).then(snapshot => {
      recordFirestoreSnapshotDocs("appeal:recent-collection", snapshot.docs.length);
      entry.pending = false;
      entry.expiresAt = Date.now() + APPEAL_EVENT_READ_CACHE_TTL_MS;
      return { docs: snapshot.docs, fromCache: snapshot.metadata?.fromCache === true };
    }).catch(error => {
      noteFirestoreReadError(error);
      if (appealCollectionSnapshotCache.get(maxDocs) === entry) appealCollectionSnapshotCache.delete(maxDocs);
      throw error;
    }),
  };
  appealCollectionSnapshotCache.set(maxDocs, entry);
  return entry.promise;
}

export function isAppealEventType(eventType: string) {
  return APPEAL_EVENT_TYPES.has(String(eventType || "").trim());
}

function sanitizeId(value: string) {
  return String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 240);
}

function normalizeFetchOptions(options: FetchOptions | undefined) {
  const parsed = typeof options === "number" || options === undefined
    ? { limit: options ?? DEFAULT_APPEAL_EVENT_LIMIT }
    : options;

  const rawLimit = Number(parsed.limit ?? DEFAULT_APPEAL_EVENT_LIMIT);
  const limit = Math.min(
    Math.max(Number.isFinite(rawLimit) ? Math.floor(rawLimit) : DEFAULT_APPEAL_EVENT_LIMIT, 1),
    MAX_APPEAL_EVENT_LIMIT
  );

  const rawOffset = Number(parsed.offset ?? 0);
  const offset = Math.max(Number.isFinite(rawOffset) ? Math.floor(rawOffset) : 0, 0);

  const rawCacheTtlMs = Number(parsed.cacheTtlMs ?? APPEAL_EVENT_READ_CACHE_TTL_MS);
  const cacheTtlMs = Math.max(
    Number.isFinite(rawCacheTtlMs) ? rawCacheTtlMs : APPEAL_EVENT_READ_CACHE_TTL_MS,
    0
  );

  return {
    limit,
    offset,
    cacheTtlMs,
    forceRefresh: parsed.forceRefresh === true,
    requestId: typeof parsed === "number" ? "" : String(parsed.requestId || "").trim(),
    caseId: typeof parsed === "number" ? "" : String(parsed.caseId || "").trim(),
  };
}

type InboxAppealSnapshot = { events: AppealLogEvent[]; discussions: AppealLogEvent[] };
const inboxAppealSnapshots = new Map<string, { revision: string; promise: Promise<InboxAppealSnapshot> }>();
// Session-scoped, role-scoped read-only UI cache. A fresh server revision is
// always required before reuse; approval/submit flows never trust this cache.
const INBOX_SESSION_KEY = "qa-dashboard:appeal-inbox-session:v1";
const INBOX_SESSION_MAX_AGE_MS = 30 * 60_000;
const REVIEW_SESSION_KEY = "qa-dashboard:appeal-review-session:v1";
const REVIEW_SESSION_MAX_AGE_MS = 24 * 60 * 60_000;

function readInboxSessionSnapshot(identity: string, revision: string): InboxAppealSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(INBOX_SESSION_KEY) || "null");
    if (!cached || cached.identity !== identity || cached.revision !== revision ||
        !Number.isFinite(cached.savedAt) || cached.savedAt > Date.now() ||
        Date.now() - cached.savedAt > INBOX_SESSION_MAX_AGE_MS ||
        !Array.isArray(cached.events) || !Array.isArray(cached.discussions)) return null;
    return { events: cached.events, discussions: cached.discussions };
  } catch { return null; }
}

function saveInboxSessionSnapshot(identity: string, revision: string, value: InboxAppealSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(INBOX_SESSION_KEY, JSON.stringify({
      identity, revision, savedAt: Date.now(), events: value.events, discussions: value.discussions,
    }));
  } catch {
    // Storage can be disabled or too small; a full server fetch still works.
  }
}

// Rebuild event projections only after a small revision query detects changes.
// Evaluations are included in that revision so source-case deletion is noticed.
export async function fetchAppealInboxSnapshot(user: { username: string; role: string }): Promise<InboxAppealSnapshot> {
  const identity = user.username.trim().toLowerCase() + ":" + user.role;
  let revision: string | null = null;
  try { revision = await fetchDashboardRevision(); } catch (error) {
    if (isFirestoreQuotaError(error)) { noteFirestoreReadError(error); throw error; }
    // A missing aggregate permission/index must not remove existing Inbox tasks.
  }
  const cached = inboxAppealSnapshots.get(identity);
  if (revision !== null && cached?.revision === revision) return cached.promise;
  if (revision !== null) {
    const saved = readInboxSessionSnapshot(identity, revision);
    if (saved) {
      const promise = Promise.resolve(saved);
      inboxAppealSnapshots.set(identity, { revision, promise });
      return promise;
    }
  }
  assertFirestoreReadAllowed();
  const promise = Promise.all([
    fetchAppealEvents([
      "appeal_request_submitted", "appeal_request_reviewed", "appeal_request_reset",
      "appeal_additional_access_requested", "appeal_additional_access_decided", "appeal_additional_round_opened",
      "appeal_additional_round_cancelled", "appeal_additional_round_expired", "appeal_additional_evidence_submitted",
      "appeal_submission_edit_started", "appeal_submission_draft_saved", "appeal_submission_resubmitted",
    ], { limit: 2000, forceRefresh: true }),
    fetchAppealDiscussionInboxEvents(user),
  ]).then(([events, discussions]) => {
    const result = { events, discussions };
    if (revision !== null) saveInboxSessionSnapshot(identity, revision, result);
    return result;
  }).catch(error => {
    if (inboxAppealSnapshots.get(identity)?.promise === promise) inboxAppealSnapshots.delete(identity);
    noteFirestoreReadError(error);
    throw error;
  });
  if (revision !== null) {
    if (inboxAppealSnapshots.size > 10) inboxAppealSnapshots.clear();
    inboxAppealSnapshots.set(identity, { revision, promise });
  }
  return promise;
}

export function clearAppealEventReadCache(preserveDisplaySnapshot = false) {
  if (!preserveDisplaySnapshot) { try { if (typeof window !== "undefined") { window.sessionStorage.removeItem(INBOX_SESSION_KEY); window.sessionStorage.removeItem(REVIEW_SESSION_KEY); } } catch {} }
  appealEventReadCache.clear();
  appealCollectionSnapshotCache.clear();
  inboxAppealSnapshots.clear();
  invalidateFirestoreReads("dashboard:revision");
}

async function cachedAppealEventRequest(
  cacheKey: string,
  cacheTtlMs: number,
  forceRefresh: boolean,
  request: () => Promise<AppealLogEvent[]>
) {
  const now = Date.now();
  const cached = appealEventReadCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > now) return cached.promise;

  assertFirestoreReadAllowed();
  const promise = request().catch((error) => {
    noteFirestoreReadError(error);
    appealEventReadCache.delete(cacheKey);
    throw error;
  });

  appealEventReadCache.set(cacheKey, {
    expiresAt: now + cacheTtlMs,
    promise,
  });

  return promise;
}

function toAppealLogEvent(id: string, row: any): AppealLogEvent {
  const fullReviewerName = canonicalizeAgentName(row.agent_name || row.agentName);
  return {
    id,
    created_at: String(row.created_at || row.createdAt || ""),
    event_type: String(row.event_type || row.eventType || ""),
    username: String(row.username || ""),
    display_name: fullReviewerName || canonicalizeAgentName(row.display_name || row.displayName),
    role: String(row.role || ""),
    agent_name: fullReviewerName,
    tab: String(row.tab || row.details?.tab || ""),
    case_id: String(row.case_id || row.caseId || row.details?.caseId || ""),
    target_agent: canonicalizeAgentName(row.target_agent || row.targetAgent || row.details?.agent),
    details: row.details && typeof row.details === "object" ? row.details : {},
    user_agent: String(row.user_agent || ""),
    page_url: String(row.page_url || ""),
    session_login_at: String(row.session_login_at || row.sessionLoginAt || ""),
  };
}

async function prepareAppealEvent(
  user: AppealLogUser,
  eventType: string,
  payload: Partial<AppealLogEvent> = {}
) {
  if (!user || !isAppealEventType(eventType)) return null;
  if (["appeal_request_reviewed", "appeal_request_reset", "appeal_additional_round_opened", "appeal_additional_round_cancelled", "appeal_additional_round_expired", "appeal_additional_access_decided"].includes(eventType) && String(user.role || "") !== "Quality Assurance") return null;
  if (eventType === "appeal_internal_message" && user.role !== "Quality Assurance") {
    const messages = await fetchAppealDiscussionEvents(String(payload.details?.requestId || ""));
    if (String(payload.details?.seniorUsername || "") !== user.username || !messages.some(event =>
      event.username !== user.username && event.details?.senderRole === "Quality Assurance" &&
      event.details?.seniorUsername === user.username &&
      (!payload.details?.threadId || event.details?.threadId === payload.details.threadId))) return null;
  }
  if (eventType === "appeal_additional_round_expired") return null; // The scheduled server endpoint alone records expiry.
  if (["appeal_additional_access_requested", "appeal_submission_edit_started", "appeal_submission_draft_saved", "appeal_submission_resubmitted"].includes(eventType) && !String(user.username || "").trim()) return false;
  if (eventType === "appeal_additional_access_requested" && (!String(payload.details?.requestId || "").trim() || !String(payload.details?.reason || "").trim())) throw new Error("ต้องระบุเคสและเหตุผลที่ขออุทธรณ์เพิ่มเติม");
  if (eventType === "appeal_additional_round_opened" && String(user.role || "") !== "Quality Assurance") return false;
  if (eventType === "appeal_additional_reason_option_added" && String(user.role || "") !== "Quality Assurance") return false;
  if (eventType === "appeal_additional_reason_option_added") {
    const reason = String(payload.details?.reason || "").trim();
    if (!reason || reason.length > 180) throw new Error("เหตุผลต้องมีความยาวไม่เกิน 180 ตัวอักษร");
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(String(payload.details?.optionId || ""))) {
      throw new Error("Invalid appeal reason option ID");
    }
  }

  if (["appeal_request_submitted", "appeal_request_reviewed", "appeal_additional_round_opened", "appeal_additional_evidence_submitted"].includes(eventType)) {
    const [checked] = await checkAppealSourceCases([{ ...payload, event_type: eventType }]);
    if (checked.source_case_unavailable) throw new Error("เคสต้นทางถูกลบแล้ว ไม่สามารถยื่นหรือบันทึกผลอุทธรณ์ของเคสนี้ได้");
  }

  const now = new Date().toISOString();
  const details = payload.details && typeof payload.details === "object" ? payload.details : {};
  const requestId = String((details as any).requestId || payload.id || payload.case_id || now);
  // Keep each review revision. Reusing its ID makes a retry idempotent while
  // preserving the original submission and all earlier review documents.
  const reviewId = eventType === "appeal_request_reviewed"
    ? String(details.reviewId || `${Date.now()}-${crypto.randomUUID()}`)
    : "";
  const messageId = eventType === "appeal_internal_message" ? String(details.messageId || "") : "";
  if (eventType === "appeal_internal_message" && !/^[a-zA-Z0-9_-]{8,100}$/.test(messageId)) {
    throw new Error("Internal appeal message requires a unique message ID");
  }
  const roundId = ["appeal_additional_round_opened", "appeal_additional_evidence_submitted", "appeal_additional_round_cancelled", "appeal_additional_round_expired"].includes(eventType)
    ? String(details.roundId || "") : "";
  if (["appeal_additional_round_opened", "appeal_additional_evidence_submitted", "appeal_additional_round_cancelled", "appeal_additional_round_expired"].includes(eventType) &&
      !/^[a-zA-Z0-9_-]{8,100}$/.test(roundId)) throw new Error("Appeal round ID is invalid");
  if (eventType === "appeal_additional_round_cancelled" &&
    (!String(details.reason || "").trim() || !String(details.cancelledAt || "").trim())) {
    throw new Error("ต้องระบุเหตุผลและเวลายกเลิกรอบอุทธรณ์เพิ่มเติม");
  }
  const submissionId = eventType === "appeal_additional_evidence_submitted" ? String(details.submissionId || "") : "";
  if (eventType === "appeal_additional_evidence_submitted" && !/^[a-zA-Z0-9_-]{8,100}$/.test(submissionId)) {
    throw new Error("Appeal evidence submission ID is invalid");
  }
  const reasonOptionId = eventType === "appeal_additional_reason_option_added" ? String(details.optionId || "") : "";
  const workflowId = ["appeal_additional_access_requested", "appeal_additional_access_decided", "appeal_submission_edit_started", "appeal_submission_draft_saved", "appeal_submission_resubmitted"].includes(eventType) ? String(details.workflowId || "") : "";
  if (workflowId && !/^[a-zA-Z0-9_-]{8,100}$/.test(workflowId)) throw new Error("Invalid appeal workflow event ID");
  const docId = sanitizeId(reasonOptionId
    ? `${eventType}-${reasonOptionId}`
    : `${eventType}-${requestId}${reviewId ? `-${reviewId}` : ""}${messageId ? `-${messageId}` : ""}${roundId ? `-${roundId}` : ""}${submissionId ? `-${submissionId}` : ""}${workflowId ? `-${workflowId}` : ""}`);
  const reviewerNameCandidates = [user.agentName, user.displayName]
    .map((value) => canonicalizeAgentName(value || ""))
    .filter(Boolean)
    .sort((a, b) => b.split(/\s+/).length - a.split(/\s+/).length);
  const fullReviewerName = reviewerNameCandidates[0] || canonicalizeAgentName(user.username || "");
  // appeal-reviewer-loading-fix-v64-store

  return {
    reference: doc(firebaseDb, APPEAL_EVENTS_COLLECTION, docId),
    data: {
      event_type: eventType,
      username: user.username || "",
      display_name: fullReviewerName,
      role: user.role || "",
      // Keep the canonical reviewer name in both identity fields so downstream
      // Case Detail / Appeal PDF exports never lose the QA reviewer when
      // agentName is empty but displayName is available.
      agent_name: fullReviewerName,
      tab: payload.tab || "",
      case_id: payload.case_id || "",
      target_agent: canonicalizeAgentName(payload.target_agent),
      details: reviewId ? { ...details, reviewId } : details,
      user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "",
      page_url: typeof window !== "undefined" ? window.location.href : "",
      session_login_at: user.loginAt || "",
      created_at: now,
      updated_at: now,
    },
  };
}

function notifyAppealChanged() {
  clearAppealEventReadCache();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("qa-dashboard-data-refresh"));
}

async function prepareAppealMonthlyReferences(payload: Partial<AppealLogEvent>) {
  const caseId = String(payload.case_id || payload.details?.caseId || "").trim();
  const requestId = String(payload.details?.requestId || "").trim();
  const caseIds = [...new Set([caseId, ...(caseId.match(/[A-Za-z]{1,6}\d{3,}/g) || [])].filter(Boolean))];
  const [cases, events] = await Promise.all([
    caseIds.length ? fetchStoredEvaluationsForCases(caseIds) : Promise.resolve([]),
    requestId || caseId ? getDocsFromServer(query(collection(firebaseDb, APPEAL_EVENTS_COLLECTION),
      where(requestId ? "details.requestId" : "case_id", "==", requestId || caseId), firestoreLimit(500))) : Promise.resolve(null),
  ]);
  const requestedOwner = canonicalAgentIdentityKey(payload.target_agent || payload.details?.agent);
  const sourceRows = cases.filter(item => !requestedOwner || canonicalAgentIdentityKey(item.agentName) === requestedOwner);
  const originalRows = events?.docs.map(item => item.data()).filter(row => row.event_type === "appeal_request_submitted") || [];
  const scopes = [...sourceRows, ...originalRows, payload].map(monthlyResultScope)
    .filter((scope): scope is NonNullable<typeof scope> => Boolean(scope));
  if (!scopes.length) throw new MonthlyResultLockCheckError();
  return prepareMonthlyResultReferences(scopes);
}

export async function writeAppealEvent(user: AppealLogUser, eventType: string, payload: Partial<AppealLogEvent> = {}) {
  const prepared = await prepareAppealEvent(user, eventType, payload);
  if (!prepared) return false;
  if (eventType === "appeal_additional_reason_option_added") {
    await setDoc(prepared.reference, prepared.data, { merge: true });
  } else {
    const references = await prepareAppealMonthlyReferences(payload);
    await runTransaction(firebaseDb, async transaction => {
      await readMonthlyResultReferences(transaction, references);
      transaction.set(prepared.reference, prepared.data, { merge: true });
      touchMonthlyResults(transaction, references);
    });
  }
  notifyAppealChanged();
  return true;
}

// Updates retain the message's identity and original sender. Reassignment removes
// the original recipient's Inbox query match rather than creating a second task.
export async function updateAppealDiscussionMessage(user: AppealLogUser, original: AppealLogEvent, payload: Partial<AppealLogEvent>) {
  if (!user?.username || original.username !== user.username || original.event_type !== "appeal_internal_message") return false;
  const requestId = String(original.details?.requestId || "");
  const messageId = String(original.details?.messageId || "");
  if (!requestId || !messageId || payload.details?.requestId !== requestId || payload.case_id !== original.case_id || payload.target_agent !== original.target_agent) return false;
  if (user.role !== "Quality Assurance" && payload.details?.seniorUsername !== original.details?.seniorUsername) return false;
  const prepared = await prepareAppealEvent(user, "appeal_internal_message", {...payload, details: {...payload.details, messageId}});
  if (!prepared) return false;
  const references = await prepareAppealMonthlyReferences(payload);
  const snapshot = await getDocsFromServer(query(collection(firebaseDb, APPEAL_EVENTS_COLLECTION), where("details.requestId", "==", requestId), firestoreLimit(500)));
  const stored = snapshot.docs.find(item => item.data()?.details?.messageId === messageId && item.data()?.event_type === "appeal_internal_message");
  if (!stored || stored.data().username !== user.username) throw new Error("Message owner does not match");
  const current = stored.data();
  if (String(current.details?.revisionId || "") !== String(original.details?.revisionId || "")) throw new Error("Message changed. Reload before editing.");
  const now = new Date().toISOString();
  await runTransaction(firebaseDb, async transaction => {
    await readMonthlyResultReferences(transaction, references);
    transaction.set(stored.ref, {
      ...current,
      details: {...current.details, ...payload.details, senderRole: current.details?.senderRole || current.role, senderName: current.details?.senderName || current.display_name || user.username, messageId, sentAt: current.details?.sentAt || current.created_at,
        threadId: current.details?.threadId || (current.details?.senderRole === "Quality Assurance" ? messageId : ""),
        editedAt: now, revisionId: crypto.randomUUID(),
        revisions: [...(Array.isArray(current.details?.revisions) ? current.details.revisions : []), {
          message: current.details?.message || "", topicCode: current.details?.topicCode || "",
          seniorUsername: current.details?.seniorUsername || "", evidenceImages: current.details?.evidenceImages || [],
          editedAt: now, editedBy: user.username,
        }],
      }, updated_at: now,
    });
    touchMonthlyResults(transaction, references);
  });
  notifyAppealChanged();
  return true;
}

// Permission approval and its 72-hour round become visible together. A failed
// write cannot leave the owner with an approval but no usable submission form.
export async function writeAdditionalAppealAccessDecision(user: AppealLogUser,
  decision: Partial<AppealLogEvent>, round?: Partial<AppealLogEvent>) {
  if (user?.role !== "Quality Assurance") return false;
  if (Boolean(decision.details?.approved) !== Boolean(round)) throw new Error("Approval requires its additional appeal round");
  if (round && (!Array.isArray(round.details?.topics) || !round.details.topics.length ||
      round.details.requestId !== decision.details?.requestId || round.details.accessId !== decision.details?.accessId))
    throw new Error("Additional appeal topics and permission must belong to the same request");
  const preparedDecision = await prepareAppealEvent(user, "appeal_additional_access_decided", decision);
  const preparedRound = round ? await prepareAppealEvent(user, "appeal_additional_round_opened", round) : null;
  if (!preparedDecision || (round && !preparedRound)) return false;
  const references = await prepareAppealMonthlyReferences(decision);
  try {
    await runTransaction(firebaseDb, async transaction => {
      const existingDecision = await transaction.get(preparedDecision.reference);
      const existingRound = preparedRound ? await transaction.get(preparedRound.reference) : null;
      await readMonthlyResultReferences(transaction, references);
      if (existingDecision.exists()) {
        const stored = existingDecision.data().details;
        if (stored.approved !== decision.details?.approved) throw new Error("Permission already decided");
        // Retrying a saved approval never changes its deadline or creates a second round.
        if (!preparedRound || existingRound?.exists()) return;
      }
      transaction.set(preparedDecision.reference, preparedDecision.data, { merge: true });
      if (preparedRound && !existingRound?.exists()) transaction.set(preparedRound.reference, preparedRound.data, { merge: true });
      touchMonthlyResults(transaction, references);
    });
  } catch (error) {
    // Deployed rules can allow collection queries and writes while denying the
    // individual document get() required by transactions. The fallback remains
    // atomic and does not bypass Firestore write authorization.
    if (String((error as { code?: string })?.code || "") !== "permission-denied") throw error;
    const accessId = String(decision.details?.accessId || "").trim();
    const requestId = String(decision.details?.requestId || "").trim();
    if (!accessId || !requestId) throw error;
    const snapshot = await getDocs(query(
      collection(firebaseDb, APPEAL_EVENTS_COLLECTION),
      where("details.accessId", "==", accessId),
      firestoreLimit(30)
    ));
    const matches = snapshot.docs.map(item => item.data()).filter(item =>
      String(item?.details?.requestId || "") === requestId);
    const previousDecision = matches.find(item => item.event_type === "appeal_additional_access_decided");
    const previousRound = matches.find(item => item.event_type === "appeal_additional_round_opened");
    if (previousDecision) {
      if (Boolean(previousDecision.details?.approved) !== Boolean(decision.details?.approved)) {
        throw new Error("Permission already decided");
      }
      if (preparedRound && !previousRound &&
          String(previousDecision.details?.decidedAt || "") !== String(round?.details?.openedAt || "")) {
        throw new Error("Original approval time does not match");
      }
    }
    if (!previousDecision || (preparedRound && !previousRound)) {
      await runTransaction(firebaseDb, async transaction => {
        await readMonthlyResultReferences(transaction, references);
        if (!previousDecision) transaction.set(preparedDecision.reference, preparedDecision.data, { merge: true });
        if (preparedRound && !previousRound) transaction.set(preparedRound.reference, preparedRound.data, { merge: true });
        touchMonthlyResults(transaction, references);
      });
    }
  }
  notifyAppealChanged();
  return true;
}

// Read a single appeal's private discussion by requestId rather than mixing
// conversation traffic into the latest 2,000 scored appeal events.
// Authorized recipients may see an out-of-team appeal only after QA
// explicitly directs an internal message to their account.
export async function fetchAssignedAppealRequestIds(username: string): Promise<string[]> {
  const target = String(username || "").trim();
  if (!target) return [];
  const snapshot = await getDocs(query(
    collection(firebaseDb, APPEAL_EVENTS_COLLECTION),
    where("details.seniorUsername", "==", target),
    firestoreLimit(500)
  ));
  return [...new Set(snapshot.docs
    .map(item => toAppealLogEvent(item.id, item.data()))
    .filter(event => event.event_type === "appeal_internal_message")
    .map(event => String(event.details?.requestId || "").trim())
    .filter(Boolean))];
}

// Reasons are shared between QA sessions and kept outside the scored appeal
// event list. Only QA can create options; reading does not change case history.
export async function fetchAdditionalAppealReasonOptions(): Promise<string[]> {
  const snapshot = await getDocs(query(
    collection(firebaseDb, APPEAL_EVENTS_COLLECTION),
    where("event_type", "==", "appeal_additional_reason_option_added"),
    firestoreLimit(200)
  ));
  const options = snapshot.docs
    .map(item => String(item.data()?.details?.reason || "").trim())
    .filter(Boolean);
  return [...new Map(options.map(reason => [reason.toLocaleLowerCase("th"), reason])).values()]
    .sort((a, b) => a.localeCompare(b, "th"));
}

export async function fetchAppealDiscussionEvents(requestId: string, viewer?: AppealLogUser): Promise<AppealLogEvent[]> {
  const target = String(requestId || "").trim();
  if (!target) return [];
  const snapshot = await getDocs(
    query(
      collection(firebaseDb, APPEAL_EVENTS_COLLECTION),
      where("details.requestId", "==", target),
      ...(viewer && viewer.role !== "Quality Assurance" ? [where("details.seniorUsername", "==", viewer.username || "")] : []),
      firestoreLimit(500)
    )
  );
  return snapshot.docs
    .map(item => toAppealLogEvent(item.id, item.data()))
    .filter(event => event.event_type === "appeal_internal_message")
    .map(event => {
      if (!viewer || viewer.role === "Quality Assurance") return event;
      const {revisions, ...details} = event.details || {};
      return {...event, details};
    })
    .sort((a, b) => Date.parse(String(a.created_at || "")) - Date.parse(String(b.created_at || "")));
}

export async function fetchAppealEvents(
  eventTypes: string[] = [...APPEAL_EVENT_TYPES],
  options: FetchOptions = DEFAULT_APPEAL_EVENT_LIMIT
) {
  const cleanEventTypes = eventTypes.map((item) => item.trim()).filter(isAppealEventType);
  if (!cleanEventTypes.length) return [];

  const { limit, offset, cacheTtlMs, forceRefresh, requestId, caseId } = normalizeFetchOptions(options);
  const sortedTypes = [...cleanEventTypes].sort().join(",");
  const scopedLimit = Math.min(limit + offset, 250);

  return cachedAppealEventRequest(
    `firebase-appeal-events:${sortedTypes}:${limit}:${offset}:${requestId}:${caseId}`,
    cacheTtlMs,
    forceRefresh,
    async () => {
      // Approval checks only the selected request, not the last 2,000 events
      // for every agent. A one-field equality query avoids composite indexes.
      const snapshot = requestId
        ? await getDocs(query(collection(firebaseDb, APPEAL_EVENTS_COLLECTION),
          where("details.requestId", "==", requestId), firestoreLimit(scopedLimit)))
        : caseId
          ? await getDocs(query(collection(firebaseDb, APPEAL_EVENTS_COLLECTION),
            where("case_id", "==", caseId), firestoreLimit(scopedLimit)))
          : await recentAppealSnapshot(limit + offset, forceRefresh);
      // Never approve from an incomplete history; a missing Reset or newer
      // approval would make the authorization check unsafe.
      if ((requestId || caseId) && snapshot.docs.length === scopedLimit) {
        throw new Error("คำขอนี้มีประวัติมากเกินขีดจำกัด กรุณาติดต่อ QA เพื่อตรวจสอบก่อนอนุมัติ");
      }
      const events = snapshot.docs
        .map((item) => toAppealLogEvent(item.id, item.data()))
        .filter((item) => cleanEventTypes.includes(item.event_type))
        .sort((a,b) => (Date.parse(String(b.created_at || "")) || 0) - (Date.parse(String(a.created_at || "")) || 0))
        .slice(offset, offset + limit);
      return checkAppealSourceCases(events);
    }
  );
}

// Display-only recovery for a currently authorized, unrestricted QA reviewer.
// Never use the saved snapshot to authorize approvals, resets or submissions.
export async function fetchAppealReviewDisplay(
  eventTypes: string[],
  user: { username: string; role: string },
  forceRefresh = false,
  cacheOnly = false
): Promise<{ events: AppealLogEvent[] | null; verified: boolean; savedAt?: number }> {
  if (!user.username || user.role !== "Quality Assurance") throw new Error("QA review access required");
  const identity = user.username.trim().toLowerCase() + ":" + user.role;
  const filter = (events: AppealLogEvent[]) => events.filter(event => eventTypes.includes(event.event_type));
  const savedSnapshot = () => {
    try {
      for (const key of [REVIEW_SESSION_KEY, INBOX_SESSION_KEY]) {
        const saved = JSON.parse(window.sessionStorage.getItem(key) || "null");
        if (saved?.identity === identity && Number.isFinite(saved.savedAt) &&
            saved.savedAt <= Date.now() && Date.now() - saved.savedAt <= REVIEW_SESSION_MAX_AGE_MS &&
            Array.isArray(saved.events)) return { events: filter(saved.events), verified: false, savedAt: saved.savedAt };
      }
    } catch { /* Unavailable storage must not trigger another server read. */ }
    return { events: null, verified: false };
  };
  if (cacheOnly) return savedSnapshot();
  let snapshot: RecentAppealSnapshot;
  try {
    snapshot = await recentAppealSnapshot(MAX_APPEAL_EVENT_LIMIT, forceRefresh);
  } catch (error) {
    noteFirestoreReadError(error);
    return savedSnapshot();
  }
  const raw = filter(snapshot.docs.map(item => toAppealLogEvent(item.id, item.data())));
  if (snapshot.fromCache) {
    const saved = savedSnapshot();
    return saved.events !== null ? saved : { events: raw.length ? raw : null, verified: false };
  }
  try {
    assertFirestoreReadAllowed();
    const events = await checkAppealSourceCases(raw);
    const savedAt = Date.now();
    try {
      window.sessionStorage.setItem(REVIEW_SESSION_KEY, JSON.stringify({ identity, events, savedAt }));
    } catch { /* Preserve the current display even when storage is full. */ }
    return { events, verified: true, savedAt };
  } catch (error) {
    noteFirestoreReadError(error);
    // The appeal query succeeded. A failed lookup of its source evaluation
    // is not evidence that the appeal was deleted or completed.
    return { events: raw, verified: false };
  }
}

// Each account receives only discussions explicitly addressed to it.
export async function fetchAppealDiscussionInboxEvents(user: { username: string; role: string }): Promise<AppealLogEvent[]> {
  if (!user.username) return [];
  const snapshot = user.role === "Quality Assurance"
    ? await recentAppealSnapshot(2000, false)
    : await getDocs(query(collection(firebaseDb, APPEAL_EVENTS_COLLECTION), where("details.seniorUsername", "==", user.username), firestoreLimit(500)));
  const messages = snapshot.docs.map(item => toAppealLogEvent(item.id, item.data())).filter(event => event.event_type === "appeal_internal_message").map(event => {
    if (user.role === "Quality Assurance") return event;
    const {revisions, ...details} = event.details || {};
    return {...event, details};
  });
  return checkAppealSourceCases(messages);
}

