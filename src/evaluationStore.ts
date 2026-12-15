import { historyWritePatch, readCaseEvents, recordedEvaluation } from "./caseHistoryModel.js";
import { assertFirestoreReadAllowed, isFirestoreQuotaError, noteFirestoreReadError, noteFirestoreDisplayReadSuccess, recordFirestoreSnapshotDocs } from "./firestoreReadPolicy";
﻿import { initializeApp, getApps } from "firebase/app";
import * as FirestoreApi from "firebase/firestore";
import { collection, doc, documentId, getDocFromServer, getDocs, getDocsFromServer, getFirestore, limit as firestoreLimit, orderBy, query, runTransaction, startAfter, where, type QueryDocumentSnapshot } from "firebase/firestore";
import { getDownloadURL, getStorage, ref as storageRef, uploadBytes, uploadBytesResumable } from "firebase/storage";
import { canonicalizeAgentName } from "./lib/agentIdentity";
import { evaluationHistoryAccountScope, readVerifiedEvaluationHistory, saveVerifiedEvaluationHistory, readEvaluationScanProgress, saveEvaluationScanProgress, clearEvaluationScanProgress } from "./evaluationHistoryCache";
import { getEvaluationAgentFullName } from "./lib/userNames";
import { isTestCaseEvaluation, limitEvaluationScopes } from "./lib/evaluationScope";
import type { DeductionTag } from "./lib/evaluation/deductionTags";
import { monthlyResultScope, MonthlyResultLockCheckError, MonthlyResultLockedError, prepareMonthlyResultReferences, readMonthlyResultReferences, touchMonthlyResults } from "./monthlyResultLockStore";
import { readEvaluationEditForSave } from "./evaluationEditingStore";
export { isTestCaseEvaluation, excludeTestEvaluations } from "./lib/evaluationScope";

const env = (import.meta as any).env || {};
const SUPABASE_URL = String(env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = String(env.VITE_SUPABASE_ANON_KEY || "");
const EVALUATION_TABLE = String(env.VITE_QA_EVALUATION_TABLE || "qa_evaluations");

const FIREBASE_API_KEY = String(env.VITE_FIREBASE_API_KEY || "");
const FIREBASE_AUTH_DOMAIN = String(env.VITE_FIREBASE_AUTH_DOMAIN || "");
const FIREBASE_PROJECT_ID = String(env.VITE_FIREBASE_PROJECT_ID || "");
const FIREBASE_STORAGE_BUCKET = String(env.VITE_FIREBASE_STORAGE_BUCKET || "");
const FIREBASE_MESSAGING_SENDER_ID = String(env.VITE_FIREBASE_MESSAGING_SENDER_ID || "");
const FIREBASE_APP_ID = String(env.VITE_FIREBASE_APP_ID || "");
const FIREBASE_EVALUATION_COLLECTION = String(
  env.VITE_FIREBASE_QA_EVALUATION_COLLECTION || env.VITE_QA_EVALUATION_TABLE || "qa_evaluations"
);

const LOCAL_EVALUATION_HISTORY_KEYS = [
  "qa-dashboard:create-evaluation:history",
  "qa-dashboard:create-evaluation:history:v2",
];
const REMOTE_EVALUATION_CACHE_KEY = "qa-dashboard:create-evaluation:remote-cache:v2";
const DELETED_EVALUATION_IDS_KEY = "qa-dashboard:create-evaluation:deleted-ids:v2";
const SUPABASE_REQUEST_TIMEOUT_MS = 2500;
const DEFAULT_EVALUATION_LIMIT = 500;
const MAX_EVALUATION_LIMIT = 1000;
const REMOTE_EVALUATION_READ_CACHE_TTL_MS = 5 * 60 * 1000; // Reuse unchanged reads until the Dashboard's next revision check.
const AUTO_SYNC_LOCAL_EVALUATIONS =
  String(env.VITE_QA_AUTO_SYNC_LOCAL_EVALUATIONS || "").toLowerCase() === "true";
const EVALUATION_SELECT_COLUMNS = [
  "id",
  "evaluation_key",
  "case_id",
  "agent_name",
  "target_username",
  "target_display_name",
  "target_email",
  "target_role",
  "audit_date",
  "audit_timestamp",
  "waiting_time",
  "service_time",
  "case_url",
  "inquiry",
  "case_description",
  "evidence_urls",
  "critical_error",
  "final_score",
  "grade",
  "qa_scheme",
  "rubric_name",
  "rubric_period",
  "completed_topics",
  "total_topics",
  "strengths",
  "improvements",
  "topics",
  "raw_data_preview",
  "evaluator_username",
  "evaluator_name",
  "submitted_at",
  "created_at",
  "updated_at",
].join(",");

export type StoredEvaluationTopic = {
  code: string;
  title: string;
  max: number;
  score: number;
  comment: string;
  issueTags?: string[];
  deductions?: DeductionTag[];
};

export type StoredEvaluationCallLog = {
  id: string;
  phoneNumber: string;
  direction: "Outbound" | "Inbound";
  contactType?: "Customer" | "Rider" | "Merchant";
  callDate: string;
  callTime: string;
  duration: string;
  note?: string;
  recordingUrl?: string;
  recordingName?: string;
  recordingType?: string;
};

export type StoredEvaluationType = "case" | "no_case_month";

export type StoredEvaluation = {
  editingWorkflowToken?: string;
  id: string;
  evaluationKey: string;
  evaluationType?: StoredEvaluationType;
  isTestCase?: boolean;
  evaluationMonthKey?: string;
  caseId: string;
  agentName: string;
  targetUsername: string;
  targetDisplayName: string;
  targetEmail: string;
  targetRole: string;
  auditDate: string;
  auditTimestamp: string;
  waitingTime: string;
  serviceTime: string;
  caseUrl: string;
  inquiry: string;
  caseDescription: string;
  processReference?: string;
  evidenceUrls: string[];
  callLogs?: StoredEvaluationCallLog[];
  criticalError: boolean;
  finalScore: number;
  grade: string;
  qaScheme: string;
  rubricName: string;
  rubricPeriod: string;
  completedTopics: number;
  totalTopics: number;
  strengths: string[];
  improvements: string[];
  topics: StoredEvaluationTopic[];
  rawDataPreview: Record<string, string | number>;
  evaluatorUsername: string;
  evaluatorName: string;
  submittedAt: string;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string;
};

type CachedRemoteEvaluationRequest = {
  expiresAt: number;
  promise: Promise<StoredEvaluation[]>;
};

const remoteEvaluationReadCache = new Map<string, CachedRemoteEvaluationRequest>();

export function isFirebaseEvaluationConfigured() {
  return Boolean(FIREBASE_API_KEY && FIREBASE_PROJECT_ID && FIREBASE_APP_ID);
}

export function isSupabaseEvaluationConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function isEvaluationStoreConfigured() {
  return isFirebaseEvaluationConfigured();
}

function endpoint(query = "") {
  return `${SUPABASE_URL}/rest/v1/${EVALUATION_TABLE}${query}`;
}

function headers(prefer?: string) {
  const nextHeaders: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
  };
  if (prefer) nextHeaders.Prefer = prefer;
  return nextHeaders;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}) {
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), SUPABASE_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

function normalizeEvaluationLimit(limit: number) {
  const parsed = Number(limit);
  if (!Number.isFinite(parsed)) return DEFAULT_EVALUATION_LIMIT;
  return Math.min(Math.max(Math.floor(parsed), 1), MAX_EVALUATION_LIMIT);
}

function clearRemoteEvaluationReadCache() {
  remoteEvaluationReadCache.clear();
}

export function invalidateStoredEvaluationCache() {
  clearRemoteEvaluationReadCache();
}

async function withEvaluationReadDeadline<T>(request: Promise<T>, durationMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), durationMs);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function cachedRemoteEvaluations(limit: number, request: () => Promise<StoredEvaluation[]>, options: { allMonths?: boolean; historyScope?: string } = {}) {
  const now = Date.now();
  const cacheKey = `${options.historyScope || "unscoped"}:${options.allMonths ? "all-months-document-id" : "submitted-at-desc"}:${limit}`;
  const cached = remoteEvaluationReadCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.promise;
  assertFirestoreReadAllowed();

  const promise = withEvaluationReadDeadline(request(), options.allMonths ? 120_000 : 20_000,
    options.allMonths
      ? "โหลดประวัติผลประเมินทุกเดือนเกิน 2 นาที กรุณาลองอัปเดตข้อมูลอีกครั้ง"
      : "โหลดผลประเมินเกิน 20 วินาที กรุณาลองอัปเดตข้อมูลอีกครั้ง").then(value => {
      noteFirestoreDisplayReadSuccess();
      return value;
    }).catch((error) => {
    noteFirestoreReadError(error);
    if (remoteEvaluationReadCache.get(cacheKey)?.promise === promise) remoteEvaluationReadCache.delete(cacheKey);
    throw error;
  });
  remoteEvaluationReadCache.set(cacheKey, {
    expiresAt: now + REMOTE_EVALUATION_READ_CACHE_TTL_MS,
    promise,
  });
  return promise;
}

function toArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item || "")).filter(Boolean) : [];
}

