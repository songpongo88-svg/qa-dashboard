import { useEvaluationActivity, EvaluationActivityUnavailable } from "./EvaluationActivityContext";
import { evaluationScopeHold } from "./evaluationActivity";
import { assertEvaluationScopeComplete } from "./evaluationEditingStore";
import { WORKFLOW_STATUS } from "./workflowStatusLabels";
import { formatPdfDate, formatPdfDateTime } from "./lib/pdfDates";
import React, { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import PageHero from "./PageHero";
import { registerTHSarabunNew } from "./THSarabunNew-jsPDF";
import { renderFinalSignedPdf } from "./finalSignedPdfRenderer";
import { loadCanonicalReportData } from "./DashboardMockup";
// final-signed-shared-renderer-v12
import { type UsageLogEvent } from "./usageLog";
import { fetchAppealEvents } from "./appealStore";
import { buildAppealRequests } from "./AppealRequestsMockup";
import { getAppealTopicDecision, appealTopicIssueTags, appealIssueTagsChanged, type AppealIssueTagFields } from "./appealReview";
import { appealWorkflowStatus, isAppealAwaitingReview } from "./appealWorkflow";
import { fetchStoredEvaluations, excludeTestEvaluations, type StoredEvaluation } from "./evaluationStore";
import { getIncentiveByGrade, scoreToGrade } from "./lib/scoreIncentivePolicy";
import { canonicalAgentIdentityKey, canonicalizeAgentName, assertUnambiguousPaymentAgents, performanceAgentKey, performanceDisplayName } from "./lib/agentIdentity";
import { resolveCaseAgentProfile, resolveCaseAgentTeam } from "./lib/caseAgentTeam";
import { resolveMonthlySignatureDocument } from "./lib/monthlyPdfExport";
import { fetchStoredCoachingRecords, type StoredCoachingRecord } from "./coachingStore";
import { monthlyCoachingPaymentStatus } from "./monthlyCoachingPayment";
import { assignedMonthlySenior, isAssignedSeniorSignature, isDaruneeOctober } from "./lib/monthlySeniorAssignment.mjs";
import { canvasContainsSignatureInk, signatureImageContainsInk } from "./lib/signatureInk.mjs";
import { carryOverCycle, shiftPaymentMonth } from "./lib/paymentCarryOverCycle.mjs";
import { currentMonthIncentiveDocuments, paymentCycleIncentiveDocuments, requirePaymentCycleIncentiveDocuments } from "./lib/monthlyIncentiveExportScope.mjs";
import { fetchMonthlyPaymentBatch } from "./monthlyPaymentBatchStore";
import { monthlyResultKey, monthlyResultScope } from "./monthlyResultLockStore";
import { COACHING_WORKFLOW_START } from "./monthlyCoachingModel";
import { finalMonthCloseout } from "./lib/december2026Closeout.mjs";
import {
  appendDecemberOwnSignature,
  clearStoredSignatureConfirm,
  deleteStoredSignatureLibraryEntry,
  fetchStoredSignatureDocuments,
  fetchStoredSignatureLibraryEntry,
  saveStoredSignatureConfirm,
  saveStoredSignatureDocument,
  saveStoredSignatureLibraryEntry,
  type StoredSignatureDocument,
} from "./signatureStore";

type CurrentUser = {
  username: string;
  displayName: string;
  role: string;
  agentName: string;
  email?: string;
};

type UserAccountSnapshot = {
  username: string;
  displayName: string;
  role: string;
  agentName: string;
  email?: string;
  teamLead?: string;
  teamName?: string;
  status?: string;
  suspendReason?: string;
  suspendEffectiveDate?: string;
  suspendDate?: string;
  suspend_date?: string;
};

type SignRole = "QA" | "Supervisor" | "Senior" | "Agent";
type SignStatus = "Signed" | "Pending" | "Waived";
type SignatureStepStatus = "Signed" | "Pending" | "Waiting" | "Locked" | "Expired" | "Waived";
type WorkspaceStatus = "pending" | "signed" | "in-progress" | "expired";
type WorkspaceQuickFilter = "all" | WorkspaceStatus;

type SignatureEntry = {
  role: SignRole;
  signerName: string;
  signedBy: string;
  signedAt: string;
  status: SignStatus;
  note?: string;
  signatureDataUrl?: string;
  previousSignerEvidence?: { signerName: string; signedBy: string; signedAt: string };
  resetBy?: string;
  resetAt?: string;
  waiverReason?: string;
  waivedBy?: string;
  waivedAt?: string;
  resignationDate?: string;
};

type SignatureCaseDetail = {
  caseId: string;
  auditDate: string;
  inquiry: string;
  finalScore: number;
  grade: string;
  comment: string;
  topics?: Array<{
    code: string;
    title: string;
    max: number;
    score: number;
    issueTags?: string[];
  }>;
};

type SignatureDocument = {
  id: string;
  monthKey: string;
  monthLabel: string;
  agentName: string;
  agentId?: string;
  agentRole?: string;
  seniorName: string;
  supervisorName: string;
  qaName: string;
  teamName: string;
  caseCount: number;
  averageScore: number;
  grade: string;
  eligibleByScore: boolean;
  documentHash: string;
  // Payment cycle metadata only; never changes the performance month or QA score.
  paymentCycle?: string;
  carryOverFrom?: string;
  cases: SignatureCaseDetail[];
};

type SignatureWindow = {
  openAt: Date;
  dueAt: Date;
  appealCloseAt: Date;
};

type PendingAppealCase = {
  caseId: string;
  agent: string;
  status: string;
  submittedAt: string;
};

function buildPendingSignatureAppealCaseMap(logs: UsageLogEvent[]) {
  const map = new Map<string, PendingAppealCase>();
  buildAppealRequests(logs).filter((request) => isAppealAwaitingReview(request) ||
    ["Request Additional Appeal", "Awaiting Additional Submission", "Approved (Access)", "Draft"].includes(appealWorkflowStatus(request))).forEach((request) => {
    const caseId = normalizeText(request.caseId);
    if (!caseId) return;
    map.set(caseId, {
      caseId,
      agent: request.agent,
      status: appealWorkflowStatus(request),
      submittedAt: request.additionalRound?.submittedAt || request.submittedAt,
    });
  });
  return map;
}

class SignatureAppealHoldError extends Error {}

function signatureAppealReviewKey(logs: UsageLogEvent[], documents: SignatureDocument[]) {
  const caseIds = new Set(documents.flatMap((doc) => doc.cases.map((item) => item.caseId)));
  return JSON.stringify(buildAppealRequests(logs)
    .filter((request) => caseIds.has(request.caseId) && request.reviewId)
    .map((request) => [request.requestId, request.reviewId, request.reviewedAt, request.status])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}

type SignatureApprovedAppeal = {
  caseId: string;
  finalScore: number;
  previousScore: number;
  reviewedAt: string;
  topics?: SignatureCaseDetail["topics"];
};

const RAW_DATA_FILES = [
  "/QA_RawData_January-February2026.xlsx",
  "/QA_RawData_March-May2026.xlsx",
];

const SIGNATURE_STORAGE_KEY = "qa-monthly-signature-center-v4";
const SIGNATURE_CONFIRM_KEY = "qa-monthly-signature-confirmed-v1";
const SIGNATURE_LIBRARY_KEY = "qa-monthly-signature-library-v1";
const SIGNATURE_FLOW: SignRole[] = ["QA", "Supervisor", "Senior", "Agent"];
const HISTORICAL_PAID_LAST_MONTH = "2026-04";
const CASE_TARGET = 10;
const AUTO_RESIGNED_WAIVER_NOTE = "Signature waived automatically from resigned User profile";
const AUTO_RESIGNED_WAIVER_SIGNER = "System – User Sync";
const EMPLOYMENT_END_REASON_KEYWORDS = [
  "ลาออก",
  "สิ้นสุดงาน",
  "สิ้นสุดการทำงาน",
  "สิ้นสุดการปฏิบัติงาน",
  "สิ้นสุดสัญญาจ้าง",
  "ยุติการจ้าง",
  "ยุติการจ้างงาน",
  "ยุติสัญญาจ้าง",
  "เลิกจ้าง",
  "พ้นสภาพ",
  "พ้นสภาพพนักงาน",
  "resign",
  "resigned",
  "resignation",
  "termination",
  "terminated",
  "employment end",
  "employment ended",
  "contract end",
  "contract ended",
  "contract expired",
  "offboard",
  "offboarded",
  "offboarding",
] as const;
const SIGNATURE_DEADLINE_RESET_NOTE = "Deadline reset by QA";
const SIGNATURE_RESET_WINDOW_DAYS = 3;
const SIGNATURE_RESET_WINDOW_MS = SIGNATURE_RESET_WINDOW_DAYS * 24 * 60 * 60 * 1000;
const DEFAULT_SUPERVISOR_SIGNER = "Phrommarin Thaithorn";
const SIGNATURE_ROWS_PER_PAGE_OPTIONS = [10, 20, 50];
const SIGNATURE_NEW_POLICY_START_MONTH_KEY = "2026-04";
const SIGNATURE_JUNE_POLICY_START_MONTH_KEY = "2026-06";
const SIGNATURE_TOPIC_MISSING = "__signature_topic_missing__";

type SignatureTopicMasterItem = { code: string; label: string; max: number };

const SIGNATURE_JAN_FEB_2026_TOPIC_MASTER = [
  { code: "1", label: "เปิด-ปิดการสนทนา", max: 10 },
  { code: "2", label: "วิเคราะห์/แก้ไข", max: 30 },
  { code: "3", label: "ปฏิบัติตามขั้นตอน", max: 20 },
  { code: "4", label: "ความสุภาพ", max: 10 },
  { code: "5", label: "ภาษา", max: 20 },
  { code: "6", label: "ระยะเวลา", max: 10 },
] as const;

const SIGNATURE_LEGACY_TOPIC_MASTER = [
  { code: "1.1", label: "Greeting & Closing Standard", max: 10 },
  { code: "1.2", label: "Accuracy of Information", max: 5 },
  { code: "1.3", label: "PDPA & Policy", max: 5 },
  { code: "2.1", label: "Case Accuracy", max: 5 },
  { code: "2.2", label: "Completeness", max: 5 },
  { code: "2.3", label: "Clear Actionable Guidance", max: 5 },
  { code: "2.4", label: "Official Sources", max: 5 },
  { code: "3.1", label: "Root Cause & Resolution", max: 10 },
  { code: "3.2", label: "Case Ownership", max: 5 },
  { code: "3.3", label: "Clear Next Step Guidance", max: 5 },
  { code: "4.1", label: "Message Structure", max: 5 },
  { code: "4.2", label: "Language Quality", max: 5 },
  { code: "4.3", label: "Tone & Empathy", max: 5 },
  { code: "4.4", label: "Adaptation to Context", max: 5 },
  { code: "5.1", label: "Work Process Compliance", max: 10 },
  { code: "5.2", label: "SLA Compliance", max: 5 },
  { code: "5.3", label: "Case Logging / Status Accuracy", max: 5 },
] as const;

const SIGNATURE_APRIL_2026_TOPIC_MASTER = [
  { code: "1.1", label: "มาตรฐานการทักทายและปิดการสนทนา", max: 10 },
  { code: "1.2", label: "การปฏิบัติตาม PDPA / Policy / ข้อกำหนด", max: 10 },
  { code: "1.3", label: "การปฏิบัติตามกระบวนการและ SLA", max: 10 },
  { code: "2.1", label: "ความถูกต้องของคำตอบ", max: 10 },
  { code: "2.2", label: "ความครบถ้วนของคำตอบ", max: 10 },
  { code: "2.3", label: "ความชัดเจนของขั้นตอนและแหล่งอ้างอิง", max: 5 },
  { code: "3.1", label: "การวิเคราะห์และแก้ไขปัญหาได้ตรงจุด", max: 15 },
  { code: "3.2", label: "Ownership และการแจ้ง Next Step", max: 10 },
  { code: "4.1", label: "โครงสร้างข้อความและความอ่านง่าย", max: 5 },
  { code: "4.2", label: "ความกระชับและความถูกต้องของภาษา", max: 5 },
  { code: "4.3", label: "น้ำเสียงและความเหมาะสมตามสถานการณ์", max: 10 },
] as const;

const SIGNATURE_JUNE_2026_TOPIC_MASTER = [
  { code: "1", label: "Process & Policy Compliance", max: 30 },
  { code: "2", label: "Answer Quality & Problem Analysis", max: 20 },
  { code: "3", label: "Case Handling & Follow-up", max: 25 },
  { code: "4", label: "Communication Skills", max: 25 },
] as const;

function normalizeText(value: unknown) {
  return String(value ?? "")
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatSignatureCaseComment(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";

  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<li(?:\s[^>]*)?>/gi, "• ")
    .replace(/<(div|p|tr|h[1-6])(?:\s[^>]*)?>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitSignatureIntent(value: unknown) {
  const fullText = normalizeText(value);
  if (!fullText || !fullText.endsWith(")")) {
    return { primary: fullText, secondary: "" };
  }

  let depth = 0;
  let openingIndex = -1;
  for (let index = fullText.length - 1; index >= 0; index -= 1) {
    const char = fullText[index];
    if (char === ")") depth += 1;
    if (char === "(") {
      depth -= 1;
      if (depth === 0) {
        openingIndex = index;
        break;
      }
    }
  }

  if (openingIndex <= 0) {
    return { primary: fullText, secondary: "" };
  }

  const primary = fullText.slice(0, openingIndex).trim();
  const secondary = fullText.slice(openingIndex).trim();
  return primary ? { primary, secondary } : { primary: fullText, secondary: "" };
}

const SIGNATURE_TOPIC_ENGLISH_LABELS: Record<string, Record<string, string>> = {
  "2026-01": {
    "1": "Greeting & Closing",
    "2": "Analysis & Resolution",
    "3": "Process Compliance",
    "4": "Courtesy",
    "5": "Language Quality",
    "6": "SLA & Response Time",
  },
  "2026-02": {
    "1": "Greeting & Closing",
    "2": "Analysis & Resolution",
    "3": "Process Compliance",
    "4": "Courtesy",
    "5": "Language Quality",
    "6": "SLA & Response Time",
  },
  "2026-04": {
    "1.1": "Greeting & Closing Standard",
    "1.2": "PDPA & Policy Compliance",
    "1.3": "Process & SLA Compliance",
    "2.1": "Answer Accuracy",
    "2.2": "Answer Completeness",
    "2.3": "Clear Guidance & References",
    "3.1": "Root Cause & Resolution",
    "3.2": "Ownership & Next Steps",
    "4.1": "Message Structure & Readability",
    "4.2": "Conciseness & Language Accuracy",
    "4.3": "Tone & Context Appropriateness",
  },
  "2026-06": {
    "1": "Process Compliance",
    "2": "Answer Accuracy & Verification",
    "3": "Case Handling & Follow-up",
    "4": "Communication Skills",
  },
  "2026-07": {
    "1": "Process Compliance",
    "2": "Answer Accuracy & Verification",
    "3": "Case Handling & Follow-up",
    "4": "Communication Skills",
  },
};

function getSignatureTopicEnglishLabel(
  topic: { code?: unknown; title?: unknown },
  monthKey: string
) {
  const code = normalizeText(topic.code);
  const title = normalizeText(topic.title);
  const mapped = SIGNATURE_TOPIC_ENGLISH_LABELS[monthKey]?.[code];
  if (mapped) return mapped;
  if (/[A-Za-z]/.test(title) && !/[ก-๙]/.test(title)) return title;
  return code ? `Topic ${code}` : "Topic Score";
}

function normalizeKey(value: unknown) {
  return normalizeText(value).toLowerCase();
}

function compactPerson(value: unknown) {
  return normalizeText(value).toLowerCase().replace(/[^a-z0-9ก-๙]/g, "");
}

function isSamePerson(a: unknown, b: unknown) {
  const left = canonicalAgentIdentityKey(a);
  const right = canonicalAgentIdentityKey(b);
  return Boolean(left && right && (left === right || left.includes(right) || right.includes(left)));
}

function currentUserMatchesName(currentUser: CurrentUser, name: unknown) {
  return (
    isSamePerson(currentUser.displayName, name) ||
    isSamePerson(currentUser.agentName, name) ||
    isSamePerson(currentUser.username, name) ||
    isSamePerson(currentUser.email, name)
  );
}

function currentUserHasRole(currentUser: CurrentUser, role: SignRole) {
  const roleText = normalizeText(currentUser.role).toLowerCase();
  const compactRole = compactPerson(currentUser.role);

  if (role === "QA") {
    return (
      roleText === "quality assurance" ||
      roleText === "admin" ||
      compactRole === "qa" ||
      compactRole === "qualityassurance"
    );
  }

  if (role === "Supervisor") {
    return roleText.includes("supervisor") || compactRole.includes("supervisor");
  }

  if (role === "Senior") {
    return (
      roleText === "senior" ||
      roleText.includes("senior") ||
      roleText.includes("team lead") ||
      roleText.includes("teamlead") ||
      roleText.includes("lead") ||
      compactRole.includes("senior") ||
      compactRole.includes("teamlead") ||
      compactRole.includes("lead")
    );
  }

  return true;
}

function parseExcelDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    return new Date(parsed.y, parsed.m - 1, parsed.d, parsed.H || 0, parsed.M || 0, parsed.S || 0);
  }

  const text = normalizeText(value);
  if (!text) return null;

  const thaiDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (thaiDate) {
    const day = Number(thaiDate[1]);
    const month = Number(thaiDate[2]) - 1;
    let year = Number(thaiDate[3]);
    if (year < 100) year += 2500;
    if (year > 2400) year -= 543;
    const hour = Number(thaiDate[4] || 0);
    const minute = Number(thaiDate[5] || 0);
    return new Date(year, month, day, hour, minute, 0);
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatSignatureAuditDate(value: unknown) {
  const date = parseExcelDate(value);
  if (!date) return normalizeText(value) || "-";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

function getSignatureCaseAuditSortTime(item: SignatureCaseDetail) {
  const date = parseExcelDate(item.auditDate);
  return date ? date.getTime() : Number.MAX_SAFE_INTEGER;
}

function sortSignatureCasesByAuditDate(cases: SignatureCaseDetail[]) {
  return cases
    .map((item, index) => ({ item, index, time: getSignatureCaseAuditSortTime(item) }))
    .sort((a, b) => {
      const timeDiff = a.time - b.time;
      if (timeDiff) return timeDiff;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

function sortSignatureDocumentCases(doc: SignatureDocument): SignatureDocument {
  return { ...doc, cases: sortSignatureCasesByAuditDate(doc.cases) };
}

function parseMonthValueToDate(value: unknown): Date | null {
  const directDate = parseExcelDate(value);
  if (directDate) return new Date(directDate.getFullYear(), directDate.getMonth(), 1);

  const text = normalizeText(value);
  if (!text) return null;

  const monthNameMatch = text.match(/(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})/i);
  if (monthNameMatch) {
    const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const monthIndex = monthNames.findIndex((name) => monthNameMatch[1].toLowerCase().startsWith(name));
    return new Date(Number(monthNameMatch[2]), Math.max(monthIndex, 0), 1);
  }

  const yearMonthMatch = text.match(/^(20\d{2})[-/](\d{1,2})$/);
  if (yearMonthMatch) return new Date(Number(yearMonthMatch[1]), Number(yearMonthMatch[2]) - 1, 1);

  const thaiMonthMatch = text.match(/(ม\.ค\.|มกราคม|ก\.พ\.|กุมเธ าพันธ์|มี\.ค\.|มีนาคม|เม\.ย\.|เมษายน|พ\.ค\.|พฤษเธ าคม|มิ\.ย\.|มิถุนายน|ก\.ค\.|กรกฎาคม|ส\.ค\.|สิงหาคม|ก\.ย\.|กันยายน|ต\.ค\.|ตุลาคม|พ\.ย\.|พฤศจิกายน|ธ\.ค\.|ธันวาคม)\s*(\d{2,4})/);
  if (thaiMonthMatch) {
    const map: Record<string, number> = {
      "ม.ค.": 0, "มกราคม": 0,
      "ก.พ.": 1, "กุมเธ าพันธ์": 1,
      "มี.ค.": 2, "มีนาคม": 2,
      "เม.ย.": 3, "เมษายน": 3,
      "พ.ค.": 4, "พฤษเธ าคม": 4,
      "มิ.ย.": 5, "มิถุนายน": 5,
      "ก.ค.": 6, "กรกฎาคม": 6,
      "ส.ค.": 7, "สิงหาคม": 7,
      "ก.ย.": 8, "กันยายน": 8,
      "ต.ค.": 9, "ตุลาคม": 9,
      "พ.ย.": 10, "พฤศจิกายน": 10,
      "ธ.ค.": 11, "ธันวาคม": 11,
    };
    let year = Number(thaiMonthMatch[2]);
    if (year < 100) year += 2500;
    if (year > 2400) year -= 543;
    return new Date(year, map[thaiMonthMatch[1]] ?? 0, 1);
  }

  return null;
}

function getMonthKey(date: Date | null) {
  if (!date) return "unknown";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function getMonthLabel(monthKey: string) {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || "-";
  const date = new Date(`${monthKey}-01T00:00:00`);
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(date);
}

function buildHeaderMap(headerRow: unknown[]) {
  const map = new Map<string, number[]>();
  headerRow.forEach((header, index) => {
    const key = normalizeKey(header);
    if (!key) return;
    const current = map.get(key) || [];
    current.push(index);
    map.set(key, current);
  });

  const get = (row: unknown[], candidates: string[], fallback = "") => {
    for (const name of candidates) {
      const indexes = map.get(normalizeKey(name));
      if (!indexes?.length) continue;
      for (const index of indexes) {
        const value = row[index];
        if (value !== null && value !== undefined && normalizeText(value) !== "") return value;
      }
    }
    return fallback;
  };

  return { get };
}

function getSignatureTopicMasterByMonth(monthKey: string): readonly SignatureTopicMasterItem[] {
  if (monthKey !== "unknown" && monthKey >= SIGNATURE_JUNE_POLICY_START_MONTH_KEY) {
    return SIGNATURE_JUNE_2026_TOPIC_MASTER;
  }

  if (monthKey === "2026-01" || monthKey === "2026-02") {
    return SIGNATURE_JAN_FEB_2026_TOPIC_MASTER;
  }

  return monthKey !== "unknown" && monthKey >= SIGNATURE_NEW_POLICY_START_MONTH_KEY
    ? SIGNATURE_APRIL_2026_TOPIC_MASTER
    : SIGNATURE_LEGACY_TOPIC_MASTER;
}

function extractSignatureTopicsFromRow(
  row: unknown[],
  helper: ReturnType<typeof buildHeaderMap>,
  monthKey: string
): SignatureCaseDetail["topics"] {
  const topicsWithPresence = getSignatureTopicMasterByMonth(monthKey).map((master) => {
    const rawScore = helper.get(
      row,
      [`${master.code} Revised Score`, `${master.code} Score`, `${master.code} Final Score`, master.code],
      SIGNATURE_TOPIC_MISSING
    );
    const hasScore = rawScore !== SIGNATURE_TOPIC_MISSING;
    const score = hasScore && !Number.isNaN(Number(rawScore)) ? Number(rawScore) : 0;
    return {
      hasScore,
      topic: {
        code: master.code,
        title: master.label,
        max: master.max,
        score,
      },
    };
  });

  if (!topicsWithPresence.some((item) => item.hasScore)) return [];
  return topicsWithPresence.map((item) => item.topic);
}

function getMonthKeyFromRow(row: unknown[], helper: ReturnType<typeof buildHeaderMap>) {
  const explicitMonthKey = normalizeText(
    helper.get(row, ["Month Key", "MonthKey", "Month_Key", "Reporting Month Key", "Selected Month Key"], "")
  );
  const monthKeyMatch = explicitMonthKey.match(/(20\d{2})[-/](\d{1,2})/);
  if (monthKeyMatch) return `${monthKeyMatch[1]}-${String(Number(monthKeyMatch[2])).padStart(2, "0")}`;
  const compactMonthKeyMatch = explicitMonthKey.match(/(20\d{2})(\d{2})\d{2}/);
  if (compactMonthKeyMatch) return `${compactMonthKeyMatch[1]}-${compactMonthKeyMatch[2]}`;

  const monthDate =
    parseMonthValueToDate(helper.get(row, ["Month Label", "Month", "Reporting Month", "Selected Month", "Report Month"], "")) ||
    parseMonthValueToDate(helper.get(row, ["Month Start", "Month Start Date", "MonthStart"], "")) ||
    parseMonthValueToDate(helper.get(row, ["Audit Date", "Case Date", "Timestamp", "Date"], ""));

  return getMonthKey(monthDate);
}

function isDashboardReportingMonth(monthKey: string) {
  return /^2026-(0[1-9]|1[0-2])$/.test(monthKey);
}

function isHistoricalPaidPeriod(monthKey: string) {
  return isDashboardReportingMonth(monthKey) && monthKey <= HISTORICAL_PAID_LAST_MONTH;
}

function getSignatureWindow(monthKey: string): SignatureWindow {
  const closeout = finalMonthCloseout(monthKey);
  if (closeout) return closeout;
  const [yearText, monthText] = monthKey.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  return {
    appealCloseAt: new Date(year, monthIndex + 1, 10, 23, 59, 59),
    openAt: new Date(year, monthIndex + 1, 11, 0, 0, 0),
    dueAt: new Date(year, monthIndex + 1, 15, 23, 59, 59),
  };
}

function getTimelineStatus(monthKey: string, now = new Date()) {
  if (isHistoricalPaidPeriod(monthKey)) return "Historical Paid";
  const window = getSignatureWindow(monthKey);
  if (now <= window.appealCloseAt) return "Appeal Period Open";
  if (now >= window.openAt && now <= window.dueAt) return "Signature Open";
  if (now > window.dueAt) return "Signature Deadline Passed";
  return "Waiting Signature Window";
}

function isSigningAllowedByDate(monthKey: string, now = new Date()) {
  if (isHistoricalPaidPeriod(monthKey)) return false;
  const window = getSignatureWindow(monthKey);
  // เปิดให้ลงนามได้หลังปิดรอบ Appeal เป็นต้นไป
  // ถ้าเซ็นหลัง Due Date จะถือเป็น Late Signature และไม่เข้ารอบจ่ายเดือนปัจจุบัน
  return now >= window.openAt;
}

function isSignedWithinCurrentPaymentCycle(signedAt: string, monthKey: string) {
  const signedTime = new Date(signedAt || "").getTime();
  const dueTime = getSignatureWindow(monthKey).dueAt.getTime();
  return !Number.isNaN(signedTime) && signedTime <= dueTime;
}

function isAfterAppealPeriod(monthKey: string, now = new Date()) {
  if (isHistoricalPaidPeriod(monthKey)) return true;
  const window = getSignatureWindow(monthKey);
  return now > window.appealCloseAt;
}

function safeName(value: unknown, fallback = "-") {
  const text = normalizeText(value);
  return text || fallback;
}

function canonicalAgentName(value: unknown) {
  const name = canonicalizeAgentName(safeName(value, ""));
  if (isSamePerson(name, "Arisa Aiemrit")) return "Arisa Aiemrit";
  if (isSamePerson(name, "Anucha Makundin")) return "Anucha Makundin";
  return name;
}

function findAccountForAgent(accounts: UserAccountSnapshot[], agentName: string, targetUsername?: string) {
  return resolveCaseAgentProfile({ targetUsername, agent: agentName }, accounts);
}

function isSuspendedAccount(account?: UserAccountSnapshot | null) {
  const status = normalizeText(account?.status).toLowerCase();
  return status.includes("suspended") || status.includes("resigned") || status.includes("ลาออก");
}

function getAccountSuspensionDate(account?: UserAccountSnapshot | null) {
  const value = normalizeText(
    account?.suspendEffectiveDate || account?.suspendDate || account?.suspend_date
  );
  if (!value) return "";
  const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const slashMatch = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!slashMatch) return "";
  return `${slashMatch[3]}-${slashMatch[2].padStart(2, "0")}-${slashMatch[1].padStart(2, "0")}`;
}

function isEmploymentEndReason(value: unknown) {
  const reason = normalizeText(value).toLowerCase();
  if (!reason) return false;

  return EMPLOYMENT_END_REASON_KEYWORDS.some((keyword) => reason.includes(keyword));
}

function isResignedAccountForAutoWaiver(account?: UserAccountSnapshot | null) {
  if (!isSuspendedAccount(account) || !getAccountSuspensionDate(account)) return false;
  return isEmploymentEndReason(`${account?.status || ""} ${account?.suspendReason || ""}`);
}

function getAutomaticWaiverEffectiveAt(account: UserAccountSnapshot, entries: SignatureEntry[]) {
  const resignationDate = getAccountSuspensionDate(account);
  const resignationTime = new Date(`${resignationDate}T00:00:00+07:00`).getTime();
  const requiredSignedTimes = (["QA", "Supervisor", "Senior"] as SignRole[])
    .map((role) => new Date(getSignedEntry(entries, role)?.signedAt || "").getTime())
    .filter((time) => !Number.isNaN(time));
  const effectiveTime = Math.max(resignationTime, ...requiredSignedTimes);
  return new Date(effectiveTime).toISOString();
}

function isGenericRoleName(value: unknown) {
  const text = normalizeText(value).toLowerCase();
  return !text ||
    text === "-" ||
    text === "supervisor" ||
    text === "senior" ||
    text === "senior / team lead" ||
    text === "senior / lead" ||
    text === "team lead" ||
    text === "quality assurance";
}

function resolveFallbackSignerName(value: unknown, fallback = "Phommarin Thaithom") {
  return isGenericRoleName(value) ? fallback : safeName(value, fallback);
}

function resolveSupervisorName(value: unknown) {
  const compact = compactPerson(value);
  const knownAliases = new Set([
    compactPerson("Phommarin Thaithom"),
    compactPerson("Phommarin Thaithorn"),
    compactPerson("Phrommarin Thaithom"),
    compactPerson(DEFAULT_SUPERVISOR_SIGNER),
  ]);
  if (isGenericRoleName(value) || knownAliases.has(compact)) return DEFAULT_SUPERVISOR_SIGNER;
  return resolveFallbackSignerName(value, DEFAULT_SUPERVISOR_SIGNER);
}

function resolveSeniorNameForAgent(account: UserAccountSnapshot | undefined, value: unknown) {
  const leadName = normalizeText(account?.teamLead || value);
  if (!isGenericRoleName(leadName)) return leadName;
  if (!account || isSuspendedAccount(account)) return DEFAULT_SUPERVISOR_SIGNER;
  return DEFAULT_SUPERVISOR_SIGNER;
}

function readSignatureStore(): Record<string, SignatureEntry[]> {
  try {
    return JSON.parse(window.localStorage.getItem(SIGNATURE_STORAGE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function compactSignatureStore(value: Record<string, SignatureEntry[]>) {
  return Object.fromEntries(
    Object.entries(value).map(([docId, entries]) => [
      docId,
      entries.map(({ signatureDataUrl, ...entry }) => entry),
    ])
  ) as Record<string, SignatureEntry[]>;
}

function writeSignatureStore(value: Record<string, SignatureEntry[]>) {
  try {
    window.localStorage.setItem(SIGNATURE_STORAGE_KEY, JSON.stringify(value));
    return;
  } catch (error) {
    console.warn("Signature local cache exceeded quota; retrying with compact signature metadata.", error);
  }

  try {
    window.localStorage.removeItem(SIGNATURE_STORAGE_KEY);
    window.localStorage.setItem(SIGNATURE_STORAGE_KEY, JSON.stringify(compactSignatureStore(value)));
    return;
  } catch (error) {
    console.warn("Signature compact local cache failed; continuing without local signature cache.", error);
  }

  try {
    window.localStorage.removeItem(SIGNATURE_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup failures so Signature Center can continue rendering.
  }
}

function readConfirmedStore(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(SIGNATURE_CONFIRM_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function writeConfirmedStore(value: Record<string, string>) {
  try {
    window.localStorage.setItem(SIGNATURE_CONFIRM_KEY, JSON.stringify(value));
  } catch (error) {
    console.warn("Signature confirmed local cache failed; continuing with remote storage only.", error);
  }
}

function readSignatureLibraryStore(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(SIGNATURE_LIBRARY_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function writeSignatureLibraryStore(value: Record<string, string>) {
  try {
    window.localStorage.setItem(SIGNATURE_LIBRARY_KEY, JSON.stringify(value));
  } catch (error) {
    console.warn("Saved signature local cache exceeded quota; clearing saved local signature library.", error);
    try {
      window.localStorage.removeItem(SIGNATURE_LIBRARY_KEY);
    } catch {
      // Ignore storage cleanup failures.
    }
  }
}

function createDocumentHash(doc: Omit<SignatureDocument, "documentHash">) {
  return btoa(
    unescape(
      encodeURIComponent(
        [doc.monthKey, doc.agentName, doc.caseCount, doc.averageScore.toFixed(2), doc.grade].join("|")
      )
    )
  ).slice(0, 18);
}

function getEvaluationAgentNameFromAccount(account: UserAccountSnapshot) {
  return canonicalAgentName(account.agentName || account.displayName || account.username);
}

function isEvaluationAccount(account: UserAccountSnapshot) {
  const name = getEvaluationAgentNameFromAccount(account);
  if (!name) return false;
  const role = normalizeText(account.role).toLowerCase();
  if (role.includes("quality assurance") || role === "qa") return false;
  if (role.includes("supervisor")) return false;
  if (role.includes("senior") || role.includes("team lead")) return false;
  return true;
}

function createZeroCaseDocument(monthKey: string, account: UserAccountSnapshot): SignatureDocument {
  const agentName = getEvaluationAgentNameFromAccount(account);
  const base = {
    id: `${monthKey}::${agentName}`,
    monthKey,
    monthLabel: getMonthLabel(monthKey),
    agentName,
    seniorName: resolveSeniorNameForAgent(account, account.teamLead || ""),
    supervisorName: resolveSupervisorName(""),
    qaName: getQaSignerNameByMonth(monthKey),
    teamName: safeName(account.teamName, "-"),
    caseCount: 0,
    averageScore: 0,
    grade: scoreToGrade(0, monthKey),
    eligibleByScore: false,
    cases: [],
  };
  return { ...base, documentHash: createDocumentHash(base) };
}

function isSignatureAppealTopicChanged(topic: AppealIssueTagFields & {
  score?: number;
  revisedScore?: number | string;
  revisedComment?: string;
}) {
  const revisedScore =
    topic.revisedScore !== null &&
    topic.revisedScore !== "" &&
    !Number.isNaN(Number(topic.revisedScore))
      ? Number(topic.revisedScore)
      : undefined;
  const originalScore = Number(topic.score ?? 0);
  return (
    (revisedScore !== undefined && Math.abs(revisedScore - originalScore) > 0.0001) ||
    String(topic.revisedComment || "").trim() !== "" || appealIssueTagsChanged(topic)
  );
}

function buildSignatureApprovedAppealMap(logs: UsageLogEvent[]) {
  const map = new Map<string, SignatureApprovedAppeal>();
  buildAppealRequests(logs)
    .filter((item) => ["Approved", "Partially Approved", "Rejected"].includes(item.status))
    .sort(
      (a, b) =>
        new Date(a.reviewedAt || a.submittedAt || "").getTime() -
        new Date(b.reviewedAt || b.submittedAt || "").getTime()
    )
    .forEach((request) => {
      const caseId = normalizeText(request.caseId);
      if (!caseId) return;
      const previousScore = Number(request.finalScore || 0);
      let scoreDelta = 0;
      const revisedTopics = request.topics
        .map((topic) => {
          const decision = getAppealTopicDecision(topic, request.status);
          if (decision !== "Approved" && !(decision === "Rejected" && topic.originalScore !== undefined)) return null;
          const originalScore = Number(topic.originalScore ?? topic.score ?? 0);
          const revisedScore =
            decision === "Approved" &&
            topic.revisedScore !== undefined &&
            topic.revisedScore !== null &&
            topic.revisedScore !== "" &&
            !Number.isNaN(Number(topic.revisedScore))
              ? Number(topic.revisedScore)
              : Number(topic.score ?? 0);
          if (!isSignatureAppealTopicChanged({ ...topic, score: originalScore, revisedScore, revisedComment: decision === "Approved" ? topic.revisedComment : topic.retainedComment })) return null;
          const max = Number(topic.max || 0);
          if (!Number.isFinite(originalScore) || !Number.isFinite(revisedScore) || !Number.isFinite(max) || max <= 0) return null;
          scoreDelta += revisedScore - originalScore;
          return {
            code: normalizeText(topic.code),
            title: normalizeText((topic as any).title || topic.label),
            max,
            score: revisedScore,
            ...(appealTopicIssueTags(topic, request.status) !== undefined ? { issueTags: appealTopicIssueTags(topic, request.status) } : {}),
          };
        })
        .filter(Boolean) as SignatureCaseDetail["topics"];
      const approvedAppeal = {
        caseId,
        previousScore,
        finalScore: Number((previousScore + scoreDelta).toFixed(2)),
        reviewedAt: request.reviewedAt || request.submittedAt || "",
        topics: revisedTopics,
      };
      map.set(caseId, approvedAppeal);
      const monthKey = getMonthKey(parseExcelDate(request.auditDate) || new Date(request.submittedAt || request.reviewedAt || ""));
      if (/^20\d{2}-\d{2}$/.test(monthKey)) {
        map.set(`${caseId}::${monthKey}`, approvedAppeal);
      }
    });
  return map;
}

function applySignatureAppealTopics(
  topics: SignatureCaseDetail["topics"],
  appeal?: SignatureApprovedAppeal
): SignatureCaseDetail["topics"] {
  const revisedTopics = appeal?.topics || [];
  if (!revisedTopics.length) return topics || [];

  const revisedByCode = new Map(revisedTopics.map((topic) => [normalizeText(topic.code), topic]));
  if (!topics?.length) return revisedTopics;

  return topics.map((topic) => {
    const revised = revisedByCode.get(normalizeText(topic.code));
    return revised
      ? {
          ...topic,
          title: revised.title || topic.title,
          max: Number(revised.max || topic.max || 0),
          score: Number(revised.score || 0),
          ...(Array.isArray(revised.issueTags) ? { issueTags: revised.issueTags } : {}),
        }
      : topic;
  });
}

function getLastSignatureHeaderValue(
  headerRow: unknown[],
  row: unknown[],
  headerName: string,
  fallback: unknown = ""
) {
  const target = normalizeKey(headerName);
  for (let index = headerRow.length - 1; index >= 0; index -= 1) {
    if (normalizeKey(headerRow[index]) !== target) continue;
    const value = row[index];
    if (value !== null && value !== undefined && normalizeText(value) !== "") return value;
  }
  return fallback;
}

function buildSignatureRawAppealMap(rows: unknown[][]) {
  const headerIndex = rows.findIndex((row) => row.map((item) => normalizeKey(item)).includes("case id"));
  const map = new Map<string, SignatureApprovedAppeal>();
  if (headerIndex < 0) return map;

  const headerRow = rows[headerIndex] || [];
  const helper = buildHeaderMap(headerRow);

  rows.slice(headerIndex + 1).forEach((row) => {
    const caseId = safeName(helper.get(row, ["Case ID", "CaseId", "Case"], ""), "");
    if (!caseId) return;

    const monthKey = getMonthKeyFromRow(row, helper);
    const rawFinalScore = Number(getLastSignatureHeaderValue(headerRow, row, "Final Score", ""));
    if (!Number.isFinite(rawFinalScore)) return;

    const rawPreviousScore = Number(helper.get(row, ["Previous Score", "Original Score"], rawFinalScore));
    const item: SignatureApprovedAppeal = {
      caseId,
      previousScore: Number.isFinite(rawPreviousScore) ? rawPreviousScore : rawFinalScore,
      finalScore: Number(rawFinalScore.toFixed(2)),
      reviewedAt: normalizeText(helper.get(row, ["Reviewed At", "Review Date", "Audit Date", "Timestamp"], "")),
    };

    map.set(caseId, item);
    if (/^20\d{2}-\d{2}$/.test(monthKey)) {
      map.set(`${caseId}::${monthKey}`, item);
    }
  });

  return map;
}

async function fetchSignatureRawAppealMap() {
  const appealFiles = [
    "/Appleal ROWDATA.xlsx",
    "/Appeal ROWDATA.xlsx",
    "/Appeal_ROWDATA.xlsx",
  ];

  for (const fileName of appealFiles) {
    try {
      const response = await fetch(fileName, { cache: "no-store" });
      if (!response.ok) continue;
      const buffer = await response.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
      const sheet = workbook.Sheets["Appeal_Data"] || workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null, raw: true });
      const map = buildSignatureRawAppealMap(rows);
      if (map.size) return map;
    } catch (error) {
      console.warn(`Signature raw appeal file skipped: ${fileName}`, error);
    }
  }

  return new Map<string, SignatureApprovedAppeal>();
}


function buildDocuments(
  rows: unknown[][],
  accounts: UserAccountSnapshot[],
  approvedAppealMap: Map<string, SignatureApprovedAppeal> = new Map()
) {
  const headerIndex = rows.findIndex((row) => {
    const keys = row.map((item) => normalizeKey(item));
    return keys.includes("agent name") && (keys.includes("case id") || keys.includes("final score"));
  });
  if (headerIndex < 0) return [];

  const helper = buildHeaderMap(rows[headerIndex] || []);
  const grouped = new Map<string, {
    monthKey: string;
    agentName: string;
    seniorName: string;
    supervisorName: string;
    qaName: string;
    teamName: string;
    scores: number[];
    cases: SignatureCaseDetail[];
    caseIds: Set<string>;
  }>();

  rows.slice(headerIndex + 1).forEach((row) => {
    const agentName = canonicalAgentName(helper.get(row, ["Agent Name", "Agent", "Employee Name", "User"], ""));
    if (!agentName || agentName === "-") return;

    const monthKey = getMonthKeyFromRow(row, helper);
    if (!isDashboardReportingMonth(monthKey)) return;

    const account = findAccountForAgent(accounts, agentName);
    const caseId = safeName(helper.get(row, ["Case ID", "CaseId", "Case"], ""));
    const auditDate = parseExcelDate(helper.get(row, ["Audit Date", "Case Date", "Timestamp", "Date"], ""));
    const rawFinalScore = Number(helper.get(row, ["Final Score", "Total Score", "QA Score", "Score"], ""));
    const approvedAppeal = approvedAppealMap.get(`${caseId}::${monthKey}`) || approvedAppealMap.get(caseId);
    const appealScore = approvedAppeal?.finalScore;
    const finalScore = Number.isFinite(Number(appealScore)) ? Number(appealScore) : rawFinalScore;
    const score = Number.isFinite(finalScore) ? finalScore : 0;
    const topics = applySignatureAppealTopics(extractSignatureTopicsFromRow(row, helper, monthKey), approvedAppeal);

    const seniorName = resolveSeniorNameForAgent(account, helper.get(row, ["Senior", "Team Lead", "Team Leader", "Leader"], ""));
    const supervisorName = resolveSupervisorName(helper.get(row, ["Supervisor", "Sup"], ""));
    const qaName = safeName(helper.get(row, ["QA", "QA Name", "Auditor", "Evaluator", "Audit By"], ""), "Quality Assurance");
    const teamName = safeName(account?.teamName || helper.get(row, ["Team", "Team Name"], ""), "-");
    const inquiry = safeName(helper.get(row, ["Customer Inquiry", "Intent", "Inquiry", "หัวข้อ"], ""), "-");
    const comment = safeName(helper.get(row, ["Final Comment", "Comment", "QA Comment", "Case Description"], ""), "-");

    const key = `${monthKey}::${agentName}`;
    const current = grouped.get(key) || {
      monthKey,
      agentName,
      seniorName,
      supervisorName,
      qaName,
      teamName,
      scores: [],
      cases: [],
      caseIds: new Set<string>(),
    };

    current.seniorName = isGenericRoleName(current.seniorName) ? seniorName : current.seniorName;
    current.supervisorName = isGenericRoleName(current.supervisorName) ? supervisorName : current.supervisorName;
    current.qaName = current.qaName === "Quality Assurance" ? qaName : current.qaName;
    current.teamName = current.teamName === "-" ? teamName : current.teamName;

    if (caseId && caseId !== "-" && !current.caseIds.has(caseId)) {
      current.caseIds.add(caseId);
      if (Number.isFinite(finalScore)) current.scores.push(score);
      current.cases.push({
        caseId,
        auditDate: auditDate ? auditDate.toLocaleDateString("th-TH") : "-",
        inquiry,
        finalScore: score,
        grade: scoreToGrade(score, monthKey),
        comment,
        topics,
      });
    } else if ((!caseId || caseId === "-") && Number.isFinite(finalScore)) {
      current.scores.push(score);
    }

    grouped.set(key, current);
  });

  return Array.from(grouped.values())
    .map((item): SignatureDocument => {
      const averageScore = item.scores.length
        ? item.scores.reduce((sum, score) => sum + score, 0) / item.scores.length
        : 0;
      const caseCount = item.caseIds.size || item.scores.length;
      const base = {
        id: `${item.monthKey}::${item.agentName}`,
        monthKey: item.monthKey,
        monthLabel: getMonthLabel(item.monthKey),
        agentName: item.agentName,
        seniorName: item.seniorName,
        supervisorName: item.supervisorName,
        qaName: item.qaName,
        teamName: item.teamName,
        caseCount,
        averageScore,
        grade: scoreToGrade(averageScore, item.monthKey),
        eligibleByScore: caseCount >= CASE_TARGET && averageScore >= 80,
        cases: sortSignatureCasesByAuditDate(item.cases),
      };
      return { ...base, documentHash: createDocumentHash(base) };
    })
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey) || a.agentName.localeCompare(b.agentName));
}

function buildDocumentsFromStoredEvaluations(
  records: StoredEvaluation[],
  accounts: UserAccountSnapshot[],
  approvedAppealMap: Map<string, SignatureApprovedAppeal> = new Map()
) {
  const grouped = new Map<string, {
    monthKey: string;
    agentName: string;
    seniorName: string;
    supervisorName: string;
    qaName: string;
    teamName: string;
    scores: number[];
    cases: SignatureCaseDetail[];
    caseIds: Set<string>;
  }>();

  excludeTestEvaluations(records).forEach((record) => {
    const rawPreview = record.rawDataPreview || {};
    const agentName = canonicalAgentName(record.agentName || record.targetDisplayName || rawPreview["Agent Name"]);
    if (!agentName || agentName === "-") return;

    const auditDate = parseExcelDate(
      record.auditDate ||
        rawPreview["Audit Date"] ||
        rawPreview["Case Date"] ||
        record.auditTimestamp ||
        record.submittedAt
    );
    const monthKey = getMonthKey(auditDate);
    if (!isDashboardReportingMonth(monthKey)) return;

    const caseId = safeName(record.caseId || rawPreview["Case ID"], "");
    const rawFinalScore = Number(record.finalScore || rawPreview["Final Score"] || 0);
    const approvedAppeal = approvedAppealMap.get(`${caseId}::${monthKey}`) || approvedAppealMap.get(caseId);
    const appealScore = approvedAppeal?.finalScore;
    const finalScore = Number.isFinite(Number(appealScore)) ? Number(appealScore) : rawFinalScore;
    if (!Number.isFinite(finalScore)) return;

    const account = findAccountForAgent(accounts, agentName);
    const seniorName = resolveSeniorNameForAgent(account, rawPreview["Senior"] || rawPreview["Team Lead"] || rawPreview["Team Leader"]);
    const supervisorName = resolveSupervisorName(rawPreview["Supervisor"] || rawPreview["Sup"]);
    const qaName = safeName(
      record.evaluatorName || rawPreview["QA"] || rawPreview["QA Name"] || rawPreview["Auditor"] || rawPreview["Evaluator"],
      getQaSignerNameByMonth(monthKey)
    );
    const teamName = safeName(account?.teamName || rawPreview["Team"] || rawPreview["Team Name"], "-");
    const inquiry = safeName(record.inquiry || rawPreview["Customer Inquiry"] || rawPreview["Inquiry"] || rawPreview["หัวข้อ"], "-");
    const comment = safeName(record.caseDescription || rawPreview["Final Comment"] || rawPreview["Comment"] || rawPreview["QA Comment"], "-");

    const key = `${monthKey}::${agentName}`;
    const current = grouped.get(key) || {
      monthKey,
      agentName,
      seniorName,
      supervisorName,
      qaName,
      teamName,
      scores: [],
      cases: [],
      caseIds: new Set<string>(),
    };

    current.seniorName = isGenericRoleName(current.seniorName) ? seniorName : current.seniorName;
    current.supervisorName = isGenericRoleName(current.supervisorName) ? supervisorName : current.supervisorName;
    current.qaName = current.qaName === "Quality Assurance" ? qaName : current.qaName;
    current.teamName = current.teamName === "-" ? teamName : current.teamName;

    if (caseId && !current.caseIds.has(caseId)) {
      current.caseIds.add(caseId);
      current.scores.push(finalScore);
      current.cases.push({
        caseId,
        auditDate: auditDate ? auditDate.toLocaleDateString("th-TH") : "-",
        inquiry,
        finalScore,
        grade: scoreToGrade(finalScore, monthKey),
        comment,
        topics: applySignatureAppealTopics(record.topics || [], approvedAppeal),
      });
    }

    grouped.set(key, current);
  });

  return Array.from(grouped.values())
    .map((item): SignatureDocument => {
      const averageScore = item.scores.length
        ? item.scores.reduce((sum, score) => sum + score, 0) / item.scores.length
        : 0;
      const caseCount = item.caseIds.size || item.scores.length;
      const base = {
        id: `${item.monthKey}::${item.agentName}`,
        monthKey: item.monthKey,
        monthLabel: getMonthLabel(item.monthKey),
        agentName: item.agentName,
        seniorName: item.seniorName,
        supervisorName: item.supervisorName,
        qaName: item.qaName,
        teamName: item.teamName,
        caseCount,
        averageScore,
        grade: scoreToGrade(averageScore, item.monthKey),
        eligibleByScore: caseCount >= CASE_TARGET && averageScore >= 80,
        cases: sortSignatureCasesByAuditDate(item.cases),
      };
      return { ...base, documentHash: createDocumentHash(base) };
    })
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey) || a.agentName.localeCompare(b.agentName, "th"));
}

// signature-canonical-report-source: use the Dashboard's complete case snapshot.
export async function loadCanonicalSignatureDocuments(accounts: UserAccountSnapshot[] = []) {
  // Bulk PDF generation can call this loader without App's effective User directory.
  // Read the same persistent User source as User Management; never infer an account
  // from a first-name substring or from historical case team labels.
  let directory = accounts;
  if (!directory.length && typeof window !== "undefined") {
    try {
      const { fetchStoredUserProfiles } = await import("./userRoleStore");
      directory = await fetchStoredUserProfiles();
    } catch (error) {
      console.warn("Signature User directory unavailable; current assignments cannot be verified", error);
    }
  }
  const { cases: sourceCases } = await loadCanonicalReportData();
  const documents = new Map<string, SignatureDocument>();
  const realSourceCases = excludeTestEvaluations(sourceCases);
  // December reporting: use exact linked accounts first. Known reporting aliases
  // join unlinked historical rows only when they resolve to one observed account.
  // Never resolve a conflicting explicit targetUsername by guessing a name.
  const decemberAccountsByName = new Map<string, Map<string, UserAccountSnapshot>>();
  const decemberSeniorEvidence = new Map<string, Set<string>>();
  const decemberTeamEvidence = new Map<string, Set<string>>();
  const exactCaseAccount = (item: typeof realSourceCases[number]) =>
    findAccountForAgent(directory, canonicalAgentName(item.sourceAgentName || item.agent), item.targetUsername) ||
    (!item.targetUsername ? findAccountForAgent(directory, canonicalAgentName(item.agent)) : undefined);
  for (const item of realSourceCases) {
    if (item.monthKey !== "2026-12") continue;
    const account = exactCaseAccount(item);
    if (!account) continue;
    const key = account.username.trim().toLowerCase();
    for (const name of [item.sourceAgentName, item.agent, account.displayName, account.agentName]) {
      const alias = performanceAgentKey(name);
      if (!alias) continue;
      const matches = decemberAccountsByName.get(alias) || new Map<string, UserAccountSnapshot>();
      matches.set(key, account);
      decemberAccountsByName.set(alias, matches);
    }
  }
  const resolveDecemberAccount = (item: typeof realSourceCases[number]) => {
    const exact = exactCaseAccount(item);
    if (exact || item.targetUsername) return exact;
    const alias = performanceAgentKey(item.sourceAgentName || item.agent);
    const matches = decemberAccountsByName.get(alias);
    return matches?.size === 1 ? Array.from(matches.values())[0] : undefined;
  };
  const recordEvidence = (map: Map<string, Set<string>>, identityKey: string, value: unknown) => {
    if (isGenericRoleName(value)) return;
    const name = safeName(value, "");
    const values = map.get(identityKey) || new Set<string>();
    if (![...values].some(existing => canonicalAgentIdentityKey(existing) === canonicalAgentIdentityKey(name))) values.add(name);
    map.set(identityKey, values);
  };
  realSourceCases.forEach(item => {
    const sourceName = canonicalAgentName(item.sourceAgentName || item.agent);
    const monthKey = item.monthKey;
    if (!sourceName || !isDashboardReportingMonth(monthKey)) return;
    const december = monthKey === "2026-12";
    const account = december ? resolveDecemberAccount(item) : findAccountForAgent(directory, sourceName, item.targetUsername);
    const agentName = december ? performanceDisplayName(sourceName, account) : sourceName;
    const id = `${monthKey}::${agentName}`;
    const accountKey = String(account?.username || item.targetUsername || "").trim().toLowerCase();
    const identityKey = december && accountKey
      ? `${monthKey}::account:${accountKey}`
      : `${monthKey}::${canonicalAgentIdentityKey(agentName)}`;
    if (december) {
      recordEvidence(decemberSeniorEvidence, identityKey, item.seniorName);
      recordEvidence(decemberTeamEvidence, identityKey, item.teamName);
    }
    let document = documents.get(identityKey);
    if (!document) {
      const assignment = account ? resolveCaseAgentTeam({ targetUsername: account.username }, directory) : null;
      const currentAssignment = monthKey >= "2026-11";
      const senior = currentAssignment
        ? safeName(assignment?.teamLead, "-")
        : resolveSeniorNameForAgent(account, item.seniorName || "");
      document = {
        id, monthKey, monthLabel: getMonthLabel(monthKey), agentName,
        ...(account ? { agentId: account.username, agentRole: account.role } : {}),
        seniorName: assignedMonthlySenior(monthKey, agentName, senior),
        supervisorName: resolveSupervisorName(item.supervisorName || ""),
        qaName: safeName(item.evaluatorName, getQaSignerNameByMonth(monthKey)),
        teamName: currentAssignment ? safeName(assignment?.teamName, "-") : safeName(account?.teamName || item.teamName, "-"),
        cases: [], caseCount: 0, averageScore: 0, grade: "F",
        eligibleByScore: false, documentHash: "",
      };
      documents.set(identityKey, document);
    }
    document.cases.push({
      caseId: item.caseId, auditDate: item.auditDate,
      inquiry: item.inquiryTh || item.inquiryEn || "-",
      finalScore: item.finalScore, grade: item.grade,
      comment: item.signatureComment || item.caseDescription || "-",
      topics: item.topics.map(topic => ({
        code: topic.code, title: topic.label, max: topic.max,
        score: topic.score, issueTags: topic.issueTags,
      })),
    });
  });
  const historicalId = `2026-03::${canonicalAgentIdentityKey("Anucha Makundin")}`;
  if (!documents.has(historicalId)) {
    const account = findAccountForAgent(accounts, "Anucha Makundin");
    documents.set(historicalId, createZeroCaseDocument("2026-03", account || {
      username: "anucha", displayName: "Anucha Makundin", agentName: "Anucha Makundin",
      role: "Admin Live Chat", teamName: "-", teamLead: "", status: "Historical",
    }));
  }
  // Resolve a missing December assignment from consistent named case evidence
  // across the entire month's rows, not just whichever case arrived first.
  const decemberDocumentIds = new Set<string>();
  for (const [identityKey, document] of documents) {
    if (document.monthKey !== "2026-12") continue;
    if (decemberDocumentIds.has(document.id)) throw new Error("พบชื่อเอกสาร QA ธันวาคมซ้ำกับบัญชีอื่น: " + document.agentName + " กรุณาตรวจสอบ User Directory");
    decemberDocumentIds.add(document.id);
    const seniorEvidence = [...(decemberSeniorEvidence.get(identityKey) || [])];
    const teamEvidence = [...(decemberTeamEvidence.get(identityKey) || [])];
    if (isGenericRoleName(document.seniorName) && seniorEvidence.length === 1) {
      const lead = findAccountForAgent(directory, seniorEvidence[0]);
      document.seniorName = lead ? performanceDisplayName(seniorEvidence[0], lead) : seniorEvidence[0];
    }
    if (isGenericRoleName(document.teamName) && teamEvidence.length === 1) document.teamName = teamEvidence[0];
    if (isGenericRoleName(document.seniorName) && !isGenericRoleName(document.teamName)) {
      const matchingLeads = new Set(directory.filter(profile =>
        canonicalAgentIdentityKey(profile.teamName) === canonicalAgentIdentityKey(document.teamName))
        .map(profile => resolveCaseAgentTeam({ targetUsername: profile.username }, directory).teamLead)
        .filter(name => !isGenericRoleName(name)));
      if (matchingLeads.size === 1) document.seniorName = [...matchingLeads][0];
    }
  }
  return Array.from(documents.values()).map(document => {
    const uniqueCases = document.monthKey === "2026-12"
      ? [...new Map(document.cases.map(item => [item.caseId.trim().toUpperCase(), item])).values()]
      : document.cases;
    const cases = sortSignatureCasesByAuditDate(uniqueCases);
    const caseCount = cases.length;
    const averageScore = caseCount ? cases.reduce((sum, item) => sum + item.finalScore, 0) / caseCount : 0;
    const result = { ...document, cases, caseCount, averageScore,
      grade: scoreToGrade(averageScore, document.monthKey),
      eligibleByScore: caseCount >= CASE_TARGET && averageScore >= 80 };
    return { ...result, documentHash: createDocumentHash(result) };
  }).sort((a, b) => b.monthKey.localeCompare(a.monthKey) || a.agentName.localeCompare(b.agentName, "th"));
}

function mergeSignatureDocuments(existing: SignatureDocument, incoming: SignatureDocument): SignatureDocument {
  const caseMap = new Map<string, SignatureCaseDetail>();
  existing.cases.forEach((item) => caseMap.set(item.caseId, item));
  incoming.cases.forEach((item) => {
    const previous = caseMap.get(item.caseId);
    if (previous?.topics?.length && (!item.topics?.length || previous.topics.length > item.topics.length)) {
      caseMap.set(item.caseId, { ...item, topics: previous.topics });
      return;
    }
    caseMap.set(item.caseId, item);
  });
  const cases = sortSignatureCasesByAuditDate(Array.from(caseMap.values()));
  const caseCount = cases.length || Math.max(existing.caseCount, incoming.caseCount);
  const averageScore = cases.length
    ? cases.reduce((sum, item) => sum + Number(item.finalScore || 0), 0) / cases.length
    : (() => {
        const existingCases = Math.max(Number(existing.caseCount) || 0, 0);
        const incomingCases = Math.max(Number(incoming.caseCount) || 0, 0);
        const totalCases = existingCases + incomingCases;
        if (!totalCases) return 0;
        return ((Number(existing.averageScore) || 0) * existingCases + (Number(incoming.averageScore) || 0) * incomingCases) / totalCases;
      })();
  const monthKey = incoming.monthKey || existing.monthKey;
  const base = {
    ...existing,
    ...incoming,
    id: incoming.id || existing.id,
    monthKey,
    monthLabel: getMonthLabel(monthKey),
    caseCount,
    averageScore,
    grade: scoreToGrade(averageScore, monthKey),
    eligibleByScore: caseCount >= CASE_TARGET && averageScore >= 80,
    cases,
  };
  return { ...base, documentHash: createDocumentHash(base) };
}

function getQaSignerNameByMonth(monthKey: string, fallback = "Quality Assurance") {
  if (monthKey >= "2026-03") return "Songpon Phothong";
  if (monthKey === "2026-01" || monthKey === "2026-02") return "Phommarin Thaithom";
  return fallback || "Quality Assurance";
}

function getRoleSigner(doc: SignatureDocument, role: SignRole) {
  if (role === "QA") return getQaSignerNameByMonth(doc.monthKey, doc.qaName);
  if (role === "Supervisor") return resolveSupervisorName(doc.supervisorName);
  if (role === "Senior") return assignedMonthlySenior(doc.monthKey, doc.agentName, doc.monthKey >= "2026-11" ? safeName(doc.seniorName, "-") : resolveFallbackSignerName(doc.seniorName, DEFAULT_SUPERVISOR_SIGNER));
  return doc.agentName;
}

function getSignedEntry(entries: SignatureEntry[], role: SignRole) {
  return entries.find((entry) => entry.role === role && entry.status === "Signed");
}

function getWaivedEntry(entries: SignatureEntry[], role: SignRole) {
  return entries.find((entry) => entry.role === role && entry.status === "Waived");
}

function getCompletedEntry(entries: SignatureEntry[], role: SignRole) {
  return getSignedEntry(entries, role) || getWaivedEntry(entries, role);
}

function getDeadlineResetEntry(entries: SignatureEntry[], role: SignRole) {
  return entries.find((entry) => entry.role === role && entry.status === "Pending" && entry.note === SIGNATURE_DEADLINE_RESET_NOTE);
}

function getDeadlineResetExpiresAt(entry?: SignatureEntry) {
  const resetTime = new Date(entry?.resetAt || "").getTime();
  if (Number.isNaN(resetTime)) return null;
  return new Date(resetTime + SIGNATURE_RESET_WINDOW_MS);
}

function isDeadlineResetActive(entry?: SignatureEntry, now = new Date()) {
  const expiresAt = getDeadlineResetExpiresAt(entry);
  return Boolean(expiresAt && now.getTime() <= expiresAt.getTime());
}

function getActiveDeadlineResetEntry(entries: SignatureEntry[], role: SignRole, now = new Date()) {
  const entry = getDeadlineResetEntry(entries, role);
  return isDeadlineResetActive(entry, now) ? entry : undefined;
}

function getPendingRoles(entries: SignatureEntry[]) {
  return SIGNATURE_FLOW.filter((role) => !getCompletedEntry(entries, role));
}


function getPendingRoleText(_doc: SignatureDocument, entries: SignatureEntry[]) {
  const pendingRoles = getPendingRoles(entries);
  return pendingRoles.length
    ? pendingRoles.map(roleThaiLabel).join(", ")
    : "All Signatures Completed";
}

function roleThaiLabel(role: SignRole) {
  if (role === "QA") return "QA ผู้ตรวจสอบ";
  if (role === "Supervisor") return "Supervisor";
  if (role === "Senior") return "Senior / Team Lead";
  return "Agent ผู้ถูกประเมิน";
}

function canSignIdentity(currentUser: CurrentUser, doc: SignatureDocument, role: SignRole) {
  const signerName = getRoleSigner(doc, role);

  if (role === "Agent") {
    return currentUserMatchesName(currentUser, doc.agentName);
  }

  if (role === "QA" && compactPerson(signerName) === compactPerson("Quality Assurance")) {
    return currentUserHasRole(currentUser, role);
  }

  const isAssignedSigner = currentUserMatchesName(currentUser, signerName);
  if (isAssignedSigner) return true;

  return currentUserHasRole(currentUser, role) && currentUserMatchesName(currentUser, signerName);
}

function autoHistoricalEntries(doc: SignatureDocument): SignatureEntry[] {
  if (!isHistoricalPaidPeriod(doc.monthKey)) return [];
  const window = getSignatureWindow(doc.monthKey);
  const paidAt = window.dueAt.toISOString();
  return SIGNATURE_FLOW.map((role) => ({
    role,
    signerName: getRoleSigner(doc, role),
    status: "Signed",
    signedBy: "System Historical Paid",
    signedAt: paidAt,
    note: "Historical paid period Jan-Apr 2026",
  }));
}

function effectiveEntriesForDoc(doc: SignatureDocument, signatures: Record<string, SignatureEntry[]>) {
  if (isHistoricalPaidPeriod(doc.monthKey)) {
    const storedEntries = signatures[doc.id] || [];
    return autoHistoricalEntries(doc).map((entry) => {
      const stored = storedEntries.find((item) => item.role === entry.role);
      return stored?.signatureDataUrl
        ? {
            ...entry,
            signatureDataUrl: stored.signatureDataUrl,
            signedBy: stored.signedBy || entry.signedBy,
            signedAt: stored.signedAt || entry.signedAt,
            signerName: stored.signerName || entry.signerName,
          }
        : entry;
    });
  }
  return signatures[doc.id] || [];
}

function canViewDocument(currentUser: CurrentUser, doc: SignatureDocument, entries: SignatureEntry[]) {
  const pendingRoles = getPendingRoles(entries);
  if (!pendingRoles.length) return false;
  if (!isAfterAppealPeriod(doc.monthKey)) return false;

  return pendingRoles.some((role) => canSignIdentity(currentUser, doc, role));
}

function canMonitorDocument(currentUser: CurrentUser, doc: SignatureDocument) {
  if (currentUser.role === "Quality Assurance" || currentUser.role === "Admin") return true;
  if (currentUser.role === "Supervisor") return canSignIdentity(currentUser, doc, "Supervisor");
  if (currentUser.role === "Senior") return canSignIdentity(currentUser, doc, "Senior");
  return canSignIdentity(currentUser, doc, "Agent");
}

function canExportMonthlyPayment(currentUser: CurrentUser) {
  return currentUser.role === "Quality Assurance" || currentUser.role === "Supervisor";
}

function canExportMonthlyPaymentDocument(currentUser: CurrentUser, doc: SignatureDocument) {
  return canExportMonthlyPayment(currentUser) && canMonitorDocument(currentUser, doc);
}

function statusForRole(entries: SignatureEntry[], role: SignRole, monthKey: string, now = new Date()): SignatureStepStatus {
  if (getWaivedEntry(entries, role)) return "Waived";
  if (getSignedEntry(entries, role)) return "Signed";
  if (isHistoricalPaidPeriod(monthKey)) return "Signed";
  const timeline = getTimelineStatus(monthKey, now);
  if (timeline === "Appeal Period Open" || timeline === "Waiting Signature Window") return "Locked";
  if (timeline === "Signature Deadline Passed" && getActiveDeadlineResetEntry(entries, role, now)) return "Pending";
  if (timeline === "Signature Deadline Passed") return "Expired";
  return "Pending";
}

function canSignRoleByDate(monthKey: string, entries: SignatureEntry[], role: SignRole, now = new Date()) {
  if (!isSigningAllowedByDate(monthKey, now)) return false;
  if (getTimelineStatus(monthKey, now) === "Signature Deadline Passed") {
    return Boolean(getActiveDeadlineResetEntry(entries, role, now));
  }
  return true;
}

function formatDateTime(value: string) {
  return formatPdfDateTime(value);
}

function formatDateOnly(value: Date | string | null | undefined) {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function getSignatureDueDate(monthKey: string) {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return null;
  return getSignatureWindow(monthKey).dueAt;
}

function getSignatureCreatedDate(doc: SignatureDocument) {
  const caseDates = doc.cases
    .map((item) => parseExcelDate(item.auditDate))
    .filter((date): date is Date => Boolean(date));
  if (caseDates.length) return new Date(Math.max(...caseDates.map((date) => date.getTime())));
  if (/^\d{4}-\d{2}$/.test(doc.monthKey)) return new Date(`${doc.monthKey}-01T00:00:00`);
  return null;
}

function getDocumentPrimaryCaseId(doc: SignatureDocument) {
  return doc.documentHash || doc.cases[0]?.caseId || doc.id;
}

function getDocumentAuditSortTime(doc: SignatureDocument) {
  const caseTimes = doc.cases
    .map((item) => parseExcelDate(item.auditDate)?.getTime() || 0)
    .filter((time) => time > 0);
  if (caseTimes.length) return Math.max(...caseTimes);
  return getSignatureCreatedDate(doc)?.getTime() || 0;
}

function getMonthlyDocumentRef(doc: SignatureDocument, allDocuments: SignatureDocument[]) {
  const monthMatch = doc.monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!monthMatch) return doc.documentHash || doc.id;

  const [, year, month] = monthMatch;
  const sortedDocuments = allDocuments
    .slice()
    .sort((a, b) => {
      const monthDiff = a.monthKey.localeCompare(b.monthKey);
      if (monthDiff !== 0) return monthDiff;
      const auditDiff = getDocumentAuditSortTime(a) - getDocumentAuditSortTime(b);
      if (auditDiff !== 0) return auditDiff;
      const nameDiff = a.agentName.localeCompare(b.agentName, "th");
      if (nameDiff !== 0) return nameDiff;
      return a.id.localeCompare(b.id);
    });

  const index = sortedDocuments.findIndex((item) => item.id === doc.id);
  const sequence = String(Math.max(0, index) + 1).padStart(5, "0");
  return `${month}${year}${sequence}`;
}

async function normalizeSignatureDataUrl(dataUrl: string) {
  if (!dataUrl || typeof window === "undefined") return dataUrl;

  return new Promise<string>((resolve) => {
    let resolved = false;
    let timeoutId = 0;
    const finish = (value: string) => {
      if (resolved) return;
      resolved = true;
      window.clearTimeout(timeoutId);
      resolve(value);
    };
    timeoutId = window.setTimeout(() => finish(dataUrl), 2500);
    const image = new Image();
    image.onload = () => {
      try {
        const sourceCanvas = document.createElement("canvas");
        sourceCanvas.width = image.naturalWidth || image.width;
        sourceCanvas.height = image.naturalHeight || image.height;
        const sourceContext = sourceCanvas.getContext("2d");
        if (!sourceContext || !sourceCanvas.width || !sourceCanvas.height) {
          finish(dataUrl);
          return;
        }

        sourceContext.drawImage(image, 0, 0);
        const imageData = sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
        let minX = sourceCanvas.width;
        let minY = sourceCanvas.height;
        let maxX = 0;
        let maxY = 0;
        let hasInk = false;

        for (let y = 0; y < sourceCanvas.height; y += 1) {
          for (let x = 0; x < sourceCanvas.width; x += 1) {
            const index = (y * sourceCanvas.width + x) * 4;
            const alpha = imageData.data[index + 3];
            const red = imageData.data[index];
            const green = imageData.data[index + 1];
            const blue = imageData.data[index + 2];
            const isInk = alpha > 24 && (red < 244 || green < 244 || blue < 244);
            if (!isInk) continue;
            hasInk = true;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
          }
        }

        if (!hasInk) {
          finish(dataUrl);
          return;
        }

        const padding = 18;
        const cropX = Math.max(0, minX - padding);
        const cropY = Math.max(0, minY - padding);
        const cropW = Math.min(sourceCanvas.width - cropX, maxX - minX + 1 + padding * 2);
        const cropH = Math.min(sourceCanvas.height - cropY, maxY - minY + 1 + padding * 2);
        const outputCanvas = document.createElement("canvas");
        outputCanvas.width = cropW;
        outputCanvas.height = cropH;
        const outputContext = outputCanvas.getContext("2d");
        if (!outputContext) {
          finish(dataUrl);
          return;
        }

        outputContext.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
        finish(outputCanvas.toDataURL("image/png"));
      } catch (error) {
        console.warn("Signature image normalization failed", error);
        finish(dataUrl);
      }
    };
    image.onerror = () => finish(dataUrl);
    image.src = dataUrl;
  });
}

function getDocumentTypeLabel(doc: SignatureDocument) {
  return doc.eligibleByScore
    ? "Monthly Incentive Payment Document"
    : "Monthly QA Acknowledgement Document";
}

function getWorkspaceStatus(doc: SignatureDocument, entries: SignatureEntry[], now = new Date()) {
  const pendingRoles = getPendingRoles(entries);
  if (!pendingRoles.length) return "signed" as const;
  if (getTimelineStatus(doc.monthKey, now) === "Signature Deadline Passed") {
    // A document is overdue only if at least one unfinished signer cannot sign.
    // The 3-day QA reset reopens the affected role without changing the original due date.
    return pendingRoles.every((role) => Boolean(getActiveDeadlineResetEntry(entries, role, now)))
      ? "pending" as const
      : "expired" as const;
  }
  return "pending" as const;
}

function getWorkspaceStatusLabel(status: WorkspaceStatus) {
  if (status === "signed") return "Signed";
  if (status === "expired") return "Expired";
  if (status === "in-progress") return "In Progress";
  return WORKFLOW_STATUS.awaitingSignatures;
}

function getWorkspaceStatusClass(status: WorkspaceStatus) {
  if (status === "signed") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "expired") return "border-rose-200 bg-rose-50 text-rose-700";
  if (status === "in-progress") return "border-sky-200 bg-sky-50 text-sky-700";
  return "border-amber-200 bg-amber-50 text-amber-700";
}

function WorkspaceStatusBadge({ status }: { status: WorkspaceStatus }) {
  return (
    <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-black ${getWorkspaceStatusClass(status)}`}>
      {getWorkspaceStatusLabel(status)}
    </span>
  );
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function savePdfFile(pdf: jsPDF, fileName: string) {
  try {
    pdf.save(fileName);
    return;
  } catch (error) {
    console.warn("jsPDF save failed, falling back to blob download", error);
  }
  downloadBlob(pdf.output("blob"), fileName);
}

function isPaymentReadyDocument(
  doc: SignatureDocument,
  entries: SignatureEntry[],
  pendingAppealCaseMap: Map<string, PendingAppealCase>,
  coachingRecords: StoredCoachingRecord[] = []
) {
  const signedComplete = SIGNATURE_FLOW.every((role) => Boolean(getCompletedEntry(entries, role))) &&
    isAssignedSeniorSignature(doc, getSignedEntry(entries, "Senior"));
  const hasPending = !isHistoricalPaidPeriod(doc.monthKey) && doc.cases.some((item) => pendingAppealCaseMap.has(item.caseId));
  const signedWithinCycle = SIGNATURE_FLOW.every((role) => {
    const waived = getWaivedEntry(entries, role);
    if (waived) {
      return role === "Agent" && isSignedWithinCurrentPaymentCycle(waived.waivedAt || "", doc.monthKey);
    }
    const signed = getSignedEntry(entries, role);
    return Boolean(signed) && isSignedWithinCurrentPaymentCycle(signed?.signedAt || "", doc.monthKey);
  });
  // May 2026 only: permit exporting completed historical signatures after the original signing deadline.
  return signedComplete && (signedWithinCycle || doc.monthKey === "2026-05") && !hasPending &&
    monthlyCoachingPaymentStatus(doc.monthKey, doc.agentName, coachingRecords, doc.agentId).onTime;
}


function paymentExclusionReasons(
  doc: SignatureDocument,
  entries: SignatureEntry[],
  pendingAppealCaseMap: Map<string, PendingAppealCase>,
  coachingRecords: StoredCoachingRecord[],
  coachingStatusVerified: boolean,
  appealStatusVerified: boolean,
  currentUser: CurrentUser,
) {
  const reasons: string[] = [];
  if (!doc.eligibleByScore) reasons.push("คะแนนหรือจำนวนเคสไม่เข้าเงื่อนไข Incentive");
  if (!appealStatusVerified) {
    reasons.push("ยังยืนยันสถานะ Appeal ไม่สำเร็จ");
  } else if (doc.cases.some(item => pendingAppealCaseMap.has(item.caseId))) {
    reasons.push("มี Appeal ที่ยังไม่เสร็จสิ้น");
  }
  const incompleteRoles = SIGNATURE_FLOW.filter(role => !getCompletedEntry(entries, role));
  if (incompleteRoles.length) {
    reasons.push("ลายเซ็นยังไม่ครบ: " + incompleteRoles.map(roleThaiLabel).join(", "));
  }
  if (isDaruneeOctober(doc.monthKey, doc.agentName) &&
      !isAssignedSeniorSignature(doc, getSignedEntry(entries, "Senior"))) {
    reasons.push("Senior ผู้รับผิดชอบคือ Suphitcha Keawliam แต่ผู้ลงนามที่บันทึกยังไม่ตรง ต้องตรวจสอบหรือเซ็นใหม่");
  }
  for (const role of SIGNATURE_FLOW) {
    const entry = getCompletedEntry(entries, role);
    if (!entry) continue;
    const completedAt = entry.status === "Waived" ? entry.waivedAt : entry.signedAt;
    if (!completedAt || !Number.isFinite(Date.parse(completedAt))) {
      reasons.push("ไม่พบเวลาลงนามที่ตรวจสอบได้: " + roleThaiLabel(role));
    } else if (!isSignedWithinCurrentPaymentCycle(completedAt, doc.monthKey) && doc.monthKey !== "2026-05") {
      reasons.push("ลงนามหลังวันครบกำหนด " + formatDateOnly(getSignatureWindow(doc.monthKey).dueAt) + ": " + roleThaiLabel(role) + " (" + formatDateTime(completedAt) + ")");
    }
  }
  if (doc.monthKey >= COACHING_WORKFLOW_START) {
    if (!coachingStatusVerified) {
      reasons.push("โหลดข้อมูล Coaching / QA Review ล่าสุดไม่สำเร็จ");
    } else {
      const coaching = monthlyCoachingPaymentStatus(doc.monthKey, doc.agentName, coachingRecords, doc.agentId);
      if (!coaching.onTime) {
        reasons.push("Coaching / QA Review: " + (coaching.reason || "ยังไม่ผ่านเงื่อนไขรอบจ่าย"));
      }
    }
  }
  if (!canExportMonthlyPaymentDocument(currentUser, doc)) {
    reasons.push("รายการนี้ไม่อยู่ในขอบเขตสิทธิ์ส่งออกของผู้ใช้งาน");
  }
  return [...new Set(reasons)];
}

function isLateSignedDocument(
  doc: SignatureDocument,
  entries: SignatureEntry[],
  pendingAppealCaseMap: Map<string, PendingAppealCase>,
  coachingRecords: StoredCoachingRecord[] = []
) {
  const signedComplete = SIGNATURE_FLOW.every((role) => Boolean(getCompletedEntry(entries, role))) &&
    isAssignedSeniorSignature(doc, getSignedEntry(entries, "Senior"));
  const hasPending = !isHistoricalPaidPeriod(doc.monthKey) && doc.cases.some((item) => pendingAppealCaseMap.has(item.caseId));
  const hasLateCompletion = SIGNATURE_FLOW.some((role) => {
    const waived = getWaivedEntry(entries, role);
    if (waived) {
      return !isSignedWithinCurrentPaymentCycle(waived.waivedAt || "", doc.monthKey);
    }
    const signed = getSignedEntry(entries, role);
    return Boolean(signed) && !isSignedWithinCurrentPaymentCycle(signed?.signedAt || "", doc.monthKey);
  });
  const coaching = monthlyCoachingPaymentStatus(doc.monthKey, doc.agentName, coachingRecords, doc.agentId);
  return signedComplete && (hasLateCompletion || !coaching.onTime) && !hasPending && coaching.complete;
}

function lateSignaturePaymentCycle(
  doc: SignatureDocument, entries: SignatureEntry[], records: StoredCoachingRecord[],
) {
  const timestamps = SIGNATURE_FLOW.map(role => {
    const entry = getCompletedEntry(entries, role);
    return Date.parse(entry?.signedAt || entry?.waivedAt || "");
  }).filter(Number.isFinite);
  if (timestamps.length !== SIGNATURE_FLOW.length) return "";
  const latest = new Date(Math.max(...timestamps)).toISOString();
  const coaching = monthlyCoachingPaymentStatus(doc.monthKey, doc.agentName, records, doc.agentId);
  if (!coaching.complete) return "";
  return carryOverCycle(doc.monthKey, latest, coaching.completedAt);
}

function getSignatureValidationRoleText(
  doc: SignatureDocument,
  entries: SignatureEntry[],
  role: SignRole,
  now = new Date()
) {
  const waived = getWaivedEntry(entries, role);
  if (waived) {
    const date = waived.resignationDate ? ` (${waived.resignationDate})` : "";
    return `Signature Waived - Resigned${date}`;
  }
  const signed = getSignedEntry(entries, role);
  if (signed) return signed.signerName || getRoleSigner(doc, role);

  const resetEntry = getActiveDeadlineResetEntry(entries, role, now);
  if (resetEntry) return resetEntry.signerName || getRoleSigner(doc, role);

  const status = statusForRole(entries, role, doc.monthKey, now);
  if (status === "Pending") return getRoleSigner(doc, role);

  return "-";
}

function getSignatureValidationStatus(
  doc: SignatureDocument,
  entries: SignatureEntry[],
  now = new Date()
) {
  const pendingRoles = SIGNATURE_FLOW.filter((role) => {
    if (getCompletedEntry(entries, role)) return false;
    return statusForRole(entries, role, doc.monthKey, now) === "Pending";
  });

  if (pendingRoles.length) {
    return `${WORKFLOW_STATUS.awaitingSignatures} · ${pendingRoles.map(role => role === "QA" ? "QA Reviewer" : role === "Senior" ? "Senior / Team Lead" : role).join(", ")}`;
  }

  const hasResignedWaiver = Boolean(getWaivedEntry(entries, "Agent"));
  if (hasResignedWaiver) return "3 Signed + 1 Waived - Resigned";
  return "4 Signed - Completed";
}


function getOverallPdfGradeLabel(avgScore: number) {
  if (!Number.isFinite(avgScore)) return "-";
  if (avgScore >= 90) return "A";
  if (avgScore >= 85) return "B";
  if (avgScore >= 80) return "C";
  if (avgScore >= 75) return "D";
  return "F";
}


function makePaymentFileName(monthKey: string, _suffix = "") {
  const label = getMonthLabel(monthKey).replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_ก-๙]+/g, "");
  // Additional/consolidated batch status belongs inside the document and ledger,
  // not in the user-facing monthly export filename.
  return `Incentive_QA_Monthly_${label || monthKey}.xlsx`;
}

function getDocumentIncentive(doc: SignatureDocument) {
  if ((Number(doc.caseCount) || 0) < CASE_TARGET) {
    return {
      total: 0,
      cash: 0,
      promo: 0,
      label: "0 THB / No Incentive",
      remark: "ยังประเมินไม่ครบ 10 เคส",
    };
  }
  return getIncentiveByGrade(doc.grade as any, doc.monthKey);
}

function formatBahtAmount(value: number) {
  return new Intl.NumberFormat("th-TH", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

function getDashboardMonthSummaryForExport(
  monthKey: string,
  allMonthDocs: SignatureDocument[],
  fallbackDocs: SignatureDocument[]
) {
  const monthDocs = currentMonthIncentiveDocuments(monthKey, allMonthDocs);
  const sourceDocs = monthDocs.length ? monthDocs : currentMonthIncentiveDocuments(monthKey, fallbackDocs);
  const totalCases = sourceDocs.reduce((sum, doc) => sum + Math.max(Number(doc.caseCount) || 0, 0), 0);
  const weightedScore = sourceDocs.reduce(
    (sum, doc) => sum + (Number(doc.averageScore) || 0) * Math.max(Number(doc.caseCount) || 0, 0),
    0
  );
  const avgScore = totalCases > 0 ? weightedScore / totalCases : 0;

  return {
    totalCases,
    avgScore: Number(avgScore.toFixed(2)),
  };
}

function generatePaymentExcelFile(
  monthKey: string,
  readyDocs: SignatureDocument[],
  signatures: Record<string, SignatureEntry[]>,
  allMonthDocs: SignatureDocument[] = readyDocs,
  suffix = ""
) {
  const sortedDocs = [...requirePaymentCycleIncentiveDocuments(monthKey, readyDocs)]
    .sort((a, b) => a.agentName.localeCompare(b.agentName, "th"));
  const dashboardSummary = getDashboardMonthSummaryForExport(monthKey, allMonthDocs, sortedDocs);
  const exportRuleText = finalMonthCloseout(monthKey)
    ? "December 2026 closeout: 4 Signed / approved Agent Waiver + Coaching and QA Review by 31 Dec 2026; no open Appeal"
    : monthKey >= COACHING_WORKFLOW_START
    ? "4 Signed / Agent Waived + Coaching and QA Review by day 15; no open Appeal"
    : "Include only 4 Signed or 3 Signed + 1 Agent Waived (Resigned) completed by day 15";
  const totalCases = dashboardSummary.totalCases;
  const avgScore = dashboardSummary.avgScore;
  const criticalCases = 0;
  const totalCashAmount = sortedDocs.reduce((sum, doc) => sum + getDocumentIncentive(doc).cash, 0);
  const totalPromoAmount = sortedDocs.reduce((sum, doc) => sum + getDocumentIncentive(doc).promo, 0);
  const year = /^\d{4}-\d{2}$/.test(monthKey) ? monthKey.slice(0, 4) : "";

  const aoa: unknown[][] = [
    ["Monthly Team Summary"],
    ["Selected month overview for incentive payment. Only agents with 4 Signed or approved 3 Signed + 1 Waived status are included."],
    [],
    ["Current View"],
    [],
    ["Month", getMonthLabel(monthKey), null, "Year", year, null, "Team Cases", totalCases],
    [],
    ["Avg Score", Number(avgScore.toFixed(2)), null, "Critical Cases", criticalCases, null, "Payment Status", sortedDocs.length > 0 ? "Ready to Export" : "Hold"],
    [null, null, null, null, null, null, "Export Rule", exportRuleText],
    [],
    ["Agent Monthly Ranking"],
    [],
    ...(totalPromoAmount > 0
      ? [["Seq", "Name", "Cases", "Avg Score", "Grade", "Incentive Amount (THB)", "RBH Promo (THB)", "Incentive Detail", "QA Signer", "Supervisor Signer", "Senior / Team Lead Signer", "Agent Signer", "Sign Complete At", "Critical", "Status"]]
      : [["Seq", "Name", "Cases", "Avg Score", "Grade", "Incentive Amount (THB)", "Incentive Detail", "QA Signer", "Supervisor Signer", "Senior / Team Lead Signer", "Agent Signer", "Sign Complete At", "Critical", "Status"]]),
  ];

  sortedDocs.forEach((doc, index) => {
    const entries = effectiveEntriesForDoc(doc, signatures);
    const incentive = getDocumentIncentive(doc);
    const qaSigner = getSignatureValidationRoleText(doc, entries, "QA");
    const supervisorSigner = getSignatureValidationRoleText(doc, entries, "Supervisor");
    const seniorSigner = getSignatureValidationRoleText(doc, entries, "Senior");
    const agentSigner = getSignatureValidationRoleText(doc, entries, "Agent");
    const rowStatus = doc.carryOverFrom ? `Carry Over From ${doc.carryOverFrom}` : getSignatureValidationStatus(doc, entries);
    const lastSignedAt =
      SIGNATURE_FLOW.map((role) => {
        const completed = getCompletedEntry(entries, role);
        return completed?.signedAt || completed?.waivedAt || "";
      })
        .filter(Boolean)
        .sort()
        .pop() || "";
    const rankingRow = totalPromoAmount > 0
      ? [
          index + 1,
          doc.agentName,
          doc.caseCount,
          Number(doc.averageScore.toFixed(2)),
          doc.grade,
          incentive.cash,
          incentive.promo,
          incentive.label,
          qaSigner,
          supervisorSigner,
          seniorSigner,
          agentSigner,
          lastSignedAt ? formatDateTime(lastSignedAt) : "-",
          "No",
          rowStatus,
        ]
      : [
          index + 1,
          doc.agentName,
          doc.caseCount,
          Number(doc.averageScore.toFixed(2)),
          doc.grade,
          incentive.cash,
          incentive.label,
          qaSigner,
          supervisorSigner,
          seniorSigner,
          agentSigner,
          lastSignedAt ? formatDateTime(lastSignedAt) : "-",
          "No",
          rowStatus,
        ];
    aoa.push(rankingRow);
  });

  const summaryStartRow = aoa.length + 3;
  aoa.push(
    [],
    ["Payment Export Summary"],
    ["Total Paid Agents In This Cycle", sortedDocs.length],
    ["Total Cash Amount (THB)", totalCashAmount],
    ...(totalPromoAmount > 0 ? [["Total RBH Promo (THB)", totalPromoAmount]] : []),
    ["Payment Cutoff", formatDateTime(getSignatureWindow(monthKey).dueAt.toISOString())],
    ["Generated At", formatPdfDateTime(new Date())],
    ["Document Rule", finalMonthCloseout(monthKey) ? "December 2026 closeout: actual signatures or approved Agent waiver, completed by 31 Dec 2026, with no pending Appeal and completed Coaching / QA Review." : "Include only 4 Signed or approved 3 Signed + 1 Agent Waived (Resigned) completed by day 15 with no pending Appeal. Late completion moves to the next payment cycle."],
    [],
    ["Signature Validation"],
    ["Seq", "Agent", "QA", "Supervisor", "Senior / Team Lead", "Agent Signature", "Document Ref.", "Status"],
  );

  sortedDocs.forEach((doc, index) => {
    const entries = effectiveEntriesForDoc(doc, signatures);
    aoa.push([
      index + 1,
      doc.agentName,
      getSignatureValidationRoleText(doc, entries, "QA"),
      getSignatureValidationRoleText(doc, entries, "Supervisor"),
      getSignatureValidationRoleText(doc, entries, "Senior"),
      getSignatureValidationRoleText(doc, entries, "Agent"),
      getMonthlyDocumentRef(doc, allMonthDocs.length ? allMonthDocs : sortedDocs),
      getSignatureValidationStatus(doc, entries),
    ]);
  });

  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  sheet["!cols"] = [
    { wch: 8 },
    { wch: 30 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 22 },
    { wch: 18 },
    { wch: 34 },
    { wch: 24 },
    { wch: 24 },
    { wch: 28 },
    { wch: 24 },
    { wch: 22 },
    { wch: 16 },
    { wch: 38 },
  ];
  sheet["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 14 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 14 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 14 } },
    { s: { r: 10, c: 0 }, e: { r: 10, c: 14 } },
    { s: { r: summaryStartRow - 1, c: 0 }, e: { r: summaryStartRow - 1, c: 14 } },
  ];
  XLSX.utils.book_append_sheet(workbook, sheet, "Monthly_Team_Summary");
  const paymentCycleRows = sortedDocs.map(doc => ({
    Agent: doc.agentName,
    "Performance Month": doc.monthKey,
    "Payment Cycle": monthKey,
    "Carry Over From": doc.carryOverFrom || "",
    "Document Ref.": getMonthlyDocumentRef(doc, allMonthDocs),
    "Cash Incentive (THB)": getDocumentIncentive(doc).cash,
    "RBH Promo (THB)": getDocumentIncentive(doc).promo,
  }));
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(paymentCycleRows), "Payment_Cycle_Detail");
  XLSX.writeFile(workbook, makePaymentFileName(monthKey,suffix));
}

function makePaymentPdfFileName(monthKey: string, _suffix = "") {
  const label = getMonthLabel(monthKey).replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_ก-๙]+/g, "");
  // Always expose the canonical month filename, even for consolidated batches.
  return `Incentive_QA_Monthly_${label || monthKey}.pdf`;
}

function generatePaymentPdfFile(
  monthKey: string,
  readyDocs: SignatureDocument[],
  signatures: Record<string, SignatureEntry[]>,
  allMonthDocs: SignatureDocument[] = readyDocs,
  suffix = ""
) {
  const sortedDocs = [...requirePaymentCycleIncentiveDocuments(monthKey, readyDocs)]
    .sort((a, b) => a.agentName.localeCompare(b.agentName, "th"));
  const dashboardSummary = getDashboardMonthSummaryForExport(monthKey, allMonthDocs, sortedDocs);
  const exportRuleText = finalMonthCloseout(monthKey)
    ? "December 2026 closeout: 4 Signed / approved Agent Waiver + Coaching and QA Review by 31 Dec 2026; no open Appeal"
    : monthKey >= COACHING_WORKFLOW_START
    ? "4 Signed / Agent Waived + Coaching and QA Review by day 15; no open Appeal"
    : "4 Signed or 3 Signed + 1 Agent Waived (Resigned) by day 15";
  const totalCases = dashboardSummary.totalCases;
  const avgScore = dashboardSummary.avgScore;
  const totalCashAmount = sortedDocs.reduce((sum, doc) => sum + getDocumentIncentive(doc).cash, 0);
  const totalPromoAmount = sortedDocs.reduce((sum, doc) => sum + getDocumentIncentive(doc).promo, 0);
  const year = /^\d{4}-\d{2}$/.test(monthKey) ? monthKey.slice(0, 4) : "";
  const paymentCutoff = formatDateTime(getSignatureWindow(monthKey).dueAt.toISOString());

  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });

  try {
    registerTHSarabunNew(pdf);
    pdf.setFont("THSarabunNew", "normal");
  } catch {}

  const pageW = 210;
  const pageH = 297;
  const left = 10;
  const right = 200;
  const bottom = 282;
  let y = 12;
  let pageNo = 1;

  const setFont = (size: number, bold = false, color: [number, number, number] = [31, 41, 55]) => {
    try {
      pdf.setFont("THSarabunNew", bold ? "bold" : "normal");
    } catch {}
    pdf.setFontSize(size);
    pdf.setTextColor(color[0], color[1], color[2]);
  };

  const drawText = (
    value: string | number,
    x: number,
    yy: number,
    size = 10,
    bold = false,
    color: [number, number, number] = [31, 41, 55],
    options?: { align?: "left" | "center" | "right" }
  ) => {
    setFont(size, bold, color);
    pdf.text(String(value ?? ""), x, yy, options);
  };

  const drawWrap = (
    value: string | number,
    x: number,
    yy: number,
    width: number,
    size = 8.2,
    bold = false,
    color: [number, number, number] = [31, 41, 55],
    lineHeight = 3.2,
    maxLines = 2
  ) => {
    setFont(size, bold, color);
    const lines = pdf.splitTextToSize(String(value ?? ""), width).slice(0, maxLines);
    lines.forEach((line: string, index: number) => pdf.text(line, x, yy + index * lineHeight));
  };

  const footer = () => {
    drawText(`Page ${pageNo}`, right, pageH - 7, 7.5, false, [148, 163, 184], { align: "right" });
  };

  const addPage = (title?: string) => {
    footer();
    pdf.addPage("a4", "portrait");
    pageNo += 1;
    y = 12;
    if (title) section(title);
  };

  const ensureSpace = (height: number, continuedTitle?: string) => {
    if (y + height > bottom) {
      addPage(continuedTitle);
    }
  };

  const section = (title: string) => {
    ensureSpace(14);
    pdf.setFillColor(109, 40, 217);
    pdf.roundedRect(left, y, right - left, 8, 2, 2, "F");
    drawText(title, left + 4, y + 5.7, 11.5, true, [255, 255, 255]);
    y += 12;
  };

  const cell = (label: string, value: string | number, x: number, yy: number, width: number, height = 15) => {
    pdf.setDrawColor(226, 232, 240);
    pdf.setFillColor(248, 250, 252);
    pdf.roundedRect(x, yy, width, height, 2, 2, "FD");
    drawText(label, x + 3, yy + 5, 7.5, true, [100, 116, 139]);
    drawWrap(value, x + 3, yy + 11, width - 6, 9.5, true, [15, 23, 42], 3.2, 1);
  };

  const drawTableHeader = (headers: Array<[string, number]>) => {
    pdf.setFillColor(237, 233, 254);
    pdf.setDrawColor(221, 214, 254);
    pdf.rect(left, y, right - left, 8, "FD");
    let cx = left;
    headers.forEach(([label, width]) => {
      const align = label === "Seq" || label === "Cases" || label === "Avg" || label === "Grade" ? "center" : "left";
      drawColText(label, cx, y + 5.6, width, 7.6, true, [88, 28, 135], align);
      cx += width;
    });
    y += 8;
  };

  const drawColText = (
    value: string | number,
    x: number,
    yy: number,
    width: number,
    size = 7.6,
    bold = false,
    color: [number, number, number] = [31, 41, 55],
    align: "left" | "center" | "right" = "left"
  ) => {
    setFont(size, bold, color);
    const safeValue = String(value ?? "");
    const lines = pdf.splitTextToSize(safeValue, width - 2);
    const firstLine = Array.isArray(lines) ? String(lines[0] ?? "") : safeValue;
    if (align === "center") {
      pdf.text(firstLine, x + width / 2, yy, { align: "center" });
    } else if (align === "right") {
      pdf.text(firstLine, x + width - 1, yy, { align: "right" });
    } else {
      pdf.text(firstLine, x + 1, yy);
    }
  };

  pdf.setFillColor(95, 39, 159);
  pdf.rect(0, 0, pageW, 22, "F");
  drawText("Monthly Team Summary", left, 9, 16, true, [255, 255, 255]);
  drawText("Incentive QA Monthly Payment Export", left, 16, 9.5, false, [255, 255, 255]);
  drawText(getMonthLabel(monthKey), right, 16, 9.5, true, [255, 255, 255], { align: "right" });

  y = 28;
  section("Current View");
  const overallGrade = getOverallPdfGradeLabel(avgScore);
  const colW = (right - left - 8) / 3;
  cell("Month", getMonthLabel(monthKey), left, y, colW);
  cell("Year", year || "-", left + colW + 4, y, colW);
  cell("Team Cases", totalCases, left + (colW + 4) * 2, y, colW);
  y += 18;
  cell("Avg Score", avgScore.toFixed(2), left, y, colW);
  cell("Overall Grade", overallGrade, left + colW + 4, y, colW);
  cell("Payment Status", sortedDocs.length > 0 ? "Ready to Export" : "Hold", left + (colW + 4) * 2, y, colW);
  y += 18;
  cell("Total Cash (THB)", formatBahtAmount(totalCashAmount), left, y, colW);
  cell("Total Promo (THB)", formatBahtAmount(totalPromoAmount), left + colW + 4, y, colW);
  cell("Payment Cutoff", paymentCutoff, left + (colW + 4) * 2, y, colW);
  y += 20;
  pdf.setDrawColor(226, 232, 240);
  pdf.setFillColor(255, 255, 255);
  pdf.roundedRect(left, y, right - left, 17, 2, 2, "FD");
  drawText("Export Rule", left + 3, y + 5, 7.5, true, [100, 116, 139]);
  drawWrap(exportRuleText, left + 3, y + 11, right - left - 6, 8.5, false, [31, 41, 55], 3.2, 2);
  y += 24;

  section("Agent Monthly Ranking");
  const rankingHeaders: Array<[string, number]> = [
    ["Seq", 10],
    ["Agent", 47],
    ["Cases", 16],
    ["Avg", 18],
    ["Grade", 13],
    ["Incentive", 26],
    ["Critical", 16],
    ["Status", 44],
  ];

  drawTableHeader(rankingHeaders);
  if (!sortedDocs.length) {
    pdf.setDrawColor(226, 232, 240);
    pdf.setFillColor(248, 250, 252);
    pdf.rect(left, y, right - left, 12, "FD");
    drawText("No payment-ready agents for this cycle.", left + 4, y + 7.5, 9.5, true, [180, 83, 9]);
    y += 14;
  }

  sortedDocs.forEach((doc, index) => {
    ensureSpace(9, "Agent Monthly Ranking (continued)");
    if (y === 24) drawTableHeader(rankingHeaders);

    const entries = effectiveEntriesForDoc(doc, signatures);
    const statusText = doc.carryOverFrom ? `Carry Over From ${doc.carryOverFrom}` : getSignatureValidationStatus(doc, entries);
    const incentive = getDocumentIncentive(doc);
    const incentiveText = totalPromoAmount > 0
      ? `${formatBahtAmount(incentive.cash)} + ${formatBahtAmount(incentive.promo)}`
      : formatBahtAmount(incentive.cash);
    const row = [
      String(index + 1),
      doc.agentName,
      String(doc.caseCount),
      doc.averageScore.toFixed(2),
      doc.grade,
      incentiveText,
      "0",
      statusText,
    ];

    pdf.setDrawColor(226, 232, 240);
    const shade = index % 2 === 0 ? 255 : 248;
    pdf.setFillColor(shade, shade === 255 ? 255 : 250, shade === 255 ? 255 : 252);
    pdf.rect(left, y, right - left, 8, "FD");

    let cx = left;
    row.forEach((value, colIndex) => {
      const [label, width] = rankingHeaders[colIndex];
      const align = label === "Seq" || label === "Cases" || label === "Avg" || label === "Grade" ? "center" : "left";
      drawColText(value, cx, y + 5.4, width, label === "Status" ? 6.8 : 7.3, colIndex === 1 || label === "Incentive", [31, 41, 55], align);
      cx += width;
    });
    y += 8;
  });

  y += 6;
  section("Topic Performance % - Team Monthly");
  const topicMap = new Map<string, { code: string; title: string; max: number; total: number; count: number }>();
  allMonthDocs.forEach((doc) => {
    doc.cases.forEach((item) => {
      item.topics?.forEach((topic) => {
        if (!topic.code || topic.code === SIGNATURE_TOPIC_MISSING) return;
        const current = topicMap.get(topic.code) || {
          code: topic.code,
          title: topic.title || topic.code,
          max: Number(topic.max) || 0,
          total: 0,
          count: 0,
        };
        current.title = current.title || topic.title || topic.code;
        current.max = Math.max(current.max, Number(topic.max) || 0);
        current.total += Number(topic.score) || 0;
        current.count += 1;
        topicMap.set(topic.code, current);
      });
    });
  });

  const topicRows = Array.from(topicMap.values()).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const topicHeaders: Array<[string, number]> = [
    ["Topic", 18],
    ["Description", 86],
    ["Avg Score", 24],
    ["Max", 18],
    ["Avg %", 22],
    ["Status", 22],
  ];
  drawTableHeader(topicHeaders);

  if (!topicRows.length) {
    const fallbackTopics = SIGNATURE_JUNE_2026_TOPIC_MASTER;
    fallbackTopics.forEach((topic, index) => {
      ensureSpace(8, "Topic Performance % - Team Monthly (continued)");
      const shade = index % 2 === 0 ? 255 : 248;
      pdf.setDrawColor(226, 232, 240);
      pdf.setFillColor(shade, shade === 255 ? 255 : 250, shade === 255 ? 255 : 252);
      pdf.rect(left, y, right - left, 8, "FD");
      const row = [topic.code, topic.label, "-", String(topic.max), "-", "-"];
      let cx = left;
      row.forEach((value, colIndex) => {
        const [label, width] = topicHeaders[colIndex];
        const align = label === "Description" ? "left" : "center";
        drawColText(value, cx, y + 5.4, width, 7.2, colIndex === 0, [31, 41, 55], align);
        cx += width;
      });
      y += 8;
    });
  } else {
    topicRows.forEach((topic, index) => {
      ensureSpace(8, "Topic Performance % - Team Monthly (continued)");
      const avgTopicScore = topic.count ? topic.total / topic.count : 0;
      const avgPct = topic.max > 0 ? (avgTopicScore / topic.max) * 100 : 0;
      const status = topic.max > 0 ? (avgPct >= 85 ? "Good" : avgPct >= 75 ? "Watch" : "Improve") : "-";
      const shade = index % 2 === 0 ? 255 : 248;
      pdf.setDrawColor(226, 232, 240);
      pdf.setFillColor(shade, shade === 255 ? 255 : 250, shade === 255 ? 255 : 252);
      pdf.rect(left, y, right - left, 8, "FD");
      const row = [
        topic.code,
        topic.title,
        avgTopicScore.toFixed(2),
        String(topic.max || "-"),
        topic.max > 0 ? `${avgPct.toFixed(1)}%` : "-",
        status,
      ];
      let cx = left;
      row.forEach((value, colIndex) => {
        const [label, width] = topicHeaders[colIndex];
        const align = label === "Description" ? "left" : "center";
        drawColText(value, cx, y + 5.4, width, label === "Description" ? 6.8 : 7.1, colIndex === 0, [31, 41, 55], align);
        cx += width;
      });
      y += 8;
    });
  }

  y += 6;
  section("Payment Export Summary");
  const summaryRows = [
    ["Total Paid Agents In This Cycle", String(sortedDocs.length)],
    ["Total Cash Amount (THB)", formatBahtAmount(totalCashAmount)],
    ...(totalPromoAmount > 0 ? [["Total RBH Promo (THB)", formatBahtAmount(totalPromoAmount)]] : []),
    ["Payment Cutoff", paymentCutoff],
    ["Generated At", formatPdfDateTime(new Date())],
    ["Document Rule", finalMonthCloseout(monthKey) ? "December 2026 closeout: actual signatures or approved Agent waiver, completed by 31 Dec 2026, with no pending Appeal and completed Coaching / QA Review." : "Include only 4 Signed or approved 3 Signed + 1 Agent Waived (Resigned) completed by day 15 with no pending Appeal. Late completion moves to the next payment cycle."],
  ];

  summaryRows.forEach((row, index) => {
    ensureSpace(10, "Payment Export Summary (continued)");
    pdf.setDrawColor(226, 232, 240);
    pdf.setFillColor(index % 2 === 0 ? 255 : 248, index % 2 === 0 ? 255 : 250, index % 2 === 0 ? 255 : 252);
    pdf.rect(left, y, right - left, 9, "FD");
    drawText(row[0], left + 3, y + 6, 8, true, [71, 85, 105]);
    drawWrap(row[1], left + 70, y + 6, right - left - 74, 8, false, [31, 41, 55], 3.2, 1);
    y += 9;
  });

  footer();
  const fileName = makePaymentPdfFileName(monthKey,suffix);
  savePdfFile(pdf, fileName);
  return fileName;
}

function SignaturePill({ status }: { status: SignatureStepStatus }) {
  const tone =
    status === "Waived"
      ? "border-sky-200 bg-sky-50 text-sky-700"
      : status === "Signed"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : status === "Pending"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : status === "Expired"
          ? "border-rose-200 bg-rose-50 text-rose-700"
          : status === "Locked"
            ? "border-slate-200 bg-slate-100 text-slate-500"
            : "border-slate-200 bg-slate-50 text-slate-500";
  return <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-black ${tone}`}>{status}</span>;
}

function SignaturePadModal({
  roleLabel,
  signerName,
  savedSignatureDataUrl,
  onCancel,
  onDeleteSavedSignature,
  onUseSavedSignature,
  onSave,
}: {
  roleLabel: string;
  signerName: string;
  savedSignatureDataUrl?: string;
  onCancel: () => void;
  onDeleteSavedSignature?: () => void | Promise<void>;
  onUseSavedSignature?: () => void | Promise<void>;
  onSave: (dataUrl: string, saveToLibrary: boolean) => void | Promise<void>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasDrawnRef = useRef(false);
  const [saveToLibrary, setSaveToLibrary] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#111827";
  }, []);

  const getPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    canvas.setPointerCapture(event.pointerId);
    const point = getPoint(event);
    drawingRef.current = true;
    hasDrawnRef.current = true;
    context.beginPath();
    context.moveTo(point.x, point.y);
  };

  const draw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const point = getPoint(event);
    context.lineTo(point.x, point.y);
    context.stroke();
  };

  const stopDrawing = () => {
    drawingRef.current = false;
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    hasDrawnRef.current = false;
  };

  const saveSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!hasDrawnRef.current || !canvasContainsSignatureInk(canvas)) {
      window.alert("ลายเซ็นว่างหรือยังไม่มีเส้นจริง กรุณาวาดลายเซ็นก่อนกดยืนยัน");
      return;
    }
    onSave(canvas.toDataURL("image/png"), saveToLibrary);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 px-4 py-6 backdrop-blur-sm">
      <div className="w-full max-w-3xl rounded-[30px] border border-violet-100 bg-white p-5 shadow-[0_30px_80px_rgba(15,23,42,0.35)]">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-xs font-black uppercase tracking-[0.18em] text-violet-500">Draw Signature</div>
            <div className="mt-1 text-xl font-black text-slate-950">{roleLabel}</div>
            <div className="mt-1 text-sm font-semibold text-slate-500">{signerName}</div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-2xl border border-slate-200 bg-white px-4 py-2 text-sm font-black text-slate-600 transition hover:bg-slate-50"
          >
            ปิด
          </button>
        </div>

        {savedSignatureDataUrl ? (
          <div className="mt-4 rounded-[22px] border border-emerald-200 bg-emerald-50 p-4">
            <div className="text-sm font-black text-emerald-800">ลายเซ็นที่บันทึกไว้</div>
            <div className="mt-1 text-xs font-bold text-emerald-700">
              ใช้ลายเซ็นนี้ได้ทันที หรือวาดลายเซ็นใหม่เพื่อแทนที่รายการนี้
            </div>
            <div className="mt-2 rounded-2xl border border-emerald-100 bg-white p-3">
              <img src={savedSignatureDataUrl} alt="Saved signature" className="h-16 max-w-full object-contain" />
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={onUseSavedSignature}
                className="rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-black text-white transition hover:bg-emerald-700"
              >
                ใช้ลายเซ็นนี้
              </button>
              <button
                type="button"
                onClick={onDeleteSavedSignature}
                className="rounded-2xl border border-rose-200 bg-white px-5 py-3 text-sm font-black text-rose-700 transition hover:bg-rose-50"
              >
                ลบลายเซ็นที่บันทึก
              </button>
            </div>
          </div>
        ) : null}

        <div className="mt-4 rounded-[24px] border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 text-xs font-black uppercase tracking-[0.14em] text-slate-500">หรือวาดลายเซ็นใหม่</div>
          <canvas
            ref={canvasRef}
            width={900}
            height={260}
            onPointerDown={startDrawing}
            onPointerMove={draw}
            onPointerUp={stopDrawing}
            onPointerCancel={stopDrawing}
            onPointerLeave={stopDrawing}
            className="h-[220px] w-full touch-none rounded-[18px] border border-slate-200 bg-white"
          />
        </div>

        <label className="mt-4 flex items-center gap-2 rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm font-bold text-violet-800">
          <input
            type="checkbox"
            checked={saveToLibrary}
            onChange={(event) => setSaveToLibrary(event.target.checked)}
            className="h-4 w-4 accent-violet-700"
          />
          บันทึกลายเซ็นนี้ไว้ใช้ครั้งต่อไป
        </label>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={clearSignature}
            className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm font-black text-rose-700 transition hover:bg-rose-100"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={saveSignature}
            className="rounded-2xl bg-violet-700 px-5 py-3 text-sm font-black text-white transition hover:bg-violet-800"
          >
            ยืนยันเซ็นใหม่
          </button>
        </div>
      </div>
    </div>
  );
}

const SIGNING_STAGE_OPTIONS = [
  {
    value: "all",
    label: "All Stages",
    description: "Documents at every signing stage.",
  },
  {
    value: "preview",
    label: WORKFLOW_STATUS.awaitingAcknowledgment,
    description: "Awaiting Agent acknowledgment before signatures can begin.",
  },
  {
    value: "my-turn",
    label: "My Turn to Sign",
    description: "Documents awaiting your signature.",
  },
  {
    value: "pending",
    label: WORKFLOW_STATUS.awaitingSignatures,
    description: "Awaiting one or more required signatures.",
  },
  {
    value: "ready",
    label: WORKFLOW_STATUS.readyForPayment,
    description: "All required signatures and incentive payment requirements are complete.",
  },
  {
    value: "appeal-pending",
    label: WORKFLOW_STATUS.appealInProgress,
    description: "Appeal in Progress. Final results are not yet available.",
  },
  {
    value: "expired",
    label: "Overdue",
    description: "Signing deadline passed. Required actions are incomplete.",
  },
] as const;

function getSigningStageOption(value: string) {
  return SIGNING_STAGE_OPTIONS.find((option) => option.value === value) || SIGNING_STAGE_OPTIONS[0];
}

function closeOtherSignatureFilterDropdowns(current: HTMLDetailsElement) {
  document
    .querySelectorAll<HTMLDetailsElement>('details[data-signature-filter-dropdown="true"][open]')
    .forEach((detail) => {
      if (detail !== current) detail.removeAttribute("open");
    });
}

export default function SignatureCenterMockup({
  currentUser,
  accounts = [],
  reportCenter = false,
  reportExportOnly = false,
}: {
  currentUser: CurrentUser;
  accounts?: UserAccountSnapshot[];
  reportCenter?: boolean;
  reportExportOnly?: boolean;
}) {
  const evaluationActivity = useEvaluationActivity();
  const [documents, setDocuments] = useState<SignatureDocument[]>([]);
  const [appealLogs, setAppealLogs] = useState<UsageLogEvent[]>([]);
  const [appealStatusVerified, setAppealStatusVerified] = useState(false);
  const [appealClock, setAppealClock] = useState(() => Date.now());
  const [coachingRecords, setCoachingRecords] = useState<StoredCoachingRecord[]>([]);
  const [coachingStatusVerified, setCoachingStatusVerified] = useState(false);
  const [signatures, setSignatures] = useState<Record<string, SignatureEntry[]>>(() => readSignatureStore());
  const [monthlyInkIntegrity, setMonthlyInkIntegrity] = useState<Record<string, Partial<Record<SignRole, boolean>>>>({});
  const [signatureLibrary, setSignatureLibrary] = useState<Record<string, string>>(() => readSignatureLibraryStore());
  const [signatureStatusClock, setSignatureStatusClock] = useState(() => Date.now());
  const [confirmedDocs, setConfirmedDocs] = useState<Record<string, string>>(() => readConfirmedStore());
  const [resultLockedDocs, setResultLockedDocs] = useState<Record<string, string>>({});
  const [resultRevisionDocs, setResultRevisionDocs] = useState<Record<string, string>>({});
  const [signatureResultVerified, setSignatureResultVerified] = useState(false);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [selectedYear, setSelectedYear] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [quickFilter, setQuickFilter] = useState<WorkspaceQuickFilter>("all");
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [workspaceDetailOpen, setWorkspaceDetailOpen] = useState(true);
  const workspaceDetailRef = useRef<HTMLDivElement | null>(null);
  const [documentView, setDocumentView] = useState<"queue" | "history">("queue");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadMessage, setLoadMessage] = useState("");
  const [pdfMessage, setPdfMessage] = useState("");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [decemberBulkBusy, setDecemberBulkBusy] = useState(false);
  const decemberBulkRef = useRef(false);
  const [shareMessage, setShareMessage] = useState("");
  const [signingRole, setSigningRole] = useState<SignRole | null>(null);
  const [previewCase, setPreviewCase] = useState<SignatureCaseDetail | null>(null);
  const [queuePreviewDocumentId, setQueuePreviewDocumentId] = useState("");
  const [actionSidebarMode, setActionSidebarMode] = useState<"expanded" | "collapsed" | "hidden">(() => {
    if (typeof window === "undefined") return "expanded";
    const saved = window.sessionStorage.getItem("signature-document-actions-mode");
    return saved === "collapsed" || saved === "hidden" ? saved : "expanded";
  });
  const shareLinkAppliedRef = useRef(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("signature-document-actions-mode", actionSidebarMode);
    }
  }, [actionSidebarMode]);

  // Refresh local statuses at the exact due/reset deadline, without polling the backend.
  useEffect(() => {
    const now = Date.now();
    const transitions = [
      ...documents.map((doc) => getSignatureWindow(doc.monthKey).dueAt.getTime() + 1),
      ...Object.values(signatures).flatMap((entries) =>
        entries
          .filter((entry) => entry.status === "Pending" && entry.note === SIGNATURE_DEADLINE_RESET_NOTE)
          .map((entry) => (getDeadlineResetExpiresAt(entry)?.getTime() ?? NaN) + 1)
      ),
    ].filter((time) => Number.isFinite(time) && time > now);
    const nextTransition = transitions.length ? Math.min(...transitions) : null;
    const timer = nextTransition === null
      ? null
      : window.setTimeout(
          () => setSignatureStatusClock(Date.now()),
          Math.min(2_147_483_647, Math.max(1, nextTransition - now))
        );
    const refreshClock = () => {
      if (!document.hidden) setSignatureStatusClock(Date.now());
    };
    window.addEventListener("focus", refreshClock);
    document.addEventListener("visibilitychange", refreshClock);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("focus", refreshClock);
      document.removeEventListener("visibilitychange", refreshClock);
    };
  }, [documents, signatures, signatureStatusClock]);

  useEffect(() => {
    if (!previewCase) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewCase(null);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [previewCase]);

  useEffect(() => {
    let alive = true;
    const loadAppeals = async () => {
      setAppealStatusVerified(false);
      try {
        const logs = await fetchAppealEvents(undefined, { forceRefresh: true });
        if (alive) {
          setAppealLogs(logs);
          setAppealStatusVerified(true);
        }
      } catch (error) {
        console.warn("Signature Center appeal logs failed", error);
        if (alive) setAppealStatusVerified(false);
      }
    };
    void loadAppeals();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const deadlines = buildAppealRequests(appealLogs).flatMap(request =>
      request.additionalRound && !request.additionalRound.submitted && request.additionalRound.expiresAt
        ? [Date.parse(request.additionalRound.expiresAt)] : []).filter(time => Number.isFinite(time) && time > Date.now());
    if (!deadlines.length) return;
    const timer = window.setTimeout(() => setAppealClock(Date.now()), Math.min(2_147_483_647, Math.min(...deadlines) - Date.now() + 25));
    return () => window.clearTimeout(timer);
  }, [appealLogs, appealClock]);

  useEffect(() => {
    let alive = true;
    const loadCoaching = async () => {
      try {
        const records = await fetchStoredCoachingRecords({ allowCache: false, forceRefresh: true });
        if (alive) { setCoachingRecords(records); setCoachingStatusVerified(true); }
      } catch {
        if (alive) setCoachingStatusVerified(false);
      }
    };
    void loadCoaching();
    window.addEventListener('qa-coaching-refresh', loadCoaching);
    window.addEventListener('qa-dashboard-data-refresh', loadCoaching);
    return () => {
      alive = false;
      window.removeEventListener('qa-coaching-refresh', loadCoaching);
      window.removeEventListener('qa-dashboard-data-refresh', loadCoaching);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        setLoading(true);
        setLoadMessage("");
        let currentAccounts = accounts;
        try {
          const { fetchStoredUserProfiles } = await import("./userRoleStore");
          const fresh = await fetchStoredUserProfiles({ requireFresh: true });
          if (fresh.length) {
            const byUsername = new Map(accounts.map(account => [account.username.trim().toLowerCase(), account]));
            for (const profile of fresh) byUsername.set(profile.username.trim().toLowerCase(), profile);
            currentAccounts = Array.from(byUsername.values());
          }
        } catch (error) {
          console.warn("Signature User refresh unavailable; retaining effective User directory", error);
        }
        const nextDocs = await loadCanonicalSignatureDocuments(currentAccounts);
        if (!alive) return;
        setDocuments(nextDocs);
        setSelectedDocumentId((current) =>
          current && nextDocs.some((document) => document.id === current) ? current : ""
        );
      } catch (error) {
        if (!alive) return;
        setLoadMessage(error instanceof Error ? error.message : "โหลดข้อมูล Signature ไม่สำเร็จ");
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [accounts]);

  useEffect(() => {
    let alive = true;
    const loadRemoteSignatures = async () => {
      try {
        const storedDocs = await fetchStoredSignatureDocuments();
        if (!alive) return;
        setSignatureResultVerified(true);
        setResultRevisionDocs(Object.fromEntries(storedDocs.flatMap(doc => {
          const index = doc.docId.indexOf("::");
          const scope = monthlyResultScope({ monthKey: doc.docId.slice(0, index), agentName: doc.docId.slice(index + 2) });
          return scope ? [[monthlyResultKey(scope), doc.resultRevision || ""]] : [];
        })));
        setResultLockedDocs(Object.fromEntries(storedDocs.filter(doc => doc.resultLockedAt || doc.confirmedAt)
          .map(doc => [doc.docId, doc.resultLockedAt || doc.confirmedAt || ""])));

        setSignatures((previous) => {
          const next = { ...previous };
          storedDocs.forEach((doc) => {
            if (doc.entries.length) {
              next[doc.docId] = doc.entries as SignatureEntry[];
            } else {
              delete next[doc.docId];
            }
          });
          return next;
        });

        setConfirmedDocs((previous) => {
          const next = { ...previous };
          storedDocs.forEach((doc) => {
            if (doc.confirmedAt) {
              next[doc.docId] = doc.confirmedAt;
            } else {
              delete next[doc.docId];
            }
          });
          return next;
        });
      } catch (error) {
        if (alive) setSignatureResultVerified(false);
        console.warn("Load remote signatures failed", error);
      }
    };
    void loadRemoteSignatures();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    writeSignatureStore(signatures);
  }, [signatures]);

  useEffect(() => {
    writeConfirmedStore(confirmedDocs);
  }, [confirmedDocs]);

  useEffect(() => {
    writeSignatureLibraryStore(signatureLibrary);
  }, [signatureLibrary]);

  const monthOptions = useMemo(() => Array.from(new Set(documents.map((item) => item.monthKey))).sort().reverse(), [documents]);
  const yearOptions = useMemo(
    () => Array.from(new Set(monthOptions.map((month) => month.slice(0, 4)).filter(Boolean))).sort().reverse(),
    [monthOptions]
  );

  useEffect(() => {
    if (shareLinkAppliedRef.current || !documents.length) return;
    const params = new URLSearchParams(window.location.search);
    const monthParam = params.get("month");
    const docParam = params.get("doc");
    if (monthParam) setSelectedMonth(monthParam);
    if (docParam && documents.some((doc) => doc.id === docParam)) {
      setSelectedDocumentId(docParam);
      setQueuePreviewDocumentId(docParam);
      setStatusFilter("all");
    }
    if (monthParam || docParam) shareLinkAppliedRef.current = true;
  }, [documents]);

  const pendingAppealCaseMap = useMemo(() => {
    return buildPendingSignatureAppealCaseMap(appealLogs);
  }, [appealLogs, appealClock]);

  const visibleDocuments = useMemo(() => {
    return documents.filter((doc) => canViewDocument(currentUser, doc, effectiveEntriesForDoc(doc, signatures)));
  }, [currentUser, documents, signatures]);

  const filteredDocuments = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return visibleDocuments.filter((doc) => {
      const entries = effectiveEntriesForDoc(doc, signatures);
      const signedCount = SIGNATURE_FLOW.filter((role) => Boolean(getCompletedEntry(entries, role))).length;
      const pendingRoles = getPendingRoles(entries);
      const isComplete = signedCount === SIGNATURE_FLOW.length;
      const timeline = getTimelineStatus(doc.monthKey);
      const statusMatch =
        statusFilter === "all" ||
        (statusFilter === "my-turn" && appealStatusVerified && !doc.cases.some(item => pendingAppealCaseMap.has(item.caseId)) &&
          pendingRoles.some((role) => canSignIdentity(currentUser, doc, role) && canSignRoleByDate(doc.monthKey, entries, role))) ||
        (statusFilter === "preview" && !confirmedDocs[doc.id] && !isHistoricalPaidPeriod(doc.monthKey)) ||
        (statusFilter === "ready" && doc.eligibleByScore && (coachingStatusVerified || doc.monthKey < COACHING_WORKFLOW_START) &&
          isPaymentReadyDocument(doc, entries, pendingAppealCaseMap, coachingRecords)) ||
        (statusFilter === "pending" && !isComplete) ||
        (statusFilter === "expired" && timeline === "Signature Deadline Passed" && !isComplete) ||
        (statusFilter === "appeal-pending" && doc.cases.some((item) => pendingAppealCaseMap.has(item.caseId)));
      const monthMatch = selectedMonth === "all" || doc.monthKey === selectedMonth;
      const keywordMatch =
        !keyword ||
        doc.agentName.toLowerCase().includes(keyword) ||
        getMonthlyDocumentRef(doc, documents).toLowerCase().includes(keyword) ||
        doc.documentHash.toLowerCase().includes(keyword) ||
        doc.monthKey.toLowerCase().includes(keyword) ||
        doc.monthLabel.toLowerCase().includes(keyword) ||
        doc.teamName.toLowerCase().includes(keyword) ||
        doc.seniorName.toLowerCase().includes(keyword) ||
        doc.supervisorName.toLowerCase().includes(keyword) ||
        doc.cases.some((item) =>
          item.caseId.toLowerCase().includes(keyword) ||
          item.inquiry.toLowerCase().includes(keyword) ||
          item.comment.toLowerCase().includes(keyword)
        );
      return statusMatch && monthMatch && keywordMatch;
    }).sort((a, b) => a.agentName.localeCompare(b.agentName, "th"));
  }, [appealStatusVerified, coachingStatusVerified, coachingRecords, confirmedDocs, currentUser, documents, pendingAppealCaseMap, search, selectedMonth, signatures, statusFilter, visibleDocuments]);

  const historyFilteredDocuments = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (!canMonitorDocument(currentUser, doc)) return false;

      const monthMatch = selectedMonth === "all" || doc.monthKey === selectedMonth;
      const keywordMatch =
        !keyword ||
        doc.agentName.toLowerCase().includes(keyword) ||
        getMonthlyDocumentRef(doc, documents).toLowerCase().includes(keyword) ||
        doc.documentHash.toLowerCase().includes(keyword) ||
        doc.monthKey.toLowerCase().includes(keyword) ||
        doc.monthLabel.toLowerCase().includes(keyword) ||
        doc.teamName.toLowerCase().includes(keyword) ||
        doc.seniorName.toLowerCase().includes(keyword) ||
        doc.supervisorName.toLowerCase().includes(keyword) ||
        doc.cases.some((item) =>
          item.caseId.toLowerCase().includes(keyword) ||
          item.inquiry.toLowerCase().includes(keyword) ||
          item.comment.toLowerCase().includes(keyword)
        );

      return monthMatch && keywordMatch;
    }).sort((a, b) => a.agentName.localeCompare(b.agentName, "th"));
  }, [currentUser, documents, search, selectedMonth]);

  const activeDocuments = documentView === "history" ? historyFilteredDocuments : filteredDocuments;
  const workspaceDocuments = useMemo(() => {
    return activeDocuments.filter((doc) => {
      const entries = effectiveEntriesForDoc(doc, signatures);
      const docStatus = getWorkspaceStatus(doc, entries, new Date(signatureStatusClock));
      const yearMatch = selectedYear === "all" || doc.monthKey.startsWith(`${selectedYear}-`);
      const quickMatch = quickFilter === "all" || docStatus === quickFilter;
      return yearMatch && quickMatch;
    }).sort((a, b) => {
      const dateDiff = getDocumentAuditSortTime(a) - getDocumentAuditSortTime(b);
      if (dateDiff) return dateDiff;
      return a.agentName.localeCompare(b.agentName, "th");
    });
  }, [activeDocuments, quickFilter, selectedYear, signatures, signatureStatusClock]);

  const workspaceSummary = useMemo(() => {
    const counts = {
      total: workspaceDocuments.length,
      pending: 0,
      signed: 0,
      expired: 0,
      inProgress: 0,
    };
    workspaceDocuments.forEach((doc) => {
      const status = getWorkspaceStatus(doc, effectiveEntriesForDoc(doc, signatures), new Date(signatureStatusClock));
      if (status === "pending") counts.pending += 1;
      if (status === "signed") counts.signed += 1;
      if (status === "expired") counts.expired += 1;
      if (status === "in-progress") counts.inProgress += 1;
    });
    return counts;
  }, [signatures, signatureStatusClock, workspaceDocuments]);

  useEffect(() => {
    setCurrentPage(1);
  }, [documentView, quickFilter, search, selectedMonth, selectedYear, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(workspaceDocuments.length / rowsPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pagedWorkspaceDocuments = useMemo(() => {
    const start = (safeCurrentPage - 1) * rowsPerPage;
    return workspaceDocuments.slice(start, start + rowsPerPage);
  }, [rowsPerPage, safeCurrentPage, workspaceDocuments]);

  const groupedWorkspaceDocuments = useMemo(() => {
    const groups = new Map<string, SignatureDocument[]>();
    pagedWorkspaceDocuments.forEach((doc) => {
      const group = groups.get(doc.monthKey) || [];
      group.push(doc);
      groups.set(doc.monthKey, group);
    });
    return Array.from(groups.entries()).map(([monthKey, items]) => ({
      monthKey,
      monthLabel: getMonthLabel(monthKey),
      items,
    }));
  }, [pagedWorkspaceDocuments]);

  const clearWorkspaceFilters = () => {
    setSearch("");
    setSelectedMonth("all");
    setSelectedYear("all");
    setStatusFilter("all");
    setQuickFilter("all");
    setCurrentPage(1);
  };

  const openWorkspaceDetail = (docId: string) => {
    setSelectedDocumentId(docId);
    if (documentView === "queue") setQueuePreviewDocumentId(docId);
    setWorkspaceDetailOpen(true);
    window.setTimeout(() => {
      workspaceDetailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const isQaUser = currentUser.role === "Quality Assurance";
  const monitorTitle = isQaUser ? "QA Monitor" : "ประวัติของฉัน";
  const monitorDescription = isQaUser
    ? "แสดงเอกสารที่ QA คนนี้รับผิดชอบ พร้อมสถานะว่าใครเซ็นแล้วและใครยังเหลือ"
    : "แสดงเฉพาะเอกสารที่เกี่ยวข้องกับสิทธิ์ของคุณเท่านั้น";

  const selectedMonthAllDocs = useMemo(() => {
    if (selectedMonth === "all") return [];
    return documents.filter((doc) => doc.monthKey === selectedMonth);
  }, [documents, selectedMonth]);

  // Read-only integrity check on Darunee October's previously recorded images.
  // Do not silently convert a transparent PNG into a valid Signed status.
  useEffect(() => {
    let active = true;
    const targets = documents.filter(doc => isDaruneeOctober(doc.monthKey, doc.agentName));
    if (!targets.length) return;
    void Promise.all(targets.map(async doc => {
      const entries = effectiveEntriesForDoc(doc, signatures);
      const checks = await Promise.all(SIGNATURE_FLOW.map(async role => {
        const signed = getSignedEntry(entries, role);
        return [role, Boolean(signed && await signatureImageContainsInk(signed.signatureDataUrl || ""))] as const;
      }));
      return [doc.id, Object.fromEntries(checks)] as const;
    })).then(items => {
      if (active) setMonthlyInkIntegrity(Object.fromEntries(items));
    }).catch(error => console.warn("Monthly ink integrity verification failed", error));
    return () => { active = false; };
  }, [documents, signatures]);

  // Read-only audit: show why a monthly evaluated agent is absent from Payment.
  // This never changes signature, coaching, appeal, recipient, or payment data.
  const selectedMonthPaymentAudit = useMemo(() => {
    if (selectedMonth === "all") return [];
    return selectedMonthAllDocs.map(doc => {
      const reasons = paymentExclusionReasons(
        doc, effectiveEntriesForDoc(doc, signatures), pendingAppealCaseMap,
        coachingRecords, coachingStatusVerified, appealStatusVerified, currentUser,
      );
      if (isDaruneeOctober(doc.monthKey, doc.agentName) &&
          getSignedEntry(effectiveEntriesForDoc(doc, signatures), "Agent") &&
          monthlyInkIntegrity[doc.id]?.Agent === false) {
        reasons.push("Agent มีบันทึก Signed แต่ไฟล์ภาพลายเซ็นว่าง ต้องรีเซ็ตและให้เจ้าตัวเซ็นใหม่");
      }
      return { doc, reasons };
    }).filter(item => item.reasons.length > 0);
  }, [appealStatusVerified, coachingRecords, coachingStatusVerified, currentUser, monthlyInkIntegrity, pendingAppealCaseMap, selectedMonth, selectedMonthAllDocs, signatures]);

  const selectedMonthPaymentDocs = useMemo(() => {
    if (selectedMonth === "all" || !appealStatusVerified || (!coachingStatusVerified && selectedMonth >= COACHING_WORKFLOW_START)) return [];
    return documents
      .filter((doc) => doc.monthKey === selectedMonth)
      .filter((doc) => canExportMonthlyPaymentDocument(currentUser, doc))
      .filter((doc) => isPaymentReadyDocument(doc, effectiveEntriesForDoc(doc, signatures), pendingAppealCaseMap, coachingRecords));
  }, [appealStatusVerified, coachingStatusVerified, coachingRecords, currentUser, documents, pendingAppealCaseMap, selectedMonth, signatures]);

  const selectedMonthExportDocs = useMemo(() => {
    if (selectedMonth === "all") return [];
    return selectedMonthPaymentDocs;
  }, [selectedMonth, selectedMonthPaymentDocs]);

  // A late October signature belongs to the NEXT payment cycle, not a
  // retroactively backdated October document. Keep its original document ID.
  const selectedMonthCarryOverDocs = useMemo(() => {
    if (selectedMonth === "all" || !appealStatusVerified ||
        (!coachingStatusVerified && selectedMonth >= COACHING_WORKFLOW_START)) return [];
    return documents
      // Deferred recipients from only the preceding performance month;
      // historical records cannot reappear many months later.
      .filter(doc => doc.monthKey === shiftPaymentMonth(selectedMonth, -1) &&
        !isHistoricalPaidPeriod(doc.monthKey))
      .filter(doc => canExportMonthlyPaymentDocument(currentUser, doc))
      .filter(doc => {
        const entries = effectiveEntriesForDoc(doc, signatures);
        return isLateSignedDocument(doc, entries, pendingAppealCaseMap, coachingRecords) &&
          lateSignaturePaymentCycle(doc, entries, coachingRecords) === selectedMonth;
      })
      .map(doc => ({
        ...doc,
        carryOverFrom: doc.monthKey,
        paymentCycle: selectedMonth,
      }));
  }, [appealStatusVerified, coachingStatusVerified, coachingRecords, currentUser, documents, pendingAppealCaseMap, selectedMonth, signatures]);

  // The existing buttons export the payment cycle, not just the performance
  // month. Only verified preceding-month carry-over can enter this cycle.
  const selectedMonthPaymentExportDocs = useMemo(() => {
    if (selectedMonth === "all") return [];
    return paymentCycleIncentiveDocuments(selectedMonth, [...selectedMonthExportDocs, ...selectedMonthCarryOverDocs]);
  }, [selectedMonth, selectedMonthExportDocs, selectedMonthCarryOverDocs]);

  const selectedMonthLateSignedDocs = useMemo(() => {
    if (selectedMonth === "all" || !appealStatusVerified || (!coachingStatusVerified && selectedMonth >= COACHING_WORKFLOW_START)) return [];
    return documents
      .filter((doc) => doc.monthKey === selectedMonth)
      .filter((doc) => canExportMonthlyPaymentDocument(currentUser, doc))
      .filter((doc) => isLateSignedDocument(doc, effectiveEntriesForDoc(doc, signatures), pendingAppealCaseMap, coachingRecords));
  }, [appealStatusVerified, coachingStatusVerified, coachingRecords, currentUser, documents, pendingAppealCaseMap, selectedMonth, signatures]);

  const rolePendingCounts = useMemo(() => {
    const counts: Record<SignRole, number> = { QA: 0, Supervisor: 0, Senior: 0, Agent: 0 };
    if (!appealStatusVerified) return counts;
    const sourceDocs = documents
      .filter((doc) => selectedMonth === "all" || doc.monthKey === selectedMonth)
      .filter((doc) => canMonitorDocument(currentUser, doc));

    sourceDocs.forEach((doc) => {
      if (!isAfterAppealPeriod(doc.monthKey)) return;
      if (doc.cases.some((item) => pendingAppealCaseMap.has(item.caseId))) return;
      const entries = effectiveEntriesForDoc(doc, signatures);
      getPendingRoles(entries).forEach((role) => {
        if (currentUser.role !== "Quality Assurance" && !canSignIdentity(currentUser, doc, role)) return;
        counts[role] += 1;
      });
    });

    return counts;
  }, [appealStatusVerified, currentUser, documents, pendingAppealCaseMap, selectedMonth, signatures]);

  useEffect(() => {
    if (!appealStatusVerified || !documents.length || !accounts.length) return;
    let alive = true;

    const syncResignedUserWaivers = async () => {
      const updates = new Map<string, SignatureEntry[]>();

      for (const document of documents) {
        if (isHistoricalPaidPeriod(document.monthKey) || !isAfterAppealPeriod(document.monthKey)) continue;
        if (document.cases.some((item) => pendingAppealCaseMap.has(item.caseId))) continue;

        const account = findAccountForAgent(accounts, document.agentName);
        if (!account || !isResignedAccountForAutoWaiver(account)) continue;

        const entries = effectiveEntriesForDoc(document, signatures);
        if (getSignedEntry(entries, "Agent")) continue;
        if (!( ["QA", "Supervisor", "Senior"] as SignRole[]).every((role) => Boolean(getSignedEntry(entries, role)))) continue;

        const resignationDate = getAccountSuspensionDate(account);
        const existingWaiver = getWaivedEntry(entries, "Agent");
        const waiverEntry: SignatureEntry = {
          role: "Agent",
          signerName: document.agentName,
          signedBy: "",
          signedAt: "",
          status: "Waived",
          note: AUTO_RESIGNED_WAIVER_NOTE,
          waiverReason: normalizeText(account.suspendReason) || "Resigned",
          waivedBy: AUTO_RESIGNED_WAIVER_SIGNER,
          waivedAt: getAutomaticWaiverEffectiveAt(account, entries),
          resignationDate,
        };

        if (
          existingWaiver &&
          existingWaiver.note === waiverEntry.note &&
          existingWaiver.waiverReason === waiverEntry.waiverReason &&
          existingWaiver.waivedAt === waiverEntry.waivedAt &&
          existingWaiver.resignationDate === waiverEntry.resignationDate
        ) continue;

        const nextEntries = [...entries.filter((entry) => entry.role !== "Agent"), waiverEntry];
        try {
          await persistDocumentSignatures(document.id, nextEntries, confirmedDocs[document.id] || "");
          updates.set(document.id, nextEntries);
        } catch (error) {
          console.warn(`Auto sync resigned waiver failed for ${document.agentName}`, error);
        }
      }

      if (!alive || !updates.size) return;
      setSignatures((previous) => {
        const next = { ...previous };
        updates.forEach((entries, documentId) => {
          next[documentId] = entries;
        });
        return next;
      });
    };

    void syncResignedUserWaivers();
    return () => {
      alive = false;
    };
  }, [accounts, appealStatusVerified, confirmedDocs, documents, pendingAppealCaseMap, signatures]);

  const selectedMonthTotalDocs = selectedMonthAllDocs.length;

  // Keep the current performance-month count separate from carry-over.
  const selectedMonthReportOnTimeDocs = selectedMonthPaymentExportDocs.filter(doc =>
    doc.monthKey === selectedMonth && !doc.carryOverFrom);
  const canGenerateMonthlyPayment = canExportMonthlyPayment(currentUser) && selectedMonth !== "all" &&
    (selectedMonthPaymentExportDocs.length > 0 || Boolean(finalMonthCloseout(selectedMonth)));

  const selectedDocumentSource = selectedDocumentId
    ? documents.find((item) => item.id === selectedDocumentId) || null
    : null;
  const selectedEvaluationHold = selectedDocumentSource ? evaluationScopeHold(evaluationActivity, [selectedDocumentSource.agentName], [selectedDocumentSource.monthKey]) : null;
  const selectedDocument = selectedDocumentSource && !selectedEvaluationHold ? sortSignatureDocumentCases(selectedDocumentSource) : null;
  const selectedEntries = selectedDocument ? effectiveEntriesForDoc(selectedDocument, signatures) : [];
  const selectedAgentAccount = selectedDocument ? findAccountForAgent(accounts, selectedDocument.agentName, selectedDocument.agentId) : undefined;
  const selectedAgentUsesAutoWaiver = isResignedAccountForAutoWaiver(selectedAgentAccount);
  const selectedDocumentRef = selectedDocument ? getMonthlyDocumentRef(selectedDocument, documents) : "";
  const mySignedRoles = selectedDocument
    ? SIGNATURE_FLOW.filter((role) => {
        const signed = getSignedEntry(selectedEntries, role);
        return Boolean(signed) && canSignIdentity(currentUser, selectedDocument, role);
      })
    : [];
  const selectedPendingAppeals = selectedDocument
    ? selectedDocument.cases.filter((item) => pendingAppealCaseMap.has(item.caseId))
    : [];
  const hasPendingAppeal = !appealStatusVerified || selectedPendingAppeals.length > 0;
  const pendingRoles = getPendingRoles(selectedEntries);
  const lastSignedRole = [...SIGNATURE_FLOW].reverse().find((role) => Boolean(getSignedEntry(selectedEntries, role)));
  const signedCount = SIGNATURE_FLOW.filter(role => {
    if (!getCompletedEntry(selectedEntries, role)) return false;
    if (!selectedDocument || !isDaruneeOctober(selectedDocument.monthKey, selectedDocument.agentName)) return true;
    if (role === "Senior" && !isAssignedSeniorSignature(selectedDocument, getSignedEntry(selectedEntries, "Senior"))) return false;
    if (role === "Agent" && monthlyInkIntegrity[selectedDocument.id]?.Agent !== true) return false;
    return true;
  }).length;
  const isComplete = Boolean(selectedDocument && signedCount === SIGNATURE_FLOW.length);
  const selectedCoachingStatus = selectedDocument ? monthlyCoachingPaymentStatus(selectedDocument.monthKey, selectedDocument.agentName, coachingRecords, selectedDocument.agentId) : null;
  const selectedCoachingVerified = coachingStatusVerified || Boolean(selectedDocument && selectedDocument.monthKey < COACHING_WORKFLOW_START);
  const readyForIncentive = Boolean(selectedDocument?.eligibleByScore && isComplete && !hasPendingAppeal && selectedCoachingVerified && selectedCoachingStatus?.onTime);
  const previewConfirmed = Boolean(selectedDocument && (confirmedDocs[selectedDocument.id] || isHistoricalPaidPeriod(selectedDocument.monthKey)));
  const workflowReadyToSign = Boolean(
    selectedDocument &&
    !hasPendingAppeal &&
    (previewConfirmed || isAfterAppealPeriod(selectedDocument.monthKey))
  );
  const confirmAvailable = Boolean(
    selectedDocument &&
    !previewConfirmed &&
    signatureResultVerified &&
    !hasPendingAppeal &&
    isAfterAppealPeriod(selectedDocument.monthKey) &&
    canSignIdentity(currentUser, selectedDocument, "Agent")
  );
  const confirmBlockedReason = selectedDocument && !previewConfirmed
    ? !signatureResultVerified
      ? "Monthly Result Status Verification Failed. Refresh before acknowledging."
      : !appealStatusVerified
      ? "Score Verification Failed. Refresh before acknowledging."
      : hasPendingAppeal
      ? "Appeal in Progress. Acknowledgment is unavailable until the appeal is complete."
      : !isAfterAppealPeriod(selectedDocument.monthKey)
        ? (finalMonthCloseout(selectedDocument.monthKey) ? "December Closeout: Acknowledgment Opens 30 Dec 2026" : "Acknowledgment Opens After the 10th of the Following Month")
        : !canSignIdentity(currentUser, selectedDocument, "Agent")
          ? "Only the Evaluated Agent Can Acknowledge Results"
          : ""
    : "";
  const timeline = selectedDocument ? getTimelineStatus(selectedDocument.monthKey) : "-";

  const getSavedSignatureKey = (role: SignRole) => {
    const identity = currentUser.username || currentUser.email || currentUser.agentName || currentUser.displayName;
    return `${compactPerson(identity)}::${role}`;
  };
  const signatureLibraryIdentity = compactPerson(
    currentUser.username || currentUser.email || currentUser.agentName || currentUser.displayName
  );

  useEffect(() => {
    if (!signatureLibraryIdentity) return;
    let alive = true;
    Promise.all(
      SIGNATURE_FLOW.map(async (role) => {
        const key = `${signatureLibraryIdentity}::${role}`;
        const signatureDataUrl = await fetchStoredSignatureLibraryEntry(key);
        return [key, signatureDataUrl] as const;
      })
    )
      .then((entries) => {
        if (!alive) return;
        const remoteLibrary = Object.fromEntries(entries.filter(([, dataUrl]) => Boolean(dataUrl)));
        if (!Object.keys(remoteLibrary).length) return;
        setSignatureLibrary((previous) => ({ ...previous, ...remoteLibrary }));
      })
      .catch((error) => {
        console.warn("Load remote signature library failed; using the saved signature from this browser.", error);
      });
    return () => {
      alive = false;
    };
  }, [signatureLibraryIdentity]);

  const saveSignatureToLibrary = async (role: SignRole, signatureDataUrl: string) => {
    const libraryKey = getSavedSignatureKey(role);
    setSignatureLibrary((previous) => ({
      ...previous,
      [libraryKey]: signatureDataUrl,
    }));
    try {
      await saveStoredSignatureLibraryEntry(libraryKey, signatureDataUrl);
      return true;
    } catch (error) {
      console.warn("Save remote signature library failed", error);
      window.alert("บันทึกลายเซ็นในเอกสารแล้ว แต่ซิงก์ลายเซ็นสำหรับใช้ครั้งต่อไปไม่สำเร็จ ระบบจะเก็บไว้ใน Browser นี้ก่อน");
      return false;
    }
  };

  const createSignatureShareLink = (doc: SignatureDocument, role?: SignRole | null) => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", "signature-center");
    url.searchParams.set("month", doc.monthKey);
    url.searchParams.set("doc", doc.id);
    if (role) url.searchParams.set("role", role);
    else url.searchParams.delete("role");
    return url.toString();
  };

  const summary = useMemo(() => {
    let complete = 0;
    let pending = 0;
    let ready = 0;
    let myTurn = 0;
    visibleDocuments.forEach((doc) => {
      const entries = effectiveEntriesForDoc(doc, signatures);
      const count = SIGNATURE_FLOW.filter((role) => Boolean(getCompletedEntry(entries, role))).length;
      const pendingRoles = getPendingRoles(entries);
      if (count === SIGNATURE_FLOW.length) complete += 1;
      else pending += 1;
      const appealResolved = appealStatusVerified && !doc.cases.some((item) => pendingAppealCaseMap.has(item.caseId));
      if (appealResolved && doc.eligibleByScore && (coachingStatusVerified || doc.monthKey < COACHING_WORKFLOW_START) &&
          isPaymentReadyDocument(doc, entries, pendingAppealCaseMap, coachingRecords)) ready += 1;
      if (appealResolved && pendingRoles.some((role) => canSignIdentity(currentUser, doc, role) && canSignRoleByDate(doc.monthKey, entries, role))) myTurn += 1;
    });
    return { total: visibleDocuments.length, complete, pending, ready, myTurn };
  }, [appealStatusVerified, coachingStatusVerified, coachingRecords, currentUser, pendingAppealCaseMap, signatures, visibleDocuments]);

  const assertAppealsResolved = async (targetDocuments: SignatureDocument[]) => {
    await assertEvaluationScopeComplete([...new Set(targetDocuments.map(row => row.agentName))], [...new Set(targetDocuments.map(row => row.monthKey))]);
    let logs: UsageLogEvent[];
    try {
      logs = await fetchAppealEvents(undefined, { forceRefresh: true });
    } catch (error) {
      setAppealStatusVerified(false);
      throw new SignatureAppealHoldError("Score Verification Failed. Refresh and try again.");
    }
    setAppealLogs((previous) => JSON.stringify(previous) === JSON.stringify(logs) ? previous : logs);
    setAppealStatusVerified(true);
    const pending = buildPendingSignatureAppealCaseMap(logs);
    if (targetDocuments.some((doc) => !isHistoricalPaidPeriod(doc.monthKey) &&
      doc.cases.some((item) => pending.has(item.caseId)))) {
      throw new SignatureAppealHoldError("Appeal in Progress. Wait for QA review or the additional submission window to close before acknowledgment, signatures or payment export.");
    }
    if (signatureAppealReviewKey(appealLogs, targetDocuments) !== signatureAppealReviewKey(logs, targetDocuments)) {
      setAppealStatusVerified(false);
      throw new SignatureAppealHoldError("Appeal Results Updated. Refresh and review the latest scores before continuing.");
    }
  };

  const persistDocumentSignatures = async (docId: string, entries: SignatureEntry[], confirmedAt = "") => {
    const document = documents.find((item) => item.id === docId);
    if (!document) throw new SignatureAppealHoldError("ไม่พบเอกสาร กรุณากดอัปเดตข้อมูล");
    await assertAppealsResolved([document]);
    await saveStoredSignatureDocument(docId, entries, confirmedAt);
  };

  const confirmPreview = async () => {
    if (!selectedDocument || !confirmAvailable || hasPendingAppeal) return;
    const confirmedAt = new Date().toISOString();
    try {
      await assertAppealsResolved([selectedDocument]);
      await saveStoredSignatureConfirm(selectedDocument.id, confirmedAt, {
        expectedRevision: resultRevisionDocs[monthlyResultKey({ agentName: selectedDocument.agentName, monthKey: selectedDocument.monthKey })] || "", confirmedBy: currentUser.username,
      });
      setResultLockedDocs(previous => ({ ...previous, [selectedDocument.id]: previous[selectedDocument.id] || confirmedAt }));
      setConfirmedDocs((previous) => ({
        ...previous,
        [selectedDocument.id]: confirmedAt,
      }));
    } catch (error) {
      console.warn("Save remote signature confirm failed", error);
      window.alert(error instanceof Error ? error.message : "บันทึกการยืนยันรับทราบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    }
  };

  const saveDrawnSignature = async (role: SignRole, signatureDataUrl: string, saveToSavedLibrary = false) => {
    if (!selectedDocument) return false;
    if (hasPendingAppeal) return false;
    if (!canSignIdentity(currentUser, selectedDocument, role)) {
      window.alert("เซ็นแทนกันไม่ได้ กรุณาให้เจ้าของลายเซ็นตาม Role เป็นผู้ลงนามเอง");
      return false;
    }
    if (!await signatureImageContainsInk(signatureDataUrl)) {
      window.alert("ภาพลายเซ็นว่างหรือไม่ถูกต้อง กรุณาวาดใหม่ก่อนบันทึก");
      return false;
    }
    const entries = effectiveEntriesForDoc(selectedDocument, signatures);
    const existingSigned = getSignedEntry(entries, role);
    const nextEntry: SignatureEntry = {
      role,
      signerName: getRoleSigner(selectedDocument, role),
      status: "Signed",
      signedBy: currentUser.displayName || currentUser.username,
      signedAt: new Date().toISOString(),
      note: existingSigned ? "Signature image corrected; current signing date used" : undefined,
      previousSignerEvidence: existingSigned ? {
        signerName: existingSigned.signerName,
        signedBy: existingSigned.signedBy,
        signedAt: existingSigned.signedAt,
      } : entries.find(item => item.role === role)?.previousSignerEvidence,
      signatureDataUrl,
    };

    const nextEntries = [...entries.filter((entry) => entry.role !== role), nextEntry];
    try {
      await persistDocumentSignatures(selectedDocument.id, nextEntries, confirmedDocs[selectedDocument.id] || "");
    } catch (error) {
      console.warn("Save remote signature failed", error);
      window.alert(error instanceof SignatureAppealHoldError ? error.message : "บันทึกลายเซ็นไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      return false;
    }

    if (saveToSavedLibrary) {
      await saveSignatureToLibrary(role, signatureDataUrl);
    }

    setSignatures((previous) => {
      return {
        ...previous,
        [selectedDocument.id]: nextEntries,
      };
    });
    return true;
  };

  const signRole = async (role: SignRole, signatureDataUrl?: string, saveToSavedLibrary = false) => {
    if (!selectedDocument) return false;
    if (hasPendingAppeal) return false;
    if (!isAfterAppealPeriod(selectedDocument.monthKey)) return false;
    if (!canSignIdentity(currentUser, selectedDocument, role)) return false;
    const entries = effectiveEntriesForDoc(selectedDocument, signatures);
    if (!canSignRoleByDate(selectedDocument.monthKey, entries, role)) return false;
    if (getCompletedEntry(entries, role)) return false;
    if (role === "Agent" && !previewConfirmed) {
      window.alert("Agent ต้องกดยืนยันรับทราบข้อมูลก่อน จึงจะสามารถลงนามในเอกสารของตัวเองได้");
      return false;
    }
    if (!await signatureImageContainsInk(signatureDataUrl || "")) {
      window.alert("ภาพลายเซ็นว่างหรือไม่ถูกต้อง กรุณาวาดลายเซ็นใหม่");
      return false;
    }

    const signerName = getRoleSigner(selectedDocument, role);
    const nextEntry: SignatureEntry = {
      role,
      signerName,
      status: "Signed",
      signedBy: currentUser.displayName || currentUser.username,
      signedAt: new Date().toISOString(),
      previousSignerEvidence: entries.find(entry => entry.role === role)?.previousSignerEvidence,
      signatureDataUrl,
    };

    const nextEntries = [...entries.filter((entry) => entry.role !== role), nextEntry];
    try {
      await persistDocumentSignatures(selectedDocument.id, nextEntries, confirmedDocs[selectedDocument.id] || "");
    } catch (error) {
      console.warn("Save remote signature failed", error);
      window.alert(error instanceof SignatureAppealHoldError ? error.message : "บันทึกลายเซ็นไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      return false;
    }

    if (signatureDataUrl && saveToSavedLibrary) {
      await saveSignatureToLibrary(role, signatureDataUrl);
    }

    setSignatures((previous) => {
      return {
        ...previous,
        [selectedDocument.id]: nextEntries,
      };
    });
    return true;
  };

  const openSignaturePad = (role: SignRole) => {
    if (!selectedDocument) return;
    if (hasPendingAppeal) return;
    if (role === "Agent" && !previewConfirmed && !getSignedEntry(selectedEntries, "Agent")) {
      window.alert("กรุณากดยืนยันรับทราบข้อมูลก่อน แล้วจึงกดเซ็นในช่อง Agent ผู้ถูกประเมิน");
      return;
    }
    setSigningRole(role);
  };

  const resetSignatureRole = async (role: SignRole) => {
    if (!selectedDocument || isHistoricalPaidPeriod(selectedDocument.monthKey)) return;
    if (getTimelineStatus(selectedDocument.monthKey) !== "Signature Deadline Passed") return;
    if (currentUser.role !== "Quality Assurance") return;
    const prior = getSignedEntry(selectedEntries, role);
    if (isDaruneeOctober(selectedDocument.monthKey,selectedDocument.agentName) && prior &&
        !window.confirm("รีเซ็ตลายเซ็นเดิมและให้เจ้าของลงนามใหม่ตามเวลาจริง? หากเซ็นหลังวันที่ 15 จะเข้ารอบจ่ายถัดไปตามเงื่อนไข")) return;
    const resetAt = new Date().toISOString();
    const resetEntry: SignatureEntry = {
      role,
      signerName: getRoleSigner(selectedDocument, role),
      signedBy: "",
      signedAt: "",
      status: "Pending",
      note: SIGNATURE_DEADLINE_RESET_NOTE,
      resetBy: currentUser.displayName || currentUser.username,
      resetAt,
      previousSignerEvidence: prior ? {
        signerName: prior.signerName,
        signedBy: prior.signedBy,
        signedAt: prior.signedAt,
      } : selectedEntries.find(entry => entry.role === role)?.previousSignerEvidence,
    };
    const nextEntriesForRemote = [...selectedEntries.filter((entry) => entry.role !== role), resetEntry];

    try {
      if (role === "Agent") {
        await clearStoredSignatureConfirm(selectedDocument.id, nextEntriesForRemote);
      } else {
        await persistDocumentSignatures(selectedDocument.id, nextEntriesForRemote, confirmedDocs[selectedDocument.id] || "");
      }
    } catch (error) {
      console.warn("Reset role signature failed", error);
      window.alert("รีเซ็ตลายเซ็นไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      return;
    }

    setSignatures((previous) => {
      return {
        ...previous,
        [selectedDocument.id]: nextEntriesForRemote,
      };
    });
    if (role === "Agent") {
      setConfirmedDocs((previous) => {
        const next = { ...previous };
        delete next[selectedDocument.id];
        return next;
      });
    }
  };

  const copySelectedDocumentShareLink = async () => {
    if (!selectedDocument) return;
    const link = createSignatureShareLink(selectedDocument, null);
    try {
      await navigator.clipboard.writeText(link);
      setShareMessage("คัดลอก Share Link แล้ว");
    } catch {
      window.prompt("คัดลอก Share Link นี้", link);
      setShareMessage("แสดง Share Link สำหรับคัดลอกแล้ว");
    }
    window.setTimeout(() => setShareMessage(""), 3000);
  };

  const copyNextSignerAlert = async () => {
    if (!selectedDocument) return;
    const entries = effectiveEntriesForDoc(selectedDocument, signatures);
    const pendingRoles = getPendingRoles(entries);
    const latestStatus = pendingRoles.length
      ? `${SIGNATURE_FLOW.length - pendingRoles.length}/4 Roles Signed`
      : "All Signatures Completed";

    const text = pendingRoles.length
      ? [
          "แจ้งเตือนลงนามเอกสาร QA Incentive",
          "",
          `เดือน: ${selectedDocument.monthLabel}`,
          `Agent: ${selectedDocument.agentName}`,
          "",
          `Latest Status: ${latestStatus}`,
          "ผู้ที่ยังต้องลงนาม:",
          ...pendingRoles.map((role) => `- ${roleThaiLabel(role)}: ${getRoleSigner(selectedDocument, role)}`),
          "",
          "กดลิงก์นี้เพื่อเปิดเอกสาร:",
          createSignatureShareLink(selectedDocument, null),
          "",
          "รบกวนเข้าระบบ Signature Center เพื่อลงนามค่ะ/ครับ",
        ].join("\n")
      : [
          "แจ้งเตือนลงนามเอกสาร QA Incentive",
          "",
          `เดือน: ${selectedDocument.monthLabel}`,
          `Agent: ${selectedDocument.agentName}`,
          "",
          "Latest Status: All Signatures Completed",
          "",
          "กดลิงก์นี้เพื่อเปิดเอกสาร:",
          createSignatureShareLink(selectedDocument, null),
        ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setShareMessage("Copy Reminder Messageแล้ว");
    } catch {
      window.prompt("คัดลอกข้อความนี้เพื่อแจ้งเตือน", text);
      setShareMessage("แสดงข้อความแจ้งเตือนสำหรับคัดลอกแล้ว");
    }

    window.setTimeout(() => setShareMessage(""), 3000);
  };

  const shareSignatureStatus = async () => {
    if (!selectedDocument) return;
    const entries = effectiveEntriesForDoc(selectedDocument, signatures);
    const lines = SIGNATURE_FLOW.map((role) => {
      const signed = getSignedEntry(entries, role);
      const waived = getWaivedEntry(entries, role);
      return `${signed || waived ? "✓" : "❌"} ${roleThaiLabel(role)}: ${waived ? "ยกเว้นลายเซ็น – ลาออก" : signed ? signed.signerName : "ยังไม่ลงนาม"}`;
    });
    const pendingLines = SIGNATURE_FLOW
      .filter((role) => !getCompletedEntry(entries, role))
      .map((role) => `- ${roleThaiLabel(role)}: ${getRoleSigner(selectedDocument, role)}`);

    const text = [
      `เอกสาร Signature เดือน ${selectedDocument.monthLabel}`,
      `Agent: ${selectedDocument.agentName}`,
      "",
      "Signature Status:",
      ...lines,
      "",
      pendingLines.length ? "Awaiting Signatures:" : "Status: All Signatures Completed",
      ...(pendingLines.length ? pendingLines : []),
      "",
      pendingLines.length
        ? "รบกวนผู้ที่ยังไม่ลงนาม เข้าระบบเพื่อเซ็นเอกสารให้เรียบร้อยค่ะ/ครับ"
        : "All Signatures Completed",
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setShareMessage("คัดลอกข้อความแชร์แล้ว");
    } catch {
      window.prompt("คัดลอกข้อความนี้เพื่อแชร์", text);
      setShareMessage("แสดงข้อความสำหรับคัดลอกแล้ว");
    }

    window.setTimeout(() => setShareMessage(""), 3000);
  };

  const resetDocument = async () => {
    if (!selectedDocument || isHistoricalPaidPeriod(selectedDocument.monthKey)) return;
    try {
      await clearStoredSignatureConfirm(selectedDocument.id, []);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "รีเซ็ตเอกสารไม่สำเร็จ กรุณาลองอีกครั้ง");
      return;
    }
    setSignatures((previous) => {
      const next = { ...previous };
      delete next[selectedDocument.id];
      return next;
    });
    setConfirmedDocs((previous) => {
      const next = { ...previous };
      delete next[selectedDocument.id];
      return next;
    });
  };

  const generatePdf = async () => {
    if (!selectedDocument) return;
    try { await assertEvaluationScopeComplete([selectedDocument.agentName], [selectedDocument.monthKey]); }
    catch (error) { window.alert(error instanceof Error ? error.message : "Evaluation status could not be verified."); return; }
    {
      // The Signature Center button uses this shared renderer as its only active
      // Final Signed PDF path. Keep the legacy inline renderer below unreachable
      // until it can be removed without changing unrelated generated PDFs.
      const sharedEntries = effectiveEntriesForDoc(selectedDocument, signatures);
      const sharedIncentive = getDocumentIncentive(selectedDocument);
      const sharedDocumentRef = getMonthlyDocumentRef(selectedDocument, documents);
      const sharedResult = await renderFinalSignedPdf({
        document: selectedDocument,
        entries: sharedEntries,
        incentive: sharedIncentive,
        documentRef: sharedDocumentRef,
        roleSignerNames: {
          QA: getRoleSigner(selectedDocument, "QA"),
          Supervisor: getRoleSigner(selectedDocument, "Supervisor"),
          Senior: getRoleSigner(selectedDocument, "Senior"),
          Agent: getRoleSigner(selectedDocument, "Agent"),
        },
      });
      try { await assertEvaluationScopeComplete([selectedDocument.agentName], [selectedDocument.monthKey]); }
      catch (error) { window.alert(error instanceof Error ? error.message : "Evaluation status could not be verified."); return; }
      downloadBlob(sharedResult.pdf.output("blob"), sharedResult.fileName);
      setPdfMessage(`Generated ${sharedResult.fileName}`);
      window.setTimeout(() => setPdfMessage(""), 3500);
      return;
    }
    const entries = effectiveEntriesForDoc(selectedDocument, signatures);
    const individualIncentive = getDocumentIncentive(selectedDocument);
    const needMoreToTarget = Math.max(CASE_TARGET - selectedDocument.caseCount, 0);
    const pdf = new jsPDF({ unit: "mm", format: "a4" });

    try {
      registerTHSarabunNew(pdf);
      pdf.setFont("THSarabunNew", "normal");
    } catch {}

    {
      const pageW = 210;
      const pageH = 297;
      const left = 10;
      const tableW = 186;
      const bottom = 289;
      const purple: [number, number, number] = [112, 48, 160];
      const purpleDark: [number, number, number] = [91, 44, 131];
      const lightPurple: [number, number, number] = [204, 193, 218];
      const palePurple: [number, number, number] = [248, 242, 251];
      const border: [number, number, number] = [184, 184, 184];
      const black: [number, number, number] = [18, 24, 38];
      const muted: [number, number, number] = [71, 85, 105];
      const good: [number, number, number] = [5, 150, 105];
      const warn: [number, number, number] = [180, 83, 9];
      const templateWidths = [15.36, 35.36, 12.27, 34.73, 19.91, 24.09, 30.36, 8, 25.36, 25.91];
      const widthScale = tableW / templateWidths.reduce((sum, value) => sum + value, 0);
      const colX = templateWidths.reduce<number[]>((acc, width) => {
        acc.push(acc[acc.length - 1] + width * widthScale);
        return acc;
      }, [left]);
      let y = 10;

      const setTemplateFont = (
        size: number,
        bold = false,
        color: [number, number, number] = black
      ) => {
        try {
          pdf.setFont("THSarabunNew", bold ? "bold" : "normal");
        } catch {}
        pdf.setFontSize(size);
        pdf.setTextColor(color[0], color[1], color[2]);
      };

      const columnX = (startCol: number) => colX[Math.max(0, Math.min(startCol, colX.length - 1))];
      const columnW = (startCol: number, endColExclusive: number) =>
        colX[Math.max(0, Math.min(endColExclusive, colX.length - 1))] - columnX(startCol);

      const fitLines = (value: unknown, width: number, fontSize: number, maxLines: number) => {
        setTemplateFont(fontSize);
        const rawLines = pdf.splitTextToSize(String(value ?? "-"), Math.max(4, width - 3));
        if (rawLines.length <= maxLines) return rawLines;
        const lines = rawLines.slice(0, maxLines);
        const last = String(lines[lines.length - 1] || "");
        lines[lines.length - 1] = last.length > 2 ? `${last.slice(0, Math.max(1, last.length - 2))}...` : "...";
        return lines;
      };

      const drawCell = (
        x: number,
        cellY: number,
        w: number,
        h: number,
        value: unknown,
        fill: [number, number, number],
        options: {
          bold?: boolean;
          color?: [number, number, number];
          size?: number;
          align?: "left" | "center" | "right";
          valign?: "top" | "middle";
          maxLines?: number;
          lineHeight?: number;
        } = {}
      ) => {
        const size = options.size ?? 8;
        const align = options.align ?? "left";
        const color = options.color ?? black;
        const maxLines = options.maxLines ?? 2;
        const lineHeight = options.lineHeight ?? size * 0.42 + 1.35;
        pdf.setLineWidth(0.15);
        pdf.setDrawColor(border[0], border[1], border[2]);
        pdf.setFillColor(fill[0], fill[1], fill[2]);
        pdf.rect(x, cellY, w, h, "FD");
        const lines = fitLines(value, w, size, maxLines);
        setTemplateFont(size, options.bold ?? false, color);
        const textX = align === "center" ? x + w / 2 : align === "right" ? x + w - 2 : x + 2;
        const textY =
          options.valign === "top"
            ? cellY + 4.2
            : cellY + h / 2 - ((lines.length - 1) * lineHeight) / 2 + size * 0.22;
        lines.forEach((lineText: string, index: number) => {
          pdf.text(lineText, textX, textY + index * lineHeight, { align });
        });
      };

      const drawCellCols = (
        startCol: number,
        endColExclusive: number,
        cellY: number,
        h: number,
        value: unknown,
        fill: [number, number, number],
        options: Parameters<typeof drawCell>[6] = {}
      ) => drawCell(columnX(startCol), cellY, columnW(startCol, endColExclusive), h, value, fill, options);

      const drawCellsByWidth = (
        startX: number,
        cellY: number,
        h: number,
        cells: Array<{
          value: unknown;
          width: number;
          fill: [number, number, number];
          options?: Parameters<typeof drawCell>[6];
        }>
      ) => {
        let cursorX = startX;
        cells.forEach((cell) => {
          drawCell(cursorX, cellY, cell.width, h, cell.value, cell.fill, cell.options);
          cursorX += cell.width;
        });
      };

      const drawHeader = (title: string, subtitle: string) => {
        drawCell(left, y, tableW, 9.2, title, purple, {
          bold: true,
          color: [255, 255, 255],
          size: 15.6,
          align: "left",
          maxLines: 1,
        });
        y += 9.2;
        drawCell(left, y, tableW, 7.0, subtitle, purple, {
          bold: true,
          color: [255, 255, 255],
          size: 9.0,
          align: "left",
          maxLines: 1,
        });
        y += 8.2;
      };

      const drawSection = (title: string) => {
        if (y + 10 > bottom) {
          pdf.addPage();
          y = 10;
        }
        drawCell(left, y, tableW, 7.2, title, purple, {
          bold: true,
          color: [255, 255, 255],
          size: 10.0,
          align: "left",
          maxLines: 1,
        });
        y += 8.0;
      };

      const drawLabelValue = (
        labelStart: number,
        labelEnd: number,
        valueStart: number,
        valueEnd: number,
        label: string,
        value: unknown,
        rowY: number,
        h: number,
        valueOptions: Parameters<typeof drawCell>[6] = {}
      ) => {
        drawCellCols(labelStart, labelEnd, rowY, h, label, purple, {
          bold: true,
          color: [255, 255, 255],
          size: 8.4,
          align: "center",
          maxLines: 2,
        });
        drawCellCols(valueStart, valueEnd, rowY, h, value, lightPurple, {
          bold: true,
          size: 8.8,
          align: "center",
          maxLines: 2,
          ...valueOptions,
        });
      };

      const topicMap = new Map<
        string,
        {
          code: string;
          title: string;
          scoreSum: number;
          maxSum: number;
          count: number;
          maxValues: Set<number>;
        }
      >();

      selectedDocument.cases.forEach((item) => {
        (item.topics || []).forEach((topic) => {
          const code = normalizeText(topic.code);
          const title = normalizeText(topic.title);
          const score = Number(topic.score || 0);
          const max = Number(topic.max || 0);
          if (!code || !title || !Number.isFinite(score) || !Number.isFinite(max) || max <= 0) return;

          const key = code || normalizeKey(title);
          const current = topicMap.get(key) || {
            code,
            title,
            scoreSum: 0,
            maxSum: 0,
            count: 0,
            maxValues: new Set<number>(),
          };
          current.title = current.title || title;
          current.scoreSum += score;
          current.maxSum += max;
          current.count += 1;
          current.maxValues.add(max);
          topicMap.set(key, current);
        });
      });

      const topicStats = Array.from(topicMap.values())
        .map((item) => {
          const avgScore = item.count ? item.scoreSum / item.count : null;
          const avgMax = item.count ? item.maxSum / item.count : 0;
          const max = item.maxValues.size === 1 ? Array.from(item.maxValues)[0] : avgMax;
          const avgPercent = avgScore !== null && avgMax > 0 ? (avgScore / avgMax) * 100 : null;
          return {
            code: item.code,
            title: item.title,
            avgScore,
            max,
            avgPercent,
          };
        })
        .sort((a, b) =>
          a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" }) ||
          a.title.localeCompare(b.title, "th")
        );
      const topicRowsWithScore = topicStats.filter((item) => item.avgPercent !== null);
      const bestTopic = topicRowsWithScore.length
        ? [...topicRowsWithScore].sort((a, b) => Number(b.avgPercent) - Number(a.avgPercent))[0]
        : null;
      const lowestTopic = topicRowsWithScore.length
        ? [...topicRowsWithScore].sort((a, b) => Number(a.avgPercent) - Number(b.avgPercent))[0]
        : null;

      const signedRoles = SIGNATURE_FLOW.filter((role) => Boolean(getCompletedEntry(entries, role))).length;
      const criticalCases = 0;
      const documentStatus = isComplete ? "Completed Signature" : "Incomplete Signature";
      const pdfDocumentRef = getMonthlyDocumentRef(selectedDocument, documents);
      const incentiveText =
        Number(individualIncentive.promo || 0) > 0
          ? `${individualIncentive.label || "No Incentive"}\nCash ${formatBahtAmount(individualIncentive.cash || 0)} / Promo ${formatBahtAmount(individualIncentive.promo || 0)}`
          : `${individualIncentive.label || `${formatBahtAmount(individualIncentive.cash || 0)} THB`}`;

      drawHeader(
        "Monthly QA Dashboard",
        "Monthly dashboard for the selected Agent and selected Month. Values are generated from the current QA system."
      );

      drawSection("Current View");
      drawLabelValue(0, 1, 1, 3, "Agent", selectedDocument.agentName, y, 10.0, { maxLines: 2 });
      drawLabelValue(3, 4, 4, 6, "Month", selectedDocument.monthLabel, y, 10.0);
      drawLabelValue(6, 7, 7, 8, "Reviewed Cases", selectedDocument.caseCount, y, 10.0);
      drawLabelValue(8, 9, 9, 10, "Critical Cases", criticalCases, y, 10.0);
      y += 11.0;

      drawCellCols(0, 3, y, 7.4, "Cases Reviewed", purple, {
        bold: true,
        color: [255, 255, 255],
        size: 8.7,
        align: "center",
      });
      drawCellCols(3, 6, y, 7.4, "Need More to 10", purple, {
        bold: true,
        color: [255, 255, 255],
        size: 8.7,
        align: "center",
      });
      drawCellCols(6, 9, y, 7.4, "Average Score", purple, {
        bold: true,
        color: [255, 255, 255],
        size: 8.7,
        align: "center",
      });
      drawCellCols(9, 10, y, 7.4, "Monthly Grade", purple, {
        bold: true,
        color: [255, 255, 255],
        size: 8.7,
        align: "center",
        maxLines: 2,
      });
      y += 7.4;
      drawCellCols(0, 3, y, 10.8, `${selectedDocument.caseCount}/${CASE_TARGET}`, lightPurple, {
        bold: true,
        size: 13.0,
        align: "center",
        maxLines: 1,
      });
      drawCellCols(3, 6, y, 10.8, needMoreToTarget, lightPurple, {
        bold: true,
        size: 13.0,
        align: "center",
        maxLines: 1,
      });
      drawCellCols(6, 9, y, 10.8, selectedDocument.averageScore.toFixed(2), lightPurple, {
        bold: true,
        size: 13.0,
        align: "center",
        color: selectedDocument.averageScore >= 80 ? good : warn,
        maxLines: 1,
      });
      drawCellCols(9, 10, y, 10.8, selectedDocument.grade, lightPurple, {
        bold: true,
        size: 13.0,
        align: "center",
        maxLines: 1,
      });
      y += 13.0;

      drawSection("Incentive Summary");
      drawCellCols(0, 3, y, 7.4, "Incentive", purple, {
        bold: true,
        color: [255, 255, 255],
        size: 8.7,
        align: "center",
      });
      drawCellCols(3, 6, y, 7.4, "Best Topic", purple, {
        bold: true,
        color: [255, 255, 255],
        size: 8.7,
        align: "center",
      });
      drawCellCols(6, 10, y, 7.4, "Lowest Topic", purple, {
        bold: true,
        color: [255, 255, 255],
        size: 8.7,
        align: "center",
      });
      y += 7.4;
      drawCellCols(0, 3, y, 12.0, incentiveText, lightPurple, {
        bold: true,
        size: 8.8,
        align: "center",
        maxLines: 2,
      });
      drawCellCols(3, 6, y, 12.0, bestTopic ? `${bestTopic.title}\n${Number(bestTopic.avgPercent).toFixed(2)}%` : "-", lightPurple, {
        bold: true,
        size: 8.3,
        align: "center",
        maxLines: 2,
      });
      drawCellCols(6, 10, y, 12.0, lowestTopic ? `${lowestTopic.title}\n${Number(lowestTopic.avgPercent).toFixed(2)}%` : "-", lightPurple, {
        bold: true,
        size: 8.3,
        align: "center",
        maxLines: 2,
      });
      y += 14.0;

      drawSection("Monthly Case List");
      const caseColWidths = [10, 23, 24, 96, 16, 8, 9];
      drawCellsByWidth(
        left,
        y,
        7.4,
        ["Seq", "Case Date", "Case ID", "Inquiry", "Score", "Grade", "Critical"].map((label, index) => ({
          value: label,
          width: caseColWidths[index],
          fill: purple,
          options: {
            bold: true,
            color: [255, 255, 255],
            size: 7.8,
            align: "center",
            maxLines: 1,
          },
        }))
      );
      y += 7.4;
      for (let index = 0; index < CASE_TARGET; index += 1) {
        const item = selectedDocument.cases[index];
        const rowH = 8.4;
        const fill: [number, number, number] = index % 2 === 0 ? [255, 255, 255] : [250, 247, 253];
        drawCellsByWidth(left, y, rowH, [
          { value: index + 1, width: caseColWidths[0], fill, options: { size: 7.5, align: "center", bold: true, maxLines: 1 } },
          { value: formatPdfDate(item?.auditDate), width: caseColWidths[1], fill, options: { size: 7.1, align: "center", bold: true, maxLines: 1 } },
          { value: item?.caseId || "-", width: caseColWidths[2], fill, options: { size: 7.1, align: "center", bold: true, maxLines: 1 } },
          { value: item?.inquiry || "-", width: caseColWidths[3], fill, options: { size: 7.0, align: "left", bold: true, maxLines: 2, lineHeight: 3.55 } },
          { value: item ? item.finalScore.toFixed(2) : "-", width: caseColWidths[4], fill, options: { size: 7.5, align: "center", bold: true, maxLines: 1 } },
          { value: item?.grade || "-", width: caseColWidths[5], fill, options: { size: 7.5, align: "center", bold: true, maxLines: 1 } },
          { value: "NO", width: caseColWidths[6], fill, options: { size: 7.0, align: "center", bold: true, maxLines: 1 } },
        ]);
        y += rowH;
      }

      y += 3;
      drawSection("Monthly Topic Performance");
      const drawTopicHeader = () => {
        [
          [0, 1, "Topic"],
          [1, 4, "Description"],
          [4, 6, "Avg Score"],
          [6, 7, "Max"],
          [7, 10, "Avg %"],
        ].forEach(([start, end, label]) => {
          drawCellCols(Number(start), Number(end), y, 7.4, String(label), purple, {
            bold: true,
            color: [255, 255, 255],
            size: 8.0,
            align: "center",
            maxLines: 1,
          });
        });
        y += 7.4;
      };
      const formatMetric = (value: number | null) => (value === null || !Number.isFinite(value) ? "-" : value.toFixed(2));
      const formatTopicMax = (value: number) =>
        Number.isFinite(value) ? (Number.isInteger(value) ? String(value) : value.toFixed(2)) : "-";

      drawTopicHeader();
      if (!topicStats.length) {
        drawCell(left, y, tableW, 8.8, "No topic score data for this document", [250, 247, 253], {
          size: 8.2,
          align: "center",
          bold: true,
          color: muted,
          maxLines: 1,
        });
        y += 8.8;
      } else {
        topicStats.forEach((item, index) => {
          const topicRowH = 8.0;
          if (y + topicRowH > bottom - 4) {
            pdf.addPage();
            y = 10;
            drawSection("Monthly Topic Performance (continued)");
            drawTopicHeader();
          }
          const fill: [number, number, number] = index % 2 === 0 ? [255, 255, 255] : [250, 247, 253];
          drawCellCols(0, 1, y, topicRowH, item.code, fill, { size: 7.8, align: "center", bold: true, maxLines: 1 });
          drawCellCols(1, 4, y, topicRowH, item.title, fill, { size: 7.4, align: "left", bold: true, maxLines: 1 });
          drawCellCols(4, 6, y, topicRowH, formatMetric(item.avgScore), fill, { size: 7.8, align: "center", bold: true, maxLines: 1 });
          drawCellCols(6, 7, y, topicRowH, formatTopicMax(item.max), fill, { size: 7.8, align: "center", bold: true, maxLines: 1 });
          drawCellCols(7, 10, y, topicRowH, item.avgPercent === null ? "-" : `${item.avgPercent.toFixed(2)}%`, fill, {
            size: 7.8,
            align: "center",
            bold: true,
            maxLines: 1,
          });
          y += topicRowH;
        });
      }

      y += 3;
      drawSection("Acknowledgement / Signature");
      drawCell(left, y, tableW, 5.4, "รับทราบผลการประเมินประจำเดือน โดยลงนามตามตำแหน่งด้านล่าง", [255, 255, 255], {
        size: 7.2,
        align: "left",
        color: muted,
        maxLines: 1,
      });
      y += 6.2;

      const signerName = (role: SignRole) => {
        const signed = getSignedEntry(entries, role);
        return getRoleSigner(selectedDocument, role) || signed?.signerName || signed?.signedBy || "-";
      };
      const signerDate = (role: SignRole) => {
        const signed = getSignedEntry(entries, role);
        return signed ? formatDateTime(signed.signedAt) : "";
      };
      const signatureData = (role: SignRole) => getSignedEntry(entries, role)?.signatureDataUrl || "";
      const normalizedSignatures = new Map<SignRole, string>();
      for (const role of SIGNATURE_FLOW) {
        const signature = signatureData(role);
        normalizedSignatures.set(role, signature ? await normalizeSignatureDataUrl(signature) : "");
      }
      const signatureBlockHeight = 74;
      if (y + signatureBlockHeight > bottom - 5) {
        pdf.addPage();
        y = 12;
      }

      const drawDottedLine = (x1: number, lineY: number, x2: number) => {
        pdf.setDrawColor(108, 96, 128);
        pdf.setLineWidth(0.12);
        const dashedPdf = pdf as jsPDF & {
          setLineDashPattern?: (dashArray: number[], dashPhase: number) => jsPDF;
        };
        dashedPdf.setLineDashPattern?.([0.55, 0.65], 0);
        pdf.line(x1, lineY, x2, lineY);
        dashedPdf.setLineDashPattern?.([], 0);
      };

      const drawSignedLine = (label: string, centerX: number, lineY: number, value = "") => {
        const labelX = centerX - 20;
        const lineStart = centerX - 18;
        const lineEnd = centerX + 25;
        setTemplateFont(6.0, false, muted);
        pdf.text(label, labelX, lineY - 0.25, { align: "right" });
        drawDottedLine(lineStart, lineY, lineEnd);
        if (value) {
          setTemplateFont(5.9, true, black);
          pdf.text(value, (lineStart + lineEnd) / 2, lineY - 0.35, { align: "center" });
        }
      };

      const drawSignaturePanel = (
        x: number,
        panelY: number,
        w: number,
        role: SignRole,
        roleTitle: string
      ) => {
        drawCell(x, panelY, w, 5.2, roleTitle, purple, {
          bold: true,
          color: [255, 255, 255],
          size: 7.0,
          align: "center",
          maxLines: 1,
        });
        const signatureAreaY = panelY + 5.2;
        const signatureAreaH = 14.2;
        const signLineY = signatureAreaY + 9.9;
        const centerX = x + w / 2;
        drawCell(x, signatureAreaY, w, signatureAreaH, "", palePurple, { size: 6, align: "center" });
        drawSignedLine("ลงชื่อ", centerX, signLineY);
        const signature = normalizedSignatures.get(role) || "";
        if (signature) {
          try {
            const imageProps = pdf.getImageProperties(signature);
            const ratio = imageProps.width && imageProps.height ? imageProps.width / imageProps.height : 4;
            const maxImageW = Math.min(w - 38, 46);
            const maxImageH = 9.6;
            let imageW = maxImageW;
            let imageH = imageW / ratio;
            if (imageH > maxImageH) {
              imageH = maxImageH;
              imageW = imageH * ratio;
            }
            pdf.addImage(signature, "PNG", centerX - imageW / 2, signLineY - imageH + 0.9, imageW, imageH);
          } catch {
            setTemplateFont(6.0, false, muted);
            pdf.text("Signature image unavailable", centerX, signLineY - 1.5, { align: "center" });
          }
        }
        drawCell(x, panelY + 19.4, w, 4.2, signerName(role), [255, 255, 255], {
          bold: true,
          size: 6.4,
          align: "center",
          maxLines: 1,
        });
        drawCell(x, panelY + 23.6, w, 3.8, roleTitle, [255, 255, 255], {
          size: 5.8,
          align: "center",
          maxLines: 1,
        });
        drawCell(x, panelY + 27.4, w, 4.6, "", [255, 255, 255], { size: 5.8, align: "center" });
        drawSignedLine("วันที่", centerX, panelY + 30.3, signerDate(role));
      };

      const halfW = tableW / 2 - 3;
      drawSignaturePanel(left, y, halfW, "Agent", "Agent ผู้ถูกประเมิน");
      drawSignaturePanel(left + halfW + 6, y, halfW, "Senior", "Senior หัวหน้าทีมผู้ถูกประเมิน");
      y += 35.5;
      drawSignaturePanel(left, y, halfW, "Supervisor", "Supervisor หัวหน้าแผนก");
      drawSignaturePanel(left + halfW + 6, y, halfW, "QA", "QA ผู้ตรวจสอบ");

      setTemplateFont(7.0, false, muted);
      pdf.text(
        `Document Ref. ${pdfDocumentRef} | Generated: ${formatDateTime(new Date().toISOString())} | ${documentStatus} | Signed: ${signedRoles}/${SIGNATURE_FLOW.length}`,
        left + tableW,
        pageH - 5.4,
        { align: "right" }
      );

      const safeAgentFileName =
        selectedDocument.agentName.replace(/[^a-zA-Z0-9ก-๙]+/g, "_").replace(/^_+|_+$/g, "") || "Agent";
      const fileName = `QA Score Monthly ${selectedDocument.monthLabel}_${safeAgentFileName}_${pdfDocumentRef}.pdf`;
      downloadBlob(pdf.output("blob"), fileName);
      setPdfMessage(`Generated ${fileName}`);
      window.setTimeout(() => setPdfMessage(""), 3500);
      return;
    }

    {
    const officialPageW = 210;
    const officialPageH = 297;
    const officialLeft = 12;
    const officialRight = 198;
    const officialTableW = officialRight - officialLeft;
    const officialBottom = 282;
    const officialPurple: [number, number, number] = [95, 39, 159];
    const officialPurpleDark: [number, number, number] = [88, 28, 135];
    const officialLightPurple: [number, number, number] = [206, 193, 216];
    const officialSoftPurple: [number, number, number] = [245, 240, 250];
    const officialBorder: [number, number, number] = [190, 184, 198];
    const officialBlack: [number, number, number] = [18, 24, 38];
    const officialMuted: [number, number, number] = [83, 96, 124];
    let officialY = 12;

    const setOfficialFont = (
      size: number,
      bold = false,
      color: [number, number, number] = officialBlack
    ) => {
      try {
        pdf.setFont("THSarabunNew", bold ? "bold" : "normal");
      } catch {}
      pdf.setFontSize(size);
      pdf.setTextColor(color[0], color[1], color[2]);
    };

    const drawOfficialText = (
      value: string,
      x: number,
      yy: number,
      size = 9,
      bold = false,
      color: [number, number, number] = officialBlack,
      options?: { align?: "left" | "center" | "right" }
    ) => {
      setOfficialFont(size, bold, color);
      pdf.text(String(value ?? ""), x, yy, options);
    };

    const splitOfficialText = (value: unknown, width: number, size = 8) => {
      setOfficialFont(size);
      return pdf.splitTextToSize(String(value || "-"), Math.max(4, width));
    };

    const drawOfficialCell = (
      x: number,
      yy: number,
      w: number,
      h: number,
      value: unknown,
      fill: [number, number, number],
      options: {
        bold?: boolean;
        color?: [number, number, number];
        size?: number;
        align?: "left" | "center" | "right";
        valign?: "top" | "middle";
        maxLines?: number;
      } = {}
    ) => {
      const size = options.size ?? 7.5;
      const align = options.align ?? "left";
      const color = options.color ?? officialBlack;
      const maxLines = options.maxLines ?? 2;
      pdf.setDrawColor(officialBorder[0], officialBorder[1], officialBorder[2]);
      pdf.setFillColor(fill[0], fill[1], fill[2]);
      pdf.rect(x, yy, w, h, "FD");
      setOfficialFont(size, options.bold ?? false, color);
      const lines = splitOfficialText(value, w - 4, size).slice(0, maxLines);
      const lineGap = size * 0.34 + 1.15;
      const textY =
        options.valign === "top"
          ? yy + 4
          : yy + h / 2 - ((lines.length - 1) * lineGap) / 2 + size * 0.22;
      const textX = align === "center" ? x + w / 2 : align === "right" ? x + w - 2 : x + 2;
      lines.forEach((lineText: string, index: number) => {
        pdf.text(lineText, textX, textY + index * lineGap, { align });
      });
    };

    const drawOfficialSection = (title: string, subtitle?: string) => {
      if (officialY + 12 > officialBottom) {
        pdf.addPage();
        officialY = 12;
      }
      pdf.setFillColor(officialPurple[0], officialPurple[1], officialPurple[2]);
      pdf.rect(officialLeft, officialY, officialTableW, 7, "F");
      drawOfficialText(title, officialLeft + 3, officialY + 5, 9, true, [255, 255, 255]);
      officialY += 7;
      if (subtitle) {
        pdf.setFillColor(officialSoftPurple[0], officialSoftPurple[1], officialSoftPurple[2]);
        pdf.rect(officialLeft, officialY, officialTableW, 7, "F");
        drawOfficialText(subtitle, officialLeft + 3, officialY + 5, 7.2, false, officialMuted);
        officialY += 9;
      } else {
        officialY += 3;
      }
    };

    const ensureOfficialSpace = (height: number) => {
      if (officialY + height > officialBottom) {
        pdf.addPage();
        officialY = 12;
      }
    };

    const drawOfficialInfoRow = (cells: Array<{ label: string; value: unknown; w?: number; maxLines?: number }>, height = 13) => {
      ensureOfficialSpace(height);
      let x = officialLeft;
      const labelW = 24;
      const valueWidths = cells.map((cell) => cell.w ?? (officialTableW - labelW * cells.length) / cells.length);
      cells.forEach((cell, index) => {
        drawOfficialCell(x, officialY, labelW, height, cell.label, officialPurpleDark, {
          color: [255, 255, 255],
          bold: true,
          size: 7.2,
          align: "center",
          maxLines: 2,
        });
        x += labelW;
        drawOfficialCell(x, officialY, valueWidths[index], height, cell.value, officialLightPurple, {
          bold: true,
          size: 7.5,
          align: "center",
          maxLines: cell.maxLines ?? 2,
        });
        x += valueWidths[index];
      });
      officialY += height;
    };

    const roleLabelForPdf = (role: SignRole) => {
      if (role === "QA") return "QA Reviewer";
      if (role === "Supervisor") return "Supervisor";
      if (role === "Senior") return "Senior / Team Lead";
      return "Agent";
    };

    const signedRoles = SIGNATURE_FLOW.filter((role) => Boolean(getCompletedEntry(entries, role))).length;
    const safePdfName = (role: SignRole) => {
      const signed = getSignedEntry(entries, role);
      return signed ? getRoleSigner(selectedDocument, role) || signed.signerName || signed.signedBy || "-" : "-";
    };
    const safePdfDate = (role: SignRole) => {
      const signed = getSignedEntry(entries, role);
      return signed ? formatDateTime(signed.signedAt) : "-";
    };
    const safePdfSignature = (role: SignRole) => getSignedEntry(entries, role)?.signatureDataUrl || "";

    pdf.setFillColor(officialPurple[0], officialPurple[1], officialPurple[2]);
    pdf.rect(0, 0, officialPageW, 22, "F");
    drawOfficialText("QA Score Monthly Report", officialLeft, 9, 16, true, [255, 255, 255]);
    drawOfficialText("Monthly QA acknowledgement and incentive document", officialLeft, 16, 9, false, [255, 255, 255]);
    drawOfficialText(`Generated: ${formatDateTime(new Date().toISOString())}`, officialRight, 16, 7.5, false, [255, 255, 255], { align: "right" });

    officialY = 31;
    drawOfficialSection("Current View", "Summary for selected Agent and Month");
    drawOfficialInfoRow([
      { label: "Agent", value: selectedDocument.agentName, w: 52, maxLines: 2 },
      { label: "Month", value: selectedDocument.monthLabel, w: 28 },
      { label: "Document Ref.", value: selectedDocument.documentHash || selectedDocument.id, w: 58, maxLines: 2 },
    ], 15);
    drawOfficialInfoRow([
      { label: "Reviewed Cases", value: selectedDocument.caseCount, w: 28 },
      { label: "Average Score", value: selectedDocument.averageScore.toFixed(2), w: 31 },
      { label: "Grade", value: selectedDocument.grade, w: 20 },
      { label: "Signed", value: `${signedRoles}/${SIGNATURE_FLOW.length}`, w: 11 },
    ], 12);
    drawOfficialInfoRow([
      { label: "Team", value: selectedDocument.teamName || "-", w: 48, maxLines: 2 },
      { label: "Supervisor", value: selectedDocument.supervisorName || "-", w: 34, maxLines: 2 },
      { label: "Team Lead", value: selectedDocument.seniorName || "-", w: 32, maxLines: 2 },
    ], 14);
    drawOfficialInfoRow([
      { label: "Status", value: isComplete ? "Completed Signature" : "Incomplete Signature", w: 52, maxLines: 2 },
      { label: "Need More", value: needMoreToTarget, w: 28 },
      { label: "Payment", value: readyForIncentive ? "Ready to Pay" : "Hold / Not Ready", w: 34, maxLines: 2 },
    ], 13);

    officialY += 5;
    drawOfficialSection("Incentive Summary");
    drawOfficialInfoRow([
      { label: "Incentive", value: individualIncentive.label || "No Incentive", w: 66, maxLines: 2 },
      { label: "Cash (THB)", value: formatBahtAmount(individualIncentive.cash || 0), w: 26 },
      { label: "RBH Promo", value: formatBahtAmount(individualIncentive.promo || 0), w: 22 },
    ], 13);
    drawOfficialInfoRow([
      { label: "Remark", value: individualIncentive.remark || "-", w: 66, maxLines: 2 },
      { label: "Condition", value: readyForIncentive ? "Signature completed" : "Waiting signature completion", w: 48, maxLines: 2 },
    ], 13);

    officialY += 5;
    drawOfficialSection("Monthly Case List", "Cases included in this monthly acknowledgement");
    const caseColWidths = [11, 25, 29, 74, 25, 22];
    const caseHeaders = ["Seq", "Audit Date", "Case ID", "Customer Inquiry", "Final Score", "Grade"];
    let caseX = officialLeft;
    caseHeaders.forEach((header, index) => {
      drawOfficialCell(caseX, officialY, caseColWidths[index], 8, header, officialPurpleDark, {
        color: [255, 255, 255],
        bold: true,
        size: 7,
        align: "center",
        maxLines: 1,
      });
      caseX += caseColWidths[index];
    });
    officialY += 8;

    selectedDocument.cases.slice(0, 10).forEach((item, index) => {
      const rowH = 9;
      ensureOfficialSpace(rowH + 3);
      const fill: [number, number, number] = index % 2 === 0 ? [255, 255, 255] : [250, 247, 253];
      caseX = officialLeft;
      const rowValues = [
        String(index + 1),
        formatPdfDate(item.auditDate),
        item.caseId || "-",
        item.inquiry || "-",
        item.finalScore.toFixed(2),
        item.grade || "-",
      ];
      rowValues.forEach((cell, cellIndex) => {
        drawOfficialCell(caseX, officialY, caseColWidths[cellIndex], rowH, cell, fill, {
          bold: cellIndex === 0 || cellIndex === 2 || cellIndex === 4 || cellIndex === 5,
          size: cellIndex === 3 ? 6.7 : 7,
          align: cellIndex === 3 ? "left" : "center",
          maxLines: cellIndex === 3 ? 2 : 1,
        });
        caseX += caseColWidths[cellIndex];
      });
      officialY += rowH;
    });

    pdf.addPage();
    officialY = 12;
    drawOfficialSection("Acknowledgement / Signature", "Only signed roles are shown with signature image and signed date");
    drawOfficialText(
      "This document confirms acknowledgement of the monthly QA score, case list, incentive condition, and signature status.",
      officialLeft,
      officialY + 1,
      8.5,
      false,
      officialMuted
    );
    officialY += 10;

    const drawSignatureBox = (x: number, yy: number, w: number, h: number, role: SignRole) => {
      const signed = getSignedEntry(entries, role);
      pdf.setDrawColor(officialBorder[0], officialBorder[1], officialBorder[2]);
      pdf.setFillColor(255, 255, 255);
      pdf.roundedRect(x, yy, w, h, 2, 2, "FD");
      pdf.setFillColor(officialPurpleDark[0], officialPurpleDark[1], officialPurpleDark[2]);
      pdf.rect(x, yy, w, 8, "F");
      drawOfficialText(roleLabelForPdf(role), x + 3, yy + 5.7, 8.2, true, [255, 255, 255]);
      const signatureImage = safePdfSignature(role);
      if (signatureImage) {
        try {
          pdf.addImage(signatureImage, "PNG", x + 7, yy + 13, w - 14, 17);
        } catch {
          drawOfficialText("Signature image unavailable", x + w / 2, yy + 23, 8, false, officialMuted, { align: "center" });
        }
      } else {
        pdf.setDrawColor(150, 145, 160);
        pdf.line(x + 8, yy + 27, x + w - 8, yy + 27);
        drawOfficialText("Unsigned", x + w / 2, yy + 24, 8, false, officialMuted, { align: "center" });
      }
      drawOfficialText(safePdfName(role), x + 4, yy + 36, 9, true);
      drawOfficialText(`Date: ${safePdfDate(role)}`, x + 4, yy + 43, 7.8, false, officialMuted);
      drawOfficialText(`Status: ${signed ? "Signed" : "Pending"}`, x + 4, yy + 50, 8, true, signed ? [5, 150, 105] : [180, 83, 9]);
    };

    const sigBoxW = 86;
    const sigBoxH = 56;
    drawSignatureBox(officialLeft, officialY, sigBoxW, sigBoxH, "QA");
    drawSignatureBox(officialLeft + 100, officialY, sigBoxW, sigBoxH, "Supervisor");
    officialY += sigBoxH + 9;
    drawSignatureBox(officialLeft, officialY, sigBoxW, sigBoxH, "Senior");
    drawSignatureBox(officialLeft + 100, officialY, sigBoxW, sigBoxH, "Agent");
    officialY += sigBoxH + 10;

    pdf.setFillColor(248, 250, 252);
    pdf.roundedRect(officialLeft, officialY, officialTableW, 14, 2, 2, "F");
    drawOfficialText(
      `Document Ref: ${selectedDocument.documentHash || selectedDocument.id} | Cases: ${selectedDocument.caseCount} | Average: ${selectedDocument.averageScore.toFixed(2)} | Grade: ${selectedDocument.grade}`,
      officialLeft + 4,
      officialY + 8.5,
      8.2,
      false,
      officialMuted
    );

    pdf.setPage(1);
    drawOfficialText("Page 1/2", officialRight, officialPageH - 7, 7.5, false, officialMuted, { align: "right" });
    pdf.setPage(2);
    drawOfficialText("Page 2/2", officialRight, officialPageH - 7, 7.5, false, officialMuted, { align: "right" });

    const safeAgentFileName =
      selectedDocument.agentName.replace(/[^a-zA-Z0-9ก-๙]+/g, "_").replace(/^_+|_+$/g, "") || "Agent";
    const fileName = `QA Score Monthly ${selectedDocument.monthLabel}_${safeAgentFileName}.pdf`;
    downloadBlob(pdf.output("blob"), fileName);
    setPdfMessage(`Generated ${fileName}`);
    window.setTimeout(() => setPdfMessage(""), 3500);
    return;
    }

    if (false) {
    const docW = 210;
    const docH = 297;
    const qaDoc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
    try {
      registerTHSarabunNew(qaDoc);
      qaDoc.setFont("THSarabunNew", "normal");
    } catch {}

    const pageW = 210;
    const pageH = 210;
    const sidebarW = 36;
    const leftX = sidebarW + 8;
    const rightX = 288;
    const accent: [number, number, number] = [109, 40, 217];
    const dark: [number, number, number] = [20, 8, 49];
    const muted: [number, number, number] = [100, 116, 139];

    const setPdfText = (
      size: number,
      bold = false,
      color: [number, number, number] = [31, 41, 55]
    ) => {
      try {
        qaDoc.setFont("THSarabunNew", bold ? "bold" : "normal");
      } catch {}
      qaDoc.setFontSize(size);
      qaDoc.setTextColor(color[0], color[1], color[2]);
    };

    const drawPdfText = (
      value: string,
      x: number,
      yy: number,
      size = 10,
      bold = false,
      color: [number, number, number] = [31, 41, 55],
      options?: { align?: "left" | "center" | "right" }
    ) => {
      setPdfText(size, bold, color);
      qaDoc.text(String(value ?? ""), x, yy, options);
    };

    const drawWrappedText = (
      value: string,
      x: number,
      yy: number,
      width: number,
      size = 8,
      bold = false,
      color: [number, number, number] = [31, 41, 55],
      maxLines = 2
    ) => {
      setPdfText(size, bold, color);
      const lines = qaDoc.splitTextToSize(String(value ?? ""), width).slice(0, maxLines);
      lines.forEach((lineText: string, index: number) => qaDoc.text(lineText, x, yy + index * 3.4));
    };

    const drawBox = (
      x: number,
      yy: number,
      w: number,
      h: number,
      fill: [number, number, number] = [255, 255, 255],
      stroke: [number, number, number] = [226, 232, 240]
    ) => {
      qaDoc.setDrawColor(stroke[0], stroke[1], stroke[2]);
      qaDoc.setFillColor(fill[0], fill[1], fill[2]);
      qaDoc.roundedRect(x, yy, w, h, 3, 3, "FD");
    };

    const drawStatusBadge = (label: string, x: number, yy: number) => {
      const isReady = /complete|ready|signed/i.test(label);
      const bg: [number, number, number] = isReady ? [220, 252, 231] : [254, 243, 199];
      const fg: [number, number, number] = isReady ? [22, 101, 52] : [180, 83, 9];
      qaDoc.setFillColor(bg[0], bg[1], bg[2]);
      qaDoc.roundedRect(x, yy - 5, 26, 8, 3, 3, "F");
      drawPdfText(label, x + 13, yy + 0.2, 7.5, true, fg, { align: "center" });
    };

    const drawTopChrome = (pageNo: number) => {
      qaDoc.setFillColor(dark[0], dark[1], dark[2]);
      qaDoc.rect(0, 0, sidebarW, pageH, "F");
      qaDoc.setFillColor(accent[0], accent[1], accent[2]);
      qaDoc.roundedRect(6, 10, 24, 11, 2, 2, "F");
      drawPdfText("Robinhood QA", 8, 17.2, 9, true, [255, 255, 255]);
      ["Dashboard", "Signature", "Documents", "Reports"].forEach((item, index) => {
        const navY = 40 + index * 14;
        if (item === "Signature") {
          qaDoc.setFillColor(accent[0], accent[1], accent[2]);
          qaDoc.roundedRect(5, navY - 6, 26, 9, 2, 2, "F");
        }
        drawPdfText(item, 8, navY, 7.8, item === "Signature", [255, 255, 255]);
      });
      drawPdfText("Signature Workspace", leftX, 15, 20, true, [15, 23, 42]);
      drawPdfText("Monthly QA score acknowledgement", leftX, 22, 10, false, muted);
      drawPdfText(`Page ${pageNo}`, rightX, pageH - 6, 8, false, [148, 163, 184], { align: "right" });
    };

    const drawSummaryCard = (
      x: number,
      yy: number,
      w: number,
      label: string,
      value: string,
      tone: [number, number, number]
    ) => {
      drawBox(x, yy, w, 23);
      drawPdfText(label, x + 4, yy + 6, 8.2, true, muted);
      drawPdfText(value, x + 4, yy + 16, 16, true, tone);
    };

    const signedRoles = SIGNATURE_FLOW.filter((role) => Boolean(getCompletedEntry(entries, role))).length;
    const documentStatus = isComplete ? "Signed" : "Pending";

    drawTopChrome(1);
    drawBox(leftX, 32, 158, 24);
    drawPdfText("Document Ref.", leftX + 5, 40, 8, true, muted);
    drawPdfText(selectedDocument.documentHash || selectedDocument.id, leftX + 5, 50, 12, true, accent);
    drawPdfText("Agent", leftX + 55, 40, 8, true, muted);
    drawWrappedText(selectedDocument.agentName, leftX + 55, 49, 45, 9, true);
    drawPdfText("Month", leftX + 108, 40, 8, true, muted);
    drawPdfText(selectedDocument.monthLabel, leftX + 108, 50, 10, true);

    drawSummaryCard(leftX, 64, 42, "Cases", String(selectedDocument.caseCount), accent);
    drawSummaryCard(leftX + 48, 64, 42, "Average", selectedDocument.averageScore.toFixed(2), [22, 163, 74]);
    drawSummaryCard(leftX + 96, 64, 42, "Grade", selectedDocument.grade, [37, 99, 235]);
    drawSummaryCard(leftX + 144, 64, 48, "Cash THB", formatBahtAmount(individualIncentive.cash || 0), [217, 119, 6]);
    drawSummaryCard(leftX + 198, 64, 42, "Signed", `${signedRoles}/4`, isComplete ? [22, 163, 74] : [217, 119, 6]);

    const tableX = leftX;
    const tableY = 98;
    const tableWidths = [12, 28, 33, 72, 22, 18];
    const tableHeaders = ["No.", "Date", "Case ID", "Customer Inquiry", "Score", "Grade"];
    qaDoc.setFillColor(accent[0], accent[1], accent[2]);
    qaDoc.roundedRect(tableX, tableY, tableWidths.reduce((sum, width) => sum + width, 0), 9, 2, 2, "F");
    let cellX = tableX;
    tableHeaders.forEach((header, index) => {
      drawPdfText(header, cellX + 2, tableY + 6, 8, true, [255, 255, 255]);
      cellX += tableWidths[index];
    });
    let rowY = tableY + 9;
    selectedDocument.cases.slice(0, 10).forEach((item, index) => {
      qaDoc.setDrawColor(226, 232, 240);
      qaDoc.setFillColor(index % 2 === 0 ? 250 : 255, index % 2 === 0 ? 245 : 255, index % 2 === 0 ? 255 : 255);
      qaDoc.rect(tableX, rowY, tableWidths.reduce((sum, width) => sum + width, 0), 11, "FD");
      cellX = tableX;
      [
        String(index + 1),
        formatPdfDate(item.auditDate),
        item.caseId || "-",
        item.inquiry || "-",
        item.finalScore.toFixed(2),
        item.grade || "-",
      ].forEach((cell, cellIndex) => {
        drawWrappedText(cell, cellX + 2, rowY + 5.4, tableWidths[cellIndex] - 4, cellIndex === 3 ? 7.4 : 7.8, cellIndex === 0 || cellIndex === 2, [31, 41, 55], 2);
        cellX += tableWidths[cellIndex];
      });
      rowY += 11;
    });

    const panelX = 238;
    drawBox(panelX, 32, 51, 150);
    drawPdfText("Case Detail", panelX + 5, 42, 12, true);
    drawStatusBadge(documentStatus, panelX + 21, 42);
    const panelRows: Array<[string, string]> = [
      ["Agent", selectedDocument.agentName],
      ["Team", selectedDocument.teamLeadName || selectedDocument.supervisorName || "-"],
      ["Reviewed", `${selectedDocument.caseCount}/${CASE_TARGET}`],
      ["Need More", String(needMoreToTarget)],
      ["Incentive", individualIncentive.label || "-"],
      ["Status", readyForIncentive ? "Ready to Pay" : "Hold"],
    ];
    let panelY = 56;
    panelRows.forEach(([label, value]) => {
      drawPdfText(label, panelX + 5, panelY, 7.5, true, muted);
      drawWrappedText(value, panelX + 22, panelY, 23, 7.8, true, [31, 41, 55], 2);
      panelY += 11;
    });
    drawPdfText("Signature Timeline", panelX + 5, panelY + 4, 9.5, true);
    panelY += 13;
    SIGNATURE_FLOW.forEach((role, index) => {
      const signed = getSignedEntry(entries, role);
      qaDoc.setFillColor(signed ? 220 : 241, signed ? 252 : 245, signed ? 231 : 249);
      qaDoc.circle(panelX + 7, panelY - 1, 2.5, "F");
      drawPdfText(String(index + 1), panelX + 7, panelY, 6.2, true, signed ? [22, 101, 52] : accent, { align: "center" });
      drawPdfText(roleThaiLabel(role), panelX + 12, panelY, 7.4, true);
      drawPdfText(signed ? "Signed" : "Pending", panelX + 12, panelY + 4.2, 6.8, false, signed ? [22, 101, 52] : [180, 83, 9]);
      panelY += 10;
    });

    const qaFileName = `QA Score Monthly ${selectedDocument.monthLabel}_2026_${selectedDocument.agentName.replace(/[^a-zA-Z0-9ก-๙]+/g, "_")}.pdf`;
    downloadBlob(qaDoc.output("blob"), qaFileName);
    setPdfMessage(`Generated ${qaFileName}`);
    window.setTimeout(() => setPdfMessage(""), 3500);
    return;
    }

    const pageWidth = 210;
    const left = 10;
    const right = 198;
    let y = 12;

    const setFont = (size: number, bold = false, color: [number, number, number] = [31, 41, 55]) => {
      try {
        pdf.setFont("THSarabunNew", bold ? "bold" : "normal");
      } catch {}
      pdf.setFontSize(size);
      pdf.setTextColor(color[0], color[1], color[2]);
    };

    const text = (value: string, x: number, yy: number, size = 12, bold = false, color: [number, number, number] = [31, 41, 55]) => {
      setFont(size, bold, color);
      pdf.text(value, x, yy);
    };

    const line = (value: string, size = 12, bold = false) => {
      text(value, left, y, size, bold);
      y += size * 0.42 + 2.5;
    };

    const drawSectionTitle = (title: string) => {
      pdf.setFillColor(109, 40, 217);
      pdf.roundedRect(left, y, right - left, 8, 2, 2, "F");
      text(title, left + 4, y + 5.7, 12, true, [255, 255, 255]);
      y += 12;
    };

    const safePdfName = (role: SignRole) => {
      const signed = getSignedEntry(entries, role);
      return signed ? getRoleSigner(selectedDocument, role) || signed.signerName || signed.signedBy || "-" : "-";
    };

    const safePdfDate = (role: SignRole) => {
      const signed = getSignedEntry(entries, role);
      return signed ? formatDateTime(signed.signedAt) : "-";
    };

    const safePdfStatus = (role: SignRole) => {
      const signed = getSignedEntry(entries, role);
      return signed ? "Signed" : statusForRole(entries, role, selectedDocument.monthKey);
    };

    const safePdfSignature = (role: SignRole) => {
      const signed = getSignedEntry(entries, role);
      return signed?.signatureDataUrl || "";
    };

    pdf.setFillColor(95, 39, 159);
    pdf.rect(0, 0, pageWidth, 24, "F");
    text("QA Score Monthly Report", left, 10, 17, true, [255, 255, 255]);
    text("Official monthly QA acknowledgement form", left, 17, 11, false, [255, 255, 255]);

    y = 33;
    drawSectionTitle("Current View");

    const infoRows = [
      ["Agent", selectedDocument.agentName, "Month", selectedDocument.monthLabel],
      ["Reviewed Cases", `${selectedDocument.caseCount}`, "Critical Cases", "-"],
      ["Cases Reviewed", `${selectedDocument.caseCount}/${CASE_TARGET}`, "Need More to 10", `${needMoreToTarget}`],
      ["Average Score", selectedDocument.averageScore.toFixed(2), "Monthly Grade", selectedDocument.grade],
      ["Document Status", isComplete ? "Completed" : "Incomplete Signature", "Document Ref.", selectedDocument.documentHash],
    ];

    infoRows.forEach((row) => {
      const yy = y;
      pdf.setFillColor(248, 250, 252);
      pdf.rect(left, yy - 5, right - left, 8, "F");
      text(row[0], left + 3, yy, 10, true, [100, 116, 139]);
      text(row[1], left + 34, yy, 11, true, [31, 41, 55]);
      text(row[2], left + 98, yy, 10, true, [100, 116, 139]);
      text(row[3], left + 132, yy, 11, true, [31, 41, 55]);
      y += 9;
    });

    y += 2;
    drawSectionTitle("Incentive Summary");
    const incentiveRows = [
      ["Estimated Incentive", individualIncentive.label || "No Incentive", "Payment Status", readyForIncentive ? "Ready to Pay" : "Hold / Not Ready"],
      ["Cash (THB)", formatBahtAmount(individualIncentive.cash || 0), "RBH Promo (THB)", formatBahtAmount(individualIncentive.promo || 0)],
      ["Remark", individualIncentive.remark || "-", "Condition", readyForIncentive ? "Signature completed" : "Waiting signature completion"],
    ];
    incentiveRows.forEach((row) => {
      const yy = y;
      pdf.setFillColor(248, 250, 252);
      pdf.rect(left, yy - 5, right - left, 8, "F");
      text(row[0], left + 3, yy, 10, true, [100, 116, 139]);
      text(row[1], left + 34, yy, 11, true, [31, 41, 55]);
      text(row[2], left + 98, yy, 10, true, [100, 116, 139]);
      text(row[3], left + 132, yy, 11, true, [31, 41, 55]);
      y += 9;
    });

    if (isHistoricalPaidPeriod(selectedDocument.monthKey)) {
      line("Historical Period: January–April · Completed", 10);
    }
    if (hasPendingAppeal) {
      line(`Appeal in Progress · ${selectedPendingAppeals.length} case(s) pending. Acknowledgment and signatures are unavailable.`, 10);
    }

    y += 3;
    drawSectionTitle("Monthly Case List");

    const headerY = y;
    pdf.setFillColor(237, 233, 254);
    pdf.rect(left, headerY - 5, right - left, 8, "F");
    text("Seq", left + 2, headerY, 10, true, [88, 28, 135]);
    text("Case Date", left + 15, headerY, 10, true, [88, 28, 135]);
    text("Case ID", left + 43, headerY, 10, true, [88, 28, 135]);
    text("Inquiry", left + 72, headerY, 10, true, [88, 28, 135]);
    text("Final Score", left + 142, headerY, 10, true, [88, 28, 135]);
    text("Grade", left + 172, headerY, 10, true, [88, 28, 135]);
    y += 8;

    const caseRows = selectedDocument.cases.slice(0, 10);
    for (let i = 0; i < 10; i += 1) {
      const item = caseRows[i];
      const rowY = y;
      pdf.setDrawColor(226, 232, 240);
      pdf.setFillColor(i % 2 === 0 ? 255 : 248, i % 2 === 0 ? 255 : 250, i % 2 === 0 ? 255 : 252);
      pdf.rect(left, rowY - 5, right - left, 10, "FD");

      text(String(i + 1), left + 3, rowY, 9, true);
      text(formatPdfDate(item?.auditDate), left + 15, rowY, 9);
      text(item?.caseId || "-", left + 43, rowY, 9, true);
      const inquiryLines = pdf.splitTextToSize(item?.inquiry || "-", 66);
      text(Array.isArray(inquiryLines) ? inquiryLines[0] : String(inquiryLines), left + 72, rowY, 9);
      text(item ? item.finalScore.toFixed(2) : "-", left + 144, rowY, 9, true);
      text(item?.grade || "-", left + 174, rowY, 9, true);
      y += 10;
    }

    pdf.addPage();
    y = 18;
    drawSectionTitle("Acknowledgement / Signature");
    line("รับทราบผลการประเมินประจำเดือน โดยลงนามตามตำแหน่งด้านล่าง", 11);

    const drawSignatureBox = (x: number, yy: number, w: number, h: number, role: SignRole, label: string) => {
      pdf.setDrawColor(203, 213, 225);
      pdf.setFillColor(255, 255, 255);
      pdf.roundedRect(x, yy, w, h, 3, 3, "FD");

      text(label, x + 4, yy + 7, 11, true, [88, 28, 135]);
      const signatureImage = safePdfSignature(role);
      if (signatureImage) {
        try {
          pdf.addImage(signatureImage, "PNG", x + 4, yy + 10, 50, 15);
        } catch {
          text("ลงชื่อ ........................................................", x + 4, yy + 17, 11);
        }
      } else {
        text("ลงชื่อ ........................................................", x + 4, yy + 17, 11);
      }
      text(safePdfName(role), x + 4, yy + 29, 12, true, [31, 41, 55]);
      text(label, x + 4, yy + 37, 10, false, [100, 116, 139]);
      text(`วันที่ ${safePdfDate(role)}`, x + 4, yy + 45, 10);
      text(`Status: ${safePdfStatus(role)}`, x + 4, yy + 51, 10, true, safePdfStatus(role) === "Signed" ? [5, 150, 105] : [180, 83, 9]);
    };

    const boxW = 86;
    const boxH = 54;
    drawSignatureBox(left, y, boxW, boxH, "Agent", "Agent ผู้ถูกประเมิน");
    drawSignatureBox(left + 98, y, boxW, boxH, "Senior", "Senior หัวหน้าทีมผู้ถูกประเมิน");
    y += boxH + 8;
    drawSignatureBox(left, y, boxW, boxH, "Supervisor", "Supervisor หัวหน้าแผนก");
    drawSignatureBox(left + 98, y, boxW, boxH, "QA", "QA ผู้ตรวจสอบ");

    y += boxH + 8;
    pdf.setFillColor(248, 250, 252);
    pdf.roundedRect(left, y, right - left, 13, 3, 3, "F");
    text("PDF จะแสดงชื่อเฉพาะผู้ที่ Signed แล้วเท่านั้น หากยังไม่ Signed จะแสดงเป็น -", left + 4, y + 8, 10, false, [71, 85, 105]);

    const fileName = `QA Score Monthly ${selectedDocument.monthLabel}_${selectedDocument.agentName.replace(/[^a-zA-Z0-9ก-๙]+/g, "_")}.pdf`;
    downloadBlob(pdf.output("blob"), fileName);
    setPdfMessage(`Generated ${fileName}`);
    window.setTimeout(() => setPdfMessage(""), 3500);
  };

  // One explicit approval signs the current user's own assigned roles only.
  // An old signature is reusable ink, never evidence that another person approved December.
  const bulkSignDecemberOwnRoles = async () => {
    if (decemberBulkRef.current) return;
    const closeout = finalMonthCloseout("2026-12");
    if (!closeout || new Date() < closeout.openAt || new Date() > closeout.dueAt) {
      setPaymentMessage("December signature window is not open.");
      return;
    }
    decemberBulkRef.current = true;
    setDecemberBulkBusy(true);
    try {
      const [{ fetchStoredUserProfiles }, stored] = await Promise.all([
        import("./userRoleStore"), fetchStoredSignatureDocuments(),
      ]);
      const profiles = await fetchStoredUserProfiles({ requireFresh: true });
      const directory = new Map(accounts.map(account => [account.username.trim().toLowerCase(), account]));
      for (const profile of profiles) directory.set(profile.username.trim().toLowerCase(), profile);
      const freshDocs = await loadCanonicalSignatureDocuments(Array.from(directory.values()));
      const decemberDocs = freshDocs.filter(doc => doc.monthKey === "2026-12");
      const previous = new Map(documents.filter(doc => doc.monthKey === "2026-12").map(doc => [doc.id, doc.documentHash]));
      const changed = decemberDocs.length !== previous.size || decemberDocs.some(doc => previous.get(doc.id) !== doc.documentHash);
      setDocuments(freshDocs);
      const syncStored = (rows: StoredSignatureDocument[]) => {
        setSignatures(Object.fromEntries(rows.map(row => [row.docId, row.entries as SignatureEntry[]])));
        setConfirmedDocs(Object.fromEntries(rows.filter(row => row.confirmedAt).map(row => [row.docId, row.confirmedAt!])));
        setResultLockedDocs(Object.fromEntries(rows.filter(row => row.resultLockedAt || row.confirmedAt).map(row => [row.docId, row.resultLockedAt || row.confirmedAt || ""])));
      };
      syncStored(stored);
      if (changed) {
        setPaymentMessage("โหลดผล QA ล่าสุดแล้ว กรุณาตรวจจำนวนเคสและคะแนนใหม่ก่อนยืนยันลงนามแบบกลุ่ม");
        return;
      }
      const remoteById = new Map(stored.map(row => [row.docId, row]));
      const roleInk = new Map<SignRole, string>();
      const tasks: Array<{ doc: SignatureDocument; role: SignRole; signatureDataUrl: string; revision: string }> = [];
      let incomplete = 0;
      for (const doc of decemberDocs) {
        if (!canMonitorDocument(currentUser, doc)) continue;
        if (doc.caseCount < CASE_TARGET) { incomplete++; continue; }
        if (!appealStatusVerified || doc.cases.some(item => pendingAppealCaseMap.has(item.caseId))) continue;
        const row = remoteById.get(doc.id);
        const entries = (row?.entries || []) as SignatureEntry[];
        for (const role of SIGNATURE_FLOW) {
          if (!canSignIdentity(currentUser, doc, role) || getCompletedEntry(entries, role) || !canSignRoleByDate(doc.monthKey, entries, role)) continue;
          if (!roleInk.has(role)) {
            let ink = await fetchStoredSignatureLibraryEntry(getSavedSignatureKey(role));
            if (!await signatureImageContainsInk(ink || "")) {
              const prior = stored.filter(item => item.docId.startsWith("2026-11::"))
                .flatMap(item => item.entries).filter(item => item.role === role && item.status === "Signed" &&
                  currentUserMatchesName(currentUser, item.signerName) && currentUserMatchesName(currentUser, item.signedBy))
                .sort((a, b) => b.signedAt.localeCompare(a.signedAt));
              ink = "";
              for (const item of prior) if (await signatureImageContainsInk(item.signatureDataUrl || "")) {
                ink = item.signatureDataUrl || ""; break;
              }
            }
            roleInk.set(role, await signatureImageContainsInk(ink || "") ? ink : "");
          }
          const ink = roleInk.get(role) || "";
          if (ink) tasks.push({ doc, role, signatureDataUrl: ink, revision: row?.resultRevision || "" });
        }
      }
      if (!tasks.length) {
        setPaymentMessage("ไม่มีรายการลงนามด้วยลายเซ็นของบัญชีนี้ที่ผ่านเงื่อนไข (เคสไม่ครบ " + incomplete + " เอกสาร)");
        return;
      }
      const summary = tasks.map(task => task.doc.agentName + " · " + task.role + " · " + task.doc.averageScore.toFixed(2)).join("\n");
      if (!window.confirm("ยืนยันลงนามด้วยลายเซ็นของคุณในผล QA ธันวาคม " + tasks.length + " รายการ? หากเป็น Agent ถือเป็นการรับทราบผลของตนเองด้วย\n\n" + summary)) return;
      await assertAppealsResolved([...new Map(tasks.map(task => [task.doc.id, task.doc])).values()]);
      let completed = 0;
      const failures: string[] = [];
      for (const task of tasks) {
        try {
          const signedAt = new Date().toISOString();
          if (new Date(signedAt) > closeout.dueAt) throw new Error("หมดเวลาลงนาม");
          const saved = await appendDecemberOwnSignature(task.doc.id, {
            role: task.role, signerName: getRoleSigner(task.doc, task.role),
            signedBy: currentUser.displayName || currentUser.username, signedAt,
            status: "Signed", signatureDataUrl: task.signatureDataUrl,
            note: "December bulk signature explicitly confirmed by assigned signer",
          }, { expectedRevision: task.revision, confirmedBy: currentUser.username });
          if (saved) completed++;
        } catch (error) { failures.push(task.doc.agentName + " (" + task.role + "): " + (error instanceof Error ? error.message : "บันทึกไม่สำเร็จ")); }
      }
      syncStored(await fetchStoredSignatureDocuments());
      setPaymentMessage("ลงนามของบัญชีนี้สำเร็จ " + completed + "/" + tasks.length + " รายการ · เคสไม่ครบ " + incomplete + " เอกสาร" + (failures.length ? " · " + failures.join("; ") : ""));
    } catch (error) {
      setPaymentMessage(error instanceof Error ? error.message : "ตรวจสอบข้อมูลเดือนธันวาคมไม่สำเร็จ");
    } finally { decemberBulkRef.current = false; setDecemberBulkBusy(false); }
  };

  const paymentDocumentsForExport = async () => {
    let records = coachingRecords;
    if (selectedMonth >= COACHING_WORKFLOW_START) {
      try {
        records = await fetchStoredCoachingRecords({ allowCache: false, forceRefresh: true });
        setCoachingRecords(records);
        setCoachingStatusVerified(true);
      } catch {
        setCoachingStatusVerified(false);
        throw new Error("Coaching / QA Review Verification Failed. Refresh before exporting payment.");
      }
    }
    // Final December closeout: read actual persisted signatures for all four roles.
    // Never substitute a prior month's ink or trust cached signature state for payment.
    let exportSignatures = signatures;
    let candidates = requirePaymentCycleIncentiveDocuments(selectedMonth, selectedMonthPaymentExportDocs);
    if (finalMonthCloseout(selectedMonth)) {
      const stored = await fetchStoredSignatureDocuments();
      exportSignatures = Object.fromEntries(stored.map(row => [row.docId, row.entries as SignatureEntry[]]));
      setSignatures(exportSignatures);
      const current = documents.filter(doc => doc.monthKey === selectedMonth && doc.eligibleByScore &&
        getDocumentIncentive(doc).cash > 0 && canExportMonthlyPaymentDocument(currentUser, doc));
      const preceding = documents.filter(doc => doc.monthKey === shiftPaymentMonth(selectedMonth, -1) &&
        canExportMonthlyPaymentDocument(currentUser, doc))
        .map(doc => ({ ...doc, carryOverFrom: doc.monthKey, paymentCycle: selectedMonth }));
      candidates = requirePaymentCycleIncentiveDocuments(selectedMonth, [...current, ...preceding]);
    }
    const eligible = candidates.filter(doc => {
      const entries = effectiveEntriesForDoc(doc, exportSignatures);
      return doc.carryOverFrom
        ? isLateSignedDocument(doc, entries, pendingAppealCaseMap, records) &&
          lateSignaturePaymentCycle(doc, entries, records) === selectedMonth
        : isPaymentReadyDocument(doc, entries, pendingAppealCaseMap, records);
    });
    // Exporting is not proof of payment. Only a confirmed-sent ledger
    // excludes an already paid prior-month recipient.
    const sourceMonths = [...new Set(eligible.filter(doc => doc.carryOverFrom).map(doc => doc.monthKey))];
    const confirmedPaid = new Set<string>();
    for (const sourceMonth of sourceMonths) {
      const sourceBatch = await fetchMonthlyPaymentBatch(sourceMonth);
      if (sourceBatch?.confirmedSentAt) {
        for (const id of sourceBatch.documentIds) confirmedPaid.add(id);
      }
    }
    const scopedEligible = eligible.filter(doc => canExportMonthlyPaymentDocument(currentUser, doc) &&
      (!doc.carryOverFrom || !confirmedPaid.has(doc.id)));
    const verifiedEligible: SignatureDocument[] = [];
    for (const doc of scopedEligible) {
      const entries = effectiveEntriesForDoc(doc, exportSignatures);
      const valid = await Promise.all(SIGNATURE_FLOW.map(async role => {
        if (getWaivedEntry(entries, role)) return role === "Agent";
        const signed = getSignedEntry(entries, role);
        if (role === "Senior" && !isAssignedSeniorSignature(doc, signed)) return false;
        return Boolean(signed && (doc.monthKey < "2026-09" ||
          await signatureImageContainsInk(signed.signatureDataUrl || "")));
      }));
      if (valid.every(Boolean)) verifiedEligible.push(doc);
      else console.warn("Payment export skipped unverified signature image/identity", doc.id);
    }
    if (!verifiedEligible.length) throw new Error("ไม่มี Agent ที่มีลายเซ็นจริงครบและผ่าน Coaching/QA Review ในรอบนี้");
    assertUnambiguousPaymentAgents(verifiedEligible, documents.filter(doc => canExportMonthlyPaymentDocument(currentUser, doc)));
    await assertAppealsResolved(verifiedEligible);
    return { eligible: verifiedEligible, exportSignatures };
  };

  // Read-only final-month calculation for the QA owner. This is not an
  // authorization, acknowledgment, signature, waiver, or payment ledger write.
  const exportDecemberCloseoutReport = async (format: "pdf" | "excel") => {
    if (!canExportMonthlyPayment(currentUser) || selectedMonth !== "2026-12") return;
    try {
      const [latestDocs, stored, logs, records] = await Promise.all([
        loadCanonicalSignatureDocuments(accounts),
        fetchStoredSignatureDocuments(),
        fetchAppealEvents(undefined, { forceRefresh: true }),
        fetchStoredCoachingRecords({ allowCache: false, forceRefresh: true }),
      ]);
      const current = latestDocs.filter(doc => doc.monthKey === "2026-12" &&
        canExportMonthlyPaymentDocument(currentUser, doc));
      if (!current.length) throw new Error("No December evaluation records found.");
      assertUnambiguousPaymentAgents(current, current);
      const storedById = new Map(stored.map(row => [row.docId, row]));
      const pending = buildPendingSignatureAppealCaseMap(logs);
      const rows = current.map(doc => {
        const entries = (storedById.get(doc.id)?.entries || []) as SignatureEntry[];
        const coaching = monthlyCoachingPaymentStatus(doc.monthKey, doc.agentName, records, doc.agentId);
        const statuses = SIGNATURE_FLOW.map(role => role + ": " + (getCompletedEntry(entries, role)?.status || "Pending"));
        const hasAppeal = doc.cases.some(item => pending.has(item.caseId));
        const amount = doc.eligibleByScore ? getDocumentIncentive(doc).cash : 0;
        return { agent: doc.agentName, senior: doc.seniorName, cases: doc.caseCount,
          score: Number(doc.averageScore.toFixed(2)), grade: doc.grade, amount,
          appeal: hasAppeal ? "Pending" : "No pending appeal",
          coaching: coaching.onTime ? "Complete" : (coaching.reason || "Pending"),
          signatures: statuses.join(" / "), ref: getMonthlyDocumentRef(doc, latestDocs) };
      });
      const generatedAt = new Date().toISOString();
      const preparedBy = currentUser.displayName || currentUser.username;
      const total = rows.reduce((sum, row) => sum + row.amount, 0);
      const name = "December_2026_QA_Closeout_UNAPPROVED";
      if (format === "excel") {
        const workbook = XLSX.utils.book_new();
        const sheet = XLSX.utils.aoa_to_sheet([
          ["DECEMBER 2026 QA CLOSEOUT - UNAPPROVED"],
          ["For review only. Not a payment authorization. No signatures or approvals are created."],
          ["Prepared by", preparedBy, "Generated at", generatedAt],
          ["Estimated incentive by score (THB)", total],
          [],
          ["Document Ref", "Agent", "Senior / Team Lead", "Cases", "Avg QA", "Grade", "Estimated incentive THB", "Appeal", "Coaching / QA Review", "Recorded signature status"],
          ...rows.map(row => [row.ref, row.agent, row.senior, row.cases, row.score, row.grade, row.amount, row.appeal, row.coaching, row.signatures]),
        ]);
        sheet["!cols"] = [20, 36, 32, 10, 12, 10, 24, 24, 48, 80].map(wch => ({ wch }));
        XLSX.utils.book_append_sheet(workbook, sheet, "December QA Closeout");
        XLSX.writeFile(workbook, name + ".xlsx");
      } else {
        const pdf = new jsPDF({ unit: "mm", format: "a4" });
        registerTHSarabunNew(pdf);
        const header = () => {
          pdf.setFont("THSarabunNew", "bold"); pdf.setFontSize(19); pdf.setTextColor(88, 28, 135);
          pdf.text("DECEMBER 2026 QA CLOSEOUT", 12, 16);
          pdf.setTextColor(153, 27, 27); pdf.setFontSize(14);
          pdf.text("UNAPPROVED - FOR REVIEW ONLY - NOT A PAYMENT AUTHORIZATION", 12, 23);
          pdf.setFont("THSarabunNew", "normal"); pdf.setFontSize(12); pdf.setTextColor(31, 41, 55);
          pdf.text("Prepared by: " + preparedBy + " | " + generatedAt, 12, 30);
          pdf.text("Estimated incentive by score: THB " + formatBahtAmount(total) + " | Agents: " + rows.length, 12, 36);
        };
        header();
        let y = 46;
        for (const row of rows) {
          const lines = [
            row.agent + "  |  " + row.ref,
            "Cases: " + row.cases + "  |  QA: " + row.score.toFixed(2) + "%  |  Grade: " + row.grade + "  |  Estimated THB " + formatBahtAmount(row.amount),
            "Senior: " + (row.senior || "-") + "  |  Appeal: " + row.appeal,
            "Coaching: " + row.coaching,
            row.signatures,
          ].flatMap(line => pdf.splitTextToSize(line, 184) as string[]);
          const h = lines.length * 5.5 + 6;
          if (y + h > 280) { pdf.addPage(); header(); y = 46; }
          pdf.setDrawColor(215, 215, 225); pdf.line(12, y - 3, 198, y - 3);
          pdf.text(lines, 12, y, { lineHeightFactor: 1.15 });
          y += h;
        }
        downloadBlob(pdf.output("blob"), name + ".pdf");
      }
      setPaymentMessage("สร้างรายงานสรุปเดือนธันวาคมแล้ว (ยังไม่อนุมัติจ่าย) · " + rows.length + " คน · ยอดตามคะแนน " + formatBahtAmount(total) + " บาท");
    } catch (error) {
      setPaymentMessage(error instanceof Error ? error.message : "December closeout export failed.");
    }
  };

  const generatePaymentExcel = async () => {
    if (!canExportMonthlyPayment(currentUser)) {
      window.alert("เฉพาะ Quality Assurance และ Supervisor เท่านั้นที่ดาวน์โหลด Monthly Payment ได้");
      return;
    }
    if (selectedMonth === "all") {
      window.alert("กรุณาเลือกเดือนก่อน Generate Excel");
      return;
    }
    if (!selectedMonthPaymentExportDocs.length && !finalMonthCloseout(selectedMonth)) {
      window.alert("ยังไม่มี Agent ที่เข้าเงื่อนไข Export ในเดือนนี้");
      return;
    }
    try {
      const { eligible, exportSignatures: signatures } = await paymentDocumentsForExport();
      generatePaymentExcelFile(selectedMonth, eligible, signatures, documents);
      setPaymentMessage(`Generated ${makePaymentFileName(selectedMonth)}`);
      window.setTimeout(() => setPaymentMessage(""), 3500);
    } catch (error) {
      if (selectedMonth === "2026-12" && error instanceof Error &&
          error.message === "ไม่มี Agent ที่มีลายเซ็นจริงครบและผ่าน Coaching/QA Review ในรอบนี้") {
        await exportDecemberCloseoutReport("excel");
        return;
      }
      console.error("Generate payment Excel failed", error);
      setPaymentMessage(error instanceof Error ? `Generate Excel failed: ${error.message}` : "Generate Excel failed");
    }
  };

  const generatePaymentPdf = async () => {
    if (!canExportMonthlyPayment(currentUser)) {
      window.alert("เฉพาะ Quality Assurance และ Supervisor เท่านั้นที่ดาวน์โหลด Monthly Payment ได้");
      return;
    }
    if (selectedMonth === "all") {
      window.alert("กรุณาเลือกเดือนก่อน Generate Payment PDF");
      return;
    }
    if (!selectedMonthPaymentExportDocs.length && !finalMonthCloseout(selectedMonth)) {
      window.alert("ยังไม่มี Agent ที่เข้าเงื่อนไข Export ในเดือนนี้");
      return;
    }
    try {
      const { eligible, exportSignatures: signatures } = await paymentDocumentsForExport();
      const fileName = generatePaymentPdfFile(selectedMonth, eligible, signatures, documents);
      setPaymentMessage(`Generated ${fileName}`);
      window.setTimeout(() => setPaymentMessage(""), 3500);
    } catch (error) {
      if (selectedMonth === "2026-12" && error instanceof Error &&
          error.message === "ไม่มี Agent ที่มีลายเซ็นจริงครบและผ่าน Coaching/QA Review ในรอบนี้") {
        await exportDecemberCloseoutReport("pdf");
        return;
      }
      console.error("Generate payment PDF failed", error);
      setPaymentMessage(error instanceof Error ? `Generate PDF failed: ${error.message}` : "Generate PDF failed");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <div className="rounded-[28px] border border-violet-200 bg-white px-8 py-7 text-center shadow-[0_24px_70px_rgba(109,40,217,0.12)]">
          <div className="mx-auto h-11 w-11 animate-spin rounded-full border-4 border-violet-100 border-t-violet-700" />
          <div className="mt-3 text-lg font-black text-violet-800">Loading Signature Center</div>
          <div className="mt-1 text-sm text-slate-500">Preparing acknowledgment documents</div>
        </div>
      </div>
    );
  }

  if (loadMessage) {
    return (
      <div className="rounded-[30px] border border-rose-200 bg-rose-50 p-6 text-rose-700">
        <div className="text-lg font-black">โหลดข้อมูล Signature ไม่สำเร็จ</div>
        <div className="mt-2 text-sm">{loadMessage}</div>
      </div>
    );
  }

  if (reportExportOnly) {
    return (
      <div data-payment-export-only="true" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
        <h2 className="text-xl font-semibold text-slate-900">Payment / Final Signed</h2>
        <p className="mt-1 text-sm text-slate-500">เลือกช่วงเวลาและเอกสาร จากนั้นดาวน์โหลดไฟล์ โดยใช้กฎตรวจสอบการลงนามและการจ่ายเงินเดิม</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-600">Month
            <select className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)}>
              <option value="all">Select Month</option>
              {monthOptions.map(value => <option key={value} value={value}>{getMonthLabel(value)}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">Final Signed Document
            <select className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" value={selectedDocumentId} onChange={e => setSelectedDocumentId(e.target.value)}>
              <option value="">Select Agent / Document</option>
              {documents.filter(doc => selectedMonth === "all" || doc.monthKey === selectedMonth).filter(doc => canMonitorDocument(currentUser, doc)).map(doc => (
                <option key={doc.id} value={doc.id}>{doc.agentName} · {getMonthLabel(doc.monthKey)}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-4 rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
          {selectedMonth === "all" ? "กรุณาเลือกเดือน" : `เดือน ${getMonthLabel(selectedMonth)} · พร้อมออกไฟล์เอกสารประเมินเดือนนี้ ${selectedMonthReportOnTimeDocs.length} คน · ยกยอดจากเดือนก่อน ${selectedMonthCarryOverDocs.length} คน · รวม ${selectedMonthPaymentExportDocs.length} รายการ`}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {selectedMonth === "2026-12" && canExportMonthlyPayment(currentUser) && <>
                <button type="button" onClick={() => exportDecemberCloseoutReport("pdf")} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900">December Closeout PDF (Unapproved)</button>
                <button type="button" onClick={() => exportDecemberCloseoutReport("excel")} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900">December Closeout Excel (Unapproved)</button>
              </>}
          <button type="button" onClick={generatePaymentPdf} disabled={!canGenerateMonthlyPayment} className="rounded-xl bg-violet-700 px-4 py-3 text-sm font-semibold text-white disabled:bg-slate-300">Monthly Payment PDF</button>
          <button type="button" onClick={generatePaymentExcel} disabled={!canGenerateMonthlyPayment} className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 disabled:opacity-40">Monthly Payment Excel</button>
          <button type="button" onClick={generatePdf} disabled={!selectedDocument} className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 disabled:opacity-40">Final Signed PDF</button>
        </div>
        {paymentMessage || pdfMessage ? <p role="status" className="mt-3 text-sm text-slate-600">{paymentMessage || pdfMessage}</p> : null}
      </div>
    );
  }

  return (
    <div data-signature-ui-v26 className="-m-4 min-h-screen bg-[#f3f0fa] text-slate-950 sm:-m-6">
      <div className="min-h-screen bg-[#f3f0fa]">
        <style>{`
          @import url("https://fonts.googleapis.com/css2?family=Kanit:wght@400;500;600;700&display=swap");
          [data-signature-ui-v26],
          [data-signature-ui-v26] button,
          [data-signature-ui-v26] input,
          [data-signature-ui-v26] select,
          [data-signature-ui-v26] textarea {
            font-family: "Kanit", "Noto Sans Thai", sans-serif;
          }
        `}</style>
        <PageHero
          eyebrow="Documents"
          title="Signatures"
          subtitle="ติดตามเอกสารลงนาม แยกตามเดือนและสถานะ พร้อมตรวจสอบผู้ที่ยังต้องดำเนินการ"
        />
        <main className="min-w-0 bg-[#f3f0fa] p-4 sm:p-6">
          {selectedEvaluationHold ? <EvaluationActivityUnavailable label={selectedEvaluationHold.label} /> : null}
          <div
            className={`grid items-start gap-5 ${
              !reportCenter ? "grid-cols-1" : actionSidebarMode === "expanded"
                ? "lg:grid-cols-[200px_minmax(0,1fr)]"
                : actionSidebarMode === "collapsed"
                  ? "lg:grid-cols-[60px_minmax(0,1fr)]"
                  : "grid-cols-1"
            }`}
          >
            {!reportCenter ? null : actionSidebarMode === "hidden" ? (
              <div className="order-1 flex justify-start lg:col-span-full">
                <button
                  type="button"
                  onClick={() => setActionSidebarMode("expanded")}
                  className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs font-semibold text-violet-700 shadow-sm transition hover:bg-violet-50"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-100 text-xs font-bold">DA</span>
                  Show Document Actions
                </button>
              </div>
            ) : (
              <aside className="order-1 sticky top-4 z-30 rounded-[20px] border border-violet-100 bg-white p-2.5 shadow-[0_14px_34px_rgba(88,28,135,0.10)]">
                <div className="flex items-center justify-between gap-2 px-1">
                  {actionSidebarMode === "expanded" ? (
                    <div className="min-w-0">
                      <div className="text-[9px] font-semibold uppercase tracking-[0.16em] text-violet-500">
                        Signatures
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-slate-950">Document Actions</div>
                    </div>
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-100 to-fuchsia-100 text-[10px] font-bold text-violet-700">
                      DA
                    </div>
                  )}

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title={actionSidebarMode === "expanded" ? "Collapse actions" : "Expand actions"}
                      aria-label={actionSidebarMode === "expanded" ? "Collapse Document Actions" : "Expand Document Actions"}
                      onClick={() =>
                        setActionSidebarMode((current) => (current === "expanded" ? "collapsed" : "expanded"))
                      }
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-600 transition hover:border-violet-200 hover:bg-violet-50 hover:text-violet-700"
                    >
                      {actionSidebarMode === "expanded" ? "‹" : "›"}
                    </button>
                    <button
                      type="button"
                      title="Hide Document Actions"
                      aria-label="Hide Document Actions"
                      onClick={() => setActionSidebarMode("hidden")}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                    >
                      ×
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid gap-2">
                  <div className="group relative">
                    <button
                      type="button"
                      title="Monthly Payment PDF"
                      aria-label="Monthly Payment PDF"
                      onClick={generatePaymentPdf}
                      disabled={!canGenerateMonthlyPayment}
                      className={`flex w-full items-center rounded-xl bg-gradient-to-r from-violet-700 to-fuchsia-600 text-xs font-semibold text-white shadow-[0_8px_18px_rgba(124,58,237,0.20)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_22px_rgba(124,58,237,0.28)] disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300 disabled:shadow-none ${
                        actionSidebarMode === "expanded"
                          ? "gap-2.5 px-2.5 py-2.5 text-left"
                          : "justify-center px-2 py-2.5"
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/18 text-[9px] font-bold">
                        PDF
                      </span>
                      {actionSidebarMode === "expanded" ? <span>Monthly Payment PDF</span> : null}
                    </button>
                    <div
                      role="tooltip"
                      className="pointer-events-none invisible absolute left-full top-1/2 z-50 ml-3 w-64 -translate-y-1/2 rounded-xl border border-violet-100 bg-slate-950 px-3 py-2.5 text-left opacity-0 shadow-xl transition group-hover:visible group-hover:opacity-100"
                    >
                      <div className="text-xs font-semibold text-white">Monthly Payment PDF</div>
                      <div className="mt-1 text-[11px] font-normal leading-5 text-slate-300">
                        ส่งออกรายงานสรุป Incentive ของเดือนที่เลือกเป็นไฟล์ PDF
                      </div>
                    </div>
                  </div>

                  <div className="group relative">
                    <button
                      type="button"
                      title="Monthly Payment Excel"
                      aria-label="Monthly Payment Excel"
                      onClick={generatePaymentExcel}
                      disabled={!canGenerateMonthlyPayment}
                      className={`flex w-full items-center rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 text-xs font-semibold text-emerald-700 transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-[0_8px_18px_rgba(16,185,129,0.14)] disabled:cursor-not-allowed disabled:border-slate-200 disabled:from-slate-100 disabled:to-slate-100 disabled:text-slate-400 disabled:shadow-none ${
                        actionSidebarMode === "expanded"
                          ? "gap-2.5 px-2.5 py-2.5 text-left"
                          : "justify-center px-2 py-2.5"
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-[9px] font-bold text-emerald-700">
                        XLS
                      </span>
                      {actionSidebarMode === "expanded" ? <span>Monthly Payment Excel</span> : null}
                    </button>
                    <div
                      role="tooltip"
                      className="pointer-events-none invisible absolute left-full top-1/2 z-50 ml-3 w-64 -translate-y-1/2 rounded-xl border border-emerald-100 bg-slate-950 px-3 py-2.5 text-left opacity-0 shadow-xl transition group-hover:visible group-hover:opacity-100"
                    >
                      <div className="text-xs font-semibold text-white">Monthly Payment Excel</div>
                      <div className="mt-1 text-[11px] font-normal leading-5 text-slate-300">
                        ส่งออกข้อมูล Incentive ของเดือนที่เลือกเป็นไฟล์ Excel
                      </div>
                    </div>
                  </div>

                  <div className="group relative">
                    <button
                      type="button"
                      title="Final Signed PDF"
                      aria-label="Final Signed PDF"
                      onClick={generatePdf}
                      disabled={!selectedDocument}
                      className={`flex w-full items-center rounded-xl bg-gradient-to-r from-slate-950 to-indigo-950 text-xs font-semibold text-white shadow-[0_8px_18px_rgba(30,41,59,0.18)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_22px_rgba(30,41,59,0.26)] disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300 disabled:shadow-none ${
                        actionSidebarMode === "expanded"
                          ? "gap-2.5 px-2.5 py-2.5 text-left"
                          : "justify-center px-2 py-2.5"
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[8px] font-bold">
                        FINAL
                      </span>
                      {actionSidebarMode === "expanded" ? <span>Final Signed PDF</span> : null}
                    </button>
                    <div
                      role="tooltip"
                      className="pointer-events-none invisible absolute left-full top-1/2 z-50 ml-3 w-64 -translate-y-1/2 rounded-xl border border-indigo-100 bg-slate-950 px-3 py-2.5 text-left opacity-0 shadow-xl transition group-hover:visible group-hover:opacity-100"
                    >
                      <div className="text-xs font-semibold text-white">Final Signed PDF</div>
                      <div className="mt-1 text-[11px] font-normal leading-5 text-slate-300">
                        {selectedDocument
                          ? `สร้างเอกสารฉบับสมบูรณ์ของ ${selectedDocument.agentName} พร้อมข้อมูลการลงนาม`
                          : "กรุณาเลือกรายชื่อหรือเลขเอกสารจาก Document List ก่อน Generate"}
                      </div>
                    </div>
                  </div>
                </div>

                {actionSidebarMode === "expanded" ? (
                  <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-2 text-[10px] font-normal leading-4 text-slate-500">
                    Monthly Payment ให้เลือกเดือน • Final Signed PDF ให้เลือกรายชื่อหรือเลขเอกสารก่อน
                  </div>
                ) : null}
              </aside>
            )}

            <div className="order-2 min-w-0 space-y-5">
              <section data-signature-redesign className="space-y-5">
        <header className="rounded-[28px] border border-violet-100 bg-white px-5 py-4 shadow-[0_18px_50px_rgba(88,28,135,0.08)] sm:px-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.16em] text-violet-600">Document View</div>
              <p className="mt-1 text-sm font-normal text-slate-500">เลือกดูคิวงานปัจจุบันหรือประวัติเอกสาร</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setDocumentView("queue")}
                className={`rounded-xl px-4 py-2.5 text-sm font-black transition ${
                  documentView === "queue"
                    ? "bg-violet-700 text-white shadow-[0_10px_24px_rgba(109,40,217,0.22)]"
                    : "border border-violet-100 bg-white text-violet-700 hover:bg-violet-50"
                }`}
              >
                My Queue ({filteredDocuments.length})
              </button>
              <button
                type="button"
                onClick={() => setDocumentView("history")}
                className={`rounded-xl px-4 py-2.5 text-sm font-black transition ${
                  documentView === "history"
                    ? "bg-slate-950 text-white"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {isQaUser ? "Tracking" : "History"} ({historyFilteredDocuments.length})
              </button>
            </div>
          </div>
        </header>

        <section className="rounded-[26px] border border-violet-100 bg-white p-4 shadow-[0_16px_42px_rgba(88,28,135,0.06)]">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(260px,360px)_170px_140px_210px_auto]">
            <div className="block">
              <span className="mb-1.5 block text-xs font-black text-slate-500">Search</span>
              <div className="relative">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 fill-none stroke-slate-400"
                  strokeWidth="2"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setSearch("");
                  }}
                  placeholder="Search Document Ref., Case ID or Agent"
                  className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-10 text-sm font-semibold outline-none transition hover:border-violet-300 focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    title="Clear search"
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-base font-semibold text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </div>
            <div className="block">
              <span className="mb-1.5 block text-xs font-black text-slate-500">Month</span>
              <details
                data-signature-filter-dropdown="true"
                className="group relative"
                onToggle={(event) => {
                  if (event.currentTarget.open) {
                    closeOtherSignatureFilterDropdowns(event.currentTarget);
                  }
                }}
                onBlur={(event) => {
                  const nextTarget = event.relatedTarget as Node | null;
                  if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
                    event.currentTarget.removeAttribute("open");
                  }
                }}
              >
                <summary className="flex w-full cursor-pointer list-none items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-bold text-slate-700 outline-none transition hover:border-violet-300 hover:bg-violet-50/40 focus-visible:border-violet-400 [&::-webkit-details-marker]:hidden">
                  <span className="truncate">
                    {selectedMonth === "all" ? "All Months" : getMonthLabel(selectedMonth)}
                  </span>
                  <span className="shrink-0 text-xs text-violet-600 transition group-open:rotate-180">⌄</span>
                </summary>
                <div className="absolute left-0 top-[calc(100%+8px)] z-[90] w-[260px] overflow-hidden rounded-2xl border border-violet-100 bg-white p-2 shadow-[0_20px_55px_rgba(30,41,59,0.20)]">
                  <div className="px-3 pb-2 pt-1">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-violet-500">Month</div>
                    <div className="mt-0.5 text-[11px] font-normal text-slate-500">เลือกเดือนของเอกสารที่ต้องการแสดง</div>
                  </div>
                  <div className="max-h-[300px] space-y-1 overflow-y-auto">
                    <button
                      type="button"
                      onClick={(event) => {
                        setSelectedMonth("all");
                        event.currentTarget.closest("details")?.removeAttribute("open");
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                        selectedMonth === "all" ? "bg-violet-100 text-violet-800" : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span>
                        <span className="block text-xs font-semibold">All Months</span>
                        <span className="mt-0.5 block text-[11px] font-normal text-slate-500">แสดงเอกสารทุกเดือน</span>
                      </span>
                      {selectedMonth === "all" ? (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">✓</span>
                      ) : null}
                    </button>
                    {monthOptions.map((month) => {
                      const selected = selectedMonth === month;
                      return (
                        <button
                          key={month}
                          type="button"
                          onClick={(event) => {
                            setSelectedMonth(month);
                            event.currentTarget.closest("details")?.removeAttribute("open");
                          }}
                          className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                            selected ? "bg-violet-100 text-violet-800" : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="text-xs font-semibold">{getMonthLabel(month)}</span>
                          {selected ? (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">✓</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </details>
            </div>
            <div className="block">
              <span className="mb-1.5 block text-xs font-black text-slate-500">Year</span>
              <details
                data-signature-filter-dropdown="true"
                className="group relative"
                onToggle={(event) => {
                  if (event.currentTarget.open) {
                    closeOtherSignatureFilterDropdowns(event.currentTarget);
                  }
                }}
                onBlur={(event) => {
                  const nextTarget = event.relatedTarget as Node | null;
                  if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
                    event.currentTarget.removeAttribute("open");
                  }
                }}
              >
                <summary className="flex w-full cursor-pointer list-none items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-bold text-slate-700 outline-none transition hover:border-violet-300 hover:bg-violet-50/40 focus-visible:border-violet-400 [&::-webkit-details-marker]:hidden">
                  <span className="truncate">{selectedYear === "all" ? "All Years" : selectedYear}</span>
                  <span className="shrink-0 text-xs text-violet-600 transition group-open:rotate-180">⌄</span>
                </summary>
                <div className="absolute left-0 top-[calc(100%+8px)] z-[90] w-[220px] overflow-hidden rounded-2xl border border-violet-100 bg-white p-2 shadow-[0_20px_55px_rgba(30,41,59,0.20)]">
                  <div className="px-3 pb-2 pt-1">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-violet-500">Year</div>
                    <div className="mt-0.5 text-[11px] font-normal text-slate-500">เลือกปี ค.ศ. ของเอกสาร</div>
                  </div>
                  <div className="space-y-1">
                    {(["all", ...yearOptions] as string[]).map((year) => {
                      const selected = selectedYear === year;
                      return (
                        <button
                          key={year}
                          type="button"
                          onClick={(event) => {
                            setSelectedYear(year);
                            event.currentTarget.closest("details")?.removeAttribute("open");
                          }}
                          className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                            selected ? "bg-violet-100 text-violet-800" : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="text-xs font-semibold">{year === "all" ? "All Years" : year}</span>
                          {selected ? (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">✓</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </details>
            </div>
            <div className="block">
              <span className="mb-1.5 block text-xs font-black text-slate-500">Signing Stage</span>
              <details
                data-signature-filter-dropdown="true"
                className="group relative"
                onToggle={(event) => {
                  if (event.currentTarget.open) {
                    closeOtherSignatureFilterDropdowns(event.currentTarget);
                  }
                }}
                onBlur={(event) => {
                  const nextTarget = event.relatedTarget as Node | null;
                  if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
                    event.currentTarget.removeAttribute("open");
                  }
                }}
              >
                <summary
                  title={getSigningStageOption(statusFilter).description}
                  className="flex w-full cursor-pointer list-none items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-bold text-slate-700 outline-none transition hover:border-violet-300 hover:bg-violet-50/40 focus-visible:border-violet-400 [&::-webkit-details-marker]:hidden"
                >
                  <span className="truncate">{getSigningStageOption(statusFilter).label}</span>
                  <span className="shrink-0 text-xs text-violet-600 transition group-open:rotate-180">⌄</span>
                </summary>

                <div className="absolute right-0 top-[calc(100%+8px)] z-[90] w-[310px] overflow-hidden rounded-2xl border border-violet-100 bg-white p-2 shadow-[0_20px_55px_rgba(30,41,59,0.20)]">
                  <div className="px-3 pb-2 pt-1">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-violet-500">
                      Signing Stage
                    </div>
                    <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                      เลือกขั้นตอนของเอกสารที่ต้องการแสดง
                    </div>
                  </div>

                  <div className="grid gap-1">
                    {SIGNING_STAGE_OPTIONS.map((option) => {
                      const selected = statusFilter === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          title={option.description}
                          onClick={(event) => {
                            setStatusFilter(option.value);
                            event.currentTarget.closest("details")?.removeAttribute("open");
                          }}
                          className={`rounded-xl px-3 py-2.5 text-left transition ${
                            selected
                              ? "bg-violet-100 text-violet-800"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-semibold">{option.label}</span>
                            {selected ? (
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">
                                ✓
                              </span>
                            ) : null}
                          </div>
                          <div
                            className={`mt-1 text-[11px] font-normal leading-4 ${
                              selected ? "text-violet-600" : "text-slate-500"
                            }`}
                          >
                            {option.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </details>
            </div>
            <div className="flex items-end justify-end">
              <button
                type="button"
                onClick={clearWorkspaceFilters}
                className="inline-flex h-[46px] w-auto min-w-[118px] items-center justify-center whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:border-violet-200 hover:bg-violet-50 hover:text-violet-700"
              >
                Clear Filters
              </button>
            </div>
          </div>

          {quickFilter !== "all" ? (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-violet-100 bg-violet-50/50 px-3 py-2 text-xs">
              <span className="font-medium text-violet-700">
                Active Document Status: {quickFilter === "pending"
                  ? "Pending"
                  : quickFilter === "signed"
                    ? "Signed"
                    : quickFilter === "in-progress"
                      ? "In Progress"
                      : "Overdue"}
              </span>
              <button
                type="button"
                onClick={() => setQuickFilter("all")}
                className="font-semibold text-violet-700 underline underline-offset-2"
              >
                Clear Status
              </button>
            </div>
          ) : null}
        </section>

        <section className="rounded-[26px] border border-violet-100 bg-white px-5 py-4 shadow-[0_16px_42px_rgba(88,28,135,0.06)]">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="text-xs font-black uppercase tracking-[0.16em] text-violet-600">Monthly Incentive Export</div>
              <div className="mt-1 text-lg font-black text-slate-950">เอกสารส่งจ่าย Incentive รายเดือน</div>
              <div className="mt-1 text-sm font-semibold text-slate-500">
                {selectedMonth === "all"
                  ? "เลือกเดือนเพื่อสร้างเอกสารส่งจ่าย"
                  : `${getMonthLabel(selectedMonth)} • เดือนนี้ ${selectedMonthReportOnTimeDocs.length} คน · ยกยอดจากเดือนก่อน ${selectedMonthCarryOverDocs.length} คน · รวม ${selectedMonthPaymentExportDocs.length} รายการ`}
              </div>
            </div>
            <div className="flex flex-wrap gap-2" data-signature-payment-export-restored="true">
              {selectedMonth === "2026-12" && canExportMonthlyPayment(currentUser) && <>
                <button type="button" onClick={() => exportDecemberCloseoutReport("pdf")} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900">December Closeout PDF (Unapproved)</button>
                <button type="button" onClick={() => exportDecemberCloseoutReport("excel")} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900">December Closeout Excel (Unapproved)</button>
              </>}
              {(selectedMonth === "2026-12" || selectedMonth === "all") && (
                <button type="button" onClick={bulkSignDecemberOwnRoles} disabled={decemberBulkBusy}
                  className="rounded-xl border border-violet-300 bg-violet-50 px-4 py-2.5 text-sm font-bold text-violet-800 disabled:opacity-50">
                  {decemberBulkBusy ? "กำลังตรวจสอบ..." : "December · ลงนามกลุ่มด้วยลายเซ็นของฉัน"}
                </button>
              )}
              <button
                type="button"
                onClick={generatePaymentPdf}
                disabled={!canGenerateMonthlyPayment}
                title={canGenerateMonthlyPayment ? "ส่งออกรายงาน Incentive PDF สำหรับเดือนที่เลือก" : "เลือกเดือนและตรวจสอบสิทธิ์/รายการที่เข้าเงื่อนไขก่อน"}
                className="rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                Monthly Payment PDF
              </button>
              <button
                type="button"
                onClick={generatePaymentExcel}
                disabled={!canGenerateMonthlyPayment}
                title={canGenerateMonthlyPayment ? "ส่งออกรายงาน Incentive Excel สำหรับเดือนที่เลือก" : "เลือกเดือนและตรวจสอบสิทธิ์/รายการที่เข้าเงื่อนไขก่อน"}
                className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Monthly Payment Excel
              </button>
              <button
                type="button"
                onClick={generatePdf}
                disabled={!selectedDocument}
                title={selectedDocument ? "ส่งออก PDF เอกสารลงนามของผู้ที่เลือก" : "เลือกเอกสารจาก Document List ก่อน"}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Final Signed PDF
              </button>
            </div>
          </div>
          {selectedMonth !== "all" ? (
            <details className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3" data-payment-exclusion-audit="true">
              <summary className="cursor-pointer text-sm font-semibold text-amber-950">
                ตรวจสอบเหตุผลที่รายชื่อไม่เข้า Monthly Payment ({selectedMonthPaymentAudit.length} คน)
              </summary>
              <p className="mt-2 text-xs text-amber-900">
                พบเอกสาร QA เดือนนี้ {selectedMonthAllDocs.length} คน · รายชื่อนี้อ่านสถานะลายเซ็น, Appeal และ Coaching ที่ระบบโหลดล่าสุด โดยไม่ได้แก้สิทธิ์หรือยอดจ่าย
              </p>
              {!selectedMonthPaymentAudit.length ? (
                <p className="mt-2 text-xs text-slate-600">ไม่มีรายชื่อถูกคัดออกจากเอกสารที่โหลดได้ หากยังไม่พบ Agent ให้ตรวจว่าเอกสาร QA ของ Agent อยู่ในรายการเดือนที่เลือกหรือไม่</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {selectedMonthPaymentAudit.map(({ doc, reasons }) => (
                    <div className="rounded-lg border border-amber-200 bg-white p-3 text-xs" key={doc.id}>
                      <div className="font-bold text-slate-950">{doc.agentName} · {getMonthlyDocumentRef(doc, documents)}</div>
                      <ul className="ml-5 mt-1 list-disc space-y-0.5 text-amber-900">
                        {reasons.map(reason => <li key={reason}>{reason}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </details>
          ) : null}
          {paymentMessage ? (
            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-black text-emerald-700">
              {paymentMessage}
            </div>
          ) : null}
        </section>

        <section className="grid items-start gap-5 px-1.5 xl:grid-cols-[minmax(0,1fr)_330px]">
          <div data-document-list-v24 className="min-w-0 self-start overflow-hidden rounded-[22px] border border-violet-100 bg-[#faf9fd] shadow-[0_16px_42px_rgba(88,28,135,0.09)]">
            <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-950">Document List</h2>
                <p className="mt-0.5 text-xs font-normal text-slate-500">
                  คลิกที่แถวเพื่อดูรายละเอียดและลำดับการลงนาม
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <details
                data-signature-filter-dropdown="true"
                className="group relative"
                onToggle={(event) => {
                  if (event.currentTarget.open) {
                    closeOtherSignatureFilterDropdowns(event.currentTarget);
                  }
                }}
                onBlur={(event) => {
                  const nextTarget = event.relatedTarget as Node | null;
                  if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
                    event.currentTarget.removeAttribute("open");
                  }
                }}
              >
                  <summary className="flex min-w-[190px] cursor-pointer list-none items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 outline-none transition hover:border-violet-300 hover:bg-violet-50/40 [&::-webkit-details-marker]:hidden">
                    <span>
                      <span className="block text-[9px] font-semibold uppercase tracking-[0.08em] text-slate-400">Document Status</span>
                      <span className="mt-0.5 block">
                        {quickFilter === "all" ? "All Statuses" : quickFilter === "pending" ? "Pending" : quickFilter === "signed" ? "Signed" : quickFilter === "in-progress" ? "In Progress" : "Overdue"}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-violet-600 transition group-open:rotate-180">⌄</span>
                  </summary>
                  <div className="absolute right-0 top-[calc(100%+8px)] z-[90] w-[280px] overflow-hidden rounded-2xl border border-violet-100 bg-white p-2 shadow-[0_20px_55px_rgba(30,41,59,0.20)]">
                    <div className="px-3 pb-2 pt-1">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-violet-500">Document Status</div>
                      <div className="mt-0.5 text-[11px] font-normal text-slate-500">Select Document Status</div>
                    </div>
                    {([
                      ["all", "All Statuses", "All Document Statuses"],
                      ["pending", "Pending", "Awaiting Signatures"],
                      ["signed", "Signed", "ลงนามครบทุก Role แล้ว"],
                      ["in-progress", "In Progress", "ลงนามแล้วบาง Role และยังดำเนินการไม่ครบ"],
                      ["expired", "Overdue", "เลยกำหนดลงนามและยังไม่ครบ"],
                    ] as const).map(([value, label, description]) => {
                      const selected = quickFilter === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          title={description}
                          onClick={(event) => {
                            setQuickFilter(value as WorkspaceQuickFilter);
                            event.currentTarget.closest("details")?.removeAttribute("open");
                          }}
                          className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
                            selected ? "bg-violet-100 text-violet-800" : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-semibold">{label}</span>
                            {selected ? (
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">✓</span>
                            ) : null}
                          </div>
                          <div className={`mt-1 text-[11px] font-normal leading-4 ${selected ? "text-violet-600" : "text-slate-500"}`}>
                            {description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </details>

                <span className="rounded-full bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700">
                  {workspaceDocuments.length} Documents
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {groupedWorkspaceDocuments.map((group) => {
                const expanded = expandedMonths[group.monthKey] !== false;
                return (
                  <div key={group.monthKey}>
                    <button
                      type="button"
                      onClick={() => setExpandedMonths((previous) => ({ ...previous, [group.monthKey]: !expanded }))}
                      className="flex w-full items-center justify-between bg-gradient-to-r from-violet-50 to-indigo-50/60 px-5 py-2.5 text-left transition hover:from-violet-100/70 hover:to-indigo-50"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-semibold text-white">{group.monthLabel}</span>
                        <span className="text-sm font-medium text-slate-700">{group.items.length} Documents</span>
                      </span>
                      <span className="text-xs font-medium text-violet-700">{expanded ? "Hide" : "Show"}</span>
                    </button>

                    {expanded ? (
                      <>
                        <div className="mx-3 hidden grid-cols-[minmax(0,0.92fr)_minmax(0,1.6fr)_minmax(0,1.35fr)_minmax(0,0.68fr)_minmax(0,0.82fr)_minmax(0,0.92fr)] items-stretch gap-1 overflow-hidden rounded-xl border border-violet-100 bg-white p-1.5 text-[10px] font-semibold uppercase tracking-[0.04em] shadow-sm md:grid">
                          <div className="flex min-w-0 items-center justify-center rounded-lg bg-violet-100/80 px-2 py-2 text-center text-violet-700">
                            Document Ref.
                          </div>
                          <div className="flex min-w-0 items-center justify-center rounded-lg bg-fuchsia-50 px-2 py-2 text-center text-fuchsia-700">
                            Assessed Agent
                          </div>
                          <div className="flex min-w-0 items-center justify-center rounded-lg bg-sky-50 px-2 py-2 text-center text-sky-700">
                            Document Type
                          </div>
                          <div className="flex min-w-0 items-center justify-center rounded-lg bg-slate-100 px-2 py-2 text-center text-slate-700">
                            Status
                          </div>
                          <div className="flex min-w-0 items-center justify-center rounded-lg bg-amber-50 px-2 py-2 text-center text-amber-700">
                            Pending Roles
                          </div>
                          <div className="flex min-w-0 items-center justify-center rounded-lg bg-indigo-50 px-2 py-2 text-center text-indigo-700">
                            Pending Signers
                          </div>
                        </div>
                        <div className="divide-y divide-slate-100">
                          {group.items.map((doc) => {
                            const entries = effectiveEntriesForDoc(doc, signatures);
                            const status = getWorkspaceStatus(doc, entries, new Date(signatureStatusClock));
                            const selected = selectedDocument?.id === doc.id;
                            const documentRef = getMonthlyDocumentRef(doc, documents);
                            const docPendingRoles = getPendingRoles(entries);
                            const resetExpiresAt = status === "pending" && getTimelineStatus(doc.monthKey, new Date(signatureStatusClock)) === "Signature Deadline Passed"
                              ? Math.min(...docPendingRoles.map((role) =>
                                  getDeadlineResetExpiresAt(getActiveDeadlineResetEntry(entries, role, new Date(signatureStatusClock)))?.getTime() ?? Number.POSITIVE_INFINITY
                                ))
                              : Number.POSITIVE_INFINITY;
                            return (
                              <button
                                key={doc.id}
                                type="button"
                                onClick={() => openWorkspaceDetail(doc.id)}
                                className={`mx-3 my-1.5 grid w-[calc(100%-1.5rem)] cursor-pointer gap-2 overflow-hidden rounded-xl border px-4 py-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.6fr)_minmax(0,1.35fr)_minmax(0,0.68fr)_minmax(0,0.82fr)_minmax(0,0.92fr)] md:items-center md:gap-1 ${
                                  selected
                                    ? "border-violet-300 bg-violet-50 shadow-[0_8px_20px_rgba(124,58,237,0.12)]"
                                    : "border-slate-100 bg-white shadow-sm hover:border-violet-200 hover:bg-white hover:shadow-[0_8px_18px_rgba(88,28,135,0.08)]"
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-[10px] font-medium text-slate-400 md:hidden">Document Ref.</div>
                                  <div className="truncate text-sm font-semibold text-violet-800" title={documentRef}>{documentRef}</div>
                                </div>
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-semibold text-slate-950">{doc.agentName}</div>
                                  <div className="mt-0.5 truncate text-xs font-normal text-slate-500">
                                    {[doc.agentRole, doc.teamName].filter(value => value && value !== "-").join(" • ") || "-"} • {doc.caseCount} เคส • {evaluationScopeHold(evaluationActivity, [doc.agentName], [doc.monthKey])?.label || doc.averageScore.toFixed(2)}
                                  </div>
                                </div>
                                <div className="min-w-0 overflow-hidden">
                                  <div className="md:hidden text-[10px] font-medium text-slate-400">Document Type</div>
                                  <span
                                    className="inline-flex max-w-full items-center rounded-lg border border-sky-100 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold leading-4 text-sky-800"
                                    title={getDocumentTypeLabel(doc)}
                                  >
                                    <span className="truncate">{getDocumentTypeLabel(doc)}</span>
                                  </span>
                                </div>
                                <div className="flex min-w-0 flex-col items-center justify-center gap-1 text-center md:justify-self-center">
                                  <WorkspaceStatusBadge status={status} />
                                  {Number.isFinite(resetExpiresAt) ? (
                                    <span className="text-[10px] font-semibold text-violet-700" title={`เซ็นได้ถึง ${formatDateTime(new Date(resetExpiresAt).toISOString())}`}>
                                      Reset Active
                                    </span>
                                  ) : null}
                                </div>
                                <div className="flex min-w-0 flex-col items-center justify-center gap-1 text-center md:justify-self-center">
                                  {docPendingRoles.length ? (
                                    docPendingRoles.map((role) => (
                                      <span
                                        key={`${doc.id}-pending-role-${role}`}
                                        className="inline-flex w-fit max-w-full items-center justify-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold leading-4 text-amber-700"
                                        title={role === "Senior" ? "Senior / Team Lead" : role}
                                      >
                                        <span className="max-w-full truncate">
                                          {role === "Senior" ? "Senior / Team Lead" : role}
                                        </span>
                                      </span>
                                    ))
                                  ) : (
                                    <span className="inline-flex w-fit items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold leading-4 text-emerald-700">
                                      Completed
                                    </span>
                                  )}
                                </div>
                                <div className="flex min-w-0 flex-col items-center justify-center gap-1 overflow-hidden text-center md:justify-self-center">
                                  {docPendingRoles.length ? (
                                    docPendingRoles.map((role) => {
                                      const signerName = getRoleSigner(doc, role) || "-";
                                      return (
                                        <span
                                          key={`${doc.id}-pending-signer-${role}`}
                                          className="inline-flex w-fit min-w-0 max-w-full items-center justify-center rounded-full border border-indigo-100 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-medium leading-4 text-indigo-800"
                                          title={signerName}
                                        >
                                          <span className="block min-w-0 max-w-full truncate">{signerName}</span>
                                        </span>
                                      );
                                    })
                                  ) : (
                                    <span className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                                      -
                                    </span>
                                  )}
                                </div>

                              </button>
                            );
                          })}
                        </div>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {!workspaceDocuments.length ? (
              <div className="px-5 py-12 text-center">
                <div className="text-base font-semibold text-slate-700">ไม่พบรายการเอกสารตามตัวกรองที่เลือก</div>
                <div className="mt-1 text-sm font-normal text-slate-500">ลองClear Filtersหรือเลือกเดือนอื่น</div>
              </div>
            ) : null}

            <div className="mt-2 flex flex-col gap-3 border-t border-slate-100 px-5 py-3 text-sm font-normal text-slate-500 sm:flex-row sm:items-center sm:justify-between">
              <div>
                แสดง {workspaceDocuments.length ? (safeCurrentPage - 1) * rowsPerPage + 1 : 0}-{Math.min(safeCurrentPage * rowsPerPage, workspaceDocuments.length)} จาก {workspaceDocuments.length} รายการ
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={rowsPerPage}
                  onChange={(event) => setRowsPerPage(Number(event.target.value))}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"
                >
                  {SIGNATURE_ROWS_PER_PAGE_OPTIONS.map((option) => (
                    <option key={option} value={option}>{option} / หน้า</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                  disabled={safeCurrentPage <= 1}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-40"
                >
                  ก่อนหน้า
                </button>
                <span className="text-xs font-medium text-slate-500">{safeCurrentPage}/{totalPages}</span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                  disabled={safeCurrentPage >= totalPages}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-40"
                >
                  ถัดไป
                </button>
              </div>
            </div>
          </div>

          <div className="mr-1 space-y-4 self-start xl:sticky xl:top-4">
            <section className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-[0_14px_36px_rgba(88,28,135,0.07)]">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-violet-500">Overview</div>
                  <div className="mt-0.5 text-base font-semibold text-slate-950">Document Summary</div>
                </div>
                <span className="rounded-full bg-violet-100 px-3 py-1.5 text-sm font-semibold text-violet-700">{workspaceSummary.total}</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {[
                  { label: "Pending", value: workspaceSummary.pending, tone: "text-amber-700", surface: "border-amber-100 bg-amber-50" },
                  { label: "Signed", value: workspaceSummary.signed, tone: "text-emerald-700", surface: "border-emerald-100 bg-emerald-50" },
                  { label: "Overdue", value: workspaceSummary.expired, tone: "text-rose-700", surface: "border-rose-100 bg-rose-50" },
                  { label: "In Progress", value: workspaceSummary.inProgress, tone: "text-sky-700", surface: "border-sky-100 bg-sky-50" },
                ].map((item) => (
                  <div key={item.label} className={`rounded-xl border px-3 py-2.5 ${item.surface}`}>
                    <div className="text-[10px] font-medium text-slate-500">{item.label}</div>
                    <div className={`mt-0.5 text-xl font-semibold ${item.tone}`}>{item.value}</div>
                  </div>
                ))}
              </div>
            </section>
            <aside className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-[0_14px_36px_rgba(88,28,135,0.07)]">
            {selectedDocument && workspaceDetailOpen ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-slate-950">Document Details</div>
                    <div className="mt-2 inline-flex max-w-full rounded-xl bg-violet-100 px-3 py-1.5 text-sm font-semibold text-violet-800">
                      <span className="truncate">{selectedDocumentRef}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWorkspaceDetailOpen(false)}
                    aria-label="Close document details"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 text-xl font-normal text-slate-500 transition hover:bg-slate-50"
                  >
                    ×
                  </button>
                </div>

                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 truncate text-sm font-medium text-slate-700">{selectedDocument.agentName}</div>
                  <WorkspaceStatusBadge status={getWorkspaceStatus(selectedDocument, selectedEntries, new Date(signatureStatusClock))} />
                </div>

                <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200">
                  {[
                    ["Month", selectedDocument.monthLabel],
                    ["Team", selectedDocument.teamName || "-"],
                    ["Document Type", getDocumentTypeLabel(selectedDocument)],
                    ["Audit Date", formatDateOnly(getSignatureCreatedDate(selectedDocument))],
                    ["Due Date", formatDateOnly(getSignatureDueDate(selectedDocument.monthKey))],
                    ["Pending Roles", getPendingRoles(selectedEntries).length
                      ? getPendingRoles(selectedEntries)
                          .map((role) => (role === "Senior" ? "Senior / Team Lead" : role))
                          .join(", ")
                      : "Completed"],
                  ].map(([label, value], index, rows) => (
                    <div
                      key={label}
                      className={`grid grid-cols-[104px_minmax(0,1fr)] gap-3 px-3.5 py-2.5 text-sm ${
                        index < rows.length - 1 ? "border-b border-slate-100" : ""
                      }`}
                    >
                      <div className="font-normal text-slate-500">{label}</div>
                      <div className="break-words font-medium text-slate-900">{value}</div>
                    </div>
                  ))}
                </div>

                <div className="mt-5">
                  <div className="text-sm font-semibold text-slate-950">Signature Timeline</div>
                  <div className="relative mt-3 space-y-2">
                    <div className="absolute bottom-5 left-[15px] top-5 w-px bg-slate-200" />
                    {SIGNATURE_FLOW.map((role, index) => {
                      const signedEntry = getSignedEntry(selectedEntries, role);
                      const waivedEntry = getWaivedEntry(selectedEntries, role);
                      const completedEntry = signedEntry || waivedEntry;
                      const currentRole = getPendingRoles(selectedEntries)[0];
                      const isCurrent = !completedEntry && currentRole === role;
                      const signerName = waivedEntry?.waivedBy || signedEntry?.signedBy || getRoleSigner(selectedDocument, role);
                      return (
                        <div
                          key={role}
                          className={`relative flex gap-3 rounded-xl px-2 py-2.5 ${
                            isCurrent ? "border border-violet-100 bg-violet-50" : ""
                          }`}
                        >
                          <div className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                            completedEntry
                              ? waivedEntry
                                ? "bg-sky-100 text-sky-700"
                                : "bg-emerald-100 text-emerald-700"
                              : isCurrent
                                ? "bg-violet-700 text-white"
                                : "bg-slate-100 text-slate-500"
                          }`}>
                            {index + 1}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-sm font-semibold text-slate-900">{role === "Senior" ? "Senior / Team Lead" : role}</div>
                              <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-medium ${
                                completedEntry
                                  ? waivedEntry
                                    ? "bg-sky-50 text-sky-700"
                                    : "bg-emerald-50 text-emerald-700"
                                  : isCurrent
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-slate-100 text-slate-500"
                              }`}>
                                {waivedEntry ? "Waived" : signedEntry ? "Signed" : isCurrent ? "Current" : "Pending"}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-xs font-normal text-slate-500">
                              {waivedEntry
                                ? `Resigned ${waivedEntry.resignationDate || ""} • confirmed by ${signerName}`
                                : signedEntry
                                  ? `Signed by ${signerName}`
                                  : signerName || "-"}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {(() => {
                  const currentRole = getPendingRoles(selectedEntries)[0];
                  if (!currentRole) {
                    return (
                      <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                        <div className="text-xs font-normal text-emerald-700">Current Status</div>
                        <div className="mt-1 text-sm font-semibold text-emerald-800">Completed</div>
                      </div>
                    );
                  }
                  const currentSigner = getRoleSigner(selectedDocument, currentRole) || "-";
                  return (
                    <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="text-xs font-normal text-slate-500">Current Signer</div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-100 text-sm font-semibold text-violet-700">
                          {currentSigner.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-950">{currentRole === "Senior" ? "Senior / Team Lead" : currentRole}</div>
                          <div className="truncate text-xs font-normal text-slate-500">{currentSigner}</div>
                        </div>
                        <span className="rounded-full bg-amber-50 px-2.5 py-1.5 text-[10px] font-medium text-amber-700">Waiting for Signature</span>
                      </div>
                    </div>
                  );
                })()}

                <div className="mt-4 grid gap-2">
                  <button
                    type="button"
                    onClick={() => document.getElementById("signature-workflow-detail")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                    className="whitespace-nowrap rounded-xl bg-violet-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-violet-800"
                  >
                    Open Signing Workspace
                  </button>

                </div>
              </>
            ) : (
              <div className="flex min-h-[320px] flex-col items-center justify-center px-4 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-50 text-xl text-violet-600">⌕</div>
                <div className="mt-3 text-base font-semibold text-slate-800">เลือกรายการเอกสาร</div>
                <div className="mt-1 text-sm font-normal leading-6 text-slate-500">
                  คลิกแถวด้านซ้ายเพื่อแสดงรายละเอียดและลำดับการลงนาม
                </div>
              </div>
            )}
            </aside>
          </div>
        </section>
      </section>

      <div id="signature-workflow-detail" className="grid gap-6">
        <div className="hidden">
          <div className="text-xs font-black uppercase tracking-[0.16em] text-violet-500">
            {documentView === "history" ? (isQaUser ? "QA Signature Monitor" : "Signature History") : "Document Queue"}
          </div>
          <div className="mt-1 text-xl font-black text-slate-950">
            {documentView === "history" ? monitorTitle : "คิวที่ต้องเซ็นของฉัน"}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDocumentView("queue")}
              className={`rounded-2xl px-4 py-3 text-xs font-black transition ${
                documentView === "queue"
                  ? "bg-violet-700 text-white"
                  : "border border-violet-100 bg-white text-violet-700 hover:bg-violet-50"
              }`}
            >
              My Queue ({filteredDocuments.length})
            </button>
            <button
              type="button"
              onClick={() => setDocumentView("history")}
              className={`rounded-2xl px-4 py-3 text-xs font-black transition ${
                documentView === "history"
                  ? "bg-slate-950 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {isQaUser ? "QA Monitor" : "ประวัติ"} ({historyFilteredDocuments.length})
            </button>
          </div>

          <div className="mt-4 grid gap-3">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="ค้นหา Agent / Senior / Supervisor"
              className="rounded-2xl border border-violet-100 bg-violet-50/40 px-4 py-3 text-sm font-semibold outline-none transition focus:border-violet-400 focus:bg-white"
            />
            <select
              value={selectedMonth}
              onChange={(event) => setSelectedMonth(event.target.value)}
              className="rounded-2xl border border-violet-100 bg-white px-4 py-3 text-sm font-bold text-slate-700 outline-none transition focus:border-violet-400"
            >
              <option value="all">All Months</option>
              {monthOptions.map((month) => (
                <option key={month} value={month}>{getMonthLabel(month)}</option>
              ))}
            </select>
            <div className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-xs font-bold leading-5 text-rose-700">
              {documentView === "history"
                ? monitorDescription
                : "แสดงเฉพาะเอกสารที่ Role ของคุณยังต้องลงนามเท่านั้น"}
            </div>
            <div className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-xs font-bold leading-5 text-rose-700">
              {isQaUser
                ? "QA Monitor ใช้เช็กสถานะรวมของเอกสาร QA ที่คุณรับผิดชอบ โดยไม่รวมเอกสารของ QA คนอื่น"
                : "แสดงเฉพาะเอกสารที่ Role ของคุณยังต้องลงนามเท่านั้น"}
            </div>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="rounded-2xl border border-violet-100 bg-white px-4 py-3 text-sm font-bold text-slate-700 outline-none transition focus:border-violet-400"
            >
              <option value="all">All Workflow Statuses</option>
              <option value="preview">Awaiting Acknowledgment</option>
              <option value="my-turn">My Signature Pending</option>
              <option value="pending">Pending Signature</option>
              <option value="ready">Ready for Incentive Payment</option>
              <option value="appeal-pending">Appeal in Progress</option>
              <option value="expired">Overdue / Incomplete</option>
            </select>
          </div>

          <div className="mt-5 max-h-[620px] space-y-3 overflow-y-auto pr-1">
            {activeDocuments.map((doc) => {
              const entries = effectiveEntriesForDoc(doc, signatures);
              const count = SIGNATURE_FLOW.filter((role) => Boolean(getCompletedEntry(entries, role))).length;
              const docPendingRoles = getPendingRoles(entries);
              const docSignedRoles = SIGNATURE_FLOW.filter((role) => Boolean(getSignedEntry(entries, role)));
              const isMyPendingTurn =
                docPendingRoles.some((role) => canSignIdentity(currentUser, doc, role)) &&
                isSigningAllowedByDate(doc.monthKey) &&
                appealStatusVerified && !doc.cases.some((item) => pendingAppealCaseMap.has(item.caseId));
              const selected = selectedDocument?.id === doc.id;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => openWorkspaceDetail(doc.id)}
                  className={`w-full rounded-[24px] border p-4 text-left transition ${
                    selected
                      ? "border-violet-400 bg-violet-50 shadow-[0_16px_34px_rgba(109,40,217,0.14)]"
                      : "border-slate-200 bg-white hover:border-violet-200 hover:bg-violet-50/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {isMyPendingTurn ? <span className="h-2.5 w-2.5 rounded-full bg-rose-600" /> : null}
                        <div className="truncate text-sm font-black text-slate-950">{doc.agentName}</div>
                      </div>
                      <div className="mt-1 text-xs font-bold text-slate-500">{doc.monthLabel}</div>
                      {docPendingRoles.length ? (
                        <div className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-black ${
                          isMyPendingTurn ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-500"
                        }`}>
                          Awaiting Signatures {docPendingRoles.length} role
                        </div>
                      ) : null}
                    </div>
                    <SignaturePill status={count === SIGNATURE_FLOW.length ? "Signed" : "Pending"} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{count}/4 signed</span>
                    <span className="rounded-full bg-violet-100 px-2.5 py-1 text-violet-700">Score {evaluationScopeHold(evaluationActivity, [doc.agentName], [doc.monthKey])?.label || doc.averageScore.toFixed(2)}</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{getTimelineStatus(doc.monthKey)}</span>
                  </div>
                  {documentView === "history" ? (
                    <div className="mt-3 space-y-1 text-xs font-bold leading-5">
                      <div className="text-emerald-700">
                        Signed: {docSignedRoles.length ? docSignedRoles.map(role => role).join(", ") : "-"}
                      </div>
                      <div className="text-rose-700">
                        Awaiting Signatures: {docPendingRoles.length ? docPendingRoles.map((role) => `${role} (${getRoleSigner(doc, role)})`).join(", ") : "All Signatures Completed"}
                      </div>
                    </div>
                  ) : null}
                </button>
              );
            })}

            {!activeDocuments.length ? (
              <div className="rounded-[24px] border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm font-semibold text-slate-500">
                {documentView === "history"
                  ? "ยังไม่มีประวัติเอกสารตามเงื่อนไขที่เลือก"
                  : "ยังไม่มีคิวเซ็นของคุณตามเงื่อนไขที่เลือก"}
              </div>
            ) : null}
          </div>
        </div>

        {selectedDocument && (documentView === "history" || (queuePreviewDocumentId === selectedDocument.id && filteredDocuments.some((doc) => doc.id === selectedDocument.id))) ? (
          <div className="space-y-5">
            <div className="rounded-[30px] border border-violet-100 bg-white p-6 shadow-[0_20px_54px_rgba(88,28,135,0.08)]">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <div className="text-xs font-black uppercase tracking-[0.18em] text-violet-500">Preview Before Signature</div>
                  <div className="mt-1 text-2xl font-black text-slate-950">{selectedDocument.agentName}</div>
                  <div className="mt-1 text-sm font-semibold text-slate-500">
                    {selectedDocument.monthLabel} • Team: {selectedDocument.teamName} • Team Lead: {selectedDocument.seniorName}
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {documentView === "history" && currentUser.role === "Quality Assurance" && selectedDocument && !isHistoricalPaidPeriod(selectedDocument.monthKey) ? (
                    <button
                      type="button"
                      onClick={resetDocument}
                      className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm font-black text-rose-700 transition hover:bg-rose-100"
                    >
                      Reset Document
                    </button>
                  ) : null}

                </div>
              </div>

              {pdfMessage ? <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-black text-emerald-700">{pdfMessage}</div> : null}

              <div className={`mt-4 rounded-2xl border px-4 py-3 text-sm font-bold ${
                mySignedRoles.length
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}>
                {mySignedRoles.length
                  ? `เช็กแล้ว: คุณเซ็นเอกสารนี้แล้วใน Role ${mySignedRoles.map(roleThaiLabel).join(", ")}`
                  : "เช็กแล้ว: ยังไม่พบลายเซ็นของคุณในเอกสารนี้"}
              </div>

              <div className="mt-6 grid gap-4 md:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="text-xs font-black uppercase tracking-[0.14em] text-slate-400">Average Score</div>
                  <div className="mt-1 text-2xl font-black text-violet-700">{selectedDocument.averageScore.toFixed(2)}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="text-xs font-black uppercase tracking-[0.14em] text-slate-400">Grade</div>
                  <div className="mt-1 text-2xl font-black text-slate-950">{selectedDocument.grade}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="text-xs font-black uppercase tracking-[0.14em] text-slate-400">Timeline</div>
                  <div className="mt-1 text-base font-black text-slate-950">{timeline}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="text-xs font-black uppercase tracking-[0.14em] text-slate-400">Incentive</div>
                  <div className={`mt-1 text-base font-black ${readyForIncentive ? "text-emerald-700" : "text-amber-700"}`}>
                    {readyForIncentive ? "Ready to Pay" : "Hold / Not Ready"}
                  </div>
                </div>
              </div>
            </div>

            {selectedDocument && selectedDocument.monthKey >= COACHING_WORKFLOW_START && (!selectedCoachingVerified || !selectedCoachingStatus?.onTime) ? (
              <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Monthly Payment: {selectedCoachingVerified ? selectedCoachingStatus?.reason : "ยังCoaching / QA Review Verification Failed กรุณาอัปเดตข้อมูล"}
              </p>
            ) : null}
            {hasPendingAppeal ? (
              <div className="rounded-[28px] border border-rose-200 bg-rose-50 p-5 text-rose-800 shadow-[0_18px_40px_rgba(225,29,72,0.08)]">
                <div className="text-base font-black">{appealStatusVerified ? WORKFLOW_STATUS.appealInProgress : WORKFLOW_STATUS.verificationFailed}</div>
                <div className="mt-1 text-sm font-semibold leading-6">
                  {appealStatusVerified
                    ? "Appeal in Progress. Documents remain available to view and download. Acknowledgment, signatures and payment export resume after all reviews or additional submission windows are complete."
                    : "Refresh to verify the appeal status. Acknowledgment, signatures and payment export resume after successful verification."}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {selectedPendingAppeals.map((item) => (
                    <span key={item.caseId} className="rounded-full border border-rose-200 bg-white px-3 py-1 text-xs font-black text-rose-700">
                      {item.caseId}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="rounded-[30px] border border-violet-100 bg-white p-6 shadow-[0_20px_54px_rgba(88,28,135,0.08)]">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-black uppercase tracking-[0.18em] text-violet-500">Case Detail Preview</div>
                  <div className="mt-1 text-xl font-semibold text-slate-950">Preview 10 เคสก่อนเซ็น</div>
                  <div className="mt-1 text-xs font-normal text-slate-500">คลิก Case ID เพื่อเปิดรายละเอียดใน Popup โดยไม่ออกจากหน้านี้</div>
                </div>
                {!previewConfirmed ? (
                  <div className="flex max-w-[430px] shrink-0 flex-col items-end gap-2">
                    <button
                      type="button"
                      onClick={confirmPreview}
                      disabled={!confirmAvailable}
                      className="rounded-2xl bg-violet-700 px-5 py-3 text-sm font-black text-white transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      ยืนยันรับทราบข้อมูล
                    </button>
                    {confirmBlockedReason ? (
                      <div className="max-w-[360px] break-words text-right text-xs font-semibold leading-5 text-amber-600 sm:max-w-none sm:whitespace-nowrap">{confirmBlockedReason}</div>
                    ) : null}
                  </div>
                ) : (
                  <span className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-black text-emerald-700">Preview Confirmed</span>
                )}
              </div>

              <p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold leading-6 text-amber-800">
                {resultLockedDocs[selectedDocument.id] || (previewConfirmed && !isHistoricalPaidPeriod(selectedDocument.monthKey))
                  ? "Agent ยืนยันรับทราบและล็อกผลเดือนนี้แล้ว ทุก Role แก้ไขเคส คะแนน หรือยื่นอุทธรณ์ไม่ได้ การ Reset ลายเซ็นไม่ปลดล็อกผล"
                  : "เมื่อ Agent ยืนยันรับทราบแล้ว จะไม่สามารถยื่นอุทธรณ์หรือแก้ไขเคสและผลการประเมินของเดือนนี้ได้อีก"}
              </p>

              {(() => {
                const previewCases = selectedDocument.cases.slice(0, 10);
                const topicMap = new Map<
                  string,
                  { code: string; title: string; label: string; max: number }
                >();

                previewCases.forEach((caseItem) => {
                  (caseItem.topics || []).forEach((topic) => {
                    const code = normalizeText(topic.code);
                    const title = normalizeText(topic.title);
                    const key = code || normalizeKey(title);
                    if (!key) return;
                    const max = Number(topic.max) || 0;
                    const current = topicMap.get(key);
                    if (!current) {
                      topicMap.set(key, {
                        code,
                        title,
                        label: getSignatureTopicEnglishLabel(topic, selectedDocument.monthKey),
                        max,
                      });
                    } else if (max > current.max) {
                      current.max = max;
                    }
                  });
                });

                const dynamicTopics = Array.from(topicMap.entries()).map(([key, topic]) => ({
                  key,
                  ...topic,
                }));

                const standardFourTopicLabels = [
                  "Process Compliance",
                  "Answer Accuracy & Verification",
                  "Case Handling & Follow-up",
                  "Communication Skills",
                ];
                const standardFourTopicMaxScores = [30, 20, 25, 25];
                const isJuneOrJuly =
                  /june|july/i.test(normalizeText(selectedDocument.monthLabel)) ||
                  /(?:^|[-/])(0?6|0?7)(?:$|[-/])/.test(normalizeText(selectedDocument.monthKey));
                const matchesStandardFourTopicScores =
                  dynamicTopics.length === 4 &&
                  dynamicTopics.every(
                    (topic, topicIndex) =>
                      Number(topic.max) === standardFourTopicMaxScores[topicIndex]
                  );
                const useStandardFourTopicLabels =
                  dynamicTopics.length === 4 &&
                  (isJuneOrJuly || matchesStandardFourTopicScores);

                return (
                  <div
                    data-preview-table-v25
                    className="mt-5 overflow-x-auto rounded-[16px] border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.05)]"
                  >
                    <table className="w-full min-w-[1180px] table-fixed border-collapse">
                      <colgroup>
                        <col style={{ width: "3%" }} />
                        <col style={{ width: "9%" }} />
                        <col style={{ width: "8%" }} />
                        <col style={{ width: "28%" }} />
                        {dynamicTopics.map((topic) => (
                          <col
                            key={`preview-col-${topic.key}`}
                            style={{ width: `${42 / Math.max(dynamicTopics.length, 1)}%` }}
                          />
                        ))}
                        <col style={{ width: "10%" }} />
                      </colgroup>
                      <thead className="sticky top-0 z-10">
                        <tr className="bg-gradient-to-r from-[#3b0764] via-violet-800 to-[#6d28d9] text-white">
                          <th className="whitespace-nowrap px-3 py-2.5 text-center text-[11px] font-semibold">#</th>
                          <th className="whitespace-nowrap px-3 py-2.5 text-center text-[11px] font-semibold">Case ID</th>
                          <th className="whitespace-nowrap px-3 py-2.5 text-center text-[11px] font-semibold">Date</th>
                          <th className="px-3 py-2.5 text-center text-[11px] font-semibold">Intent</th>
                          {dynamicTopics.map((topic, topicIndex) => (
                            <th
                              key={`preview-head-${topic.key}`}
                              className="px-2 py-2.5 text-center align-middle"
                            >
                              <div className="mx-auto max-w-[160px] whitespace-normal text-[10px] font-semibold leading-4">
                                {useStandardFourTopicLabels
                                  ? standardFourTopicLabels[topicIndex]
                                  : topic.label}
                              </div>
                              <div className="mt-1 text-[9px] font-medium text-violet-100">
                                Max Score: {topic.max || "-"}
                              </div>
                            </th>
                          ))}
                          <th className="whitespace-nowrap px-3 py-2.5 text-center text-[11px] font-semibold">Score</th>
                        </tr>
                      </thead>

                      <tbody>
                        {previewCases.map((item, index) => {
                          const intentParts = splitSignatureIntent(item.inquiry);
                          const rowTopics = new Map(
                            (item.topics || []).map((topic) => [
                              normalizeText(topic.code) || normalizeKey(topic.title),
                              topic,
                            ])
                          );

                          const finalScoreTone =
                            item.finalScore >= 85
                              ? "bg-violet-100 text-violet-700"
                              : item.finalScore >= 75
                                ? "bg-amber-100 text-amber-700"
                                : "bg-rose-100 text-rose-700";

                          return (
                            <tr
                              key={`${item.caseId}-${index}`}
                              className="border-t border-slate-100 odd:bg-white even:bg-slate-50/45 transition hover:bg-violet-50/55"
                            >
                              <td className="px-3 py-2.5 text-center align-middle text-xs font-medium text-slate-400">
                                {index + 1}
                              </td>

                              <td className="px-3 py-2.5 text-center align-middle">
                                <button
                                  type="button"
                                  onClick={() => setPreviewCase(item)}
                                  className="whitespace-nowrap text-sm font-semibold text-violet-700 underline-offset-2 transition hover:text-violet-900 hover:underline"
                                >
                                  {item.caseId}
                                </button>
                              </td>

                              <td className="whitespace-nowrap px-3 py-2.5 text-center align-middle text-xs font-normal text-slate-500">
                                {formatSignatureAuditDate(item.auditDate)}
                              </td>

                              <td className="px-3 py-2.5 align-middle">
                                <div className="break-words text-sm font-medium leading-5 text-slate-900">
                                  {intentParts.primary || "-"}
                                </div>
                                {intentParts.secondary ? (
                                  <div className="mt-0.5 text-[11px] font-normal leading-4 text-slate-500">
                                    {intentParts.secondary}
                                  </div>
                                ) : null}
                                {pendingAppealCaseMap.has(item.caseId) ? (
                                  <span className="mt-1 inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[9px] font-medium text-rose-700">
                                    Appeal Pending
                                  </span>
                                ) : null}
                              </td>

                              {dynamicTopics.map((topic) => {
                                const scoreTopic = rowTopics.get(topic.key);
                                const score = scoreTopic ? Number(scoreTopic.score) || 0 : null;
                                const max = scoreTopic
                                  ? Number(scoreTopic.max) || topic.max
                                  : topic.max;
                                const percent =
                                  score !== null && max > 0
                                    ? Math.max(0, Math.min(100, (score / max) * 100))
                                    : 0;

                                const scoreTone =
                                  score === null
                                    ? "bg-slate-100 text-slate-400"
                                    : percent >= 85
                                      ? "bg-emerald-100 text-emerald-700"
                                      : percent >= 75
                                        ? "bg-amber-100 text-amber-700"
                                        : "bg-rose-100 text-rose-700";

                                return (
                                  <td
                                    key={`${item.caseId}-${topic.key}`}
                                    className="px-2 py-2.5 text-center align-middle"
                                  >
                                    <span
                                      className={`inline-flex min-w-[38px] items-center justify-center rounded-full px-2.5 py-1 text-sm font-semibold ${scoreTone}`}
                                    >
                                      {score === null ? "-" : score}
                                    </span>
                                  </td>
                                );
                              })}

                              <td className="px-3 py-2.5 text-center align-middle">
                                <span
                                  className={`inline-flex min-w-[62px] justify-center rounded-full px-3 py-1.5 text-sm font-semibold ${finalScoreTone}`}
                                >
                                  {item.finalScore.toFixed(2)}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>

            {workflowReadyToSign ? (
              <div className="rounded-[30px] border border-violet-100 bg-white p-6 shadow-[0_20px_54px_rgba(88,28,135,0.08)]">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-black uppercase tracking-[0.18em] text-violet-500">Signature Workflow</div>
                    <div className="mt-1 text-xl font-black text-slate-950">Independent Role Signing After Appeal Closure</div>
                    {!previewConfirmed ? (
                      <div className="mt-1 text-xs font-bold text-amber-600">
                        Awaiting Agent Acknowledgment · Other roles may sign independently.
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={shareSignatureStatus}
                      className="whitespace-nowrap rounded-2xl border border-violet-200 bg-violet-50 px-4 py-2 text-xs font-black text-violet-700 transition hover:bg-violet-100"
                    >
                      Share Signing Status
                    </button>
                    {currentUser.role === "Quality Assurance" && !isHistoricalPaidPeriod(selectedDocument.monthKey) ? (
                      <button
                        type="button"
                        onClick={resetDocument}
                        className="whitespace-nowrap rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-black text-rose-700 transition hover:bg-rose-100"
                      >
                        Reset Document
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className={`mt-4 rounded-[24px] border px-5 py-4 shadow-[0_14px_34px_rgba(88,28,135,0.08)] ${
                  pendingRoles.length
                    ? "border-violet-200 bg-violet-50"
                    : "border-emerald-200 bg-emerald-50"
                }`}>
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                      <div className={`text-xs font-black uppercase tracking-[0.18em] ${
                        pendingRoles.length ? "text-violet-600" : "text-emerald-700"
                      }`}>
                        Pending Signers
                      </div>
                      <div className="mt-1 text-lg font-black text-slate-950">
                        {pendingRoles.length
                          ? `Awaiting Signatures · ${pendingRoles.length} role(s)`
                          : "All Signatures Completed"}
                      </div>
                      <div className="mt-1 text-sm font-bold text-slate-600">
                        {pendingRoles.length
                          ? pendingRoles.map((role) => `${roleThaiLabel(role)}: ${getRoleSigner(selectedDocument, role)}`).join(" / ")
                          : "ไม่เหลือ Role ที่ต้องเซ็นต่อ"}
                      </div>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        onClick={copySelectedDocumentShareLink}
                        className="whitespace-nowrap rounded-2xl border border-violet-200 bg-white px-5 py-3 text-sm font-black text-violet-700 transition hover:bg-violet-50"
                      >
                        Copy Share Link
                      </button>
                      <button
                        type="button"
                        onClick={copyNextSignerAlert}
                        className="whitespace-nowrap rounded-2xl bg-slate-950 px-5 py-3 text-sm font-black text-white transition hover:bg-slate-800"
                      >
                        คัดลอกข้อความแจ้งเตือน
                      </button>
                    </div>
                  </div>
                </div>

                {shareMessage ? (
                  <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-black text-emerald-700">
                    {shareMessage}
                  </div>
                ) : null}

                <div className="mt-5 overflow-hidden rounded-[24px] border border-slate-200">
                  <div className="grid grid-cols-[90px_220px_minmax(0,1fr)_150px_210px] bg-violet-700 px-4 py-3 text-xs font-black uppercase tracking-[0.14em] text-white">
                    <div>Step</div>
                    <div>Role</div>
                    <div>Signer</div>
                    <div>Status</div>
                    <div>Action</div>
                  </div>

                  {SIGNATURE_FLOW.map((role, index) => {
                    const signed = getSignedEntry(selectedEntries, role);
                    const waived = getWaivedEntry(selectedEntries, role);
                    const completed = signed || waived;
                    const resetAfterDeadline = getDeadlineResetEntry(selectedEntries, role);
                    const activeResetAfterDeadline = getActiveDeadlineResetEntry(selectedEntries, role);
                    const resetExpiresAt = getDeadlineResetExpiresAt(resetAfterDeadline);
                    const resetWindowExpired = Boolean(resetAfterDeadline && !activeResetAfterDeadline);
                    const status = statusForRole(selectedEntries, role, selectedDocument.monthKey);
                    const signerName = getRoleSigner(selectedDocument, role);
                    const isAgentBlockedByConfirm = role === "Agent" && !previewConfirmed && !completed;
                    const allowSign =
                      !waived &&
                      canSignIdentity(currentUser, selectedDocument, role) &&
                      canSignRoleByDate(selectedDocument.monthKey, selectedEntries, role);
                    const canAddFirstDrawnSignature =
                      Boolean(signed) &&
                      !signed?.signatureDataUrl &&
                      canSignIdentity(currentUser, selectedDocument, role);
                    const canResetRoleAfterDeadline =
                      currentUser.role === "Quality Assurance" &&
                      !isHistoricalPaidPeriod(selectedDocument.monthKey) &&
                      getTimelineStatus(selectedDocument.monthKey) === "Signature Deadline Passed" &&
                      (!completed || (isDaruneeOctober(selectedDocument.monthKey,selectedDocument.agentName) &&
                        (role === "Agent" || role === "Senior"))) &&
                      !activeResetAfterDeadline;
                    const canOpenSignaturePad = !hasPendingAppeal && ((!completed && allowSign) || canAddFirstDrawnSignature);
                    const waitingForAutomaticWaiver =
                      role === "Agent" &&
                      !completed &&
                      selectedAgentUsesAutoWaiver &&
                      !isHistoricalPaidPeriod(selectedDocument.monthKey);
                    const savedSignatureDataUrl = signatureLibrary[getSavedSignatureKey(role)];
                    return (
                      <div key={role} className="grid grid-cols-[90px_220px_minmax(0,1fr)_150px_210px] items-center gap-3 border-t border-slate-200 px-4 py-4 text-sm">
                        <div>
                          <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-black ${
                            waived ? "bg-sky-100 text-sky-700" : signed ? "bg-emerald-100 text-emerald-700" : allowSign ? "bg-violet-700 text-white" : "bg-slate-100 text-slate-500"
                          }`}>
                            {index + 1}
                          </span>
                        </div>
                        <div className="font-black text-slate-950">{role === "Senior" ? "Senior / Team Lead" : role}</div>
                        <div>
                          <div className="font-bold text-slate-900">{completed ? completed.signerName : signerName}</div>
                          {waived ? (
                            <div className="mt-1 text-xs font-semibold text-sky-700">
                              Signature Waived – Resigned • วันที่ลาออก {waived.resignationDate || "-"} • ซิงก์จากข้อมูล User
                            </div>
                          ) : signed ? (
                            <div className="mt-1 text-xs font-semibold text-slate-400">
                              Signed by {signed.signedBy} • {formatDateTime(signed.signedAt)}
                            </div>
                          ) : isAgentBlockedByConfirm ? (
                            <div className="mt-1 text-xs font-semibold text-amber-600">Awaiting Agent Acknowledgment</div>
                          ) : status === "Locked" ? (
                            <div className="mt-1 text-xs font-semibold text-slate-400">เปิดเซ็นหลังวันที่ 10 ของเดือนถัดไป</div>
                          ) : activeResetAfterDeadline ? (
                            <div className="mt-1 text-xs font-semibold text-violet-600">
                              รีเซ็ตแล้ว เซ็นได้ถึง {resetExpiresAt ? formatDateTime(resetExpiresAt.toISOString()) : `${SIGNATURE_RESET_WINDOW_DAYS} วัน`}
                            </div>
                          ) : resetWindowExpired ? (
                            <div className="mt-1 text-xs font-semibold text-rose-600">
                              Reset Window Expired · Reset is available again.
                            </div>
                          ) : null}
                        </div>
                        <div><SignaturePill status={status} /></div>
                        <div>
                          <button
                            type="button"
                            onClick={() => openSignaturePad(role)}
                            disabled={!canOpenSignaturePad}
                            className={`w-full rounded-2xl px-4 py-2 text-xs font-black transition ${
                              canOpenSignaturePad
                                ? "bg-violet-700 text-white hover:bg-violet-800"
                                : "cursor-not-allowed bg-slate-200 text-slate-500"
                            }`}
                          >
                            {waived
                              ? "Signature Waived"
                              : signed
                              ? signed.signatureDataUrl
                                ? "Signed"
                                : canAddFirstDrawnSignature
                                  ? savedSignatureDataUrl
                                    ? "ตรวจสอบลายเซ็นเดิม"
                                    : "เพิ่มลายเซ็นจริง"
                                  : "เฉพาะเจ้าของลายเซ็น"
                              : allowSign
                                ? isAgentBlockedByConfirm
                                  ? "กดยืนยันก่อนเซ็น"
                                  : savedSignatureDataUrl
                                  ? "ตรวจสอบลายเซ็นเดิม"
                                  : timeline === "Signature Deadline Passed"
                                    ? "วาดและลงนามล่าช้า"
                                    : "วาดและลงนาม"
                                : status === "Locked"
                                  ? "Signing Not Open"
                                  : status === "Expired"
                                    ? "Overdue"
                                    : "Awaiting Required Signer"}
                          </button>
                          {canResetRoleAfterDeadline ? (
                            <button
                              type="button"
                              onClick={() => void resetSignatureRole(role)}
                              className="mt-2 w-full rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-black text-rose-700 transition hover:bg-rose-100"
                            >
                              Reset คนนี้
                            </button>
                          ) : null}
                          {waitingForAutomaticWaiver ? (
                            <div className="mt-2 rounded-2xl border border-sky-200 bg-sky-50 px-3 py-2 text-center text-xs font-black leading-5 text-sky-700">
                              ระบบจะ Waive อัตโนมัติหลัง QA, Supervisor และ Senior เซ็นครบ
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">
                  PDF ออกได้ทุกสถานะ แต่ลายเซ็นจริงต้องให้เจ้าของ Role เซ็นเองเท่านั้น เมื่อบันทึกลายเซ็นจริงแล้วจะกลับมาแก้เองไม่ได้
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

            </div>
          </div>
        </main>
      </div>

      {previewCase ? (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 px-4 py-6 backdrop-blur-sm"
          onMouseDown={() => setPreviewCase(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="signature-case-preview-title"
            onMouseDown={(event) => event.stopPropagation()}
            className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-[24px] border border-violet-100 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.32)]"
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white px-5 py-4">
              <div>
                <div className="text-xs font-medium text-violet-600">รายละเอียดเคส</div>
                <h3 id="signature-case-preview-title" className="mt-1 text-2xl font-semibold text-slate-950">
                  {previewCase.caseId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCase(null)}
                aria-label="ปิดรายละเอียดเคส"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 text-2xl font-normal text-slate-500 transition hover:bg-slate-50"
              >
                ×
              </button>
            </div>

            <div className="p-5">
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ["วันที่", formatSignatureAuditDate(previewCase.auditDate)],
                  ["คะแนน", previewCase.finalScore.toFixed(2)],
                  ["Grade", previewCase.grade || "-"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-xs font-normal text-slate-500">{label}</div>
                    <div className="mt-1 text-base font-semibold text-slate-900">{value}</div>
                  </div>
                ))}
              </div>

              <div className="mt-4 rounded-2xl border border-violet-100 bg-violet-50/50 p-4">
                <div className="text-xs font-medium text-violet-600">Intent</div>
                {(() => {
                  const intentParts = splitSignatureIntent(previewCase.inquiry);
                  return (
                    <div className="mt-2">
                      <div className="text-base font-semibold leading-7 text-slate-900">{intentParts.primary || "-"}</div>
                      {intentParts.secondary ? (
                        <div className="mt-1 text-sm font-normal leading-6 text-slate-500">{intentParts.secondary}</div>
                      ) : null}
                    </div>
                  );
                })()}
              </div>

              <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">Comment / รายละเอียดสรุป</div>
                <div className="mt-2 whitespace-pre-wrap text-sm font-normal leading-7 text-slate-700">
                  {formatSignatureCaseComment(previewCase.comment) || "-"}
                </div>
              </div>

              {previewCase.topics?.length ? (
                <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-medium text-slate-500">คะแนนรายหัวข้อ</div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {previewCase.topics.map((topic) => {
                      const score = Number(topic.score) || 0;
                      const max = Number(topic.max) || 0;
                      const percent = max > 0 ? Math.max(0, Math.min(100, (score / max) * 100)) : 0;
                      const barTone =
                        percent >= 85
                          ? "bg-emerald-500"
                          : percent >= 75
                            ? "bg-amber-500"
                            : "bg-rose-500";
                      return (
                        <div key={`${topic.code}-${topic.title}`} className="rounded-xl bg-white px-3 py-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 truncate text-sm font-normal text-slate-700">{topic.title}</div>
                            <div className="shrink-0 text-sm font-semibold text-violet-700">{score}/{max || "-"}</div>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                            <div className={`h-full rounded-full ${barTone}`} style={{ width: `${percent}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setPreviewCase(null)}
                  className="rounded-xl bg-violet-700 px-5 py-3 text-sm font-medium text-white transition hover:bg-violet-800"
                >
                  ปิด
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {signingRole && selectedDocument ? (
        <SignaturePadModal
          roleLabel={roleThaiLabel(signingRole)}
          signerName={getRoleSigner(selectedDocument, signingRole)}
          savedSignatureDataUrl={signatureLibrary[getSavedSignatureKey(signingRole)]}
          onCancel={() => setSigningRole(null)}
          onDeleteSavedSignature={async () => {
            const libraryKey = getSavedSignatureKey(signingRole);
            if (!window.confirm("ลบลายเซ็นที่บันทึกไว้หรือไม่? เอกสารเก่าที่เคยเซ็นแล้วจะไม่ถูกเปลี่ยนแปลง")) return;
            try {
              await deleteStoredSignatureLibraryEntry(libraryKey);
            } catch (error) {
              console.warn("Delete remote signature library failed", error);
              window.alert("ลบลายเซ็นที่บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
              return;
            }
            setSignatureLibrary((previous) => {
              const next = { ...previous };
              delete next[libraryKey];
              return next;
            });
          }}
          onUseSavedSignature={async () => {
            const savedSignatureDataUrl = signatureLibrary[getSavedSignatureKey(signingRole)];
            if (!savedSignatureDataUrl) return;
            if (!canSignIdentity(currentUser, selectedDocument, signingRole)) {
              window.alert("เซ็นแทนกันไม่ได้ กรุณาให้เจ้าของลายเซ็นตาม Role เป็นผู้ลงนามเอง");
              setSigningRole(null);
              return;
            }
            const existingSigned = getSignedEntry(effectiveEntriesForDoc(selectedDocument, signatures), signingRole);
            let saved = false;
            if (existingSigned) {
              saved = await saveDrawnSignature(signingRole, savedSignatureDataUrl, false);
            } else {
              saved = await signRole(signingRole, savedSignatureDataUrl, false);
            }
            if (saved) setSigningRole(null);
          }}
          onSave={async (dataUrl, saveToSavedLibrary) => {
            if (!canSignIdentity(currentUser, selectedDocument, signingRole)) {
              window.alert("เซ็นแทนกันไม่ได้ กรุณาให้เจ้าของลายเซ็นตาม Role เป็นผู้ลงนามเอง");
              setSigningRole(null);
              return;
            }
            const libraryKey = getSavedSignatureKey(signingRole);
            const replacingSavedSignature = Boolean(signatureLibrary[libraryKey]);
            const existingSigned = getSignedEntry(effectiveEntriesForDoc(selectedDocument, signatures), signingRole);
            let saved = false;
            if (existingSigned) {
              saved = await saveDrawnSignature(signingRole, dataUrl, saveToSavedLibrary);
            } else {
              saved = await signRole(signingRole, dataUrl, saveToSavedLibrary);
            }
            if (saved) {
              if (saveToSavedLibrary) {
                window.alert(replacingSavedSignature
                  ? "อัปเดตลายเซ็นที่บันทึกเรียบร้อยแล้ว"
                  : "บันทึกลายเซ็นไว้ใช้ครั้งต่อไปเรียบร้อยแล้ว");
              }
              setSigningRole(null);
            }
          }}
        />
      ) : null}
    </div>
  );
}
