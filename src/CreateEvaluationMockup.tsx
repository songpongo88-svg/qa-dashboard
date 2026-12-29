import { namedRecordingCalls } from "./audioRecordingNames.js";
import StickyNotePopup from "./StickyNotePopup";
import "./evaluationFormLayout.css";
import { useEffect, useRef, useMemo, useState, type ChangeEvent, type ClipboardEvent as ReactClipboardEvent, type ReactNode } from "react";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import PageHero from "./PageHero";
import { evaluationStatusLabel, WORKFLOW_STATUS, workflowStatusTone } from "./workflowStatusLabels";
import { beginEvaluationEdit, cancelEvaluationEdit } from "./evaluationEditingStore";
import { fetchEvaluationActivity } from "./evaluationActivityStore";
import type { EvaluationActivity } from "./evaluationActivity";
import TestCaseBadge, { TestCaseNotice } from "./TestCaseBadge";
import { useMonthlyResultLock } from "./useMonthlyResultLock";
import { monthlyResultScope, MonthlyResultLockCheckError, prepareMonthlyResultReferences } from "./monthlyResultLockStore";
import {
  deleteStoredEvaluation,
  fetchStoredEvaluations,
  fetchStoredEvaluationsForCases,
  getStoredEvaluationMonthKey,
  isNoCaseEvaluation,
  isTestCaseEvaluation,
  excludeTestEvaluations,
  upsertStoredEvaluation,
  uploadCallRecordingFile,
  type StoredEvaluation,
  type StoredEvaluationCallLog,
  type StoredEvaluationTopic,
  type StoredEvaluationType,
} from "./evaluationStore";
import {
  RUBRIC_GROUP_LABELS,
  RUBRIC_VERSIONS,
  formatRubricDate,
  getRubricForDate,
  type RubricTopic,
} from "./lib/rubricVersions";
import { buildDeductionAnalysis, topicScoreForDate, type DraftDeductionTag } from "./lib/evaluation/deductionTags";
import { readDraftQueue, writeDraftQueue } from "./lib/evaluation/draftPersistence";
import { makeQaDraftBackup, makeQaDraftBackupFilename } from "./lib/evaluation/draftBackup";
import { scoreToGrade } from "./lib/scoreIncentivePolicy";
import { fetchAppealEvents } from "./appealStore";
import { buildAppealRequests } from "./AppealRequestsMockup";
import { applyAppealIssueTagReviews } from "./appealReview";
import { fetchCachedStaticResponse } from "./staticFileCache";
import { canonicalizeAgentName, JIRAPONG_AGENT_NAME, performanceDisplayName } from "./lib/agentIdentity";
import { withConsistentUserNames } from "./lib/userNames";
import {
  cacheStickyNotes,
  fetchStoredStickyNotes,
  readCachedStickyNotes,
  saveStoredStickyNotes,
  type StickyNoteTabs,
} from "./stickyNoteStore";
import {
  createEvaluationIssueTag,
  setEvaluationIssueTagActive,
  fetchEvaluationIssueTags,
  subscribeEvaluationIssueTags,
  normalizeEvaluationIssueTagName,
  readCachedIssueTags,
  type EvaluationIssueTag,
} from "./evaluationTagStore";
import {
  RichTextContent,
  RichTextEditor,
  RichTextToolbar,
  hasRichTextContent,
  richTextToPlainText,
  richTextImages,
} from "./richText";
import { uploadAppealImage, EvidenceWatermarkOverlay } from "./AppealEvidence";
import { buildEvidencePreviewPdf } from "./evidencePreviewPdf";
import { ProcessReferenceDisplay, ProcessReferenceSelector } from "./processLibrary";
import { prepareVoiceRecordingForBrowser } from "./gsmMsWav";
import { uploadEvidenceFileToDrive } from "./googleDriveUpload";
import { callLogsForDraft, callLogsForSubmit, restoreDraftCallLogs, type DraftCallLog, type EditableCallLog } from "./callRecordingState";
// process-library-v65

export function requiresEvaluationIssueTag(score: number | null | undefined, max: number, issueTags?: string[]): boolean {
  return typeof score === "number" && Number.isFinite(score) && score < max &&
    !(issueTags || []).some((tag) => typeof tag === "string" && tag.trim().length > 0);
}

type TopicState = {
  score: number | null;
  reason: string;
  issueTags?: string[];
  // Legacy field kept so older submitted cases can be edited without losing history.
  deductions?: DraftDeductionTag[];
};

type EvidenceFile = {
  id: string;
  name: string;
  type: string;
  size: number;
  previewUrl: string;
  storedUrl: string;
  uploadStatus?: "pending" | "uploaded" | "failed";
  uploadError?: string;
  sourceFiles?: File[];
  sourceFileNames?: string[];
  sourcePreviewUrls?: string[];
  sourceFileCount?: number;
  pageCount?: number;
};

type AutoGrowTextareaProps = {
  value: string;
  onChange: (event: ChangeEvent<HTMLTextAreaElement>) => void;
  onPaste?: (event: ReactClipboardEvent<HTMLTextAreaElement>) => void;
  placeholder: string;
  className: string;
  minRows?: number;
};

type DraftEvidenceFile = Pick<EvidenceFile, "id" | "name" | "type" | "size" | "storedUrl" | "sourceFileNames" | "sourceFileCount" | "pageCount">;

type EvaluationDraft = {
  draftId?: string;
  // Preserve the existing evaluation ID for failed Edit Case drafts.
  activeSubmittedRecordId?: string;
  editingWorkflowToken?: string;
  title?: string;
  agentName: string;
  auditDate: string;
  waitingTime: string;
  serviceTime: string;
  caseId: string;
  caseUrl: string;
  inquiry: string;
  caseDescription: string;
  processReference?: string;
  evidenceUrl: string;
  evidenceFiles?: DraftEvidenceFile[];
  callLogs?: DraftCallLog[];
  noCaseForMonth?: boolean;
  isTestCase?: boolean;
  criticalError: boolean;
  evaluationStartedAt: string;
  evaluationSubmittedAt: string;
  evaluationStatus: "Not Started" | "Draft" | "Submitted";
  topicState: Record<string, TopicState>;
  savedAt: string;
  savedAtMs?: number;
};

export type EvaluationAgentOption = {
  username: string;
  displayName: string;
  agentName: string;
  role: string;
  email?: string;
};

type EvaluationCurrentUser = {
  draftOnly?: boolean;
  username: string;
  displayName: string;
  role: string;
  agentName: string;
  email?: string;
};

export type EvaluationSubmitPayload = {
  editingWorkflowToken?: string;
  recordId?: string;
  evaluationKey?: string;
  evaluationType?: StoredEvaluationType;
  isTestCase?: boolean;
  evaluationMonthKey?: string;
  caseId: string;
  agentName: string;
  targetUsername: string;
  targetDisplayName: string;
  targetEmail?: string;
  targetRole: string;
  auditDate: string;
  auditTimestamp: string;
  waitingTime: string;
  serviceTime: string;
  caseUrl: string;
  inquiry: string;
  caseDescription: string;
  processReference: string;
  evidenceUrls: string[];
  callLogs: StoredEvaluationCallLog[];
  finalScore: number;
  grade: string;
  criticalError: boolean;
  qaScheme: string;
  rubricName: string;
  rubricPeriod: string;
  completedTopics: number;
  totalTopics: number;
  strengths: string[];
  improvements: string[];
  topics: StoredEvaluationTopic[];
  rawDataPreview: Record<string, string | number>;
  evaluationStartedAt: string;
  submittedAt: string;
};

type EvaluationRecord = EvaluationSubmitPayload & {
  recordId: string;
  pdfButtonLabel: string;
  rawDataPreview: Record<string, string | number>;
};

type EvaluationWorkspaceView = "form" | "drafts" | "history" | "report";

type SubmitPreviewState = {
  record: EvaluationRecord;
  draftId: string;
};

// data-evaluate-tab-memory-v153
type EvaluateTabMemory = {
  agentName: string;
  auditDate: string;
  waitingTime: string;
  serviceTime: string;
  caseId: string;
  caseUrl: string;
  inquiry: string;
  caseDescription: string;
  processReference: string;
  evidenceUrl: string;
  evidenceFiles: EvidenceFile[];
  callLogs: EditableCallLog[];
  noCaseForMonth: boolean;
  isTestCase: boolean;
  criticalError: boolean;
  evaluationStartedAt: string;
  evaluationSubmittedAt: string;
  evaluationStatus: "Not Started" | "Draft" | "Submitted";
  draftSavedAt: string;
  draftMessage: string;
  activeDraftId: string;
  activeSubmittedRecordId: string;
  activeEditToken: string;
  workspaceView: EvaluationWorkspaceView;
  topicState: Record<string, TopicState>;
  expandedGroups: Record<string, boolean>;
};

let evaluateTabMemory: EvaluateTabMemory | null = null;

function readEvaluateTabMemory() {
  return evaluateTabMemory;
}

function writeEvaluateTabMemory(nextMemory: EvaluateTabMemory) {
  evaluateTabMemory = {
    ...nextMemory,
    evidenceFiles: [...nextMemory.evidenceFiles],
    callLogs: (nextMemory.callLogs || []).map((item) => ({ ...item })),
    topicState: { ...nextMemory.topicState },
    expandedGroups: { ...nextMemory.expandedGroups },
  };
}

function clearEvaluateTabMemory() {
  evaluateTabMemory = null;
}

function callLogId() {
  return `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatCallDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.round(totalSeconds || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remain = seconds % 60;
  return hours > 0
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remain).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(remain).padStart(2, "0")}`;
}

function parseCallRecordingFileName(fileName: string) {
  let decoded = fileName;
  try {
    decoded = decodeURIComponent(fileName);
  } catch {
    decoded = fileName;
  }

  const dateTime = decoded.match(/(20\d{6})[_-](\d{6})/);
  const directionMatch = decoded.match(/(?:^|[_-])(outbound|out|inbound|in)(?:[_-]|\.|$)/i);
  const phones = decoded.match(/\+?\d{9,15}/g) || [];
  const direction: "Outbound" | "Inbound" =
    directionMatch && /^in/i.test(directionMatch[1]) ? "Inbound" : "Outbound";
  const phoneNumber = direction === "Outbound"
    ? (phones[phones.length - 1] || phones[0] || "")
    : (phones[0] || phones[phones.length - 1] || "");

  let callDate = "";
  let callTime = "";
  if (dateTime) {
    const date = dateTime[1];
    const time = dateTime[2];
    callDate = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
    callTime = `${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}`;
  }

  return { direction, phoneNumber, callDate, callTime };
}

async function readAudioDuration(file: File) {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<string>((resolve) => {
      const audio = document.createElement("audio");
      const done = (value: string) => {
        audio.removeAttribute("src");
        audio.load();
        resolve(value);
      };
      audio.preload = "metadata";
      audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? formatCallDuration(audio.duration) : "");
      audio.onerror = () => done("");
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function callLogSummary(callLogs: Array<Pick<StoredEvaluationCallLog, "direction" | "contactType" | "phoneNumber" | "callDate" | "callTime" | "duration" | "recordingUrl">>) {
  return (callLogs || []).map((item, index) => {
    const parts = [
      `${index + 1}. ${item.direction || "Outbound"}`,
      item.contactType ? `Contact ${item.contactType}` : "",
      item.phoneNumber || "No phone",
      [item.callDate, item.callTime].filter(Boolean).join(" "),
      item.duration ? `Duration ${item.duration}` : "",
      item.recordingUrl ? "Voice Recording: Available" : "",
    ].filter(Boolean);
    return parts.join(" | ");
  }).join("\n");
}

const FALLBACK_AGENT_NAMES = [
  "Anucha Makundin",
  "Chatkonnaphat Bhusomya",
  JIRAPONG_AGENT_NAME,
  "Jariyawadee Taboodda",
  "Jureeporn Piddum",
  "Krivut Vongkampan",
  "Natcha Chai-in",
  "Nattapol Suprom",
  "Phrommarin Thaithorn",
  "Sunijtra Siritip",
  "Supakrit Promkhamnoi",
  "Suphitcha Keawliam",
  "Wachiraporn chailittichai",
  "Wassana Phothong",
];

const inputClass =
  "mt-2 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-950 shadow-inner outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100";
const labelClass = "text-[11px] font-black uppercase tracking-[0.16em] text-slate-500";
const HISTORY_STORAGE_KEY = "qa-dashboard:create-evaluation:history";
const REPORT_PAGE_SIZE = 12;
const RAW_DATA_FILE_NAMES = ["QA_RawData_March-May2026.xlsx"];

type RawReportRecord = {
  recordId: string;
  caseId: string;
  agentName: string;
  auditDate: string;
  auditDateMs: number;
  finalScore: string | number;
  grade: string;
  sourceName: string;
  rowData: RawDataExportRow;
};

type RawDataExportValue = string | number | Date;
type RawDataExportRow = Record<string, RawDataExportValue>;

function normalizeHeaderText(value: unknown) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function excelDateToJSDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    const utcDays = Math.floor(value - 25569);
    const utcValue = utcDays * 86400;
    const dateInfo = new Date(utcValue * 1000);
    const fractionalDay = value - Math.floor(value) + 0.0000001;
    const totalSeconds = Math.floor(86400 * fractionalDay);
    dateInfo.setSeconds(totalSeconds);
    return dateInfo;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed;
    const match = trimmed.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/);
    if (match) {
      const day = Number(match[1]);
      const month = Number(match[2]) - 1;
      const rawYear = Number(match[3]);
      const year = rawYear < 100 ? 2000 + rawYear : rawYear;
      const date = new Date(year, month, day);
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }
  return null;
}

function formatDateInputFromAny(value: unknown) {
  const date = excelDateToJSDate(value);
  if (!date) return "";
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateForRowData(value: unknown) {
  const inputDate = formatDateInputFromAny(value);
  return inputDate ? formatThaiDate(inputDate) : String(value ?? "");
}

function buildRawHeaderHelpers(headerRow: unknown[]) {
  const normalizedHeaders = headerRow.map((header) => normalizeHeaderText(header));
  const colIndexes = (name: string) => {
    const target = normalizeHeaderText(name);
    return normalizedHeaders
      .map((header, index) => (header === target ? index : -1))
      .filter((index) => index >= 0);
  };
  const getValue = (row: unknown[], name: string, occurrence = 0) => {
    const index = colIndexes(name)[occurrence];
    return index >= 0 ? row[index] : null;
  };
  const getLastValue = (row: unknown[], name: string) => {
    const indexes = colIndexes(name);
    if (!indexes.length) return null;
    return row[indexes[indexes.length - 1]];
  };
  return { getValue, getLastValue };
}

function normalizeRowValue(value: unknown): RawDataExportValue {
  if (value instanceof Date) return value;
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "string") return value;
  return String(value);
}