function compactStoredText(value: unknown, maxLength = 32000) {
  const text = String(value ?? "");
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 28)}... [trimmed for central sync]`;
}

function compactStoredUrl(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (text.startsWith("data:")) return "[Local attachment preview only - reattach if needed]";
  return compactStoredText(text, 32000);
}

function compactStoredRecord(record: StoredEvaluation): StoredEvaluation {
  return {
    ...record,
    isTestCase: isTestCaseEvaluation(record),
    agentName: getEvaluationAgentFullName(record),
    targetDisplayName: canonicalizeAgentName(record.targetDisplayName),
    caseUrl: compactStoredUrl(record.caseUrl),
    inquiry: compactStoredText(record.inquiry),
    caseDescription: compactStoredText(record.caseDescription),
    processReference: compactStoredText(record.processReference),
    evidenceUrls: (record.evidenceUrls || []).map(compactStoredUrl).filter(Boolean),
    callLogs: (record.callLogs || []).map((item) => ({
      id: compactStoredText(item.id, 200),
      phoneNumber: compactStoredText(item.phoneNumber, 100),
      direction: item.direction === "Inbound" ? "Inbound" : "Outbound",
      contactType:
        item.contactType === "Customer" || item.contactType === "Rider" || item.contactType === "Merchant"
          ? item.contactType
          : undefined,
      callDate: compactStoredText(item.callDate, 40),
      callTime: compactStoredText(item.callTime, 40),
      duration: compactStoredText(item.duration, 40),
      note: compactStoredText(item.note, 2000),
      recordingUrl: compactStoredUrl(item.recordingUrl),
      recordingName: compactStoredText(item.recordingName, 500),
      recordingType: compactStoredText(item.recordingType, 120),
    })),
    strengths: (record.strengths || []).map((item) => compactStoredText(item, 2000)),
    improvements: (record.improvements || []).map((item) => compactStoredText(item, 2000)),
    topics: (record.topics || []).map((topic) => ({
      ...topic,
      title: compactStoredText(topic.title, 2000),
      comment: compactStoredText(topic.comment),
      issueTags: (topic.issueTags || []).map((tag) => compactStoredText(tag, 500)).filter(Boolean),
      deductions: (topic.deductions || []).map((entry) => ({
        subtopic: compactStoredText(entry.subtopic, 2000),
        points: entry.points,
      })),
    })),
    rawDataPreview: canonicalizeRawPreview(Object.fromEntries(
      Object.entries(record.rawDataPreview || {}).map(([key, value]) => [
        key,
        typeof value === "number" ? value : compactStoredText(value),
      ])
    )),
  };
}

function canonicalizeRawPreview(preview: Record<string, string | number>) {
  return Object.fromEntries(
    Object.entries(preview || {}).map(([key, value]) => [
      key,
      typeof value === "string" && key !== "Investigation Findings" ? canonicalizeAgentName(value) : value,
    ])
  ) as Record<string, string | number>;
}

function toTopics(value: unknown): StoredEvaluationTopic[] {
  if (!Array.isArray(value)) return [];
  return value.map((item: any) => ({
    code: String(item?.code || ""),
    title: String(item?.title || item?.label || ""),
    max: Number(item?.max || 0),
    score: Number(item?.score || 0),
    comment: String(item?.comment || item?.reason || ""),
    issueTags: Array.isArray(item?.issueTags || item?.issue_tags)
      ? (item?.issueTags || item?.issue_tags)
        .map((tag: any) => String(tag || "").trim())
        .filter(Boolean)
      : [],
    deductions: Array.isArray(item?.deductions)
      ? item.deductions
        .map((entry: any) => ({ subtopic: String(entry?.subtopic || ""), points: Number(entry?.points) }))
        .filter((entry: DeductionTag) => entry.subtopic && Number.isFinite(entry.points) && entry.points > 0)
      : [],
  })).filter((item) => item.code);
}

function normalizeEvaluationType(value: unknown): StoredEvaluationType {
  return String(value || "").trim().toLowerCase() === "no_case_month"
    ? "no_case_month"
    : "case";
}

function monthKeyFromValue(value: unknown) {
  const match = String(value || "").trim().match(/^(\d{4})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}` : "";
}

export function isNoCaseEvaluation(
  record: Pick<StoredEvaluation, "evaluationType" | "rawDataPreview">
) {
  const previewType = record.rawDataPreview?.["Evaluation Type"];
  return normalizeEvaluationType(record.evaluationType || previewType) === "no_case_month";
}

export function getStoredEvaluationMonthKey(
  record: Pick<
    StoredEvaluation,
    "evaluationMonthKey" | "auditDate" | "auditTimestamp" | "submittedAt" | "rawDataPreview"
  >
) {
  return (
    monthKeyFromValue(record.evaluationMonthKey) ||
    monthKeyFromValue(record.rawDataPreview?.["Evaluation Month Key"]) ||
    monthKeyFromValue(record.auditDate) ||
    monthKeyFromValue(record.auditTimestamp) ||
    monthKeyFromValue(record.submittedAt)
  );
}


type EvaluationTimestampRecord = {
  id?: string;
  recordId?: string;
  evaluationKey?: string;
  auditTimestamp?: string;
  submittedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  lastUpdatedAt?: string;
  rawDataPreview?: Record<string, string | number>;
};

function parseEvaluationTimestamp(value: unknown) {
  const text = String(value || "").trim();
  if (!text || text === "-") return null;

  const slashMatch = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:,\s*|\s+)?(\d{1,2})?:?(\d{2})?:?(\d{2})?/);
  if (slashMatch) {
    const date = new Date(
      Number(slashMatch[3]),
      Number(slashMatch[2]) - 1,
      Number(slashMatch[1]),
      Number(slashMatch[4] || 0),
      Number(slashMatch[5] || 0),
      Number(slashMatch[6] || 0)
    );
    if (!Number.isNaN(date.getTime())) return date;
  }

  const direct = new Date(text);
  return Number.isNaN(direct.getTime()) ? null : direct;
}

function normalizedEvaluationTimestamp(value: unknown) {
  const date = parseEvaluationTimestamp(value);
  return date ? date.toISOString() : "";
}

function evaluationTimestampFromIdentity(record: EvaluationTimestampRecord) {
  for (const value of [record.id, record.recordId, record.evaluationKey]) {
    const match = String(value || "").trim().match(/(?:^|[-_|])(\d{13})$/);
    if (!match) continue;
    const date = new Date(Number(match[1]));
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return "";
}

export function getOriginalEvaluationTimestamp(record: EvaluationTimestampRecord) {
  const identityTimestamp = evaluationTimestampFromIdentity(record);
  if (identityTimestamp) return identityTimestamp;

  const candidates = [
    record.createdAt,
    record.rawDataPreview?.["Original Audit Timestamp"],
    record.rawDataPreview?.["Evaluation Submitted At"],
    record.auditTimestamp,
    record.submittedAt,
  ];

  for (const candidate of candidates) {
    const normalized = normalizedEvaluationTimestamp(candidate);
    if (normalized) return normalized;
  }
  return "";
}

export function getEvaluationLastUpdatedAt(record: EvaluationTimestampRecord) {
  const explicit = normalizedEvaluationTimestamp(
    record.lastUpdatedAt || record.rawDataPreview?.["Last Updated"]
  );
  if (explicit) return explicit;

  const originalFromIdentity = evaluationTimestampFromIdentity(record);
  const currentAudit = normalizedEvaluationTimestamp(record.auditTimestamp);
  if (!originalFromIdentity || !currentAudit) return "";

  const originalMs = new Date(originalFromIdentity).getTime();
  const currentAuditMs = new Date(currentAudit).getTime();
  if (!Number.isFinite(originalMs) || !Number.isFinite(currentAuditMs)) return "";
  if (Math.abs(currentAuditMs - originalMs) < 5_000) return "";

  const candidates = [
    currentAudit,
    normalizedEvaluationTimestamp(record.submittedAt),
    normalizedEvaluationTimestamp(record.updatedAt),
  ]
    .filter(Boolean)
    .map((value) => ({ value, ms: new Date(value).getTime() }))
    .filter((item) => Number.isFinite(item.ms) && item.ms >= currentAuditMs - 5_000)
    .sort((left, right) => right.ms - left.ms);

  return candidates[0]?.value || currentAudit;
}

function isStoredEvaluationRecord(item: StoredEvaluation) {
  return Boolean(
    item.id &&
      item.agentName &&
      (item.caseId || isNoCaseEvaluation(item))
  );
}

function toEvaluation(row: any): StoredEvaluation {
  return {
    isTestCase: isTestCaseEvaluation(row),
    id: String(row.id || ""),
    evaluationKey: String(row.evaluation_key || row.id || ""),
    evaluationType: normalizeEvaluationType(
      row.evaluation_type || row.raw_data_preview?.["Evaluation Type"]
    ),
    evaluationMonthKey: String(
      row.evaluation_month_key ||
        row.raw_data_preview?.["Evaluation Month Key"] ||
        ""
    ),
    caseId: String(row.case_id || ""),
    agentName: getEvaluationAgentFullName(row),
    targetUsername: String(row.target_username || ""),
    targetDisplayName: canonicalizeAgentName(row.target_display_name || row.agent_name),
    targetEmail: String(row.target_email || ""),
    targetRole: String(row.target_role || ""),
    auditDate: String(row.audit_date || ""),
    auditTimestamp: String(row.audit_timestamp || ""),
    waitingTime: String(row.waiting_time || ""),
    serviceTime: String(row.service_time || ""),
    caseUrl: String(row.case_url || ""),
    inquiry: String(row.inquiry || ""),
    caseDescription: String(row.case_description || ""),
    processReference: String(
      row.process_reference || row.raw_data_preview?.["Process Reference"] || ""
    ),
    evidenceUrls: toArray(row.evidence_urls),
    callLogs: Array.isArray(row.call_logs)
      ? row.call_logs.map((item: any, index: number) => ({
          id: String(item?.id || `call-${index + 1}`),
          phoneNumber: String(item?.phoneNumber || item?.phone_number || ""),
          direction: item?.direction === "Inbound" ? "Inbound" : "Outbound",
          contactType:
            item?.contactType === "Customer" || item?.contact_type === "Customer"
              ? "Customer"
              : item?.contactType === "Rider" || item?.contact_type === "Rider"
                ? "Rider"
                : item?.contactType === "Merchant" || item?.contact_type === "Merchant"
                  ? "Merchant"
                  : undefined,
          callDate: String(item?.callDate || item?.call_date || ""),
          callTime: String(item?.callTime || item?.call_time || ""),
          duration: String(item?.duration || ""),
          note: String(item?.note || ""),
          recordingUrl: String(item?.recordingUrl || item?.recording_url || ""),
          recordingName: String(item?.recordingName || item?.recording_name || ""),
          recordingType: String(item?.recordingType || item?.recording_type || ""),
        }))
      : [],
    criticalError: row.critical_error === true,
    finalScore: Number(row.final_score || 0),
    grade: String(row.grade || ""),
    qaScheme: String(row.qa_scheme || ""),
    rubricName: String(row.rubric_name || ""),
    rubricPeriod: String(row.rubric_period || ""),
    completedTopics: Number(row.completed_topics || 0),
    totalTopics: Number(row.total_topics || 0),
    strengths: toArray(row.strengths),
    improvements: toArray(row.improvements),
    topics: toTopics(row.topics),
    rawDataPreview: canonicalizeRawPreview((row.raw_data_preview || {}) as Record<string, string | number>),
    evaluatorUsername: String(row.evaluator_username || ""),
    evaluatorName: String(row.evaluator_name || ""),
    submittedAt: String(row.submitted_at || row.created_at || ""),
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || ""),
    deletedAt: String(row.deleted_at || ""),
  };
}

export function decodeQaRecoveryEvaluationRows(rows: unknown[]): StoredEvaluation[] {
  const decoded=rows.map(row=>toEvaluation(row)).filter(isStoredEvaluationRecord);
  const deleted=new Set(decoded.filter(row=>row.deletedAt).flatMap(row=>[row.id,row.evaluationKey].filter(Boolean)));
  const byKey=new Map<string,StoredEvaluation>();
  for(const row of decoded){
    if(row.deletedAt||[row.id,row.evaluationKey].some(key=>deleted.has(key)))continue;
    const key=row.evaluationKey||row.id, previous=byKey.get(key);
    const updated=(item:StoredEvaluation)=>Date.parse(item.updatedAt||item.submittedAt||item.createdAt||"")||0;
    if(!previous||updated(row)>=updated(previous))byKey.set(key,row);
  }
  return [...byKey.values()];
}

function normalizeLocalString(value: unknown) {
  return String(value || "").trim();
}

function localField(row: any, camelKey: string, snakeKey?: string) {
  return row?.[camelKey] ?? row?.[snakeKey || camelKey];
}

function localRawPreview(row: any) {
  return (row?.rawDataPreview || row?.raw_data_preview || {}) as Record<string, string | number>;
}

function toLocalEvaluation(row: any): StoredEvaluation {
  const rawDataPreview = canonicalizeRawPreview(localRawPreview(row));
  const caseId = normalizeLocalString(localField(row, "caseId", "case_id"));
  const agentName = canonicalizeAgentName(localField(row, "agentName", "agent_name") || localField(row, "targetDisplayName", "target_display_name"));
  const auditDate = normalizeLocalString(localField(row, "auditDate", "audit_date"));
  const fallbackId = [
    "local-eval",
    caseId || "UNTITLED",
    agentName || "UNKNOWN",
    auditDate || "no-date",
    normalizeLocalString(localField(row, "submittedAt", "submitted_at") || row?.evaluationSubmittedAt || row?.recordId || Date.now()),
  ].join("|").replace(/[^a-zA-Z0-9_-]/g, "_");

  const submittedAt = normalizeLocalString(
    localField(row, "submittedAt", "submitted_at") ||
      row?.evaluationSubmittedAt ||
      rawDataPreview?.["Evaluation Submitted At"] ||
      rawDataPreview?.["Timestamp"] ||
      row?.savedAt ||
      ""
  );

  return {
    isTestCase: isTestCaseEvaluation(row),
    id: normalizeLocalString(row?.recordId || row?.id || fallbackId),
    evaluationKey: normalizeLocalString(localField(row, "evaluationKey", "evaluation_key") || row?.recordId || row?.id || fallbackId),
    evaluationType: normalizeEvaluationType(
      localField(row, "evaluationType", "evaluation_type") ||
        rawDataPreview?.["Evaluation Type"]
    ),
    evaluationMonthKey: normalizeLocalString(
      localField(row, "evaluationMonthKey", "evaluation_month_key") ||
        rawDataPreview?.["Evaluation Month Key"]
    ),
    caseId,
    // Compute fallback IDs above from the original name; never rename record keys.
    agentName: getEvaluationAgentFullName(row),
    targetUsername: normalizeLocalString(localField(row, "targetUsername", "target_username")),
    targetDisplayName: canonicalizeAgentName(localField(row, "targetDisplayName", "target_display_name") || agentName),
    targetEmail: normalizeLocalString(localField(row, "targetEmail", "target_email")),
    targetRole: normalizeLocalString(localField(row, "targetRole", "target_role")),
    auditDate,
    auditTimestamp: normalizeLocalString(localField(row, "auditTimestamp", "audit_timestamp") || submittedAt),
    waitingTime: normalizeLocalString(localField(row, "waitingTime", "waiting_time")),
    serviceTime: normalizeLocalString(localField(row, "serviceTime", "service_time")),
    caseUrl: normalizeLocalString(localField(row, "caseUrl", "case_url")),
    inquiry: normalizeLocalString(row?.inquiry),
    caseDescription: normalizeLocalString(localField(row, "caseDescription", "case_description")),
    processReference: normalizeLocalString(
      localField(row, "processReference", "process_reference") ||
        rawDataPreview?.["Process Reference"]
    ),
    evidenceUrls: toArray(localField(row, "evidenceUrls", "evidence_urls")),
    criticalError: localField(row, "criticalError", "critical_error") === true,
    finalScore: Number(localField(row, "finalScore", "final_score") || rawDataPreview?.["Final Score"] || 0),
    grade: normalizeLocalString(row?.grade),
    qaScheme: normalizeLocalString(localField(row, "qaScheme", "qa_scheme")),
    rubricName: normalizeLocalString(localField(row, "rubricName", "rubric_name")),
    rubricPeriod: normalizeLocalString(localField(row, "rubricPeriod", "rubric_period")),
    completedTopics: Number(localField(row, "completedTopics", "completed_topics") || 0),
    totalTopics: Number(localField(row, "totalTopics", "total_topics") || 0),
    strengths: toArray(row?.strengths),
    improvements: toArray(row?.improvements),
    topics: toTopics(row?.topics),
    rawDataPreview,
    evaluatorUsername: normalizeLocalString(localField(row, "evaluatorUsername", "evaluator_username")),
    evaluatorName: normalizeLocalString(localField(row, "evaluatorName", "evaluator_name") || rawDataPreview?.["Evaluator Name"]),
    submittedAt,
    createdAt: submittedAt,
    updatedAt: submittedAt,
    deletedAt: normalizeLocalString(localField(row, "deletedAt", "deleted_at")),
  };
}

function looksLikeSubmittedEvaluation(row: any) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const rawDataPreview = localRawPreview(row);
  const caseId = normalizeLocalString(localField(row, "caseId", "case_id"));
  const agentName = normalizeLocalString(localField(row, "agentName", "agent_name") || localField(row, "targetDisplayName", "target_display_name"));
  const evaluationType = normalizeEvaluationType(
    localField(row, "evaluationType", "evaluation_type") ||
      rawDataPreview?.["Evaluation Type"]
  );
  if ((!caseId && evaluationType !== "no_case_month") || !agentName) return false;

  const status = normalizeLocalString(localField(row, "evaluationStatus", "evaluation_status") || rawDataPreview?.["Evaluation Status"]).toLowerCase();
  if (status.includes("draft") || status.includes("not started")) return false;

  const hasSubmittedAt = Boolean(
    localField(row, "submittedAt", "submitted_at") ||
      row?.evaluationSubmittedAt ||
      rawDataPreview?.["Evaluation Submitted At"] ||
      rawDataPreview?.["Timestamp"]
  );
  const hasScore = localField(row, "finalScore", "final_score") !== undefined || rawDataPreview?.["Final Score"] !== undefined;
  const hasTopics = Array.isArray(row?.topics) && row.topics.length > 0;
  return hasSubmittedAt && (hasScore || hasTopics);
}

function collectLocalEvaluations(value: unknown, records: StoredEvaluation[], depth = 0) {
  if (depth > 5 || value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item) => collectLocalEvaluations(item, records, depth + 1));
    return;
  }
  if (typeof value !== "object") return;

  const row = value as Record<string, unknown>;
  if (looksLikeSubmittedEvaluation(row)) {
    const evaluation = toLocalEvaluation(row);
    if (isStoredEvaluationRecord(evaluation)) records.push(evaluation);
    return;
  }

  Object.values(row).forEach((item) => collectLocalEvaluations(item, records, depth + 1));
}

function readRecoveredLocalEvaluations() {
  if (typeof window === "undefined") return [];
  const records: StoredEvaluation[] = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key || key === DELETED_EVALUATION_IDS_KEY) continue;
    const normalizedKey = key.toLowerCase();
    if (!normalizedKey.includes("qa-dashboard") && !normalizedKey.includes("evaluation")) continue;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      collectLocalEvaluations(JSON.parse(raw), records);
    } catch {
      // Non-JSON keys are not evaluation stores.
    }
  }
  return records;
}

function readLocalEvaluationHistory() {
  if (typeof window === "undefined") return [];
  const records: StoredEvaluation[] = [];
  LOCAL_EVALUATION_HISTORY_KEYS.forEach((storageKey) => {
    const rawHistory = window.localStorage.getItem(storageKey);
    if (!rawHistory) return;
    try {
      const parsed = JSON.parse(rawHistory);
      if (!Array.isArray(parsed)) return;
      parsed.map(toLocalEvaluation).filter(isStoredEvaluationRecord).forEach((item) => records.push(item));
    } catch (error) {
      console.warn("Load local evaluation history failed", storageKey, error);
    }
  });
  return mergeEvaluationSources([], records);
}