function parseDateTimeValue(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "number" && Number.isFinite(value)) return excelDateToJSDate(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const slashMatch = trimmed.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})(?:,\s*|\s+)?(\d{1,2})?:?(\d{2})?:?(\d{2})?/);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const month = Number(slashMatch[2]) - 1;
    const rawYear = Number(slashMatch[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    const hour = Number(slashMatch[4] || 0);
    const minute = Number(slashMatch[5] || 0);
    const second = Number(slashMatch[6] || 0);
    const date = new Date(year, month, day, hour, minute, second);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseTimeValue(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(1899, 11, 30, value.getHours(), value.getMinutes(), value.getSeconds());
  }
  if (typeof value === "number" && Number.isFinite(value)) return excelDateToJSDate(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  return new Date(1899, 11, 30, Number(match[1]), Number(match[2]), Number(match[3] || 0));
}

function normalizeTimeTyping(value: string) {
  return value.replace(/\D/g, "").slice(0, 4);
}

function normalizeCallTimeTyping(value: string) {
  // Call Time accepts direct paste/type in HH:MM:SS, e.g. 10:33:15.
  return value.replace(/[^0-9:]/g, "").slice(0, 8);
}

function formatTimeInput(value: string) {
  const digits = normalizeTimeTyping(value);
  if (!digits) return "";
  if (digits.length <= 2) return digits;
  const hourPart = digits.length === 3 ? digits.slice(0, 1) : digits.slice(0, 2);
  const minutePart = digits.length === 3 ? digits.slice(1) : digits.slice(2);
  const hour = Math.min(Number(hourPart), 23);
  const minute = Math.min(Number(minutePart), 59);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function normalizeExportHeader(header: string) {
  return header.trim().replace(/\s+/g, " ").toLowerCase();
}

function coerceExportCellValue(header: string, value: RawDataExportValue): RawDataExportValue {
  const normalized = normalizeExportHeader(header);
  if (normalized === "waiting time" || normalized === "service time") {
    return parseTimeValue(value) || value;
  }
  if (
    normalized === "timestamp" ||
    normalized === "evaluation started at" ||
    normalized === "evaluation submitted at"
  ) {
    return parseDateTimeValue(value) || value;
  }
  if (
    normalized === "audit date" ||
    normalized === "month start" ||
    normalized === "week start" ||
    normalized === "week end"
  ) {
    return excelDateToJSDate(value) || value;
  }
  return value;
}

function getExportCellFormat(header: string) {
  const normalized = normalizeExportHeader(header);
  if (normalized === "waiting time" || normalized === "service time") return "hh:mm:ss";
  if (
    normalized === "timestamp" ||
    normalized === "evaluation started at" ||
    normalized === "evaluation submitted at"
  ) {
    return "dd/mm/yyyy hh:mm:ss";
  }
  if (
    normalized === "audit date" ||
    normalized === "month start" ||
    normalized === "week start" ||
    normalized === "week end"
  ) {
    return "dd/mm/yyyy";
  }
  return "";
}

function buildRawDataWorksheet(rows: RawDataExportRow[]) {
  const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const normalizedRows = rows.map((row) =>
    headers.reduce<RawDataExportRow>((acc, header) => {
      acc[header] = coerceExportCellValue(header, row[header] ?? "");
      return acc;
    }, {})
  );
  const worksheet = XLSX.utils.json_to_sheet(normalizedRows, {
    header: headers,
    cellDates: true,
  });
  headers.forEach((header, columnIndex) => {
    const format = getExportCellFormat(header);
    if (!format) return;
    for (let rowIndex = 2; rowIndex <= rows.length + 1; rowIndex += 1) {
      const address = XLSX.utils.encode_cell({ c: columnIndex, r: rowIndex - 1 });
      const cell = worksheet[address];
      if (cell) cell.z = format;
    }
  });
  worksheet["!cols"] = headers.map((header) => ({
    wch: Math.min(Math.max(header.length + 4, 14), 36),
  }));
  return worksheet;
}

function downloadWorkbook(workbook: XLSX.WorkBook, fileName: string) {
  const workbookBytes = XLSX.write(workbook, {
    bookType: "xlsx",
    type: "array",
  });
  const blob = new Blob([workbookBytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadRawDataReportRecords(): Promise<RawReportRecord[]> {
  const responses = await Promise.all(
    RAW_DATA_FILE_NAMES.map(async (fileName) => ({
      fileName,
      response: await fetchCachedStaticResponse(`/${fileName}`),
    }))
  );
  const availableResponses = responses.filter((item) => item.response.ok);
  const records: RawReportRecord[] = [];

  for (const { fileName, response } of availableResponses) {
    const buffer = await response.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
    const sheet = workbook.Sheets["Raw_Data"] || workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: null,
      raw: true,
    });
    const headerIndex = rows.findIndex((row) => {
      const normalized = (row || []).map((value) => normalizeHeaderText(value));
      return normalized.includes("agent name") && normalized.includes("case id");
    });
    if (headerIndex < 0) continue;

    const headerRow = rows[headerIndex] || [];
    const helper = buildRawHeaderHelpers(headerRow);
    rows.slice(headerIndex + 1).forEach((row, rowIndex) => {
      const caseId = String(helper.getValue(row, "Case ID") ?? "").trim();
      if (!caseId) return;
      const auditRaw = helper.getValue(row, "Audit Date");
      const auditDate = formatDateInputFromAny(auditRaw);
      const auditDateMs = auditDate ? new Date(`${auditDate}T00:00:00`).getTime() : Number.NaN;
      const agentName = String(helper.getValue(row, "Agent Name") ?? "").trim();
      const rowData: RawDataExportRow = {};

      headerRow.forEach((header, index) => {
        const key = String(header || `Column ${index + 1}`).trim() || `Column ${index + 1}`;
        rowData[key] = normalizeRowValue(row[index]);
      });
      rowData["RawData File"] = String(rowData["RawData File"] || rowData["Raw Data File"] || fileName);
      if (auditDate) rowData["Audit Date"] = new Date(`${auditDate}T00:00:00`);

      records.push({
        recordId: `raw-${fileName}-${rowIndex}-${caseId}`,
        caseId,
        agentName,
        auditDate,
        auditDateMs,
        finalScore: normalizeRowValue(helper.getLastValue(row, "Final Score")),
        grade: String(helper.getValue(row, "Grade") ?? ""),
        sourceName: fileName,
        rowData,
      });
    });
  }

  return records;
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

async function fileToBase64Payload(file: File) {
  const dataUrl = await fileToDataUrl(file);
  return dataUrl.includes(",") ? dataUrl.split(",").pop() || "" : dataUrl;
}

function loadImageFromDataUrl(dataUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Cannot read image file."));
    image.src = dataUrl;
  });
}

function imageToJpegDataUrl(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cannot prepare image for PDF.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.92);
}

function safePdfEvidenceName(caseId: string) {
  const safeCaseId = (caseId || "draft-case").trim().replace(/[^\w.-]+/g, "_") || "draft-case";
  const timestamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
  return `${safeCaseId}_Evidence_Attachment_${timestamp}.pdf`;
}

async function buildImageEvidencePdf(files: File[], caseId: string) {
  const urls = files.map(file => URL.createObjectURL(file));
  try {
    const result = await buildEvidencePreviewPdf(urls, caseId, 0);
    return new File([result.blob], safePdfEvidenceName(caseId), { type: "application/pdf" });
  } finally {
    urls.forEach(url => URL.revokeObjectURL(url));
  }
}

function googleDrivePlaybackUrl(webViewLink: string, fileName: string) {
  const match = String(webViewLink || "").match(/\/d\/([A-Za-z0-9_-]+)/) ||
    String(webViewLink || "").match(/[?&]id=([A-Za-z0-9_-]+)/);
  if (!match?.[1]) return "";
  return `/api/google-drive-download?id=${encodeURIComponent(match[1])}&inline=1&name=${encodeURIComponent(fileName || "voice-recording")}`;
}

function formatFileSize(size: number) {
  if (!Number.isFinite(size) || size <= 0) return "0 MB";
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
}

function evidenceFileLabel(file: EvidenceFile) {
  if (file.sourceFileCount && file.sourceFileCount > 1) {
    return `Combined PDF: ${file.name} (${file.sourceFileCount} files / ${file.pageCount || file.sourceFileCount} pages)`;
  }
  return `${file.type === "application/pdf" ? "PDF" : "Image"}: ${file.name} (${formatFileSize(file.size)})`;
}

function evidenceUrlDisplayLabel(value: string, index: number) {
  if (value.startsWith("data:image/")) return `Embedded image preview #${index + 1}`;
  if (value.startsWith("blob:")) return `Local attached file preview #${index + 1}`;
  if (value.startsWith("attachment://")) return value.replace("attachment://", "Attachment: ");
  return value;
}

function splitEditableEvidence(urls: string[]) {
  const manualUrls: string[] = [];
  const attachedFiles: EvidenceFile[] = [];

  urls.forEach((url, index) => {
    const value = String(url || "").trim();
    if (!value) return;

    if (value.startsWith("data:image/") || value.startsWith("blob:")) {
      attachedFiles.push({
        id: `loaded-evidence-${index}-${Date.now()}`,
        name: value.startsWith("data:image/") ? `embedded-image-${index + 1}.png` : `local-preview-${index + 1}`,
        type: value.startsWith("data:image/") ? "image/png" : "image/*",
        size: 0,
        previewUrl: value,
        storedUrl: value,
      });
      return;
    }

    if (value.startsWith("attachment://")) {
      attachedFiles.push({
        id: `loaded-attachment-${index}-${Date.now()}`,
        name: value.replace(/^attachment:\/\/[^/]*\//, "") || `attachment-${index + 1}`,
        type: "application/octet-stream",
        size: 0,
        previewUrl: value,
        storedUrl: value,
      });
      return;
    }

    manualUrls.push(value);
  });

  return { manualUrls: manualUrls.join("\n"), attachedFiles };
}

function compactEvidenceForStorage(urls: string[]) {
  return urls.map((url, index) => evidenceUrlDisplayLabel(String(url || ""), index)).filter(Boolean);
}

function buildInitialTopicState(topics: RubricTopic[]) {
  return topics.reduce<Record<string, TopicState>>((acc, topic) => {
    acc[topic.code] = { score: null, reason: "", issueTags: [], deductions: [] };
    return acc;
  }, {});
}

function todayInputValue() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function currentYearStartInputValue() {
  return `${new Date().getFullYear()}-01-01`;
}

function formatThaiDate(value: string) {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB");
}

function normalizeAgentMatchValue(value: unknown) {
  return canonicalizeAgentName(value)
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function getEvaluationMonthKey(value: unknown) {
  const inputDate = formatDateInputFromAny(value);
  if (inputDate) return inputDate.slice(0, 7);
  const parsed = parseDateTimeValue(value);
  if (!parsed) return "";
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}`;
}

function makeNoCaseEvaluationId(agentName: string, monthKey: string) {
  const agentKey = normalizeAgentMatchValue(agentName)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unknown-agent";
  return `no-case|${monthKey}|${agentKey}`;
}

function buildAgentMatchValues(agentName: string, agentOption?: EvaluationAgentOption) {
  return new Set(
    [
      agentName,
      agentOption?.agentName,
      agentOption?.displayName,
      agentOption?.username,
      agentOption?.email,
    ]
      .map(normalizeAgentMatchValue)
      .filter(Boolean)
  );
}

function storedEvaluationMatchesAgent(record: StoredEvaluation, agentValues: Set<string>) {
  const recordValues = [
    record.agentName,
    record.targetDisplayName,
    record.targetUsername,
    record.targetEmail,
  ].map(normalizeAgentMatchValue);
  return recordValues.some((value) => value && agentValues.has(value));
}

function scoreOptions(max: number) {
  return Array.from({ length: max + 1 }, (_, index) => index);
}

function formatTimestamp(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const getPart = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || "";
  return `${getPart("day")}/${getPart("month")}/${getPart("year")} ${getPart("hour")}:${getPart("minute")}:${getPart("second")}`;
}

function formatDisplayTimestamp(value: string, fallback: string) {
  if (!value) return fallback;
  const parsed = parseDateTimeValue(value);
  return parsed ? formatTimestamp(parsed) : value;
}

function displayFieldLabel(label: string) {
  return label === "Audit Date" ? "Case Date" : label;
}

function getSubmittedRecordTimeMs(record: EvaluationRecord) {
  const preview = record.rawDataPreview || {};
  const candidates = [
    record.submittedAt,
    preview["Evaluation Submitted At"],
    preview["Timestamp"],
    record.auditTimestamp,
    (record as any).updatedAt,
    (record as any).createdAt,
    record.auditDate,
  ];

  for (const value of candidates) {
    const parsed = parseDateTimeValue(value);
    if (parsed) return parsed.getTime();
  }
  return 0;
}

function compareSubmittedRecordsNewestFirst(left: EvaluationRecord, right: EvaluationRecord) {
  return getSubmittedRecordTimeMs(right) - getSubmittedRecordTimeMs(left);
}

function buildIssueTagAnalysis(records: EvaluationRecord[]) {
  const cases = records.filter((record) => record.evaluationType !== "no_case_month" && record.caseId);
  const detailRows = cases.flatMap((record) =>
    (record.topics || []).flatMap((topic) =>
      (topic.issueTags || []).map((tag) => ({
        "Case Date": record.auditDate,
        "Case ID": record.caseId,
        "Agent Name": record.agentName,
        "QA Scheme": record.qaScheme,
        "Topic Code": topic.code,
        "Topic": topic.title,
        "Issue Tag": tag,
      }))
    )
  );

  const groups = new Map<string, {
    qaScheme: string;
    topicCode: string;
    topicTitle: string;
    tag: string;
    caseIds: Set<string>;
  }>();

  detailRows.forEach((row) => {
    const key = JSON.stringify([
      row["QA Scheme"],
      row["Topic Code"],
      normalizeEvaluationIssueTagName(row["Issue Tag"]),
    ]);
    const group = groups.get(key) || {
      qaScheme: row["QA Scheme"],
      topicCode: row["Topic Code"],
      topicTitle: row["Topic"],
      tag: row["Issue Tag"],
      caseIds: new Set<string>(),
    };
    group.caseIds.add(row["Case ID"]);
    groups.set(key, group);
  });

  const summaryRows = [...groups.values()]
    .map((group) => {
      const evaluatedCases = cases.filter(
        (record) =>
          record.qaScheme === group.qaScheme &&
          (record.topics || []).some((topic) => topic.code === group.topicCode)
      ).length;
      const affectedCases = group.caseIds.size;
      return {
        "QA Scheme": group.qaScheme,
        "Topic Code": group.topicCode,
        "Topic": group.topicTitle,
        "Issue Tag": group.tag,
        "Affected Cases": affectedCases,
        "Evaluated Cases": evaluatedCases,
        "Cases With Tag (%)": evaluatedCases
          ? Math.round((affectedCases / evaluatedCases) * 10000) / 100
          : 0,
      };
    })
    .sort((left, right) => right["Affected Cases"] - left["Affected Cases"]);

  return { detailRows, summaryRows };
}

function AutoGrowTextarea({ value, onChange, onPaste, placeholder, className, minRows = 3 }: AutoGrowTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={textareaRef}
      value={value}
      onChange={onChange}
      onPaste={onPaste}
      rows={minRows}
      placeholder={placeholder}
      className={className}
      style={{ overflow: "hidden" }}
    />
  );
}

function SectionCard({
  label,
  title,
  actions,
  children,
}: {
  label: string;
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-[0_18px_45px_rgba(15,23,42,0.08)]">
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-gradient-to-r from-emerald-800 via-emerald-700 to-sky-700 px-5 py-4 text-white">
        <div className="min-w-0">
          <div className="text-[10px] font-black uppercase tracking-[0.24em] text-emerald-100">{label}</div>
          {title ? <div className="mt-1 truncate text-lg font-black">{title}</div> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export default function CreateEvaluationMockup({
  agentOptions,
  currentUser,
  onSubmitEvaluation,
}: {
  agentOptions?: EvaluationAgentOption[];
  currentUser?: EvaluationCurrentUser | null;
  onSubmitEvaluation?: (payload: EvaluationSubmitPayload) => void | Promise<void>;
}) {
  const stickyNoteOwner = currentUser?.username || currentUser?.email || "anonymous";
  const draftOnly = currentUser?.draftOnly === true;
  const [agentName, setAgentName] = useState(() => readEvaluateTabMemory()?.agentName || "");
  const [auditDate, setAuditDate] = useState(() => readEvaluateTabMemory()?.auditDate || todayInputValue());
  const [waitingTime, setWaitingTime] = useState(() => readEvaluateTabMemory()?.waitingTime || "");
  const [serviceTime, setServiceTime] = useState(() => readEvaluateTabMemory()?.serviceTime || "");
  const [caseId, setCaseId] = useState(() => readEvaluateTabMemory()?.caseId || "");
  const [caseUrl, setCaseUrl] = useState(() => readEvaluateTabMemory()?.caseUrl || "");
  const [inquiry, setInquiry] = useState(() => readEvaluateTabMemory()?.inquiry || "");
  const [caseDescription, setCaseDescription] = useState(() => readEvaluateTabMemory()?.caseDescription || "");
  const [processReference, setProcessReference] = useState(() => readEvaluateTabMemory()?.processReference || "");
  const [evidenceUrl, setEvidenceUrl] = useState(() => readEvaluateTabMemory()?.evidenceUrl || "");
  const [evidenceFiles, setEvidenceFiles] = useState<EvidenceFile[]>(() => readEvaluateTabMemory()?.evidenceFiles || []);
  const [callLogs, setCallLogs] = useState<EditableCallLog[]>(() => readEvaluateTabMemory()?.callLogs || []);
  const callRecordingUploads = useRef(new Map<string, { file: File; promise: Promise<string> }>());
  const callRecordingSaveInProgressRef = useRef(false);
  const [evidenceUploadMessage, setEvidenceUploadMessage] = useState("");
  const [noCaseForMonth, setNoCaseForMonth] = useState(
    () => Boolean(readEvaluateTabMemory()?.noCaseForMonth)
  );
  const [isTestCase, setIsTestCase] = useState(() => isTestCaseEvaluation(readEvaluateTabMemory()));
  const [criticalError, setCriticalError] = useState(() => Boolean(readEvaluateTabMemory()?.criticalError));
  const [evaluationStartedAt, setEvaluationStartedAt] = useState(() => readEvaluateTabMemory()?.evaluationStartedAt || "");
  const [evaluationSubmittedAt, setEvaluationSubmittedAt] = useState(() => readEvaluateTabMemory()?.evaluationSubmittedAt || "");
  const [evaluationStatus, setEvaluationStatus] = useState<"Not Started" | "Draft" | "Submitted">(
    () => readEvaluateTabMemory()?.evaluationStatus || "Not Started"
  );
  const [draftSavedAt, setDraftSavedAt] = useState(() => readEvaluateTabMemory()?.draftSavedAt || "");
  const [draftMessage, setDraftMessage] = useState(() => readEvaluateTabMemory()?.draftMessage || "");
  const inlineImageUploadsRef = useRef(0);
  const [inlineImageUploads, setInlineImageUploads] = useState(0);
  const [stickyNotes, setStickyNotes] = useState<StickyNoteTabs>(() => readCachedStickyNotes(stickyNoteOwner));
  const stickyNote = stickyNotes.notes.find(note => note.id === stickyNotes.activeNoteId)?.content || "";
  const [stickyNoteMessage, setStickyNoteMessage] = useState("");
  const [stickyNoteTabToClose, setStickyNoteTabToClose] = useState<string | null>(null);
  const [stickyNoteOpen, setStickyNoteOpen] = useState(false);
  const [stickyNoteReady, setStickyNoteReady] = useState(false);
  const [issueTagCatalog, setIssueTagCatalog] = useState<EvaluationIssueTag[]>([]);
  const [issueTagDrafts, setIssueTagDrafts] = useState<Record<string, string>>({});
  const [issueTagMessages, setIssueTagMessages] = useState<Record<string, string>>({});
  const [issueTagSaving, setIssueTagSaving] = useState<Record<string, boolean>>({});
  const [issueTagManaging, setIssueTagManaging] = useState<Record<string, boolean>>({});
  const [issueTagChanging, setIssueTagChanging] = useState<Record<string, boolean>>({});
  const stickyNoteDirtyRef = useRef(false);
  const [draftInbox, setDraftInbox] = useState<EvaluationDraft[]>([]);
  const [draftQueueLoading, setDraftQueueLoading] = useState(true);
  const [activeDraftId, setActiveDraftId] = useState(() => readEvaluateTabMemory()?.activeDraftId || "");
  const [activeSubmittedRecordId, setActiveSubmittedRecordId] = useState(
    () => readEvaluateTabMemory()?.activeSubmittedRecordId || ""
  );
  const [activeEditToken, setActiveEditToken] = useState(() => readEvaluateTabMemory()?.activeEditToken || "");
  const openingEditRef = useRef(false);
  const [editLockRows, setEditLockRows] = useState<EvaluationActivity[]>([]);
  const [editLockBusy, setEditLockBusy] = useState(false);
  const [editLockMessage, setEditLockMessage] = useState("");
  const [workspaceView, setWorkspaceView] = useState<EvaluationWorkspaceView>(
    () => readEvaluateTabMemory()?.workspaceView || "form"
  );
  const [evaluationHistory, setEvaluationHistory] = useState<EvaluationRecord[]>([]);
  const [submittedRecords, setSubmittedRecords] = useState<EvaluationRecord[]>([]);
  const [submittedRecordsLoading, setSubmittedRecordsLoading] = useState(false);
  const [agentQuotaRecords, setAgentQuotaRecords] = useState<StoredEvaluation[]>([]);
  const [agentQuotaLoading, setAgentQuotaLoading] = useState(false);
  const [submitPreview, setSubmitPreview] = useState<SubmitPreviewState | null>(null);
  const [submitInProgress, setSubmitInProgress] = useState(false);
  const [rawReportRecords, setRawReportRecords] = useState<RawReportRecord[]>([]);
  const [reportDateFrom, setReportDateFrom] = useState(currentYearStartInputValue());
  const [reportDateTo, setReportDateTo] = useState(todayInputValue());
  const [reportSearch, setReportSearch] = useState("");
  const [reportMessage, setReportMessage] = useState("");
  const [submittedReportPage, setSubmittedReportPage] = useState(1);
  const [rawReportPage, setRawReportPage] = useState(1);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    () =>
      readEvaluateTabMemory()?.expandedGroups || {
        "Service Standard": true,
        "Answer Quality": true,
        Resolution: true,
        Communication: true,
      }
  );
  const evaluatorName = currentUser?.displayName || currentUser?.agentName || currentUser?.username || "Songpon Phothong";
  const canOpenExportReport = !draftOnly && currentUser?.role === "Quality Assurance";

  const activeRubric = useMemo(() => getRubricForDate(auditDate), [auditDate]);
  const topics = activeRubric.topics;
  const rubricPeriod = `${formatRubricDate(activeRubric.startDate)} - ${formatRubricDate(activeRubric.endDate)}`;
  const [topicState, setTopicState] = useState<Record<string, TopicState>>(
    () => readEvaluateTabMemory()?.topicState || buildInitialTopicState(topics)
  );
  // Keep the original manual score entry. Tags are analysis metadata only.
  const scoreOf = (topic: RubricTopic) => topicState[topic.code]?.score ?? null;

  useEffect(() => {
    writeEvaluateTabMemory({
      agentName,
      auditDate,
      waitingTime,
      serviceTime,
      caseId,
      caseUrl,
      inquiry,
      caseDescription,
      processReference,
      evidenceUrl,
      evidenceFiles,
      callLogs,
      noCaseForMonth,
      isTestCase,
      criticalError,
      evaluationStartedAt,
      evaluationSubmittedAt,
      evaluationStatus,
      draftSavedAt,
      draftMessage,
      activeDraftId,
      activeSubmittedRecordId,
      activeEditToken,
      workspaceView,
      topicState,
      expandedGroups,
    });
  }, [
    agentName,
    auditDate,
    waitingTime,
    serviceTime,
    caseId,
    caseUrl,
    inquiry,
    caseDescription,
    processReference,
    evidenceUrl,
    evidenceFiles,
    callLogs,
    noCaseForMonth,
    isTestCase,
    criticalError,
    evaluationStartedAt,
    evaluationSubmittedAt,
    evaluationStatus,
    draftSavedAt,
    draftMessage,
    activeDraftId,
    activeSubmittedRecordId,
    activeEditToken,
    workspaceView,
    topicState,
    expandedGroups,
  ]);
  const availableAgentOptions = useMemo(() => {
    const options = (agentOptions || [])
      .filter((agent) => agent.agentName || agent.displayName)
      // Keep existing selection values/target usernames intact. Compute the
      // full-name label before legacy normalization can discard a fuller name.
      .map(agent => ({
        ...withConsistentUserNames(agent),
        fullNameLabel: performanceDisplayName(agent.agentName || agent.displayName, agent),
      }))
      .sort((a, b) => a.fullNameLabel.localeCompare(b.fullNameLabel));
    if (options.length) return options;
    return FALLBACK_AGENT_NAMES.map((name) => ({
      username: name.split(" ")[0] || name,
      displayName: name,
      agentName: name,
      fullNameLabel: performanceDisplayName(name),
      role: "QA Target",
    }));
  }, [agentOptions]);
  const selectedAgentOption = useMemo(
    () => availableAgentOptions.find((agent) => agent.agentName === agentName || agent.displayName === agentName)
      || availableAgentOptions.find((agent) => Boolean(agentName.trim()) && agent.username.trim().toLowerCase() === agentName.trim().toLowerCase()),
    [agentName, availableAgentOptions]
  );
  const selectedMonthKey = useMemo(() => getEvaluationMonthKey(auditDate) || todayInputValue().slice(0, 7), [auditDate]);
  const monthlyResult = useMonthlyResultLock(draftOnly ? "" : agentName, draftOnly ? "" : selectedMonthKey);
  useEffect(() => {
    if (selectedAgentOption && agentName !== selectedAgentOption.agentName) {
      setAgentName(selectedAgentOption.agentName);
    }
  }, [agentName, selectedAgentOption]);
  const selectedAgentCaseCount = useMemo(() => {
    const agentValues = buildAgentMatchValues(agentName, selectedAgentOption);
    if (!agentValues.size || !selectedMonthKey) return 0;

    const uniqueCases = new Set<string>();
    agentQuotaRecords.forEach((record) => {
      if (isNoCaseEvaluation(record) || isTestCaseEvaluation(record)) return;
      const recordMonthKey = getEvaluationMonthKey(record.auditDate || record.auditTimestamp || record.submittedAt || record.updatedAt || record.createdAt);
      if (recordMonthKey !== selectedMonthKey) return;
      if (!storedEvaluationMatchesAgent(record, agentValues)) return;
      const normalizedCaseId = normalizeCaseId(record.caseId || record.id || record.evaluationKey);
      if (normalizedCaseId) uniqueCases.add(normalizedCaseId);
    });
    return uniqueCases.size;
  }, [agentName, agentQuotaRecords, selectedAgentOption, selectedMonthKey]);
  const agentQuotaStatus = useMemo(() => {
    if (!agentName.trim()) return null;
    if (draftOnly) return { text: "Offline Draft · จำนวนเคสยังไม่ได้ตรวจสอบ", className: "border-amber-200 bg-amber-50 text-amber-800" };
    if (agentQuotaLoading) {
      return {
        text: "Checking Evaluation Count",
        className: "border-slate-200 bg-slate-50 text-slate-600",
      };
    }
    if (selectedAgentCaseCount <= 0) {
      return {
        text: "Not Started · No evaluations in the selected month",
        className: "border-slate-200 bg-slate-50 text-slate-600",
      };
    }
    if (selectedAgentCaseCount < 10) {
      return {
        text: `In Progress · ${selectedAgentCaseCount}/10 cases evaluated · ${10 - selectedAgentCaseCount} remaining`,
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
    }
    return {
      text: `Target Completed · ${selectedAgentCaseCount}/10 cases evaluated`,
      className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }, [agentName, agentQuotaLoading, selectedAgentCaseCount]);

  useEffect(() => {
    let cancelled = false;
    if (draftOnly) return;
    setAgentQuotaLoading(true);
    fetchStoredEvaluations(500)
      .then((records) => {
        if (!cancelled) setAgentQuotaRecords(records);
      })
      .catch((error) => {
        console.warn("Agent evaluation quota could not be loaded", error);
        if (!cancelled) setAgentQuotaRecords([]);
      })
      .finally(() => {
        if (!cancelled) setAgentQuotaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (draftOnly) { setIssueTagCatalog(readCachedIssueTags()); return; }
    const unsubscribe = subscribeEvaluationIssueTags(({ tags, conflicts }) => {
      if (cancelled) return;
      setIssueTagCatalog(tags);
      setIssueTagMessages((current) => {
        const next = { ...current };
        for (const tag of conflicts) next[`${tag.rubricCode}:${tag.topicCode}`] = tag.syncError || "ชื่อ Tag ซ้ำ กรุณาใช้ชื่ออื่น";
        return next;
      });
    });
    void fetchEvaluationIssueTags()
      .then((tags) => {
        if (!cancelled) setIssueTagCatalog(tags);
      })
      .catch((error) => {
        console.warn("Evaluation issue tags could not be loaded", error);
      });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    setTopicState((current) => {
      const next = buildInitialTopicState(topics);
      topics.forEach((topic) => {
        next[topic.code] = current[topic.code] || next[topic.code];
      });
      return next;
    });
  }, [activeRubric.code, topics]);

  useEffect(() => {
    let cancelled = false;
    readDraftQueue<EvaluationDraft>()
      .then((drafts) => { if (!cancelled) setDraftInbox(sortDrafts(drafts.map(normalizeDraft))); })
      .catch(() => { if (!cancelled) setDraftMessage("อ่าน Draft ที่บันทึกไว้ไม่สำเร็จ กรุณาลองเปิด Draft Queue อีกครั้ง"); })
      .finally(() => { if (!cancelled) setDraftQueueLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const rawHistory = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!rawHistory) return;
    try {
      const parsed = JSON.parse(rawHistory);
      if (Array.isArray(parsed)) {
        setEvaluationHistory(parsed as EvaluationRecord[]);
      }
    } catch {
      setDraftMessage("History could not be loaded.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    stickyNoteDirtyRef.current = false;
    setStickyNoteReady(false);
    const cached = readCachedStickyNotes(stickyNoteOwner);
    setStickyNotes(cached);
    setStickyNoteTabToClose(null);
    setStickyNoteMessage("");

    if (draftOnly) { setStickyNoteReady(true); return; }
    void fetchStoredStickyNotes(stickyNoteOwner).then((stored) => {
      if (cancelled) return;
      if (!stickyNoteDirtyRef.current) setStickyNotes(stored);
      setStickyNoteReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, [stickyNoteOwner]);

  useEffect(() => {
    if (draftOnly || !stickyNoteReady || !stickyNoteDirtyRef.current) return;
    const timeoutId = window.setTimeout(() => {
      void saveStoredStickyNotes(stickyNoteOwner, stickyNotes).then((backedUp) => {
        setStickyNoteMessage(backedUp ? "บันทึกอัตโนมัติแล้ว" : "บันทึกไว้ในเครื่องแล้ว");
      });
    }, 900);
    return () => window.clearTimeout(timeoutId);
  }, [stickyNotes, stickyNoteOwner, stickyNoteReady]);

  useEffect(() => {
    if (!draftOnly && workspaceView === "report") {
      void loadSubmittedRecords();
    }
  }, [workspaceView]);

  useEffect(() => {
    if (!canOpenExportReport && workspaceView === "report") {
      setWorkspaceView("form");
    }
  }, [canOpenExportReport, workspaceView]);

  useEffect(() => {
    setSubmittedReportPage(1);
    setRawReportPage(1);
  }, [reportDateFrom, reportDateTo, reportSearch]);

  const finalScore = useMemo(
    () => noCaseForMonth
      ? 0
      : topics.reduce((sum, topic) => sum + Number(scoreOf(topic) || 0), 0),
    [auditDate, noCaseForMonth, topicState, topics]
  );
  const missingScoreTopics = useMemo(
    () => noCaseForMonth
      ? []
      : topics.filter((topic) => scoreOf(topic) === null),
    [auditDate, noCaseForMonth, topicState, topics]
  );
  const missingScoreText = missingScoreTopics.map((topic) => topic.code).join(", ");
  const missingIssueTagTopics = noCaseForMonth ? [] : topics.filter((topic) =>
    requiresEvaluationIssueTag(scoreOf(topic), topic.max, topicState[topic.code]?.issueTags)
  );
  const missingIssueTagText = missingIssueTagTopics.map((topic) => topic.code).join(", ");
  const completedTopics = useMemo(
    () => noCaseForMonth
      ? 0
      : topics.filter((topic) => hasRichTextContent(topicState[topic.code]?.reason)).length,
    [noCaseForMonth, topicState, topics]
  );
  const completionPct = noCaseForMonth
    ? 100
    : topics.length
      ? Math.round((completedTopics / topics.length) * 100)
      : 0;
  const grade = scoreToGrade(finalScore, auditDate, noCaseForMonth ? false : criticalError);

  const evidencePreviewValue = useMemo(() => {
    const manualUrl = evidenceUrl.trim();
    const attached = evidenceFiles
      .map((file) => {
        if (file.uploadStatus === "uploaded" && file.storedUrl) return file.storedUrl;
        if (file.storedUrl && !file.storedUrl.startsWith("blob:")) return file.storedUrl;
        return "";
      })
      .filter(Boolean);
    return [manualUrl, ...attached].filter(Boolean).join("\n");
  }, [evidenceFiles, evidenceUrl]);
  const evidenceDisplayValue = useMemo(() => {
    const manualLinks = evidenceUrl
      .split(/\n+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const attached = evidenceFiles.map(evidenceFileLabel);
    return [...manualLinks, ...attached].filter(Boolean).join("\n");
  }, [evidenceFiles, evidenceUrl]);

  const previewColumns = useMemo(() => {
    const base: Record<string, string | number> = {
      "Agent Name": agentName || "-",
      "Audit Date": formatThaiDate(auditDate),
      "Waiting Time": noCaseForMonth ? "-" : waitingTime || "-",
      "Service Time": noCaseForMonth ? "-" : serviceTime || "-",
      "Case ID": noCaseForMonth ? "No case" : caseId || "-",
      "Case URL": noCaseForMonth ? "-" : caseUrl || "-",
      "Customer Inquiry": noCaseForMonth ? "No evaluation case available for this month" : inquiry || "-",
      "Case Description": noCaseForMonth ? "Monthly zero-case result" : richTextToPlainText(caseDescription) || "-",
      "Process Reference": noCaseForMonth ? "-" : richTextToPlainText(processReference) || "-",
      "Case Image URL": noCaseForMonth ? "-" : evidenceDisplayValue || "-",
      "Call Log": noCaseForMonth ? "-" : callLogSummary(callLogs) || "-",
      "Evaluation Type": noCaseForMonth ? "no_case_month" : "case",
      "Test Case": isTestCase && !noCaseForMonth ? "YES" : "NO",
      "Evaluation Month Key": selectedMonthKey,
      "Case Count Contribution": noCaseForMonth || isTestCase ? 0 : 1,
      "QA Scheme": activeRubric.code,
      "Rubric Version": activeRubric.name,
      "Rubric Active Period": rubricPeriod,
      "Evaluator Name": evaluatorName,
      "Evaluation Started At": evaluationSubmittedAt || "-",
      "Evaluation Submitted At": evaluationSubmittedAt || "-",
      "Draft Saved At": draftSavedAt || "-",
      "Evaluation Status": evaluationStatus,
      "Final Score": noCaseForMonth || criticalError ? 0 : finalScore,
      "Critical Error": !noCaseForMonth && criticalError ? "YES" : "NO",
      "Month Label": auditDate ? new Date(`${auditDate}T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : "-",
      "Review Status": "Draft",
    };

    topics.forEach((topic) => {
      base[`${topic.code} Score`] = scoreOf(topic) ?? "-";
      base[`${topic.code} Comment`] = richTextToPlainText(topicState[topic.code]?.reason) || "-";
      base[`${topic.code} Tags`] = (topicState[topic.code]?.issueTags || []).join(" | ") || "-";
    });

    return base;
  }, [activeRubric.code, activeRubric.name, agentName, auditDate, caseDescription, caseId, caseUrl, criticalError, draftSavedAt, evaluationStatus, evaluationSubmittedAt, evidenceDisplayValue, evaluatorName, finalScore, inquiry, noCaseForMonth, isTestCase, processReference, callLogs, rubricPeriod, selectedMonthKey, serviceTime, topicState, topics, waitingTime]);

  function makeDraftId(draftCaseId: string, draftAuditDate: string) {
    const caseKey = draftCaseId.trim().toUpperCase() || "UNTITLED-CASE";
    const dateKey = draftAuditDate || todayInputValue();
    return `${caseKey}::${dateKey}`;
  }

  function sortDrafts(drafts: EvaluationDraft[]) {
    return [...drafts].sort((a, b) => Number(b.savedAtMs || 0) - Number(a.savedAtMs || 0));
  }

  function normalizeDraft(draft: EvaluationDraft): EvaluationDraft {
    const draftId = draft.draftId || makeDraftId(draft.caseId || "", draft.auditDate || "");
    return {
      ...draft,
      draftId,
      title:
        draft.title ||
        `${draft.noCaseForMonth ? "No Case Monthly Result" : draft.caseId || "Untitled Case"} - ${draft.agentName || "No agent selected"}`,
      savedAtMs: draft.savedAtMs || Date.now(),
      evaluationStatus: draft.evaluationStatus || "Draft",
      topicState: draft.topicState || {},
    };
  }

  async function persistDrafts(nextDrafts: EvaluationDraft[]) {
    const sortedDrafts = sortDrafts(nextDrafts.map(normalizeDraft));
    await writeDraftQueue(sortedDrafts);
    setDraftInbox(sortedDrafts);
  }

  function downloadPrivateJsonBackup(payload: unknown, fileName: string) {
    // Use a local Blob only; QA case details never leave the browser.
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function backupAllLocalDrafts() {
    try {
      const drafts = await readDraftQueue<EvaluationDraft>();
      const at = new Date();
      const payload = makeQaDraftBackup(drafts, currentUser?.username || "", at);
      downloadPrivateJsonBackup(payload, makeQaDraftBackupFilename(currentUser?.username || "", at));
      setDraftMessage(`สำรอง Draft ${drafts.length} เคสเป็นไฟล์ JSON แล้ว • ไฟล์นี้มีข้อมูลส่วนบุคคล กรุณาเก็บไว้ในเครื่องที่ปลอดภัย • ยังไม่ใช่การ Submit เข้าระบบ`);
    } catch (error) {
      setDraftMessage(error instanceof Error ? error.message : "สำรอง Draft ไม่สำเร็จ");
    }
  }

  async function exportAllLocalDraftsExcel() {
    try {
      // Read IndexedDB again; never export an incomplete in-memory React state.
      const drafts = await readDraftQueue<EvaluationDraft>();
      if (!drafts.length) throw new Error("ไม่พบ Draft สำหรับส่งออก Excel");
      const time = new Date();
      const summary: Record<string, string | number>[] = [];
      const topics: Record<string, string | number>[] = [];
      for (const draft of drafts) {
        const rubric = getRubricForDate(draft.auditDate);
        const topicRows = rubric.topics.map((topic) => {
          const state = draft.topicState?.[topic.code];
          return {
            "Case ID": draft.caseId || "",
            "Agent": draft.agentName || "",
            "Audit Date": draft.auditDate || "",
            "Topic": topic.code,
            "Topic Name": topic.title || "",
            "Score": Number(topicScoreForDate(topic, state?.score ?? null, draft.auditDate, state?.deductions) || 0),
            "Comment": String(state?.reason || "").slice(0, 30000),
            "Issue Tags": (state?.issueTags || []).join(", "),
            "Deductions": JSON.stringify(state?.deductions || []).slice(0, 30000),
            "Status": "LOCAL DRAFT — NOT SUBMITTED",
          };
        });
        topics.push(...topicRows);
        const score = draft.criticalError ? 0 : topicRows.reduce((sum, row) => sum + Number(row.Score), 0);
        summary.push({
          "Case ID": draft.caseId || "",
          "Agent": draft.agentName || "",
          "Audit Date": draft.auditDate || "",
          "Saved At": draft.savedAt || "",
          "Draft ID": draft.draftId || "",
          "Final Score (Draft)": score,
          "Max Score": rubric.totalScore,
          "Critical Error": draft.criticalError ? "Yes" : "No",
          "Inquiry": String(draft.inquiry || "").slice(0, 30000),
          "Case Description": String(draft.caseDescription || "").slice(0, 30000),
          "Process": String(draft.processReference || "").slice(0, 30000),
          "Waiting Time": draft.waitingTime || "",
          "Service Time": draft.serviceTime || "",
          "Case URL": draft.caseUrl || "",
          "Evidence URLs": (draft.evidenceFiles || []).map((file) => file.storedUrl).filter(Boolean).join("; ").slice(0, 30000),
          "Audio Entries": (draft.callLogs || []).length,
          "Status": "LOCAL DRAFT — NOT SUBMITTED",
        });
      }
      const workbook = XLSX.utils.book_new();
      const summarySheet = XLSX.utils.json_to_sheet(summary);
      summarySheet["!cols"] = [{ wch: 20 }, { wch: 28 }, { wch: 14 }, { wch: 22 }, { wch: 22 }, { wch: 18 }];
      const topicSheet = XLSX.utils.json_to_sheet(topics);
      topicSheet["!cols"] = [{ wch: 20 }, { wch: 28 }, { wch: 14 }, { wch: 10 }, { wch: 36 }, { wch: 12 }, { wch: 65 }];
      XLSX.utils.book_append_sheet(workbook, summarySheet, "Draft Summary");
      XLSX.utils.book_append_sheet(workbook, topicSheet, "Topic Details");
      downloadWorkbook(workbook, `QA_Local_Draft_Summary_${time.toISOString().slice(0, 10)}.xlsx`);
      setDraftMessage(`ส่งออก Excel สรุป Draft ${drafts.length} เคสแล้ว • ไฟล์นี้ยังไม่ใช่ผลประเมินที่ Submit เข้าระบบกลาง • เก็บ JSON สำรองด้วยเพื่อรักษาข้อมูลต้นฉบับ`);
    } catch (error) {
      setDraftMessage(error instanceof Error ? error.message : "ส่งออก Excel ไม่สำเร็จ");
    }
  }

  async function openDraftQueue() {
    setWorkspaceView("drafts");
    setDraftQueueLoading(true);
    try {
      const drafts = await readDraftQueue<EvaluationDraft>();
      setDraftInbox(sortDrafts(drafts.map(normalizeDraft)));
    } catch {
      setDraftMessage("อ่าน Draft ที่บันทึกไว้ไม่สำเร็จ กรุณาลองเปิด Draft Queue อีกครั้ง");
    } finally {
      setDraftQueueLoading(false);
    }
  }

  function persistHistory(nextHistory: EvaluationRecord[]) {
    setEvaluationHistory(nextHistory);
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(nextHistory));
  }

  async function buildCurrentDraft(savedAt: string, savedAtMs: number): Promise<EvaluationDraft> {
    const draftId = noCaseForMonth
      ? makeNoCaseEvaluationId(agentName, selectedMonthKey)
      : makeDraftId(caseId, auditDate);
    return {
      draftId,
      activeSubmittedRecordId: activeSubmittedRecordId || "",
      editingWorkflowToken: activeEditToken || "",
      title: `${noCaseForMonth ? "No Case Monthly Result" : caseId || "Untitled Case"} - ${agentName || "No agent selected"}`,
      agentName: canonicalizeAgentName(agentName),
      auditDate,
      waitingTime,
      serviceTime,
      caseId,
      caseUrl,
      inquiry,
      caseDescription,
      processReference,
      evidenceUrl,
      // Store only stable, already-uploaded URLs. Blob preview URLs expire and
      // must never be mistaken for durable evidence saved in a Draft.
      evidenceFiles: evidenceFiles.filter(file =>
        file.uploadStatus === "uploaded" && /^https?:\/\//i.test(file.storedUrl || "")
      ).map(file => ({
        id: file.id, name: file.name, type: file.type, size: file.size,
        storedUrl: file.storedUrl,
        sourceFileNames: file.sourceFileNames,
        sourceFileCount: file.sourceFileCount,
        pageCount: file.pageCount,
      })),
      callLogs: nameCaseRecordings(await callLogsForDraft(callLogs)),
      noCaseForMonth,
      isTestCase,
      criticalError,
      evaluationStartedAt: "",
      evaluationSubmittedAt,
      evaluationStatus: "Draft",
      topicState: Object.fromEntries(topics.map((topic) => [topic.code, {
        ...topicState[topic.code],
        score: scoreOf(topic),
      }])),
      savedAt,
      savedAtMs,
    };
  }

  async function loadDraftIntoForm(draft: EvaluationDraft) {
    const normalizedDraft = normalizeDraft(draft);
    if (openingEditRef.current || submitInProgress || (activeSubmittedRecordId && activeSubmittedRecordId !== normalizedDraft.activeSubmittedRecordId)) {
      setDraftMessage("กำลังแก้ไขเคสเดิม กรุณา Submit Evaluation หรือ Cancel Edit ก่อนเปิด Draft อื่น");
      return;
    }
    let restoredCalls: EditableCallLog[];
    try {
      restoredCalls = restoreDraftCallLogs(normalizedDraft.callLogs || []);
    } catch {
      setDraftMessage("เปิดไฟล์เสียงใน Draft ไม่สำเร็จ Draft ยังอยู่ในรายการเดิม กรุณาลองอีกครั้ง");
      return;
    }
    let editToken = "";
    if (normalizedDraft.activeSubmittedRecordId && !draftOnly) {
      try { editToken = await startEditingWorkflow(normalizedDraft.activeSubmittedRecordId, normalizedDraft.agentName, normalizedDraft.caseId, getEvaluationMonthKey(normalizedDraft.auditDate), Boolean(normalizedDraft.isTestCase), normalizedDraft.editingWorkflowToken); }
      catch (error) { setDraftMessage(error instanceof Error ? error.message : "Edit status could not be verified."); return; }
    }
    setActiveEditToken(draftOnly ? normalizedDraft.editingWorkflowToken || "" : editToken);
    callRecordingUploads.current.clear();
    setAgentName(canonicalizeAgentName(normalizedDraft.agentName));
    setAuditDate(normalizedDraft.auditDate || todayInputValue());
    setWaitingTime(normalizedDraft.waitingTime || "");
    setServiceTime(normalizedDraft.serviceTime || "");
    setCaseId(normalizedDraft.caseId || "");
    setCaseUrl(normalizedDraft.caseUrl || "");
    setInquiry(normalizedDraft.inquiry || "");
    setCaseDescription(normalizedDraft.caseDescription || "");
    setProcessReference(normalizedDraft.processReference || "");
    setEvidenceUrl(normalizedDraft.evidenceUrl || "");
    setEvidenceFiles((current) => {
      current.forEach(file => {
        if (file.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(file.previewUrl);
        file.sourcePreviewUrls?.forEach(url => { if (url.startsWith("blob:")) URL.revokeObjectURL(url); });
      });
      return (normalizedDraft.evidenceFiles || []).filter(file => /^https?:\/\//i.test(file.storedUrl || "")).map(file => ({
        ...file,
        previewUrl: file.storedUrl,
        uploadStatus: "uploaded" as const,
        uploadError: "",
      }));
    });
    setCallLogs((current) => {
      current.forEach((call) => { if (call.localPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(call.localPreviewUrl); });
      return restoredCalls;
    });
    setNoCaseForMonth(Boolean(normalizedDraft.noCaseForMonth));
    setIsTestCase(isTestCaseEvaluation(normalizedDraft) && !normalizedDraft.noCaseForMonth);
    setCriticalError(Boolean(normalizedDraft.criticalError));
    setEvaluationStartedAt(normalizedDraft.evaluationStartedAt || "");
    setEvaluationSubmittedAt(normalizedDraft.evaluationSubmittedAt || "");
    setEvaluationStatus(normalizedDraft.evaluationStatus || "Draft");
    setTopicState((current) => ({ ...current, ...(normalizedDraft.topicState || {}) }));
    setDraftSavedAt(normalizedDraft.savedAt || "");
    setActiveDraftId(normalizedDraft.draftId || "");
    setActiveSubmittedRecordId(normalizedDraft.activeSubmittedRecordId || "");
    setWorkspaceView("form");
    setDraftMessage(normalizedDraft.savedAt ? `Loaded draft saved at ${normalizedDraft.savedAt}` : "Loaded saved draft");
  }

  async function deleteDraft(draftId: string) {
    try {
      const savedDrafts = await readDraftQueue<EvaluationDraft>();
      const nextDrafts = savedDrafts.filter((draft) => (draft.draftId || makeDraftId(draft.caseId, draft.auditDate)) !== draftId);
      await persistDrafts(nextDrafts);
    } catch {
      setDraftMessage("ลบ Draft ไม่สำเร็จ กรุณาลองอีกครั้ง");
      return;
    }
    if (activeDraftId === draftId) {
      setActiveDraftId("");
      setDraftSavedAt("");
    }
    setDraftMessage("Draft deleted. The current form stays open until you start another draft.");
  }

  async function cancelSubmittedEdit() {
    if (draftOnly) { setDraftMessage("การยกเลิก Edit Lock ต้องรอระบบกลางพร้อมใช้งาน"); return; }
    const editingCaseId = caseId || "current case";
    try { await cancelEvaluationEdit(activeSubmittedRecordId, activeEditToken, currentUser?.username || ""); }
    catch (error) { setDraftMessage(error instanceof Error ? error.message : "Cancel Edit failed. Please retry."); return; }
    resetEvaluationForm();
    setActiveSubmittedRecordId("");
    setSubmitPreview(null);
    setWorkspaceView("report");
    setDraftMessage(`Edit cancelled for ${editingCaseId}. No changes were saved.`);
  }

  // Saved drafts stay in IndexedDB when the evaluation form is cleared.
  // Starting a new case must not re-open or modify the previously saved draft.
  function startNewEvaluationFromDraftQueue() {
    if (activeSubmittedRecordId) {
      setDraftMessage("กำลังแก้ไขเคสที่ Submit แล้ว กรุณาใช้ Cancel Edit ก่อนเริ่มเคสใหม่");
      return;
    }
    if (evidenceFiles.some(file => file.uploadStatus !== "uploaded" || !/^https?:\/\//i.test(file.storedUrl || ""))) {
      setWorkspaceView("form");
      setDraftMessage("ยังมีไฟล์หลักฐานที่อัปโหลดไม่สำเร็จ กรุณาตรวจสอบไฟล์ในฟอร์มก่อนเริ่มเคสใหม่ เพื่อป้องกันหลักฐานสูญหาย");
      return;
    }
    const hasCurrentCase = Boolean(
      caseId.trim() || agentName.trim() || inquiry.trim() || caseDescription.trim()
    );
    if (hasCurrentCase && !window.confirm(
      "เริ่มประเมินเคสใหม่หรือไม่?\\n\\nข้อมูลในฟอร์มปัจจุบันจะถูกล้าง แต่ Draft ที่บันทึกไว้จะยังอยู่ใน Draft Queue"
    )) return;
    resetEvaluationForm();
    setWorkspaceView("form");
    setDraftMessage("พร้อมเริ่มประเมินเคสใหม่ • Draft ที่บันทึกไว้ยังอยู่ใน Draft Queue");
  }

  function validateAgentSelected(actionLabel: string) {
    if (agentName.trim()) return true;
    const message = `Please select Agent Full Name before ${actionLabel}.`;
    setDraftMessage(message);
    window.alert(`${message}\n\nกรุณาเลือก Agent Full Name ก่อนดำเนินการ`);
    return false;
  }

  function resetEvaluationForm() {
    clearEvaluateTabMemory();
    // Every fresh evaluation starts at Topic 1, including after a successful local Draft save.
    setExpandedGroups(Object.fromEntries(RUBRIC_GROUP_LABELS.map((group, index) => [group.key, index === 0])));
    callRecordingUploads.current.clear();
    setAgentName("");
    setAuditDate(todayInputValue());
    setWaitingTime("");
    setServiceTime("");
    setCaseId("");
    setCaseUrl("");
    setInquiry("");
    setCaseDescription("");
    setProcessReference("");
    setEvidenceUrl("");
    setCallLogs((current) => {
      current.forEach((item) => {
        if (item.localPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(item.localPreviewUrl);
      });
      return [];
    });
    setEvidenceFiles((current) => {
      current.forEach((file) => {
        URL.revokeObjectURL(file.previewUrl);
        file.sourcePreviewUrls?.forEach((url) => URL.revokeObjectURL(url));
      });
      return [];
    });
    setNoCaseForMonth(false);
    setIsTestCase(false);
    setCriticalError(false);
    setEvaluationStartedAt("");
    setEvaluationSubmittedAt("");
    setEvaluationStatus("Not Started");
    setDraftSavedAt("");
    setActiveDraftId("");
    setActiveSubmittedRecordId("");
    setActiveEditToken("");
    setTopicState(buildInitialTopicState(topics));
    setIssueTagDrafts({});
    setIssueTagMessages({});
    setIssueTagManaging({});
  }

  function validateAssessmentImages() {
    if (inlineImageUploadsRef.current) { setDraftMessage("กรุณารอให้วางรูปและอัปโหลดเสร็จก่อนบันทึก"); return false; }
    if (noCaseForMonth) return true;
    const imageCaseId = normalizeCaseId(caseId).toUpperCase();
    if (Object.values(topicState).some(topic => richTextImages(topic.reason).some(image => image.caseId !== imageCaseId))) {
      setDraftMessage("Case ID ไม่ตรงกับลายน้ำรูปใน Assessment Reason กรุณาลบรูปของเคสเดิมแล้ววางรูปใหม่");
      return false;
    }
    return true;
  }

  const assessmentImageBusyChanged = (busy: boolean) => {
    inlineImageUploadsRef.current = Math.max(0, inlineImageUploadsRef.current + (busy ? 1 : -1));
    setInlineImageUploads(inlineImageUploadsRef.current);
  };

  async function pasteAssessmentImage(file: File, topicCode: string) {
    // Recovery is independently verified; Drive uploads do not use Firestore.
    const imageCaseId = normalizeCaseId(caseId).toUpperCase();
    if (!imageCaseId || !agentName) throw new Error("เลือก Agent และกรอก Case ID ก่อนวางรูป");
    // Monthly locks remain mandatory for central submission. A local Draft may
    // attach evidence without fetching or modifying the unavailable monthly result.
    if (!draftOnly) {
      if (!monthlyResult.editable) throw new Error(monthlyResult.message || "กรุณารอการตรวจสอบผลประจำเดือน");
      await prepareMonthlyResultReferences([{ agentName, monthKey: selectedMonthKey }]);
    }
    const image = await uploadAppealImage(file, imageCaseId, topicCode, "qa");
    return { ...image, caseId: imageCaseId };
  }

  async function submitEvaluation() {
    if (draftOnly) { setDraftMessage("Offline Draft: กรุณาบันทึก Draft เท่านั้น"); return; }
    if (activeSubmittedRecordId && !activeEditToken) { setDraftMessage("Checking Edit Status. Please reopen the saved case before submitting."); return; }
    if (!validateAssessmentImages()) return;
    if (!validateAgentSelected("submitting the evaluation")) return;
    if (!monthlyResult.editable) { setDraftMessage(monthlyResult.message || "กรุณารอการตรวจสอบผลประจำเดือน"); return; }

    if (missingScoreTopics.length) {
      const message = `Please select score for every topic before submitting. Missing: ${missingScoreText}`;
      setDraftMessage(message);
      window.alert(message);
      return;
    }

    if (missingIssueTagTopics.length) {
      setDraftMessage(`กรุณาเลือก Tag อย่างน้อย 1 รายการใน Topic ที่คะแนนไม่เต็ม: ${missingIssueTagText}`);
      return;
    }

    const normalizedSubmitCaseId = normalizeCaseId(caseId);
    if (!noCaseForMonth && !normalizedSubmitCaseId) {
      setDraftMessage("Please enter Case ID before submitting the evaluation.");
      return;
    }
    try {
      const [stored, rawRecords] = await Promise.all([
        noCaseForMonth
          ? fetchStoredEvaluations(500, { strict: true })
          : fetchStoredEvaluationsForCases([normalizedSubmitCaseId]),
        loadRawDataReportRecords(),
      ]);
      const agentValues = buildAgentMatchValues(agentName, selectedAgentOption);

      if (noCaseForMonth) {
        const realStoredCase = stored.find(
          (record) =>
            !isNoCaseEvaluation(record) &&
            !isTestCaseEvaluation(record) &&
            getStoredEvaluationMonthKey(record) === selectedMonthKey &&
            storedEvaluationMatchesAgent(record, agentValues)
        );
        const realRawCase = rawRecords.find(
          (record) =>
            !isTestCaseEvaluation(record) &&
            getEvaluationMonthKey(record.auditDate) === selectedMonthKey &&
            agentValues.has(normalizeAgentMatchValue(record.agentName))
        );
        const existingNoCase = stored.find(
          (record) =>
            isNoCaseEvaluation(record) &&
            getStoredEvaluationMonthKey(record) === selectedMonthKey &&
            storedEvaluationMatchesAgent(record, agentValues) &&
            String(record.id || "") !== String(activeSubmittedRecordId || "")
        );

        if (realStoredCase || realRawCase) {
          const source = realStoredCase ? "QA Evaluation Form" : realRawCase?.sourceName || "RawData";
          const message = `Cannot create a No Case result because ${agentName} already has an evaluated case in ${selectedMonthKey} (${source}).`;
          setDraftMessage(message);
          window.alert(`${message}\n\nเดือนไหนที่มีเคสประเมินแล้ว จะไม่สามารถบันทึกเป็น No Case ได้`);
          return;
        }
        if (existingNoCase) {
          const message = `${agentName} already has a No Case result for ${selectedMonthKey}. Open the saved monthly result from Report if you need to edit it.`;
          setDraftMessage(message);
          window.alert(message);
          return;
        }
      }

      const duplicateSubmitted = stored.find(
        (record) =>
          !noCaseForMonth &&
          normalizeCaseId(record.caseId) === normalizedSubmitCaseId &&
          String(record.id || "") !== String(activeSubmittedRecordId || "")
      );
      const duplicateRaw = rawRecords.find(
        (record) =>
          !noCaseForMonth &&
          normalizeCaseId(record.caseId) === normalizedSubmitCaseId
      );
      if (duplicateSubmitted || duplicateRaw) {
        const source = duplicateSubmitted ? "QA Evaluation Form" : duplicateRaw?.sourceName || "RawData";
        setDraftMessage(`Case ID ${normalizedSubmitCaseId} already exists in ${source}. Open the existing submitted case from Report if you need to edit it.`);
        window.alert(`Case ID ${normalizedSubmitCaseId} already exists in ${source}.\n\nไม่สามารถ Submit ซ้ำได้ หากต้องการแก้ไขข้อมูลเดิม ให้ไปที่ Report แล้วกด Edit เคสนั้น`);
        return;
      }
    } catch (error) {
      setDraftMessage(error instanceof Error ? error.message : "Could not validate duplicate Case ID before submit.");
      return;
    }

    let savedCallLogs: StoredEvaluationCallLog[];
    if (callRecordingSaveInProgressRef.current) return;
    callRecordingSaveInProgressRef.current = true;
    try {
      if (callLogs.some((call) => call.recordingFile)) setDraftMessage("กำลังบันทึกไฟล์เสียงให้ครบทุก Call ก่อนบันทึกเคส...");
      savedCallLogs = noCaseForMonth ? [] : await callLogsForSubmit(callLogs, (call) => startCallRecordingUpload(call.id, call.recordingFile!));
    } catch (error) {
      const message = error instanceof Error ? error.message : "ยังไม่ได้บันทึกเคส กรุณาตรวจสอบไฟล์เสียง";
      setDraftMessage(message);
      window.alert(message);
      return;
    } finally {
      callRecordingSaveInProgressRef.current = false;
    }
    const now = new Date();
    const submittedAt = formatTimestamp(now);
    const noCaseRecordId = makeNoCaseEvaluationId(agentName, selectedMonthKey);
    const draftId =
      activeDraftId ||
      (noCaseForMonth ? noCaseRecordId : makeDraftId(caseId, auditDate));
    const topicSummaries = noCaseForMonth ? [] : topics.map((topic) => ({
      topic,
      score: Number(scoreOf(topic) || 0),
      reason: topicState[topic.code]?.reason || "",
      issueTags: [...new Set((topicState[topic.code]?.issueTags || []).map((tag) => String(tag || "").trim()).filter(Boolean))],
      deductions: (topicState[topic.code]?.deductions || []).map((entry) => ({
        subtopic: entry.subtopic,
        points: Number(entry.points),
      })),
      pct: topic.max ? (Number(scoreOf(topic) || 0) / topic.max) * 100 : 0,
    }));
    const submittedTopicRows: StoredEvaluationTopic[] = topicSummaries.map((item) => ({
      code: item.topic.code,
      title: item.topic.title,
      max: item.topic.max,
      score: item.score,
      comment: item.reason,
      issueTags: item.issueTags,
      deductions: item.deductions,
    }));
    const strengths = topicSummaries
      .filter((item) => item.pct >= 90)
      .slice(0, 3)
      .map((item) => `${item.topic.code} ${item.topic.title}: ${item.score}/${item.topic.max}`);
    const improvements = topicSummaries
      .filter((item) => item.pct < 80)
      .slice(0, 3)
      .map((item) => `${item.topic.code} ${item.topic.title}: ${item.score}/${item.topic.max}`);
    const historyRecord: EvaluationRecord = {
      editingWorkflowToken: activeSubmittedRecordId ? activeEditToken : undefined,
      recordId:
        activeSubmittedRecordId ||
        (noCaseForMonth ? noCaseRecordId : `${caseId || "UNTITLED"}-${now.getTime()}`),
      evaluationKey:
        activeSubmittedRecordId ||
        (noCaseForMonth ? noCaseRecordId : undefined),
      evaluationType: noCaseForMonth ? "no_case_month" : "case",
      isTestCase: isTestCase && !noCaseForMonth,
      evaluationMonthKey: selectedMonthKey,
      pdfButtonLabel: noCaseForMonth
        ? `No Case ${selectedMonthKey}`
        : `${caseId || "Untitled"} Original PDF`,
      caseId: noCaseForMonth ? "" : caseId || "Untitled Case",
      agentName: canonicalizeAgentName(agentName),
      targetUsername: selectedAgentOption?.username || "",
      targetDisplayName: canonicalizeAgentName(selectedAgentOption?.displayName || agentName),
      targetEmail: selectedAgentOption?.email || "",
      targetRole: selectedAgentOption?.role || "",
      auditDate,
      auditTimestamp: submittedAt,
      waitingTime: noCaseForMonth ? "" : waitingTime,
      serviceTime: noCaseForMonth ? "" : serviceTime,
      caseUrl: noCaseForMonth ? "" : caseUrl,
      inquiry: noCaseForMonth ? "No evaluation case available for this month" : inquiry,
      caseDescription: noCaseForMonth ? "Monthly zero-case result" : caseDescription,
      processReference: noCaseForMonth ? "" : processReference,
      evidenceUrls: noCaseForMonth
        ? []
        : evidencePreviewValue.split(/\n+/).map((item) => item.trim()).filter(Boolean),
      callLogs: nameCaseRecordings(savedCallLogs),
      finalScore: noCaseForMonth || criticalError ? 0 : finalScore,
      grade,
      criticalError: noCaseForMonth ? false : criticalError,
      qaScheme: activeRubric.code,
      rubricName: activeRubric.name,
      rubricPeriod,
      completedTopics,
      totalTopics: noCaseForMonth ? 0 : topics.length,
      strengths,
      improvements,
      topics: submittedTopicRows,
      rawDataPreview: previewColumns,
      evaluationStartedAt: submittedAt,
      submittedAt,
    };
    setSubmitPreview({ record: historyRecord, draftId });
    setDraftMessage("Review the Case Detail preview, then confirm submit to save the evaluation.");
  }

  async function confirmSubmitEvaluation() {
    if (draftOnly) { setSubmitPreview(null); setDraftMessage("Offline Draft: ยังไม่สามารถ Submit ได้"); return; }
    if (!submitPreview || submitInProgress) return;
    if (!validateAssessmentImages()) return;
    const { record, draftId } = submitPreview;
    const missingTags = record.evaluationType === "no_case_month" ? [] : record.topics.filter((topic) =>
      requiresEvaluationIssueTag(topic.score, topic.max, topic.issueTags)
    );
    if (missingTags.length) {
      setSubmitPreview(null);
      setDraftMessage(`กรุณาเลือก Tag อย่างน้อย 1 รายการใน Topic ที่คะแนนไม่เต็ม: ${missingTags.map((topic) => topic.code).join(", ")}`);
      return;
    }
    setSubmitInProgress(true);
    setDraftMessage("Submitting evaluation. Please wait...");

    try {
      if (record.evaluationType === "no_case_month") {
        const storedRecord: StoredEvaluation = {
          ...record,
          id: record.recordId,
          evaluationKey: record.evaluationKey || record.recordId,
          evaluationType: "no_case_month",
          evaluationMonthKey:
            record.evaluationMonthKey ||
            getEvaluationMonthKey(record.auditDate),
          evaluatorUsername: currentUser?.username || "",
          evaluatorName,
        };
        await upsertStoredEvaluation(storedRecord);
      } else {
        await onSubmitEvaluation?.(record);

        if (!isTestCaseEvaluation(record)) {
          const recordMonthKey =
            record.evaluationMonthKey ||
            getEvaluationMonthKey(record.auditDate);
          const recordAgentValues = buildAgentMatchValues(record.agentName);
          try {
          const storedRecords = await fetchStoredEvaluations(500);
          const supersededNoCaseRecords = storedRecords.filter(
            (item) =>
              isNoCaseEvaluation(item) &&
              getStoredEvaluationMonthKey(item) === recordMonthKey &&
              storedEvaluationMatchesAgent(item, recordAgentValues)
          );
          await Promise.all(
            supersededNoCaseRecords.map((item) =>
              deleteStoredEvaluation(item.id || item.evaluationKey)
            )
          );
          } catch (error) { console.warn("Saved evaluation retained; No Case cleanup will retry later", error); }
        }
      }

      setEvaluationStartedAt(record.evaluationStartedAt || record.submittedAt);
      setEvaluationSubmittedAt(record.submittedAt);
      setEvaluationStatus("Submitted");
      try {
        const savedDrafts = await readDraftQueue<EvaluationDraft>();
        await persistDrafts(savedDrafts.filter((draft) => (draft.draftId || makeDraftId(draft.caseId, draft.auditDate)) !== draftId));
      } catch (error) {
        console.warn("Submitted evaluation saved, but its local draft could not be removed", error);
      }
      setActiveDraftId("");
      setDraftSavedAt("");

      const compactHistoryRecord: EvaluationRecord = {
        ...record,
        evidenceUrls: compactEvidenceForStorage(record.evidenceUrls),
        rawDataPreview: {
          ...record.rawDataPreview,
          "Case Image URL": compactEvidenceForStorage(record.evidenceUrls).join("\n") || "-",
        },
      };
      try {
        persistHistory([compactHistoryRecord, ...evaluationHistory.filter((item) => item.recordId !== record.recordId)]);
      } catch (error) {
        console.warn("Evaluation history save skipped", error);
      }

      setActiveSubmittedRecordId("");
      setSubmitPreview(null);
      resetEvaluationForm();
      // Start each newly submitted evaluation at the first rubric group.
      setExpandedGroups(Object.fromEntries(RUBRIC_GROUP_LABELS.map((group, index) => [group.key, index === 0])));
      setWorkspaceView("form");
      setDraftMessage(
        record.evaluationType === "no_case_month"
          ? `No Case monthly result saved for ${record.agentName} (${record.evaluationMonthKey}). Score 0 and Grade ${record.grade}.`
          : isTestCaseEvaluation(record)
            ? `Test Case ${record.caseId} saved. เปิด Case Detail ได้ตามสิทธิ์เดิม และไม่นับใน Dashboard หรือผลประเมินจริง`
            : `Evaluation submitted at ${record.submittedAt}. Result task was sent to ${record.targetDisplayName || record.agentName || "the selected agent"}.`
      );
      window.dispatchEvent(
        new CustomEvent("qa-dashboard:data-refresh", {
          detail: {
            evaluationType: record.evaluationType || "case",
            isTestCase: isTestCaseEvaluation(record),
            evaluationMonthKey: record.evaluationMonthKey,
          },
        })
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Submit failed. Please try again.";
      console.error("Confirm submit failed", error);
      if (/quota[ -]?exceeded|resource[ -]?exhausted/i.test(message)) {
        try {
          // IndexedDB drafts do not consume Firestore Reads/Writes. Keep Edit Case
          // record IDs so reopening this draft updates, rather than duplicates.
          const now = new Date();
          const savedAt = formatTimestamp(now);
          const draft = await buildCurrentDraft(savedAt, now.getTime());
          const savedDrafts = await readDraftQueue<EvaluationDraft>();
          await persistDrafts([draft, ...savedDrafts.filter((item) =>
            (item.draftId || makeDraftId(item.caseId, item.auditDate)) !== draft.draftId
          )]);
          setActiveDraftId(draft.draftId || "");
          setDraftSavedAt(savedAt);
          const notice = `Firestore quota exceeded. Central save was not completed. Draft saved locally at ${savedAt}. Keep this browser's Draft Queue until the central save succeeds.`;
          setDraftMessage(notice);
          window.alert(notice);
        } catch (draftError) {
          console.error("Local backup draft failed", draftError);
          const notice = "Firestore quota exceeded and the local Draft could not be saved. Keep this tab open and copy your assessment before leaving.";
          setDraftMessage(notice);
          window.alert(notice);
        }
      } else {
        setDraftMessage(message);
        window.alert(message);
      }
    } finally {
      setSubmitInProgress(false);
    }
  }

  async function saveDraft() {
    if (draftQueueLoading) return;
    if (!validateAssessmentImages()) return;
    if (!validateAgentSelected("saving draft")) return;

    if (missingScoreTopics.length) {
      const message = `Please select score for every topic before saving draft. Missing: ${missingScoreText}`;
      setDraftMessage(message);
      window.alert(message);
      return;
    }

    const now = new Date();
    const savedAt = formatTimestamp(now);
    const savedAtMs = now.getTime();
    let draft: EvaluationDraft;
    try {
      draft = await buildCurrentDraft(savedAt, savedAtMs);
      const savedDrafts = await readDraftQueue<EvaluationDraft>();
      const nextDrafts = [draft, ...savedDrafts.filter((item) => (item.draftId || makeDraftId(item.caseId, item.auditDate)) !== draft.draftId)];
      await persistDrafts(nextDrafts);
    } catch {
      setDraftMessage("บันทึก Draft ไม่สำเร็จ กรุณาตรวจสอบพื้นที่เก็บข้อมูลในเบราว์เซอร์ก่อนออกจากหน้านี้");
      return;
    }
    const pendingVoiceCount = draft.callLogs?.filter((call) => call.pendingRecording).length || 0;
    const pendingEvidenceCount = evidenceFiles.length - (draft.evidenceFiles?.length || 0);
    const confirmation = `Draft saved for ${draft.caseId || "Untitled Case"} at ${savedAt}${pendingVoiceCount ? ` • เก็บไฟล์เสียง ${pendingVoiceCount} ไฟล์ไว้ใน Draft แล้ว ยังไม่ได้อัปโหลดเข้าระบบกลาง` : ""}`;
    if (activeSubmittedRecordId || pendingEvidenceCount > 0) {
      // Submitted edits need an explicit cancel. Pending local evidence has no
      // stable cloud URL, so never silently discard its browser-only preview.
      setActiveDraftId(draft.draftId || "");
      setEvaluationStartedAt(draft.evaluationStartedAt);
      setEvaluationStatus("Draft");
      setDraftSavedAt(savedAt);
      setDraftMessage(pendingEvidenceCount > 0
        ? `${confirmation} • มีไฟล์แนบ ${pendingEvidenceCount} ไฟล์ที่ยังไม่อัปโหลดสำเร็จ ระบบคงฟอร์มไว้เพื่อป้องกันไฟล์สูญหาย กรุณาอัปโหลดใหม่ให้สำเร็จก่อนเริ่มเคสใหม่`
        : confirmation);
      setWorkspaceView(pendingEvidenceCount > 0 ? "form" : "drafts");
      return;
    }
    // Save first, then clear only the in-memory form, never the Draft Queue.
    // This lets QA start the next case without reopening the saved case.
    resetEvaluationForm();
    setWorkspaceView("form");
    setDraftMessage(`${confirmation} • พร้อมเริ่มเคสใหม่ (เปิดเคสเดิมได้จาก Draft Queue)`);
  }

  async function copyStickyNote() {
    const text = richTextToPlainText(stickyNote);
    if (!text) {
      setStickyNoteMessage("ยังไม่มีข้อความให้คัดลอก");
      return;
    }

    try {
      await navigator.clipboard.writeText(text);
      setStickyNoteMessage("คัดลอกข้อความแล้ว");
    } catch (error) {
      console.warn("Sticky note copy failed", error);
      setStickyNoteMessage("คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้ว Copy เอง");
    }
  }

  async function saveStickyNoteNow() {
    cacheStickyNotes(stickyNoteOwner, stickyNotes);
    setStickyNoteMessage("กำลังบันทึก...");
    const backedUp = draftOnly ? false : await saveStoredStickyNotes(stickyNoteOwner, stickyNotes);
    setStickyNoteMessage(backedUp ? "บันทึกแล้ว ข้อความจะกลับมาเมื่อเข้าใช้งานครั้งถัดไป" : "บันทึกไว้ในเครื่องแล้ว");
  }

  function updateStickyNotes(next: StickyNoteTabs) {
    stickyNoteDirtyRef.current = true;
    cacheStickyNotes(stickyNoteOwner, next);
    setStickyNotes(next);
    setStickyNoteMessage("กำลังบันทึกอัตโนมัติ...");
  }

  function addStickyNoteTab() {
    const nextNumber = stickyNotes.nextNoteNumber;
    const id = `note-${nextNumber}`;
    setStickyNoteTabToClose(null);
    updateStickyNotes({
      notes: [...stickyNotes.notes, {id, content: ""}],
      activeNoteId: id,
      nextNoteNumber: nextNumber + 1,
    });
    setStickyNoteMessage(`สร้าง Note ${nextNumber} แล้ว`);
  }

  function selectStickyNoteTab(id: string) {
    setStickyNoteTabToClose(null);
    if (id === stickyNotes.activeNoteId) return;
    updateStickyNotes({...stickyNotes, activeNoteId: id});
    setStickyNoteMessage("");
  }

  function confirmCloseStickyNoteTab() {
    if (!stickyNoteTabToClose) return;
    const removedIndex = stickyNotes.notes.findIndex(note => note.id === stickyNoteTabToClose);
    if (removedIndex < 0) { setStickyNoteTabToClose(null); return; }
    const noteNumber = stickyNoteTabToClose.replace("note-", "");
    const remaining = stickyNotes.notes.filter(note => note.id !== stickyNoteTabToClose);
    // The Sticky Note popup always has an editor, even if the final tab closes.
    const notes = remaining.length ? remaining : [{id: "note-1", content: ""}];
    const activeNoteId = stickyNotes.activeNoteId === stickyNoteTabToClose
      ? (remaining[Math.min(removedIndex, remaining.length - 1)]?.id || "note-1")
      : stickyNotes.activeNoteId;
    setStickyNoteTabToClose(null);
    updateStickyNotes({...stickyNotes, notes, activeNoteId});
    setStickyNoteMessage(`ปิด Note ${noteNumber} แล้ว`);
  }

  function clearStickyNote() {
    const next: StickyNoteTabs = {
      ...stickyNotes,
      notes: stickyNotes.notes.map(note =>
        note.id === stickyNotes.activeNoteId ? {...note, content: ""} : note
      ),
    };
    updateStickyNotes(next);
    setStickyNoteMessage("ล้างข้อความเฉพาะ Note นี้แล้ว");
  }

  function updateWaitingTime(value: string) {
    setWaitingTime(normalizeTimeTyping(value));
  }

  function updateServiceTime(value: string) {
    setServiceTime(normalizeTimeTyping(value));
  }

  function updateTopic(code: string, patch: Partial<TopicState>) {
    setTopicState((current) => ({
      ...current,
      [code]: {
        ...current[code],
        ...patch,
      },
    }));
  }

  function toggleIssueTag(code: string, tagName: string) {
    const normalized = normalizeEvaluationIssueTagName(tagName);
    setTopicState((current) => {
      const selected = current[code]?.issueTags || [];
      const exists = selected.some((tag) => normalizeEvaluationIssueTagName(tag) === normalized);
      return {
        ...current,
        [code]: {
          ...current[code],
          issueTags: exists
            ? selected.filter((tag) => normalizeEvaluationIssueTagName(tag) !== normalized)
            : [...selected, tagName],
        },
      };
    });
  }

  async function changeIssueTagAvailability(topic: RubricTopic, tag: EvaluationIssueTag, active: boolean) {
    if (draftOnly) { setIssueTagMessages(current => ({...current, [topic.code]: "ยังแก้ไข Tag กลางไม่ได้ในโหมด Offline Draft"})); return; }
    if (issueTagChanging[tag.id]) return;
    const key = `${activeRubric.code}:${topic.code}`;
    setIssueTagChanging((current) => ({ ...current, [tag.id]: true }));
    setIssueTagMessages((current) => ({ ...current, [key]: "" }));
    try {
      const changed = await setEvaluationIssueTagActive(tag, active);
      setIssueTagCatalog((current) => [...current.filter((item) => item.normalizedName !== changed.normalizedName), changed]);
      if (!active) {
        setTopicState((current) => ({
          ...current,
          [topic.code]: {
            ...current[topic.code],
            issueTags: (current[topic.code]?.issueTags || []).filter((name) => normalizeEvaluationIssueTagName(name) !== tag.normalizedName),
          },
        }));
      }
      setIssueTagMessages((current) => ({
        ...current,
        [key]: active ? `คืน Tag “${tag.name}” แล้ว เลือกใช้ซ้ำได้` : `ลบ Tag “${tag.name}” ออกจากรายการแล้ว`,
      }));
    } catch (error) {
      setIssueTagMessages((current) => ({ ...current, [key]: error instanceof Error ? error.message : "ไม่สามารถจัดการ Tag ได้" }));
    } finally {
      setIssueTagChanging((current) => ({ ...current, [tag.id]: false }));
    }
  }

  async function addIssueTag(topic: RubricTopic) {
    if (draftOnly) { setIssueTagMessages(current => ({...current, [topic.code]: "ยังเพิ่ม Tag กลางไม่ได้ในโหมด Offline Draft"})); return; }
    const key = `${activeRubric.code}:${topic.code}`;
    if (issueTagSaving[key]) return;
    const tagName = String(issueTagDrafts[key] || "").trim().replace(/\s+/g, " ");
    if (!tagName) {
      setIssueTagMessages((current) => ({ ...current, [key]: "กรุณาระบุชื่อ Tag" }));
      return;
    }

    const normalized = normalizeEvaluationIssueTagName(tagName);
    const duplicate = issueTagCatalog.find((tag) => tag.normalizedName === normalized);
    if (duplicate) {
      // Existing tags belong to a QA topic, not a specific monthly rubric version.
      const sameTopic = duplicate.topicCode === topic.code;
      if (sameTopic) {
        if (!duplicate.active) {
          setIssueTagMessages((current) => ({ ...current, [key]: `Tag “${duplicate.name}” ถูกลบจากคลังแล้ว เปิด “จัดการ Tag” แล้วกด “คืน Tag” เพื่อใช้ชื่อเดิม` }));
          return;
        }
        setTopicState((current) => {
          const selected = current[topic.code]?.issueTags || [];
          const alreadySelected = selected.some((tag) => normalizeEvaluationIssueTagName(tag) === normalized);
          return {
            ...current,
            [topic.code]: {
              ...current[topic.code],
              issueTags: alreadySelected ? selected : [...selected, duplicate.name],
            },
          };
        });
        setIssueTagMessages((current) => ({ ...current, [key]: `Tag “${duplicate.name}” มีอยู่แล้ว เลือก Tag เดิมให้แล้ว` }));
        setIssueTagDrafts((current) => ({ ...current, [key]: "" }));
      } else {
        setIssueTagMessages((current) => ({
          ...current,
          [key]: `Tag “${duplicate.name}” มีอยู่แล้วใน Topic ${duplicate.topicCode}${duplicate.topicTitle ? ` — ${duplicate.topicTitle}` : ""}`,
        }));
      }
      return;
    }

    setIssueTagSaving((current) => ({ ...current, [key]: true }));
    setIssueTagMessages((current) => ({ ...current, [key]: "" }));
    try {
      const created = await createEvaluationIssueTag({
        name: tagName,
        rubricCode: activeRubric.code,
        topicCode: topic.code,
        topicTitle: topic.title,
        createdBy: currentUser?.username || currentUser?.displayName || "",
      });
      setIssueTagCatalog((current) => [...current.filter((tag) => tag.normalizedName !== created.normalizedName), created]);
      setTopicState((current) => ({
        ...current,
        [topic.code]: {
          ...current[topic.code],
          issueTags: [...(current[topic.code]?.issueTags || []).filter((name) => normalizeEvaluationIssueTagName(name) !== created.normalizedName), created.name],
        },
      }));
      setIssueTagDrafts((current) => ({ ...current, [key]: "" }));
      setIssueTagMessages((current) => ({
        ...current,
        [key]: `เพิ่ม Tag “${created.name}” แล้ว`,
      }));
    } catch (error) {
      setIssueTagMessages((current) => ({
        ...current,
        [key]: error instanceof Error ? error.message : "ไม่สามารถเพิ่ม Tag ได้",
      }));
    } finally {
      setIssueTagSaving((current) => ({ ...current, [key]: false }));
    }
  }

  function addCallLog() {
    setCallLogs((current) => [
      ...current,
      {
        id: callLogId(),
        phoneNumber: "",
        direction: "Outbound",
        callDate: auditDate || todayInputValue(),
        callTime: "",
        duration: "",
        note: "",
        recordingUrl: "",
        recordingName: "",
        recordingType: "",
        uploadStatus: "idle",
      },
    ]);
  }

  function updateCallLog(id: string, patch: Partial<EditableCallLog>) {
    setCallLogs((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function removeCallLog(id: string) {
    callRecordingUploads.current.delete(id);
    setCallLogs((current) => {
      const target = current.find((item) => item.id === id);
      if (target?.localPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(target.localPreviewUrl);
      return current.filter((item) => item.id !== id);
    });
  }

  function updateRecordingUpload(id: string, file: File, patch: Partial<EditableCallLog>) {
    setCallLogs((current) => current.map((item) => item.id === id && item.recordingFile === file ? { ...item, ...patch } : item));
  }

  function nameCaseRecordings<T extends { recordingName?: string }>(calls: T[]): T[] {
    return namedRecordingCalls({ caseId, auditDate, agentName: canonicalizeAgentName(agentName), inquiry, rawDataPreview: previewColumns }, calls);
  }

  function startCallRecordingUpload(id: string, file: File, snapshot: EditableCallLog[] = callLogs): Promise<string> {
    const existing = callRecordingUploads.current.get(id);
    if (existing?.file === file) return existing.promise;
    updateRecordingUpload(id, file, { uploadStatus: "uploading", uploadError: "", uploadProgress: 0 });
    const uploadCalls = snapshot.map(call => call.id === id ? { ...call, recordingFile: file, recordingName: file.name, recordingType: file.type || call.recordingType } : call);
    const uploadName = nameCaseRecordings(uploadCalls).find(call => call.id === id)?.recordingName || file.name;
    const uploadFile = new File([file], uploadName, { type: file.type, lastModified: file.lastModified });
    const promise = (async () => {
      try {
        let recordingUrl: string;
        try {
          if (draftOnly) throw new Error("Firestore unavailable: use existing independent Drive fallback");
          recordingUrl = await uploadCallRecordingFile(uploadFile, caseId || "draft-case", (uploadProgress) => updateRecordingUpload(id, file, { uploadProgress }));
        } catch (primaryError) {
          updateRecordingUpload(id, file, { uploadProgress: 0, uploadError: "กำลังลองอัปโหลดไฟล์เสียงผ่านช่องทางสำรอง..." });
          try {
            const driveLink = await uploadEvidenceFileToDrive(uploadFile, caseId || "draft-case");
            recordingUrl = googleDrivePlaybackUrl(driveLink, uploadName);
            if (!recordingUrl) throw new Error("อัปโหลดสำรองแล้วแต่ยังไม่ได้รับลิงก์ไฟล์เสียง");
          } catch (fallbackError) {
            const primaryMessage = primaryError instanceof Error ? primaryError.message : "ไม่ทราบสาเหตุ";
            const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : "ไม่ทราบสาเหตุ";
            throw new Error(`อัปโหลดเสียงไม่สำเร็จ • ช่องทางหลัก: ${primaryMessage} • ช่องทางสำรอง: ${fallbackMessage}`);
          }
        }
        if (callRecordingUploads.current.get(id)?.file !== file) throw new Error("รายการไฟล์เสียงถูกเปลี่ยน กรุณาตรวจสอบแล้ว Submit อีกครั้ง");
        updateRecordingUpload(id, file, { recordingUrl, recordingName: uploadName, recordingFile: undefined, uploadStatus: "uploaded", uploadError: "", uploadProgress: 100 });
        return recordingUrl;
      } catch (error) {
        updateRecordingUpload(id, file, { uploadStatus: "failed", uploadProgress: 0, uploadError: error instanceof Error ? error.message : "อัปโหลดไฟล์เสียงไม่สำเร็จ" });
        throw error;
      } finally {
        if (callRecordingUploads.current.get(id)?.file === file) callRecordingUploads.current.delete(id);
      }
    })();
    callRecordingUploads.current.set(id, { file, promise });
    return promise;
  }

  async function handleNewCallRecordingFiles(files: FileList | null) {
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;

    const stagedCalls = [...callLogs];
    for (const file of selectedFiles) {
      const id = callLogId();
      const validAudio = file.type.startsWith("audio/") || /\.(wav|mp3|m4a|aac)$/i.test(file.name);

      if (!validAudio) {
        setCallLogs((current) => [
          ...current,
          {
            id,
            phoneNumber: "",
            direction: "Outbound",
            callDate: auditDate || todayInputValue(),
            callTime: "",
            duration: "",
            note: "",
            recordingUrl: "",
            recordingName: file.name,
            recordingType: file.type || "",
            uploadStatus: "failed",
            uploadError: "รองรับไฟล์ WAV, MP3, M4A และ AAC",
            uploadProgress: 0,
          },
        ]);
        continue;
      }

      const parsed = parseCallRecordingFileName(file.name);
      let playbackFile = file;
      let convertedDuration = "";
      try {
        const prepared = await prepareVoiceRecordingForBrowser(file);
        playbackFile = prepared.file;
        if (prepared.durationSeconds) convertedDuration = formatCallDuration(prepared.durationSeconds);
      } catch (error) {
        console.warn("Prepare Voice Recording for browser playback failed", error);
      }

      const duration = convertedDuration || await readAudioDuration(playbackFile);
      const localPreviewUrl = URL.createObjectURL(playbackFile);

      const newCall: EditableCallLog = {
          id,
          phoneNumber: parsed.phoneNumber || "",
          direction: parsed.direction || "Outbound",
          callDate: parsed.callDate || auditDate || todayInputValue(),
          callTime: parsed.callTime || "",
          duration,
          note: "",
          recordingUrl: "",
          recordingName: file.name,
          recordingType: file.type || playbackFile.type || "audio/wav",
          localPreviewUrl,
          // Keep the compact original GSM WAV for upload; the expanded PCM
          // version is needed only for local browser playback.
          recordingFile: file,
          uploadStatus: "uploading",
          uploadError: "",
          uploadProgress: 0,
          playbackError: "",
      };
      stagedCalls.push(newCall);
      setCallLogs((current) => [...current, newCall]);

      void startCallRecordingUpload(id, file, stagedCalls).catch(() => {});
    }
  }

  async function handleCallRecordingFile(id: string, file: File | null) {
    if (!file) return;
    const validAudio = file.type.startsWith("audio/") || /\.(wav|mp3|m4a|aac)$/i.test(file.name);
    if (!validAudio) {
      updateCallLog(id, { uploadStatus: "failed", uploadError: "รองรับไฟล์ WAV, MP3, M4A และ AAC" });
      return;
    }

    const parsed = parseCallRecordingFileName(file.name);
    let playbackFile = file;
    let convertedDuration = "";
    try {
      const prepared = await prepareVoiceRecordingForBrowser(file);
      playbackFile = prepared.file;
      if (prepared.durationSeconds) convertedDuration = formatCallDuration(prepared.durationSeconds);
    } catch (error) {
      console.warn("Prepare replacement Voice Recording for browser playback failed", error);
    }

    const duration = convertedDuration || await readAudioDuration(playbackFile);
    const localPreviewUrl = URL.createObjectURL(playbackFile);
    setCallLogs((current) => current.map((item) => {
      if (item.id !== id) return item;
      if (item.localPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(item.localPreviewUrl);
      return {
        ...item,
        phoneNumber: parsed.phoneNumber || item.phoneNumber,
        direction: parsed.direction || item.direction,
        callDate: parsed.callDate || item.callDate || auditDate,
        callTime: parsed.callTime || item.callTime,
        duration: duration || item.duration,
        recordingName: file.name,
        recordingType: file.type || playbackFile.type || "audio/wav",
        localPreviewUrl,
        recordingFile: file,
        recordingUrl: "",
        uploadStatus: "uploading",
        uploadError: "",
        uploadProgress: 0,
        playbackError: "",
      };
    }));

    await startCallRecordingUpload(id, file).catch(() => {});
  }

  async function repairCallRecordingPlayback(id: string) {
    const call = callLogs.find((item) => item.id === id);
    if (!call || call.playbackRepairing) return;
    const sourceUrl = call.localPreviewUrl || call.recordingUrl || "";
    if (!sourceUrl) return;

    updateCallLog(id, { playbackRepairing: true, playbackError: "" });
    try {
      const response = await fetch(sourceUrl);
      if (!response.ok) throw new Error("โหลดไฟล์เสียงเดิมไม่สำเร็จ");
      const blob = await response.blob();
      const sourceFile = new File(
        [blob],
        call.recordingName || "voice-recording.wav",
        { type: call.recordingType || blob.type || "audio/wav" }
      );
      const prepared = await prepareVoiceRecordingForBrowser(sourceFile);
      if (!prepared.converted) throw new Error("รูปแบบเสียงนี้ยังไม่รองรับการแปลงอัตโนมัติ");

      const playbackFile = prepared.file;
      const localPreviewUrl = URL.createObjectURL(playbackFile);
      const duration = prepared.durationSeconds
        ? formatCallDuration(prepared.durationSeconds)
        : await readAudioDuration(playbackFile);
      const uploadSource = call.recordingFile || playbackFile;

      updateCallLog(id, {
        localPreviewUrl,
        ...(call.recordingUrl ? {} : { recordingFile: uploadSource, recordingUrl: "" }),
        duration: duration || call.duration,
        recordingType: playbackFile.type || "audio/wav",
        playbackRepairing: false,
        playbackError: "",
        uploadStatus: call.recordingUrl ? "uploaded" : "uploading",
        uploadProgress: call.recordingUrl ? 100 : 0,
      });

      // Existing saved GSM recordings only need a playable local copy.
      // Uploading expanded PCM again would inflate the attachment and can fail.
      if (!call.recordingUrl) await startCallRecordingUpload(id, uploadSource).catch(() => {});
    } catch (error) {
      updateCallLog(id, {
        playbackRepairing: false,
        playbackError: error instanceof Error ? error.message : "ซ่อมการเล่นไฟล์เสียงไม่สำเร็จ",
      });
    }
  }

  async function handleEvidenceFiles(files: FileList | null) {
    if (!files?.length) return;

    const acceptedFiles = Array.from(files).filter((file) => file.type.startsWith("image/") || file.type === "application/pdf");
    if (!acceptedFiles.length) {
      setEvidenceUploadMessage("รองรับเฉพาะไฟล์ JPG, PNG, WEBP และ PDF");
      return;
    }

    const pdfFiles = acceptedFiles.filter((file) => file.type === "application/pdf");
    const imageFiles = acceptedFiles.filter((file) => file.type.startsWith("image/"));
    if (pdfFiles.length && acceptedFiles.length > 1) {
      setEvidenceUploadMessage("ตอนนี้ระบบรวม PDF เดิมกับไฟล์อื่นเป็น PDF เดียวไม่ได้ กรุณาแนบรูปหลายไฟล์ หรือแนบ PDF เดี่ยว 1 ไฟล์");
      return;
    }

    setEvidenceUploadMessage("กำลังรวมไฟล์แนบเป็น PDF เดียว...");

    let pdfFile: File;
    try {
      pdfFile = await buildImageEvidencePdf(sourceFiles, caseId || "draft-case");
    } catch (error) {
      setEvidenceUploadMessage(error instanceof Error ? error.message : "รวมไฟล์เป็น PDF ไม่สำเร็จ");
      return;
    }

    const previewUrl = URL.createObjectURL(pdfFile);
    const combinedFile: EvidenceFile = {
      id: `${pdfFile.name}-${pdfFile.size}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: pdfFile.name,
      type: "application/pdf",
      size: pdfFile.size,
      previewUrl,
      storedUrl: previewUrl,
      uploadStatus: "pending",
      uploadError: "",
    };

    setEvidenceFiles((current) => {
      current.forEach((file) => URL.revokeObjectURL(file.previewUrl));
      return [combinedFile];
    });
    setEvidenceUploadMessage("กำลังอัปโหลด PDF หลายหน้าเข้า Google Drive...");

    try {
      const url = await uploadEvidenceFileToDrive(pdfFile, caseId || "draft-case");
      setEvidenceFiles((current) =>
        current.map((file) =>
          file.id === combinedFile.id ? { ...file, storedUrl: url, uploadStatus: "uploaded", uploadError: "" } : file
        )
      );
      setEvidenceUploadMessage(`อัปโหลดสำเร็จ: รวม ${acceptedFiles.length} ไฟล์เป็น PDF ลิงก์เดียวแล้ว`);
    } catch (error) {
      setEvidenceFiles((current) =>
        current.map((file) =>
          file.id === combinedFile.id
            ? {
                ...file,
                uploadStatus: "failed",
                uploadError: error instanceof Error ? error.message : "Upload failed",
              }
            : file
        )
      );
      setEvidenceUploadMessage("อัปโหลด PDF เข้า Google Drive ไม่สำเร็จ กรุณาตรวจสอบ Apps Script หรือสิทธิ์โฟลเดอร์");
    }
  }

  function buildRowDataRows(records: EvaluationRecord[]): RawDataExportRow[] {
    const allTopicCodes = Array.from(
      new Set(records.flatMap((record) => record.topics.map((topic) => topic.code)))
    ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    return records.map((record) => {
      const row: RawDataExportRow = {
        Timestamp: parseDateTimeValue(record.submittedAt) || record.submittedAt,
        "Agent Name": record.agentName,
        "Audit Date": record.auditDate ? new Date(`${record.auditDate}T00:00:00`) : "",
        "Waiting Time": parseTimeValue(record.waitingTime) || record.waitingTime || "",
        "Service Time": parseTimeValue(record.serviceTime) || record.serviceTime || "",
        "Case ID": record.caseId,
        "Case URL": record.caseUrl || "",
        "Customer Inquiry": record.inquiry || "",
        "Case Description": richTextToPlainText(record.caseDescription),
        "Process Reference": richTextToPlainText(record.processReference),
        "Case Image URL": record.evidenceUrls.join("\n"),
        "Call Log": callLogSummary(record.callLogs || []),
        "QA Scheme": record.qaScheme,
        "Rubric Version": record.rubricName,
        "Rubric Active Period": record.rubricPeriod,
        "Evaluator Name": String(record.rawDataPreview?.["Evaluator Name"] || evaluatorName),
        "Evaluation Started At": parseDateTimeValue(record.evaluationStartedAt) || record.evaluationStartedAt,
        "Evaluation Submitted At": parseDateTimeValue(record.submittedAt) || record.submittedAt,
        "Evaluation Status": "Submitted",
        "Test Case": isTestCaseEvaluation(record) ? "YES" : "NO",
        "Final Score": record.finalScore,
        "Grade": record.grade,
        "Critical Error": record.criticalError ? "YES" : "NO",
        "RawData File": "QA Evaluation Form",
      };

      allTopicCodes.forEach((code) => {
        const topic = record.topics.find((item) => item.code === code);
        row[`${code} Score`] = topic?.score ?? "";
        row[`${code} Comment`] = richTextToPlainText(topic?.comment ?? "");
        row[`${code} Tags`] = (topic?.issueTags || []).join(" | ");
      });

      return row;
    });
  }

  function filterRecordsByReportDate(records: EvaluationRecord[]) {
    const fromMs = reportDateFrom ? new Date(`${reportDateFrom}T00:00:00`).getTime() : Number.NEGATIVE_INFINITY;
    const toMs = reportDateTo ? new Date(`${reportDateTo}T23:59:59`).getTime() : Number.POSITIVE_INFINITY;
    return records.filter((record) => {
      const dateMs = record.auditDate ? new Date(`${record.auditDate}T00:00:00`).getTime() : Number.NaN;
      if (Number.isNaN(dateMs)) return false;
      return dateMs >= fromMs && dateMs <= toMs;
    });
  }

  function filterRawRecordsByReportDate(records: RawReportRecord[]) {
    const fromMs = reportDateFrom ? new Date(`${reportDateFrom}T00:00:00`).getTime() : Number.NEGATIVE_INFINITY;
    const toMs = reportDateTo ? new Date(`${reportDateTo}T23:59:59`).getTime() : Number.POSITIVE_INFINITY;
    return records.filter((record) => {
      if (Number.isNaN(record.auditDateMs)) return false;
      return record.auditDateMs >= fromMs && record.auditDateMs <= toMs;
    });
  }

  function normalizeCaseId(value: unknown) {
    return String(value ?? "").trim().toUpperCase();
  }

  function matchesReportSearch(record: Pick<EvaluationRecord, "caseId" | "agentName" | "targetDisplayName" | "auditDate" | "grade">) {
    const keyword = reportSearch.trim().toLowerCase();
    if (!keyword) return true;
    return [
      record.caseId,
      record.agentName,
      record.targetDisplayName,
      record.auditDate ? formatThaiDate(record.auditDate) : "",
      record.grade,
    ].some((value) => String(value || "").toLowerCase().includes(keyword));
  }

  function matchesRawReportSearch(record: RawReportRecord) {
    const keyword = reportSearch.trim().toLowerCase();
    if (!keyword) return true;
    return [
      record.caseId,
      record.agentName,
      record.auditDate ? formatThaiDate(record.auditDate) : "",
      record.grade,
      record.sourceName,
    ].some((value) => String(value || "").toLowerCase().includes(keyword));
  }

  function storedRecordToEvaluationRecord(item: Awaited<ReturnType<typeof fetchStoredEvaluations>>[number]): EvaluationRecord {
    return {
      ...item,
      recordId: item.id,
      evaluationKey: item.evaluationKey,
      pdfButtonLabel: isNoCaseEvaluation(item)
        ? `No Case ${getStoredEvaluationMonthKey(item)}`
        : `${item.caseId || "Untitled"} Original PDF`,
      rawDataPreview: item.rawDataPreview || {},
      targetEmail: item.targetEmail,
    };
  }

  async function loadSubmittedRecords() {
    if (draftOnly) return;
    setSubmittedRecordsLoading(true);
    try {
      const [stored, rawRecords] = await Promise.all([
        fetchStoredEvaluations(500),
        loadRawDataReportRecords(),
      ]);
      setSubmittedRecords(stored.map(storedRecordToEvaluationRecord));
      setRawReportRecords(rawRecords);
      setReportMessage(`Loaded ${stored.length} submitted evaluation record(s) and ${rawRecords.length} RawData row(s).`);
    } catch (error) {
      setReportMessage(error instanceof Error ? error.message : "Submitted evaluations could not be loaded.");
    } finally {
      setSubmittedRecordsLoading(false);
    }
  }

  async function startEditingWorkflow(id: string, name: string, editingCaseId: string, month: string, test: boolean, token?: string) {
    if (draftOnly) throw new Error("Offline Draft: ไม่สามารถเปิด Edit Lock กลาง");
    if (openingEditRef.current || submitInProgress || (activeSubmittedRecordId && activeSubmittedRecordId !== id)) {
      throw new Error("กำลังแก้ไขเคสเดิม กรุณา Submit Evaluation หรือ Cancel Edit ก่อนเปิดเคสอื่น");
    }
    openingEditRef.current = true;
    try {
      const option = availableAgentOptions.find(item => canonicalizeAgentName(item.agentName || item.displayName) === canonicalizeAgentName(name));
      return await beginEvaluationEdit({ evaluationId: id, caseId: editingCaseId, username: option?.username || name, displayName: canonicalizeAgentName(name), monthKey: month, evaluatorUsername: currentUser?.username || "", evaluatorName, isTestCase: test, editToken: token });
    } finally {
      openingEditRef.current = false;
    }
  }

  async function inspectEditLocks() {
    if (draftOnly) { setEditLockMessage("ยังไม่สามารถตรวจสอบ Edit Lock ในโหมด Offline Draft"); return; }
    if (currentUser?.role !== "Quality Assurance" || !currentUser.username || editLockBusy) return;
    setEditLockBusy(true);
    setEditLockMessage("");
    setEditLockRows([]);
    try {
      const snapshot = await fetchEvaluationActivity();
      const owned = snapshot.records.filter(row => row.mode === "edit" && row.persistent && row.editToken && row.evaluationId &&
        row.evaluatorUsername.toLowerCase() === currentUser.username.toLowerCase());
      setEditLockRows(owned);
      setEditLockMessage(owned.length ? `พบ ${owned.length} Edit Lock ของบัญชีนี้ ตรวจสอบ Case ID ก่อนยกเลิก` : "ไม่พบ Edit Lock ค้างของบัญชีนี้");
    } catch (error) {
      setEditLockMessage(error instanceof Error ? error.message : "ตรวจสอบ Edit Lock ไม่สำเร็จ กรุณาลองอีกครั้ง");
    } finally {
      setEditLockBusy(false);
    }
  }

  async function releaseOwnEditLock(row: EvaluationActivity) {
    if (draftOnly) return;
    if (currentUser?.role !== "Quality Assurance" || !currentUser.username || editLockBusy || openingEditRef.current || submitInProgress ||
      row.evaluationId === activeSubmittedRecordId || row.evaluatorUsername.toLowerCase() !== currentUser.username.toLowerCase()) return;
    if (!window.confirm(`ยืนยันว่าไม่ได้แก้ไขเคส ${row.caseId || row.evaluationId} อยู่ในหน้าหรืออุปกรณ์อื่น?\nการยกเลิก Lock จะไม่เปลี่ยนคะแนนที่บันทึกแล้ว แต่ Draft แก้ไขเดิมอาจใช้ Submit ต่อไม่ได้`)) return;
    setEditLockBusy(true);
    try {
      // The transaction checks the exact lock token and authenticated workflow owner again.
      await cancelEvaluationEdit(row.evaluationId, row.editToken, currentUser.username);
      setEditLockRows(current => current.filter(item => item.id !== row.id));
      setEditLockMessage(`ยกเลิก Edit Lock ของ ${row.caseId || row.evaluationId} แล้ว โดยไม่แก้ไขผลประเมิน`);
      window.dispatchEvent(new CustomEvent("qa-dashboard-data-refresh", { detail: Date.now() }));
    } catch (error) {
      setEditLockMessage(error instanceof Error ? error.message : "ยกเลิก Edit Lock ไม่สำเร็จ กรุณาตรวจสอบรายการใหม่");
    } finally {
      setEditLockBusy(false);
    }
  }

  async function openSubmittedRecord(record: EvaluationRecord) {
    if (draftOnly) return;
    if (openingEditRef.current || submitInProgress || activeSubmittedRecordId) {
      const message = "กำลังแก้ไขเคสเดิม กรุณา Submit Evaluation หรือ Cancel Edit ก่อนเปิดเคส";
      setReportMessage(message);
      setDraftMessage(message);
      setWorkspaceView("form");
      return;
    }
    try {
      const scope = monthlyResultScope(record);
      if (!scope) throw new MonthlyResultLockCheckError();
      const token = await startEditingWorkflow(record.recordId, record.agentName || record.targetDisplayName, record.caseId, scope.monthKey, isTestCaseEvaluation(record));
      setActiveEditToken(token);
    } catch (error) {
      const message = error instanceof Error ? error.message : "เปิดแก้ไขเคสไม่สำเร็จ";
      setReportMessage(message);
      setDraftMessage(message);
      return;
    }
    setActiveSubmittedRecordId(record.recordId);
    setAgentName(record.agentName || record.targetDisplayName || "");
    setAuditDate(record.auditDate || todayInputValue());
    setWaitingTime(record.waitingTime || "");
    setServiceTime(record.serviceTime || "");
    setCaseId(record.caseId || "");
    setCaseUrl(record.caseUrl || "");
    setInquiry(record.inquiry || "");
    setCaseDescription(record.caseDescription || "");
    setProcessReference(record.processReference || "");
    setCallLogs((record.callLogs || []).map((item) => ({ ...item, uploadStatus: item.recordingUrl ? "uploaded" : "idle" })));
    const editableEvidence = splitEditableEvidence(record.evidenceUrls || []);
    setEvidenceUrl(editableEvidence.manualUrls);
    setEvidenceFiles(editableEvidence.attachedFiles);
    setNoCaseForMonth(record.evaluationType === "no_case_month");
    setIsTestCase(isTestCaseEvaluation(record));
    setCriticalError(Boolean(record.criticalError));
    setEvaluationStartedAt(record.evaluationStartedAt || record.auditTimestamp || "");
    setEvaluationSubmittedAt(record.submittedAt || "");
    setEvaluationStatus("Draft");
    setDraftSavedAt("");
    const nextTopicState = buildInitialTopicState(getRubricForDate(record.auditDate || auditDate).topics);
    (record.topics || []).forEach((topic) => {
      nextTopicState[topic.code] = {
        score: Number(topic.score || 0),
        reason: topic.comment || "",
        issueTags: [...new Set((topic.issueTags || []).map((tag) => String(tag || "").trim()).filter(Boolean))],
        deductions: (topic.deductions || []).map((entry) => ({ ...entry })),
      };
    });
    setTopicState(nextTopicState);
    setWorkspaceView("form");
    setDraftMessage(
      record.evaluationType === "no_case_month"
        ? `Loaded No Case monthly result for ${record.agentName} (${record.evaluationMonthKey || getEvaluationMonthKey(record.auditDate)}) for editing.`
        : `Loaded submitted case ${record.caseId} for editing. Submit Evaluation again to update the saved record.`
    );
  }

  async function deleteSubmittedRecord(record: EvaluationRecord) {
    if (draftOnly) return;
    const recordLabel =
      record.evaluationType === "no_case_month"
        ? `No Case result for ${record.agentName} (${record.evaluationMonthKey || getEvaluationMonthKey(record.auditDate)})`
        : `evaluation ${record.caseId}`;
    const ok = window.confirm(`Delete submitted ${recordLabel}? This removes it from Dashboard/Summary after refresh.`);
    if (!ok) return;

    const deletedCaseId = normalizeCaseId(record.caseId);
    const deletedIds = new Set(
      [
        record.recordId,
        record.evaluationKey,
        (record as any).id,
        record.caseId ? `case:${normalizeCaseId(record.caseId)}` : "",
      ]
        .map((value) => String(value || "").trim())
        .filter(Boolean)
    );

    const keepRecord = (item: EvaluationRecord) => {
      const itemCaseId = normalizeCaseId(item.caseId);
      const itemIds = [
        item.recordId,
        item.evaluationKey,
        (item as any).id,
        item.caseId ? `case:${itemCaseId}` : "",
      ]
        .map((value) => String(value || "").trim())
        .filter(Boolean);

      if (deletedCaseId && itemCaseId === deletedCaseId) return false;
      return !itemIds.some((id) => deletedIds.has(id));
    };

    try {
      await deleteStoredEvaluation(record.recordId || record.evaluationKey || record.caseId, record.caseId, currentUser);

      setSubmittedRecords((current) => current.filter(keepRecord));
      setEvaluationHistory((current) => {
        const next = current.filter(keepRecord);
        persistHistory(next);
        return next;
      });

      if (activeSubmittedRecordId === record.recordId) setActiveSubmittedRecordId("");

      setReportMessage(`Deleted submitted ${recordLabel}. It has been removed from saved records and will no longer return after refresh.`);

      window.dispatchEvent(
        new CustomEvent("qa-dashboard:evaluation-deleted", {
          detail: {
            caseId: record.caseId,
            recordId: record.recordId,
            evaluationKey: record.evaluationKey,
          },
        })
      );

      await loadSubmittedRecords();
    } catch (error) {
      setReportMessage(error instanceof Error ? error.message : "Submitted evaluation could not be deleted.");
    }
  }

  async function exportEvaluationRowData() {
    if (draftOnly) return;
    setReportMessage("Loading RawData and submitted evaluations...");
    const [stored, rawRecords] = await Promise.all([
      fetchStoredEvaluations(500),
      loadRawDataReportRecords(),
    ]);
    const storedRecords: EvaluationRecord[] = stored.map(storedRecordToEvaluationRecord);
    const submittedSource = storedRecords.length ? storedRecords : evaluationHistory;
    const filteredSubmitted = filterRecordsByReportDate(excludeTestEvaluations(submittedSource));
    const filteredRaw = filterRawRecordsByReportDate(excludeTestEvaluations(rawRecords));
    let currentTagRecords = filteredSubmitted;
    try {
      const caseIds = [...new Set(filteredSubmitted.filter(record => record.topics.some(topic => topic.issueTags?.length)).map(record => String(record.caseId || "").trim()).filter(Boolean))];
      const logs = [];
      // Read complete histories only for cases included in this export, with
      // bounded concurrency so large date ranges do not flood the event store.
      for (let offset = 0; offset < caseIds.length; offset += 8) {
        const histories = await Promise.all(caseIds.slice(offset, offset + 8).map(caseId => fetchAppealEvents(undefined, { caseId, forceRefresh: true })));
        logs.push(...histories.flat());
      }
      currentTagRecords = applyAppealIssueTagReviews(filteredSubmitted, buildAppealRequests(logs));
    } catch (error) {
      console.error("Read reviewed issue tags for export failed", error);
      setReportMessage("ตรวจผล Tag หลังอุทธรณ์ไม่สำเร็จ กรุณาลอง Export อีกครั้ง");
      return;
    }
    const exportRows = [
      ...filteredRaw.map((record) => record.rowData),
      ...buildRowDataRows(currentTagRecords),
    ];
    if (!exportRows.length) {
      setReportMessage("No RawData or submitted evaluations found in this date range.");
      return;
    }

    const workbook = XLSX.utils.book_new();
    const worksheet = buildRawDataWorksheet(exportRows);
    XLSX.utils.book_append_sheet(workbook, worksheet, "Raw_Data");
    const { detailRows, statusRows, summaryRows } = buildDeductionAnalysis(filteredSubmitted, RUBRIC_VERSIONS);
    if (statusRows.length) {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(statusRows), "Deduction_Status");
    }
    if (detailRows.length) {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(detailRows), "Deduction_Detail");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryRows), "Deduction_Summary");
    }
    const issueTagAnalysis = buildIssueTagAnalysis(currentTagRecords);
    if (issueTagAnalysis.detailRows.length) {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(issueTagAnalysis.detailRows), "Issue_Tag_Detail");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(issueTagAnalysis.summaryRows), "Issue_Tag_Summary");
    }
    downloadWorkbook(workbook, `QA_Evaluation_RowData_${reportDateFrom || "start"}_${reportDateTo || "end"}.xlsx`);
    setReportMessage(`Exported ${filteredRaw.length} RawData row(s), ${filteredSubmitted.length} submitted evaluation row(s), and ${issueTagAnalysis.detailRows.length} issue tag record(s).`);
  }

  async function createAndUploadEvidencePdfV2(sourceFiles: File[], existingId?: string, existingSourcePreviewUrls?: string[]) {
    const pdfFiles = sourceFiles.filter((file) => file.type === "application/pdf");
    const imageFiles = sourceFiles.filter((file) => file.type.startsWith("image/"));
    if (pdfFiles.length && sourceFiles.length > 1) {
      setEvidenceUploadMessage("ยังไม่รองรับการรวม PDF กับรูปภาพพร้อมกัน กรุณาแนบรูปหลายไฟล์ หรือแนบ PDF เดี่ยว 1 ไฟล์");
      return;
    }

    const pageCount = pdfFiles.length === 1 ? 1 : sourceFiles.length;
    setEvidenceUploadMessage(`กำลังรวม ${sourceFiles.length} ไฟล์เป็น PDF เดียว ${pageCount} หน้า...`);

    let pdfFile: File;
    try {
      pdfFile = await buildImageEvidencePdf(sourceFiles, caseId || "draft-case");
    } catch (error) {
      setEvidenceUploadMessage(error instanceof Error ? error.message : "รวมไฟล์เป็น PDF ไม่สำเร็จ");
      return;
    }

    const previewUrl = URL.createObjectURL(pdfFile);
    const sourcePreviewUrls = existingSourcePreviewUrls || sourceFiles.map((file) => URL.createObjectURL(file));
    const combinedFile: EvidenceFile = {
      id: existingId || `${pdfFile.name}-${pdfFile.size}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: pdfFile.name,
      type: "application/pdf",
      size: pdfFile.size,
      previewUrl,
      storedUrl: previewUrl,
      uploadStatus: "pending",
      uploadError: "",
      sourceFiles,
      sourceFileNames: sourceFiles.map((file) => file.name),
      sourcePreviewUrls,
      sourceFileCount: sourceFiles.length,
      pageCount,
    };

    setEvidenceFiles((current) => {
      current.forEach((file) => {
        URL.revokeObjectURL(file.previewUrl);
        if (file.id !== combinedFile.id) {
          file.sourcePreviewUrls?.forEach((url) => URL.revokeObjectURL(url));
        }
      });
      return [combinedFile];
    });
    setEvidenceUploadMessage(`กำลังอัปโหลด PDF ${pageCount} หน้าเข้า Google Drive...`);

    try {
      const url = await uploadEvidenceFileToDrive(pdfFile, caseId || "draft-case");
      setEvidenceFiles((current) =>
        current.map((file) =>
          file.id === combinedFile.id ? { ...file, storedUrl: url, uploadStatus: "uploaded", uploadError: "" } : file
        )
      );
      setEvidenceUploadMessage(`อัปโหลดสำเร็จ: รวม ${sourceFiles.length} ไฟล์เป็น PDF เดียว ${pageCount} หน้า และบันทึกลง Google Drive แล้ว`);
    } catch (error) {
      setEvidenceFiles((current) =>
        current.map((file) =>
          file.id === combinedFile.id
            ? { ...file, uploadStatus: "failed", uploadError: error instanceof Error ? error.message : "Upload failed" }
            : file
        )
      );
      setEvidenceUploadMessage("อัปโหลด PDF เข้า Google Drive ไม่สำเร็จ กรุณาตรวจสอบ API/สิทธิ์โฟลเดอร์ แล้วแนบใหม่อีกครั้ง");
    }
  }

  async function handleEvidenceFilesV2(files: FileList | null) {
    if (!files?.length) return;
    const acceptedFiles = Array.from(files).filter((file) => file.type.startsWith("image/") || file.type === "application/pdf");
    if (!acceptedFiles.length) {
      setEvidenceUploadMessage("รองรับเฉพาะไฟล์ JPG, PNG, WEBP และ PDF");
      return;
    }
    await createAndUploadEvidencePdfV2(acceptedFiles);
  }

  async function handleEvidenceImagePaste(event: ReactClipboardEvent<HTMLTextAreaElement>) {
    const clipboardImages = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));

    if (!clipboardImages.length) return;

    event.preventDefault();
    const currentEvidence = evidenceFiles[0];
    if (currentEvidence?.uploadStatus === "pending") {
      setEvidenceUploadMessage("กรุณารอให้อัปโหลดชุดปัจจุบันเสร็จก่อน แล้วจึงวางรูปถัดไป");
      return;
    }
    if (currentEvidence && !currentEvidence.sourceFiles?.length) {
      setEvidenceUploadMessage("ไฟล์เดิมไม่มีข้อมูลต้นฉบับสำหรับรวมรูปเพิ่ม กรุณาลบไฟล์เดิมก่อนแล้ววางรูปใหม่");
      return;
    }
    if (currentEvidence?.sourceFiles?.some((file) => file.type === "application/pdf")) {
      setEvidenceUploadMessage("ไม่สามารถเพิ่มรูปต่อท้าย PDF เดิมได้ กรุณาลบ PDF เดิมก่อนแล้ววางรูปใหม่");
      return;
    }

    const pastedAt = new Date();
    const timestamp = [
      pastedAt.getFullYear(),
      String(pastedAt.getMonth() + 1).padStart(2, "0"),
      String(pastedAt.getDate()).padStart(2, "0"),
      String(pastedAt.getHours()).padStart(2, "0"),
      String(pastedAt.getMinutes()).padStart(2, "0"),
      String(pastedAt.getSeconds()).padStart(2, "0"),
    ].join("");
    const pastedFiles = clipboardImages.map((file, index) => {
      const extension = file.type.includes("jpeg") ? "jpg" : file.type.includes("webp") ? "webp" : "png";
      return new File([file], `Pasted_Evidence_${timestamp}_${index + 1}.${extension}`, {
        type: file.type || `image/${extension}`,
        lastModified: Date.now(),
      });
    });
    const existingFiles = currentEvidence?.sourceFiles || [];
    const existingPreviewUrls = currentEvidence?.sourcePreviewUrls || [];
    const pastedPreviewUrls = pastedFiles.map((file) => URL.createObjectURL(file));

    await createAndUploadEvidencePdfV2(
      [...existingFiles, ...pastedFiles],
      currentEvidence?.id,
      [...existingPreviewUrls, ...pastedPreviewUrls]
    );
  }

  async function moveEvidenceSourceFile(file: EvidenceFile, sourceIndex: number, direction: -1 | 1) {
    if (!file.sourceFiles?.length) return;
    const nextIndex = sourceIndex + direction;
    if (nextIndex < 0 || nextIndex >= file.sourceFiles.length) return;

    const nextFiles = [...file.sourceFiles];
    const nextPreviewUrls = [...(file.sourcePreviewUrls || [])];
    [nextFiles[sourceIndex], nextFiles[nextIndex]] = [nextFiles[nextIndex], nextFiles[sourceIndex]];
    [nextPreviewUrls[sourceIndex], nextPreviewUrls[nextIndex]] = [nextPreviewUrls[nextIndex], nextPreviewUrls[sourceIndex]];
    await createAndUploadEvidencePdfV2(nextFiles, file.id, nextPreviewUrls);
  }

  async function removeEvidenceSourceFile(file: EvidenceFile, sourceIndex: number) {
    if (!file.sourceFiles?.length || file.uploadStatus === "pending") return;
    const removedPreviewUrl = file.sourcePreviewUrls?.[sourceIndex];
    if (removedPreviewUrl) URL.revokeObjectURL(removedPreviewUrl);

    const nextFiles = file.sourceFiles.filter((_, index) => index !== sourceIndex);
    const nextPreviewUrls = (file.sourcePreviewUrls || []).filter((_, index) => index !== sourceIndex);
    if (!nextFiles.length) {
      removeEvidenceFile(file.id);
      setEvidenceUploadMessage("ลบรูปภาพที่วางออกแล้ว");
      return;
    }

    await createAndUploadEvidencePdfV2(nextFiles, file.id, nextPreviewUrls);
  }

  function removeEvidenceFile(id: string) {
    setEvidenceFiles((current) => {
      const target = current.find((file) => file.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        target.sourcePreviewUrls?.forEach((url) => URL.revokeObjectURL(url));
      }
      return current.filter((file) => file.id !== id);
    });
  }

  const visibleSubmittedReportRecords = filterRecordsByReportDate(submittedRecords)
    .filter(matchesReportSearch)
    .sort(compareSubmittedRecordsNewestFirst);
  const visibleRawReportRecords = filterRawRecordsByReportDate(rawReportRecords).filter(matchesRawReportSearch);
  const submittedTotalPages = Math.max(1, Math.ceil(visibleSubmittedReportRecords.length / REPORT_PAGE_SIZE));
  const rawTotalPages = Math.max(1, Math.ceil(visibleRawReportRecords.length / REPORT_PAGE_SIZE));
  const safeSubmittedReportPage = Math.min(submittedReportPage, submittedTotalPages);
  const safeRawReportPage = Math.min(rawReportPage, rawTotalPages);
  const submittedStartIndex = (safeSubmittedReportPage - 1) * REPORT_PAGE_SIZE;
  const rawStartIndex = (safeRawReportPage - 1) * REPORT_PAGE_SIZE;
  const pagedSubmittedReportRecords = visibleSubmittedReportRecords.slice(submittedStartIndex, submittedStartIndex + REPORT_PAGE_SIZE);
  const pagedRawReportRecords = visibleRawReportRecords.slice(rawStartIndex, rawStartIndex + REPORT_PAGE_SIZE);

  return (
    <div className="min-h-screen bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 text-slate-950" style={{ fontFamily: "'Kanit', 'Noto Sans Thai', sans-serif" }}>
      <PageHero
        eyebrow="QA Work"
        title="New Evaluation"
        subtitle="สร้าง Draft ตรวจ Rubric แนบหลักฐาน และบันทึกผลประเมิน QA"
        workspaceTitle="QA Rubric Active Period"
        workspaceSubtitle={`${activeRubric.code} - ${rubricPeriod}`}
      />

      <div className="mx-auto max-w-[1760px] space-y-6 px-4 py-6 sm:px-5 lg:px-6 2xl:px-8">
        {currentUser?.role === "Quality Assurance" ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><div className="font-black text-slate-800">Edit Lock Recovery</div><p className="text-xs text-slate-500">ตรวจสอบเคสที่ติด Editing in Progress ของบัญชีคุณ โดยไม่เปลี่ยนคะแนน</p></div>
              <button type="button" disabled={editLockBusy || submitInProgress} onClick={() => void inspectEditLocks()} className="rounded-lg border border-sky-300 px-3 py-2 text-xs font-bold text-sky-800 disabled:opacity-50">ตรวจสอบ Edit Lock</button>
            </div>
            {editLockMessage ? <p role="status" className="mt-2 text-xs font-semibold text-slate-700">{editLockMessage}</p> : null}
            {editLockRows.filter(row => row.evaluatorUsername.toLowerCase() === currentUser.username.toLowerCase()).map(row => (
              <div key={row.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <div><div className="font-bold">{row.caseId || row.evaluationId} · {row.displayName}</div><div className="text-xs text-slate-600">{row.monthKey} · {row.startedAt || "-"}</div></div>
                {row.evaluationId === activeSubmittedRecordId ? <span className="text-xs font-bold">กำลังเปิดในฟอร์มนี้ — ใช้ Cancel Edit</span> : <button type="button" disabled={editLockBusy || submitInProgress} onClick={() => void releaseOwnEditLock(row)} className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-800 disabled:opacity-50">ยกเลิก Lock</button>}
              </div>
            ))}
          </section>
        ) : null}
        <div className="grid gap-4 rounded-[26px] border border-emerald-200 bg-white p-4 shadow-[0_18px_48px_rgba(15,23,42,0.08)] lg:grid-cols-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
            <div className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700">Workbook</div>
            <div className="mt-1 text-lg font-black text-slate-950">QA Evaluation Form</div>
          </div>
          <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3">
            <div className="text-[10px] font-black uppercase tracking-[0.2em] text-sky-700">Rubric Code</div>
            <div className="mt-1 text-lg font-black text-slate-950">{activeRubric.code}</div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
            <div className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-700">Completion</div>
            <div className="mt-1 text-lg font-black text-slate-950">{completionPct}%</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Draft Score</div>
            <div className="mt-1 text-lg font-black text-slate-950">{criticalError ? 0 : finalScore}/{activeRubric.totalScore}</div>
          </div>
        </div>

        <div className="overflow-hidden rounded-[26px] border border-emerald-200 bg-white shadow-[0_18px_48px_rgba(15,23,42,0.08)]">
          <div className="grid gap-0 xl:grid-cols-[1fr_380px]">
            <div className="border-b border-emerald-100 bg-gradient-to-br from-white via-slate-50 to-emerald-50/60 p-5 xl:border-b-0 xl:border-r">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-700">New Evaluation</div>
                  <div className="mt-1 text-xl font-black text-slate-950">
                    {noCaseForMonth ? `No Case · ${selectedMonthKey}` : caseId || "New QA Evaluation"}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-500">Evaluator: <span className="font-black text-slate-800">{evaluatorName}</span></div>
                </div>
                <div data-workflow-status="true" className={`inline-flex max-w-full rounded-xl border px-3 py-1 text-xs font-black leading-relaxed shadow-sm ${workflowStatusTone(evaluationStatusLabel(evaluationStatus, Boolean(activeSubmittedRecordId), Boolean(selectedAgentOption) && !draftSavedAt))}`}>
                  {evaluationStatusLabel(evaluationStatus, Boolean(activeSubmittedRecordId), Boolean(selectedAgentOption) && !draftSavedAt)}
                </div>
              </div>

              <div className="mt-5 grid gap-3 md:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                  <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Submitted</div>
                  <div className="mt-1 text-sm font-black text-slate-950">{formatDisplayTimestamp(evaluationSubmittedAt, "Not submitted")}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                  <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Draft Saved</div>
                  <div className="mt-1 text-sm font-black text-slate-950">{formatDisplayTimestamp(draftSavedAt, "Not saved")}</div>
                </div>
              </div>
            </div>

            <div className="bg-slate-950 p-5 text-white">
              <div className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200">Workspace Actions</div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button type="button" onClick={openDraftQueue} className="relative rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-black text-white transition hover:bg-white/15">
                  Draft Queue
                  <span className="ml-2 inline-flex min-w-[22px] items-center justify-center rounded-full bg-indigo-500 px-2 py-0.5 text-xs text-white">{draftQueueLoading ? "…" : draftInbox.length}</span>
                </button>
                <button type="button" onClick={() => setWorkspaceView("history")} className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-black text-white transition hover:bg-white/15">
                  Evaluation History
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (canOpenExportReport) setWorkspaceView("report");
                  }}
                  disabled={!canOpenExportReport}
                  title={canOpenExportReport ? "Open Export Report" : "Export Report is available for Quality Assurance only"}
                  className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-black text-white transition hover:bg-white/15 disabled:cursor-not-allowed disabled:bg-slate-700/70 disabled:text-slate-400 disabled:hover:bg-slate-700/70"
                >
                  Export Report
                </button>
                {activeSubmittedRecordId ? (
                  <button type="button" onClick={cancelSubmittedEdit} className="col-span-2 rounded-xl border border-rose-300/50 bg-rose-500/15 px-4 py-3 text-sm font-black text-rose-100 transition hover:bg-rose-500/25">
                    Cancel Edit
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={submitEvaluation}
                  disabled={Boolean(missingScoreTopics.length || missingIssueTagTopics.length) || !monthlyResult.editable}
                  title={missingIssueTagTopics.length ? `กรุณาเลือก Tag ใน Topic: ${missingIssueTagText}` : undefined}
                  className="col-span-2 rounded-xl bg-emerald-600 px-4 py-3.5 text-sm font-black text-white shadow-[0_14px_28px_rgba(16,185,129,0.24)] transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none"
                >
                  Submit Evaluation
                </button>
              </div>
            </div>
          </div>
          {missingIssueTagTopics.length ? <p role="status" className="mx-5 my-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-800">กรุณาเลือก Tag อย่างน้อย 1 รายการใน Topic ที่คะแนนไม่เต็ม: {missingIssueTagText} · ยังสามารถบันทึก Draft ได้</p> : null}
          {monthlyResult.message ? <p role="status" className="mx-5 my-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800">{monthlyResult.message}</p> : null}
          {activeSubmittedRecordId ? (
            <div className="mx-5 mb-5 mt-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-950 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Editing submitted case {caseId || "-"}. Submit Evaluation will update this saved case.
              </span>
              <button type="button" onClick={cancelSubmittedEdit} className="rounded-xl border border-amber-300 bg-white px-4 py-2 text-xs font-black text-amber-800 transition hover:bg-amber-100">
                Cancel Edit
              </button>
            </div>
          ) : null}
          {draftMessage ? (
            <div className="mx-5 mb-5 mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900">
              {draftMessage}
            </div>
          ) : null}
        </div>
        {workspaceView === "drafts" ? (
          <div className="overflow-hidden rounded-[26px] border border-sky-200 bg-white shadow-[0_18px_48px_rgba(15,23,42,0.08)]">
            <div className="flex items-center justify-between border-b border-sky-100 bg-gradient-to-r from-slate-950 via-sky-900 to-emerald-800 px-5 py-5 text-white">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.24em] text-sky-100">Saved Drafts</div>
                <div className="mt-1 text-xl font-black">Saved Draft Cases</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setWorkspaceView("form")} className="rounded-xl border border-white/35 bg-white/10 px-4 py-2 text-sm font-black text-white transition hover:bg-white/20">
                  Back to Form
                </button>
                <button type="button" onClick={() => { void backupAllLocalDrafts(); }} disabled={draftQueueLoading || !draftInbox.length} className="rounded-xl border border-white/35 bg-white/10 px-4 py-2 text-sm font-black text-white transition hover:bg-white/20 disabled:opacity-50" title="Download private complete draft backup. This file contains sensitive QA case information.">
                  Backup Draft JSON
                </button>
                <button type="button" onClick={() => { void exportAllLocalDraftsExcel(); }} disabled={draftQueueLoading || !draftInbox.length} className="rounded-xl border border-white/35 bg-white/10 px-4 py-2 text-sm font-black text-white transition hover:bg-white/20 disabled:opacity-50" title="Export all locally saved draft scores and topic notes to Excel; not submitted.">
                  Export Draft Excel
                </button>
                <button type="button" data-start-new-evaluation-from-draft="true" onClick={startNewEvaluationFromDraftQueue} disabled={Boolean(activeSubmittedRecordId)} title={activeSubmittedRecordId ? "กรุณา Cancel Edit ก่อนเริ่มเคสใหม่" : "เริ่มประเมินเคสใหม่โดยเก็บ Draft ที่บันทึกไว้ทั้งหมด"} className="rounded-xl border border-emerald-200 bg-emerald-500 px-4 py-2 text-sm font-black text-white shadow-sm transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50">
                  New Evaluation
                </button>
              </div>
            </div>
            <div className="p-5">
              <div role="note" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">
                Firestore quota emergency: Drafts are saved only in this browser, not submitted centrally. Use Backup Draft JSON to keep a full private copy and Export Draft Excel for an offline work summary. Images and PDF evidence can be uploaded through Google Drive while Firestore is unavailable. Keep original pending attachments separately until upload succeeds.
              </div>
              {draftQueueLoading ? (
                <div className="rounded-[20px] border border-sky-200 bg-sky-50 px-5 py-8 text-center text-sm font-semibold text-slate-700">Loading Saved Drafts...</div>
              ) : draftInbox.length ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {draftInbox.map((draft) => {
                    const draftId = draft.draftId || makeDraftId(draft.caseId, draft.auditDate);
                    const draftRubric = getRubricForDate(draft.auditDate);
                    const draftScore = draftRubric.topics.reduce((sum, topic) => sum + Number(topicScoreForDate(
                      topic, draft.topicState?.[topic.code]?.score ?? null, draft.auditDate,
                      draft.topicState?.[topic.code]?.deductions
                    ) || 0), 0);
                    return (
                      <div key={draftId} className="rounded-[18px] border border-slate-200 bg-slate-50 p-4 shadow-sm transition hover:border-sky-300 hover:bg-white">
                        <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">Case Draft</div>
                        {isTestCaseEvaluation(draft) ? <TestCaseBadge /> : null}
                        <div className="mt-1 text-lg font-black text-slate-950">{draft.caseId || "Untitled Case"}</div>
                        <div className="mt-1 text-xs font-semibold text-slate-500">{draft.agentName || "No agent selected"}</div>
                        <div className="mt-3 text-xs font-semibold text-slate-600">Saved at: <span className="font-black text-slate-900">{draft.savedAt || "-"}</span></div>
                        <div className="mt-1 text-xs font-semibold text-slate-600">Score: <span className="font-black text-slate-900">{draft.criticalError ? 0 : draftScore}/{draftRubric.totalScore}</span></div>
                        <div className="mt-4 flex gap-2">
                          <button type="button" onClick={() => { void loadDraftIntoForm(draft); }} className="flex-1 rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-black text-white transition hover:bg-sky-800">
                            Open Draft
                          </button>
                          <button type="button" onClick={() => deleteDraft(draftId)} className="rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-black text-rose-700 transition hover:bg-rose-50">
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-[20px] border border-dashed border-sky-200 bg-sky-50 px-5 py-8 text-center">
                  <div className="text-base font-black text-slate-950">No draft case right now.</div>
                  <div className="mt-1 text-sm font-semibold text-slate-500">Save Draft from the form and your case will appear here.</div>
                </div>
              )}
            </div>
          </div>
        ) : null}

        {workspaceView === "history" ? (
          <div className="overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-[0_18px_48px_rgba(15,23,42,0.08)]">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-950 px-5 py-5 text-white">
              <div className="text-xl font-black">Task History</div>
              <button type="button" onClick={() => setWorkspaceView("form")} className="rounded-xl border border-white/35 bg-white/10 px-4 py-2 text-sm font-black text-white transition hover:bg-white/20">Back to Form</button>
            </div>
            <div className="p-5">
              {evaluationHistory.length ? (
                <div className="space-y-3">
                  {evaluationHistory.slice(0, 20).map((item) => (
                    <div key={item.recordId} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                      <div className="text-sm font-black text-slate-950">{item.caseId} - {item.targetDisplayName || item.agentName || "-"}</div>
                      {isTestCaseEvaluation(item) ? <TestCaseBadge /> : null}
                      <div className="mt-1 text-xs font-semibold text-slate-600">Submitted at {formatDisplayTimestamp(item.submittedAt, "-")} | Score {item.finalScore}/{activeRubric.totalScore} | Grade {item.grade}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center text-sm font-semibold text-slate-500">No submitted evaluation history yet.</div>
              )}
            </div>
          </div>
        ) : null}

        {workspaceView === "report" ? (
          <div className="overflow-hidden rounded-[26px] border border-emerald-200 bg-white shadow-[0_18px_48px_rgba(15,23,42,0.08)]">
            <div className="flex items-center justify-between border-b border-emerald-200 bg-gradient-to-r from-emerald-800 to-sky-700 px-5 py-5 text-white">
              <div className="text-xl font-black">Report Workspace</div>
              <button type="button" onClick={() => setWorkspaceView("form")} className="rounded-xl border border-white/35 bg-white/10 px-4 py-2 text-sm font-black text-white transition hover:bg-white/20">Back to Form</button>
            </div>
            <div className="p-5">
              <div className="grid gap-4 lg:grid-cols-[1fr_1fr_1.4fr_auto]">
                <label className="block">
                  <span className={labelClass}>Date From</span>
                  <input type="date" value={reportDateFrom} onChange={(event) => setReportDateFrom(event.target.value)} className={inputClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Date To</span>
                  <input type="date" value={reportDateTo} onChange={(event) => setReportDateTo(event.target.value)} className={inputClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Search Case / Agent</span>
                  <input
                    value={reportSearch}
                    onChange={(event) => setReportSearch(event.target.value)}
                    placeholder="Search Case ID, Agent, Grade, Source..."
                    className={inputClass}
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={exportEvaluationRowData}
                    className="w-full rounded-xl bg-emerald-700 px-5 py-3 text-sm font-black text-white shadow-[0_12px_24px_rgba(4,120,87,0.22)] transition hover:bg-emerald-800"
                  >
                    Export RowData
                  </button>
                </div>
              </div>
              <div className="hidden">
                Export RowData จะรวมข้อมูล RawData จาก GitHub และข้อมูลจาก QA Evaluation Form ตามช่วง Case Date ที่เลือก รวมถึงเคสที่บันทึกหรือแก้ไขไว้
              </div>
              <div className="mt-4 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900">
                Export RowData uses the selected Case Date range and includes GitHub RawData plus submitted QA Evaluation cases.
                {" "}Test Cases are excluded from this report.
              </div>
              {reportMessage ? (
                <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-700">
                  {reportMessage}
                </div>
              ) : null}
              <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-950 px-4 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-100">Submitted Evaluations</div>
                    <div className="mt-1 text-base font-black">Search / Edit saved cases</div>
                  </div>
                  <button type="button" onClick={loadSubmittedRecords} className="rounded-xl border border-white/30 bg-white/10 px-4 py-2 text-sm font-black text-white transition hover:bg-white/20">
                    Refresh List
                  </button>
                </div>
                <div className="p-4">
                  {submittedRecordsLoading ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm font-bold text-slate-500">Loading submitted evaluations...</div>
                  ) : visibleSubmittedReportRecords.length || visibleRawReportRecords.length ? (
                    <div className="space-y-5">
                      {visibleSubmittedReportRecords.length ? (
                        <div className="space-y-3">
                          <div className="text-[11px] font-black uppercase tracking-[0.18em] text-emerald-700">QA Evaluation Form - Editable</div>
                          <div className="flex flex-col gap-2 rounded-xl border border-emerald-100 bg-white px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="text-xs font-bold text-slate-500">
                              Showing {submittedStartIndex + 1}-{Math.min(submittedStartIndex + REPORT_PAGE_SIZE, visibleSubmittedReportRecords.length)} of {visibleSubmittedReportRecords.length} saved case(s)
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setSubmittedReportPage((page) => Math.max(1, page - 1))}
                                disabled={safeSubmittedReportPage <= 1}
                                className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-black text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                Previous
                              </button>
                              <span className="rounded-xl bg-emerald-700 px-3 py-2 text-xs font-black text-white">
                                {safeSubmittedReportPage}/{submittedTotalPages}
                              </span>
                              <button
                                type="button"
                                onClick={() => setSubmittedReportPage((page) => Math.min(submittedTotalPages, page + 1))}
                                disabled={safeSubmittedReportPage >= submittedTotalPages}
                                className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-black text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                Next
                              </button>
                            </div>
                          </div>
                          {pagedSubmittedReportRecords.map((record) => (
                            <div key={record.recordId} className="grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 lg:grid-cols-[1.2fr_1fr_110px_160px] lg:items-center">
                              <div>
                                <div className="text-sm font-black text-slate-950">
                                  {record.evaluationType === "no_case_month"
                                    ? `No Case · ${record.evaluationMonthKey || getEvaluationMonthKey(record.auditDate)}`
                                    : record.caseId}
                                </div>
                                {isTestCaseEvaluation(record) ? <TestCaseBadge /> : null}
                                <div className="mt-1 text-xs font-semibold text-slate-500">
                                  {record.agentName || record.targetDisplayName || "-"} |{" "}
                                  {record.evaluationType === "no_case_month" ? "Evaluation Month" : "Case Date"}{" "}
                                  {formatThaiDate(record.auditDate)}
                                </div>
                              </div>
                              <div className="text-xs font-semibold text-slate-600">
                                Submitted: <span className="font-black text-slate-900">{formatDisplayTimestamp(record.submittedAt, "-")}</span>
                              </div>
                              <div className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-center text-sm font-black text-emerald-800">
                                {record.finalScore}/100 {record.grade}
                              </div>
                              <div className="flex gap-2">
                                <button type="button" onClick={() => openSubmittedRecord(record)} className="flex-1 rounded-xl bg-sky-700 px-3 py-2 text-xs font-black text-white transition hover:bg-sky-800">
                                  Edit
                                </button>
                                <button type="button" onClick={() => deleteSubmittedRecord(record)} className="flex-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-black text-rose-700 transition hover:bg-rose-100">
                                  Delete
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {visibleRawReportRecords.length ? (
                        <div className="space-y-3">
                          <div className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">GitHub RawData - Export only</div>
                          <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="text-xs font-bold text-slate-500">
                              Showing {rawStartIndex + 1}-{Math.min(rawStartIndex + REPORT_PAGE_SIZE, visibleRawReportRecords.length)} of {visibleRawReportRecords.length} RawData row(s)
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setRawReportPage((page) => Math.max(1, page - 1))}
                                disabled={safeRawReportPage <= 1}
                                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                Previous
                              </button>
                              <span className="rounded-xl bg-slate-950 px-3 py-2 text-xs font-black text-white">
                                {safeRawReportPage}/{rawTotalPages}
                              </span>
                              <button
                                type="button"
                                onClick={() => setRawReportPage((page) => Math.min(rawTotalPages, page + 1))}
                                disabled={safeRawReportPage >= rawTotalPages}
                                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                Next
                              </button>
                            </div>
                          </div>
                          {pagedRawReportRecords.map((record) => (
                            <div key={record.recordId} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 lg:grid-cols-[1.2fr_1fr_110px_160px] lg:items-center">
                              <div>
                                <div className="text-sm font-black text-slate-950">{record.caseId}</div>
                                <div className="mt-1 text-xs font-semibold text-slate-500">{record.agentName || "-"} | Case Date {formatThaiDate(record.auditDate)}</div>
                              </div>
                              <div className="text-xs font-semibold text-slate-600">
                                Source: <span className="font-black text-slate-900">{record.sourceName}</span>
                              </div>
                              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-sm font-black text-slate-700">
                                {record.finalScore || "-"} {record.grade}
                              </div>
                              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-xs font-black text-slate-500">
                                Export only
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}

                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm font-bold text-slate-500">
                      No RawData or submitted evaluations match this date/search.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {workspaceView === "form" ? (
        <>
        <div className="qa-evaluation-form">
        {!stickyNoteOpen ? <RichTextToolbar className="qa-evaluation-toolbar mb-5" /> : null}
        {isTestCase ? <div className="mb-4"><TestCaseNotice /></div> : null}
        <div className="qa-evaluation-layout">
          <div id="qa-evaluation-case" className="qa-evaluation-case space-y-6">
            <SectionCard
              label="Section A"
              title="Case Information"
              actions={
                <>
                  <div className="group relative">
                    <button
                      type="button"
                      aria-label="No Case"
                      aria-pressed={noCaseForMonth}
                      disabled={isTestCase}
                      onClick={() => {
                        const checked = !noCaseForMonth;
                        setNoCaseForMonth(checked);
                        if (checked) {
                          setCaseId("");
                          setWaitingTime("");
                          setServiceTime("");
                          setCaseUrl("");
                          setInquiry("");
                          setCaseDescription("");
                          setProcessReference("");
                          setEvidenceUrl("");
                          setEvidenceFiles([]);
                          setCallLogs([]);
                          setCriticalError(false);
                        }
                      }}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition ${
                        noCaseForMonth
                          ? "border-violet-300 bg-violet-500 text-white shadow-sm"
                          : "border-white/30 bg-white/10 text-white hover:border-white/60 hover:bg-white/20"
                      } disabled:cursor-not-allowed disabled:opacity-35`}
                    >
                      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="8.5" />
                        <path d="M8.5 12h7" />
                      </svg>
                    </button>
                    <div className="pointer-events-none absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-slate-950 px-3 py-2 text-left text-xs font-semibold leading-5 text-white opacity-0 shadow-xl transition group-hover:opacity-100">
                      <div className="font-black text-violet-200">No Case</div>
                      บันทึกคะแนน 0 และคำนวณ Grade ตามเกณฑ์ของเดือนที่เลือก โดยจำนวนเคสยังคงเป็น 0
                    </div>
                  </div>

                  <div className="group relative">
                    <button
                      type="button"
                      aria-label="Test Case"
                      aria-pressed={isTestCase}
                      disabled={noCaseForMonth || Boolean(activeSubmittedRecordId)}
                      onClick={() => setIsTestCase((current) => !current)}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition ${
                        isTestCase
                          ? "border-amber-200 bg-amber-400 text-amber-950 shadow-sm"
                          : "border-white/30 bg-white/10 text-white hover:border-white/60 hover:bg-white/20"
                      } disabled:cursor-not-allowed disabled:opacity-35`}
                    >
                      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M9 3h6" />
                        <path d="M10 9 5.7 17.2A2 2 0 0 0 7.5 20h9a2 2 0 0 0 1.8-2.8L14 9" />
                        <path d="M8.5 14h7" />
                      </svg>
                    </button>
                    <div className="pointer-events-none absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-slate-950 px-3 py-2 text-left text-xs font-semibold leading-5 text-white opacity-0 shadow-xl transition group-hover:opacity-100">
                      <div className="font-black text-amber-200">Test Case</div>
                      {activeSubmittedRecordId
                        ? "เคสที่บันทึกแล้วจะคงประเภทเดิม ไม่สามารถเปลี่ยนเป็น Test Case ได้"
                        : "บันทึกและเปิด Case Detail ได้ แต่ไม่นับคะแนนหรือจำนวนเคสในผลจริง ใช้ Case ID ที่ไม่ซ้ำกับเคสเดิม"}
                    </div>
                  </div>
                </>
              }
            >
              <div className="space-y-4">
                <label className="block">
                  <span className={labelClass}>Agent Full Name</span>
                  <select value={agentName} onChange={(event) => setAgentName(event.target.value)} className={inputClass}>
                    <option value="">Select agent</option>
                    {availableAgentOptions.map((agent) => (
                      <option key={`${agent.username}-${agent.agentName}`} value={agent.agentName || agent.displayName}>
                        {agent.fullNameLabel}{agent.role ? ` - ${agent.role}` : ""}
                      </option>
                    ))}
                  </select>
                  {agentQuotaStatus ? (
                    <span className={`mt-2 block rounded-xl border px-3 py-2 text-xs font-bold leading-relaxed ${agentQuotaStatus.className}`}>
                      {agentQuotaStatus.text}
                    </span>
                  ) : (
                    <span className="mt-2 block text-xs font-semibold text-slate-500">
                      เลือก Agent เพื่อดูจำนวนเคสที่ประเมินแล้วในเดือนนี้
                    </span>
                  )}
                </label>

                <div className={`grid gap-3 ${noCaseForMonth ? "grid-cols-1" : "grid-cols-2"}`}>
                  {!noCaseForMonth ? (
                    <label className="block">
                      <span className={labelClass}>Case ID</span>
                      <input value={caseId} onChange={(event) => setCaseId(event.target.value)} placeholder="AAxxxxxx" className={inputClass} />
                    </label>
                  ) : null}
                  <label className="block">
                    <span className={labelClass}>{noCaseForMonth ? "Evaluation Month" : "Case Date"}</span>
                    <input type="date" value={auditDate} onChange={(event) => setAuditDate(event.target.value)} className={inputClass} />
                    {noCaseForMonth ? (
                      <span className="mt-2 block text-xs font-semibold text-violet-700">
                        ระบบจะใช้เดือน {selectedMonthKey} สำหรับคะแนน 0 และ Grade {grade}
                      </span>
                    ) : null}
                  </label>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-sky-50 px-4 py-3">
                  <div className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-700">Rubric Selected</div>
                  <div className="mt-1 text-sm font-black text-slate-950">{activeRubric.name}</div>
                  <div className="text-xs font-semibold text-slate-600">{activeRubric.code} - {rubricPeriod}</div>
                </div>

                {!noCaseForMonth ? (
                  <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className={labelClass}>Waiting Time</span>
                    <input
                      value={waitingTime}
                      onChange={(event) => updateWaitingTime(event.target.value)}
                      onBlur={(event) => setWaitingTime(formatTimeInput(event.target.value))}
                      inputMode="numeric"
                      placeholder="e.g. 1650"
                      className={inputClass}
                    />
                  </label>
                  <label className="block">
                    <span className={labelClass}>Service Time</span>
                    <input
                      value={serviceTime}
                      onChange={(event) => updateServiceTime(event.target.value)}
                      onBlur={(event) => setServiceTime(formatTimeInput(event.target.value))}
                      inputMode="numeric"
                      placeholder="e.g. 1650"
                      className={inputClass}
                    />
                  </label>
                </div>

                <label className="block">
                  <span className={labelClass}>Case URL</span>
                  <input value={caseUrl} onChange={(event) => setCaseUrl(event.target.value)} placeholder="https://app.oho.chat/..." className={inputClass} />
                </label>

                <label className="block">
                  <span className={labelClass}>Customer Inquiry</span>
                  <AutoGrowTextarea value={inquiry} onChange={(event) => setInquiry(event.target.value)} minRows={3} placeholder="สรุปคำถามหรือประเด็นที่ลูกค้า/ไรเดอร์/ร้านค้าติดต่อเข้ามา..." className={`${inputClass} leading-6`} />
                </label>

                <label className="block">
                  <span className={labelClass}>Case Description</span>
                  <RichTextEditor
                    value={caseDescription}
                    onChange={setCaseDescription}
                    editorLabel="Case Description"
                    minHeight={156}
                    placeholder="สรุปรายละเอียดเคส และสิ่งที่ Agent ดำเนินการ..."
                  />
                </label>

                <div className="block">
                  <span className={labelClass}>Process ที่ใช้เทียบ</span>
                  <ProcessReferenceSelector
                    value={processReference}
                    onChange={setProcessReference}
                    currentUser={currentUser}
                  />
                </div>
                  </>
                ) : (
                  <div className="rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm font-semibold leading-6 text-violet-900">
                    ไม่ต้องกรอก Case ID, เวลา, URL, รายละเอียดเคส, Evidence หรือคะแนนรายหัวข้อ
                  </div>
                )}
              </div>
            </SectionCard>

            {!noCaseForMonth ? (
            <SectionCard label="Section B" title="Evidence Attachment">
              <div className="space-y-4">
                <label className="block">
                  <span className={labelClass}>Google Drive Evidence Link / Combined PDF</span>
                  <AutoGrowTextarea
                    value={evidenceUrl}
                    onChange={(event) => setEvidenceUrl(event.target.value)}
                    onPaste={handleEvidenceImagePaste}
                    minRows={4}
                    placeholder="วางลิงก์ Google Drive หรือกด Ctrl + V เพื่อวางรูปภาพได้ในช่องนี้"
                    className={`${inputClass} leading-6`}
                  />
                  <span className="mt-2 block text-xs font-semibold leading-5 text-slate-500">
                    วางลิงก์หรือข้อความได้ตามปกติ หากวางรูปภาพ ระบบจะรวมเป็น PDF อัปโหลด Google Drive และบันทึกลิงก์ให้อัตโนมัติ
                  </span>
                </label>
                <div className="rounded-2xl border border-dashed border-sky-300 bg-sky-50 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-black text-white shadow-[0_12px_24px_rgba(2,132,199,0.22)] transition hover:bg-sky-800">
                      Attach Files
                      <input data-storage-upload="disabled" type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={(event) => { handleEvidenceFilesV2(event.target.files); event.currentTarget.value = ""; }} />
                    </label>
                    <span className="text-xs font-semibold text-slate-600">JPG, PNG, WEBP - รวมเป็น PDF หลายหน้า / PDF เดี่ยว - อัปโหลดเป็นลิงก์เดียว</span>
                  </div>

                  {evidenceUploadMessage ? (
                    <div className="mt-3 rounded-xl border border-sky-100 bg-white px-4 py-3 text-xs font-black text-sky-800">
                      {evidenceUploadMessage}
                    </div>
                  ) : null}

                  {evidenceFiles.length ? (
                    <div className="mt-4 grid grid-cols-1 gap-3">
                      {evidenceFiles.map((file, fileIndex) => {
                        const isImage = file.type.startsWith("image/");
                        const isPdf = file.type === "application/pdf";
                        const sourceCount = file.sourceFileCount || file.sourceFiles?.length || 1;
                        const pageCount = file.pageCount || sourceCount;
                        return (
                          <div key={file.id} className="overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-sm">
                            <div className="border-b border-sky-100 bg-sky-50 px-3 py-2 text-[11px] font-black text-sky-800">
                              Combined PDF Preview • รวม {sourceCount} ไฟล์เป็น PDF เดียว {pageCount} หน้า
                            </div>
                            {isImage ? (
                              <div className="relative overflow-hidden"><img src={file.previewUrl} alt={file.name} className="max-h-56 w-full bg-white object-contain" /><EvidenceWatermarkOverlay caseId={normalizeCaseId(caseId)} type="qa" /></div>
                            ) : isPdf ? (
                              <iframe src={file.previewUrl} title={file.name} className="h-56 w-full bg-white" />
                            ) : (
                              <div className="flex h-24 items-center justify-center bg-slate-100 text-sm font-black text-slate-600">FILE</div>
                            )}
                            <div className="space-y-2 p-3">
                              <div className="truncate text-xs font-black text-slate-900" title={file.name}>{file.name}</div>
                              <div className="text-[11px] font-semibold text-slate-500">{formatFileSize(file.size)}</div>
                              {file.sourceFileNames?.length ? (
                                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                                  <div className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
                                    Source files / PDF page order
                                  </div>
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    {file.sourceFileNames.map((sourceName, sourceIndex) => (
                                      <div key={`${file.id}-${sourceName}-${sourceIndex}`} className="relative flex gap-2 rounded-xl border border-white bg-white p-2 pr-10 shadow-sm">
                                        <button
                                          type="button"
                                          onClick={() => removeEvidenceSourceFile(file, sourceIndex)}
                                          disabled={file.uploadStatus === "pending"}
                                          title="ลบรูปนี้"
                                          aria-label={`ลบ ${sourceName}`}
                                          className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-base font-black leading-none text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                          ×
                                        </button>
                                        {file.sourcePreviewUrls?.[sourceIndex] && file.sourceFiles?.[sourceIndex]?.type.startsWith("image/") ? (
                                          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg"><img src={file.sourcePreviewUrls[sourceIndex]} alt={sourceName} className="h-12 w-12 rounded-lg border border-slate-200 object-contain" /><EvidenceWatermarkOverlay caseId={normalizeCaseId(caseId)} type="qa" /></div>
                                        ) : (
                                          <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-[10px] font-black text-slate-500">PDF</div>
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <div className="truncate text-[11px] font-black text-slate-800" title={sourceName}>
                                            {sourceIndex + 1}/{sourceCount} {sourceName}
                                          </div>
                                          <div className="mt-1 flex flex-wrap gap-1">
                                            <button
                                              type="button"
                                              onClick={() => moveEvidenceSourceFile(file, sourceIndex, -1)}
                                              disabled={sourceIndex === 0 || file.uploadStatus === "pending"}
                                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-black text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                                            >
                                              Move Up
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => moveEvidenceSourceFile(file, sourceIndex, 1)}
                                              disabled={sourceIndex >= sourceCount - 1 || file.uploadStatus === "pending"}
                                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-black text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                                            >
                                              Move Down
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ) : null}
                              {file.uploadStatus === "pending" ? <div className="text-[11px] font-black text-amber-600">Uploading PDF to Google Drive...</div> : null}
                              {file.uploadStatus === "uploaded" ? (
                                <a href={file.storedUrl} target="_blank" rel="noreferrer" className="block truncate text-[11px] font-black text-emerald-700 underline">
                                  เปิดลิงก์ Google Drive
                                </a>
                              ) : null}
                              {file.uploadStatus === "failed" ? <div className="text-[11px] font-black text-rose-700">{file.uploadError || "อัปโหลดไม่สำเร็จ"}</div> : null}
                              <button type="button" onClick={() => removeEvidenceFile(file.id)} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-black text-rose-700 transition hover:bg-rose-100">ลบไฟล์</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-4 rounded-xl border border-sky-100 bg-white px-4 py-3 text-xs font-semibold text-slate-600">
                      ยังไม่มีไฟล์แนบ เมื่อแนบรูปหลายไฟล์ ระบบจะรวมเป็น PDF หลายหน้าและสร้าง Google Drive ลิงก์เดียวให้อัตโนมัติ
                    </div>
                  )}
                </div>
              </div>
            </SectionCard>
            ) : null}

            {!noCaseForMonth ? (
              <SectionCard label="Section B2" title="Call Log / Voice Recording">
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 3v12" />
                          <path d="m8 7 4-4 4 4" />
                          <path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" />
                        </svg>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-black text-slate-950">เพิ่มข้อมูลการโทร</div>
                        <div className="mt-0.5 text-[11px] font-semibold leading-5 text-slate-600">
                          แนบไฟล์เสียงเพื่ออ่านเบอร์ วัน เวลา ประเภทสาย และ Duration อัตโนมัติ
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <label className="inline-flex min-w-0 cursor-pointer items-center justify-center rounded-xl bg-emerald-700 px-3 py-2.5 text-xs font-black text-white shadow-sm transition hover:bg-emerald-800">
                        + Attach Voice
                        <input
                          data-storage-upload="disabled"
                          type="file"
                          accept="audio/*,.wav,.mp3,.m4a,.aac"
                          multiple
                          className="hidden"
                          onChange={(event) => {
                            void handleNewCallRecordingFiles(event.target.files);
                            event.currentTarget.value = "";
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={addCallLog}
                        className="min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-black text-slate-700 transition hover:bg-slate-100"
                      >
                        + Manual Call
                      </button>
                    </div>
                    <div className="mt-2 text-[10px] font-semibold leading-4 text-slate-500">
                      WAV, MP3, M4A, AAC • เลือกหลายไฟล์พร้อมกันได้
                    </div>
                  </div>

                  {callLogs.length ? (
                    <div className="space-y-3">
                      {nameCaseRecordings(callLogs).map((call, index) => {
                        const playableUrl = call.localPreviewUrl || call.recordingUrl || "";
                        return (
                          <div key={call.id} className="relative rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                            <button
                              type="button"
                              onClick={() => removeCallLog(call.id)}
                              title="ลบ Call นี้"
                              aria-label={`ลบ Call ${index + 1}`}
                              className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-lg font-black leading-none text-rose-700 transition hover:bg-rose-100"
                            >
                              ×
                            </button>
                            <div className="mb-3 min-w-0 pr-10">
                              <div className="text-sm font-black text-slate-950">Call {index + 1}</div>
                              <div
                                className="mt-0.5 truncate text-[11px] font-semibold text-slate-500"
                                title={call.recordingName || "ยังไม่มี Voice Recording"}
                              >
                                {call.recordingName || "ยังไม่มี Voice Recording"}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <label className="col-span-2 min-w-0">
                                <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Phone Number</span>
                                <input
                                  value={call.phoneNumber}
                                  onChange={(event) => updateCallLog(call.id, { phoneNumber: event.target.value })}
                                  className={`${inputClass} min-w-0`}
                                  placeholder="เช่น 0966541149"
                                />
                              </label>

                              <label className="min-w-0">
                                <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Call Type</span>
                                <select
                                  value={call.direction}
                                  onChange={(event) => updateCallLog(call.id, { direction: event.target.value === "Inbound" ? "Inbound" : "Outbound" })}
                                  className={`${inputClass} min-w-0 px-2.5 text-[13px]`}
                                >
                                  <option value="Outbound">Outbound</option>
                                  <option value="Inbound">Inbound</option>
                                </select>
                              </label>

                              <label className="min-w-0">
                                <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Contact Type</span>
                                <select
                                  value={call.contactType || ""}
                                  onChange={(event) => {
                                    const value = event.target.value;
                                    updateCallLog(call.id, {
                                      contactType:
                                        value === "Customer" || value === "Rider" || value === "Merchant"
                                          ? value
                                          : undefined,
                                    });
                                  }}
                                  className={`${inputClass} min-w-0 px-2.5 text-[13px]`}
                                >
                                  <option value="">Select Type</option>
                                  <option value="Customer">Customer</option>
                                  <option value="Rider">Rider</option>
                                  <option value="Merchant">Merchant</option>
                                </select>
                              </label>

                              <label className="min-w-0">
                                <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Duration</span>
                                <input
                                  value={call.duration}
                                  onChange={(event) => updateCallLog(call.id, { duration: event.target.value })}
                                  className={`${inputClass} min-w-0 px-2.5 text-[13px]`}
                                  placeholder="เช่น 03:42"
                                />
                              </label>

                              <label className="min-w-0">
                                <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Call Date</span>
                                <input
                                  type="date"
                                  value={call.callDate}
                                  onChange={(event) => updateCallLog(call.id, { callDate: event.target.value })}
                                  className={`${inputClass} min-w-0 px-2 text-[12px]`}
                                />
                              </label>

                              <label className="col-span-2 min-w-0">
                                <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Call Time</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={call.callTime}
                                  onChange={(event) => updateCallLog(call.id, { callTime: normalizeCallTimeTyping(event.target.value) })}
                                  className={`${inputClass} min-w-0 px-2 text-[13px] font-bold tabular-nums`}
                                  placeholder="10:33:15"
                                  maxLength={8}
                                />
                              </label>

                              <label className="col-span-2 min-w-0">
                                <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Note</span>
                                <input
                                  value={call.note || ""}
                                  onChange={(event) => updateCallLog(call.id, { note: event.target.value })}
                                  className={`${inputClass} min-w-0`}
                                  placeholder="หมายเหตุเพิ่มเติม (ถ้ามี)"
                                />
                              </label>
                            </div>

                            <div className="mt-3 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50 p-4">
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="inline-flex cursor-pointer items-center rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-black text-white transition hover:bg-emerald-800">
                                  {call.recordingUrl ? "Replace Voice" : "Attach Voice"}
                                  <input
                                    data-storage-upload="disabled"
                                    type="file"
                                    accept="audio/*,.wav,.mp3,.m4a,.aac"
                                    className="hidden"
                                    onChange={(event) => {
                                      void handleCallRecordingFile(call.id, event.target.files?.[0] || null);
                                      event.currentTarget.value = "";
                                    }}
                                  />
                                </label>
                                <span className="text-xs font-semibold text-slate-600">
                                  WAV, MP3, M4A, AAC • ระบบจะอ่านวัน/เวลา/ประเภทสาย/เบอร์จากชื่อไฟล์เมื่ออ่านได้
                                </span>
                              </div>

                              {call.uploadStatus === "uploading" ? (
                                <div className="mt-3">
                                  <div className="flex items-center justify-between gap-3 text-xs font-black text-amber-700">
                                    <span>{call.uploadError || "กำลังอัปโหลด Voice Recording..."}</span>
                                    <span>{Math.max(0, Math.min(100, Math.round(call.uploadProgress || 0)))}%</span>
                                  </div>
                                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-amber-100">
                                    <div
                                      className="h-full rounded-full bg-amber-500 transition-all"
                                      style={{ width: `${Math.max(2, Math.min(100, Math.round(call.uploadProgress || 0)))}%` }}
                                    />
                                  </div>
                                </div>
                              ) : null}
                              {call.uploadStatus === "uploaded" ? (
                                <div className="mt-3 text-xs font-black text-emerald-700">Voice Recording uploaded</div>
                              ) : null}
                              {call.uploadStatus === "failed" ? (
                                <div className="mt-3 space-y-2">
                                  <div className="text-xs font-black text-rose-700">{call.uploadError || "อัปโหลดไฟล์เสียงไม่สำเร็จ"}</div>
                                  {call.recordingFile ? <button type="button" className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-black text-emerald-800" onClick={() => { void startCallRecordingUpload(call.id, call.recordingFile!).catch(() => {}); }}>ลองอัปโหลดอีกครั้ง</button> : null}
                                </div>
                              ) : null}

                              {playableUrl ? (
                                <div className="mt-3 rounded-xl border border-emerald-200 bg-white p-3">
                                  <audio
                                    controls
                                    controlsList="nodownload noplaybackrate"
                                    preload="metadata"
                                    src={playableUrl}
                                    className="w-full"
                                    onContextMenu={(event) => event.preventDefault()}
                                    onError={() => {
                                      if (!call.playbackRepairing && !call.playbackError) {
                                        void repairCallRecordingPlayback(call.id);
                                      }
                                    }}
                                  />
                                  <div className="mt-2 text-[11px] font-semibold text-slate-500">
                                    {call.recordingUrl && !call.recordingFile ? "บันทึกไฟล์เสียงในระบบแล้ว • ไม่มีปุ่ม Download" : "ตัวอย่างไฟล์จากเครื่อง • ยังไม่ได้บันทึกเสียงกับเคส"}
                                  </div>
                                  {call.playbackRepairing ? (
                                    <div className="mt-2 text-[11px] font-black text-amber-700">
                                      Preparing Audio Playback...
                                    </div>
                                  ) : null}
                                  {call.playbackError ? (
                                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] font-bold text-rose-700">
                                      <span>{call.playbackError}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          updateCallLog(call.id, { playbackError: "" });
                                          void repairCallRecordingPlayback(call.id);
                                        }}
                                        className="shrink-0 rounded-lg border border-rose-200 bg-white px-2 py-1 font-black"
                                      >
                                        ลองแก้ Playback
                                      </button>
                                    </div>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600">
                      ยังไม่มี Call Log — ถ้าเคสนี้ไม่มีการโทร ไม่ต้องเพิ่มข้อมูล
                    </div>
                  )}
                </div>
              </SectionCard>
            ) : null}
          </div>

          <div id="qa-evaluation-rubric" className="qa-evaluation-rubric space-y-5">
            {noCaseForMonth ? (
              <SectionCard label="Section C" title="Monthly Zero-Case Result">
                <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-sky-50 p-6">
                  <div className="text-[11px] font-black uppercase tracking-[0.18em] text-violet-700">
                    No Case Monthly Result
                  </div>
                  <div className="mt-3 text-3xl font-black text-slate-950">0 คะแนน · Grade {grade}</div>
                  <div className="mt-3 text-sm font-semibold leading-6 text-slate-600">
                    ไม่มีการสร้างเคสจำลองและไม่มีคะแนนรายหัวข้อ รายการนี้ใช้เพื่อแสดงผลเดือนที่ Agent ไม่มีเคสประเมินเท่านั้น
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-white bg-white px-4 py-3 shadow-sm">
                      <div className="text-[10px] font-black uppercase tracking-[0.15em] text-slate-500">Month</div>
                      <div className="mt-1 text-lg font-black text-slate-950">{selectedMonthKey}</div>
                    </div>
                    <div className="rounded-xl border border-white bg-white px-4 py-3 shadow-sm">
                      <div className="text-[10px] font-black uppercase tracking-[0.15em] text-slate-500">Case Count</div>
                      <div className="mt-1 text-lg font-black text-slate-950">0</div>
                    </div>
                  </div>
                </div>
              </SectionCard>
            ) : (
            <SectionCard label="Section C" title="Evaluation Rubric">
              <div className="mb-5 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-sky-50 px-5 py-4">
                <div className="text-xl font-black text-slate-950">QA Scoring Workbook</div>
                <div className="mt-1 text-sm leading-6 text-slate-600">
                  เลือกคะแนนและระบุเหตุผลแต่ละหัวข้อ ระบบคำนวณคะแนนรวมและ Grade อัตโนมัติ เลือก Tag ได้หลายรายการโดยไม่กระทบคะแนน
                </div>
              </div>

              <div className="space-y-5">
                {RUBRIC_GROUP_LABELS.map((group, groupIndex) => {
                  const groupTopics = topics.filter((topic) => topic.group === group.key);
                  const open = expandedGroups[group.key];
                  const groupScore = groupTopics.reduce((sum, topic) => sum + Number(scoreOf(topic) || 0), 0);
                  const groupMax = groupTopics.reduce((sum, topic) => sum + topic.max, 0);

                  return (
                    <div key={group.key} className="overflow-hidden rounded-[20px] border border-emerald-200 bg-white shadow-sm">
                      <button type="button" onClick={() => setExpandedGroups((current) => ({ ...current, [group.key]: !open }))} className="flex w-full flex-col gap-3 bg-gradient-to-r from-emerald-800 to-sky-800 px-5 py-4 text-left text-white sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-sm font-black text-emerald-800">{groupIndex + 1}</div>
                          <div>
                            <div className="text-base font-black">{group.title}</div>
                            <div className="mt-1 text-xs font-semibold text-emerald-100">{group.note}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="rounded-xl border border-white/25 bg-white/15 px-3 py-1.5 text-sm font-black">{groupScore}/{groupMax}</span>
                          <span className="text-lg font-black">{open ? "-" : "+"}</span>
                        </div>
                      </button>

                      {open ? (
                        <div className="bg-[#f8fbf8] p-4">
                          <div className="qa-evaluation-rubric-heading hidden rounded-t-xl border border-emerald-300 bg-[#217346] px-4 py-3 text-[11px] font-black uppercase tracking-[0.15em] text-white lg:grid lg:grid-cols-[74px_minmax(260px,1fr)_130px_80px]">
                            <div>Topic</div>
                            <div>Description</div>
                            <div>Score</div>
                            <div>Max</div>
                          </div>
                          <div className="overflow-hidden rounded-xl border border-emerald-200 bg-white lg:rounded-t-none lg:border-t-0">
                            {groupTopics.map((topic, index) => {
                              const selectedScore = scoreOf(topic);
                              const tagKey = `${activeRubric.code}:${topic.code}`;
                              const availableIssueTags = issueTagCatalog.filter(
                                (tag) => tag.active && tag.topicCode === topic.code
                              );
                              const selectedIssueTags = topicState[topic.code]?.issueTags || [];
                              const issueTagRequired = selectedScore !== null && selectedScore < topic.max;
                              const issueTagMissing = requiresEvaluationIssueTag(selectedScore, topic.max, selectedIssueTags);
                              const removedIssueTags = issueTagCatalog.filter(
                                (tag) => !tag.active && tag.topicCode === topic.code
                              );
                              return (
                                <div key={topic.code} className={`border-b border-emerald-100 px-4 py-4 last:border-b-0 ${index % 2 === 0 ? "bg-white" : "bg-emerald-50/35"}`}>
                                  <div className="qa-evaluation-topic-row grid gap-3 lg:grid-cols-[74px_minmax(260px,1fr)_130px_80px] lg:items-start">
                                    <div>
                                      <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-400 lg:hidden">Topic</div>
                                      <div className="mt-1 inline-flex rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-black text-emerald-800 lg:mt-0">{topic.code}</div>
                                    </div>
                                    <div>
                                      <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-400 lg:hidden">Description</div>
                                      <div className="mt-1 text-sm font-bold leading-6 text-slate-950 lg:mt-0">{topic.title}</div>
                                    </div>
                                    <div className="block">
                                      <span className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-400 lg:hidden">Score</span>
                                      <select
                                        aria-label={`คะแนนหัวข้อ ${topic.code}`}
                                        value={selectedScore ?? ""}
                                        onChange={(event) => updateTopic(topic.code, { score: event.target.value === "" ? null : Number(event.target.value) })}
                                        className="mt-1 w-full rounded-lg border border-emerald-300 bg-white px-3 py-2.5 text-sm font-black text-slate-950 shadow-inner outline-none transition focus:border-emerald-700 focus:ring-4 focus:ring-emerald-100 lg:mt-0"
                                      >
                                        <option value="">- Select -</option>
                                        {scoreOptions(topic.max).map((score) => (
                                          <option key={score} value={score}>{score}</option>
                                        ))}
                                      </select>
                                      <div className={`mt-1 text-[11px] font-bold ${selectedScore === null ? "text-amber-700" : "text-emerald-700"}`}>
                                        {selectedScore === null ? `Score not selected / ${topic.max}` : `Score ${selectedScore}/${topic.max}`}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-400 lg:hidden">Max</div>
                                      <div className="mt-1 inline-flex rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-black text-slate-700 lg:mt-0">{topic.max}</div>
                                    </div>
                                  </div>
                                  <div className={`qa-evaluation-tags mt-4 border-t pt-4 ${issueTagMissing ? "border-rose-300" : "border-slate-100"}`}>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-xs font-bold text-slate-600">Tag ประเด็นที่พบ {issueTagRequired ? <span className="text-rose-700">* จำเป็น</span> : null}</span>
                                      <div className="flex flex-wrap items-center gap-2">
                                        {selectedIssueTags.length ? <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800">เลือก {selectedIssueTags.length}</span> : null}
                                        <button type="button" aria-pressed={Boolean(issueTagManaging[tagKey])} aria-expanded={Boolean(issueTagManaging[tagKey])} aria-controls={`qa-evaluation-tag-tools-${topic.code}`} onClick={() => setIssueTagManaging((current) => ({ ...current, [tagKey]: !current[tagKey] }))} className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600">
                                          {issueTagManaging[tagKey] ? "เสร็จ" : "จัดการ Tag"}
                                        </button>
                                      </div>
                                    </div>
                                    <div className="qa-evaluation-tag-list mt-2 flex flex-wrap gap-2">
                                      {availableIssueTags.length ? availableIssueTags.map((tag) => {
                                        const selected = selectedIssueTags.some(
                                          (value) => normalizeEvaluationIssueTagName(value) === tag.normalizedName
                                        );
                                        return (
                                          <span key={tag.id} className="inline-flex max-w-full items-center gap-1">
                                            <button
                                              type="button"
                                              aria-pressed={selected}
                                              aria-label={`${selected ? "เอา" : "เลือก"} Tag ${tag.name} ${selected ? "ออกจากเคส" : "ใช้ในเคส"}`}
                                              onClick={() => toggleIssueTag(topic.code, tag.name)}
                                              className={`qa-evaluation-tag inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold leading-5 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                                                selected
                                                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                                                  : "border-slate-200 bg-slate-50/60 text-slate-600 hover:border-emerald-300 hover:bg-emerald-50/60 hover:text-emerald-900"
                                              }`}
                                            >
                                              {selected ? <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2"><path d="m3 8 3 3 7-7" /></svg> : null}
                                              <span>{tag.name}</span>
                                            </button>
                                            {issueTagManaging[tagKey] ? (
                                              <button type="button" aria-label={`ลบ Tag ${tag.name} จากคลัง`} disabled={Boolean(issueTagChanging[tag.id])} onClick={() => void changeIssueTagAvailability(topic, tag, false)} className="h-7 w-7 rounded-full border border-rose-200 bg-white text-base font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                                                {issueTagChanging[tag.id] ? "…" : "×"}
                                              </button>
                                            ) : null}
                                          </span>
                                        );
                                      }) : (
                                        <span className="text-xs text-slate-500">ยังไม่มี Tag · กดจัดการ Tag เพื่อเพิ่ม</span>
                                      )}
                                    </div>

                                    {issueTagMissing ? <p role="status" className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">กรุณาเลือก Tag อย่างน้อย 1 รายการ เนื่องจาก Topic นี้ได้รับคะแนนไม่เต็ม</p> : null}

                                    {selectedIssueTags.some(
                                      (name) => !availableIssueTags.some((tag) => tag.normalizedName === normalizeEvaluationIssueTagName(name))
                                    ) ? (
                                      <div className="mt-2 flex flex-wrap gap-2">
                                        {selectedIssueTags
                                          .filter((name) => !availableIssueTags.some((tag) => tag.normalizedName === normalizeEvaluationIssueTagName(name)))
                                          .map((name) => (
                                            <button
                                              key={name}
                                              type="button"
                                              aria-pressed="true"
                                              onClick={() => toggleIssueTag(topic.code, name)}
                                              className="qa-evaluation-tag inline-flex max-w-full items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-left text-xs font-semibold leading-5 text-emerald-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
                                            >
                                              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2"><path d="m3 8 3 3 7-7" /></svg>
                                              <span>{name}</span>
                                            </button>
                                          ))}
                                      </div>
                                    ) : null}

                                    {issueTagManaging[tagKey] ? (
                                      <div id={`qa-evaluation-tag-tools-${topic.code}`} className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                                        <div className="qa-evaluation-tag-create grid gap-2">
                                          <input
                                            aria-label={`เพิ่ม Tag สำหรับหัวข้อ ${topic.code}`}
                                            value={issueTagDrafts[tagKey] || ""}
                                            onChange={(event) => {
                                              setIssueTagDrafts((current) => ({ ...current, [tagKey]: event.target.value }));
                                              setIssueTagMessages((current) => ({ ...current, [tagKey]: "" }));
                                            }}
                                            onKeyDown={(event) => {
                                              if (event.key !== "Enter") return;
                                              event.preventDefault();
                                              void addIssueTag(topic);
                                            }}
                                            placeholder="พิมพ์ชื่อ Tag ที่ต้องการเพิ่ม..."
                                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => void addIssueTag(topic)}
                                            disabled={Boolean(issueTagSaving[tagKey])}
                                            className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                                          >
                                            {issueTagSaving[tagKey] ? "กำลังเพิ่ม..." : "+ เพิ่ม Tag"}
                                          </button>
                                        </div>
                                        <p className="mt-2 text-xs leading-5 text-slate-500">ลบชื่อที่สร้างผิดออกจากรายการใช้ซ้ำได้ ข้อมูล Tag ในเคสเก่าจะยังอยู่</p>
                                        {removedIssueTags.length ? (
                                          <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                                            <div className="text-xs font-bold text-slate-600">Tag ที่ลบ</div>
                                            {removedIssueTags.map((tag) => (
                                              <div key={tag.id} className="flex flex-wrap items-center gap-2 text-xs">
                                                <span className="font-semibold text-slate-500">{tag.name}</span>
                                                <button type="button" aria-label={`คืน Tag ${tag.name} เข้าคลัง`} disabled={Boolean(issueTagChanging[tag.id])} onClick={() => void changeIssueTagAvailability(topic, tag, true)} className="rounded-md border border-slate-200 bg-white px-2 py-1 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{issueTagChanging[tag.id] ? "กำลังคืน..." : "คืน Tag"}</button>
                                              </div>
                                            ))}
                                          </div>
                                        ) : null}
                                    </div>
                                    ) : null}
                                    {issueTagMessages[tagKey] ? (
                                      <p role="status" className={`mt-2 text-xs font-bold ${issueTagMessages[tagKey].startsWith("เพิ่ม Tag “") || issueTagMessages[tagKey].includes("เลือก Tag เดิม") || issueTagMessages[tagKey].startsWith("ลบ Tag “") || issueTagMessages[tagKey].startsWith("คืน Tag “") ? "text-emerald-700" : "text-rose-700"}`}>
                                        {issueTagMessages[tagKey]}
                                      </p>
                                    ) : null}
                                  </div>
                                  <label className="qa-evaluation-reason mt-4 block">
                                    <span className="mb-2 block text-xs font-bold text-slate-600">Assessment Reason</span>
                                    <RichTextEditor
                                      value={topicState[topic.code]?.reason || ""}
                                      onChange={(reason) => updateTopic(topic.code, { reason })}
                                      editorLabel={`Assessment Reason · ${topic.code}`}
                                      preserveWhitespace
                                      imageCaseId={normalizeCaseId(caseId).toUpperCase()}
                                      onImagePaste={(file) => pasteAssessmentImage(file, topic.code)}
                                      onImageBusyChange={assessmentImageBusyChanged}
                                      minHeight={108}
                                      placeholder="ระบุเหตุผลการประเมินหัวข้อนี้..."
                                    />
                                  </label>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </SectionCard>
            )}
          </div>

          <div id="qa-evaluation-summary" className="qa-evaluation-summary space-y-6">
            <div className="overflow-hidden rounded-[24px] border border-emerald-200 bg-white shadow-[0_20px_48px_rgba(15,118,110,0.14)]">
              <div className="bg-gradient-to-br from-emerald-800 via-emerald-700 to-sky-700 px-6 py-6 text-white">
                <div className="text-[11px] font-black uppercase tracking-[0.22em] text-emerald-100">Live Score</div>
                <div className="mt-5 flex items-end gap-2">
                  <div className="text-6xl font-black leading-none">{criticalError ? 0 : finalScore}</div>
                  <div className="pb-2 text-2xl font-black text-white/80">/{activeRubric.totalScore}</div>
                </div>
                <div className="mt-4 flex items-center justify-between rounded-xl border border-white/20 bg-white/10 px-4 py-3">
                  <span className="text-sm font-bold text-white/85">Current Grade</span>
                  <span className="text-3xl font-black">{grade}</span>
                </div>
              </div>

              <div className="space-y-4 p-5">
                <div>
                  <div className="flex items-center justify-between text-sm font-black text-slate-700">
                    <span>Completion</span>
                    <span>{completionPct}%</span>
                  </div>
                  <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-600" style={{ width: `${completionPct}%` }} />
                  </div>
                  <div className="mt-2 text-xs font-semibold text-slate-500">
                    {noCaseForMonth
                      ? "No Case monthly result is ready to submit"
                      : `${completedTopics}/${topics.length} topic score(s) selected`}
                  </div>
                </div>

                {noCaseForMonth ? (
                  <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-xs font-bold leading-5 text-violet-900">
                    คะแนนถูกกำหนดเป็น 0 และ Grade {grade} ตามเกณฑ์เดือน {selectedMonthKey}
                  </div>
                ) : missingScoreTopics.length ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold leading-5 text-amber-900">
                    Score required before Save Draft / Submit: {missingScoreText}
                  </div>
                ) : missingIssueTagTopics.length ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold leading-5 text-rose-800">
                    Tag required before Submit: {missingIssueTagText}
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900">
                    All topic scores selected.
                  </div>
                )}

                {!noCaseForMonth ? (
                <label className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                  <span className="text-sm font-black text-amber-900">Critical Error</span>
                  <input type="checkbox" checked={criticalError} onChange={(event) => setCriticalError(event.target.checked)} className="h-5 w-5 accent-rose-600" />
                </label>
                ) : null}

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">Status</div>
                    <div className="mt-1 text-sm font-black text-slate-950">{evaluationStatusLabel(evaluationStatus, Boolean(activeSubmittedRecordId), Boolean(selectedAgentOption) && !draftSavedAt)}</div>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-700">QA Scheme</div>
                    <div className="mt-1 text-sm font-black text-emerald-900">{activeRubric.code}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={saveDraft}
                  disabled={draftQueueLoading || inlineImageUploads > 0}
                  className="w-full rounded-xl border border-emerald-300 bg-white px-5 py-3.5 text-sm font-black text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  Save Draft
                </button>
              </div>
            </div>

            <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
              <div className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-500">Preview RawData Row</div>
              <div className="mt-4 max-h-[360px] overflow-auto rounded-xl border border-slate-200">
                {Object.entries(previewColumns).slice(0, 22).map(([key, value], index) => (
                  <div key={key} className={`qa-evaluation-raw-row grid grid-cols-[130px_1fr] border-b border-slate-200 last:border-b-0 ${index % 2 === 0 ? "bg-white" : "bg-slate-50"}`}>
                    <div className="bg-slate-100 px-3 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">{displayFieldLabel(key)}</div>
                    <div className="break-words px-3 py-2 text-xs font-bold text-slate-800">{String(value)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        </div>
        </>
        ) : null}
      </div>
      {workspaceView === "form" ? <StickyNotePopup owner={stickyNoteOwner} onOpenChange={(isOpen) => {
        setStickyNoteOpen(isOpen);
        if (!isOpen) setStickyNoteTabToClose(null);
      }}>
              <div className="mb-3 flex items-center gap-2 border-b border-amber-200 pb-3" data-sticky-note-tabs="true">
                <div role="tablist" aria-label="Sticky Note Tabs" className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1">
                  {stickyNotes.notes.map(note => {
                    const selected = note.id === stickyNotes.activeNoteId;
                    const noteNumber = note.id.replace("note-", "");
                    return (
                      <div
                        role="presentation"
                        key={note.id}
                        className={`flex shrink-0 items-center rounded-t-xl border transition ${selected
                          ? "border-amber-400 bg-amber-100 text-amber-950 shadow-sm"
                          : "border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-200 hover:bg-amber-50"}`}
                      >
                        <button
                          type="button"
                          role="tab"
                          id={`sticky-tab-${note.id}`}
                          aria-controls="sticky-note-editor-panel"
                          aria-selected={selected}
                          onClick={() => selectStickyNoteTab(note.id)}
                          className="px-3 py-2.5 text-sm font-semibold"
                        >
                          Note {noteNumber}
                        </button>
                        <button
                          type="button"
                          aria-label={`ปิด Note ${noteNumber}`}
                          title={`ปิด Note ${noteNumber}`}
                          onClick={() => setStickyNoteTabToClose(note.id)}
                          className="mr-1 grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition hover:bg-rose-100 hover:text-rose-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-500"
                        >
                          <span aria-hidden="true">×</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={addStickyNoteTab}
                  aria-label="เพิ่ม Note ใหม่"
                  title="เพิ่ม Note ใหม่"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-amber-400 bg-amber-50 text-2xl font-semibold text-amber-900 transition hover:bg-amber-100"
                >
                  +
                </button>
              </div>
              {stickyNoteTabToClose ? (
                <div role="alert" className="mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3" data-sticky-note-close-confirmation="true">
                  <p className="text-sm font-bold text-rose-900">ยืนยันปิด Note {stickyNoteTabToClose.replace("note-", "")}?</p>
                  <p className="mt-1 text-xs leading-5 text-rose-800">
                    การปิดแท็บจะลบข้อความภายใน Note นี้ หากยืนยันแล้วไม่สามารถกู้คืนได้
                    {stickyNotes.notes.length === 1 ? " และระบบจะสร้าง Note 1 ว่างไว้แทน" : ""}
                  </p>
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => setStickyNoteTabToClose(null)}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                      ยกเลิก
                    </button>
                    <button type="button" onClick={confirmCloseStickyNoteTab}
                      className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800">
                      ยืนยันปิด Note
                    </button>
                  </div>
                </div>
              ) : null}
              <div id="sticky-note-editor-panel" role="tabpanel" aria-labelledby={`sticky-tab-${stickyNotes.activeNoteId}`}>
                <RichTextToolbar editorId="qa-evaluation-sticky-note" compact className="sticky top-0 z-10 mb-3 rounded-xl border border-slate-200" />
                <div className="space-y-3">
                  <RichTextEditor
                    key={stickyNotes.activeNoteId}
                    id="qa-evaluation-sticky-note"
                    value={stickyNote}
                    onChange={(nextNote) => {
                      const next: StickyNoteTabs = {
                        ...stickyNotes,
                        notes: stickyNotes.notes.map(note =>
                          note.id === stickyNotes.activeNoteId ? {...note, content: nextNote} : note
                        ),
                      };
                      updateStickyNotes(next);
                    }}
                    minHeight={180}
                    tone="amber"
                    editorLabel={`Note ${stickyNotes.activeNoteId.replace("note-", "")}`}
                    placeholder="วางข้อความที่ใช้บ่อย หรือร่างคำตอบไว้ตรงนี้..."
                  />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => void saveStickyNoteNow()}
                    className="flex-1 rounded-xl bg-amber-500 px-4 py-3 text-sm font-black text-slate-950 transition hover:bg-amber-400"
                  >
                    Save Note
                  </button>
                  <button
                    type="button"
                    onClick={copyStickyNote}
                    className="flex-1 rounded-xl bg-slate-950 px-4 py-3 text-sm font-black text-white transition hover:bg-slate-800"
                  >
                    Copy Note
                  </button>
                  <button
                    type="button"
                    onClick={clearStickyNote}
                    className="rounded-xl border border-rose-200 bg-white px-4 py-3 text-sm font-black text-rose-700 transition hover:bg-rose-50"
                  >
                    Clear
                  </button>
                </div>
                {stickyNoteMessage ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
                    {stickyNoteMessage}
                  </div>
                ) : null}
                </div>
              </div>
      </StickyNotePopup> : null}
      {submitPreview ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 px-4 py-8 backdrop-blur-sm">
          <div className="mx-auto max-w-[1180px] overflow-hidden rounded-[28px] border border-white/30 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.35)]">
            <div className="flex flex-col gap-4 bg-gradient-to-r from-slate-950 via-emerald-900 to-sky-800 px-6 py-5 text-white lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-100">Submit Preview</div>
                <div className="mt-1 text-2xl font-black">
                  {submitPreview.record.evaluationType === "no_case_month"
                    ? "Monthly No Case Result"
                    : "Case Detail Template"}
                </div>
                <div className="mt-1 text-sm font-semibold text-white/75">Review this document before saving the evaluation.</div>
              </div>
              <div className="rounded-2xl border border-white/25 bg-white/10 px-5 py-3 text-right">
                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-100">PDF Button</div>
                <div className="mt-1 text-lg font-black">{submitPreview.record.pdfButtonLabel}</div>
              </div>
            </div>

            <div className="bg-[#f5f8f3] p-5">
              {isTestCaseEvaluation(submitPreview.record) ? <div className="mb-4"><TestCaseNotice /></div> : null}
              <div className="rounded-[22px] border border-slate-200 bg-white p-6 shadow-sm">
                <div className="border-b border-slate-200 pb-4">
                  <div className="text-3xl font-black text-slate-950">Case Detail</div>
                  <div className="mt-1 text-sm font-semibold text-slate-500">Generated from QA Evaluation Form after final confirmation.</div>
                </div>

                <div className="mt-5 grid gap-4 lg:grid-cols-3">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Agent</div>
                    <div className="mt-1 text-lg font-black text-slate-950">{submitPreview.record.agentName || "-"}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Month / Case Date</div>
                    <div className="mt-1 text-lg font-black text-slate-950">{formatThaiDate(submitPreview.record.auditDate) || "-"}</div>
                  </div>
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-700">
                      {submitPreview.record.evaluationType === "no_case_month" ? "Result Type" : "Case ID"}
                    </div>
                    <div className="mt-1 text-lg font-black text-emerald-950">
                      {submitPreview.record.evaluationType === "no_case_month"
                        ? "No Case"
                        : submitPreview.record.caseId}
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_160px_120px]">
                  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Critical Error</div>
                    <div className="mt-1 text-base font-black text-slate-950">{submitPreview.record.criticalError ? "YES" : "NO"}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Customer Inquiry</div>
                    <div className="mt-1 line-clamp-3 text-sm font-semibold leading-6 text-slate-800">{submitPreview.record.inquiry || "-"}</div>
                  </div>
                  <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-center">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-sky-700">Final Score</div>
                    <div className="mt-1 text-3xl font-black text-sky-950">{submitPreview.record.finalScore}</div>
                  </div>
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-center">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-700">Grade</div>
                    <div className="mt-1 text-3xl font-black text-amber-950">{submitPreview.record.grade}</div>
                  </div>
                </div>

                <div className="mt-4 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                  <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Case Description</div>
                  <RichTextContent value={submitPreview.record.caseDescription} className="mt-2 whitespace-pre-line text-sm font-semibold leading-6 text-slate-800" />
                </div>

                <div className="mt-4 rounded-2xl border border-violet-200 bg-violet-50/60 px-4 py-3">
                  <div className="text-[10px] font-black uppercase tracking-[0.18em] text-violet-700">Process ที่ใช้เทียบ</div>
                  <ProcessReferenceDisplay value={submitPreview.record.processReference} className="mt-2" />
                </div>

                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Case URL</div>
                    <div className="mt-2 break-all text-sm font-semibold text-sky-800">{submitPreview.record.caseUrl || "-"}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                    <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Evidence URL / PDF / Image</div>
                    <div className="mt-2 space-y-1">
                      {submitPreview.record.evidenceUrls.length ? submitPreview.record.evidenceUrls.slice(0, 4).map((url, index) => (
                        <div key={`${url}-${index}`} className="break-words text-sm font-semibold text-sky-800">{evidenceUrlDisplayLabel(url, index)}</div>
                      )) : <div className="text-sm font-semibold text-slate-500">-</div>}
                    </div>
                  </div>
                </div>

                {submitPreview.record.evaluationType === "no_case_month" ? (
                  <div className="mt-5 rounded-2xl border border-violet-200 bg-violet-50 px-5 py-4 text-sm font-semibold leading-6 text-violet-900">
                    เดือนนี้ไม่มีเคสสำหรับประเมิน ระบบจะบันทึกคะแนน 0, Grade {submitPreview.record.grade} และจำนวนเคส 0 โดยไม่สร้าง Case ID
                  </div>
                ) : (
                <div className="mt-5 overflow-hidden rounded-2xl border border-emerald-300 bg-white">
                  <div className="grid grid-cols-[80px_minmax(240px,1fr)_90px_80px_90px_120px] bg-[#217346] px-4 py-3 text-[11px] font-black uppercase tracking-[0.13em] text-white">
                    <div>Topic</div>
                    <div>Description</div>
                    <div>Score</div>
                    <div>Max</div>
                    <div>Score %</div>
                    <div>Status</div>
                  </div>
                  <div className="max-h-[420px] overflow-auto">
                    {submitPreview.record.topics.map((topic, index) => {
                      const pct = topic.max ? Math.round((topic.score / topic.max) * 100) : 0;
                      const status = pct >= 90 ? "Excellent" : pct >= 80 ? "Good" : pct >= 70 ? "Watch" : "Focus";
                      return (
                        <div key={topic.code} className={`${index % 2 === 0 ? "bg-white" : "bg-emerald-50/35"} border-b border-emerald-100`}>
                          <div className="grid grid-cols-[80px_minmax(240px,1fr)_90px_80px_90px_120px] px-4 py-3 text-sm">
                            <div className="font-black text-emerald-800">{topic.code}</div>
                            <div className="font-bold text-slate-950">{topic.title}</div>
                            <div className="font-black text-slate-950">{topic.score}</div>
                            <div className="font-bold text-slate-700">{topic.max}</div>
                            <div className="font-bold text-slate-700">{pct}%</div>
                            <div className="font-black text-emerald-800">{status}</div>
                          </div>
                          {topic.comment ? (
                            <div className="border-t border-emerald-100 px-4 py-3">
                              <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">Evaluation Comment</div>
                              <RichTextContent value={topic.comment} className="mt-1 whitespace-pre-line text-sm font-semibold leading-6 text-slate-700" />
                            </div>
                          ) : null}
                          {topic.issueTags?.length ? (
                            <div className="border-t border-amber-100 bg-amber-50/50 px-4 py-3">
                              <div className="text-[10px] font-black uppercase tracking-[0.16em] text-amber-800">Issue Tags</div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {topic.issueTags.map((tag) => (
                                  <span key={tag} className="rounded-full border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-amber-900">{tag}</span>
                                ))}
                              </div>
                            </div>
                          ) : null}
                          {topic.deductions?.length ? (
                            <div className="border-t border-amber-100 bg-amber-50/50 px-4 py-3 text-sm font-semibold text-amber-950">
                              <div className="font-black">จุดที่หัก</div>
                              {topic.deductions.map((entry) => (
                                <div key={entry.subtopic} className="mt-1 flex justify-between gap-4"><span>{entry.subtopic}</span><span className="shrink-0 font-black">-{entry.points} คะแนน</span></div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200 bg-white px-6 py-5 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => { setSubmitPreview(null); setDraftMessage("Submit canceled. You can continue editing before final submit."); }} className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-black text-slate-700 transition hover:bg-slate-50">
                Back to Edit
              </button>
              <button
                type="button"
                onClick={confirmSubmitEvaluation}
                disabled={submitInProgress || inlineImageUploads > 0}
                className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-black text-white shadow-[0_12px_24px_rgba(4,120,87,0.22)] transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
              >
                {submitInProgress ? "Submitting..." : "OK, Confirm Submit"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