function readRemoteEvaluationCache() {
  if (typeof window === "undefined") return [];
  const rawCache = window.localStorage.getItem(REMOTE_EVALUATION_CACHE_KEY);
  if (!rawCache) return [];

  try {
    const parsed = JSON.parse(rawCache);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(toLocalEvaluation).filter(isStoredEvaluationRecord);
  } catch (error) {
    console.warn("Load cached evaluation history failed", error);
    return [];
  }
}

function writeRemoteEvaluationCache(records: StoredEvaluation[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(REMOTE_EVALUATION_CACHE_KEY, JSON.stringify(records));
  } catch (error) {
    console.warn("Cache evaluation history skipped", error);
  }
}

// Explicit display recovery only. Authorization and official reports must use
// the existing server reads; the legacy cache has no account identity metadata.
export function readCachedEvaluationsForDisplay(): StoredEvaluation[] {
  try {
    return mergeEvaluationSources(readRemoteEvaluationCache(), readLocalEvaluationHistory())
      .filter(item => !isDeletedEvaluation(item) && !isTestCaseEvaluation(item));
  }
  catch { return []; }
}

function readDeletedEvaluationIds() {
  if (typeof window === "undefined") return new Set<string>();
  const raw = window.localStorage.getItem(DELETED_EVALUATION_IDS_KEY);
  if (!raw) return new Set<string>();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set<string>();
    return new Set(parsed.map((item) => String(item || "").trim()).filter(Boolean));
  } catch (error) {
    console.warn("Load deleted evaluation markers failed", error);
    return new Set<string>();
  }
}

function rememberDeletedEvaluationId(id: string) {
  if (typeof window === "undefined") return;
  const normalizedId = String(id || "").trim();
  if (!normalizedId) return;
  const deletedIds = readDeletedEvaluationIds();
  deletedIds.add(normalizedId);
  window.localStorage.setItem(DELETED_EVALUATION_IDS_KEY, JSON.stringify([...deletedIds]));
}

function evaluationIdentityValues(item: Pick<StoredEvaluation, "id" | "evaluationKey" | "caseId">) {
  return [
    item.id,
    item.evaluationKey,
    item.caseId ? `case:${String(item.caseId).trim().toUpperCase()}` : "",
  ].map((value) => String(value || "").trim()).filter(Boolean);
}

function isDeletedEvaluation(item: Pick<StoredEvaluation, "id" | "evaluationKey" | "caseId" | "deletedAt">, deletedIds = readDeletedEvaluationIds()) {
  return Boolean(item.deletedAt) || evaluationIdentityValues(item).some((value) => deletedIds.has(value));
}

function removeEvaluationFromStorage(id: string, caseId?: string) {
  if (typeof window === "undefined") return;
  const normalizedId = String(id || "").trim();
  if (!normalizedId) return;
  rememberDeletedEvaluationId(normalizedId);
  const normalizedCaseId = String(caseId || "").trim().toUpperCase();
  if (normalizedCaseId) rememberDeletedEvaluationId(`case:${normalizedCaseId}`);
  const deletedMarkers = [normalizedId, normalizedCaseId ? `case:${normalizedCaseId}` : ""].filter(Boolean);

  const removeFromKey = (storageKey: string) => {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const nextRows = parsed.filter((row: any) => {
        const candidateIds = [
          row?.id,
          row?.recordId,
          row?.evaluationKey,
          row?.evaluation_key,
          row?.caseId ? `case:${String(row.caseId).trim().toUpperCase()}` : "",
          row?.case_id ? `case:${String(row.case_id).trim().toUpperCase()}` : "",
        ].map((value) => String(value || "").trim());
        return !deletedMarkers.some((marker) => candidateIds.includes(marker));
      });
      window.localStorage.setItem(storageKey, JSON.stringify(nextRows));
    } catch (error) {
      console.warn("Remove evaluation from local storage skipped", error);
    }
  };

  LOCAL_EVALUATION_HISTORY_KEYS.forEach(removeFromKey);
  removeFromKey(REMOTE_EVALUATION_CACHE_KEY);
}

function forgetDeletedEvaluationMarkers(record: Pick<StoredEvaluation, "id" | "evaluationKey" | "caseId">) {
  if (typeof window === "undefined") return;
  const deletedIds = readDeletedEvaluationIds();
  let changed = false;
  for (const marker of evaluationIdentityValues(record)) {
    if (deletedIds.delete(marker)) changed = true;
  }
  if (!changed) return;
  window.localStorage.setItem(DELETED_EVALUATION_IDS_KEY, JSON.stringify([...deletedIds]));
}

function hasCentralTextTruncation(value: unknown) {
  return /\[(?:truncated for central storage|trimmed for central sync)\]\s*$/i.test(String(value || "").trim());
}

function comparableRichText(value: unknown) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:div|p|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function hasVisibleRichFormatting(value: unknown) {
  const text = String(value || "");
  return /<(?:u|strong|b|em|i)\b/i.test(text) ||
    /<span\b[^>]*style=["'][^"']*(?:text-decoration|font-weight|font-style|color)\s*:/i.test(text);
}

function preferLocalEvaluationText(remoteValue: unknown, localValue: unknown) {
  const remoteText = String(remoteValue ?? "");
  const localText = String(localValue ?? "");
  if (!localText) return remoteText;
  if (!remoteText) return localText;
  if (hasCentralTextTruncation(remoteText) && !hasCentralTextTruncation(localText)) return localText;
  if (
    hasVisibleRichFormatting(localText) &&
    !hasVisibleRichFormatting(remoteText) &&
    comparableRichText(localText) === comparableRichText(remoteText)
  ) {
    return localText;
  }
  return remoteText;
}

function findLocalEvaluationBackup(remote: StoredEvaluation, local: StoredEvaluation[]) {
  const remoteIds = new Set(evaluationIdentityValues(remote));
  return local.find((item) => evaluationIdentityValues(item).some((identity) => remoteIds.has(identity))) ||
    local.find((item) =>
      String(item.caseId || "").trim().toUpperCase() === String(remote.caseId || "").trim().toUpperCase() &&
      String(item.auditDate || "").trim() === String(remote.auditDate || "").trim() &&
      canonicalizeAgentName(item.agentName) === canonicalizeAgentName(remote.agentName)
    );
}

function recoverRemoteEvaluationFromLocal(remote: StoredEvaluation, local: StoredEvaluation[]) {
  const backup = findLocalEvaluationBackup(remote, local);
  if (!backup) return remote;

  const backupTopics = new Map((backup.topics || []).map((topic) => [topic.code, topic]));
  return {
    ...remote,
    inquiry: preferLocalEvaluationText(remote.inquiry, backup.inquiry),
    caseDescription: preferLocalEvaluationText(remote.caseDescription, backup.caseDescription),
    processReference: preferLocalEvaluationText(remote.processReference, backup.processReference),
    topics: (remote.topics || []).map((topic) => {
      const localTopic = backupTopics.get(topic.code);
      if (!localTopic) return topic;
      const sameScore = Number(localTopic.score) === Number(topic.score) && Number(localTopic.max) === Number(topic.max);
      if (!sameScore) return topic;
      return {
        ...topic,
        comment: preferLocalEvaluationText(topic.comment, localTopic.comment),
        issueTags: topic.issueTags?.length ? topic.issueTags : localTopic.issueTags,
      };
    }),
    rawDataPreview: Object.fromEntries(
      Object.entries(remote.rawDataPreview || {}).map(([key, value]) => {
        const localValue = backup.rawDataPreview?.[key];
        if (typeof value === "number" || typeof localValue === "number") return [key, value];
        return [key, preferLocalEvaluationText(value, localValue)];
      })
    ) as Record<string, string | number>,
  };
}

function mergeEvaluationSources(remote: StoredEvaluation[], local: StoredEvaluation[]) {
  const merged = new Map<string, StoredEvaluation>();
  const deletedIds = readDeletedEvaluationIds();
  // A central deletion wins over stale browser backups, including on other devices.
  // Match the evaluation identity so a newly evaluated case can still be used.
  const centrallyDeletedIds = new Set(remote.filter(item => item.deletedAt)
    .flatMap(item => [item.id, item.evaluationKey].filter(Boolean)));
  local.forEach((item) => {
    if (isDeletedEvaluation(item, deletedIds) || [item.id, item.evaluationKey].some(id => centrallyDeletedIds.has(id))) return;
    merged.set(item.evaluationKey || item.id, item);
  });
  remote.forEach((item) => {
    if (isDeletedEvaluation(item, deletedIds)) return;
    const recovered = recoverRemoteEvaluationFromLocal(item, local);
    const exactLocal = findLocalEvaluationBackup(item, local);
    if (exactLocal) {
      merged.delete(exactLocal.evaluationKey || exactLocal.id);
    }
    merged.set(recovered.evaluationKey || recovered.id, recovered);
  });

  return [...merged.values()].sort((a, b) => {
    const left = new Date(a.submittedAt || a.updatedAt || a.createdAt || 0).getTime();
    const right = new Date(b.submittedAt || b.updatedAt || b.createdAt || 0).getTime();
    return right - left;
  });
}

function fromEvaluation(record: StoredEvaluation) {
  const now = new Date().toISOString();
  return {
    id: record.id,
    evaluation_key: record.evaluationKey,
    evaluation_type: record.evaluationType || "case",
    evaluation_month_key: record.evaluationMonthKey || getStoredEvaluationMonthKey(record),
    case_id: record.caseId,
    agent_name: record.agentName,
    target_username: record.targetUsername,
    target_display_name: record.targetDisplayName,
    target_email: record.targetEmail,
    target_role: record.targetRole,
    audit_date: record.auditDate || null,
    audit_timestamp: record.auditTimestamp || "",
    waiting_time: record.waitingTime || "",
    service_time: record.serviceTime || "",
    case_url: record.caseUrl || "",
    inquiry: record.inquiry || "",
    case_description: record.caseDescription || "",
    evidence_urls: record.evidenceUrls || [],
    call_logs: record.callLogs || [],
    critical_error: record.criticalError,
    final_score: Number(record.finalScore || 0),
    grade: record.grade || "",
    qa_scheme: record.qaScheme || "",
    rubric_name: record.rubricName || "",
    rubric_period: record.rubricPeriod || "",
    completed_topics: Number(record.completedTopics || 0),
    total_topics: Number(record.totalTopics || 0),
    strengths: record.strengths || [],
    improvements: record.improvements || [],
    topics: record.topics || [],
    raw_data_preview: {
      ...(record.rawDataPreview || {}),
      "Test Case": isTestCaseEvaluation(record) ? "YES" : "NO",
      "Process Reference":
        record.processReference || record.rawDataPreview?.["Process Reference"] || "",
    },
    evaluator_username: record.evaluatorUsername || "",
    evaluator_name: record.evaluatorName || "",
    submitted_at: record.submittedAt || now,
    updated_at: now,
    // An explicit save restores this evaluation without losing its original data.
    deleted_at: null,
    deletion_source: null,
  };
}

let firebaseEvaluationDb: ReturnType<typeof getFirestore> | null = null;

function getFirebaseEvaluationDb() {
  if (!isFirebaseEvaluationConfigured()) return null;
  if (firebaseEvaluationDb) return firebaseEvaluationDb;

  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          apiKey: FIREBASE_API_KEY,
          authDomain: FIREBASE_AUTH_DOMAIN,
          projectId: FIREBASE_PROJECT_ID,
          storageBucket: FIREBASE_STORAGE_BUCKET,
          messagingSenderId: FIREBASE_MESSAGING_SENDER_ID,
          appId: FIREBASE_APP_ID,
        });

  firebaseEvaluationDb = getFirestore(app);
  return firebaseEvaluationDb;
}


type PendingEvidenceUpload = {
  id: string;
  caseId: string;
  url: string;
  name: string;
  type: string;
  uploadedAt: string;
};

const PENDING_EVIDENCE_UPLOADS_KEY = "qa-dashboard:pending-evidence-uploads:v1";
const PENDING_EVIDENCE_MAX_AGE_MS = 60 * 60 * 1000;
let firebaseEvaluationStorage: ReturnType<typeof getStorage> | null = null;
let pendingEvidenceUploadTasks: Promise<PendingEvidenceUpload | null>[] = [];
let evidenceAttachmentListenerInstalled = false;

function getFirebaseEvaluationStorage() {
  if (!isFirebaseEvaluationConfigured() || !FIREBASE_STORAGE_BUCKET) return null;
  if (firebaseEvaluationStorage) return firebaseEvaluationStorage;

  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          apiKey: FIREBASE_API_KEY,
          authDomain: FIREBASE_AUTH_DOMAIN,
          projectId: FIREBASE_PROJECT_ID,
          storageBucket: FIREBASE_STORAGE_BUCKET,
          messagingSenderId: FIREBASE_MESSAGING_SENDER_ID,
          appId: FIREBASE_APP_ID,
        });

  firebaseEvaluationStorage = getStorage(app);
  return firebaseEvaluationStorage;
}

function sanitizeStoragePathPart(value: unknown, fallback = "file") {
  const text = String(value || "").trim();
  const safe = text
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 120);
  return safe || fallback;
}

function normalizeEvidenceCaseId(value: unknown) {
  return String(value || "").trim().toUpperCase();
}

function getCurrentCaseIdFromPage() {
  if (typeof document === "undefined") return "";

  const values = Array.from(document.querySelectorAll("input, textarea, select"))
    .map((node: any) => String(node?.value || "").trim())
    .filter(Boolean);

  const exact = values.find((value) => /^AA[A-Z0-9_-]{3,}$/i.test(value));
  if (exact) return normalizeEvidenceCaseId(exact);

  const anyMatch = values.join(" ").match(/\bAA[A-Z0-9_-]{3,}\b/i);
  return normalizeEvidenceCaseId(anyMatch?.[0] || "");
}

function readPendingEvidenceUploads(): PendingEvidenceUpload[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PENDING_EVIDENCE_UPLOADS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter((item: any) => {
      const uploadedAt = new Date(item?.uploadedAt || 0).getTime();
      return item?.url && now - uploadedAt <= PENDING_EVIDENCE_MAX_AGE_MS;
    });
  } catch {
    return [];
  }
}

function writePendingEvidenceUploads(items: PendingEvidenceUpload[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PENDING_EVIDENCE_UPLOADS_KEY, JSON.stringify(items.slice(-80)));
}

function rememberPendingEvidenceUpload(item: PendingEvidenceUpload) {
  const current = readPendingEvidenceUploads();
  writePendingEvidenceUploads([...current, item]);
}

function isUploadableEvidenceValue(value: unknown) {
  const text = String(value || "").trim();
  return text.startsWith("data:") || text.startsWith("blob:");
}

function isEvidencePlaceholder(value: unknown) {
  const text = String(value || "").trim().toLowerCase();
  return (
    text.startsWith("attached evidence") ||
    text.startsWith("attachment:") ||
    text.includes("local attachment preview only") ||
    text.includes("preview only") ||
    text.includes("(image/") ||
    text.includes("(application/pdf")
  );
}

function isRemoteEvidenceUrl(value: unknown) {
  const text = String(value || "").trim();
  return text.startsWith("http://") || text.startsWith("https://");
}

function extensionFromMimeType(contentType: string) {
  const type = String(contentType || "").toLowerCase();
  if (type.includes("png")) return "png";
  if (type.includes("jpeg") || type.includes("jpg")) return "jpg";
  if (type.includes("webp")) return "webp";
  if (type.includes("gif")) return "gif";
  if (type.includes("pdf")) return "pdf";
  return "bin";
}

async function uploadEvidenceBlobToFirebase(
  blob: Blob,
  fileName: string,
  contentType: string,
  caseId: string
) {
  const storage = getFirebaseEvaluationStorage();
  if (!storage) throw new Error("Firebase Storage is not configured.");

  const safeCaseId = sanitizeStoragePathPart(caseId || "uncategorized", "uncategorized");
  const safeName = sanitizeStoragePathPart(fileName || "evidence", "evidence");
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const random = Math.random().toString(36).slice(2, 8);
  const path = `qa-evaluation-evidence/${safeCaseId}/${timestamp}-${random}-${safeName}`;

  const objectRef = storageRef(storage, path);
  await uploadBytes(objectRef, blob, {
    contentType: contentType || blob.type || "application/octet-stream",
  });
  return getDownloadURL(objectRef);
}

export async function uploadCallRecordingFile(
  file: File,
  caseId: string,
  onProgress?: (percent: number) => void
) {
  const storage = getFirebaseEvaluationStorage();
  if (!storage) throw new Error("Firebase Storage is not configured.");

  const safeCaseId = sanitizeStoragePathPart(caseId || "uncategorized", "uncategorized");
  const safeOriginalName = (file.name || "voice-recording").replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-");
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const random = Math.random().toString(36).slice(2, 8);
  const path = `qa-evaluation-evidence/${safeCaseId}/${timestamp}-${random}-call-recording-${safeOriginalName}`;
  const objectRef = storageRef(storage, path);

  onProgress?.(5);
  const uploadTask = uploadBytesResumable(objectRef, file, { contentType: file.type || "audio/wav" });
  let timeoutId: ReturnType<typeof globalThis.setTimeout> | null = null;
  let resetTimeout: () => void = () => {};
  const timeoutPromise = new Promise<never>((_, reject) => {
    resetTimeout = () => {
      if (timeoutId) globalThis.clearTimeout(timeoutId);
      timeoutId = globalThis.setTimeout(() => {
        reject(new Error("อัปโหลดไฟล์เสียงไม่มีความคืบหน้าเป็นเวลา 20 วินาที"));
        uploadTask.cancel();
      }, 20000);
    };
    resetTimeout();
  });
  let transferred = 0;
  const unsubscribe = uploadTask.on("state_changed", (snapshot) => {
    if (snapshot.bytesTransferred > transferred) {
      transferred = snapshot.bytesTransferred;
      resetTimeout();
    }
    onProgress?.(Math.max(5, Math.min(95, snapshot.totalBytes ? snapshot.bytesTransferred / snapshot.totalBytes * 95 : 5)));
  }, () => {});

  try {
    const snapshot = await Promise.race([
      uploadTask,
      timeoutPromise,
    ]);
    onProgress?.(95);
    resetTimeout();
    const url = await Promise.race([getDownloadURL(snapshot.ref), timeoutPromise]);
    onProgress?.(100);
    return url;
  } finally {
    if (timeoutId) globalThis.clearTimeout(timeoutId);
    unsubscribe();
  }
}

async function uploadEvidenceFileToFirebase(file: File, caseId: string): Promise<PendingEvidenceUpload | null> {
  try {
    const url = await uploadEvidenceBlobToFirebase(
      file,
      file.name || `evidence.${extensionFromMimeType(file.type)}`,
      file.type || "application/octet-stream",
      caseId
    );

    const item: PendingEvidenceUpload = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      caseId: normalizeEvidenceCaseId(caseId),
      url,
      name: file.name || "Attached Evidence",
      type: file.type || "application/octet-stream",
      uploadedAt: new Date().toISOString(),
    };

    rememberPendingEvidenceUpload(item);
    return item;
  } catch (error) {
    console.warn("Upload evidence file to Firebase Storage failed", error);
    return null;
  }
}

async function uploadEvidenceValueToFirebase(
  value: unknown,
  record: StoredEvaluation,
  index: number
) {
  const text = String(value || "").trim();
  if (!isUploadableEvidenceValue(text)) return text;

  const response = await fetch(text);
  const blob = await response.blob();
  const ext = extensionFromMimeType(blob.type);
  const caseId = normalizeEvidenceCaseId(record.caseId || record.id || record.evaluationKey || "uncategorized");

  return uploadEvidenceBlobToFirebase(
    blob,
    `attached-evidence-${index + 1}.${ext}`,
    blob.type || "application/octet-stream",
    caseId
  );
}

async function waitForPendingEvidenceUploadTasks() {
  if (!pendingEvidenceUploadTasks.length) return;

  const tasks = pendingEvidenceUploadTasks.slice();
  pendingEvidenceUploadTasks = [];

  await Promise.allSettled(tasks);
}

async function takePendingEvidenceUploadsForRecord(record: StoredEvaluation) {
  await waitForPendingEvidenceUploadTasks();

  const current = readPendingEvidenceUploads();
  const caseId = normalizeEvidenceCaseId(record.caseId);
  const now = Date.now();

  const matched: PendingEvidenceUpload[] = [];
  const remaining: PendingEvidenceUpload[] = [];

  current.forEach((item) => {
    const itemCaseId = normalizeEvidenceCaseId(item.caseId);
    const uploadedAt = new Date(item.uploadedAt || 0).getTime();
    const isFresh = now - uploadedAt <= PENDING_EVIDENCE_MAX_AGE_MS;
    const caseMatched = caseId && itemCaseId && itemCaseId === caseId;
    const recentWithoutCase = !itemCaseId && isFresh;

    if (isFresh && (caseMatched || recentWithoutCase)) {
      matched.push(item);
    } else {
      remaining.push(item);
    }
  });

  writePendingEvidenceUploads(remaining);
  return matched;
}

function updateRawPreviewEvidenceUrls(
  rawDataPreview: Record<string, string | number>,
  evidenceUrls: string[]
) {
  const joined = evidenceUrls.filter(isRemoteEvidenceUrl).join("\n");
  if (!joined) return rawDataPreview;

  return {
    ...rawDataPreview,
    "Evidence URL / PDF / IMAGE": joined,
    "Evidence URL": joined,
    "Case Image URL": joined,
    "Case Image URL / ภาพประกอบเคส": joined,
  };
}

async function uploadEvaluationEvidenceAttachments(record: StoredEvaluation): Promise<StoredEvaluation> {
  const pendingUploads = await takePendingEvidenceUploadsForRecord(record);
  const pendingUrls = pendingUploads.map((item) => item.url).filter(Boolean);

  const currentEvidenceUrls = Array.isArray(record.evidenceUrls) ? record.evidenceUrls : [];
  const nextEvidenceUrls: string[] = [];

  for (let index = 0; index < currentEvidenceUrls.length; index += 1) {
    const value = currentEvidenceUrls[index];

    if (isUploadableEvidenceValue(value)) {
      try {
        const uploadedUrl = await uploadEvidenceValueToFirebase(value, record, index);
        if (uploadedUrl) nextEvidenceUrls.push(uploadedUrl);
      } catch (error) {
        console.warn("Upload inline evidence skipped", error);
      }
      continue;
    }

    if (isEvidencePlaceholder(value) && pendingUrls.length) {
      continue;
    }

    if (String(value || "").trim()) {
      nextEvidenceUrls.push(String(value).trim());
    }
  }

  pendingUrls.forEach((url) => {
    if (!nextEvidenceUrls.includes(url)) nextEvidenceUrls.push(url);
  });

  if (!nextEvidenceUrls.length) return record;

  return {
    ...record,
    evidenceUrls: nextEvidenceUrls,
    rawDataPreview: updateRawPreviewEvidenceUrls(record.rawDataPreview || {}, nextEvidenceUrls),
  };
}

function installEvidenceAttachmentUploadListener() {
  if (typeof document === "undefined") return;
  if (evidenceAttachmentListenerInstalled) return;

  evidenceAttachmentListenerInstalled = true;

  document.addEventListener(
    "change",
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.type !== "file") return;
      if (target.dataset.storageUpload === "disabled") return;
      if (!target.files || !target.files.length) return;

      const caseId = getCurrentCaseIdFromPage();
      const files = Array.from(target.files);

      files.forEach((file) => {
        const task = uploadEvidenceFileToFirebase(file, caseId);
        pendingEvidenceUploadTasks.push(task);
      });
    },
    true
  );
}

installEvidenceAttachmentUploadListener();

function saveEvaluationLocally(record: StoredEvaluation) {
  if (typeof window === "undefined") return;

  try {
    const localRecord = compactStoredRecord({
      ...record,
      submittedAt: record.submittedAt || new Date().toISOString(),
    });
    const recordIdentities = new Set(evaluationIdentityValues(localRecord));
    const currentLocal = readLocalEvaluationHistory().filter(
      (item) => !evaluationIdentityValues(item).some((identity) => recordIdentities.has(identity))
    );
    const nextLocal = limitEvaluationScopes([localRecord, ...currentLocal], MAX_EVALUATION_LIMIT);
    window.localStorage.setItem(LOCAL_EVALUATION_HISTORY_KEYS[1], JSON.stringify(nextLocal));
    forgetDeletedEvaluationMarkers(localRecord);
    clearRemoteEvaluationReadCache();
  } catch (error) {
    console.warn("Save evaluation locally failed", error);
  }
}

function toFirebaseEvaluation(record: StoredEvaluation) {
  return {
    ...fromEvaluation(compactStoredRecord(record)),
    is_test_case: isTestCaseEvaluation(record),
  };
}

export async function upsertStoredEvaluation(input: StoredEvaluation) {
  const { editingWorkflowToken = "", ...record } = input;
  const scope = monthlyResultScope(record);
  if (isFirebaseEvaluationConfigured()) {
    if (!scope) throw new MonthlyResultLockCheckError();
    await prepareMonthlyResultReferences([scope]);
  }
  const recordWithUploadedEvidence = await uploadEvaluationEvidenceAttachments(record);

  const localRecord = compactStoredRecord({
    ...recordWithUploadedEvidence,
    submittedAt: record.submittedAt || new Date().toISOString(),
  });

  if (!isFirebaseEvaluationConfigured()) {
    saveEvaluationLocally(localRecord);
    console.warn("Firebase evaluation store is not configured. Saved locally on this browser.");
    return;
  }

  try {
    const db = getFirebaseEvaluationDb();
    if (!db) return;

    const documentId = String(localRecord.id || localRecord.evaluationKey || localRecord.caseId || Date.now())
      .replace(/[\\/#?\[\]]/g, "_");

    const reference = doc(db, FIREBASE_EVALUATION_COLLECTION, documentId);
    await runTransaction(db, async transaction => {
      const existing = await transaction.get(reference);
      const editReference = await readEvaluationEditForSave(transaction, db, documentId, editingWorkflowToken, record.evaluatorUsername);
      const previousScope = existing.exists() ? monthlyResultScope(existing.data()) : null;
      const references = await prepareMonthlyResultReferences([scope!, ...(previousScope ? [previousScope] : [])]);
      await readMonthlyResultReferences(transaction, references);
      const next = toFirebaseEvaluation({ ...localRecord, id: documentId });
      const history = historyWritePatch(existing.exists() ? existing.data() : null, next, { username: record.evaluatorUsername, displayName: record.evaluatorName }, next.updated_at, crypto.randomUUID());
      transaction.set(reference, { ...next, ...history }, { merge: true });
      if (editReference) transaction.delete(editReference);
      transaction.set(doc(db, "qa_evaluation_progress", "__result_revision::" + encodeURIComponent(record.evaluatorUsername || "qa")), { resultRevision: true, evaluationId: documentId, revision: crypto.randomUUID(), updatedAt: new Date().toISOString() });
      touchMonthlyResults(transaction, references);
    });

    saveEvaluationLocally(localRecord);
    clearRemoteEvaluationReadCache();
    forgetDeletedEvaluationMarkers({ ...localRecord, id: documentId });
  } catch (error) {
    console.warn("Firebase evaluation save failed; evaluation remains in the form.", error);
    throw error;
  }
}

export async function deleteStoredEvaluation(id: string, caseId?: string, actor?: { username?: string; displayName?: string; role?: string }) {
  const normalizedId = String(id || "").trim();
  if (!normalizedId) throw new Error("Evaluation id is required.");
  if (isFirebaseEvaluationConfigured()) {
    try {
      await markEvaluationDeleted(normalizedId, "confirmed_delete", caseId, actor);
    } catch (error) {
      if (error instanceof MonthlyResultLockedError || error instanceof MonthlyResultLockCheckError) throw error;
      throw new Error("ลบเคสไม่สำเร็จ ข้อมูลเดิมยังอยู่ กรุณาลองอีกครั้ง", { cause: error });
    }
  }
  // Only report/remove locally after the central deletion is confirmed.
  removeEvaluationFromStorage(normalizedId, caseId);
  clearRemoteEvaluationReadCache();
}

async function markEvaluationDeleted(id: string, source: "confirmed_delete" | "legacy_browser_delete", expectedCaseId?: string, actor?: { username?: string; displayName?: string; role?: string }) {
  const db = getFirebaseEvaluationDb();
  if (!db) throw new Error("ไม่สามารถตรวจสอบข้อมูลส่วนกลางได้");
  const documentId = id.replace(/[\\/#?\[\]]/g, "_");
  return runTransaction(db, async transaction => {
    let reference = doc(db, FIREBASE_EVALUATION_COLLECTION, documentId);
    let snapshot = await transaction.get(reference);
    if (!snapshot.exists() && expectedCaseId) {
      const candidates = await getDocsFromServer(query(collection(db, FIREBASE_EVALUATION_COLLECTION),
        where("case_id", "in", [expectedCaseId])));
      const match = candidates.docs.find(item => item.id === id || item.data().id === id || item.data().evaluation_key === id);
      if (match) {
        reference = doc(db, FIREBASE_EVALUATION_COLLECTION, match.id);
        snapshot = await transaction.get(reference);
      } else if (candidates.docs.some(item => !item.data().deleted_at)) {
        throw new Error("ไม่พบรายการที่เลือกในข้อมูลส่วนกลาง กรุณาอัปเดตข้อมูลก่อนลบ");
      }
    }
    if (!snapshot.exists()) return { changed: false, caseId: expectedCaseId || "" };
    await readEvaluationEditForSave(transaction, db, reference.id);
    const data = snapshot.data();
    const caseId = String(data.case_id || "");
    if (expectedCaseId && caseId.trim().toUpperCase() !== expectedCaseId.trim().toUpperCase()) {
      throw new Error("เคสต้นทางไม่ตรงกับรายการที่เลือก กรุณาอัปเดตข้อมูลก่อนลบ");
    }
    if (data.deleted_at) return { changed: false, caseId };
    const scope = monthlyResultScope(data);
    if (!scope) throw new MonthlyResultLockCheckError();
    const references = await prepareMonthlyResultReferences([scope]);
    await readMonthlyResultReferences(transaction, references);
    // Preserve evaluation data, Call Logs and appeal history; only its active state changes.
    const now = new Date().toISOString();
    const deletion = { deleted_at: now, deletion_source: source, updated_at: now };
    const history = historyWritePatch(data, { ...data, ...deletion }, actor, now, crypto.randomUUID(), "Case Deleted");
    transaction.update(reference, { ...deletion, ...history });
    touchMonthlyResults(transaction, references);
    return { changed: true, caseId };
  }, { maxAttempts: 3 });
}

let deletedEvaluationRecovery: Promise<{ changed: number; pending: number }> | null = null;

// The old delete handler recorded an exact evaluation ID, then failed on an
// undefined history key before reaching Firebase. Complete those confirmed
// operations once, without replaying broad case-ID markers onto newer records.
// Call only for signed-in users with the existing createEvaluation permission.
export function reconcileDeletedEvaluations() {
  if (deletedEvaluationRecovery) return deletedEvaluationRecovery;
  deletedEvaluationRecovery = (async () => {
    if (!isFirebaseEvaluationConfigured()) return { changed: 0, pending: 0 };
    const ids = [...readDeletedEvaluationIds()].filter(id => !id.startsWith("case:"));
    let changed = 0;
    let pending = 0;
    for (let index = 0; index < ids.length; index += 4) {
      const results = await Promise.allSettled(ids.slice(index, index + 4).map(async id => {
        const result = await markEvaluationDeleted(id, "legacy_browser_delete");
        forgetDeletedEvaluationMarkers({ id, evaluationKey: id, caseId: result.caseId });
        return result.changed;
      }));
      for (const result of results) {
        if (result.status === "fulfilled") changed += Number(result.value);
        else pending++;
      }
    }
    if (changed) clearRemoteEvaluationReadCache();
    return { changed, pending };
  })().finally(() => { deletedEvaluationRecovery = null; });
  return deletedEvaluationRecovery;
}

async function syncLocalEvaluationsToRemote(remoteEvaluations: StoredEvaluation[], localEvaluations: StoredEvaluation[]) {
  if (!isEvaluationStoreConfigured()) return [];
  const deletedIds = readDeletedEvaluationIds();
  const remoteIdentities = new Set(remoteEvaluations.flatMap(evaluationIdentityValues));
  const restored: StoredEvaluation[] = [];

  for (const item of localEvaluations) {
    if (isDeletedEvaluation(item, deletedIds)) continue;
    const identities = evaluationIdentityValues(item);
    if (identities.some((identity) => remoteIdentities.has(identity))) continue;
    try {
      const restoredRecord = compactStoredRecord(item);
      await upsertStoredEvaluation(restoredRecord);
      identities.forEach((identity) => remoteIdentities.add(identity));
      restored.push(restoredRecord);
    } catch (error) {
      console.warn("Sync local evaluation to remote store skipped", item.caseId, error);
    }
  }

  return restored;
}

// Check exact cases outside the recent-result window. A browser cache or a
// failed/offline read must never be evidence that a case was deleted.
export async function fetchStoredEvaluationsForCases(caseIds: readonly string[]) {
  const ids = [...new Set(caseIds.map(id => String(id || "").trim().toUpperCase()).filter(Boolean))];
  if (!ids.length) return [];
  if (!isFirebaseEvaluationConfigured()) {
    return readLocalEvaluationHistory().filter(item => ids.includes(item.caseId.trim().toUpperCase()));
  }
  const db = getFirebaseEvaluationDb();
  if (!db) throw new Error("ไม่สามารถตรวจสอบเคสต้นทางได้");
  const batches = Array.from({ length: Math.ceil(ids.length / 30) }, (_, index) => ids.slice(index * 30, index * 30 + 30));
  const records: StoredEvaluation[] = [];
  const read = async () => {
    for (let index = 0; index < batches.length; index += 4) {
      const snapshots = await Promise.all(batches.slice(index, index + 4).map(batch => getDocsFromServer(query(
        collection(db, FIREBASE_EVALUATION_COLLECTION), where("case_id", "in", batch)
      ))));
      records.push(...snapshots.flatMap(snapshot => snapshot.docs
        .map(item => toEvaluation({ ...item.data(), id: item.id })).filter(item => isStoredEvaluationRecord(item) && !item.deletedAt)));
    }
    return records;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([read(), new Promise<StoredEvaluation[]>((_, reject) => {
      timer = setTimeout(() => reject(new Error("ตรวจสอบเคสต้นทางไม่สำเร็จ กรุณาลองอัปเดตข้อมูลอีกครั้ง")), 20_000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchStoredEvaluations(limit = DEFAULT_EVALUATION_LIMIT, options: { strict?: boolean; allMonths?: boolean } = {}) {
  // Reporting must retain historical months as new cases are submitted.
  // Share the complete read across reporting views while keeping each query bounded.
  const safeLimit = options.allMonths ? Number.MAX_SAFE_INTEGER : normalizeEvaluationLimit(limit);
  const localEvaluations = readLocalEvaluationHistory();
  const cachedEvaluations = isFirebaseEvaluationConfigured() ? [] : readRemoteEvaluationCache();
  const recoveredLocalEvaluations = isFirebaseEvaluationConfigured() ? [] : readRecoveredLocalEvaluations();
  const localSources = mergeEvaluationSources([...cachedEvaluations, ...recoveredLocalEvaluations], localEvaluations);

  if (isFirebaseEvaluationConfigured()) {
    let remoteReadSucceeded = true;
    // Freeze the account scope for this request, including its in-memory cache
    // key. A login switch during a pending read must not reuse another scope.
    const requestHistoryScope = evaluationHistoryAccountScope(FIREBASE_PROJECT_ID, FIREBASE_EVALUATION_COLLECTION);
    const firebaseEvaluations = await cachedRemoteEvaluations(safeLimit, async () => {
      try {
        const db = getFirebaseEvaluationDb();
        if (!db) return [];
        // Once an account has a verified full history, recent-result callers
        // can use the same changed-only server verification instead of reading
        // another 500 documents in Create Evaluation, Coaching or Presentation.
        const historyScope = requestHistoryScope;
        const source = collection(db, FIREBASE_EVALUATION_COLLECTION);
        const previous = historyScope
          ? await readVerifiedEvaluationHistory<StoredEvaluation>(historyScope) : null;
        // A completed, account-scoped scan can be verified with a count and
        // just the changed records. Never present it as official if the server
        // refuses verification (including a Firestore quota 429).
        if (previous) {
          let deltaCursor: QueryDocumentSnapshot | undefined;
          const merged = new Map(previous.records.map(item => [item.id, item]));
          const invalid = new Set(previous.invalidDocumentIds);
          const syncStartedAt = Date.now();
          let deltaVerified = false;
          try {
            const since = new Date(previous.scanStartedAt - 10 * 60_000).toISOString();
            while (true) {
              const updated = await withEvaluationReadDeadline(getDocsFromServer(query(
                source, where("updated_at", ">=", since), orderBy("updated_at", "asc"),
                ...(deltaCursor ? [startAfter(deltaCursor)] : []), firestoreLimit(200),
              )), 30_000, "ตรวจสอบประวัติผลประเมินที่เปลี่ยนแปลงเกิน 30 วินาที");
              recordFirestoreSnapshotDocs("evaluation:incremental-change-check", updated.docs.length);
              for (const doc of updated.docs) {
                const item = toEvaluation({ ...doc.data(), id: doc.id });
                if (isStoredEvaluationRecord(item)) {
                  merged.set(doc.id, item);
                  invalid.delete(doc.id);
                } else {
                  merged.delete(doc.id);
                  invalid.add(doc.id);
                }
              }
              if (updated.docs.length < 200) break;
              if (deltaCursor?.id === updated.docs.at(-1)?.id) throw new Error("Evaluation history delta cursor did not advance");
              deltaCursor = updated.docs[updated.docs.length - 1];
            }
            const count = (await FirestoreApi.getCountFromServer(source)).data().count;
            if (count === merged.size + invalid.size) {
              const next = [...merged.values()];
              await saveVerifiedEvaluationHistory(historyScope, {
                records: next, invalidDocumentIds: [...invalid], rawDocumentCount: count,
                scannedAt: Date.now(), scanStartedAt: syncStartedAt,
              });
              deltaVerified = true;
              return [...next.filter(item => !item.deletedAt), ...next.filter(item => item.deletedAt)];
            }
            console.warn("Evaluation count changed outside the incremental history; rescanning complete server history");
          } catch (error) {
            if (isFirestoreQuotaError(error)) throw error;
            // Unavailable incremental indexes or a changed backend need a fresh
            // authoritative scan, not a partially merged cached report.
            console.warn("Incremental evaluation verification unavailable; trying full scan", error);
          }
          if (deltaVerified) throw new Error("Unexpected completed delta state");
        }

        // Retain verified server pages when a quota error interrupts a large
        // history scan. Never publish these pages as a completed official report.
        const progress = options.allMonths && historyScope
          ? await readEvaluationScanProgress<StoredEvaluation>(historyScope) : null;
        const records: StoredEvaluation[] = progress ? [...progress.records] : [];
        const invalidDocumentIds: string[] = progress ? [...progress.invalidDocumentIds] : [];
        let rawDocumentCount = progress?.rawDocumentCount || 0;
        const fullScanStartedAt = progress?.startedAt || Date.now();
        let cursor: QueryDocumentSnapshot | undefined;
        let lastDocumentId = progress?.lastDocumentId || "";
        let realCount = records.filter(item => !item.deletedAt && !isTestCaseEvaluation(item)).length;
        const deadline = Date.now() + (options.allMonths ? 120_000 : 20_000);
        // Page past test records to retain the same real-result window as before.
        while (realCount < safeLimit) {
          if (Date.now() >= deadline) throw new Error(options.allMonths
            ? "โหลดประวัติผลประเมินทุกเดือนเกิน 2 นาที กรุณาลองอัปเดตข้อมูลอีกครั้ง"
            : "โหลดผลประเมินเกิน 20 วินาที กรุณาลองอัปเดตข้อมูลอีกครั้ง");
          // Smaller pages are less likely to exhaust the remaining daily quota.
          const pageLimit = options.allMonths ? 100 : safeLimit - realCount;
          // A complete scan must include older records without submitted_at.
          // Document IDs exist for every record and give pagination a stable order.
          const pageQuery = query(
            collection(db, FIREBASE_EVALUATION_COLLECTION),
            orderBy(options.allMonths ? documentId() : "submitted_at", options.allMonths ? "asc" : "desc"),
            ...(cursor ? [startAfter(cursor)] : lastDocumentId ? [startAfter(lastDocumentId)] : []),
            firestoreLimit(pageLimit)
          );
          // A cached SDK subset must never be saved as a complete server history.
          const snapshot = options.allMonths
            ? await withEvaluationReadDeadline(getDocsFromServer(pageQuery), 30_000,
              "โหลดประวัติผลประเมินหนึ่งหน้าเกิน 30 วินาที กรุณาลองอัปเดตข้อมูลอีกครั้ง")
            : await getDocs(pageQuery);
          recordFirestoreSnapshotDocs(options.allMonths ? "evaluation:full-history-page" : "evaluation:recent-page", snapshot.docs.length);
          const converted = snapshot.docs.map((item) => toEvaluation({ ...item.data(), id: item.id }));
          const page = converted.filter(isStoredEvaluationRecord);
          invalidDocumentIds.push(...converted.filter(item => !isStoredEvaluationRecord(item)).map(item => item.id));
          rawDocumentCount += snapshot.docs.length;
          records.push(...page);
          realCount += page.filter((item) => !item.deletedAt && !isTestCaseEvaluation(item)).length;
          if (snapshot.docs.length < pageLimit) break;
          const nextDocumentId = snapshot.docs[snapshot.docs.length - 1].id;
          if (cursor?.id === nextDocumentId || lastDocumentId === nextDocumentId) {
            throw new Error("โหลดประวัติผลประเมินหน้าถัดไปไม่สำเร็จ กรุณาลองอัปเดตข้อมูลอีกครั้ง");
          }
          cursor = snapshot.docs[snapshot.docs.length - 1];
          lastDocumentId = nextDocumentId;
          if (options.allMonths && historyScope) {
            await saveEvaluationScanProgress(historyScope, {
              startedAt: fullScanStartedAt, savedAt: Date.now(), lastDocumentId,
              rawDocumentCount, records: [...records], invalidDocumentIds: [...invalidDocumentIds],
            });
          }
        }
        if (options.allMonths && historyScope) {
          // A resumed scan may span changes to scores, additions or tombstones.
          // Reconcile all updates since its original start before certifying it.
          if (progress) {
            const mergedRecords=new Map(records.map(item=>[item.id,item]));
            const invalidIds=new Set(invalidDocumentIds);
            let updatedCursor:QueryDocumentSnapshot|undefined;
            const since=new Date(fullScanStartedAt-10*60_000).toISOString();
            while(true){
              const changed=await withEvaluationReadDeadline(getDocsFromServer(query(
                collection(db,FIREBASE_EVALUATION_COLLECTION),
                where("updated_at",">=",since),orderBy("updated_at","asc"),
                ...(updatedCursor?[startAfter(updatedCursor)]:[]),firestoreLimit(100),
              )),30_000,"ตรวจสอบการเปลี่ยนแปลงคะแนนระหว่างกู้คืนไม่สำเร็จ");
              recordFirestoreSnapshotDocs("evaluation:recovery-change-check", changed.docs.length);
              for(const doc of changed.docs){
                const item=toEvaluation({...doc.data(),id:doc.id});
                if(isStoredEvaluationRecord(item)){mergedRecords.set(doc.id,item);invalidIds.delete(doc.id);}
                else {mergedRecords.delete(doc.id);invalidIds.add(doc.id);}
              }
              if(changed.docs.length<100)break;
              if(updatedCursor?.id===changed.docs.at(-1)?.id)throw new Error("Evaluation delta cursor did not advance");
              updatedCursor=changed.docs[changed.docs.length-1];
            }
            records.splice(0,records.length,...mergedRecords.values());
            invalidDocumentIds.splice(0,invalidDocumentIds.length,...invalidIds.values());
            rawDocumentCount=records.length+invalidDocumentIds.length;
          }
          // Check the live collection count; never certify missing/deleted pages.
          const serverCount=(await FirestoreApi.getCountFromServer(collection(db,FIREBASE_EVALUATION_COLLECTION))).data().count;
          if(serverCount!==rawDocumentCount) {
            await clearEvaluationScanProgress(historyScope);
            throw new Error("จำนวนเอกสาร QA ระหว่างกู้คืนเปลี่ยนไป ต้องตรวจสอบประวัติจากต้นทางใหม่");
          }
          await saveVerifiedEvaluationHistory(historyScope, {
            records, invalidDocumentIds, rawDocumentCount,
            scannedAt: Date.now(), scanStartedAt: fullScanStartedAt,
          });
          await clearEvaluationScanProgress(historyScope);
        }
        return [...limitEvaluationScopes(records.filter(item => !item.deletedAt), safeLimit), ...records.filter(item => item.deletedAt)];
      } catch (error) {
        console.warn("Load Firebase evaluations failed", error);
        throw error;
      }
    }, { ...options, historyScope: requestHistoryScope }).catch((error) => {
      remoteReadSucceeded = false;
      if (options.strict) throw error;
      return [];
    });

    const recoveredFirebaseEvaluations = firebaseEvaluations.map((item) =>
      recoverRemoteEvaluationFromLocal(item, localEvaluations)
    );
    const syncedLocalEvaluations = AUTO_SYNC_LOCAL_EVALUATIONS
      ? await syncLocalEvaluationsToRemote(recoveredFirebaseEvaluations, localSources)
      : [];
    const availableEvaluations = mergeEvaluationSources([...recoveredFirebaseEvaluations, ...syncedLocalEvaluations], localSources);
    if (remoteReadSucceeded) {
      // Recent-result views must not shrink the offline history saved by a full
      // reporting read. Keep server tombstones in the merge so deleted cases
      // cannot reappear from an older browser copy. Only a complete server scan
      // may replace the entire saved history, including authoritative removals.
      writeRemoteEvaluationCache(options.allMonths
        ? availableEvaluations
        : mergeEvaluationSources([...recoveredFirebaseEvaluations, ...syncedLocalEvaluations],
          mergeEvaluationSources(readRemoteEvaluationCache(), localSources)));
    }
    return limitEvaluationScopes(availableEvaluations, safeLimit);
  }

  return limitEvaluationScopes(localSources, safeLimit);
}

// Refresh a committed result without re-reading every evaluation for every viewer.
export async function refreshStoredEvaluation(id: string) {
  const db = getFirebaseEvaluationDb();
  if (!db) throw new Error("Evaluation store is unavailable.");
  const snapshot = await getDocFromServer(doc(db, FIREBASE_EVALUATION_COLLECTION, id));
  if (!snapshot.exists()) throw new Error("Saved evaluation could not be verified.");
  const updated = toEvaluation({ ...snapshot.data(), id: snapshot.id });
  const identities = new Set(evaluationIdentityValues(updated));
  for (const [key, cached] of remoteEvaluationReadCache) {
    const limit = Number(key.split(":").at(-1)) || DEFAULT_EVALUATION_LIMIT;
    remoteEvaluationReadCache.set(key, { expiresAt: Date.now() + REMOTE_EVALUATION_READ_CACHE_TTL_MS,
      promise: cached.promise.then(rows => limitEvaluationScopes([updated, ...rows.filter(row => !evaluationIdentityValues(row).some(value => identities.has(value)))], limit)) });
  }
  return updated;
}


// Exact evaluation ID, loaded only after opening Case History. No collection scan.
export async function fetchCaseHistory(evaluationId: string, expectedCaseId: string) {
  const db = getFirebaseEvaluationDb();
  if (!db || !evaluationId) throw new Error("ไม่พบแหล่งข้อมูลเคสต้นฉบับ");
  assertFirestoreReadAllowed();
  try {
    const snapshot = await getDocFromServer(doc(db, FIREBASE_EVALUATION_COLLECTION, evaluationId));
    if (!snapshot.exists()) throw new Error("ไม่พบเคสต้นฉบับ");
    const data = { ...snapshot.data(), id: snapshot.id };
    if (String(data.case_id || "") !== expectedCaseId) throw new Error("รหัสเคสต้นฉบับไม่ตรงกัน");
    recordFirestoreSnapshotDocs("evaluation:case-history", 1);
    return { events: readCaseEvents(data), recorded: recordedEvaluation(data), capacityReached: data.case_history_capacity_reached === true };
  } catch (error) { noteFirestoreReadError(error); throw error; }
}
