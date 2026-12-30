import { finalMonthCloseout } from "./lib/december2026Closeout.mjs";
import CaseHistoryDrawer from "./CaseHistoryDrawer";
import { namedRecordingCalls } from "./audioRecordingNames.js";
import { isFirestoreQuotaError, firestoreReadWaitMs, assertFirestoreReadAllowed, noteFirestoreReadError, isFirestoreReadDiagnosticsEnabled, setFirestoreReadDiagnosticsEnabled, getFirestoreReadDiagnostics } from "./firestoreReadPolicy";
import { readDashboardRecoverySnapshot, readDashboardRecoverySnapshotForView, readPersonalDashboardRecovery, readOwnerDashboardRecovery, saveDashboardRecoverySnapshot } from "./dashboardRecoveryCache";
import { useEvaluationActivity, EvaluationActivityUnavailable } from "./EvaluationActivityContext";
import { evaluationCaseBlocked, withEvaluationActivity, evaluationScopeHold, normalizeEvaluationActivity, type EvaluationActivity } from "./evaluationActivity";
import { fetchQaCentralRecovery, filterQaRecoveryReport } from "./qaCentralRecovery";
import { assertEvaluationCaseVisible, assertEvaluationScopeComplete } from "./evaluationEditingStore";
import { WORKFLOW_STATUS, workflowStatusTone, workflowStatusTextTone } from "./workflowStatusLabels";
import { getAppealTopicDecision, appealTopicIssueTags, appealIssueTagsChanged, type AppealIssueTagFields, type AppealDecision, type AppealTopicDecision } from "./appealReview";
import { AppealEvidencePicker, AppealEvidenceGallery, EvidenceWatermarkOverlay, type AppealEvidenceImage } from "./AppealEvidence";
import { appealEvidenceStartIndex } from "./appealEvidenceNaming";
import { WeekdayDashboardLayout } from "./WeekdayScene";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import VoiceRecordingPlayer from "./VoiceRecordingPlayer";
import QaAudioDownload from "./QaAudioDownload";
import { createPortal } from "react-dom";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import { registerTHSarabunNew } from "./THSarabunNew-jsPDF";
import { generateOfficialCaseDetailPdf } from "./caseDetailOfficialPdf";
import { generateCasePdfWithAppealHistory } from "./caseAppealPdfAddon";
import AppealActionTimeline from "./AppealActionTimeline";
import type { AppealAction } from "./appealActionHistory";
import { generateBulkCaseDetailPdf } from "./bulkCaseDetailPdf";
import { RichTextContent, richTextToPlainText } from "./richText";
import { type UsageLogEvent } from "./usageLog";
import { fetchAppealEvents, writeAppealEvent } from "./appealStore";
import { CASE_APPEAL_REQUEST_TYPES, CASE_APPEAL_OVERRIDE_TYPES, partitionCaseAppealEvents } from "./appealCaseEventsPartition";
import { useMonthlyResultLock } from "./useMonthlyResultLock";
import { MonthlyResultLockedError, MonthlyResultLockCheckError } from "./monthlyResultLockStore";
import { getAppealScoreHold, withAppealScoreState, nextAppealScoreDeadline, type AppealScoreState } from "./pendingAppealScore";
import {
  decodeQaRecoveryEvaluationRows,
  fetchStoredEvaluations,
  readCachedEvaluationsForDisplay,
  getEvaluationLastUpdatedAt,
  getOriginalEvaluationTimestamp,
  getStoredEvaluationMonthKey,
  isNoCaseEvaluation,
  isTestCaseEvaluation,
  excludeTestEvaluations,
  type StoredEvaluation,
  type StoredEvaluationCallLog,
} from "./evaluationStore";
import { appealAdditionalDeadline, buildAppealRequests } from "./AppealRequestsMockup";
import { appealWorkflowStatus, appealWorkflowLabel } from "./appealWorkflow";
import { buildAppealCaseOverrides } from "./AppealOverrideMockup";
import { isLateAppealOpen, lateAppealTimeRemaining } from "./lateAppealPolicy";
import PageHero from "./PageHero";
import { FestivalMetricIcon } from "./festivalThemes/Festival";
import CaseRecordFilterButtons from "./CaseRecordFilterButtons";
import CaseRecordingIndicators from "./CaseRecordingIndicators";
import { filterCaseRecords, filterCaseVoiceRecordings, hasCaseVoiceRecording, isAppealCaseRecord, type CaseRecordFilter, type CaseRecordingFilter } from "./caseRecordFilter";
import TestCaseBadge from "./TestCaseBadge";
import CaseWatermarks from "./CaseWatermarks";
import { isStampedEvidenceUrl } from "./evidenceWatermark";
import CaseAppealHeaderAction from "./CaseAppealHeaderAction";
import LoadingMascot from "./LoadingMascot";
import { fetchCachedStaticResponse } from "./staticFileCache";
import {
  getIncentivePolicyKey,
  getIncentiveByGrade,
  scoreToGrade,
  type Grade,
  type IncentiveResult,
} from "./lib/scoreIncentivePolicy";
import { canonicalAgentIdentityKey, canonicalizeAgentName, isSameCanonicalAgent, JIRAPONG_AGENT_NAME } from "./lib/agentIdentity";
import { resolveCaseAgentTeam, type CaseAgentDirectoryEntry } from "./lib/caseAgentTeam";
import { calculateMonthlyKpi, selectMonthlyKpiCases } from "./lib/monthlyKpi";
import { getCaseDetailTopicTitle } from "./lib/rubricVersions";
import { fetchStoredRolePermissions } from "./userRoleStore";
import { ProcessReferenceDisplay } from "./processLibrary";
import { type DeductionTag } from "./lib/evaluation/deductionTags";
import { buildEvidencePreviewPdf, downloadEvidenceUrl } from "./evidencePreviewPdf";
// process-library-v65
// evaluation-last-updated-v87-dashboard
// evaluation-last-updated-v89-layout-dashboard
// evaluation-last-updated-v87-compat

type ReviewStatus = "Original" | "Revised";

type Topic = {
  code: string;
  label: string;
  score: number;
  max: number;
  pct: number;
  deductions?: DeductionTag[];
  issueTags?: string[];
  comment?: string;
  appealReason?: string;
  evidenceImages?: AppealEvidenceImage[];
  qaEvidenceImages?: AppealEvidenceImage[];
};

type AppealReviewedTopic = Topic & {
  decision?: AppealTopicDecision;
  appealReason?: string;
};

type CaseItem = AppealScoreState & {
  isTestCase?: boolean;
  criticalError?: boolean;
  hasAppealHistory?: boolean;
  key: string;
  evaluationKey: string;
  qaScheme?: string;
  agent: string;
  sourceAgentName?: string;
  seniorName?: string;
  supervisorName?: string;
  teamName?: string;
  signatureComment?: string;
  targetUsername?: string;
  evaluatorName?: string;
  caseDate?: string;
  evaluationAuditDate?: string;
  auditDate: string;
  auditDateObj: Date | null;
  auditTimestamp: string;
  lastUpdatedAt?: string;
  monthKey: string;
  monthLabel: string;
  weekLabel: string;
  caseId: string;
  rawDataSourceName?: string;
  rawDataFileName?: string;
  caseUrl?: string;
  waitingTime?: string;
  serviceTime?: string;
  inquiryTh: string;
  inquiryEn: string;
  caseDescription?: string;
  processReference?: string;
  caseImageUrl?: string;
  casePdfUrl?: string;
  casePdfOriginalUrl?: string;
  casePdfRevisedUrl?: string;
  audioEvaluationId?: string;
  callLogs?: StoredEvaluationCallLog[];
  finalScore: number;
  previousScore?: number;
  grade: Grade;
  reviewStatus: ReviewStatus;
  topics: Topic[];
  revisedTopics?: Topic[] | null;
  displayRevisedTopicCodes?: string[];
  appealStatus?: AppealDecision;
  appealReviewSummary?: string;
  appealSubmittedAt?: string;
  appealAdditionalOpenedAt?: string;
  appealAdditionalSubmittedAt?: string;
  appealAdditionalReviewedAt?: string;
  appealAdditionalActive?: { expiresAt: string; submitted: boolean } | null;
  appealReviewedAt?: string;
  appealSubmittedBy?: string;
  appealReviewedBy?: string;
  // appeal-review-reset-datetime-v54-dashboard
  appealRequestId?: string;
  appealReviewedTopics?: AppealReviewedTopic[] | null;
  appealActionHistory?: AppealAction[];
};

type AppealDraftTopic = AppealIssueTagFields & {
  evidenceImages?: AppealEvidenceImage[];
  code: string;
  label: string;
  score: number;
  max: number;
  comment?: string;
  wantsAppeal: boolean;
  appealReason: string;
};

// data-dashboard-workbook-cache-v155
type DashboardWorkbookCacheV155 = {
  accountScope: string;
  cacheKey: string;
  cases: CaseItem[];
  noCaseEvaluations: StoredEvaluation[];
  appealMergeCount: number;
  cachedAt: number;
};

let dashboardWorkbookCacheV155: DashboardWorkbookCacheV155 | null = null;

type TopicSummary = {
  code: string;
  label: string;
  avgScore: string;
  max: number;
  pct: string;
};

type Summary = {
  averageDisplay: string;
  gradeCounts: Record<Grade, number>;
  topicPerformance: TopicSummary[];
};

type AppealMergeItem = {
  caseId: string;
  finalScore?: number;
  previousScore?: number;
  reviewStatus?: ReviewStatus;
  revisedTopics: Topic[];
  displayRevisedTopicCodes: string[];
  submittedAt?: string;
  reviewedAt?: string;
  submittedBy?: string;
  reviewedBy?: string;
  reviewSummary?: string;
  reviewedTopics?: Topic[];
  status?: AppealDecision;
  source?: "excel" | "firebase";
};

type AppealOutcomeItem = {
  caseId: string;
  status: AppealDecision;
  reviewSummary: string;
  submittedAt: string;
  additionalOpenedAt: string;
  additionalSubmittedAt: string;
  additionalReviewedAt: string;
  reviewedAt: string;
  submittedBy: string;
  reviewedBy: string;
  requestId: string;
  reviewedTopics: Topic[];
  actionHistory: AppealAction[];
};

type AppealTimelineItem = {
  caseId: string;
  submittedAt: string;
  reviewedAt: string;
};



function downloadGeneratedPdfFile(result: { blob: Blob; fileName: string }) {
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = result.fileName || "Original_QA_Report.pdf";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function isAppealTopicChanged(topic: AppealIssueTagFields & { score?: number; revisedScore?: number | string; revisedComment?: string }) {
  const revisedScore =
    topic.revisedScore !== null &&
    topic.revisedScore !== "" &&
    !Number.isNaN(Number(topic.revisedScore))
      ? Number(topic.revisedScore)
      : undefined;
  const originalScore = Number(topic.score ?? 0);
  const scoreChanged = revisedScore !== undefined && Math.abs(revisedScore - originalScore) > 0.0001;
  const commentChanged = String(topic.revisedComment || "").trim() !== "";
  return scoreChanged || commentChanged || appealIssueTagsChanged(topic);
}

function normalizeAppealCaseId(value: unknown) {
  return String(value ?? "")
    .replace(/\s+/g, "")
    .trim()
    .toUpperCase();
}

function splitAppealCaseIds(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text) return [];

  const matchedIds = text.match(/[A-Za-z]{1,6}\d{3,}/g) || [];
  const candidates = matchedIds.length
    ? matchedIds
    : text.split(/[,;|\n]+/g);

  return [...new Set(
    candidates
      .map((item) => normalizeAppealCaseId(item))
      .filter(Boolean)
  )];
}

function getAppealRequestTime(request: any) {
  const value = request?.reviewedAt || request?.submittedAt || "";
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function buildAppealHistoryCaseIds(logs: UsageLogEvent[]) {
  const caseIds = new Set<string>();
  buildLatestAppealRequestMap(logs).forEach((request, caseId) => {
    // A reset closes the active appeal lifecycle, so Dashboard must remove APPEAL.
    if (request.status !== "Reset") caseIds.add(caseId);
  });
  return caseIds;
}

function buildLatestAppealRequestMap(logs: UsageLogEvent[]) {
  const latest = new Map<string, any>();

  buildAppealRequests(logs)
    .slice()
    .sort((a, b) => getAppealRequestTime(a) - getAppealRequestTime(b))
    .forEach((request) => {
      splitAppealCaseIds(request.caseId).forEach((caseId) => {
        latest.set(caseId, {
          ...request,
          caseId,
        });
      });
    });

  return latest;
}

function appealRequestIdTimestamp(value: unknown) {
  const match = String(value ?? "").trim().match(/-(\d{13})(?:$|[^0-9])/);
  if (!match) return "";
  const epochMs = Number(match[1]);
  if (!Number.isFinite(epochMs)) return "";
  const date = new Date(epochMs);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function appealEventDateTime(log: UsageLogEvent, kind: "submitted" | "reviewed") {
  const details = (log.details || {}) as Record<string, unknown>;
  const requestId = details.requestId || log.id || "";
  const candidates = kind === "submitted"
    ? [
        details.submittedAt,
        details.appealSubmittedAt,
        details.appealSubmitAt,
        details.submitted_at,
        details.submitDateTime,
        details.submittedDateTime,
        log.created_at,
        appealRequestIdTimestamp(requestId),
      ]
    : [
        details.reviewedAt,
        details.appealReviewedAt,
        details.appealResultAt,
        details.reviewed_at,
        details.resultDateTime,
        log.created_at,
      ];

  for (const value of candidates) {
    const formatted = formatCaseDetailDateTime(value);
    if (formatted) return formatted;
  }
  return "";
}

function appealEventRank(log: UsageLogEvent, kind: "submitted" | "reviewed" | "reset") {
  const details = (log.details || {}) as Record<string, unknown>;
  const candidates = kind === "submitted"
    ? [details.submittedAt, log.created_at, appealRequestIdTimestamp(details.requestId || log.id || "")]
    : kind === "reviewed"
      ? [details.reviewedAt, log.created_at]
      : [details.resetAt, log.created_at];
  for (const value of candidates) {
    const parsed = new Date(String(value || "")).getTime();
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

function buildAppealTimelineMap(logs: UsageLogEvent[]) {
  const map = new Map<string, AppealTimelineItem>();
  buildLatestAppealRequestMap(logs).forEach((request, caseId) => {
    if (request.status === "Reset") return;
    map.set(caseId, {
      caseId,
      submittedAt: formatCaseDetailDateTime(request.submittedAt),
      reviewedAt: formatCaseDetailDateTime(request.reviewedAt),
    });
  });

  const direct = new Map<string, {
    submittedAt: string;
    reviewedAt: string;
    submittedRank: number;
    reviewedRank: number;
    resetRank: number;
  }>();

  logs.forEach((log) => {
    if (!["appeal_request_submitted", "appeal_request_reviewed", "appeal_request_reset"].includes(log.event_type)) return;
    const details = (log.details || {}) as Record<string, unknown>;
    const rawCaseId = log.case_id || details.caseId || details.case_id || "";
    const caseIds = splitAppealCaseIds(rawCaseId);
    if (!caseIds.length) return;

    caseIds.forEach((caseId) => {
      const current = direct.get(caseId) || {
        submittedAt: "",
        reviewedAt: "",
        submittedRank: 0,
        reviewedRank: 0,
        resetRank: 0,
      };

      if (log.event_type === "appeal_request_submitted") {
        const rank = appealEventRank(log, "submitted");
        if (rank >= current.submittedRank) {
          current.submittedRank = rank;
          current.submittedAt = appealEventDateTime(log, "submitted");
        }
      }

      if (log.event_type === "appeal_request_reviewed") {
        const rank = appealEventRank(log, "reviewed");
        if (rank >= current.reviewedRank) {
          current.reviewedRank = rank;
          current.reviewedAt = appealEventDateTime(log, "reviewed");
        }
        if (!current.submittedAt) {
          const requestIdIso = appealRequestIdTimestamp(details.requestId || log.id || "");
          const requestIdTime = formatCaseDetailDateTime(requestIdIso);
          if (requestIdTime) {
            current.submittedAt = requestIdTime;
            const requestIdRank = new Date(requestIdIso).getTime();
            current.submittedRank = Number.isNaN(requestIdRank) ? current.submittedRank : requestIdRank;
          }
        }
      }

      if (log.event_type === "appeal_request_reset") {
        current.resetRank = Math.max(current.resetRank, appealEventRank(log, "reset"));
      }

      direct.set(caseId, current);
    });
  });

  direct.forEach((timeline, caseId) => {
    const latestActivityRank = Math.max(timeline.submittedRank, timeline.reviewedRank);
    if (timeline.resetRank && timeline.resetRank >= latestActivityRank) return;
    const current = map.get(caseId);
    map.set(caseId, {
      caseId,
      submittedAt: current?.submittedAt || timeline.submittedAt,
      reviewedAt: current?.reviewedAt || timeline.reviewedAt,
    });
  });

  return map;
}

function buildApprovedAppealMergeMap(
  logs: UsageLogEvent[],
  rawCaseMonthKeyMap: Map<string, string>
) {
  const map = new Map<string, AppealMergeItem>();
  const latestRequests = buildLatestAppealRequestMap(logs);

  latestRequests.forEach((request, caseId) => {
    if (!["Approved", "Partially Approved", "Rejected"].includes(request.status)) return;

    const revisedTopics: Topic[] = [];
    const displayRevisedTopicCodes: string[] = [];
    const originalFinalScore = Number(request.finalScore || 0);
    let scoreDelta = 0;

    (Array.isArray(request.topics) ? request.topics : []).forEach((matched: any) => {
      const decision = getAppealTopicDecision(matched, request.status);
      if (decision !== "Approved" && !(decision === "Rejected" && matched.originalScore !== undefined)) return;
      const master = getTopicMasterByMonth(
        rawCaseMonthKeyMap.get(caseId) || getMonthKey(excelDateToJSDate(request.auditDate))
      ).find((item) => item.code === matched.code);

      if (!master) return;

      const originalScore = Number(matched.originalScore ?? matched.score ?? 0);
      const hasRevisedScore =
        matched.revisedScore !== null &&
        matched.revisedScore !== undefined &&
        matched.revisedScore !== "" &&
        !Number.isNaN(Number(matched.revisedScore));
      const revisedScore = decision === "Approved" && hasRevisedScore ? Number(matched.revisedScore) : Number(matched.score ?? 0);
      const effectiveComment = decision === "Approved" ? matched.revisedComment : matched.retainedComment;

      if (Number.isFinite(originalScore) && Number.isFinite(revisedScore)) {
        scoreDelta += revisedScore - originalScore;
      }

      revisedTopics.push({
        code: master.code,
        label: master.label,
        score: Number.isFinite(revisedScore) ? revisedScore : 0,
        max: master.max,
        pct: master.max > 0
          ? Math.round(((Number.isFinite(revisedScore) ? revisedScore : 0) / master.max) * 100)
          : 0,
        comment: String(effectiveComment || matched.comment || "").trim(),
        ...(appealTopicIssueTags(matched, request.status) !== undefined ? { issueTags: appealTopicIssueTags(matched, request.status) } : {}),
        appealReason: String(matched.appealReason || "").trim(),
        evidenceImages: Array.isArray(matched.evidenceImages) ? matched.evidenceImages : [],
        qaEvidenceImages: Array.isArray(matched.qaEvidenceImages) ? matched.qaEvidenceImages : [],
      });

      if (isAppealTopicChanged({ ...matched, score: originalScore, revisedScore, revisedComment: effectiveComment })) {
        displayRevisedTopicCodes.push(master.code);
      }
    });

    if (!revisedTopics.length) return;

    map.set(caseId, {
      caseId,
      finalScore: roundTo(originalFinalScore + scoreDelta, 2),
      previousScore: originalFinalScore,
      reviewStatus: "Revised",
      revisedTopics,
      displayRevisedTopicCodes,
      submittedAt: formatCaseDetailDateTime(request.submittedAt),
      reviewedAt: formatCaseDetailDateTime(request.reviewedAt),
      source: "firebase",
    });
  });

  return map;
}

function buildAppealOutcomeMap(
  logs: UsageLogEvent[],
  rawCaseMonthKeyMap: Map<string, string>
) {
  const map = new Map<string, AppealOutcomeItem>();
  const latestRequests = buildLatestAppealRequestMap(logs);
  const submittedEvents = new Map<string, UsageLogEvent>();
  const reviewedEvents = new Map<string, UsageLogEvent>();

  logs.forEach((log) => {
    const requestId = String(log.details?.requestId || log.id || "").trim();
    if (!requestId) return;
    if (log.event_type === "appeal_request_submitted" && !submittedEvents.has(requestId)) {
      submittedEvents.set(requestId, log);
    }
    if (log.event_type === "appeal_request_reviewed" && !reviewedEvents.has(requestId)) {
      reviewedEvents.set(requestId, log);
    }
  });

  latestRequests.forEach((request, caseId) => {
    if (request.status !== "Approved" && request.status !== "Rejected" && request.status !== "Partially Approved") return;
    const submittedEvent = submittedEvents.get(String(request.requestId || ""));
    const reviewedEvent = reviewedEvents.get(String(request.requestId || ""));

    const monthKey =
      rawCaseMonthKeyMap.get(caseId) ||
      getMonthKey(excelDateToJSDate(request.auditDate));
    const topicMaster = getTopicMasterByMonth(monthKey);
    const reviewedTopics: AppealReviewedTopic[] = [];

    (Array.isArray(request.topics) ? request.topics : []).forEach((matched: any) => {
      const appealReason = String(matched.appealReason || "").trim();
      const reviewFeedback = String(
        getAppealTopicDecision(matched, request.status) === "Rejected"
          ? matched.rejectReason || matched.revisedComment || ""
          : matched.revisedComment || ""
      ).trim();
      if (!appealReason && !reviewFeedback) return;

      const master = topicMaster.find((item) => item.code === matched.code);
      if (!master) return;

      const originalScore = Number(matched.score ?? 0);
      const safeScore = Number.isFinite(originalScore) ? originalScore : 0;

      reviewedTopics.push({
        decision: getAppealTopicDecision(matched, request.status),
        code: master.code,
        label: master.label,
        score: safeScore,
        max: master.max,
        pct: master.max > 0 ? Math.round((safeScore / master.max) * 100) : 0,
        comment: reviewFeedback,
        ...(appealTopicIssueTags(matched, request.status) !== undefined ? { issueTags: appealTopicIssueTags(matched, request.status) } : {}),
        appealReason,
        evidenceImages: Array.isArray(matched.evidenceImages) ? matched.evidenceImages : [],
        qaEvidenceImages: Array.isArray(matched.qaEvidenceImages) ? matched.qaEvidenceImages : [],
      });
    });

    const lastAdditional = [...(request.additionalHistory || [])].sort(
      (a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt)
    )[0];
    map.set(caseId, {
      caseId,
      status: request.status,
      reviewSummary: String(request.reviewSummary || "").trim(),
      submittedAt: formatCaseDetailDateTime(request.submittedAt),
      additionalOpenedAt: lastAdditional ? formatCaseDetailDateTime(lastAdditional.openedAt) : "",
      additionalSubmittedAt: lastAdditional?.submittedAt ? formatCaseDetailDateTime(lastAdditional.submittedAt) : "",
      additionalReviewedAt: lastAdditional?.reviewedAt ? formatCaseDetailDateTime(lastAdditional.reviewedAt) : "",
      reviewedAt: formatCaseDetailDateTime(request.reviewedAt),
      submittedBy: String(
        submittedEvent?.agent_name ||
          submittedEvent?.display_name ||
          request.submittedBy ||
          request.agent ||
          ""
      ).trim(),
      reviewedBy: canonicalizeAgentName(
        reviewedEvent?.details?.reviewedBy ||
          reviewedEvent?.details?.reviewerName ||
          reviewedEvent?.details?.qaName ||
          reviewedEvent?.agent_name ||
          reviewedEvent?.display_name ||
          reviewedEvent?.username ||
          ""
      ),
      requestId: String(request.requestId || "").trim(),
      reviewedTopics,
      actionHistory: request.actionHistory,
    });
  });

  return map;
}

function applyAppealMapsToCaseItems(
  cases: CaseItem[],
  appealMap: Map<string, AppealMergeItem>,
  outcomeMap: Map<string, AppealOutcomeItem>,
  appealHistoryCaseIds: Set<string> = new Set(),
  appealTimelineMap: Map<string, AppealTimelineItem> = new Map()
) {
  return cases.map((item) => {
    const itemCaseIds = splitAppealCaseIds(item.caseId);
    const candidateCaseIds = itemCaseIds.length
      ? itemCaseIds
      : [normalizeAppealCaseId(item.caseId)].filter(Boolean);

    const mergedAppeal = candidateCaseIds
      .map((caseId) => appealMap.get(caseId))
      .find(Boolean);
    const loggedOutcome = candidateCaseIds
      .map((caseId) => outcomeMap.get(caseId))
      .find(Boolean);
    const appealTimeline = candidateCaseIds
      .map((caseId) => appealTimelineMap.get(caseId))
      .find(Boolean);

    const excelAppealWins = Boolean(mergedAppeal && mergedAppeal.source !== "firebase");
    const effectiveStatus = excelAppealWins
      ? mergedAppeal?.status || "Approved"
      : loggedOutcome?.status;

    let nextItem: CaseItem = {
      ...item,
      hasAppealHistory: Boolean(mergedAppeal || loggedOutcome || appealTimeline ||
        candidateCaseIds.some((caseId) => appealHistoryCaseIds.has(caseId))),
      appealStatus: effectiveStatus,
      appealReviewSummary: loggedOutcome?.reviewSummary || mergedAppeal?.reviewSummary || "",
      appealSubmittedAt: appealTimeline?.submittedAt || loggedOutcome?.submittedAt || mergedAppeal?.submittedAt || "",
      appealAdditionalOpenedAt: loggedOutcome?.additionalOpenedAt || "",
      appealAdditionalSubmittedAt: loggedOutcome?.additionalSubmittedAt || "",
      appealAdditionalReviewedAt: loggedOutcome?.additionalReviewedAt || "",
      appealReviewedAt: appealTimeline?.reviewedAt || loggedOutcome?.reviewedAt || mergedAppeal?.reviewedAt || "",
      appealSubmittedBy: loggedOutcome?.submittedBy || mergedAppeal?.submittedBy || item.agent || "",
      appealReviewedBy: loggedOutcome?.reviewedBy || mergedAppeal?.reviewedBy || "",
      appealRequestId: loggedOutcome?.requestId || "",
      appealActionHistory: loggedOutcome?.actionHistory || [],
      appealReviewedTopics: loggedOutcome?.reviewedTopics?.length
        ? loggedOutcome.reviewedTopics
        : mergedAppeal?.reviewedTopics?.length
          ? mergedAppeal.reviewedTopics
          : mergedAppeal?.revisedTopics?.filter((topic) => {
              const reason = String(topic.appealReason || "").trim();
              return Boolean(reason) && !isNoAppealReason(reason);
            }) || null,
    };

    if (!mergedAppeal || (effectiveStatus === "Rejected" && mergedAppeal.source !== "firebase")) {
      return nextItem;
    }

    const finalScore =
      mergedAppeal.finalScore ??
      (mergedAppeal.revisedTopics.length
        ? calcMergedFinalScore(item.topics, mergedAppeal.revisedTopics)
        : item.finalScore);

    nextItem = {
      ...nextItem,
      finalScore,
      previousScore: mergedAppeal.previousScore ?? item.previousScore ?? item.finalScore,
      grade: scoreToGrade(finalScore, item.monthKey),
      reviewStatus: "Revised",
      revisedTopics: mergedAppeal.revisedTopics.length
        ? mergedAppeal.revisedTopics
        : item.revisedTopics,
      displayRevisedTopicCodes: mergedAppeal.displayRevisedTopicCodes,
    };

    return nextItem;
  });
}


const CASE_TARGET = 10;
const QA_DASHBOARD_MIN_MONTH_KEY = "2026-01";
// data-dashboard-evaluation-target-fallback-v150
const dashboardEvaluationTarget = CASE_TARGET;
const RAW_DATA_FILE_NAME = "QA_RawData_March-May2026.xlsx";
const RAW_DATA_JAN_FEB_FILE_NAME = "QA_RawData_January-February2026.xlsx";
const RAW_DATA_FILE_NAMES = [RAW_DATA_JAN_FEB_FILE_NAME, RAW_DATA_FILE_NAME];
const V8_EFFECTIVE_FILE_NAME = "__disabled_QA_Score_Dashboard_byDao_V8.xlsx";
const TODAY = new Date();
const SONGKRAN_THEME_END = new Date(2026, 4, 25, 23, 59, 59);
const NEW_POLICY_START_MONTH_KEY = "2026-04";
const JUNE_2026_POLICY_START_MONTH_KEY = "2026-06";
const CASE_SEARCH_HISTORY_LIMIT = 5;
// dashboard-unified-reset-v88
const CASE_SEARCH_HISTORY_STORAGE_PREFIX = "qa-dashboard:case-search-history-v41";
const KPI_QUALITY_SCORE_TARGET = 85;

function getKpiScoreTarget(_monthKey: string) {
  return KPI_QUALITY_SCORE_TARGET;
}

function isQaDashboardSupportedMonthKey(value: unknown) {
  const monthKey = String(value || "").trim();
  return /^\d{4}-\d{2}$/.test(monthKey) && monthKey >= QA_DASHBOARD_MIN_MONTH_KEY;
}

function isQualityAssuranceRole(value: unknown) {
  const role = String(value || "").trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
  return role === "quality assurance" || role === "qa";
}

// dashboard-case-browser-tabs-edit-v82
// dashboard-internal-case-edit-tabs-v83
function openCaseDetailBrowserTabV82(caseId: string, agentName?: string) {
  if (typeof window === "undefined" || !caseId) return;
  const url = new URL(window.location.href);
  url.searchParams.set("tab", "dashboard");
  url.searchParams.set("subTab", "case-detail");
  url.searchParams.set("caseId", caseId);
  if (agentName) url.searchParams.set("agent", agentName);
  else url.searchParams.delete("agent");
  url.searchParams.delete("editCaseId");
  url.searchParams.delete("adminSection");
  const opened = window.open(url.toString(), "_blank", "noopener,noreferrer");
  opened?.focus?.();
}

function openEvaluationEditBrowserTabV82(caseId: string, agentName?: string) {
  if (typeof window === "undefined" || !caseId) return;
  const url = new URL(window.location.href);
  url.searchParams.set("tab", "create-evaluation");
  url.searchParams.set("editCaseId", caseId);
  if (agentName) url.searchParams.set("agent", agentName);
  else url.searchParams.delete("agent");
  url.searchParams.delete("subTab");
  url.searchParams.delete("caseId");
  url.searchParams.delete("workspace");
  url.searchParams.delete("adminSection");
  const opened = window.open(url.toString(), "_blank", "noopener,noreferrer");
  opened?.focus?.();
}

const JAN_FEB_2026_TOPIC_MASTER = [
  { code: "1", label: "\u0E40\u0E1B\u0E34\u0E14-\u0E1B\u0E34\u0E14\u0E01\u0E32\u0E23\u0E2A\u0E19\u0E17\u0E19\u0E32", max: 10 },
  { code: "2", label: "\u0E27\u0E34\u0E40\u0E04\u0E23\u0E32\u0E30\u0E2B\u0E4C/\u0E41\u0E01\u0E49\u0E44\u0E02", max: 30 },
  { code: "3", label: "\u0E1B\u0E0F\u0E34\u0E1A\u0E31\u0E15\u0E34\u0E15\u0E32\u0E21\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19", max: 20 },
  { code: "4", label: "\u0E04\u0E27\u0E32\u0E21\u0E2A\u0E38\u0E20\u0E32\u0E1E", max: 10 },
  { code: "5", label: "\u0E20\u0E32\u0E29\u0E32", max: 20 },
  { code: "6", label: "\u0E23\u0E30\u0E22\u0E30\u0E40\u0E27\u0E25\u0E32", max: 10 },
] as const;

const LEGACY_TOPIC_MASTER = [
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

const APRIL_2026_TOPIC_MASTER = [
  { code: "1.1", label: "\u0E21\u0E32\u0E15\u0E23\u0E10\u0E32\u0E19\u0E01\u0E32\u0E23\u0E17\u0E31\u0E01\u0E17\u0E32\u0E22\u0E41\u0E25\u0E30\u0E1B\u0E34\u0E14\u0E01\u0E32\u0E23\u0E2A\u0E19\u0E17\u0E19\u0E32", max: 10 },
  { code: "1.2", label: "\u0E01\u0E32\u0E23\u0E1B\u0E0F\u0E34\u0E1A\u0E31\u0E15\u0E34\u0E15\u0E32\u0E21 PDPA / Policy / \u0E02\u0E49\u0E2D\u0E01\u0E33\u0E2B\u0E19\u0E14", max: 10 },
  { code: "1.3", label: "\u0E01\u0E32\u0E23\u0E1B\u0E0F\u0E34\u0E1A\u0E31\u0E15\u0E34\u0E15\u0E32\u0E21\u0E01\u0E23\u0E30\u0E1A\u0E27\u0E19\u0E01\u0E32\u0E23\u0E41\u0E25\u0E30 SLA", max: 10 },
  { code: "2.1", label: "\u0E04\u0E27\u0E32\u0E21\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07\u0E02\u0E2D\u0E07\u0E04\u0E33\u0E15\u0E2D\u0E1A", max: 10 },
  { code: "2.2", label: "\u0E04\u0E27\u0E32\u0E21\u0E04\u0E23\u0E1A\u0E16\u0E49\u0E27\u0E19\u0E02\u0E2D\u0E07\u0E04\u0E33\u0E15\u0E2D\u0E1A", max: 10 },
  { code: "2.3", label: "\u0E04\u0E27\u0E32\u0E21\u0E0A\u0E31\u0E14\u0E40\u0E08\u0E19\u0E02\u0E2D\u0E07\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E41\u0E25\u0E30\u0E41\u0E2B\u0E25\u0E48\u0E07\u0E2D\u0E49\u0E32\u0E07\u0E2D\u0E34\u0E07", max: 5 },
  { code: "3.1", label: "\u0E01\u0E32\u0E23\u0E27\u0E34\u0E40\u0E04\u0E23\u0E32\u0E30\u0E2B\u0E4C\u0E41\u0E25\u0E30\u0E41\u0E01\u0E49\u0E44\u0E02\u0E1B\u0E31\u0E0D\u0E2B\u0E32\u0E44\u0E14\u0E49\u0E15\u0E23\u0E07\u0E08\u0E38\u0E14", max: 15 },
  { code: "3.2", label: "Ownership \u0E41\u0E25\u0E30\u0E01\u0E32\u0E23\u0E41\u0E08\u0E49\u0E07 Next Step", max: 10 },
  { code: "4.1", label: "\u0E42\u0E04\u0E23\u0E07\u0E2A\u0E23\u0E49\u0E32\u0E07\u0E02\u0E49\u0E2D\u0E04\u0E27\u0E32\u0E21\u0E41\u0E25\u0E30\u0E04\u0E27\u0E32\u0E21\u0E2D\u0E48\u0E32\u0E19\u0E07\u0E48\u0E32\u0E22", max: 5 },
  { code: "4.2", label: "\u0E04\u0E27\u0E32\u0E21\u0E01\u0E23\u0E30\u0E0A\u0E31\u0E1A\u0E41\u0E25\u0E30\u0E04\u0E27\u0E32\u0E21\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07\u0E02\u0E2D\u0E07\u0E20\u0E32\u0E29\u0E32", max: 5 },
  { code: "4.3", label: "\u0E19\u0E49\u0E33\u0E40\u0E2A\u0E35\u0E22\u0E07\u0E41\u0E25\u0E30\u0E04\u0E27\u0E32\u0E21\u0E40\u0E2B\u0E21\u0E32\u0E30\u0E2A\u0E21\u0E15\u0E32\u0E21\u0E2A\u0E16\u0E32\u0E19\u0E01\u0E32\u0E23\u0E13\u0E4C", max: 10 },
] as const;

const JUNE_2026_TOPIC_MASTER = [
  { code: "1", label: "Process & Policy Compliance", max: 30 },
  { code: "2", label: "Answer Quality & Problem Analysis", max: 20 },
  { code: "3", label: "Case Handling & Follow-up", max: 25 },
  { code: "4", label: "Communication Skills", max: 25 },
] as const;

type TopicMasterItem = { code: string; label: string; max: number };

function getTopicMasterByMonth(monthKey: string): readonly TopicMasterItem[] {
  if (monthKey !== "unknown" && monthKey >= JUNE_2026_POLICY_START_MONTH_KEY) {
    return JUNE_2026_TOPIC_MASTER;
  }

  if (monthKey === "2026-01" || monthKey === "2026-02") {
    return JAN_FEB_2026_TOPIC_MASTER;
  }

  return isNewPolicyMonth(monthKey) ? APRIL_2026_TOPIC_MASTER : LEGACY_TOPIC_MASTER;
}

const AGENT_MASTER = [
  "Anucha Makundin",
  "Arisa Aiemrit",
  "Chatkonnaphat Bhusomya",
  JIRAPONG_AGENT_NAME,
  "Jariyawadee Taboodda",
  "Jureeporn Piddum",
  "Krivut Vongkampan",
  "Natcha Chai-in",
  "Nattapol Suprom",
  "Sunijtra Siritip",
  "Supakrit Promkhamnoi",
  "Suphitcha Keawliam",
  "Wachiraporn Chailittichai",
  "Wassana Phothong",
].sort((a, b) => a.localeCompare(b));

const RESIGNED_AGENT_HIDE_AFTER: Record<string, string> = {
  "Arisa Aiemrit": "2026-04",
};

function isSongkranThemeActive() {
  return false;
}

function normalizeText(value: unknown) {
  return String(value ?? "")
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function compactText(value: unknown) {
  return normalizeText(value).replace(/[^a-z0-9]/g, "");
}

function normalizeHeaderComparable(value: unknown) {
  return normalizeText(value)
    .replace(/\s*\(\s*\d+\s*(?:คะแนน|point|points)\s*\)\s*$/i, "")
    .trim();
}

function canonicalAgentKey(value: unknown) {
  return canonicalAgentIdentityKey(value);
}

function toTitleCaseName(value: string) {
  const formattedName = String(value || "")
    .trim()
    .split(/\s+/)
    .map((part) => {
      if (!part) return part;
      if (part.includes("-")) {
        return part
          .split("-")
          .map((p) => (p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : p))
          .join("-");
      }
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join(" ");
  return canonicalizeAgentName(formattedName);
}

function isSameAgent(a: string, b: string) {
  if (!a || !b) return false;
  return canonicalAgentKey(a) === canonicalAgentKey(b);
}

function isCurrentUserCaseOwner(currentUser: any, caseAgent: string) {
  if (!currentUser || !caseAgent) return false;
  return [currentUser.agentName, currentUser.displayName, currentUser.username]
    .filter(Boolean)
    .some((name) => isSameAgent(String(name), caseAgent));
}

function dedupeAgentNames(names: string[]) {
  const map = new Map<string, string>();

  for (const rawName of names) {
    const cleaned = toTitleCaseName(String(rawName || "").trim());
    const key = canonicalAgentKey(cleaned);
    if (!key) continue;
    if (!map.has(key)) {
      map.set(key, cleaned);
    }
  }

  return [...map.values()].sort((a, b) => a.localeCompare(b));
}

function shouldHideAgentByMonth(agentName: string, selectedMonthKey: string) {
  if (!selectedMonthKey || selectedMonthKey === "all") return false;

  const matchedEntry = Object.entries(RESIGNED_AGENT_HIDE_AFTER).find(([name]) =>
    isSameAgent(name, agentName)
  );

  if (!matchedEntry) return false;

  const [, hideFromMonth] = matchedEntry;
  return selectedMonthKey >= hideFromMonth;
}

function getEffectiveMonthKeyFromDateRange(dateFrom?: string, dateTo?: string) {
  const today = new Date();
  const fallback = `${today.getFullYear()}-${`${today.getMonth() + 1}`.padStart(2, "0")}`;

  if (dateTo) {
    const toDate = new Date(`${dateTo}T12:00:00`);
    if (!Number.isNaN(toDate.getTime())) {
      return `${toDate.getFullYear()}-${`${toDate.getMonth() + 1}`.padStart(2, "0")}`;
    }
  }

  if (dateFrom) {
    const fromDate = new Date(`${dateFrom}T12:00:00`);
    if (!Number.isNaN(fromDate.getTime())) {
      return `${fromDate.getFullYear()}-${`${fromDate.getMonth() + 1}`.padStart(2, "0")}`;
    }
  }

  return fallback;
}

function isNewPolicyMonth(monthKey: string) {
  return monthKey !== "unknown" && monthKey >= NEW_POLICY_START_MONTH_KEY;
}

function gradeTone(grade: Grade) {
  switch (grade) {
    case "A":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "B":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "C":
      return "border-amber-200 bg-amber-50 text-amber-700";
    case "D":
      return "border-orange-200 bg-orange-50 text-orange-700";
    default:
      return "border-rose-200 bg-rose-50 text-rose-700";
  }
}

function scoreBadgeTone(score: number) {
  if (score >= 90) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (score >= 85) {
    return "border-sky-200 bg-sky-50 text-sky-700";
  }
  if (score >= 80) {
    return "border-amber-200 bg-amber-50 text-amber-700";
  }
  return "border-rose-200 bg-rose-50 text-rose-700";
}

function currentGradeTone(value: string) {
  switch (value) {
    case "A":
      return {
        card: "from-emerald-50 via-white to-emerald-100/70 border-emerald-200",
        badge: "border-emerald-200 bg-emerald-100 text-emerald-700",
        level: "Excellent",
        levelText: "text-emerald-700",
      };
    case "B":
      return {
        card: "from-sky-50 via-white to-sky-100/70 border-sky-200",
        badge: "border-sky-200 bg-sky-100 text-sky-700",
        level: "Strong",
        levelText: "text-sky-700",
      };
    case "C":
      return {
        card: "from-amber-50 via-white to-amber-100/70 border-amber-200",
        badge: "border-amber-200 bg-amber-100 text-amber-700",
        level: "Standard",
        levelText: "text-amber-700",
      };
    case "D":
      return {
        card: "from-orange-50 via-white to-orange-100/70 border-orange-200",
        badge: "border-orange-200 bg-orange-100 text-orange-700",
        level: "Improvement Needed",
        levelText: "text-orange-700",
      };
    case "F":
      return {
        card: "from-rose-50 via-white to-rose-100/70 border-rose-200",
        badge: "border-rose-200 bg-rose-100 text-rose-700",
        level: "Unsatisfactory",
        levelText: "text-rose-700",
      };
    case "G":
      return {
        card: "from-red-50 via-white to-red-100/70 border-red-200",
        badge: "border-red-200 bg-red-100 text-red-700",
        level: "Written Warning",
        levelText: "text-rose-700",
      };
    default:
      return {
        card: "from-slate-50 via-white to-slate-100 border-slate-200",
        badge: "border-slate-200 bg-slate-100 text-slate-700",
        level: "Pending",
        levelText: "text-slate-600",
      };
  }
}

function reviewTone(reviewStatus: ReviewStatus) {
  return reviewStatus === "Revised"
    ? "border-violet-200 bg-violet-50 text-violet-700"
    : "border-slate-200 bg-slate-50 text-slate-700";
}

function roundExcelLikeMinute(date: Date) {
  // Preserve source seconds. Date-only and minute-only values naturally become :00.
  return new Date(date.getTime());
}

function readWorkbookWithSerialDates(buffer: ArrayBuffer) {
  // Preserve Excel calendar values. SheetJS cellDates:true shifts midnight back
  // four seconds in Asia/Bangkok, moving day-one cases into the previous month.
  // excelDateToJSDate decodes the serial components without that timezone shift.
  return XLSX.read(buffer, { type: "array", cellDates: false });
}

function excelDateToJSDate(value: any): Date | null {
  if (value === null || value === undefined || value === "") return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return roundExcelLikeMinute(new Date(
      value.getFullYear(),
      value.getMonth(),
      value.getDate(),
      value.getHours(),
      value.getMinutes(),
      value.getSeconds()
    ));
  }

  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    return roundExcelLikeMinute(new Date(
      parsed.y,
      parsed.m - 1,
      parsed.d,
      parsed.H || 0,
      parsed.M || 0,
      parsed.S || 0
    ));
  }

  const text = String(value).trim();
  if (!text) return null;

  const ddmmyyyyMatch = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (ddmmyyyyMatch) {
    const [, d, m, y, hh = "0", mm = "0", ss = "0"] = ddmmyyyyMatch;
    return roundExcelLikeMinute(new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)));
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return roundExcelLikeMinute(new Date(
      parsed.getFullYear(),
      parsed.getMonth(),
      parsed.getDate(),
      parsed.getHours(),
      parsed.getMinutes(),
      parsed.getSeconds()
    ));
  }

  return null;
}

function formatAuditDate(value: any): string {
  const dt = excelDateToJSDate(value);
  if (!dt) return String(value ?? "").trim();
  const dd = `${dt.getDate()}`.padStart(2, "0");
  const mm = `${dt.getMonth() + 1}`.padStart(2, "0");
  const yyyy = dt.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatAuditTimestamp(value: any): string {
  if (value === null || value === undefined || value === "") return "-";
  const raw = String(value).trim();
  const localDateTime = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (localDateTime) {
    const [, day, month, year, hour = "00", minute = "00", second = "00"] = localDateTime;
    return day.padStart(2, "0") + "/" + month.padStart(2, "0") + "/" + year + " " +
      hour.padStart(2, "0") + ":" + minute + ":" + second;
  }
  const localIsoDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (localIsoDate) {
    const [, year, month, day, hour = "00", minute = "00", second = "00"] = localIsoDate;
    return day + "/" + month + "/" + year + " " + hour.padStart(2, "0") + ":" + minute + ":" + second;
  }
  if (typeof value === "string" && /T/.test(raw) && /(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    const instant = new Date(raw);
    if (!Number.isNaN(instant.getTime())) {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Bangkok",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).formatToParts(instant);
      const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value || "00";
      return part("day") + "/" + part("month") + "/" + part("year") + " " +
        part("hour") + ":" + part("minute") + ":" + part("second");
    }
  }
  const dt = excelDateToJSDate(value);
  if (!dt) return "-";
  const pad = (part: number) => String(part).padStart(2, "0");
  return pad(dt.getDate()) + "/" + pad(dt.getMonth() + 1) + "/" + dt.getFullYear() + " " +
    pad(dt.getHours()) + ":" + pad(dt.getMinutes()) + ":" + pad(dt.getSeconds());
}

function formatCaseDetailDateTime(value: any): string {
  if (value === null || value === undefined || String(value).trim() === "") return "";
  const formatted = formatAuditTimestamp(value);
  return formatted === "-" ? "" : formatted;
}

function formatTimeOnly(value: any): string {
  if (value === null || value === undefined || value === "") return "-";

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const hh = `${value.getHours()}`.padStart(2, "0");
    const min = `${value.getMinutes()}`.padStart(2, "0");
    return `${hh}:${min}`;
  }

  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) {
      const hh = `${parsed.H || 0}`.padStart(2, "0");
      const min = `${parsed.M || 0}`.padStart(2, "0");
      return `${hh}:${min}`;
    }
  }

  const text = String(value).trim();
  if (!text) return "-";

  const timeMatch = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (timeMatch) {
    const [, hh, min] = timeMatch;
    return `${hh.padStart(2, "0")}:${min}`;
  }

  const dt = excelDateToJSDate(value);
  if (!dt) return text;
  const hh = `${dt.getHours()}`.padStart(2, "0");
  const min = `${dt.getMinutes()}`.padStart(2, "0");
  return `${hh}:${min}`;
}

function parseClockMinutes(value?: string) {
  const text = String(value ?? "").trim();
  if (!text || text === "-") return null;

  const match = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;

  return hours * 60 + minutes;
}

function formatWaitingServiceRange(waitingTime?: string, serviceTime?: string) {
  const start = String(waitingTime ?? "").trim();
  const end = String(serviceTime ?? "").trim();

  const safeStart = start && start !== "-" ? start : "";
  const safeEnd = end && end !== "-" ? end : "";

  if (!safeStart && !safeEnd) return "-";
  if (safeStart && !safeEnd) return safeStart;
  if (!safeStart && safeEnd) return safeEnd;

  const startMinutes = parseClockMinutes(safeStart);
  const endMinutes = parseClockMinutes(safeEnd);

  if (startMinutes === null || endMinutes === null) {
    return `${safeStart} - ${safeEnd}`;
  }

  let diff = endMinutes - startMinutes;
  if (diff < 0) diff += 24 * 60;

  return `${safeStart} - ${safeEnd} (${diff} นาที)`;
}



function compareCaseAuditDateAndWaitingTime(a: CaseItem, b: CaseItem) {
  const dateA = a.auditDateObj && !Number.isNaN(a.auditDateObj.getTime()) ? a.auditDateObj.getTime() : Number.MAX_SAFE_INTEGER;
  const dateB = b.auditDateObj && !Number.isNaN(b.auditDateObj.getTime()) ? b.auditDateObj.getTime() : Number.MAX_SAFE_INTEGER;
  if (dateA !== dateB) return dateA - dateB;

  const waitA = parseClockMinutes(a.waitingTime) ?? Number.MAX_SAFE_INTEGER;
  const waitB = parseClockMinutes(b.waitingTime) ?? Number.MAX_SAFE_INTEGER;
  if (waitA !== waitB) return waitA - waitB;

  return String(a.caseId || "").localeCompare(String(b.caseId || ""));
}

async function loadImageAsDataUrl(url: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function pdfGradeStyle(grade: Grade) {
  switch (grade) {
    case "A":
      return { fill: [236, 253, 245], text: [5, 150, 105], border: [167, 243, 208] };
    case "B":
      return { fill: [239, 246, 255], text: [3, 105, 161], border: [186, 230, 253] };
    case "C":
      return { fill: [255, 251, 235], text: [180, 83, 9], border: [253, 230, 138] };
    case "D":
      return { fill: [255, 237, 213], text: [194, 65, 12], border: [253, 186, 116] };
    default:
      return { fill: [255, 241, 242], text: [190, 24, 93], border: [253, 164, 175] };
  }
}

function pdfScoreStyle(score: number) {
  if (score >= 90) return { fill: [236, 253, 245], text: [5, 150, 105], border: [167, 243, 208] };
  if (score >= 80) return { fill: [239, 246, 255], text: [3, 105, 161], border: [186, 230, 253] };
  if (score >= 70) return { fill: [255, 251, 235], text: [180, 83, 9], border: [253, 230, 138] };
  return { fill: [255, 241, 242], text: [190, 24, 93], border: [253, 164, 175] };
}

function formatInputDate(value: Date) {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getMonthKey(date: Date | null) {
  if (!date) return "unknown";
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  return `${year}-${month}`;
}

function getMonthLabel(date: Date | null) {
  if (!date) return "Unknown";
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(date);
}

function getWeekLabelFromAuditDate(date: Date | null) {
  if (!date) return "-";
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = start.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + mondayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const format = (item: Date) =>
    `${String(item.getDate()).padStart(2, "0")}/${String(item.getMonth() + 1).padStart(2, "0")}/${item.getFullYear()}`;
  return `${format(start)} - ${format(end)}`;
}

function parseWeekLabelRange(label: string) {
  const matches = [...String(label || "").matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)];
  if (!matches.length) return null;

  const toDate = (match: RegExpMatchArray) => {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(year, month - 1, day);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const from = toDate(matches[0]);
  const to = toDate(matches[1] || matches[0]);
  return from && to ? { from, to } : null;
}

function compareWeekLabels(left: string, right: string) {
  const leftRange = parseWeekLabelRange(left);
  const rightRange = parseWeekLabelRange(right);
  const leftTime = leftRange?.from.getTime() ?? Number.MAX_SAFE_INTEGER;
  const rightTime = rightRange?.from.getTime() ?? Number.MAX_SAFE_INTEGER;
  if (leftTime !== rightTime) return leftTime - rightTime;
  return String(left).localeCompare(String(right));
}

function getAppealDeadline(auditDate: Date | null) {
  if (!auditDate) return null;
  const month = `${auditDate.getFullYear()}-${String(auditDate.getMonth() + 1).padStart(2, "0")}`;
  return finalMonthCloseout(month)?.appealCloseAt || new Date(auditDate.getFullYear(), auditDate.getMonth() + 1, 10, 23, 59, 59, 999);
}

function isAppealWindowOpen(auditDate: Date | null, now = TODAY) {
  const deadline = getAppealDeadline(auditDate);
  return !!deadline && now.getTime() <= deadline.getTime();
}

// dashboard-appeal-live-countdown-v32
// dashboard-case-action-buttons-polish-v33
function formatAppealCountdownV32(deadline: Date | null, nowMs: number) {
  if (!deadline) {
    return { text: "ไม่พบกำหนดเวลา", level: "expired" as const, expired: true };
  }

  const remainingMs = deadline.getTime() - nowMs;
  if (remainingMs <= 0) {
    return { text: WORKFLOW_STATUS.appealExpired, level: "expired" as const, expired: true };
  }

  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const clock = [hours, minutes, seconds]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
  const text = days > 0 ? "เหลือ " + days + " วัน " + clock : "เหลือ " + clock;
  const level = remainingMs <= 24 * 60 * 60 * 1000
    ? "critical"
    : remainingMs <= 3 * 24 * 60 * 60 * 1000
      ? "warning"
      : "normal";

  return { text, level, expired: false } as const;
}

// selected-case-appeal-countdown-v64
function SelectedCaseAppealCountdownV64({ caseItem, readOnly = false }: { caseItem: CaseItem; readOnly?: boolean }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const deadline = getAppealDeadline(caseItem.auditDateObj);
  const [lateAppealStatus, setLateAppealStatus] = useState<{
    caseId: string; expiresAt: string; checked: boolean; error: boolean;
  }>({ caseId:"", expiresAt:"", checked:false, error:false });

  // Only check the selected expired, unappealed case. No global scan, no
  // timer-driven database reads and no Firebase access in recovery mode.
  useEffect(() => {
    if (readOnly || caseItem.hasAppealHistory || caseItem.appealStatus ||
        (deadline && deadline.getTime() > Date.now())) return;
    let cancelled = false;
    const load = async () => {
      setLateAppealStatus({caseId:caseItem.caseId,expiresAt:"",checked:false,error:false});
      try {
        const events = await fetchAppealEvents([
          "appeal_case_override_added","appeal_case_override_removed"
        ],{caseId:caseItem.caseId,limit:250,cacheTtlMs:30000});
        if (cancelled) return;
        const selected = buildAppealCaseOverrides(events).find(item =>
          item.caseId === caseItem.caseId.trim().toUpperCase() &&
          isSameCanonicalAgent(item.targetAgent, caseItem.agent)
        );
        setLateAppealStatus({caseId:caseItem.caseId,expiresAt:selected?.expiresAt||"",checked:true,error:false});
      } catch {
        if(!cancelled)setLateAppealStatus({caseId:caseItem.caseId,expiresAt:"",checked:true,error:true});
      }
    };
    void load();
    window.addEventListener("qa-dashboard-data-refresh",load);
    return () => { cancelled=true;window.removeEventListener("qa-dashboard-data-refresh",load); };
  },[caseItem.caseId,caseItem.agent,caseItem.hasAppealHistory,caseItem.appealStatus,readOnly,deadline?.getTime()]);

  const additional = caseItem.appealAdditionalActive;
  const additionalExpiryMs = Date.parse(additional?.expiresAt || "");
  useEffect(() => {
    setNowMs(Date.now());
    if (!deadline && !additional) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [caseItem.caseId, deadline?.getTime(), additional?.expiresAt, additional?.submitted]);

  if (additional) {
    if (additional.submitted) return <div className="mt-1 text-[11px] font-extrabold text-sky-700">Additional Appeal · Awaiting QA Review</div>;
    const remaining = additionalExpiryMs - nowMs;
    if (!Number.isFinite(remaining) || remaining <= 0) return <div className="mt-1 text-[11px] font-extrabold text-slate-500">Additional Appeal Expired</div>;
    const secondsLeft = Math.floor(remaining / 1000);
    const daysLeft = Math.floor(secondsLeft / 86400);
    const hms = [Math.floor((secondsLeft % 86400) / 3600), Math.floor((secondsLeft % 3600) / 60), secondsLeft % 60].map(n => String(n).padStart(2, "0")).join(":");
    return <div className={`mt-1 text-[11px] font-extrabold tabular-nums ${remaining <= 86400000 ? "text-rose-600" : "text-amber-600"}`}>Additional Appeal · {daysLeft}d {hms} remaining</div>;
  }

  if (caseItem.hasAppealHistory || caseItem.appealStatus) {
    return <div className="mt-1 text-[11px] font-extrabold text-sky-600">Appeal Submitted</div>;
  }

  if (!deadline) {
    return <div className="mt-1 text-[11px] font-bold text-slate-400">Appeal Deadline Unavailable</div>;
  }

  const remainingMs = deadline.getTime() - nowMs;
  if (remainingMs <= 0) {
    if (lateAppealStatus.caseId===caseItem.caseId &&
        isLateAppealOpen(lateAppealStatus.expiresAt,nowMs)) {
      return <div data-selected-late-appeal="active" className="mt-1 text-[11px] font-extrabold text-amber-700">
        Late Appeal Granted · {lateAppealTimeRemaining(lateAppealStatus.expiresAt,nowMs)}
      </div>;
    }
    if (!readOnly && (lateAppealStatus.caseId!==caseItem.caseId || !lateAppealStatus.checked))
      return <div className="mt-1 text-[11px] font-semibold text-slate-500">กำลังตรวจสอบ Late Appeal...</div>;
    if(lateAppealStatus.error)
      return <div className="mt-1 text-[11px] font-semibold text-amber-700">ตรวจสอบสิทธิ์ Late Appeal ไม่สำเร็จ</div>;
    if(lateAppealStatus.expiresAt)
      return <div className="mt-1 text-[11px] font-extrabold text-slate-500">Late Appeal Expired</div>;
    return <div className="mt-1 text-[11px] font-extrabold text-slate-500">Appeal Expired</div>;
  }

  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const clock = [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
  const text = days > 0 ? `${days}d ${clock} remaining` : `${clock} remaining`;
  const tone = remainingMs <= 24 * 60 * 60 * 1000
    ? "text-rose-600"
    : remainingMs <= 3 * 24 * 60 * 60 * 1000
      ? "text-amber-600"
      : "text-teal-600";

  return <div className={`mt-1 text-[11px] font-extrabold tabular-nums ${tone}`}>Appeal · {text}</div>;
}

function formatBangkokDateTime(value: Date | string | null) {
  if (!value) return "-";

  if (typeof value === "string") {
    const raw = value.trim();
    if (!raw) return "-";

    // Appeal timestamps are normalized earlier as DD/MM/YYYY HH:mm:ss.
    // Do not feed that display string back into new Date(), because browsers
    // parse DD/MM/YYYY inconsistently and can return Invalid Date (shown as "-").
    const localDateTime = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (localDateTime) {
      const [, day, month, year, hour = "00", minute = "00", second = "00"] = localDateTime;
      return day.padStart(2, "0") + "/" + month.padStart(2, "0") + "/" + year + " " +
        hour.padStart(2, "0") + ":" + minute + ":" + second;
    }
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

function parseMonthLabelDate(value: any): Date | null {
  const text = String(value ?? "").trim();
  if (!text) return null;

  const parsedDate = excelDateToJSDate(value);
  if (parsedDate) return new Date(parsedDate.getFullYear(), parsedDate.getMonth(), 1);

  const match = text.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!match) return null;

  const monthIndex = new Date(`${match[1]} 1, ${match[2]}`).getMonth();
  if (Number.isNaN(monthIndex)) return null;
  return new Date(Number(match[2]), monthIndex, 1);
}

function getReportingMonthDate(monthStartRaw: any, monthLabelRaw: any, fallbackDate: Date | null) {
  return fallbackDate || parseMonthLabelDate(monthLabelRaw) || excelDateToJSDate(monthStartRaw);
}

function getReportingMonthLabel(monthLabelRaw: any, monthDate: Date | null) {
  const label = String(monthLabelRaw ?? "").trim();
  return monthDate ? getMonthLabel(monthDate) : label || "Unknown";
}

function formatAuditDateExact(value: any): string {
  if (value === null || value === undefined || value === "") return "";

  if (typeof value === "string") {
    const text = value.trim();
    const direct = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (direct) {
      const [, d, m, y] = direct;
      return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
    }
  }

  return formatAuditDate(value);
}

function formatAuditDateForDisplay(value: any): string {
  const date = excelDateToJSDate(value);
  if (!date) return formatAuditDateExact(value);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear());
  return `${day}/${month}/${year}`;
}

function normalizeCaseIssueTags(value: unknown): string[] {
  const values = Array.isArray(value) ? value : typeof value === "string" ? value.split("|") : [];
  const names = new Set<string>();
  return values.filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().replace(/\s+/g, " "))
    .filter((name) => {
      const key = name.toLocaleLowerCase("th-TH");
      if (!name || names.has(key)) return false;
      names.add(key); return true;
    });
}

function mapStoredEvaluationsToCaseItems(records: StoredEvaluation[]): CaseItem[] {
  return records
    .map((record) => {
      // Historical evaluations may use DD/MM/YYYY or keep the original Case Date
      // only in their saved preview. Never omit a scored case for a date parse failure.
      const caseDateCandidates = [
        record.auditDate,
        record.rawDataPreview?.["Case Date"],
        record.rawDataPreview?.["Audit Date"],
      ];
      let validAuditDate: Date | null = null;
      for (const candidate of caseDateCandidates) {
        const date = excelDateToJSDate(candidate);
        if (date && !Number.isNaN(date.getTime())) {
          validAuditDate = date;
          break;
        }
      }
      // The month is independently stored for older records with no exact day.
      // Keep those in the correct month/All Weeks without inventing a Case Date.
      const fallbackMonth = getStoredEvaluationMonthKey(record);
      const monthKey = validAuditDate ? getMonthKey(validAuditDate) : (fallbackMonth || "unknown");
      const monthDate = /^\d{4}-\d{2}$/.test(monthKey)
        ? new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)) - 1, 1)
        : null;
      const topicMaster = getTopicMasterByMonth(monthKey);
      const topics: Topic[] = topicMaster.map((master) => {
        const matched = record.topics.find((topic) => topic.code === master.code);
        const score = Number(matched?.score || 0);
        return {
          code: master.code,
          label: matched?.title || master.label,
          score: Number.isFinite(score) ? score : 0,
          max: master.max,
          pct: master.max > 0 ? Math.round(((Number.isFinite(score) ? score : 0) / master.max) * 100) : 0,
          comment: matched?.comment || "",
          deductions: matched?.deductions || [],
          issueTags: normalizeCaseIssueTags(matched?.issueTags),
        };
      });
      const finalScoreVal = Number(record.finalScore ?? topics.reduce((sum, topic) => sum + topic.score, 0));
      const evaluationKey = record.evaluationKey || `web-eval|${record.caseId}|${record.agentName}|${record.auditDate}|${record.id}`;
      const caseDateDisplay = validAuditDate ? formatAuditDateForDisplay(validAuditDate) : "-";
      const originalAuditTimestamp = getOriginalEvaluationTimestamp(record);
      const evaluationAuditDateDisplay = formatAuditTimestamp(
        originalAuditTimestamp || record.auditTimestamp || record.submittedAt || record.auditDate
      );
      const lastUpdatedAt = getEvaluationLastUpdatedAt(record);
      return {
        key: evaluationKey,
        evaluationKey,
        qaScheme: record.qaScheme,
        isTestCase: isTestCaseEvaluation(record),
        criticalError: record.criticalError === true,
        agent: toTitleCaseName(record.agentName || record.targetDisplayName || ""),
        sourceAgentName: canonicalizeAgentName(record.agentName || record.targetDisplayName || ""),
        seniorName: String(record.rawDataPreview?.Senior || record.rawDataPreview?.["Team Lead"] || ""),
        supervisorName: String(record.rawDataPreview?.Supervisor || ""),
        teamName: String(record.rawDataPreview?.Team || record.rawDataPreview?.["Team Name"] || ""),
        signatureComment: String(record.caseDescription || record.rawDataPreview?.["Final Comment"] || record.rawDataPreview?.Comment || ""),
        targetUsername: record.targetUsername,
        evaluatorName: String(record.evaluatorName || record.evaluatorUsername || "").trim(),
        caseDate: caseDateDisplay,
        evaluationAuditDate: evaluationAuditDateDisplay,
        auditDate: caseDateDisplay,
        auditDateObj: validAuditDate,
        auditTimestamp: formatAuditTimestamp(
          originalAuditTimestamp || record.auditTimestamp || record.submittedAt || record.auditDate
        ),
        lastUpdatedAt: lastUpdatedAt ? formatAuditTimestamp(lastUpdatedAt) : "",
        monthKey,
        monthLabel: getMonthLabel(monthDate),
        weekLabel: getWeekLabelFromAuditDate(validAuditDate),
        caseId: record.caseId,
        rawDataSourceName: "QA Evaluation Form",
        rawDataFileName: "QA Evaluation Form",
        caseUrl: record.caseUrl,
        waitingTime: record.waitingTime,
        serviceTime: record.serviceTime,
        inquiryTh: record.inquiry || "-",
        inquiryEn: record.inquiry || "-",
        caseDescription: record.caseDescription || "",
        processReference: record.processReference || "",
        caseImageUrl: record.evidenceUrls.filter((url) => !url.toLowerCase().endsWith(".pdf")).join("\n"),
        casePdfUrl: record.evidenceUrls.find((url) => url.toLowerCase().endsWith(".pdf")) || "",
        casePdfOriginalUrl: "",
        casePdfRevisedUrl: "",
        audioEvaluationId: String(record.id || record.evaluationKey || "").replace(/[\\/#?\[\]]/g, "_"),
        callLogs: namedRecordingCalls(record, record.callLogs || []),
        finalScore: finalScoreVal,
        previousScore: finalScoreVal,
        grade: scoreToGrade(finalScoreVal, monthKey),
        reviewStatus: "Original",
        topics,
        revisedTopics: null,
        displayRevisedTopicCodes: [],
      } as CaseItem;
    })
    .filter((item) => item.agent && item.caseId && isQaDashboardSupportedMonthKey(item.monthKey));
}

function isWithinDateRange(dateObj: Date | null, from?: string, to?: string) {
  if (!dateObj) return false;

  const checkDate = new Date(
    dateObj.getFullYear(),
    dateObj.getMonth(),
    dateObj.getDate(),
    12,
    0,
    0,
    0
  );

  if (from) {
    const fromDate = new Date(`${from}T00:00:00`);
    if (checkDate < fromDate) return false;
  }

  if (to) {
    const toDate = new Date(`${to}T23:59:59`);
    if (checkDate > toDate) return false;
  }

  return true;
}

function formatCurrencyTHB(value: number) {
  return new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: "THB",
    maximumFractionDigits: 0,
  }).format(value);
}

function getIncentiveResult(caseCount: number, avg: number, monthKey: string): IncentiveResult {
  if (caseCount < CASE_TARGET) {
    return {
      total: 0,
      cash: 0,
      promo: 0,
      label: "0 THB",
      remark: "ยังประเมินไม่ครบ 10 เคส",
    };
  }

  const grade = scoreToGrade(avg, monthKey);
  return getIncentiveByGrade(grade, monthKey);
}



function getPolicyMonthKeyForCases(cases: CaseItem[]) {
  const validMonthKeys = cases
    .map((item) => item.monthKey)
    .filter((item) => item && item !== "unknown")
    .sort((a, b) => a.localeCompare(b));

  return validMonthKeys.length ? validMonthKeys[validMonthKeys.length - 1] : "unknown";
}

function roundTo(value: number, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(Number(value) * factor + 1e-7) / factor;
}

function hasDisplayScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatCaseScore(value: unknown, decimals = 2) {
  return hasDisplayScore(value) ? value.toFixed(decimals) : "—";
}

function formatFixed(value: number, decimals = 2) {
  return roundTo(value, decimals).toFixed(decimals);
}

function mergeTopicSet(topics: Topic[], revisedTopics?: Topic[] | null) {
  if (!revisedTopics?.length) return topics;
  const revisedMap = new Map(revisedTopics.map((topic) => [topic.code, topic]));
  return topics.map((topic) => revisedMap.get(topic.code) || topic);
}

function buildAgentSummary(cases: CaseItem[]): Summary {
  const average =
    cases.reduce((sum, item) => sum + item.finalScore, 0) / Math.max(cases.length, 1);

  const gradeCounts: Record<Grade, number> = { A: 0, B: 0, C: 0, D: 0, F: 0, G: 0 };
  for (const item of cases) gradeCounts[item.grade] += 1;

  const topicPerformance = getTopicMasterByMonth(getPolicyMonthKeyForCases(cases)).map((master) => {
    const topics = cases
      .flatMap((item) =>
        item.reviewStatus === "Revised" && item.revisedTopics?.length
          ? mergeTopicSet(item.topics, item.revisedTopics)
          : item.topics
      )
      .filter((topic) => topic.code === master.code);

    if (!topics.length) {
      return {
        code: master.code,
        label: master.label,
        avgScore: "-",
        max: master.max,
        pct: "-",
      };
    }

    const avg = topics.reduce((sum, topic) => sum + topic.score, 0) / topics.length;
    const avgRounded = Number(formatFixed(avg, 2));
    return {
      code: master.code,
      label: master.label,
      avgScore: formatFixed(avgRounded, 2),
      max: master.max,
      pct: formatFixed((avgRounded / master.max) * 100, 2),
    };
  });

  return {
    averageDisplay: formatFixed(average, 2),
    gradeCounts,
    topicPerformance,
  };
}

function SongkranBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute left-[-40px] top-10 h-40 w-40 rounded-full bg-cyan-300/20 blur-3xl" />
      <div className="absolute right-0 top-12 h-36 w-36 rounded-full bg-fuchsia-300/20 blur-3xl" />
      <div className="absolute left-1/3 bottom-0 h-40 w-40 rounded-full bg-sky-300/15 blur-3xl" />
      <div className="absolute right-1/4 bottom-4 h-28 w-28 rounded-full bg-violet-300/15 blur-3xl" />
      <div className="absolute left-[10%] top-[20%] h-3 w-3 rounded-full bg-white/80" />
      <div className="absolute left-[18%] top-[12%] h-4 w-4 rounded-full bg-cyan-300/60" />
      <div className="absolute right-[12%] top-[18%] h-3 w-3 rounded-full bg-pink-300/50" />
    </div>
  );
}

function SongkranFlowerCorner({
  className = "",
}: {
  className?: string;
}) {
  return (
    <div className={`pointer-events-none absolute ${className}`}>
      <div className="relative h-12 w-12">
        <span className="absolute left-4 top-0 h-4 w-4 rounded-full bg-pink-300/70" />
        <span className="absolute left-0 top-4 h-4 w-4 rounded-full bg-fuchsia-300/70" />
        <span className="absolute left-4 top-8 h-4 w-4 rounded-full bg-cyan-300/70" />
        <span className="absolute left-8 top-4 h-4 w-4 rounded-full bg-sky-300/70" />
        <span className="absolute left-4 top-4 h-4 w-4 rounded-full bg-white/85 shadow-sm" />
      </div>
    </div>
  );
}

function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const overflowClass = className.includes("overflow-visible")
    ? "overflow-visible"
    : "overflow-hidden";

  return (
    <div
      data-case-filter-overflow-visible-v135-fix={overflowClass}
      data-case-filter-z-layer-v136="true"
      className={`relative min-w-0 ${overflowClass} rounded-[26px] border border-violet-200/70 bg-white/95 shadow-[0_10px_28px_rgba(76,29,149,0.08)] backdrop-blur-sm ${className}`}
    >
      {isSongkranThemeActive() ? (
        <SongkranFlowerCorner className="-right-2 -top-2 scale-75 opacity-70" />
      ) : null}
      {children}
    </div>
  );
}

function PanelHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  const songkranTheme = isSongkranThemeActive();

  return (
    <div
      className={`border-b px-5 py-4 ${
        songkranTheme
          ? "border-cyan-100 bg-gradient-to-r from-cyan-50 via-white to-fuchsia-50"
          : "border-violet-100 bg-gradient-to-r from-violet-50 via-white to-fuchsia-50"
      }`}
    >
      <div className="text-[17px] font-semibold tracking-tight text-slate-900">{title}</div>
      {subtitle ? <div className="mt-1 text-xs text-slate-500">{subtitle}</div> : null}
    </div>
  );
}

function PanelBody({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`p-5 lg:p-6 ${className}`}>{children}</div>;
}

function MetricCard({
  title,
  value,
  sub,
  accent = "from-white via-violet-50/40 to-fuchsia-50/60 border-violet-200/70",
  valueClassName = "text-slate-900",
  helper,
}: {
  title: string;
  value: string;
  sub: string;
  accent?: string;
  valueClassName?: string;
  helper?: React.ReactNode;
}) {
  return (
    <div
      className={`relative h-full overflow-hidden rounded-[24px] border bg-gradient-to-br ${accent} shadow-[0_8px_24px_rgba(91,33,182,0.07)]`}
    >
      <div className="h-1 bg-gradient-to-r from-violet-950 via-violet-700 to-fuchsia-500" />
      {isSongkranThemeActive() ? (
        <span className="pointer-events-none absolute right-3 top-3 h-3 w-3 rounded-full bg-cyan-300/70" />
      ) : null}
      <div className="flex min-h-[188px] flex-col p-5 lg:p-6">
        <div className="text-[13px] font-semibold tracking-wide text-slate-500">{title}</div>
        <div className={`mt-3 text-3xl font-bold tracking-tight lg:text-[36px] ${valueClassName}`}>
          {value}
        </div>
        {helper ? <div className="mt-3">{helper}</div> : null}
        <div className="mt-auto pt-3 text-xs leading-5 text-slate-500">{sub}</div>
      </div>
    </div>
  );
}

type PerformanceSummaryItem = {
  label: string;
  value: React.ReactNode;
  sub: string;
  valueClassName?: string;
  state?: string;
};

function PerformanceSummaryBar({
  scopeLabel,
  items,
}: {
  scopeLabel: string;
  items: PerformanceSummaryItem[];
}) {
  return (
    <section
      data-dashboard-summary-bar-v43="true"
      className="overflow-hidden rounded-[24px] border border-violet-200/70 bg-violet-100 shadow-[0_10px_28px_rgba(76,29,149,0.08)]"
      aria-label="Performance Summary"
    >
      <div className="flex flex-col gap-2 border-b border-violet-100 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-[17px] font-semibold tracking-tight text-slate-900">Performance Summary</div>
          <div className="mt-1 text-xs text-slate-500">Score, grade, progress and final monthly result</div>
        </div>
        <span className="w-fit rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700">
          {scopeLabel}
        </span>
      </div>
      <div className="grid gap-px bg-violet-100 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((item) => (
          <div
            key={item.label}
            data-summary-state={item.state || undefined}
            className="flex min-h-[150px] min-w-0 flex-col bg-white px-5 py-5"
          >
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{item.label}</div>
            <div className={`mt-2 break-words text-2xl font-bold tracking-tight ${item.valueClassName || "text-slate-900"}`}>
              {item.value}
            </div>
            <div className="mt-auto pt-3 text-xs leading-5 text-slate-500">{item.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

type GradeGuideRow = {
  range: string;
  grade: Grade;
};

function getGradeGuideRows(monthKey: string): GradeGuideRow[] {
  switch (getIncentivePolicyKey(monthKey)) {
    case "JAN_FEB_2026":
      return [
        { range: "80-100", grade: "A" },
        { range: "70-79", grade: "B" },
        { range: "60-69", grade: "C" },
        { range: "<60", grade: "D" },
      ];
    case "MAR_2026":
      return [
        { range: "90-100", grade: "A" },
        { range: "80-89", grade: "B" },
        { range: "70-79", grade: "C" },
        { range: "60-69", grade: "D" },
        { range: "<60", grade: "F" },
      ];
    default:
      return [
        { range: "90-100", grade: "A" },
        { range: "85-89", grade: "B" },
        { range: "80-84", grade: "C" },
        { range: "<80", grade: "D" },
      ];
  }
}

function getGradePolicyLabel(monthKey: string) {
  if (monthKey === "2026-01") return "January 2026 policy · Cash + RBH Promo";
  if (monthKey === "2026-02") return "February 2026 policy";
  if (monthKey === "2026-03") return "March-only policy";
  if (monthKey === "2026-04") return "April 2026 policy · Cash + RBH Promo";
  return "Current policy · April 2026 onward";
}

function WeeklySnapshotCard({
  label,
  caseCount,
  averageDisplay,
  isActive,
  onClick,
}: {
  label: string;
  caseCount: number;
  averageDisplay: string;
  isActive: boolean;
  onClick: () => void;
}) {
  const songkranTheme = isSongkranThemeActive();

  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative w-full overflow-hidden rounded-[22px] border px-4 py-4 text-left transition-all duration-200 ${
        isActive
          ? songkranTheme
            ? "border-cyan-300 bg-gradient-to-br from-cyan-100 to-fuchsia-100 shadow-[0_10px_24px_rgba(34,211,238,0.18)]"
            : "border-violet-400 bg-gradient-to-br from-violet-100 to-fuchsia-100 shadow-[0_10px_24px_rgba(109,40,217,0.18)]"
          : "border-violet-100 bg-white hover:-translate-y-0.5 hover:border-violet-300 hover:bg-violet-50/70 hover:shadow-[0_8px_18px_rgba(109,40,217,0.10)]"
      }`}
    >
      {songkranTheme && isActive ? (
        <span className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5 rounded-full bg-cyan-300/80" />
      ) : null}

      <div className="font-semibold text-slate-900">{label}</div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-2xl border border-violet-100 bg-white/90 p-3">
          <div className="text-slate-500">Average Score</div>
          <div className="mt-1 text-lg font-semibold text-slate-900">{averageDisplay}</div>
        </div>
        <div className="rounded-2xl border border-violet-100 bg-white/90 p-3">
          <div className="text-slate-500">Cases</div>
          <div className="mt-1 text-lg font-semibold text-slate-900">{caseCount}</div>
        </div>
      </div>
    </button>
  );
}

type CompactSelectOption = {
  value: string;
  label: string;
  parts?: string[];
};

function CompactAlignedSelect({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  value: string;
  options: CompactSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value) || options[0];

  return (
    <div
      className="relative min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className="relative flex h-12 w-full min-w-0 items-center justify-start rounded-xl border border-white/50 bg-white px-4 pr-10 text-left text-sm font-semibold text-slate-900 shadow-[0_4px_14px_rgba(15,23,42,0.14)] outline-none transition hover:border-violet-200 hover:bg-violet-50 focus:border-violet-300 focus:ring-4 focus:ring-white/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
      >
        <span className="w-full min-w-0 truncate text-left">{selected?.label || "-"}</span>
        <svg viewBox="0 0 24 24" className={`absolute right-4 h-4 w-4 shrink-0 text-violet-700 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>

      {open ? (
        <div role="listbox" aria-label={ariaLabel} className="absolute left-0 top-full z-[500] mt-2 max-h-72 w-full min-w-[220px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-[0_22px_50px_rgba(15,23,42,0.30)]">
          {options.map((option) => {
            return (
              <button
                key={option.value || "all"}
                type="button"
                role="option"
                aria-selected={option.value === value}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition ${option.value === value ? "bg-violet-700 text-white shadow-sm" : "text-slate-700 hover:bg-violet-50 hover:text-violet-800"}`}
              >
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] ${option.value === value ? "border-white/60 bg-white/15" : "border-slate-300 text-transparent"}`}>✓</span>
                <span className="whitespace-nowrap">{option.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function parseInputDateValue(value: string) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateRangeValue(value: string) {
  const date = parseInputDateValue(value);
  if (!date) return "-";
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
}

function formatCompactDate(date: Date, includeYear = true) {
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    ...(includeYear ? { year: "numeric" } : {}),
  });
}

function formatCompactDateRange(dateFrom: string, dateTo: string) {
  const from = parseInputDateValue(dateFrom);
  const to = parseInputDateValue(dateTo);
  if (!from || !to) return "Select date range";

  const sameYear = from.getFullYear() === to.getFullYear();
  const sameMonth = sameYear && from.getMonth() === to.getMonth();
  if (sameMonth) {
    return `${String(from.getDate()).padStart(2, "0")}–${formatCompactDate(to)}`;
  }
  if (sameYear) {
    return `${formatCompactDate(from, false)}–${formatCompactDate(to)}`;
  }
  return `${formatCompactDate(from)}–${formatCompactDate(to)}`;
}

function formatCompactWeekLabel(value: string) {
  const dateParts = String(value || "").match(/\d{2}\/\d{2}\/\d{4}/g);
  if (!dateParts || dateParts.length < 2) return value;

  const parseDisplayDate = (displayValue: string) => {
    const [day, month, year] = displayValue.split("/").map(Number);
    const date = new Date(year, month - 1, day);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const from = parseDisplayDate(dateParts[0]);
  const to = parseDisplayDate(dateParts[1]);
  if (!from || !to) return value;

  const sameYear = from.getFullYear() === to.getFullYear();
  const sameMonth = sameYear && from.getMonth() === to.getMonth();
  if (sameMonth) {
    const month = to.toLocaleDateString("en-GB", { month: "short" });
    return `${String(from.getDate()).padStart(2, "0")}–${String(to.getDate()).padStart(2, "0")} ${month}`;
  }
  return `${formatCompactDate(from, false)}–${formatCompactDate(to, false)}`;
}

function getCalendarCells(monthDate: Date) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: 42 }, (_, index) => {
    const day = index - firstWeekday + 1;
    return day >= 1 && day <= daysInMonth ? new Date(year, month, day) : null;
  });
}

function DateRangePicker({
  dateFrom,
  dateTo,
  onChange,
  onClear,
}: {
  dateFrom: string;
  dateTo: string;
  onChange: (nextFrom: string, nextTo: string) => void;
  onClear: () => void;
}) {
  const initialFrom = parseInputDateValue(dateFrom) || TODAY;
  const initialTo = parseInputDateValue(dateTo) || initialFrom;
  const [open, setOpen] = useState(false);
  const [selectingEnd, setSelectingEnd] = useState(false);
  const [leftMonth, setLeftMonth] = useState(() => new Date(initialFrom.getFullYear(), initialFrom.getMonth(), 1));
  const [rightMonth, setRightMonth] = useState(() => {
    const sameMonth = initialFrom.getFullYear() === initialTo.getFullYear() && initialFrom.getMonth() === initialTo.getMonth();
    return sameMonth
      ? new Date(initialFrom.getFullYear(), initialFrom.getMonth() + 1, 1)
      : new Date(initialTo.getFullYear(), initialTo.getMonth(), 1);
  });

  useEffect(() => {
    if (!open) return;
    const nextFrom = parseInputDateValue(dateFrom) || TODAY;
    const nextTo = parseInputDateValue(dateTo) || nextFrom;
    setLeftMonth(new Date(nextFrom.getFullYear(), nextFrom.getMonth(), 1));
    const sameMonth = nextFrom.getFullYear() === nextTo.getFullYear() && nextFrom.getMonth() === nextTo.getMonth();
    setRightMonth(sameMonth ? new Date(nextFrom.getFullYear(), nextFrom.getMonth() + 1, 1) : new Date(nextTo.getFullYear(), nextTo.getMonth(), 1));
  }, [open, dateFrom, dateTo]);

  const startDate = parseInputDateValue(dateFrom);
  const endDate = parseInputDateValue(dateTo);
  const startTime = startDate?.getTime() || 0;
  const endTime = endDate?.getTime() || 0;
  const weekdayLabels = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  const chooseDate = (date: Date) => {
    const nextValue = formatInputDate(date);
    if (!selectingEnd || !startDate) {
      onChange(nextValue, nextValue);
      setSelectingEnd(true);
      return;
    }

    if (date.getTime() < startDate.getTime()) onChange(nextValue, dateFrom);
    else onChange(dateFrom, nextValue);
    setSelectingEnd(false);
  };

  const renderMonth = (monthDate: Date, side: "left" | "right") => (
    <section className="min-w-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        {side === "left" ? <button type="button" aria-label="Previous month" onClick={() => setLeftMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))} className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet-200 text-violet-700 transition hover:bg-violet-50"><span aria-hidden="true">‹</span></button> : <span className="h-8 w-8" aria-hidden="true" />}
        <div className="text-sm font-bold text-slate-900">{getMonthLabel(monthDate)}</div>
        {side === "right" ? <button type="button" aria-label="Next month" onClick={() => setRightMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))} className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet-200 text-violet-700 transition hover:bg-violet-50"><span aria-hidden="true">›</span></button> : <span className="h-8 w-8" aria-hidden="true" />}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {weekdayLabels.map((label) => <div key={`${side}-${label}`} className="py-1 text-center text-[10px] font-bold uppercase text-slate-400">{label}</div>)}
        {getCalendarCells(monthDate).map((date, index) => {
          if (!date) return <span key={`${side}-empty-${index}`} className="h-8" aria-hidden="true" />;
          const time = date.getTime();
          const isEdge = time === startTime || time === endTime;
          const inRange = Boolean(startTime && endTime && time > startTime && time < endTime);
          return <button key={`${side}-${formatInputDate(date)}`} type="button" onClick={() => chooseDate(date)} aria-label={formatDateRangeValue(formatInputDate(date))} aria-pressed={isEdge} className={`h-8 rounded-lg text-[11px] font-bold transition ${isEdge ? "bg-violet-600 text-white shadow-sm" : inRange ? "bg-violet-100 text-violet-800" : "text-slate-700 hover:bg-violet-50 hover:text-violet-800"}`}>{date.getDate()}</button>;
        })}
      </div>
    </section>
  );

  return (
    <div
      className="relative min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button type="button" aria-label="Date Range" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((current) => !current)} className="relative flex h-12 w-full min-w-0 items-center justify-center rounded-xl border border-violet-200 bg-white pl-4 pr-20 text-center text-sm font-medium text-slate-800 outline-none transition hover:border-violet-300 focus:border-violet-400 focus:ring-4 focus:ring-violet-100">
        <span className="w-full min-w-0 truncate text-center">{formatCompactDateRange(dateFrom, dateTo)}</span>
        <svg viewBox="0 0 24 24" className="absolute right-4 h-5 w-5 shrink-0 text-violet-600" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>
      </button>

      {dateFrom || dateTo ? (
        <button
          type="button"
          data-date-range-clear-v42="true"
          aria-label="Clear Date Range"
          onClick={(event) => {
            event.stopPropagation();
            setOpen(false);
            setSelectingEnd(false);
            onClear();
          }}
          className="absolute right-11 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-violet-50 hover:text-violet-700 focus:outline-none focus:ring-2 focus:ring-violet-200"
        >
          <span aria-hidden="true">×</span>
        </button>
      ) : null}

      {open ? (
        <div role="dialog" aria-label="Choose Date Range" className="absolute right-0 top-full z-[510] mt-2 w-[580px] max-w-[calc(100vw-2rem)] rounded-[20px] border border-violet-200 bg-white p-3.5 shadow-[0_24px_60px_rgba(30,41,59,0.28)]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><div className="text-sm font-black text-slate-900">Choose Date Range</div><div className="mt-1 text-xs text-slate-500">{selectingEnd ? "Choose end date" : "Choose start date"}</div></div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold"><span className="rounded-full bg-violet-50 px-3 py-1.5 text-violet-700">From {formatDateRangeValue(dateFrom)}</span><span className="rounded-full bg-sky-50 px-3 py-1.5 text-sky-700">To {formatDateRangeValue(dateTo)}</span></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {renderMonth(leftMonth, "left")}
            {renderMonth(rightMonth, "right")}
          </div>
          <div className="mt-3 flex justify-end"><button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-violet-700">Done</button></div>
        </div>
      ) : null}
    </div>
  );
}

function splitCaseNavigatorIntent(thValue: string, enValue: string) {
  const thaiSource = String(thValue || "").trim();
  const englishSource = String(enValue || "").trim();
  const combined = thaiSource || englishSource || "-";
  const trailingEnglish = combined.match(/^([\s\S]*?)\s*\(([^()]*[A-Za-z][^()]*)\)\s*$/);

  if (trailingEnglish) {
    return {
      thai: trailingEnglish[1].trim() || "-",
      english: trailingEnglish[2].trim(),
    };
  }

  if (englishSource && englishSource !== thaiSource) {
    return {
      thai: thaiSource || "-",
      english: englishSource,
    };
  }

  return {
    thai: combined,
    english: "",
  };
}

function CaseNavigatorCard({
  item,
  isSelected,
  onSelect,
}: {
  item: CaseItem;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const songkranTheme = isSongkranThemeActive();
  const intent = splitCaseNavigatorIntent(item.inquiryTh, item.inquiryEn);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      data-case-navigator-compact-v52="true"
      className={`qa-case-watermark-card group relative flex h-full min-h-[210px] cursor-pointer flex-col overflow-hidden rounded-[20px] border px-3.5 py-3 text-left transition-all duration-200 ${
        isSelected
          ? songkranTheme
            ? "border-cyan-300 bg-gradient-to-br from-cyan-50 via-white to-fuchsia-50 shadow-[0_10px_24px_rgba(34,211,238,0.16)]"
            : "border-violet-400 bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 shadow-[0_10px_24px_rgba(109,40,217,0.16)]"
          : "border-violet-200/80 bg-white hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-[0_10px_22px_rgba(109,40,217,0.11)]"
      }`}
    >
      <CaseWatermarks item={item} />
      <span
        className={`pointer-events-none absolute inset-y-0 left-0 w-1 ${
          songkranTheme
            ? "bg-gradient-to-b from-cyan-400 via-sky-400 to-fuchsia-400"
            : "bg-gradient-to-b from-sky-400 via-violet-400 to-emerald-400"
        }`}
        aria-hidden="true"
      />

      <div className="flex items-start justify-between gap-3 pl-1">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-black leading-5 text-slate-950">{item.caseId}</div>
          {isTestCaseEvaluation(item) ? <TestCaseBadge /> : null}
          <div className="mt-0.5 text-[11px] font-semibold text-slate-500">{item.auditDate}</div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full border px-2 text-[11px] font-black ${gradeTone(
              item.grade
            )}`}
          >
            {item.grade}
          </span>
          <span
            className={`inline-flex h-7 items-center rounded-full border px-2.5 text-[10px] font-bold ${reviewTone(
              item.reviewStatus
            )}`}
          >
            {item.reviewStatus}
          </span>
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-3 pl-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.10)]" />
          <span className="truncate text-[12px] font-bold text-slate-900">{item.agent || "Not recorded"}</span>
        </div>
        <span
          className={`inline-flex shrink-0 items-center rounded-xl border px-2.5 py-1.5 text-[12px] font-black tabular-nums shadow-sm ${scoreBadgeTone(
            item.finalScore
          )}`}
        >
          {formatCaseScore(item.finalScore)}
        </span>
      </div>

      <div className="mt-2.5 min-h-[76px] rounded-[15px] border border-violet-100 bg-gradient-to-br from-violet-50/95 to-fuchsia-50/70 px-3 py-2.5">
        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-violet-600">Intent</div>
        <div className="mt-1 line-clamp-2 text-[12px] font-bold leading-[1.25rem] text-slate-900">
          {intent.thai}
        </div>
        {intent.english ? (
          <div className="mt-0.5 line-clamp-1 text-[11px] font-semibold leading-4 text-slate-500">
            {intent.english}
          </div>
        ) : null}
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5 pl-1 text-[10px] font-semibold text-slate-500">
        <span className="min-w-0 truncate">{item.weekLabel}</span>
        <span className="inline-flex shrink-0 items-center gap-1 font-black text-violet-700">
          Open Case
          <span className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true">→</span>
        </span>
      </div>
    </div>
  );
}

function ReviewStatusBadge({ item }: { item: CaseItem }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${reviewTone(
          item.reviewStatus
        )}`}
      >
        {item.reviewStatus}
      </span>
      {item.reviewStatus === "Revised" && typeof item.previousScore === "number" ? (
        <span className="text-xs font-medium text-violet-700">
          {Math.round(item.previousScore)} → {Math.round(item.finalScore)}
        </span>
      ) : null}
    </div>
  );
}

function TopicPerformanceTable({
  items,
  selectedTopicCode = "",
  onSelectTopic,
}: {
  items: TopicSummary[];
  selectedTopicCode?: string;
  onSelectTopic?: (topicCode: string) => void;
}) {
  const rankedItems = [...items].sort((a, b) => {
    if (a.pct === "-") return 1;
    if (b.pct === "-") return -1;
    return Number(b.pct) - Number(a.pct);
  });
  const scoredItems = rankedItems.filter((item) => item.pct !== "-");
  const strongestCode = scoredItems[0]?.code || "";
  const coachingCode = scoredItems.length > 1 ? scoredItems[scoredItems.length - 1]?.code || "" : "";

  return (
    <div data-ranked-topic-performance-v46="true" className="min-w-0 overflow-hidden rounded-2xl border border-violet-100">
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col className="w-14" />
          <col className="hidden w-16 md:table-column" />
          <col />
          <col className="hidden w-24 sm:table-column" />
          <col className="hidden w-32 sm:table-column" />
          <col className="w-20" />
          <col className="hidden w-36 lg:table-column" />
        </colgroup>
        <thead>
          <tr className="bg-gradient-to-r from-violet-950 via-violet-800 to-fuchsia-700 text-[11px] text-white">
            <th className="px-3 py-3 text-center">Rank</th>
            <th className="hidden px-3 py-3 text-center md:table-cell">Topic</th>
            <th className="px-3 py-3 text-left">Description</th>
            <th className="hidden px-3 py-3 text-center sm:table-cell">Max Score</th>
            <th className="hidden px-3 py-3 text-center sm:table-cell">Score Received</th>
            <th className="px-3 py-3 text-center">Avg %</th>
            <th className="hidden px-3 py-3 text-left lg:table-cell">Focus</th>
          </tr>
        </thead>
        <tbody>
          {rankedItems.map((entry, index) => {
            const isStrongest = entry.code === strongestCode;
            const isCoachingFocus = entry.code === coachingCode;
            const focusLabel = isStrongest ? "Strongest" : isCoachingFocus ? "Coaching Focus" : "";
            return (
              <tr
                key={entry.code}
                className={
                  selectedTopicCode === entry.code
                    ? "bg-violet-100/90 outline outline-1 outline-violet-300"
                    : isStrongest
                      ? "bg-emerald-50/80"
                      : isCoachingFocus
                        ? "bg-rose-50/80"
                        : "bg-white"
                }
              >
                <td className="border-t border-slate-200 px-3 py-3 text-center">
                  <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold ${
                    isStrongest
                      ? "border-emerald-200 bg-emerald-100 text-emerald-800"
                      : isCoachingFocus
                        ? "border-rose-200 bg-rose-100 text-rose-800"
                        : "border-violet-200 bg-violet-50 text-violet-800"
                  }`}>{index + 1}</span>
                </td>
                <td className="hidden border-t border-slate-200 px-3 py-3 text-center font-semibold text-violet-700 md:table-cell">{entry.code}</td>
                <td className="border-t border-slate-200 px-3 py-3">
                  {onSelectTopic ? (
                    <button
                      type="button"
                      onClick={() => onSelectTopic(entry.code)}
                      className="break-words text-left font-semibold text-slate-900 underline-offset-4 transition hover:text-violet-700 hover:underline"
                      aria-pressed={selectedTopicCode === entry.code}
                      title="กรอง Case Explorer ด้วยเคสที่ถูกหักในหัวข้อนี้"
                    >
                      {entry.label}
                    </button>
                  ) : (
                    <div className="break-words font-semibold text-slate-900">{entry.label}</div>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] lg:hidden">
                    <span className="text-slate-500 md:hidden">Topic {entry.code}</span>
                    {focusLabel ? (
                      <span className={`rounded-full border px-2 py-0.5 font-semibold ${
                        isStrongest
                          ? "border-emerald-200 bg-emerald-100 text-emerald-700"
                          : "border-rose-200 bg-rose-100 text-rose-700"
                      }`}>{focusLabel}</span>
                    ) : null}
                  </div>
                </td>
                <td className="hidden border-t border-slate-200 px-3 py-3 text-center font-semibold text-slate-600 sm:table-cell">{entry.max}</td>
                <td className="hidden border-t border-slate-200 px-3 py-3 text-center font-semibold text-slate-800 sm:table-cell">{entry.avgScore}</td>
                <td className="border-t border-slate-200 px-3 py-3 text-center font-bold text-violet-800">{entry.pct === "-" ? "-" : `${entry.pct}%`}</td>
                <td className="hidden border-t border-slate-200 px-3 py-3 lg:table-cell">
                  {focusLabel ? (
                    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                      isStrongest
                        ? "border-emerald-200 bg-emerald-100 text-emerald-700"
                        : "border-rose-200 bg-rose-100 text-rose-700"
                    }`}>{focusLabel}</span>
                  ) : <span className="text-slate-300">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function getOriginalTopicMap(topics: Topic[]) {
  return new Map(topics.map((topic) => [topic.code, topic]));
}

function normalizeCommentForCompare(value?: string) {
  return richTextToPlainText(value).replace(/\s+/g, " ").trim();
}

function normalizeAppealReason(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

const NO_APPEAL_TEXT = "ไม่อุทธรณ์หัวข้อนี้";

function isNoAppealReason(value: unknown) {
  const text = normalizeAppealReason(value);
  if (!text) return false;
  const normalized = text.toLowerCase();
  return (
    normalized === NO_APPEAL_TEXT.toLowerCase() ||
    normalized === "เนเธกเนเธญเธธเธ—เธเธฃเธ“เนเธซเธฑเธงเธเนเธญเธเธตเน" ||
    normalized === "not appeal" ||
    normalized === "no appeal" ||
    normalized.includes("ไม่อุทธรณ์") ||
    normalized.includes("เนเธกเนเธญเธธเธ—เธเธฃเธ“เน")
  );
}

function hasMeaningfulTextChange(originalValue?: string, revisedValue?: string) {
  const original = normalizeCommentForCompare(originalValue);
  const revised = normalizeCommentForCompare(revisedValue);

  if (!revised) return false;
  if (!original) return revised.length > 0;

  return original !== revised;
}

function hasRealTopicChange(
  originalScore: unknown,
  revisedScore: unknown,
  originalComment: unknown,
  revisedComment: unknown
) {
  const originalScoreNum =
    originalScore !== null && originalScore !== "" && !Number.isNaN(Number(originalScore))
      ? Number(originalScore)
      : null;

  const revisedScoreNum =
    revisedScore !== null && revisedScore !== "" && !Number.isNaN(Number(revisedScore))
      ? Number(revisedScore)
      : null;

  const originalCommentText = normalizeCommentForCompare(String(originalComment ?? ""));
  const revisedCommentText = normalizeCommentForCompare(String(revisedComment ?? ""));

  const scoreChanged =
    originalScoreNum !== null &&
    revisedScoreNum !== null &&
    originalScoreNum !== revisedScoreNum;

  const commentChanged = revisedCommentText !== "" && revisedCommentText !== originalCommentText;

  return scoreChanged || commentChanged;
}

function isTopicChanged(originalTopic: Topic | undefined, revisedTopic: Topic) {
  if (!originalTopic) return false;

  const scoreChanged = Number(originalTopic.score) !== Number(revisedTopic.score);
  const commentChanged = hasMeaningfulTextChange(originalTopic.comment, revisedTopic.comment);

  return scoreChanged || commentChanged || appealIssueTagsChanged({ issueTags: originalTopic.issueTags, decision: "Approved", revisedIssueTags: revisedTopic.issueTags });
}

function CaseDetailIssueTags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
      <span className="text-[13px] font-semibold text-slate-600">Tag ที่พบปัญหา :</span>
      {tags.map((name) => (
        <span key={name} className="max-w-full break-words rounded-full border border-amber-300 bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-950">
          {name}
        </span>
      ))}
    </div>
  );
}

function CaseDetailTopicTable({
  topics,
  monthKey = "",
  qaScheme,
  revisedTopics,
  reviewStatus,
  displayRevisedTopicCodes = [],
  appealActionHistory = [],
  appealReviewSummary,
  appealStatus,
  appealReviewedTopics,
  appealSubmittedBy,
  appealSubmittedAt,
  appealAdditionalOpenedAt,
  appealAdditionalSubmittedAt,
  appealAdditionalReviewedAt,
  appealReviewedBy,
  appealReviewedAt,
  originalQaName,
  originalAuditDate,
  caseId,
  targetUsername,
}: {
  topics: Topic[];
  monthKey?: string;
  qaScheme?: string;
  revisedTopics?: Topic[] | null;
  reviewStatus?: ReviewStatus;
  displayRevisedTopicCodes?: string[];
  appealActionHistory?: readonly AppealAction[];
  appealReviewSummary?: string;
  appealStatus?: AppealDecision;
  appealReviewedTopics?: AppealReviewedTopic[] | null;
  appealSubmittedBy?: string;
  appealSubmittedAt?: string;
  appealAdditionalOpenedAt?: string;
  appealAdditionalSubmittedAt?: string;
  appealAdditionalReviewedAt?: string;
  appealReviewedBy?: string;
  appealReviewedAt?: string;
  originalQaName?: string;
  originalAuditDate?: string;
  caseId?: string;
  targetUsername?: string;
}) {
  const [allTopicsOpen, setAllTopicsOpen] = useState(false);
  const [openTopicCode, setOpenTopicCode] = useState<string | null>(null);
  // case-detail-original-comment-metadata-v1
  const displayCodeSet = new Set(displayRevisedTopicCodes);

  // case-detail-topics-safe-array-v1
  // Some refreshed/cached case records can temporarily arrive without a topics
  // array. Never let that transient shape crash the whole Dashboard.
  const safeTopics = Array.isArray(topics) ? topics : [];
  const rows = safeTopics
    .map((originalTopic) => {
      const revisedTopic =
        reviewStatus === "Revised" && revisedTopics?.length
          ? revisedTopics.find((item) => item.code === originalTopic.code)
          : undefined;
      const appealReviewTopic =
        appealStatus === "Approved" || appealStatus === "Rejected" || appealStatus === "Partially Approved"
          ? appealReviewedTopics?.find((item) => item.code === originalTopic.code)
          : undefined;
      const rejectedReviewTopic = getAppealTopicDecision(appealReviewTopic, appealStatus) === "Rejected" ? appealReviewTopic : undefined;
      const allowedToShowRevised = displayCodeSet.has(originalTopic.code);
      const changed =
        reviewStatus === "Revised" &&
        allowedToShowRevised &&
        !!revisedTopic &&
        isTopicChanged(originalTopic, revisedTopic);
      const shownTopic = changed && revisedTopic ? revisedTopic : originalTopic;
      if (!shownTopic || shownTopic.max <= 0) return null;
      const pct = Number(shownTopic.pct || 0);
      let statusLabel = "Need Improvement";
      let statusClass = "text-rose-700";
      if (pct >= 90) {
        statusLabel = "Excellent";
        statusClass = "text-emerald-700";
      } else if (pct >= 80) {
        statusLabel = "Good";
        statusClass = "text-sky-700";
      } else if (pct >= 60) {
        statusLabel = "Fair";
        statusClass = "text-amber-700";
      }

      return {
        originalTopic,
        revisedTopic,
        appealReviewTopic,
        rejectedReviewTopic,
        shownTopic,
        displayLabel: getCaseDetailTopicTitle(shownTopic.code, shownTopic.label, monthKey, qaScheme),
        issueTags: normalizeCaseIssueTags(shownTopic.issueTags ?? originalTopic.issueTags),
        changed,
        pct,
        statusLabel,
        statusClass,
      };
    })
    .filter(Boolean) as Array<{
      originalTopic: Topic;
      revisedTopic?: Topic;
      appealReviewTopic?: AppealReviewedTopic;
      rejectedReviewTopic?: AppealReviewedTopic;
      shownTopic: Topic;
      displayLabel: string;
      issueTags: string[];
      changed: boolean;
      pct: number;
      statusLabel: string;
      statusClass: string;
    }>;

  return (
    <div data-topic-view-controls="true">
      <div className="mb-3 flex justify-end">
        <button type="button" aria-pressed={allTopicsOpen}
          onClick={() => { setAllTopicsOpen(!allTopicsOpen); setOpenTopicCode(null); }}
          className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100">
          {allTopicsOpen ? "Collapse All" : "All View"}
        </button>
      </div>
      <div className="space-y-2">
        {rows.length ? rows.map((row, index) => (
          <details
            key={`${row.shownTopic.code}-${index}`}
            className="group border-b border-violet-100 last:border-b-0"
            open={allTopicsOpen || openTopicCode === row.shownTopic.code}
          >
            <summary onClick={(event) => {
              event.preventDefault();
              setOpenTopicCode(allTopicsOpen ? row.shownTopic.code : openTopicCode === row.shownTopic.code ? null : row.shownTopic.code);
              setAllTopicsOpen(false);
            }} className="cursor-pointer rounded-xl px-2 py-4 text-[15px] font-semibold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500">
              {row.shownTopic.code} {row.displayLabel}
              <span className="float-right ml-3 text-sm font-bold text-violet-700">{row.shownTopic.score} / {row.shownTopic.max}</span>
            </summary>
            <div className="pb-6 pt-2">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="text-[20px] font-bold tracking-tight text-slate-900">
                  {row.shownTopic.code} {row.displayLabel}
                </div>
                {row.changed && row.revisedTopic ? (
                  <div className="mt-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-violet-700">
                    Revised topic review
                  </div>
                ) : row.rejectedReviewTopic ? (
                  <div className="mt-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-rose-700">
                    Rejected appeal review
                  </div>
                ) : null}
              </div>

              <div className="shrink-0 text-left lg:min-w-[280px] lg:text-right">
                <div className={`text-sm font-bold ${row.statusClass}`}>{row.statusLabel}</div>
                {row.changed && row.revisedTopic ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 lg:justify-end">
                    <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[12px] font-semibold text-slate-700">
                      Original {row.originalTopic.score}/{row.originalTopic.max} • {Number(row.originalTopic.pct || 0).toFixed(1)}%
                    </span>
                    <span className="inline-flex rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-[12px] font-semibold text-violet-700">
                      Revised {row.revisedTopic.score}/{row.revisedTopic.max} • {Number(row.revisedTopic.pct || 0).toFixed(1)}%
                    </span>
                  </div>
                ) : (
                  <div className="mt-1 text-sm text-slate-600">
                    {row.shownTopic.score}/{row.shownTopic.max} ({row.pct.toFixed(1)}%)
                  </div>
                )}
              </div>
            </div>


            <div className="mt-4 space-y-4">
              {row.appealReviewTopic ? (
                <>
                  <div className="rounded-[20px] border border-slate-200 bg-slate-50 px-4 py-4">
                    <div className="space-y-1 text-[13px] font-semibold text-slate-700">
                      <div><span className="font-extrabold">QA:</span> {originalQaName || "Songpon Phothong"}</div>
                      <div><span className="font-extrabold">Audit Date:</span> {originalAuditDate || "-"}</div>
                    </div>
                    <div className="mt-3 text-[13px] font-semibold text-slate-600">Original Comment</div>
                    <div className="mt-3 whitespace-pre-line leading-7 text-slate-800">
                      <RichTextContent value={row.originalTopic.comment} fallback="ยังไม่มี Evaluation Comment" />
                    </div>
                    <CaseDetailIssueTags tags={row.issueTags} />
                  </div>

                  {!appealActionHistory.some(action => action.topics.some(topic => topic.code === row.shownTopic.code)) && <>
                  <div className="rounded-[20px] border border-amber-200 bg-amber-50/80 px-4 py-4">
                    <div className="space-y-1 text-[13px] font-semibold text-amber-950">
                      <div><span className="font-extrabold">Admin:</span> {appealSubmittedBy || "-"}</div>
                      <div><span className="font-extrabold">Original Appeal Submit:</span> {formatBangkokDateTime(appealSubmittedAt || null)}</div>
                      {appealAdditionalOpenedAt ? <div><span className="font-extrabold">Additional Round Opened:</span> {formatBangkokDateTime(appealAdditionalOpenedAt)}</div> : null}
                      {appealAdditionalSubmittedAt ? <div><span className="font-extrabold">Additional Appeal Submit:</span> {formatBangkokDateTime(appealAdditionalSubmittedAt)}</div> : null}
                    </div>
                    <div className="mt-4 text-[13px] font-semibold text-amber-700">Appeal Reason</div>
                    <div className="mt-2 whitespace-pre-line leading-7 text-amber-950">
                      <RichTextContent value={row.appealReviewTopic.appealReason} fallback="ไม่พบ Appeal Reason" />
                    </div>
                    {row.appealReviewTopic.evidenceImages?.length ? (
                      <div className="mt-3 border-t border-amber-200 pt-3">
                        <div className="text-[13px] font-semibold text-amber-800">รูปภาพหลักฐานการอุทธรณ์</div>
                        <AppealEvidenceGallery images={row.appealReviewTopic.evidenceImages} caseId={caseId} startIndex={appealEvidenceStartIndex(appealReviewedTopics, row.appealReviewTopic.code)} />
                      </div>
                    ) : null}
                  </div>

                  <div className={`rounded-[20px] border px-4 py-4 ${row.rejectedReviewTopic ? "border-rose-200 bg-rose-50/80" : "border-violet-200 bg-violet-50"}`}>
                    <div className={`space-y-1 text-[13px] font-semibold ${row.rejectedReviewTopic ? "text-rose-800" : "text-violet-800"}`}>
                      <div><span className="font-extrabold">QA:</span> {appealReviewedBy || "-"}</div>
                      <div><span className="font-extrabold">Appeal Result:</span> {formatBangkokDateTime(appealReviewedAt || null)}</div>
                      {appealAdditionalReviewedAt ? <div><span className="font-extrabold">Additional Appeal Reviewed:</span> {formatBangkokDateTime(appealAdditionalReviewedAt)}</div> : null}
                      <div><span className="font-extrabold">Decision:</span> {getAppealTopicDecision(row.appealReviewTopic, appealStatus)}</div>
                    </div>
                    <div className={`mt-4 text-[13px] font-semibold ${row.rejectedReviewTopic ? "text-rose-700" : "text-violet-700"}`}>
                      {row.rejectedReviewTopic ? "Reject Reason" : "Revised Comment"}
                    </div>
                    <div className={`mt-2 whitespace-pre-line leading-7 ${row.rejectedReviewTopic ? "text-rose-800" : "text-violet-700"}`}>
                      <RichTextContent
                        value={row.rejectedReviewTopic
                          ? row.appealReviewTopic.comment
                          : row.revisedTopic?.comment || row.appealReviewTopic.comment}
                        fallback={row.rejectedReviewTopic ? "ไม่พบ Reject Reason" : "ยังไม่มี Revised Comment"}
                      />
                    </div>
                    {row.appealReviewTopic.qaEvidenceImages?.length ? (
                      <div className="mt-3 border-t border-violet-200 pt-3">
                        <div className="text-[13px] font-semibold">รูปหลักฐานที่ QA แนบประกอบ {row.rejectedReviewTopic ? "Reject Reason" : "Revised Comment"}</div>
                        <AppealEvidenceGallery
                          images={row.appealReviewTopic.qaEvidenceImages}
                          caseId={caseId}
                          startIndex={(appealReviewedTopics || []).reduce((total, topic) => total + (topic.evidenceImages?.length || 0), 0) +
                            appealEvidenceStartIndex((appealReviewedTopics || []).map(topic => ({ code: topic.code, evidenceImages: topic.qaEvidenceImages || [] })), row.appealReviewTopic.code)}
                        />
                      </div>
                    ) : null}
                  </div>
                  </>}
                </>
              ) : (
                <div className="rounded-[20px] border border-slate-200 bg-slate-50 px-4 py-4">
                  <div className="space-y-1 text-[13px] font-semibold text-slate-700">
                    <div><span className="font-extrabold">QA:</span> {originalQaName || "Songpon Phothong"}</div>
                    <div><span className="font-extrabold">Audit Date:</span> {originalAuditDate || "-"}</div>
                  </div>
                  <div className="mt-3 text-[13px] font-semibold text-slate-600">Original Comment</div>
                  <div className="mt-3 whitespace-pre-line leading-7 text-slate-800">
                    <RichTextContent value={row.shownTopic.comment} fallback="ยังไม่มี Evaluation Comment" />
                  </div>
                  <CaseDetailIssueTags tags={row.issueTags} />
                </div>
              )}
              <AppealActionTimeline actions={appealActionHistory} topicCode={row.shownTopic.code} caseId={caseId} />
            </div>
            </div>
          </details>
        )) : (
          <div className="py-10 text-center text-sm text-slate-500">No topic detail available</div>
        )}
      </div>
    </div>
  );
}

function GradeMix({
  gradeCounts,
  cases,
  onOpenCase,
}: {
  gradeCounts: Record<Grade, number>;
  cases: CaseItem[];
  onOpenCase?: (item: CaseItem) => void;
}) {
  const [openGrade, setOpenGrade] = useState<Grade | "">("");
  const visibleGrades = (Object.keys(gradeCounts) as Grade[]).filter((grade) => gradeCounts[grade] > 0);
  const totalCases = Math.max(cases.length, 1);

  if (!visibleGrades.length) {
    return <div className="rounded-2xl border border-dashed border-violet-200 bg-violet-50/60 px-4 py-3 text-center text-xs text-slate-500">No grade data in the current view</div>;
  }

  const openGradeCases = openGrade ? cases.filter((item) => item.grade === openGrade) : [];

  return (
    <div data-grade-mix-case-drilldown-v49="true" className="min-w-0">
      <div className="grid min-w-0 grid-cols-2 gap-2 lg:grid-cols-4">
        {visibleGrades.map((grade) => {
          const gradeCases = cases.filter((item) => item.grade === grade);
          const isOpen = openGrade === grade;
          const percentage = Math.round((gradeCases.length / totalCases) * 100);
          return (
            <button
              key={grade}
              type="button"
              disabled={!gradeCases.length}
              aria-expanded={isOpen}
              onClick={() => setOpenGrade((current) => current === grade ? "" : grade)}
              className={`flex min-w-0 items-center gap-2 rounded-2xl border px-2.5 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                isOpen
                  ? "border-violet-300 bg-violet-100/80 shadow-sm"
                  : "border-violet-100 bg-white hover:border-violet-200 hover:bg-violet-50"
              }`}
            >
              <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border text-xs font-semibold ${gradeTone(grade)}`}>{grade}</span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold text-slate-900">{gradeCounts[grade]} · {percentage}%</span>
                <span className="mt-0.5 block text-[10px] font-bold text-violet-700">{isOpen ? "− Hide" : "+ Cases"}</span>
              </span>
            </button>
          );
        })}
      </div>

      {openGrade ? (
        <div className="mt-3 max-h-44 overflow-y-auto rounded-2xl border border-violet-200 bg-violet-50/70 p-2">
          <div className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
            {openGradeCases.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onOpenCase?.(item)}
                className="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-white bg-white px-3 py-2 text-left transition hover:border-violet-200 hover:bg-violet-50"
              >
                <span className="min-w-0 truncate text-xs font-semibold text-slate-800">{item.caseId}</span>
                <span className="shrink-0 text-[10px] font-bold text-violet-700">{formatCaseScore(item.finalScore)} ↗</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function buildHeaderHelpers(headerRow: any[]) {
  const normalizedHeaders = headerRow.map((h) => normalizeText(h));
  const normalizedHeaderBases = headerRow.map((h) => normalizeHeaderComparable(h));

  const colIndexes = (name: string) => {
    const target = normalizeText(name);
    return normalizedHeaders
      .map((h, idx) => ((h === target || normalizedHeaderBases[idx] === target) ? idx : -1))
      .filter((idx) => idx >= 0);
  };

  const getValue = (row: any[], name: string, occurrence = 0) => {
    const indexes = colIndexes(name);
    const idx = indexes[occurrence];
    return idx >= 0 ? row[idx] : null;
  };

  const getLastValue = (row: any[], name: string) => {
    const indexes = colIndexes(name);
    if (!indexes.length) return null;
    return row[indexes[indexes.length - 1]];
  };

  return { getValue, getLastValue };
}

function getAppealVersionRank(value: any) {
  const matches = String(value ?? "").match(/\d+/g);
  return matches?.length ? Number(matches[matches.length - 1]) : -1;
}

function getAppealTimestampRank(helper: ReturnType<typeof buildHeaderHelpers>, row: any[]) {
  const resultRaw = getFirstAvailableHeaderValue(helper, row, [
      "Appeal Result Date & Time",
      "Appeal Result",
      "Appeal Result Date",
      "Result Date & Time",
      "Result Date",
      "Appeal Reviewed At",
      "Reviewed At",
      "Review Date & Time",
      "Review Date",
      "Appeal Closed Date & Time",
      "Appeal Closed Date",
      "Closed Date & Time",
      "Closed Date",
      "Created Date & Time",
      "Created Date",
      "Created",
      "File Created Date",
  ], "");
  const submitRaw = getFirstAvailableHeaderValue(helper, row, [
      "Appeal Submit Date & Time",
      "Appeal Submit",
      "Appeal Submit Date",
      "Appeal Submitted At",
      "Submitted At",
      "Appeal Submitted Date & Time",
      "Appeal Submitted Date",
      "Submitted Date & Time",
      "Submitted Date",
      "Submission Date & Time",
      "Submission Date",
      "Submit Date & Time",
      "Submit Date",
      "Appeal Created Date & Time",
      "Appeal Created Date",
      "Created Date & Time",
      "Created Date",
      "Created",
      "File Created Date",
  ], "");
  const resultRank = excelDateToJSDate(resultRaw)?.getTime() ?? -1;
  const submitRank = excelDateToJSDate(submitRaw)?.getTime() ?? -1;
  return Math.max(resultRank, submitRank);
}

function getLatestAppealRows(appealDataRows: any[][], helper: ReturnType<typeof buildHeaderHelpers>) {
  const latest = new Map<
    string,
    { row: any[]; index: number; versionRank: number; timestampRank: number }
  >();

  appealDataRows.forEach((row, index) => {
    const caseId = String(helper.getValue(row, "Case ID") ?? "").trim();
    if (!caseId) return;

    const candidate = {
      row,
      index,
      versionRank: Math.max(
        getAppealVersionRank(helper.getValue(row, "Appeal Version")),
        getAppealVersionRank(helper.getValue(row, "Version"))
      ),
      timestampRank: getAppealTimestampRank(helper, row),
    };

    const current = latest.get(caseId);
    if (
      !current ||
      candidate.versionRank > current.versionRank ||
      (candidate.versionRank === current.versionRank &&
        candidate.timestampRank > current.timestampRank) ||
      (candidate.versionRank === current.versionRank &&
        candidate.timestampRank === current.timestampRank &&
        candidate.index > current.index)
    ) {
      latest.set(caseId, candidate);
    }
  });

  return [...latest.values()].sort((a, b) => a.index - b.index).map((item) => item.row);
}

function extractGoogleDriveId(raw: unknown) {
  const value = String(raw ?? "").trim();
  if (!value) return "";

  return (
    value.match(/[?&]id=([^&#]+)/i)?.[1] ||
    value.match(/\/file\/d\/([^\/]+)/i)?.[1] ||
    value.match(/[?&]export=view&id=([^&#]+)/i)?.[1] ||
    value.match(/[?&]export=download&id=([^&#]+)/i)?.[1] ||
    ""
  );
}

function normalizeAssetUrl(raw: unknown) {
  const value = String(raw ?? "").trim();
  if (!value) return "";

  const driveId = extractGoogleDriveId(value);
  if (driveId) {
    return `https://drive.google.com/uc?export=view&id=${driveId}`;
  }

  return value;
}

function getGoogleDriveImagePreviewUrl(raw: unknown) {
  const driveId = extractGoogleDriveId(raw);
  if (!driveId) return "";
  return `https://drive.google.com/thumbnail?id=${driveId}&sz=w2000`;
}

function getGoogleDrivePdfViewerUrl(raw: unknown) {
  const driveId = extractGoogleDriveId(raw);
  if (!driveId) return "";
  return `https://drive.google.com/file/d/${driveId}/preview`;
}

function splitAssetUrls(raw: unknown) {
  const value = String(raw ?? "").trim();
  if (!value) return [];

  const dataMatches = value.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g) || [];
  const valueWithoutData = dataMatches.reduce((next, dataUrl) => next.replace(dataUrl, "\n"), value);
  const urlMatches = valueWithoutData.match(/https?:\/\/[^\s,|;]+/g) || [];
  const parts = valueWithoutData
    .split(/[\n,|;]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => !item.startsWith("http://") && !item.startsWith("https://"));

  return [...new Set([...dataMatches, ...urlMatches, ...parts])];
}

function isGoogleDriveAssetUrl(url: string) {
  const value = String(url || "").toLowerCase();
  return (
    value.includes("drive.google.com/uc?") ||
    value.includes("drive.google.com/open?") ||
    value.includes("drive.google.com/file/d/") ||
    value.includes("drive.google.com/thumbnail?") ||
    value.includes("googleusercontent.com")
  );
}

function hasImageAssetExtension(url: string) {
  const value = String(url || "").toLowerCase().split("#")[0].split("?")[0];
  return [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".avif"].some((ext) =>
    value.endsWith(ext)
  );
}

function isLikelyGoogleDrivePdf(url: string) {
  const lower = String(url || "").toLowerCase();
  if (!lower) return false;
  if (!isGoogleDriveAssetUrl(lower)) return false;
  if (lower.includes("thumbnail?")) return false;
  if (hasImageAssetExtension(lower)) return false;
  return true;
}

function isPdfAssetUrl(url: string) {
  const original = String(url || "").toLowerCase();
  const value = original.split("#")[0].split("?")[0];
  return value.endsWith('.pdf') || original.includes('application/pdf') || isLikelyGoogleDrivePdf(original);
}

function getCasePdfActionLabel(url: string, caseId: string) {
  const lower = String(url || '').toLowerCase();
  const revisedRoundMatch = lower.match(/-revised[_-](\d+)\.pdf(?:$|[?#])/);
  if (revisedRoundMatch) return `${caseId} Revised PDF ${revisedRoundMatch[1]}`;
  if (lower.includes('-revised.pdf')) return `${caseId} Revised PDF`;
  if (lower.includes('-original.pdf')) return `${caseId} Original PDF`;
  if (lower.endsWith('.pdf')) return `${caseId} PDF`;
  return caseId;
}

async function urlExists(url: string) {
  if (!url) return false;

  if (url.startsWith("data:image/")) {
    return true;
  }

  if (isGoogleDriveAssetUrl(url)) {
    return true;
  }

  try {
    const response = await fetch(url, { method: "HEAD" });
    if (response.ok) return true;
  } catch {}

  try {
    const response = await fetch(url, { method: "GET" });
    return response.ok;
  } catch {
    return false;
  }
}

function getFirstAvailableHeaderValue(
  helper: ReturnType<typeof buildHeaderHelpers>,
  row: any[],
  headers: string[],
  fallback: any = ""
) {
  for (const header of headers) {
    const value = helper.getValue(row, header);
    if (value !== null && value !== undefined && String(value).trim() !== "") {
      return value;
    }
  }
  return fallback;
}

function getFuzzyHeaderValue(headerRow: any[], row: any[], keywords: string[], fallback: any = "") {
  const normalizedKeywords = keywords
    .map((keyword) => normalizeText(keyword).toLowerCase())
    .filter(Boolean);

  for (let index = 0; index < headerRow.length; index += 1) {
    const headerText = String(headerRow[index] ?? "");
    const normalized = normalizeText(headerText).toLowerCase();
    const comparable = normalizeHeaderComparable(headerText).toLowerCase();

    const hasKeyword = normalizedKeywords.some(
      (keyword) => normalized.includes(keyword) || comparable.includes(keyword)
    );

    const hasThaiHint =
      headerText.includes("\u0E20\u0E32\u0E1E") ||
      headerText.includes("\u0E23\u0E39\u0E1B") ||
      headerText.includes("\u0E41\u0E19\u0E1A");

    if (!hasKeyword && !hasThaiHint) continue;

    const value = row[index];
    if (value !== null && value !== undefined && String(value).trim() !== "") {
      return value;
    }
  }

  return fallback;
}

function calcMergedFinalScore(baseTopics: Topic[], revisedTopics: Topic[]) {
  const revisedMap = new Map(revisedTopics.map((t) => [t.code, t]));
  const total = baseTopics.reduce((sum, base) => {
    const active = revisedMap.get(base.code) || base;
    return sum + active.score;
  }, 0);
  return roundTo(total, 2);
}

function normalizeEvaluationKeyPart(value: unknown) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function formatEvaluationDateKey(value: any) {
  const dt = excelDateToJSDate(value);
  if (!dt) return normalizeEvaluationKeyPart(value);
  const yyyy = dt.getFullYear();
  const mm = `${dt.getMonth() + 1}`.padStart(2, "0");
  const dd = `${dt.getDate()}`.padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

function buildTopicScoreHash(topics: Topic[]) {
  return topics
    .map((topic) => `${topic.code}:${Number.isFinite(topic.score) ? Number(topic.score).toFixed(2) : "0.00"}`)
    .join("|");
}

function buildEvaluationKeyFromRow(
  helper: ReturnType<typeof buildHeaderHelpers>,
  row: any[],
  caseId: string,
  agent: string,
  auditRaw: any,
  finalScore: number,
  topics: Topic[]
) {
  const monthKeyRaw =
    helper.getValue(row, "Month Key") ??
    helper.getValue(row, "Evaluation Key") ??
    helper.getValue(row, "Assessment Key");
  const monthKey = normalizeEvaluationKeyPart(monthKeyRaw);
  if (monthKey) return `month-key:${monthKey}`;

  const scoreKey = Number.isFinite(finalScore) ? Number(finalScore).toFixed(2) : "0.00";
  return [
    "row",
    normalizeEvaluationKeyPart(caseId).toUpperCase(),
    canonicalAgentIdentityKey(agent),
    formatEvaluationDateKey(auditRaw),
    scoreKey,
    buildTopicScoreHash(topics),
  ].join("|");
}

function buildCaseMergeKey(item: Pick<CaseItem, "caseId" | "agent" | "evaluationKey">) {
  const caseId = normalizeEvaluationKeyPart(item.caseId).toUpperCase();
  const agent = canonicalAgentIdentityKey(item.agent);
  if (caseId && agent) return ["case", caseId, agent].join("|");
  return item.evaluationKey;
}

function mergeRawAndStoredEvaluationCases(rawCases: CaseItem[], storedCases: CaseItem[]) {
  // jan-feb-rawdata-authority-v2
  // January-February 2026 is a closed historical dataset. Authority must use
  // the physical workbook that supplied the row, not a display/source label
  // embedded inside the workbook.
  const isAuthoritativeHistoricalMonth = (monthKey: string) =>
    monthKey === "2026-01" || monthKey === "2026-02";

  const authoritativeHistoricalRawCases = rawCases.filter((item) =>
    String(item.rawDataFileName || "").trim() === RAW_DATA_JAN_FEB_FILE_NAME &&
    isAuthoritativeHistoricalMonth(item.monthKey)
  );
  const authoritativeHistoricalMonthKeys = new Set(
    authoritativeHistoricalRawCases.map((item) => item.monthKey)
  );

  // When the Jan-Feb workbook is present for a month, rows for that month from
  // every other raw workbook are ignored. This prevents historical duplicates
  // from being appended before the stored-evaluation merge even starts.
  const canonicalRawCases = rawCases.filter((item) => {
    if (!authoritativeHistoricalMonthKeys.has(item.monthKey)) return true;
    return String(item.rawDataFileName || "").trim() === RAW_DATA_JAN_FEB_FILE_NAME;
  });

  const rawMonthKeys = new Set(canonicalRawCases.map((item) => item.monthKey).filter(Boolean));
  const merged = new Map<string, CaseItem>();

  canonicalRawCases
    .filter((item) => item.agent && item.caseId && item.auditDateObj)
    .forEach((item) => {
      merged.set(buildCaseMergeKey(item), item);
    });

  storedCases
    .filter((item) => item.agent && item.caseId && isQaDashboardSupportedMonthKey(item.monthKey))
    .forEach((item) => {
      // Jan-Feb must come only from the authoritative historical workbook.
      if (authoritativeHistoricalMonthKeys.has(item.monthKey)) return;

      const key = buildCaseMergeKey(item);

      if (rawMonthKeys.has(item.monthKey)) {
        if (!merged.has(key)) {
          merged.set(key, item);
        } else {
          const existing = merged.get(key);
          if (existing) {
            merged.set(key, {
              ...existing,
              targetUsername: existing.targetUsername || item.targetUsername,
              evaluatorName: existing.evaluatorName || item.evaluatorName,
              processReference: existing.processReference || item.processReference,
              audioEvaluationId: existing.callLogs?.length ? existing.audioEvaluationId : item.audioEvaluationId,
              callLogs: existing.callLogs?.length ? existing.callLogs : item.callLogs,
              qaScheme: item.qaScheme,
              topics: existing.topics?.map((rawTopic) => {
                const storedTopic = item.topics?.find((topic) => topic.code === rawTopic.code);
                return storedTopic && storedTopic.score === rawTopic.score && storedTopic.max === rawTopic.max
                  ? { ...rawTopic, deductions: storedTopic.deductions, issueTags: storedTopic.issueTags ?? rawTopic.issueTags }
                  : rawTopic;
              }) || existing.topics,
            });
          }
        }
        return;
      }

      if (!merged.has(key)) {
        merged.set(key, item);
        return;
      }

      const existing = merged.get(key);
      if (existing && !rawMonthKeys.has(existing.monthKey)) {
        merged.set(key, item);
      }
    });

  // Re-apply authoritative historical rows last as an additional guard against
  // a Case ID collision with any non-historical source.
  authoritativeHistoricalRawCases.forEach((item) => {
    merged.set(buildCaseMergeKey(item), item);
  });

  return [...merged.values()];
}
function LogoHeaderBox() {
  return (
    <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-[28px] border border-white/20 bg-white/12 shadow-[0_12px_34px_rgba(0,0,0,0.18)] backdrop-blur-md lg:h-28 lg:w-28">
      {isSongkranThemeActive() ? (
        <SongkranFlowerCorner className="-right-2 -top-2 scale-75 opacity-80" />
      ) : null}
      <img
        src="/robinhood-logo.png"
        alt="Robinhood Logo"
        className="relative z-10 h-16 w-16 object-contain lg:h-20 lg:w-20"
      />
    </div>
  );
}

async function fetchFirstAvailable(urls: string[]) {
  for (const url of urls) {
    try {
      const response = await fetchCachedStaticResponse(url);
      if (response.ok) {
        return { response, matchedUrl: url };
      }
    } catch (error) {
      console.warn(`Static file fetch skipped: ${url}`, error);
    }
  }
  throw new Error(`ไม่พบไฟล์ใน public ตามชื่อเหล่านี้: ${urls.join(", ")}`);
}

function PremiumBarChart({
  title,
  subtitle,
  data,
  height = 240,
}: {
  title?: string;
  subtitle?: string;
  data: { label: string; value: number }[];
  height?: number;
}) {
  const max = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className="relative rounded-[28px] border border-violet-200/70 bg-gradient-to-br from-white via-violet-50/40 to-fuchsia-50/50 p-5 shadow-[0_10px_30px_rgba(91,33,182,0.08)]">
      {isSongkranThemeActive() ? (
        <SongkranFlowerCorner className="-right-2 -top-2 scale-75 opacity-70" />
      ) : null}

      {title ? (
        <div className="mb-4">
          <div className="text-sm font-bold tracking-tight text-slate-900">{title}</div>
          {subtitle ? <div className="mt-1 text-xs text-slate-500">{subtitle}</div> : null}
        </div>
      ) : null}

      <div className="relative">
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between pb-7 pt-2">
          {[0, 1, 2, 3].map((line) => (
            <div key={line} className="border-t border-dashed border-violet-100" />
          ))}
        </div>

        <div className="relative flex items-end gap-4" style={{ height }}>
          {data.map((item) => {
            const barHeight = Math.max((item.value / max) * (height - 50), item.value > 0 ? 18 : 6);

            return (
              <div key={item.label} className="flex flex-1 flex-col items-center justify-end gap-2">
                <div className="text-xs font-bold text-slate-700">{item.value}</div>

                <div className="relative flex w-full items-end justify-center">
                  <div
                    className={`w-full rounded-t-[18px] shadow-[0_12px_24px_rgba(124,58,237,0.22)] transition-all duration-300 ${
                      isSongkranThemeActive()
                        ? "bg-gradient-to-t from-sky-600 via-cyan-500 to-fuchsia-400"
                        : "bg-gradient-to-t from-violet-800 via-violet-600 to-fuchsia-400"
                    }`}
                    style={{ height: barHeight }}
                  >
                    <div className="h-3 w-full rounded-t-[18px] bg-white/20" />
                  </div>
                </div>

                <div className="text-center text-[11px] font-medium leading-4 text-slate-500">
                  {item.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function PremiumReviewMixCard({
  title,
  subtitle,
  data,
}: {
  title?: string;
  subtitle?: string;
  data: { label: string; value: number; tone: string }[];
}) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const first = data[0]?.value || 0;
  const firstPct = total > 0 ? (first / total) * 100 : 0;

  return (
    <div className="relative rounded-[28px] border border-violet-200/70 bg-gradient-to-br from-white via-violet-50/30 to-fuchsia-50/50 p-5 shadow-[0_10px_30px_rgba(91,33,182,0.08)]">
      {isSongkranThemeActive() ? (
        <SongkranFlowerCorner className="-right-2 -top-2 scale-75 opacity-70" />
      ) : null}

      {title ? (
        <div className="mb-4">
          <div className="text-sm font-bold tracking-tight text-slate-900">{title}</div>
          {subtitle ? <div className="mt-1 text-xs text-slate-500">{subtitle}</div> : null}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[180px_minmax(0,1fr)] lg:items-center">
        <div className="flex items-center justify-center">
          <div
            className="relative h-40 w-40 rounded-full"
            style={{
              background: `conic-gradient(#94a3b8 0% ${firstPct}%, ${
                isSongkranThemeActive() ? "#06b6d4" : "#7c3aed"
              } ${firstPct}% 100%)`,
            }}
          >
            <div className="absolute inset-[18px] flex flex-col items-center justify-center rounded-full bg-white shadow-inner">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Total
              </div>
              <div className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900">
                {total}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">cases</div>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {data.map((item) => {
            const pct = total > 0 ? ((item.value / total) * 100).toFixed(1) : "0.0";

            return (
              <div
                key={item.label}
                className="rounded-2xl border border-slate-100 bg-white px-4 py-3 shadow-sm"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className={`h-3.5 w-3.5 rounded-full ${item.tone}`} />
                    <span className="text-sm font-semibold text-slate-800">{item.label}</span>
                  </div>
                  <div className="text-sm font-extrabold text-slate-900">
                    {item.value}
                    <span className="ml-1 text-slate-400">({pct}%)</span>
                  </div>
                </div>

                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${item.tone}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function PremiumLineChart({
  title,
  subtitle,
  data,
  height = 240,
}: {
  title?: string;
  subtitle?: string;
  data: { label: string; value: number }[];
  height?: number;
}) {
  const width = 640;
  const padding = 58;
  const values = data.map((d) => d.value);
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = Math.max(max - min, 1);

  const points = data.map((item, index) => {
    const x =
      data.length === 1
        ? width / 2
        : padding + (index * (width - padding * 2)) / (data.length - 1);
    const y = padding + ((max - item.value) / range) * (height - padding * 2);
    return `${x},${y}`;
  });

  const gradientStrokeId = isSongkranThemeActive()
    ? "lineStrokeSongkran"
    : "lineStrokePremium";

  return (
    <div className="relative rounded-[28px] border border-violet-200/70 bg-gradient-to-br from-white via-violet-50/30 to-fuchsia-50/50 p-5 shadow-[0_10px_30px_rgba(91,33,182,0.08)]">
      {isSongkranThemeActive() ? (
        <SongkranFlowerCorner className="-right-2 -top-2 scale-75 opacity-70" />
      ) : null}

      {title ? (
        <div className="mb-4">
          <div className="text-sm font-bold tracking-tight text-slate-900">{title}</div>
          {subtitle ? <div className="mt-1 text-xs text-slate-500">{subtitle}</div> : null}
        </div>
      ) : null}

      <div className="min-w-0 overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" preserveAspectRatio="xMidYMid meet">
          {[0, 1, 2, 3].map((line) => {
            const y = padding + (line * (height - padding * 2)) / 3;
            return (
              <line
                key={line}
                x1={padding}
                x2={width - padding}
                y1={y}
                y2={y}
                stroke="#e9d5ff"
                strokeDasharray="4 6"
              />
            );
          })}

          <defs>
            <linearGradient id="lineFillPremium" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(124,58,237,0.25)" />
              <stop offset="100%" stopColor="rgba(124,58,237,0.02)" />
            </linearGradient>
            <linearGradient id="lineStrokePremium" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#7c3aed" />
              <stop offset="100%" stopColor="#d946ef" />
            </linearGradient>
            <linearGradient id="lineStrokeSongkran" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#0ea5e9" />
              <stop offset="50%" stopColor="#06b6d4" />
              <stop offset="100%" stopColor="#d946ef" />
            </linearGradient>
          </defs>

          {points.length > 1 ? (
            <>
              <polygon
                points={`${points.join(" ")} ${width - padding},${height - padding} ${padding},${height - padding}`}
                fill="url(#lineFillPremium)"
              />
              <polyline
                fill="none"
                stroke={`url(#${gradientStrokeId})`}
                strokeWidth="4"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={points.join(" ")}
              />
            </>
          ) : null}

          {data.map((item, index) => {
            const x =
              data.length === 1
                ? width / 2
                : padding + (index * (width - padding * 2)) / (data.length - 1);
            const y = padding + ((max - item.value) / range) * (height - padding * 2);

            return (
              <g key={item.label}>
                <circle cx={x} cy={y} r="6" fill={isSongkranThemeActive() ? "#06b6d4" : "#7c3aed"} />
                <circle cx={x} cy={y} r="12" fill="rgba(124,58,237,0.12)" />
                <text
                  x={x}
                  y={y - 14}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#475569"
                  fontWeight="700"
                >
                  {item.value.toFixed(1)}
                </text>
                <text x={x} y={height - 8} textAnchor="middle" fontSize="11" fill="#64748b">
                  {formatCompactWeekLabel(item.label)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function QuickCaseSearchCard({
  item,
  onOpen,
}: {
  item: CaseItem;
  onOpen: () => void;
}) {
  const scoreTarget = getKpiScoreTarget(item.monthKey);
  const scorePassed = item.finalScore >= scoreTarget;

  return (
    <div
      className="qa-case-watermark-card relative w-full overflow-hidden rounded-2xl border border-violet-100 bg-white px-4 py-4 text-left transition hover:border-violet-300 hover:bg-violet-50"
    >
      <CaseWatermarks item={item} />
      {isSongkranThemeActive() ? (
        <span className="pointer-events-none absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-cyan-300/70" />
      ) : null}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="text-sm font-bold text-slate-900">{item.caseId}</div>
          {isTestCaseEvaluation(item) ? <TestCaseBadge /> : null}
          <div className="mt-1 text-[11px] text-slate-500">
            {item.agent} • {item.auditDate}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-700">
              Score {formatCaseScore(item.finalScore)}
            </span>
            <span className={`rounded-full border px-2.5 py-1 ${gradeTone(item.grade)}`}>
              Grade {item.grade}
            </span>
            <span
              className={`rounded-full border px-2.5 py-1 ${
                scorePassed
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              Case score KPI: {scorePassed ? "Passed" : "Not passed"}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpen}
          data-case-search-open-v40="true"
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-violet-700 focus:outline-none focus:ring-4 focus:ring-violet-100"
        >
          Open Case
          <svg viewBox="0 0 24 24" className="ml-2 h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>
        </button>
      </div>

      <div className="mt-2 line-clamp-2 text-[12px] leading-5 text-slate-700">{item.inquiryTh}</div>
    </div>
  );
}


function getSafeCaseImagePreviewUrl(rawUrl: string) {
  const raw = String(rawUrl || "").trim();
  if (!raw) return "";

  const driveId =
    raw.match(/\/file\/d\/([^/?#]+)/i)?.[1] ||
    raw.match(/[?&]id=([^&#]+)/i)?.[1] ||
    raw.match(/\/open\?[^#]*id=([^&#]+)/i)?.[1] ||
    raw.match(/\/uc\?[^#]*id=([^&#]+)/i)?.[1] ||
    "";

  if (driveId) {
    return `https://drive.google.com/thumbnail?id=${decodeURIComponent(driveId)}&sz=w2400`;
  }

  return raw;
}

function SafeCaseImagePreview({
  url,
  title,
  caseId,
}: {
  url: string;
  title: string;
  caseId?: string;
}) {
  const safeUrl = getSafeCaseImagePreviewUrl(url);
  const [imageFailed, setImageFailed] = useState(false);
  const lowerUrl = String(url || "").toLowerCase();
  const isDriveUrl = lowerUrl.includes("drive.google.com") || lowerUrl.includes("googleusercontent.com");
  const isDirectImage =
    isDriveUrl ||
    safeUrl.startsWith("data:image/") ||
    /\.(png|jpg|jpeg|webp|gif|bmp|svg|avif)(?:$|[?#])/i.test(safeUrl);

  useEffect(() => {
    setImageFailed(false);
  }, [safeUrl]);

  if (!safeUrl) {
    return (
      <div className="flex max-w-xl flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-8 text-center shadow-sm">
        <div className="text-sm font-black text-slate-800">ไม่พบลิงก์รูปภาพ</div>
        <div className="mt-2 text-xs font-semibold text-slate-500">
          เคสนี้ยังไม่มี Case Image URL หรือ Evidence URL
        </div>
      </div>
    );
  }

  if (isDirectImage && !imageFailed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3">
        <div className="relative inline-block max-w-full overflow-hidden rounded-2xl shadow-lg">
          <img
            key={safeUrl}
            src={safeUrl}
            alt={title}
            className="block max-h-[78vh] max-w-full object-contain"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
          />
          {!isStampedEvidenceUrl(url, caseId || "") ? <EvidenceWatermarkOverlay caseId={caseId} type="qa" /> : null}
        </div>
        {isDriveUrl ? (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-2 text-xs font-black text-violet-700 hover:bg-violet-100"
          >
            Open original link
          </a>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex max-w-xl flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-8 text-center shadow-sm">
      <div className="text-sm font-black text-slate-800">Preview image ไม่สำเร็จ</div>
      <div className="mt-2 text-xs font-semibold leading-5 text-slate-500">
        ลิงก์นี้ไม่ใช่ direct image URL ให้เปิดจากลิงก์ต้นทางแทน
      </div>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="mt-4 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2 text-xs font-black text-violet-700 hover:bg-violet-100"
      >
        Open original link
      </a>
    </div>
  );
}

function CaseActionTooltip({
  text,
  children,
}: {
  text: string;
  children: React.ReactNode;
}) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute right-0 top-full z-[180] mt-2 hidden w-max max-w-[min(320px,85vw)] whitespace-normal rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold leading-5 text-white shadow-xl group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}

function CaseHeaderAction({ label, tooltip, icon, tone = "slate", href, onClick, disabled = false }: {
  label: string; tooltip: string; icon: "open" | "share" | "pdf" | "image" | "close" | "appeal";
  tone?: "slate" | "emerald" | "violet" | "amber" | "sky"; href?: string; onClick?: () => void; disabled?: boolean;
}) {
  const tones = { slate: "border-slate-200 text-slate-600 hover:bg-slate-50", emerald: "border-emerald-200 text-emerald-700 hover:bg-emerald-50", violet: "border-violet-200 text-violet-700 hover:bg-violet-50", amber: "border-amber-200 text-amber-700 hover:bg-amber-50", sky: "border-sky-200 text-sky-700 hover:bg-sky-50" };
  const paths = { open: "M14 3h7v7M21 3l-9 9M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5", share: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2", pdf: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6", image: "M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM3 17l6-6 4 4 3-3 5 5M8 7h.01", close: "M6 6l12 12M6 18L18 6", appeal: "M12 3v18M3 12h18" };
  const content = <><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]"><path d={paths[icon]} /></svg><span className="sr-only">{label}</span></>;
  const className = `inline-flex h-9 w-9 items-center justify-center rounded-xl border bg-white shadow-sm transition focus:outline-none focus:ring-4 focus:ring-violet-100 disabled:cursor-wait disabled:opacity-50 ${tones[tone]}`;
  return <CaseActionTooltip text={tooltip}>{href ? <a href={href} target="_blank" rel="noreferrer" aria-label={label} className={className}>{content}</a> : <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className={className}>{content}</button>}</CaseActionTooltip>;
}

// The case header keeps a compact status; review text belongs to its Topic/Action.
function CaseAppealStatusBadge({ status, additional }: { status?: AppealDecision; additional?: { submitted: boolean } | null }) {
  const label = additional ? (additional.submitted ? WORKFLOW_STATUS.additionalReview : WORKFLOW_STATUS.awaitingAdditional)
    : appealWorkflowLabel(status || "Pending");
  return <span data-case-appeal-status={additional ? "additional" : status || "Pending"} className={`max-w-full rounded-xl border px-2.5 py-1 text-[10px] font-semibold leading-relaxed ${workflowStatusTone(label)}`}>{label}</span>;
}

function SlideOverCaseDetail(props: React.ComponentProps<typeof CaseDetailContent>) {
  const activity = useEvaluationActivity();
  if (!props.open || !props.caseItem) return null;
  // In a read-only snapshot, unknown live activity is not a reason to hide
  // already authorized saved scores. Known edit locks remain in force.
  const displayActivity = props.readOnly ? { ...activity, ready: true, error: false } : activity;
  if (evaluationCaseBlocked(props.caseItem, displayActivity, props.currentUser)) return <EvaluationActivityUnavailable label={activity.ready ? "Editing in Progress" : "Evaluation Status Unavailable"} />;
  return <CaseDetailContent {...props} />;
}

function CaseDetailContent({
  open,
  embedded = false,
  readOnly = false,
  reportCenter = false,
  caseItem,
  currentUser,
  onClose,
  onOpenAppealCase,
  onGeneratePdf,
  onShareCaseDetail,
  onAppealSubmitted,
}: {
  open: boolean;
  embedded?: boolean;
  readOnly?: boolean;
  reportCenter?: boolean;
  caseItem: CaseItem | null;
  currentUser: any;
  onClose: () => void;
  onOpenAppealCase?: (caseId: string, agentName?: string) => void;
  onGeneratePdf?: (caseId: string, agentName?: string, pdfType?: string) => void;
  onShareCaseDetail?: (caseId: string, agentName?: string) => void;
  onAppealSubmitted?: (caseId: string, agentName?: string, monthKey?: string) => void;
}) {
  if (!open || !caseItem) return null;

  const hasAppealCase =
    (caseItem.appealStatus === "Approved" || caseItem.appealStatus === "Partially Approved") ||
    caseItem.appealStatus === "Rejected" ||
    caseItem.reviewStatus === "Revised" ||
    !!caseItem.revisedTopics?.length ||
    !!caseItem.displayRevisedTopicCodes?.length;

  const hasAppealReport = hasAppealCase;

  const resolvedPdfLinks = {
    original: normalizeAssetUrl(
      String(caseItem.casePdfOriginalUrl || "").trim() ||
        String(caseItem.casePdfUrl || "").trim() ||
        (caseItem.caseId ? `/case-pdfs/${caseItem.caseId}-original.pdf` : "") ||
        (caseItem.caseId ? `/case-pdfs/${caseItem.caseId}.pdf` : "")
    ),
    revised: normalizeAssetUrl(
      String(caseItem.casePdfRevisedUrl || "").trim() ||
        (caseItem.caseId ? `/case-pdfs/${caseItem.caseId}-revised.pdf` : "")
    ),
  };
  const revisedPdfRoundLinks = caseItem.caseId
    ? [2, 3, 4, 5].map((round) => normalizeAssetUrl(`/case-pdfs/${caseItem.caseId}-revised_${round}.pdf`))
    : [];

  const rawImageUrls = splitAssetUrls(caseItem.caseImageUrl || "");
  const normalizedImageUrls = rawImageUrls.map((url) => normalizeAssetUrl(url)).filter(Boolean);
  const imageAssetCandidates = normalizedImageUrls.map((url, index) => {
    const rawUrl = rawImageUrls[index] || url;
    const isPdf = isPdfAssetUrl(rawUrl) || isPdfAssetUrl(url);
    return {
      rawUrl,
      url,
      isPdf,
      previewUrl: isPdf ? url : (getGoogleDriveImagePreviewUrl(rawUrl) || url),
    };
  });
  const [availablePdfUrls, setAvailablePdfUrls] = useState<{ label: string; url: string; tone: string }[]>([]);
  const [verifiedImageUrls, setVerifiedImageUrls] = useState<string[]>([]);
  const [verifiedImagePdfUrls, setVerifiedImagePdfUrls] = useState<{ rawUrl: string; url: string; label: string }[]>([]);
  const [appealRequestExists, setAppealRequestExists] = useState(false);
  const [appealExistingRequest, setAppealExistingRequest] = useState<ReturnType<typeof buildAppealRequests>[number] | null>(null);
  const [appealAccessBusy, setAppealAccessBusy] = useState(false);
  const [additionalAccessModalOpen, setAdditionalAccessModalOpen] = useState(false);
  const [additionalAccessTopicCodes, setAdditionalAccessTopicCodes] = useState<string[]>([]);
  const [additionalAccessReason, setAdditionalAccessReason] = useState("");
  const [additionalAccessError, setAdditionalAccessError] = useState("");

  const [appealAdditionalRound, setAppealAdditionalRound] = useState<{
    requestId: string;
    roundId: string;
    openedAt: string;
    expiresAt: string;
    submitted: boolean;
    topics: AppealDraftTopic[];
  } | null>(null);
  const [appealOverrideExpiresAt, setAppealOverrideExpiresAt] = useState("");
  const [appealSubmitOpen, setAppealSubmitOpen] = useState(false);
  const [appealSubmitStep, setAppealSubmitStep] = useState<1 | 2 | 3>(1);
  const [appealDraftTopics, setAppealDraftTopics] = useState<AppealDraftTopic[]>([]);
  const [appealSubmitMessage, setAppealSubmitMessage] = useState("");
  const [appealSubmitBusy, setAppealSubmitBusy] = useState(false);
  const [appealImageUploads, setAppealImageUploads] = useState(0);
  const [previewAsset, setPreviewAsset] = useState<{
    type: "image" | "pdf";
    url: string;
    title: string;
    downloadUrl?: string;
    downloadName?: string;
    items?: string[];
    index?: number;
  } | null>(null);
  const [evidencePreviewBusy, setEvidencePreviewBusy] = useState(false);

  const [shareCopied, setShareCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const appealDeadline = getAppealDeadline(caseItem.auditDateObj);
  const [appealClockNowV32, setAppealClockNowV32] = useState(() => Date.now());
  useEffect(() => {
    setAppealClockNowV32(Date.now());
    if (!appealDeadline && !appealAdditionalRound?.expiresAt && !appealOverrideExpiresAt) return;
    const timer = window.setInterval(() => setAppealClockNowV32(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [caseItem.caseId, appealDeadline?.getTime(), appealAdditionalRound?.expiresAt, appealOverrideExpiresAt]);

  const appealOverrideAllowed = isLateAppealOpen(appealOverrideExpiresAt,appealClockNowV32);
  const isOwnAppealCase = isCurrentUserCaseOwner(currentUser, caseItem.agent);
  const isAppealObserverRoleV32 = (!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) && !isOwnAppealCase;
  const isAppealWindowOpenLive = !!appealDeadline && appealClockNowV32 <= appealDeadline.getTime();
  const appealCountdownV32 = formatAppealCountdownV32(appealDeadline, appealClockNowV32);
  const additionalExpiryTime = Date.parse(appealAdditionalRound?.expiresAt || "");
  const additionalIsExpired = Number.isFinite(additionalExpiryTime) && appealClockNowV32 >= additionalExpiryTime;
  const monthlyResult = useMonthlyResultLock(readOnly ? "" : caseItem.agent, readOnly ? "" : caseItem.monthKey);
  const canSubmitAdditionalEvidence = monthlyResult.editable && isOwnAppealCase &&
    Boolean(appealAdditionalRound) && !appealAdditionalRound?.submitted && !additionalIsExpired;
  const canSubmitAppeal =
    monthlyResult.editable &&
    isOwnAppealCase &&
    (isAppealWindowOpenLive || appealOverrideAllowed) &&
    !appealRequestExists;
  const canEditPendingAppeal = monthlyResult.editable && isOwnAppealCase && appealExistingRequest?.status === "Pending" && !appealExistingRequest.additionalRound?.submitted;
  const canEditAdditionalAppeal = monthlyResult.editable && isOwnAppealCase && Boolean(appealExistingRequest?.additionalRound?.submitted) && !appealExistingRequest?.editingDraft;
  const canRequestAdditionalAppeal = monthlyResult.editable && isOwnAppealCase && Boolean(appealExistingRequest) &&
    ["Approved","Rejected","Partially Approved"].includes(appealExistingRequest?.status || "") &&
    !appealExistingRequest?.additionalRound;
  const additionalWorkflowStatusV32 = appealExistingRequest ? appealWorkflowStatus(appealExistingRequest) : "";
  const isAdditionalAccessPending = ["Request Additional Appeal", "Approved (Access)"].includes(additionalWorkflowStatusV32);
  const isAdditionalAccessApprovedV32 = additionalWorkflowStatusV32 === "Approved (Access)";
  const canEditExistingAppeal = monthlyResult.editable && (canEditPendingAppeal || canEditAdditionalAppeal || Boolean(appealExistingRequest?.editingDraft));
  const shouldShowAppealActionV32 =
    canSubmitAdditionalEvidence || canEditExistingAppeal || canRequestAdditionalAppeal ||
    Boolean(appealAdditionalRound) || isAdditionalAccessPending ||
    (!appealRequestExists && (isOwnAppealCase || isAppealObserverRoleV32));
  const appealActionDisabledV32 = !(canSubmitAppeal || canSubmitAdditionalEvidence || canEditExistingAppeal || (canRequestAdditionalAppeal && !isAdditionalAccessPending));
  const appealActionLabelV32 =
    canEditExistingAppeal ? "Edit Appeal" :
    canSubmitAdditionalEvidence ? "Submit Additional Appeal" :
    isAdditionalAccessApprovedV32 ? WORKFLOW_STATUS.activationPending :
    isAdditionalAccessPending ? WORKFLOW_STATUS.awaitingApproval :
    canRequestAdditionalAppeal ? "Request Additional Appeal" :
    appealAdditionalRound?.submitted ? WORKFLOW_STATUS.additionalReview :
    appealAdditionalRound ? (additionalIsExpired && !appealAdditionalRound.submitted ? WORKFLOW_STATUS.additionalExpired : "Submit Additional Appeal") :
    appealOverrideAllowed && !isAppealWindowOpenLive
      ? "Appeal Override"
      : appealOverrideExpiresAt && !isAppealWindowOpenLive
        ? "Late Appeal Expired"
      : appealCountdownV32.expired
        ? WORKFLOW_STATUS.appealExpired
        : "Appeal";
  const additionalCountdownV32 = formatAppealCountdownV32(Number.isFinite(additionalExpiryTime) ? new Date(additionalExpiryTime) : null, appealClockNowV32);
  const appealActionCountdownV32 = canEditExistingAppeal || canRequestAdditionalAppeal || isAdditionalAccessPending || appealAdditionalRound?.submitted
    ? undefined : appealAdditionalRound ? additionalCountdownV32.text :
      appealOverrideAllowed && !isAppealWindowOpenLive
        ? lateAppealTimeRemaining(appealOverrideExpiresAt,appealClockNowV32)
        : appealCountdownV32.text;
  const appealHeaderIconV32 = canEditExistingAppeal ? "edit" : isAdditionalAccessPending ? "waiting" :
    additionalIsExpired && !appealAdditionalRound?.submitted ? "expired" :
    canRequestAdditionalAppeal || appealAdditionalRound ? "additional" : appealCountdownV32.expired && !appealOverrideAllowed ? "expired" : "appeal";
  const appealHeaderToneV32 = isAdditionalAccessPending || additionalIsExpired && !appealAdditionalRound?.submitted ? "slate" :
    canEditExistingAppeal || canRequestAdditionalAppeal ? "violet" : appealAdditionalRound ? "sky" :
    appealOverrideAllowed && !isAppealWindowOpenLive ? "amber" : appealCountdownV32.level === "critical" ? "rose" :
    appealCountdownV32.level === "warning" ? "amber" : appealCountdownV32.expired ? "slate" : "teal";
  const appealActionTooltipV32 = monthlyResult.message
    ? monthlyResult.message
    : canEditExistingAppeal ? "แก้ไขเหตุผลหรือหลักฐานในรอบเดิม แล้วตรวจสอบก่อนยืนยันส่งใหม่"
    : isAdditionalAccessApprovedV32 ? "Access Activation Pending. The 72-hour window starts at the original QA approval time."
    : isAdditionalAccessPending ? "Awaiting QA Approval. The 3-day submission window has not started."
    : canRequestAdditionalAppeal ? "Select topics and give a reason to request additional appeal access. QA approval is required before submitting additional evidence."
    : appealAdditionalRound?.submitted ? "Additional Appeal Under Review. Additional reasons and evidence have been received."
    : appealAdditionalRound ? (additionalIsExpired && !appealAdditionalRound.submitted
      ? "Additional Appeal Expired. The 72-hour submission window has closed."
      : "Submit reasons and images for the approved topics within 72 hours of QA approval.")
    : isAppealObserverRoleV32
    ? "บัญชี QA ดูข้อมูลได้ แต่ไม่สามารถยื่นอุทธรณ์แทนเจ้าของเคสได้"
    : appealCountdownV32.expired && !appealOverrideAllowed
      ? (appealOverrideExpiresAt ? "Late Appeal Expired" : "Appeal Expired")
      : appealOverrideAllowed && !isAppealWindowOpenLive
        ? "เคสนี้ได้รับสิทธิ์ Late Appeal ถึง " + formatBangkokDateTime(appealOverrideExpiresAt) + " น."
        : "ยื่นอุทธรณ์ผลประเมินของเคสนี้ภายในกำหนดเวลาที่แสดง";
  useEffect(() => {
    let cancelled = false;

    const checkAppealRequest = async () => {
      if (readOnly) return;
      try {
        // One authoritative case-scoped Firestore read serves both the appeal
        // history and Late Appeal controls. These previously repeated the same
        // unfiltered 250-document query twice on every selected case.
        const caseEvents = await fetchAppealEvents([
          ...CASE_APPEAL_REQUEST_TYPES,
          ...CASE_APPEAL_OVERRIDE_TYPES,
        ], { limit: 250, caseId: caseItem.caseId, forceRefresh: true });
        const { appealLogs, overrideLogs } = partitionCaseAppealEvents(caseEvents);

        const logs = [...appealLogs, ...overrideLogs] as UsageLogEvent[];
        if (cancelled) return;
        const caseRequests = buildAppealRequests(logs);
        const latestRequest = caseRequests.filter(item =>
          String(item.caseId || "").trim().toLowerCase() === caseItem.caseId.trim().toLowerCase() &&
          isSameCanonicalAgent(item.agent, caseItem.agent)
        ).sort((a,b) => (Date.parse(b.submittedAt) || 0) - (Date.parse(a.submittedAt) || 0))[0];
        const matching = latestRequest?.status === "Reset" ? undefined : latestRequest;
        setAppealRequestExists(Boolean(matching));
        setAppealExistingRequest(matching || null);
        setAppealAdditionalRound(matching?.additionalRound ? {
          requestId: matching.requestId,
          roundId: matching.additionalRound.roundId,
          openedAt: matching.additionalRound.openedAt,
          expiresAt: matching.additionalRound.expiresAt ||
            appealAdditionalDeadline(matching.additionalRound.openedAt),
          submitted: matching.additionalRound.submitted,
          topics: matching.additionalRound.topics.map(topic => ({
            code: topic.code, label: topic.label,
            score: topic.score, max: topic.max,
            comment: topic.comment, wantsAppeal: true,
            appealReason: topic.appealReason || "",
            evidenceImages: topic.evidenceImages || [],
          })),
        } : null);
        const currentOverride = buildAppealCaseOverrides(overrideLogs).find(item =>
          item.caseId === caseItem.caseId.trim().toUpperCase() &&
          isSameCanonicalAgent(item.targetAgent,caseItem.agent)
        );
        setAppealOverrideExpiresAt(currentOverride?.expiresAt||"");
      } catch {
        if (!cancelled) {
          setAppealRequestExists(false);
          setAppealExistingRequest(null);
          setAppealAdditionalRound(null);
          setAppealOverrideExpiresAt("");
        }
      }
    };

    setAppealSubmitOpen(false);
    setAppealSubmitStep(1);
    setAppealDraftTopics([]);
    setAppealSubmitMessage("");
    if (readOnly) {
      setAdditionalAccessModalOpen(false);
      return;
    }
    void checkAppealRequest();
    const refreshAppeal = () => { void checkAppealRequest(); };
    window.addEventListener("qa-dashboard-data-refresh", refreshAppeal);
    return () => {
      cancelled = true;
      window.removeEventListener("qa-dashboard-data-refresh", refreshAppeal);
    };
  }, [caseItem.caseId, readOnly]);

  const openAppealSubmitForm = () => {
    if (!monthlyResult.editable) { setAppealSubmitMessage(monthlyResult.message); return; }
    const editingTopics = appealExistingRequest?.activeEditTopics?.length ? appealExistingRequest.activeEditTopics : appealExistingRequest?.additionalRound?.submitted ? appealExistingRequest.additionalRound.topics : appealExistingRequest?.topics;
    setAppealDraftTopics(
      (canEditExistingAppeal && editingTopics?.length ? editingTopics : canSubmitAdditionalEvidence ? appealAdditionalRound?.topics || [] : caseItem.topics).map((topic) => ({
        code: topic.code,
        label: topic.label,
        score: topic.score,
        max: topic.max,
        comment: topic.comment,
        ...(Array.isArray(topic.issueTags) ? { issueTags: [...topic.issueTags] } : {}),
        wantsAppeal: canEditExistingAppeal ? (topic.wantsAppeal ?? Boolean(topic.appealReason)) : canSubmitAdditionalEvidence,
        appealReason: canEditExistingAppeal || canSubmitAdditionalEvidence ? (topic.appealReason || "") : NO_APPEAL_TEXT,
        evidenceImages: canEditExistingAppeal || canSubmitAdditionalEvidence ? topic.evidenceImages || [] : [],
      }))
    );
    setAppealSubmitMessage("");
    setAppealSubmitStep(1);
    setAppealSubmitOpen(true);
  };

  const saveAppealEditingDraft = async () => {
    if (readOnly || !monthlyResult.editable || !currentUser || !appealExistingRequest?.editingDraft || appealSubmitBusy || appealImageUploads) return;
    setAppealSubmitBusy(true);
    try {
      const saved = await writeAppealEvent(currentUser, "appeal_submission_draft_saved", {
        tab:"dashboard", case_id:caseItem.caseId, target_agent:caseItem.agent,
        details: {
          requestId:appealExistingRequest.requestId,workflowId:crypto.randomUUID(),
          ...(appealExistingRequest.additionalRound?.submitted ? {roundId:appealExistingRequest.additionalRound.roundId} : {}),
          topics:appealDraftTopics,savedAt:new Date().toISOString(),
        }
      });
      if (!saved) throw new Error("draft save failed");
      setAppealExistingRequest(previous=>previous?{...previous,activeEditTopics:appealDraftTopics.map(topic=>({...topic}))}:previous);
      setAppealSubmitOpen(false);
      setAppealSubmitMessage("");
    }catch(error){console.error("Save appeal draft failed",error);setAppealSubmitMessage(error instanceof MonthlyResultLockedError || error instanceof MonthlyResultLockCheckError ? error.message : "บันทึกฉบับร่างไม่สำเร็จ กรุณาลองอีกครั้ง");}
    finally{setAppealSubmitBusy(false);}
  };

  const closeAppealSubmitForm = () => {
    if (appealImageUploads || appealSubmitBusy) return;
    setAppealSubmitOpen(false);
    setAppealSubmitStep(1);
    setAppealSubmitMessage("");
  };

  const requestAdditionalAppealAccess = async () => {
    if (readOnly || !currentUser || !appealExistingRequest || !canRequestAdditionalAppeal || isAdditionalAccessPending || appealAccessBusy) return;
    const topicCodes = [...new Set(additionalAccessTopicCodes)];
    const knownCodes = new Set(caseItem.topics.map(topic => String(topic.code)));
    if (!topicCodes.length || topicCodes.some(code => !knownCodes.has(code))) {
      setAdditionalAccessError("กรุณาเลือกหัวข้อประเมินอย่างน้อย 1 หัวข้อ"); return;
    }
    const reason = additionalAccessReason.trim();
    if (!reason) { setAdditionalAccessError("กรุณาระบุเหตุผลที่ขอเปิดสิทธิ์อุทธรณ์เพิ่มเติม"); return; }
    setAppealAccessBusy(true);
    setAdditionalAccessError("");
    try {
      const accessId = crypto.randomUUID();
      const requestedAt = new Date().toISOString();
      const saved = await writeAppealEvent(currentUser,"appeal_additional_access_requested",{
        tab:"dashboard",case_id:caseItem.caseId,target_agent:caseItem.agent,
        details:{requestId:appealExistingRequest.requestId,accessId,workflowId:crypto.randomUUID(),caseId:caseItem.caseId,topicCodes,reason,requestedAt}
      });
      if (!saved) throw new Error("Could not save request");
      setAppealExistingRequest(previous=>previous ? {...previous,additionalAccessRequest:{requestId:accessId,reason,topics:topicCodes,requestedAt,status:"Pending"}} : previous);
      setAdditionalAccessModalOpen(false);
      setAdditionalAccessTopicCodes([]);
      setAdditionalAccessReason("");
      setAppealSubmitMessage("ส่งคำขอเปิดสิทธิ์อุทธรณ์เพิ่มเติมให้ QA พิจารณาแล้ว");
    } catch(error){
      console.error("Appeal access request failed",error);
      setAdditionalAccessError(error instanceof MonthlyResultLockedError || error instanceof MonthlyResultLockCheckError ? error.message : "ส่งคำขอไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally { setAppealAccessBusy(false); }
  };

  const startAppealEdit = async () => {
    if (readOnly || !currentUser || !appealExistingRequest || !canEditExistingAppeal || appealAccessBusy) return;
    if (!appealExistingRequest.editingDraft) {
      setAppealAccessBusy(true);
      try {
        const saved=await writeAppealEvent(currentUser,"appeal_submission_edit_started",{
          tab:"dashboard",case_id:caseItem.caseId,target_agent:caseItem.agent,
          details:{requestId:appealExistingRequest.requestId,workflowId:crypto.randomUUID(),roundId:appealExistingRequest.additionalRound?.submitted ? appealExistingRequest.additionalRound.roundId : "",startedAt:new Date().toISOString(),topics:appealExistingRequest.additionalRound?.submitted ? appealExistingRequest.additionalRound.topics : appealExistingRequest.topics}
        });
        if(!saved) throw new Error("Unable to start appeal edit");
        setAppealExistingRequest(previous=>previous?{...previous,editingDraft:true}:previous);
      }catch(error){console.error(error);window.alert("ไม่สามารถดึงอุทธรณ์กลับมาแก้ไขได้ กรุณาลองอีกครั้ง");return;}
      finally{setAppealAccessBusy(false);}
    }
    openAppealSubmitForm();
  };

  const selectedAppealTopics = appealDraftTopics.filter((topic) => topic.wantsAppeal);

  const goToAppealReasonStep = () => {
    if (!selectedAppealTopics.length) {
      setAppealSubmitMessage("กรุณาเลือกอย่างน้อย 1 หัวข้อที่ต้องการอุทธรณ์");
      return;
    }
    setAppealSubmitMessage("");
    setAppealSubmitStep(2);
  };

  const goToAppealReviewStep = () => {
    const incompleteTopic = selectedAppealTopics.find(
      (topic) => !topic.appealReason.trim() || isNoAppealReason(topic.appealReason)
    );
    if (incompleteTopic) {
      setAppealSubmitMessage(`กรุณาระบุเหตุผลของ ${incompleteTopic.code} ${incompleteTopic.label}`);
      return;
    }
    setAppealSubmitMessage("");
    setAppealSubmitStep(3);
  };

  const submitAppealRequest = async () => {
    if (readOnly || !currentUser || appealSubmitBusy || appealImageUploads) return;
    if (!monthlyResult.editable) { setAppealSubmitMessage(monthlyResult.message); return; }
    if (!isOwnAppealCase) {
      setAppealSubmitMessage("Only the case owner can submit an appeal for this case.");
      return;
    }

    if (!canSubmitAppeal && !canSubmitAdditionalEvidence && !canEditExistingAppeal) {
      setAppealSubmitMessage("This case is not available for appeal submission.");
      return;
    }

    const topicsForExport = appealDraftTopics
      .filter((topic) => topic.wantsAppeal && topic.appealReason.trim() && !isNoAppealReason(topic.appealReason))
      .map((topic) => ({
        ...topic,
        wantsAppeal: true,
        appealReason: topic.appealReason.trim(),
      }));

    if (topicsForExport.reduce((sum, topic) => sum + (topic.evidenceImages?.length || 0), 0) > 5) {
      setAppealSubmitMessage("แนบได้สูงสุด 5 รูปต่อคำขอ");
      return;
    }
    const hasAppealedTopic = topicsForExport.length > 0;
    if (!hasAppealedTopic) {
      setAppealSubmitMessage("Please enter an appeal reason for at least one topic.");
      return;
    }

    setAppealSubmitBusy(true);
    try {
      if (!isAppealWindowOpenLive && !canEditExistingAppeal && !canSubmitAdditionalEvidence) {
        // Re-read the single case before writing. A form opened before the
        // 72h cutoff must not submit after expiry or after permission removal.
        const freshOverrides = await fetchAppealEvents([
          "appeal_case_override_added","appeal_case_override_removed"
        ],{caseId:caseItem.caseId,limit:250,forceRefresh:true});
        const currentOverride = buildAppealCaseOverrides(freshOverrides).find(item =>
          item.caseId===caseItem.caseId.trim().toUpperCase() &&
          isSameCanonicalAgent(item.targetAgent,caseItem.agent)
        );
        if(!currentOverride || !isLateAppealOpen(currentOverride.expiresAt)){
          setAppealSubmitMessage("สิทธิ์ Late Appeal หมดอายุหรือถูกยกเลิก กรุณาติดต่อ QA");
          return;
        }
      }
      if (canSubmitAdditionalEvidence && appealAdditionalRound) {
        const freshEvents = await fetchAppealEvents([
          "appeal_request_submitted", "appeal_request_reviewed",
          "appeal_additional_round_opened", "appeal_additional_round_cancelled",
          "appeal_additional_round_expired", "appeal_additional_evidence_submitted",
        ], { limit: 2000, forceRefresh: true });
        const current = buildAppealRequests(freshEvents as UsageLogEvent[]).find(
          item => item.requestId === appealAdditionalRound.requestId
        );
        if (!current?.additionalRound ||
            current.additionalRound.roundId !== appealAdditionalRound.roundId ||
            current.additionalRound.submitted ||
            Date.now() >= Date.parse(current.additionalRound.expiresAt)) {
          setAppealSubmitMessage("สิทธิ์ยื่นเพิ่มเติมหมดอายุหรือมีการเปลี่ยนแปลง กรุณาโหลดเคสใหม่");
          return;
        }
      }
      const appealSaved = await writeAppealEvent(currentUser,
        canEditExistingAppeal ? "appeal_submission_resubmitted" : canSubmitAdditionalEvidence ? "appeal_additional_evidence_submitted" : "appeal_request_submitted", {
        tab: "dashboard",
        case_id: caseItem.caseId,
        target_agent: caseItem.agent,
        details: {
          requestId: canEditExistingAppeal ? appealExistingRequest!.requestId : canSubmitAdditionalEvidence ? appealAdditionalRound!.requestId : `appeal-${caseItem.caseId}-${Date.now()}`,
          ...(canSubmitAdditionalEvidence ? { roundId: appealAdditionalRound!.roundId, submissionId: crypto.randomUUID() } : {}),
          ...(canEditExistingAppeal ? { workflowId: crypto.randomUUID(), ...(appealExistingRequest?.additionalRound?.submitted ? {roundId: appealExistingRequest.additionalRound.roundId} : {}) } : {}),
          caseId: caseItem.caseId,
          agent: caseItem.agent,
          auditDate: caseItem.auditDate,
          auditTimestamp: caseItem.auditTimestamp,
          monthKey: caseItem.monthKey,
          monthLabel: caseItem.monthLabel,
          weekLabel: caseItem.weekLabel,
          rawDataSourceName: caseItem.rawDataSourceName || RAW_DATA_FILE_NAME,
          finalScore: caseItem.finalScore,
          grade: caseItem.grade,
          inquiry: caseItem.inquiryTh || caseItem.inquiryEn || "",
          caseDescription: caseItem.caseDescription || "",
          processReference: caseItem.processReference || "",
          caseUrl: caseItem.caseUrl || "",
          submittedBy: currentUser.displayName || currentUser.username || "",
          submittedByUsername: currentUser.username || "",
          submittedAt: new Date().toISOString(),
          deadlineAt: appealDeadline?.toISOString() || "",
          topics: topicsForExport,
        },
      });
      if (!appealSaved) {
        setAppealSubmitMessage("Submit Appeal เนเธกเนเธชเธณเน€เธฃเนเธ เธเธฃเธธเธ“เธฒเธฅเธญเธเนเธซเธกเนเธญเธตเธเธเธฃเธฑเนเธ");
        return;
      }

      setAppealRequestExists(true);
      if (canSubmitAdditionalEvidence) setAppealAdditionalRound(previous => previous ? { ...previous, submitted: true } : null);
      if (canEditExistingAppeal) setAppealExistingRequest(null);
      onAppealSubmitted?.(caseItem.caseId, caseItem.agent, caseItem.monthKey);
      setAppealSubmitOpen(false);
      setAppealSubmitStep(1);
      setAppealSubmitMessage(canSubmitAdditionalEvidence ? "ส่งหลักฐานเพิ่มเติมให้ QA เรียบร้อยแล้ว" : "ส่งคำขออุทธรณ์ให้ QA ตรวจสอบเรียบร้อยแล้ว");
    } catch (error) {
      setAppealSubmitMessage(error instanceof MonthlyResultLockedError || error instanceof MonthlyResultLockCheckError
        ? error.message : "ส่งคำขออุทธรณ์ไม่สำเร็จ กรุณาลองอีกครั้ง");
    } finally {
      setAppealSubmitBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const checkAssets = async () => {
      const pdfCandidates = [
        resolvedPdfLinks.original
          ? { label: getCasePdfActionLabel(resolvedPdfLinks.original, caseItem.caseId), url: resolvedPdfLinks.original, tone: "amber" }
          : null,
        resolvedPdfLinks.revised
          ? { label: getCasePdfActionLabel(resolvedPdfLinks.revised, caseItem.caseId), url: resolvedPdfLinks.revised, tone: "violet" }
          : null,
        ...revisedPdfRoundLinks.map((url) =>
          url ? { label: getCasePdfActionLabel(url, caseItem.caseId), url, tone: "violet" } : null
        ),
      ].filter(Boolean) as { label: string; url: string; tone: string }[];

      const checked = await Promise.all(
        pdfCandidates.map(async (item) => ((await urlExists(item.url)) ? item : null))
      );

      const checkedImages = await Promise.all(
        imageAssetCandidates.map(async (item, index) => {
          if (!item?.previewUrl && !item?.url) return null;

          const shouldUsePdfMode = item.isPdf || isLikelyGoogleDrivePdf(item.rawUrl) || isLikelyGoogleDrivePdf(item.url);

          if (shouldUsePdfMode) {
            const pdfTargetUrl = item.rawUrl || item.url;
            const pdfOk = isGoogleDriveAssetUrl(pdfTargetUrl) ? true : await urlExists(pdfTargetUrl);
            return pdfOk
              ? {
                  kind: "pdf" as const,
                  rawUrl: item.rawUrl,
                  url: getGoogleDrivePdfViewerUrl(pdfTargetUrl) || pdfTargetUrl,
                  downloadUrl: normalizeAssetUrl(pdfTargetUrl) || pdfTargetUrl,
                  label:
                    imageAssetCandidates.length > 1
                      ? `${caseItem.caseId} Image Attachment PDF ${index + 1}`
                      : `${caseItem.caseId} Image Attachment PDF`,
                }
              : null;
          }

          const imageOk = isGoogleDriveAssetUrl(item.previewUrl) ? true : await urlExists(item.previewUrl);
          return imageOk
            ? {
                kind: "image" as const,
                rawUrl: item.rawUrl,
                url: item.previewUrl,
              }
            : null;
        })
      );

      if (!cancelled) {
        const uniquePdfs = checked
          .filter(Boolean)
          .filter((item, index, arr) => arr.findIndex((entry) => entry?.url === item?.url) === index) as {
          label: string;
          url: string;
          tone: string;
        }[];
        setAvailablePdfUrls(uniquePdfs);
        setVerifiedImageUrls(
          checkedImages
            .filter((item): item is { kind: "image"; rawUrl: string; url: string } => !!item && item.kind === "image")
            .map((item) => item.url)
            .filter((item, index, arr) => arr.indexOf(item) === index)
        );
        setVerifiedImagePdfUrls(
          checkedImages
            .filter((item): item is { kind: "pdf"; rawUrl: string; url: string; downloadUrl: string; label: string } => !!item && item.kind === "pdf")
            .filter((item, index, arr) => arr.findIndex((entry) => entry.downloadUrl === item.downloadUrl) === index)
        );
      }
    };

    checkAssets();
    return () => {
      cancelled = true;
    };
  }, [caseItem.caseId, caseItem.caseImageUrl, resolvedPdfLinks.original, resolvedPdfLinks.revised]);


  const openStandardEvidencePreview = async () => {
    if (evidencePreviewBusy) return;
    const sourceUrls = rawImageUrls.filter(Boolean);
    if (!sourceUrls.length) return;

    setEvidencePreviewBusy(true);
    try {
      const result = await buildEvidencePreviewPdf(sourceUrls, caseItem.caseId, caseItem.finalScore);
      const pdfUrl = URL.createObjectURL(result.blob);
      setPreviewAsset((current) => {
        if (current?.url?.startsWith("blob:")) URL.revokeObjectURL(current.url);
        return {
          type: "pdf",
          url: pdfUrl,
          downloadUrl: pdfUrl,
          downloadName: result.fileName,
          title: result.title,
        };
      });
    } catch (error) {
      console.error("Prepare Evidence PDF preview failed:", error);

      if (verifiedImageUrls.length) {
        setPreviewAsset({
          type: "image",
          url: verifiedImageUrls[0],
          title: `${caseItem.caseId} Case Image`,
          items: verifiedImageUrls,
          index: 0,
          downloadUrl: verifiedImageUrls[0],
          downloadName: `${caseItem.caseId}_Evidence_Attachment`,
        });
      } else {
        alert("เตรียมภาพหลักฐานพร้อมลายน้ำไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      }
    } finally {
      setEvidencePreviewBusy(false);
    }
  };

  const handlePreviewDownload = async () => {
    if (!previewAsset) return;
    const sourceUrl = previewAsset.downloadUrl || previewAsset.url;
    const fileName =
      previewAsset.downloadName ||
      (previewAsset.type === "pdf"
        ? `${caseItem.caseId}_Evidence_Attachment.pdf`
        : `${caseItem.caseId}_Evidence_Attachment`);

    try {
      if (sourceUrl.startsWith("blob:")) {
        const link = document.createElement("a");
        link.href = sourceUrl;
        link.download = fileName;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
        return;
      }
      await downloadEvidenceUrl(sourceUrl, fileName, previewAsset.type === "image" ? caseItem.caseId : undefined);
    } catch (error) {
      console.error("Download preview file failed:", error);
      alert("ดาวน์โหลดไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    }
  };

  // A verified QA role already has permission to inspect the displayed case.
  // Only a marked recovery copy is allowed; personal recovery and other roles
  // retain the existing central activity verification / export restrictions.
  const canDownloadRecoveryCasePdf = readOnly && currentUser?.role === "Quality Assurance" &&
    !currentUser?.personalRecovery && Boolean(String(currentUser?.username || "").trim());
  const handleGenerateCaseDetailPdf = async (pdfVariant: "original" | "appeal" = "original") => {
    if (readOnly && !canDownloadRecoveryCasePdf) return;
    const recoveryCopy = readOnly && canDownloadRecoveryCasePdf;
    try {
      if (!recoveryCopy) await assertEvaluationCaseVisible(caseItem, currentUser);
      const generatedPdf = await generateCasePdfWithAppealHistory({
        caseItem: recoveryCopy ? { ...caseItem, pdfRecoveryCopy: true } : caseItem,
        currentUser,
        pdfVariant,
        fallback: generateOfficialCaseDetailPdf,
      });

      if (!recoveryCopy) await assertEvaluationCaseVisible(caseItem, currentUser);
      const officialPdf = recoveryCopy ? {
        ...generatedPdf,
        fileName: generatedPdf.fileName.replace(/\.pdf$/i, "_RECOVERY_COPY.pdf"),
        title: generatedPdf.title + " - Recovery Copy",
      } : generatedPdf;
      downloadGeneratedPdfFile(officialPdf);

      const pdfUrl = URL.createObjectURL(officialPdf.blob);

      setPreviewAsset((current) => {
        if (current?.url?.startsWith("blob:")) {
          URL.revokeObjectURL(current.url);
        }

        return {
          type: "pdf",
          url: pdfUrl,
          downloadUrl: pdfUrl,
          downloadName: officialPdf.fileName,
          title: officialPdf.title,
        };
      });

      // Recovery export must not require a central usage-log write.
      if (!recoveryCopy) onGeneratePdf?.(caseItem.caseId, caseItem.agent, officialPdf.fileSuffix);
    } catch (error) {
      console.error("Generate Case Detail PDF failed:", error);
      alert(error instanceof Error ? error.message : "Generate PDF failed. Please retry.");
    }
  };

  return (
    <div className={embedded ? "relative min-h-0 w-full bg-[#f8f6ff]" : "fixed inset-0 z-[90] bg-slate-900/45"}>
      {!embedded ? <div className="absolute inset-0" onClick={onClose} /> : null}

      {shareCopied ? (
        <div className="fixed right-4 top-[66px] z-[170] w-[min(360px,calc(100vw-32px))] rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 shadow-[0_18px_45px_rgba(16,185,129,0.22)]">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-sm font-black text-white">✓</span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-emerald-900">คัดลอกลิงก์ Case Detail แล้ว</div>
              <div className="mt-0.5 text-xs font-semibold leading-5 text-emerald-700">ลิงก์ถูกคัดลอกไปยังคลิปบอร์ดแล้ว</div>
            </div>
            <button
              type="button"
              onClick={() => setShareCopied(false)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-sm font-black text-emerald-700 transition hover:bg-emerald-100"
              aria-label="ปิดข้อความยืนยัน"
            >
              ×
            </button>
          </div>
        </div>
      ) : null}

      {previewAsset ? (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 p-4 lg:p-6">
          <div className="absolute inset-0" onClick={() => setPreviewAsset(null)} />
          <div className="relative z-10 flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-[28px] border border-white/20 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 lg:px-5">
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-900">{previewAsset.title}</div>
                <div className="mt-1 text-xs text-slate-500">
                  Preview mode • {previewAsset.type === "pdf" ? "PDF" : "Image"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePreviewDownload()}
                  className="inline-flex rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100"
                >
                  Download File
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewAsset(null)}
                  className="inline-flex rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close Preview
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 bg-slate-100">
              {previewAsset.type === "pdf" ? (
                <iframe
                  key={previewAsset.url}
                  src={previewAsset.url}
                  title={previewAsset.title}
                  className="h-full w-full bg-white"
                  allow="autoplay"
                />
              ) : (
                <div className="relative flex h-full items-center justify-center overflow-hidden bg-slate-100 p-4">
                  {previewAsset.items && previewAsset.items.length > 1 ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewAsset((current) => {
                            if (!current || current.type !== "image" || !current.items?.length) return current;
                            const nextIndex =
                              ((current.index ?? 0) - 1 + current.items.length) % current.items.length;
                            return {
                              ...current,
                              url: current.items[nextIndex],
                              index: nextIndex,
                              title: `${caseItem.caseId} Image Attachment ${nextIndex + 1}/${current.items.length}`,
                            };
                          })
                        }
                        className="absolute left-4 top-1/2 z-10 -translate-y-1/2 rounded-full border border-slate-200 bg-white/90 px-4 py-3 text-sm font-bold text-slate-700 shadow hover:bg-white"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewAsset((current) => {
                            if (!current || current.type !== "image" || !current.items?.length) return current;
                            const nextIndex = ((current.index ?? 0) + 1) % current.items.length;
                            return {
                              ...current,
                              url: current.items[nextIndex],
                              index: nextIndex,
                              title: `${caseItem.caseId} Image Attachment ${nextIndex + 1}/${current.items.length}`,
                            };
                          })
                        }
                        className="absolute right-4 top-1/2 z-10 -translate-y-1/2 rounded-full border border-slate-200 bg-white/90 px-4 py-3 text-sm font-bold text-slate-700 shadow hover:bg-white"
                      >
                        ›
                      </button>
                    </>
                  ) : null}

                  <div className="flex h-full w-full items-center justify-center overflow-auto">
                    <SafeCaseImagePreview url={previewAsset.url} title={previewAsset.title} caseId={caseItem.caseId} />
                  </div>

                  {previewAsset.items && previewAsset.items.length > 1 ? (
                    <div className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full border border-slate-200 bg-white/90 px-4 py-2 text-xs font-semibold text-slate-700 shadow">
                      Image {(previewAsset.index ?? 0) + 1} / {previewAsset.items.length}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {isOwnAppealCase && appealExistingRequest && !appealAdditionalRound ? (
        <div role="status" className="mx-auto my-3 w-full max-w-[1500px] rounded-2xl border border-violet-200 bg-violet-50 px-5 py-3 text-sm text-violet-900">
          <span className="font-bold">{appealWorkflowLabel(appealWorkflowStatus(appealExistingRequest))}</span>
          {appealExistingRequest.additionalAccessRequest?.decisionReason && appealWorkflowStatus(appealExistingRequest) === "Additional Request Rejected" ? <p className="mt-1 whitespace-pre-wrap">{appealExistingRequest.additionalAccessRequest.decisionReason}</p> : null}
        </div>
      ) : null}
      {isOwnAppealCase && appealAdditionalRound && !appealAdditionalRound.submitted ? (
        <div role="status" className={`mx-auto my-3 w-full max-w-[1500px] rounded-2xl border px-5 py-4 ${additionalIsExpired ? "border-rose-200 bg-rose-50" : "border-emerald-200 bg-emerald-50"}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className={`font-extrabold ${additionalIsExpired ? "text-rose-800" : "text-emerald-800"}`}>
                {additionalIsExpired ? "Additional Appeal Expired" : "Additional Appeal Access Approved"}
              </div>
              <p className="mt-1 text-sm text-slate-700">
                หัวข้อ: {appealAdditionalRound.topics.map(topic => topic.code).join(", ")}
                {" · "}อนุมัติ: {new Date(appealAdditionalRound.openedAt).toLocaleString("en-GB", {timeZone:"Asia/Bangkok"})}
                {" · "}หมดเขต: {new Date(appealAdditionalRound.expiresAt).toLocaleString("en-GB", {timeZone:"Asia/Bangkok"})}
              </p>
            </div>
            {!additionalIsExpired ? (
              <button type="button" onClick={openAppealSubmitForm}
                className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-emerald-800">
                ยื่นอุทธรณ์เพิ่มเติมตอนนี้ →
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {!readOnly && additionalAccessModalOpen ? (
        <div role="presentation" className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/65 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="additional-access-title"
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-violet-200 bg-white shadow-2xl">
            <header className="flex items-start justify-between gap-4 border-b border-violet-100 bg-violet-50/70 px-5 py-4">
              <div>
                <h2 id="additional-access-title" className="text-lg font-extrabold text-violet-900">ขอสิทธิ์ยื่นอุทธรณ์เพิ่มเติม</h2>
                <p className="mt-1 text-xs font-semibold text-slate-600">Case ID: {caseItem.caseId} · เลือกได้ทั้งหัวข้อเดิมที่เคยยื่นและหัวข้อใหม่</p>
              </div>
              <button type="button" disabled={appealAccessBusy} onClick={() => setAdditionalAccessModalOpen(false)}
                aria-label="ปิดหน้าต่าง" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-lg text-slate-600">×</button>
            </header>
            <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-5">
              <div>
                <div className="text-sm font-extrabold text-slate-900">เลือกหัวข้อที่ต้องการเปิดสิทธิ์</div>
                <p className="mt-1 text-xs text-slate-500">หัวข้อที่เคยอนุมัติหรือปฏิเสธในรอบก่อน สามารถขอยื่นซ้ำได้</p>
                <div className="mt-3 max-h-64 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-2">
                  {caseItem.topics.map(topic => {
                    const code = String(topic.code);
                    const checked = additionalAccessTopicCodes.includes(code);
                    return (
                      <label key={code} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${checked ? "border-violet-300 bg-violet-50" : "border-transparent hover:bg-slate-50"}`}>
                        <input type="checkbox" checked={checked} disabled={appealAccessBusy}
                          onChange={event => setAdditionalAccessTopicCodes(previous => event.target.checked
                            ? [...previous, code] : previous.filter(item => item !== code))}
                          className="mt-1 h-4 w-4 accent-violet-700" />
                        <span className="min-w-0 text-sm font-semibold text-slate-800">{code} — {topic.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <label className="block">
                <span className="text-sm font-extrabold text-slate-900">เหตุผลที่ต้องการยื่นอุทธรณ์เพิ่มเติม</span>
                <textarea value={additionalAccessReason} disabled={appealAccessBusy}
                  onChange={event => setAdditionalAccessReason(event.target.value)} rows={4}
                  placeholder="ระบุเหตุผลเพื่อให้ QA พิจารณาอนุมัติสิทธิ์"
                  className="mt-2 w-full resize-y rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-violet-400" />
              </label>
              <p className="rounded-xl bg-sky-50 p-3 text-xs leading-6 text-sky-800">
                หลัง QA อนุมัติสิทธิ์แล้ว ระบบจะเปิดให้ยื่นอุทธรณ์รอบใหม่ภายใน 72 ชั่วโมงนับจากเวลาอนุมัติ
                และยังต้องส่งผลอุทธรณ์ให้ QA พิจารณาอีกครั้ง
              </p>
              {additionalAccessError ? <p role="alert" className="text-sm font-semibold text-rose-700">{additionalAccessError}</p> : null}
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
              <button type="button" disabled={appealAccessBusy} onClick={() => setAdditionalAccessModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700">ยกเลิก</button>
              <button type="button" disabled={appealAccessBusy || !additionalAccessTopicCodes.length || !additionalAccessReason.trim()}
                onClick={() => void requestAdditionalAppealAccess()}
                className="rounded-xl bg-violet-700 px-5 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
                {appealAccessBusy ? "กำลังส่ง..." : "ส่งคำขอให้ QA อนุมัติ"}
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {!readOnly && appealSubmitOpen ? (
        <div data-appeal-submit-workspace-v1="true" className="fixed inset-0 z-[130] flex flex-col bg-[#f8f6ff]">
          <header className="shrink-0 border-b border-violet-100 bg-white shadow-sm">
            <div className="mx-auto flex w-full max-w-[1180px] items-start justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-violet-700">Appeal Workspace</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <h2 className="text-2xl font-extrabold text-slate-950">ยื่นอุทธรณ์</h2>
                  <span className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-bold text-violet-700">
                    {caseItem.caseId}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-semibold text-slate-500">
                  <span>Agent: {caseItem.agent}</span>
                  <span>ยื่นได้ถึง {formatBangkokDateTime(appealDeadline)} น. · {appealOverrideAllowed && !isAppealWindowOpenLive ? "สิทธิ์ยื่นล่าช้า" : appealCountdownV32.text}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAppealSubmitForm}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700"
                aria-label="กลับไปหน้า Case Detail"
              >
                <span aria-hidden="true">←</span>
                <span className="hidden sm:inline">กลับไป Case Detail</span>
              </button>
            </div>
          </header>

          <main className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1180px] px-4 py-5 sm:px-6 lg:px-8">
              <div className="grid grid-cols-3 overflow-hidden rounded-2xl border border-violet-100 bg-white shadow-sm">
                {[
                  { step: 1, label: "เลือกหัวข้อ" },
                  { step: 2, label: "ระบุเหตุผล" },
                  { step: 3, label: "ตรวจสอบและส่ง" },
                ].map((item) => {
                  const active = appealSubmitStep === item.step;
                  const completed = appealSubmitStep > item.step;
                  return (
                    <div
                      key={item.step}
                      className={`flex min-h-[62px] items-center justify-center gap-2 border-r border-violet-100 px-2 text-center last:border-r-0 ${
                        active ? "bg-violet-700 text-white" : completed ? "bg-violet-50 text-violet-700" : "bg-white text-slate-400"
                      }`}
                    >
                      <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                        active ? "bg-white text-violet-700" : completed ? "bg-violet-700 text-white" : "bg-slate-100 text-slate-500"
                      }`}>
                        {completed ? "✓" : item.step}
                      </span>
                      <span className="text-xs font-bold sm:text-sm">{item.label}</span>
                    </div>
                  );
                })}
              </div>

              {appealSubmitMessage ? (
                <div role="alert" className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-700">
                  {appealSubmitMessage}
                </div>
              ) : null}

              {appealSubmitStep === 1 ? (
                <section className="mt-5 overflow-hidden rounded-[24px] border border-violet-100 bg-white shadow-sm">
                  <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="text-lg font-extrabold text-slate-950">เลือกหัวข้อที่ต้องการอุทธรณ์</h3>
                      <p className="mt-1 text-sm font-normal text-slate-500">เลือกเฉพาะหัวข้อที่ไม่เห็นด้วย ระบบจะแสดงช่องเหตุผลในขั้นตอนถัดไป</p>
                    </div>
                    <span className="w-fit rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-bold text-violet-700">
                      เลือกแล้ว {selectedAppealTopics.length} หัวข้อ
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 p-3 sm:p-4">
                    {appealDraftTopics.map((topic) => (
                      <label
                        key={topic.code}
                        className={`flex cursor-pointer flex-col gap-3 rounded-2xl px-4 py-4 transition sm:flex-row sm:items-center sm:justify-between ${
                          topic.wantsAppeal ? "bg-violet-50 ring-2 ring-violet-200" : "hover:bg-slate-50"
                        }`}
                      >
                        <span className="flex min-w-0 items-start gap-3">
                          <input
                            type="checkbox"
                            checked={topic.wantsAppeal}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              setAppealSubmitMessage("");
                              setAppealDraftTopics((current) =>
                                current.map((item) =>
                                  item.code === topic.code
                                    ? {
                                        ...item,
                                        wantsAppeal: checked,
                                        appealReason: checked
                                          ? (isNoAppealReason(item.appealReason) ? "" : item.appealReason)
                                          : NO_APPEAL_TEXT,
                                      }
                                    : item
                                )
                              );
                            }}
                            className="mt-0.5 h-5 w-5 shrink-0 accent-violet-700"
                          />
                          <span className="min-w-0">
                            <span className="block text-sm font-extrabold text-slate-950">{topic.code} {topic.label}</span>
                            <span className="mt-1 block line-clamp-2 text-xs font-normal leading-5 text-slate-500">
                              <RichTextContent value={topic.comment} fallback="ไม่มีความคิดเห็นเพิ่มเติม" />
                            </span>
                          </span>
                        </span>
                        <span className={`w-fit shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                          topic.wantsAppeal ? "bg-violet-700 text-white" : "bg-slate-100 text-slate-600"
                        }`}>
                          คะแนนเดิม {topic.score}/{topic.max}
                        </span>
                      </label>
                    ))}
                  </div>
                </section>
              ) : null}

              {appealSubmitStep === 2 ? (
                <section className="mt-5 overflow-hidden rounded-[24px] border border-violet-100 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-5 py-4">
                    <h3 className="text-lg font-extrabold text-slate-950">ระบุเหตุผลที่ขออุทธรณ์</h3>
                    <p className="mt-1 text-sm font-normal text-slate-500">แสดงเฉพาะ {selectedAppealTopics.length} หัวข้อที่คุณเลือก กรุณาระบุเหตุผลแยกแต่ละหัวข้อ</p>
                  </div>
                  <div className="space-y-4 p-4 sm:p-5">
                    {selectedAppealTopics.map((topic) => (
                      <div key={topic.code} className="rounded-2xl border border-violet-100 bg-violet-50/40 p-4 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-sm font-extrabold text-slate-950">{topic.code} {topic.label}</div>
                          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-600 shadow-sm">
                            คะแนนเดิม {topic.score}/{topic.max}
                          </span>
                        </div>
                        <div className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
                          <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">ความคิดเห็นเดิมจาก QA</div>
                          <div className="mt-2 whitespace-pre-line text-sm font-normal leading-6 text-slate-700">
                            <RichTextContent value={topic.comment} fallback="ไม่มีความคิดเห็นเพิ่มเติม" />
                          </div>
                        </div>
                        <label className="mt-4 block text-sm font-bold text-slate-800">
                          เหตุผลที่ขออุทธรณ์ <span className="text-rose-600">*</span>
                          <textarea
                            value={isNoAppealReason(topic.appealReason) ? "" : topic.appealReason}
                            onChange={(event) => {
                              const nextValue = event.target.value;
                              setAppealSubmitMessage("");
                              setAppealDraftTopics((current) =>
                                current.map((item) => item.code === topic.code ? { ...item, appealReason: nextValue } : item)
                              );
                            }}
                            className="mt-2 min-h-[120px] w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-normal leading-6 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-violet-500 focus:ring-4 focus:ring-violet-100"
                            placeholder="ระบุจุดที่ไม่เห็นด้วย พร้อมข้อมูลหรือช่วงเวลาที่ใช้ประกอบการตรวจสอบ"
                          />
                          <span className="mt-2 block text-xs font-normal text-slate-500">เหตุผลนี้จะถูกส่งให้ QA ใช้ประกอบการพิจารณาหัวข้อนี้</span>
                        </label>
                        <AppealEvidencePicker caseId={caseItem.caseId} topicCode={topic.code}
                          images={topic.evidenceImages || []}
                          startIndex={appealEvidenceStartIndex(appealDraftTopics, topic.code)}
                          totalCount={appealDraftTopics.reduce((sum, item) => sum + (item.evidenceImages?.length || 0), 0)}
                          disabled={appealSubmitBusy || appealImageUploads > 0}
                          onBusyChange={busy => setAppealImageUploads(count => Math.max(0, count + (busy ? 1 : -1)))}
                          onAdd={image => setAppealDraftTopics(items => items.map(item => item.code === topic.code ? { ...item, evidenceImages: [...(item.evidenceImages || []), image] } : item))}
                          onRemove={id => setAppealDraftTopics(items => items.map(item => item.code === topic.code ? { ...item, evidenceImages: (item.evidenceImages || []).filter(image => image.id !== id) } : item))}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {appealSubmitStep === 3 ? (
                <section className="mt-5 overflow-hidden rounded-[24px] border border-violet-100 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-5 py-4">
                    <h3 className="text-lg font-extrabold text-slate-950">ตรวจสอบข้อมูลก่อนส่ง</h3>
                    <p className="mt-1 text-sm font-normal text-slate-500">ตรวจสอบหัวข้อและเหตุผลให้ครบก่อนยืนยันส่งคำขอ</p>
                  </div>
                  <div className="p-4 sm:p-5">
                    <div className="grid gap-3 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-3">
                      <div><div className="text-xs font-semibold text-slate-500">Case ID</div><div className="mt-1 font-extrabold text-slate-950">{caseItem.caseId}</div></div>
                      <div><div className="text-xs font-semibold text-slate-500">Agent</div><div className="mt-1 font-extrabold text-slate-950">{caseItem.agent}</div></div>
                      <div><div className="text-xs font-semibold text-slate-500">จำนวนหัวข้อ</div><div className="mt-1 font-extrabold text-violet-700">{selectedAppealTopics.length} หัวข้อ</div></div>
                    </div>
                    <div className="mt-4 space-y-3">
                      {selectedAppealTopics.map((topic) => (
                        <div key={topic.code} className="rounded-2xl border border-slate-200 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-sm font-extrabold text-slate-950">{topic.code} {topic.label}</div>
                            <span className="text-xs font-bold text-slate-500">คะแนนเดิม {topic.score}/{topic.max}</span>
                          </div>
                          <div className="mt-3 rounded-xl bg-violet-50 px-4 py-3">
                            <div className="text-xs font-bold text-violet-700">เหตุผลที่ขออุทธรณ์</div>
                            <div className="mt-1 whitespace-pre-line text-sm font-normal leading-6 text-slate-700">{topic.appealReason.trim()}</div>
                            <AppealEvidenceGallery images={topic.evidenceImages || []} caseId={caseItem.caseId} startIndex={appealEvidenceStartIndex(selectedAppealTopics, topic.code)} />
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                      <span aria-hidden="true" className="font-black">!</span>
                      <span><strong>โปรดตรวจสอบก่อนยืนยัน:</strong> หนึ่งเคสส่งคำขออุทธรณ์ได้ครั้งเดียว และไม่สามารถกลับมาแก้ไขหลังส่งแล้ว</span>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>
          </main>

          <footer className="shrink-0 border-t border-slate-200 bg-white shadow-[0_-10px_30px_rgba(15,23,42,0.06)]">
            <div className="mx-auto flex w-full max-w-[1180px] flex-col-reverse gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
              <button
                type="button"
                onClick={closeAppealSubmitForm}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                ยกเลิกและกลับไป Case Detail
              </button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                {appealExistingRequest?.editingDraft ? (
                  <button type="button" disabled={appealSubmitBusy || appealImageUploads > 0} onClick={() => void saveAppealEditingDraft()} className="rounded-xl border border-violet-300 bg-violet-50 px-5 py-2.5 text-sm font-semibold text-violet-800 disabled:opacity-50">บันทึกฉบับร่าง</button>
                ) : null}
                {appealSubmitStep > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppealSubmitMessage("");
                      setAppealSubmitStep((appealSubmitStep - 1) as 1 | 2);
                    }}
                    className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-700 transition hover:bg-violet-100"
                  >
                    ย้อนกลับ
                  </button>
                ) : null}
                {appealSubmitStep === 1 ? (
                  <button type="button" onClick={goToAppealReasonStep} className="rounded-xl bg-violet-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-800">
                    ถัดไป: ระบุเหตุผล ({selectedAppealTopics.length})
                  </button>
                ) : appealSubmitStep === 2 ? (
                  <button type="button" onClick={goToAppealReviewStep} disabled={appealImageUploads > 0} className="rounded-xl bg-violet-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-800">
                    ตรวจสอบก่อนส่ง
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={submitAppealRequest}
                    disabled={appealSubmitBusy || appealImageUploads > 0}
                    className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {appealSubmitBusy ? "กำลังส่ง..." : canEditExistingAppeal ? "ส่งอุทธรณ์อีกครั้ง" : "ยืนยันส่งอุทธรณ์"}
                  </button>
                )}
              </div>
            </div>
          </footer>
        </div>
      ) : null}

      <div className={embedded ? "relative z-10 min-h-0 w-full bg-[#f8f6ff]" : "relative z-10 flex h-screen w-screen flex-col overflow-hidden bg-[#f8f6ff] shadow-2xl"}>
        <div
          data-case-detail-ui-v55="true"
          className={embedded ? "sticky top-[49px] z-30 border-b border-violet-100 bg-white/95 backdrop-blur-sm" : "sticky top-0 z-30 border-b border-violet-100 bg-white/95 backdrop-blur-sm"}
        >
          <div className="mx-auto flex w-full max-w-[1460px] flex-col gap-3 px-4 py-3 lg:px-5">
            <div data-case-review-header="compact" className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-violet-700">Case Review</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <div className="text-[24px] font-extrabold leading-none tracking-tight text-slate-950">{caseItem.caseId}</div>
                  {isTestCaseEvaluation(caseItem) ? <TestCaseBadge /> : null}
                  {monthlyResult.locked ? <CaseActionTooltip text={monthlyResult.message}>
                    <span role="status" tabIndex={0} className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800"><span aria-hidden="true">▣</span>Acknowledged · View Only</span>
                  </CaseActionTooltip> : monthlyResult.message ? <CaseActionTooltip text={monthlyResult.message}>
                    <span role="status" tabIndex={0} className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800">Status Verification Failed</span>
                  </CaseActionTooltip> : null}
                  {appealRequestExists || caseItem.appealStatus || caseItem.appealAdditionalActive ? <CaseAppealStatusBadge status={caseItem.appealStatus} additional={caseItem.appealAdditionalActive} /> : null}
                </div>
                <div className="mt-2 text-[11px] text-slate-500">{caseItem.weekLabel || "-"}</div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end" role="group" aria-label="การทำรายการของเคส">
                {caseItem.caseUrl ? <CaseHeaderAction label="Open Case" tooltip="เปิดเคสในระบบต้นทาง" icon="open" tone="emerald" href={caseItem.caseUrl} /> : null}
                {readOnly ? <span className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">ข้อมูลสำรอง · ดูอย่างเดียว</span> : null}
                {hasAppealCase && !readOnly ? <CaseHeaderAction label="Open Appeal" tooltip="เปิดรายละเอียดเคสอุทธรณ์" icon="appeal" tone="violet" onClick={() => onOpenAppealCase?.(caseItem.caseId, caseItem.agent)} /> : null}
                <CaseHeaderAction label="Share Link" tooltip={shareCopied ? "คัดลอกลิงก์แล้ว" : "แชร์ลิงก์รายละเอียดเคส"} icon="share" tone="violet" onClick={() => { onShareCaseDetail?.(caseItem.caseId, caseItem.agent); setShareCopied(true); window.setTimeout(() => setShareCopied(false), 3000); }} />
                <CaseHeaderAction label={`Case Detail PDF - ${caseItem.caseId}`} tooltip={readOnly && canDownloadRecoveryCasePdf ? "ดาวน์โหลด PDF จากข้อมูลสำรอง (อาจไม่ใช่ข้อมูลล่าสุด)" : `ดาวน์โหลดรายงาน ${caseItem.caseId} (PDF)`} icon="pdf" tone="amber" disabled={readOnly && !canDownloadRecoveryCasePdf} onClick={() => handleGenerateCaseDetailPdf("original")} />
                {!readOnly && !monthlyResult.locked && shouldShowAppealActionV32 ? <CaseAppealHeaderAction
                  key={`${caseItem.caseId}:${caseItem.agent}`}
                  label={appealActionLabelV32} detail={appealActionTooltipV32} countdown={appealActionCountdownV32}
                  icon={appealHeaderIconV32} tone={appealHeaderToneV32} viewOnly={isAppealObserverRoleV32}
                  actionDisabled={appealActionDisabledV32}
                  onAction={canEditExistingAppeal ? () => void startAppealEdit() : canRequestAdditionalAppeal && !isAdditionalAccessPending ? () => { setAdditionalAccessTopicCodes([]); setAdditionalAccessReason(""); setAdditionalAccessError(""); setAdditionalAccessModalOpen(true); } : (canSubmitAppeal || canSubmitAdditionalEvidence) ? openAppealSubmitForm : undefined}
                /> : null}
                {String(caseItem.caseImageUrl || "").trim() ? <CaseHeaderAction label="Preview Image" tooltip={evidencePreviewBusy ? "กำลังเตรียมภาพหลักฐาน…" : "ดูภาพหลักฐานพร้อมลายน้ำ"} icon="image" tone="sky" disabled={evidencePreviewBusy} onClick={() => void openStandardEvidencePreview()} /> : null}
                {availablePdfUrls.filter(item => !String(item.label || "").toLowerCase().includes("original pdf")).map(item => <CaseHeaderAction key={item.label} label={item.label} tooltip={`เปิด ${item.label}`} icon="pdf" tone="amber" onClick={() => setPreviewAsset({ type: "pdf", url: item.url, title: item.label, downloadUrl: item.url })} />)}
                {(!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) ? <button type="button" className="inline-flex h-9 items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 text-xs font-bold text-violet-800" onClick={() => setHistoryOpen(true)}>Case History</button> : null}
                <CaseHeaderAction label="Close Tab" tooltip="ปิดแท็บ Case Detail" icon="close" onClick={onClose} />
              </div>
            </div>

            <div className="grid overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-2">
              <div className="min-w-0 px-3 py-2.5 sm:border-r sm:border-slate-200">
                <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Source</div>
                <div className="mt-1 truncate text-[12px] font-extrabold text-slate-800">Case Review</div>
              </div>
              <div className="min-w-0 border-t border-slate-200 px-3 py-2.5 sm:border-t-0">
                <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">RawData File</div>
                <div className="mt-1 truncate text-[12px] font-extrabold text-slate-800" title={caseItem.rawDataSourceName || RAW_DATA_FILE_NAME}>
                  {caseItem.rawDataSourceName || RAW_DATA_FILE_NAME}
                </div>
              </div>
            </div>
          </div>
        </div>

        {historyOpen && (!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) ? <CaseHistoryDrawer key={caseItem.caseId + ":" + (caseItem.audioEvaluationId || "")} caseItem={caseItem} onClose={() => setHistoryOpen(false)} /> : null}
        <div className={embedded ? "space-y-3 p-3 lg:p-4" : "flex-1 overflow-y-auto space-y-3 p-3 lg:p-4"}>
          {!appealRequestExists && !isAppealWindowOpenLive && appealOverrideExpiresAt ? (
            <section data-late-appeal-access="true" role="status" className="mx-auto flex w-full max-w-[1460px] flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
              <div className="min-w-0">
                <div className="font-extrabold text-amber-900">{appealOverrideAllowed ? "เปิดสิทธิ์ Late Appeal แล้ว" : "สิทธิ์ Late Appeal หมดอายุแล้ว"}</div>
                <div className="mt-1 text-xs font-medium text-slate-700">
                  ยื่นได้ถึง {formatBangkokDateTime(appealOverrideExpiresAt)} น.
                  {appealOverrideAllowed ? " · เหลือ " + lateAppealTimeRemaining(appealOverrideExpiresAt,appealClockNowV32) : ""}
                </div>
                {monthlyResult.locked ? <div className="mt-1 text-xs text-rose-700">ผลประเมินรายเดือนถูกล็อกแล้ว กรุณาติดต่อ QA</div>
                  : monthlyResult.message ? <div className="mt-1 text-xs text-rose-700">{monthlyResult.message}</div>
                  : !monthlyResult.editable ? <div className="mt-1 text-xs text-slate-600">กำลังตรวจสอบสถานะผลประเมินรายเดือน</div>
                  : readOnly ? <div className="mt-1 text-xs text-rose-700">ระบบอยู่ในโหมดดูข้อมูลอย่างเดียว</div>
                  : !isOwnAppealCase ? <div className="mt-1 text-xs text-slate-600">เฉพาะบัญชีพนักงานเจ้าของเคส {caseItem.agent} เท่านั้นที่ยื่นอุทธรณ์ได้</div>
                  : null}
              </div>
              {appealOverrideAllowed && isOwnAppealCase && !readOnly && !monthlyResult.locked ? (
                <button type="button" disabled={!canSubmitAppeal} onClick={openAppealSubmitForm}
                  className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50">
                  ยื่นอุทธรณ์ย้อนหลัง
                </button>
              ) : null}
            </section>
          ) : null}
          <section data-case-detail-priority-v53="true" data-case-detail-compact-v54="true" data-case-detail-overview-v55="true" data-case-appeal-summary-placement="topic-action" className="mx-auto w-full max-w-[1460px] space-y-3">

            <div data-case-information-unified="true" className="overflow-hidden rounded-[20px] border shadow-sm" style={{ background: "var(--weekday-surface, var(--qa-theme-50, #ffffff))", borderColor: "var(--weekday-accent-soft, var(--qa-theme-200, #e2e8f0))" }}>
            <div>
              <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_300px]">
                <div className="space-y-3 p-4 xl:border-r xl:border-slate-200">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.17em] text-slate-500">Agent</div>
                    <div className="mt-1 text-[17px] font-extrabold tracking-tight text-slate-950">{caseItem.agent || "-"}</div>
                  </div>

                  <div className="py-2">
                    <div className="flex items-start gap-3">

                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-violet-700">Intent</div>
                        {(() => {
                          const detailIntent = splitCaseNavigatorIntent(caseItem.inquiryTh, caseItem.inquiryEn);
                          return (
                            <>
                              <div className="mt-1 whitespace-pre-line text-[15px] font-extrabold leading-6 text-slate-900">{detailIntent.thai}</div>
                              {detailIntent.english ? (
                                <div className="mt-0.5 whitespace-pre-line text-[13px] font-semibold leading-5 text-slate-500">{detailIntent.english}</div>
                              ) : null}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                    <div className="min-w-0 sm:border-r sm:border-slate-200 sm:pr-4">
                      <div className="text-[10px] font-bold uppercase tracking-[0.17em] text-slate-500">Case Date</div>
                      <div className="mt-1 text-[14px] font-extrabold text-slate-900">{caseItem.auditDate || "-"}</div>
                    </div>
                    <div className="min-w-0 sm:pl-1">
                      <div className="text-[10px] font-bold uppercase tracking-[0.17em] text-slate-500">Week</div>
                      <div className="mt-1 text-[14px] font-extrabold text-slate-900">{caseItem.weekLabel || "-"}</div>
                    </div>
                  </div>
                </div>

                <div className={`flex min-h-full flex-col justify-center border-t border-slate-200 p-4 xl:border-t-0 `}>
                  <div className="flex items-center gap-2.5">

                    <div className="text-[12px] font-semibold text-slate-500">Final Score</div>
                  </div>
                  <div className="mt-4 flex items-start justify-between gap-3">
                    <div>
                      <div className={`text-[44px] font-black leading-none tracking-tight ${currentGradeTone(caseItem.grade).levelText}`}>
                        {formatCaseScore(caseItem.finalScore)}<span className="ml-2 text-base font-normal text-slate-400">/ 100</span>
                      </div>
                      <div className={`mt-2 text-[13px] font-extrabold ${currentGradeTone(caseItem.grade).levelText}`}>
                        {hasDisplayScore(caseItem.finalScore) ? (caseItem.finalScore >= 85 ? "KPI Passed" : "KPI Not Passed") : "รอข้อมูลคะแนน"}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <span className="text-[13px] font-semibold text-slate-700">
                        Grade {caseItem.grade}
                      </span>
                      <span className="text-[12px] font-medium text-slate-500">
                        {caseItem.reviewStatus}
                      </span>
                    </div>
                  </div>
                  {caseItem.reviewStatus === "Revised" && typeof caseItem.previousScore === "number" ? (
                    <div className="mt-3 rounded-[14px] border border-white/70 bg-white/80 px-3 py-2 text-[11px] text-slate-700 shadow-sm">
                      <span className="font-bold text-slate-900">Score Change:</span>{" "}
                      Original {formatCaseScore(caseItem.previousScore)} → Revised {formatCaseScore(caseItem.finalScore)}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200">
              <div className={`grid gap-0 p-4 ${caseItem.lastUpdatedAt ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3"}`}>
                {[
                  { label: "Audit Date", value: caseItem.auditTimestamp || "-" },
                  ...(caseItem.lastUpdatedAt ? [{ label: "Last Updated", value: caseItem.lastUpdatedAt }] : []),
                  {
                    label: "Waiting Time / Service Time",
                    value: formatWaitingServiceRange(caseItem.waitingTime, caseItem.serviceTime),
                  },
                  { label: "Evaluated By", value: caseItem.evaluatorName || "Not recorded" },
                ].map((entry, index) => (
                  <div
                    key={entry.label}
                    className={`min-w-0 py-2 sm:px-4 sm:py-0 ${index > 0 ? "border-t border-slate-100 pt-4 sm:border-l sm:border-t-0 sm:pt-0" : "sm:pl-0"}`}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-[0.17em] text-slate-500">{entry.label}</div>
                    <div className="mt-1 break-words text-[14px] font-extrabold leading-5 text-slate-900">{entry.value}</div>
                  </div>
                ))}
              </div>
            </div>

            {caseItem.callLogs?.length ? (
              <div className="border-t border-slate-200">
                <div className="flex items-center gap-3 border-b border-emerald-100 bg-emerald-50/70 px-4 py-3">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-base font-black text-emerald-700">☎</span>
                  <div>
                    <div className="text-[17px] font-extrabold tracking-tight text-slate-950">Call Log & Voice Recording</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">ข้อมูลการโทรและไฟล์เสียงที่บันทึกไว้กับเคส</div>
                  </div>
                </div>
                <div className="space-y-3 p-4">
                  {caseItem.callLogs.map((call, index) => (
                    <div key={call.id || `call-${index}`} className="border-b border-slate-100 py-3 last:border-b-0">
                      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
                        {[
                          { label: "Call", value: `#${index + 1}` },
                          { label: "Call Type", value: call.direction || "-" },
                          { label: "Contact Type", value: call.contactType || "-" },
                          { label: "Phone Number", value: call.phoneNumber || "-" },
                          { label: "Date / Time", value: [call.callDate, call.callTime].filter(Boolean).join(" ") || "-" },
                          { label: "Duration", value: call.duration || "-" },
                        ].map((entry) => (
                          <div key={entry.label} className="min-w-0">
                            <div className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">{entry.label}</div>
                            <div className="mt-1 break-words text-[13px] font-extrabold text-slate-900">{entry.value}</div>
                          </div>
                        ))}
                      </div>
                      {call.note ? (
                        <div className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-700">
                          <span className="font-extrabold text-slate-900">Note:</span> {call.note}
                        </div>
                      ) : null}
                      {call.recordingUrl ? (
                        <div className="mt-3 rounded-xl border border-emerald-200 bg-white p-3">
                          <div className="mb-2 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-emerald-800">Voice Recording</div>
                              <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-500" title={call.recordingName || "Voice Recording"}>
                                {call.recordingName || "Voice Recording"}
                              </div>
                            </div>
                            <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">Available</span>
                          </div>
                          <VoiceRecordingPlayer url={call.recordingUrl} name={call.recordingName || "voice-recording.wav"} type={call.recordingType} />
                          <div className="mt-2 text-[10px] font-semibold text-slate-500">Playback only • Download is not provided in Case Detail</div>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            </div>
          </section>

          <Panel>
            <PanelHeader title="Topic Detail" subtitle="คะแนนรายหัวข้อและการเปลี่ยนแปลงหลังการทบทวนผล" />
            <PanelBody>
              <div className="mb-5">
                <div className="rounded-[18px] border border-fuchsia-200 bg-gradient-to-br from-fuchsia-50 via-white to-violet-50 px-4 py-4 shadow-[0_10px_24px_rgba(168,85,247,0.06)]">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-fuchsia-100 text-base text-fuchsia-700 shadow-sm">{"\u{1F4DD}"}</span>
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-fuchsia-700">Case Description</div>
                      <div className="mt-1 text-xs text-slate-500">{"รายละเอียดและบริบทเพิ่มเติมของเคสนี้"}</div>
                    </div>
                  </div>
                  <div className="mt-3 rounded-[16px] border border-fuchsia-100 bg-white/95 px-4 py-3 shadow-sm">
                    <RichTextContent value={caseItem.caseDescription} className="whitespace-pre-line text-[14px] leading-6.5 text-slate-800" />
                  </div>
                </div>
              </div>
              {String(caseItem.processReference || "").trim() ? (
                <div className="mb-5">
                  <div className="rounded-[18px] border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-indigo-50 px-4 py-4 shadow-[0_10px_24px_rgba(124,58,237,0.06)]">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-base text-violet-700 shadow-sm">{"\u{1F4DA}"}</span>
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-violet-700">Process ที่ใช้เทียบ</div>
                        <div className="mt-1 text-xs text-slate-500">ข้อมูลอ้างอิงที่ใช้ประกอบการประเมินเคสนี้</div>
                      </div>
                    </div>
                    <div className="mt-3 rounded-[16px] border border-violet-100 bg-white/95 px-4 py-3 shadow-sm">
                      <ProcessReferenceDisplay value={caseItem.processReference || ""} />
                    </div>
                  </div>
                </div>
              ) : null}
              <CaseDetailTopicTable
                key={caseItem.key}
                topics={caseItem.topics}
                monthKey={caseItem.monthKey}
                qaScheme={caseItem.qaScheme}
                revisedTopics={caseItem.revisedTopics}
                reviewStatus={caseItem.reviewStatus}
                displayRevisedTopicCodes={caseItem.displayRevisedTopicCodes || []}
                appealActionHistory={appealExistingRequest?.actionHistory || caseItem.appealActionHistory}
                appealReviewSummary={caseItem.appealReviewSummary}
                appealStatus={caseItem.appealStatus}
                appealReviewedTopics={caseItem.appealReviewedTopics}
                appealSubmittedBy={caseItem.appealSubmittedBy}
                appealSubmittedAt={caseItem.appealSubmittedAt}
                appealAdditionalOpenedAt={caseItem.appealAdditionalOpenedAt}
                appealAdditionalSubmittedAt={caseItem.appealAdditionalSubmittedAt}
                appealAdditionalReviewedAt={caseItem.appealAdditionalReviewedAt}
                appealReviewedBy={caseItem.appealReviewedBy}
                appealReviewedAt={caseItem.appealReviewedAt}
                originalQaName={caseItem.evaluatorName}
                originalAuditDate={caseItem.auditTimestamp}
                caseId={caseItem.caseId}
                targetUsername={caseItem.targetUsername}
              />
            </PanelBody>
          </Panel>
        </div>
      </div>
    </div>
  );
}

// Shared report source: Dashboard, monthly summaries and signatures use identical
// Case Date, historical workbook, case deduplication and resolved appeal rules.
export type CanonicalReportCase = CaseItem;
export type CanonicalReportData = {
  cases: CaseItem[];
  noCaseEvaluations: StoredEvaluation[];
  appealMergeCount: number;
};
export async function loadCanonicalReportData(displayRecovery?: { cachedEvaluations: StoredEvaluation[]; cachedAppealEvents?: UsageLogEvent[] }): Promise<CanonicalReportData> {
  let evaluationCases: CaseItem[] = [];
  let loadedNoCaseEvaluations: StoredEvaluation[] = [];
  let evaluationCasesPromise: Promise<CaseItem[]> | null = null;
  const loadEvaluationCases = () => {
    if (!evaluationCasesPromise) {
      evaluationCasesPromise = (displayRecovery
        ? Promise.resolve(displayRecovery.cachedEvaluations)
        : fetchStoredEvaluations(300, { strict: true, allMonths: true }))
        .then((records) => {
          loadedNoCaseEvaluations = records.filter((item) => isNoCaseEvaluation(item) && isQaDashboardSupportedMonthKey(getStoredEvaluationMonthKey(item)));
          return mapStoredEvaluationsToCaseItems(records);
        });
    }
    return evaluationCasesPromise;
  };
  const buildResult = (cases: CaseItem[], appealMergeCount: number): CanonicalReportData => ({
    cases: cases.filter(item => isQaDashboardSupportedMonthKey(item.monthKey)),
    noCaseEvaluations: loadedNoCaseEvaluations,
    appealMergeCount,
  });
        const rawResponses = await Promise.all(
          RAW_DATA_FILE_NAMES.map(async (fileName) => ({
            fileName,
            response: await fetchCachedStaticResponse(`/${fileName}`).catch((error) => {
              console.warn(`RawData fetch skipped: ${fileName}`, error);
              return new Response("", { status: 599, statusText: "Fetch failed" });
            }),
          }))
        );
        let appealResponse: Response | null = null;
        let matchedUrl = "";
        try {
          const appealMatch = await fetchFirstAvailable([
            "/Appleal ROWDATA.xlsx",
            "/Appeal ROWDATA.xlsx",
            "/Appeal_ROWDATA.xlsx",
          ]);
          appealResponse = appealMatch.response;
          matchedUrl = appealMatch.matchedUrl;
        } catch (error) {
          console.warn("Appeal ROWDATA is not available; continuing without appeal merge.", error);
        }

        const availableRawResponses = rawResponses.filter((item) => item.response.ok);
        const missingRawFiles = rawResponses.filter(item => !item.response.ok).map(item => item.fileName);
        if (missingRawFiles.length) {
          throw new Error(`โหลดข้อมูล RawData ไม่ครบ: ${missingRawFiles.join(", ")} กรุณาลองโหลดใหม่ เพื่อให้จำนวนเคสและคะแนนตรงกับต้นทาง`);
        }
        if (!availableRawResponses.length) {
          evaluationCases = await loadEvaluationCases();
          if (evaluationCases.length) {
            return buildResult(evaluationCases, 0);
          }
          throw new Error(`เนเธกเนเธเธเนเธเธฅเน RawData เนเธเนเธเธฅเน€เธ”เธญเธฃเน public: ${RAW_DATA_FILE_NAMES.join(", ")}`);
        }

        const rawSources = await Promise.all(
          availableRawResponses.map(async ({ fileName, response }) => {
            const rawBuffer = await response.arrayBuffer();
            const rawWorkbook = readWorkbookWithSerialDates(rawBuffer);
            const rawSheet =
              rawWorkbook.Sheets["Raw_Data"] || rawWorkbook.Sheets[rawWorkbook.SheetNames[0]];

            const rawRows = XLSX.utils.sheet_to_json<any[]>(rawSheet, {
              header: 1,
              defval: null,
              raw: true,
            });

            const rawHeaderIndex = (() => {
              for (let i = 0; i < rawRows.length; i++) {
                const row = (rawRows[i] || []) as any[];
                const normalized = row.map((v) => normalizeText(v));
                if (normalized.includes("agent name") && normalized.includes("case id")) return i;
              }
              return -1;
            })();

            if (rawHeaderIndex === -1) {
              throw new Error(`เนเธกเนเธเธเนเธ–เธง Header เนเธเนเธเธฅเน ${fileName}`);
            }

            const headerRow = (rawRows[rawHeaderIndex] || []) as any[];
            const rawHelper = buildHeaderHelpers(headerRow);
            const auditDateColumnIndex = headerRow.findIndex(
              (header) => normalizeText(header) === "audit date"
            );

            return {
              fileName,
              rawRows,
              rawHeaderIndex,
              headerRow,
              rawDataRows: rawRows.slice(rawHeaderIndex + 1),
              rawHelper,
              auditDateColumnIndex,
            };
          })
        );

        const rawDataEntries = rawSources.flatMap((source) =>
          source.rawDataRows.map((row, rowOffset) => ({ row, rowOffset, source }))
        );

        const rawCaseMonthKeyMap = new Map<string, string>();
        rawDataEntries.forEach(({ row, source }) => {
          const rawHelper = source.rawHelper;
          const rawCaseId = String(rawHelper.getValue(row, "Case ID") ?? "").trim();
          if (!rawCaseId) return;
          const caseDateRaw = getFirstAvailableHeaderValue(rawHelper, row, ["Case Date", "Audit Date"], "");
          const monthDate = getReportingMonthDate(
            rawHelper.getValue(row, "Month Start"),
            rawHelper.getValue(row, "Month Label"),
            excelDateToJSDate(caseDateRaw)
          );
          const monthKey = getMonthKey(monthDate);
          rawCaseMonthKeyMap.set(rawCaseId, monthKey);
        });

        let appealRows: any[][] = [];
        if (appealResponse) {
          const appealBuffer = await appealResponse.arrayBuffer();
          const appealWorkbook = readWorkbookWithSerialDates(appealBuffer);
          const appealSheet =
            appealWorkbook.Sheets["Appeal_Data"] || appealWorkbook.Sheets[appealWorkbook.SheetNames[0]];

          appealRows = XLSX.utils.sheet_to_json<any[]>(appealSheet, {
            header: 1,
            defval: null,
            raw: true,
          });
        }

        const appealHeaderIndex = (() => {
          for (let i = 0; i < appealRows.length; i++) {
            const row = (appealRows[i] || []) as any[];
            const normalized = row.map((v) => normalizeText(v));
            if (normalized.includes("case id")) return i;
          }
          return -1;
        })();

        if (appealRows.length && appealHeaderIndex === -1) {
          throw new Error(`เนเธกเนเธเธเนเธ–เธง Header เนเธเนเธเธฅเน ${matchedUrl.replace("/", "")}`);
        }

        const appealHeaderRow = (appealRows[appealHeaderIndex] || []) as any[];
        const appealDataRows = appealRows.slice(appealHeaderIndex + 1);
        const appealHelper = buildHeaderHelpers(appealHeaderRow);

        const appealMap = new Map<string, AppealMergeItem>();
        const appealHistoryCaseIds = new Set<string>();
        const appealRowsByCaseId = new Map<string, any[][]>();
        appealDataRows.forEach((row) => {
          const rowCaseIds = splitAppealCaseIds(appealHelper.getValue(row, "Case ID"));
          rowCaseIds.forEach((caseId) => {
            appealHistoryCaseIds.add(caseId);
            const normalizedCaseId = normalizeAppealCaseId(caseId);
            const existing = appealRowsByCaseId.get(normalizedCaseId) || [];
            existing.push(row);
            appealRowsByCaseId.set(normalizedCaseId, existing);
          });
        });

        getLatestAppealRows(appealDataRows, appealHelper).forEach((row) => {
          const caseId = String(appealHelper.getValue(row, "Case ID") ?? "").trim();
          if (!caseId) return;

          const legacyAppealRowsForCase = appealRowsByCaseId.get(normalizeAppealCaseId(caseId)) || [row];
          const revisedTopics: Topic[] = [];
          const reviewedTopics: Topic[] = [];
          const displayRevisedTopicCodes: string[] = [];
          const appealAuditRaw = appealHelper.getValue(row, "Audit Date");
          const topicMaster = getTopicMasterByMonth(
            rawCaseMonthKeyMap.get(caseId) || getMonthKey(excelDateToJSDate(appealAuditRaw))
          );

          topicMaster.forEach((topic) => {
            const topicDecision = getAppealTopicDecision({ decision: appealHelper.getValue(row, `${topic.code} Decision`) });
            const rejectReasonRaw = appealHelper.getValue(row, `${topic.code} Reject Reason`);
            const originalScoreRaw = appealHelper.getValue(row, `${topic.code} Score`);
            const revisedScoreRaw = appealHelper.getValue(row, `${topic.code} Revised Score`);
            const originalCommentRaw = appealHelper.getValue(row, `${topic.code} Comment`);
            const revisedCommentRaw = appealHelper.getValue(row, `${topic.code} Revised Comment`);
            // legacy-appeal-reason-fallback-v1
            const appealReasonRaw = (() => {
              const rowsToCheck = [
                row,
                ...legacyAppealRowsForCase
                  .filter((candidateRow) => candidateRow !== row)
                  .slice()
                  .reverse(),
              ];
              const topicSpecificHeaders = [
                `${topic.code} Appeal Reason`,
                `${topic.code} Reason for Appeal`,
                `${topic.code} AppealReason`,
              ];
              const genericReasonHeaders = [
                "Appeal Reason",
                "Reason for Appeal",
                "Appeal Request Reason",
                "Agent Appeal Reason",
                "Appeal Comment",
              ];
              const appealTopicHeaders = [
                "Appealed Topic",
                "Appeal Topic",
                "Appealed Topics",
                "Appeal Topics",
                "Appeal Topic(s)",
                "Topic Code",
              ];

              const getLastNonEmptyHeaderValue = (candidateRow: any[], header: string) => {
                let found: any = "";
                for (let occurrence = 0; occurrence < 50; occurrence += 1) {
                  const value = appealHelper.getValue(candidateRow, header, occurrence);
                  if (value === null || value === undefined) break;
                  if (String(value).trim() !== "") found = value;
                }
                return found;
              };

              for (const candidateRow of rowsToCheck) {
                for (const header of topicSpecificHeaders) {
                  const value = getLastNonEmptyHeaderValue(candidateRow, header);
                  if (String(value ?? "").trim()) return value;
                }

                let appealedTopicRaw: any = "";
                for (const header of appealTopicHeaders) {
                  appealedTopicRaw = getLastNonEmptyHeaderValue(candidateRow, header);
                  if (String(appealedTopicRaw ?? "").trim()) break;
                }

                const appealedTopicText = normalizeText(appealedTopicRaw);
                const topicMatches = Boolean(appealedTopicText) && (
                  appealedTopicText.includes(normalizeText(topic.code)) ||
                  appealedTopicText.includes(normalizeText(topic.label))
                );
                const candidateChanged = hasRealTopicChange(
                  appealHelper.getValue(candidateRow, `${topic.code} Score`),
                  appealHelper.getValue(candidateRow, `${topic.code} Revised Score`),
                  appealHelper.getValue(candidateRow, `${topic.code} Comment`),
                  appealHelper.getValue(candidateRow, `${topic.code} Revised Comment`)
                );

                if (!topicMatches && !candidateChanged) continue;

                for (const header of genericReasonHeaders) {
                  const value = getLastNonEmptyHeaderValue(candidateRow, header);
                  if (String(value ?? "").trim()) return value;
                }
              }

              return "";
            })();

            const hasRevisedScore =
              revisedScoreRaw !== null &&
              revisedScoreRaw !== "" &&
              !Number.isNaN(Number(revisedScoreRaw));

            const hasRevisedComment =
              revisedCommentRaw !== null && String(revisedCommentRaw).trim() !== "";

            const hasAppealReason =
              Boolean(String(appealReasonRaw ?? "").trim()) && !isNoAppealReason(appealReasonRaw);

            if (hasAppealReason) {
              const reviewedScore = hasRevisedScore
                ? Number(revisedScoreRaw)
                : Number(originalScoreRaw ?? 0);
              const reviewedComment = topicDecision === "Rejected" ? String(rejectReasonRaw || "").trim() : hasRevisedComment
                ? String(revisedCommentRaw).trim()
                : String(originalCommentRaw ?? "").trim();
              reviewedTopics.push({
                ...(topicDecision ? { decision: topicDecision } : {}),
                code: topic.code,
                label: topic.label,
                score: Number.isFinite(reviewedScore) ? reviewedScore : 0,
                max: topic.max,
                pct: topic.max > 0 && Number.isFinite(reviewedScore)
                  ? Math.round((reviewedScore / topic.max) * 100)
                  : 0,
                comment: reviewedComment,
                appealReason: String(appealReasonRaw ?? "").trim(),
              });
            }

            if (topicDecision === "Rejected" || (!hasRevisedScore && !hasRevisedComment)) return;

            const score = hasRevisedScore ? Number(revisedScoreRaw) : Number(originalScoreRaw ?? 0);
            const comment = hasRevisedComment
              ? String(revisedCommentRaw).trim()
              : String(originalCommentRaw ?? "").trim();

            revisedTopics.push({
              code: topic.code,
              label: topic.label,
              score,
              max: topic.max,
              pct: topic.max > 0 ? Math.round((score / topic.max) * 100) : 0,
              comment,
              appealReason: String(appealReasonRaw ?? "").trim(),
            });

            const appealedThisTopic = hasAppealReason;
            const changedThisTopic = hasRealTopicChange(
              originalScoreRaw,
              revisedScoreRaw,
              originalCommentRaw,
              revisedCommentRaw
            );

            if (appealedThisTopic && changedThisTopic) {
              displayRevisedTopicCodes.push(topic.code);
            }
          });

          const explicitFinalScore = appealHelper.getLastValue(row, "Final Score");
          const explicitOriginalFinalScore = appealHelper.getValue(row, "Final Score", 0);

          const finalScore =
            explicitFinalScore !== null &&
            explicitFinalScore !== "" &&
            !Number.isNaN(Number(explicitFinalScore))
              ? Number(explicitFinalScore)
              : undefined;

          const previousScore =
            explicitOriginalFinalScore !== null &&
            explicitOriginalFinalScore !== "" &&
            !Number.isNaN(Number(explicitOriginalFinalScore))
              ? Number(explicitOriginalFinalScore)
              : undefined;

          // legacy-appeal-reason-fallback-v2
          if (!revisedTopics.length && !reviewedTopics.length && finalScore === undefined) return;

          appealMap.set(caseId, {
            caseId,
            finalScore,
            previousScore,
            reviewStatus: displayRevisedTopicCodes.length ? "Revised" : "Original",
            revisedTopics,
            reviewedTopics,
            displayRevisedTopicCodes,
            submittedAt: formatCaseDetailDateTime(getFirstAvailableHeaderValue(appealHelper, row, [
      "Appeal Submit Date & Time",
      "Appeal Submit",
      "Appeal Submit Date",
      "Appeal Submitted At",
      "Submitted At",
      "Appeal Submitted Date & Time",
      "Appeal Submitted Date",
      "Submitted Date & Time",
      "Submitted Date",
      "Submission Date & Time",
      "Submission Date",
      "Submit Date & Time",
      "Submit Date",
      "Appeal Created Date & Time",
      "Appeal Created Date",
      "Created Date & Time",
      "Created Date",
      "Created",
      "File Created Date",
            ], "")),
            reviewedAt: formatCaseDetailDateTime(getFirstAvailableHeaderValue(appealHelper, row, [
      "Appeal Result Date & Time",
      "Appeal Result",
      "Appeal Result Date",
      "Result Date & Time",
      "Result Date",
      "Appeal Reviewed At",
      "Reviewed At",
      "Review Date & Time",
      "Review Date",
      "Appeal Closed Date & Time",
      "Appeal Closed Date",
      "Closed Date & Time",
      "Closed Date",
      "Created Date & Time",
      "Created Date",
      "Created",
      "File Created Date",
            ], "")),
            submittedBy: (() => {
              const direct = String(getFirstAvailableHeaderValue(appealHelper, row, [
                "Appeal Submitted By",
                "Submitted By",
                "Admin Name",
                "Admin",
              ], "") ?? "").trim();
              if (direct) return direct;
              const channel = String(getFirstAvailableHeaderValue(appealHelper, row, ["Appeal Channel"], "") ?? "").trim();
              const match = channel.match(/(?:E-?Mail|Email)\s*:\s*(.+)$/i);
              return match?.[1]?.trim() || "";
            })(),
            // legacy-appeal-qa-fallback-v1
            reviewedBy: (() => {
              const reviewer = String(getFirstAvailableHeaderValue(appealHelper, row, [
                "Appeal Reviewed By",
                "Reviewed By",
                "QA Name",
                "QA Reviewer",
                "QA",
                "Reviewer Name",
              ], "") ?? "").trim();
              return reviewer;
            })(),
            reviewSummary: String(getFirstAvailableHeaderValue(appealHelper, row, [
              "Appeal Review Summary",
              "Review Summary",
            ], "") ?? "").trim(),
            status: (() => {
              const rawStatus = String(getFirstAvailableHeaderValue(appealHelper, row, [
                "Appeal Decision",
                "Comment Status",
                "QA Scheme",
                "Status",
              ], "") ?? "").trim().toLowerCase();
              return rawStatus === "partially approved" ? "Partially Approved" : rawStatus === "rejected" || rawStatus === "reject" ? "Rejected" : "Approved";
            })(),
            source: "excel",
          });
        });

        let appealOutcomeMap = new Map<string, AppealOutcomeItem>();
        let appealTimelineMap = new Map<string, AppealTimelineItem>();
        let appealScoreRequests: ReturnType<typeof buildAppealRequests> | null = null;

        try {
          const reviewedLogs = displayRecovery ? (displayRecovery.cachedAppealEvents || []) : await fetchAppealEvents(
            [
              "appeal_request_submitted",
              "appeal_request_reviewed",
              "appeal_request_reset",
              "appeal_additional_round_opened",
              "appeal_additional_round_cancelled",
              "appeal_additional_round_expired",
              "appeal_additional_evidence_submitted",
              "appeal_additional_access_requested", "appeal_additional_access_decided",
              "appeal_submission_edit_started", "appeal_submission_draft_saved", "appeal_submission_resubmitted",
            ],
            { limit: 2000 }
          ) as UsageLogEvent[];

          appealScoreRequests = buildAppealRequests(reviewedLogs);
          buildAppealHistoryCaseIds(reviewedLogs).forEach((caseId) => appealHistoryCaseIds.add(caseId));
          appealTimelineMap = buildAppealTimelineMap(reviewedLogs);

          const firebaseApprovedMap = buildApprovedAppealMergeMap(
            reviewedLogs,
            rawCaseMonthKeyMap
          );

          firebaseApprovedMap.forEach((item, caseId) => {
            // Existing Appeal ROWDATA remains the official source when the same
            // Case ID already exists there. Otherwise the reviewed Firebase result
            // is allowed to revise the original RawData / stored evaluation case.
            if (!appealMap.has(caseId)) {
              appealMap.set(caseId, item);
            }
          });

          appealOutcomeMap = buildAppealOutcomeMap(
            reviewedLogs,
            rawCaseMonthKeyMap
          );
        } catch (error) {
          console.warn("Appeal review result merge skipped", error);
        }

        const mapped: CaseItem[] = rawDataEntries
          .filter(
            ({ row, source }) =>
              row && source.rawHelper.getValue(row, "Agent Name") && source.rawHelper.getValue(row, "Case ID")
          )
          .map(({ row, rowOffset, source }, index) => {
            const rawHelper = source.rawHelper;
            const caseId = String(rawHelper.getValue(row, "Case ID")).trim();
            const mergedAppeal = appealMap.get(caseId);

            const caseDateRaw = getFirstAvailableHeaderValue(rawHelper, row, ["Case Date", "Audit Date"], "");
            const auditRaw = getFirstAvailableHeaderValue(rawHelper, row, ["Audit Date", "Audit Timestamp", "Timestamp"], caseDateRaw);
            const timestampRaw =
              getFirstAvailableHeaderValue(rawHelper, row, ["Audit Timestamp", "Timestamp", "Audit Date"], auditRaw);
            const auditDateObj = excelDateToJSDate(caseDateRaw);
            const monthDate = getReportingMonthDate(
              rawHelper.getValue(row, "Month Start"),
              rawHelper.getValue(row, "Month Label"),
              auditDateObj
            );
            const monthKey = getMonthKey(monthDate);
            const topicMaster = getTopicMasterByMonth(monthKey);

            const topics: Topic[] = topicMaster.map((topic) => {
              const scoreVal = Number(rawHelper.getValue(row, `${topic.code} Score`) || 0);
              const score = Number.isFinite(scoreVal) ? scoreVal : 0;
              const commentVal = rawHelper.getValue(row, `${topic.code} Comment`);

              return {
                code: topic.code,
                label: topic.label,
                score,
                max: topic.max,
                pct: topic.max > 0 ? Math.round((score / topic.max) * 100) : 0,
                comment: commentVal ? String(commentVal).trim() : "",
                issueTags: normalizeCaseIssueTags(rawHelper.getValue(row, `${topic.code} Tags`)),
              };
            });

            const explicitRawFinalScore = rawHelper.getLastValue(row, "Final Score");
            const baseFinalScore =
              explicitRawFinalScore !== null &&
              explicitRawFinalScore !== "" &&
              !Number.isNaN(Number(explicitRawFinalScore))
                ? Number(explicitRawFinalScore)
                : topics.reduce((sum, topic) => sum + topic.score, 0);

            const finalScoreVal =
              mergedAppeal?.finalScore ??
              (mergedAppeal?.revisedTopics?.length
                ? calcMergedFinalScore(topics, mergedAppeal.revisedTopics)
                : baseFinalScore);

            const previousScoreVal = mergedAppeal?.previousScore ?? baseFinalScore;

            const inquiry =
              getFirstAvailableHeaderValue(rawHelper, row, [
                "Customer Inquiry",
                "Inquiry TH",
                "Inquiry",
                "เธซเธฑเธงเธเนเธญเธ—เธตเนเธฅเธนเธเธเนเธฒเธ•เธดเธ”เธ•เนเธญ",
                "เธซเธฑเธงเธเนเธญเน€เธเธช",
              ]) ?? "-";

            const weekLabel = getFirstAvailableHeaderValue(rawHelper, row, [
              "Week Label",
              "Week",
              "Week label",
            ], "-");

            const caseUrl = getFirstAvailableHeaderValue(rawHelper, row, [
              "Case URL",
              "Case Url",
              "URL",
            ], "");

            const rawDataSourceName = String(
              getFirstAvailableHeaderValue(rawHelper, row, [
                "RawData File",
                "Raw Data File",
                "RawData Source",
                "Raw Data Source",
                "Source File",
                "Source Filename",
                "File Name",
              ], source.fileName)
            ).trim() || source.fileName;

            const waitingTime = formatTimeOnly(
              getFirstAvailableHeaderValue(rawHelper, row, ["Waiting Time", "WaitingTime"], "")
            );

            const serviceTime = formatTimeOnly(
              getFirstAvailableHeaderValue(rawHelper, row, ["Service Time", "ServiceTime"], "")
            );

            const rawCaseDescription = getFirstAvailableHeaderValue(rawHelper, row, [
              "Case Description / \u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u0E40\u0E04\u0E2A \u0E04\u0E33\u0E2D\u0E18\u0E34\u0E1A\u0E32\u0E22\u0E40\u0E04\u0E2A",
              "\u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u0E40\u0E04\u0E2A \u0E04\u0E33\u0E2D\u0E18\u0E34\u0E1A\u0E32\u0E22\u0E40\u0E04\u0E2A",
              "Case Description",
              "Case Detail",
              "Case Details",
              "Description",
              "รายละเอียดเคส คำอธิบายเคส",
              "รายละเอียดเคส",
              "คำอธิบายเคส",
            ], "");

            const caseDescription = String(rawCaseDescription || "").trim();
            const processReference = String(
              getFirstAvailableHeaderValue(rawHelper, row, [
                "Process Reference",
                "Process ที่ใช้เทียบ",
              ], "") || ""
            ).trim();

            const rawCaseImageUrl =
              getFirstAvailableHeaderValue(rawHelper, row, [
                "Case Image URL / ภาพประกอบเคส",
                "ภาพประกอบเคส",
                "รูปภาพเคส",
                "รูปเคส",
                "ลิงก์ภาพประกอบเคส",
                "ลิงก์รูปภาพ",
                "ไฟล์แนบ",
                "เอกสารแนบ",
                "แนบรูปภาพ",
                "Case Image URL",
                "Case Image",
                "Image URL",
                "Image Link",
                "Attachment URL",
                "Case Attachment",
                "Attachment",
                "Evidence URL",
                "Evidence",
                "Screenshot",
                "Photo",
                "Picture",
              ], "") ||
              getFuzzyHeaderValue(source.headerRow, row, [
                "case image",
                "image url",
                "image link",
                "attachment",
                "evidence",
                "screenshot",
                "photo",
                "picture",
              ], "");

            const caseImageUrl = normalizeAssetUrl(rawCaseImageUrl);

            const casePdfOriginalUrl = normalizeAssetUrl(
              getFirstAvailableHeaderValue(rawHelper, row, [
                "Case PDF Original URL",
                "Case PDF Original",
                "PDF Original URL",
                "Original PDF URL",
              ], caseId ? `/case-pdfs/${caseId}-original.pdf` : "")
            );

            const casePdfRevisedUrl = normalizeAssetUrl(
              getFirstAvailableHeaderValue(rawHelper, row, [
                "Case PDF Revised URL",
                "Case PDF Revised",
                "PDF Revised URL",
                "Revised PDF URL",
              ], caseId ? `/case-pdfs/${caseId}-revised.pdf` : "")
            );

            const casePdfUrl = normalizeAssetUrl(
              getFirstAvailableHeaderValue(rawHelper, row, [
                "Case PDF URL",
                "Case PDF",
                "PDF URL",
              ], caseId ? `/case-pdfs/${caseId}.pdf` : "")
            );

            const reviewStatus: ReviewStatus = mergedAppeal ? "Revised" : "Original";

            const auditDateDisplay = formatAuditDateForDisplay(auditRaw);
            const caseDateDisplay = formatAuditDateForDisplay(caseDateRaw);

            const agent = toTitleCaseName(String(rawHelper.getValue(row, "Agent Name")).trim());
            const evaluatorName = String(
              getFirstAvailableHeaderValue(rawHelper, row, [
                "Evaluator Name",
                "Evaluator",
                "QA Name",
                "QA Evaluator",
                "Auditor Name",
                "Auditor",
                "Admin Name",
                "Admin",
              ], "")
            ).trim();
            const evaluationKey = buildEvaluationKeyFromRow(
              rawHelper,
              row,
              caseId,
              agent,
              auditRaw,
              finalScoreVal,
              topics
            );

            return {
              key: evaluationKey,
              evaluationKey,
              isTestCase: isTestCaseEvaluation({ "Test Case": rawHelper.getValue(row, "Test Case") }),
              criticalError: /^(1|true|yes|y|ใช่)$/i.test(String(getFirstAvailableHeaderValue(rawHelper, row, ["Critical Flag", "Critical Error"], "")).trim()),
              agent,
              sourceAgentName: canonicalizeAgentName(String(rawHelper.getValue(row, "Agent Name") || "")),
              seniorName: String(getFirstAvailableHeaderValue(rawHelper, row, ["Senior", "Team Lead", "Team Leader"], "")),
              supervisorName: String(getFirstAvailableHeaderValue(rawHelper, row, ["Supervisor", "Sup"], "")),
              teamName: String(getFirstAvailableHeaderValue(rawHelper, row, ["Team", "Team Name"], "")),
              signatureComment: String(getFirstAvailableHeaderValue(rawHelper, row, ["Final Comment", "Comment", "QA Comment", "Case Description"], "")),
              evaluatorName,
              caseDate: caseDateDisplay,
              evaluationAuditDate: formatAuditTimestamp(timestampRaw || auditRaw),
              auditDate: caseDateDisplay,
              auditDateObj,
              auditTimestamp: formatAuditTimestamp(timestampRaw),
              monthKey,
              monthLabel: getReportingMonthLabel(rawHelper.getValue(row, "Month Label"), monthDate),
              // weekly-case-date-v29
              weekLabel: getWeekLabelFromAuditDate(auditDateObj),
              caseId,
              rawDataSourceName,
              rawDataFileName: source.fileName,
              caseUrl: caseUrl ? String(caseUrl).trim() : "",
              waitingTime,
              serviceTime,
              inquiryTh: inquiry ? String(inquiry).trim() : "-",
              inquiryEn: inquiry ? String(inquiry).trim() : "-",
              caseDescription: String(caseDescription || "").trim(),
              processReference,
              caseImageUrl: caseImageUrl ? String(caseImageUrl).trim() : "",
              casePdfUrl,
              casePdfOriginalUrl,
              casePdfRevisedUrl,
              finalScore: finalScoreVal,
              previousScore: previousScoreVal,
              grade: scoreToGrade(finalScoreVal, monthKey),
              reviewStatus,
              topics,
              revisedTopics: mergedAppeal?.revisedTopics?.length ? mergedAppeal.revisedTopics : null,
              displayRevisedTopicCodes: mergedAppeal?.displayRevisedTopicCodes || [],
            };
          });

        evaluationCases = await loadEvaluationCases();
        const canonicalCases = mergeRawAndStoredEvaluationCases(mapped, evaluationCases);
        const mergedCases = applyAppealMapsToCaseItems(
          canonicalCases, appealMap, appealOutcomeMap, appealHistoryCaseIds, appealTimelineMap
        );
        const requestsByCase = new Map<string, { expiresAt: string; submitted: boolean }>();
        (appealScoreRequests || []).forEach(request => {
          if (request.status === "Reset" || !request.additionalRound) return;
          const round = request.additionalRound;
          splitAppealCaseIds(request.caseId).forEach(caseId => requestsByCase.set(caseId, {
            expiresAt: round.expiresAt || appealAdditionalDeadline(round.openedAt),
            submitted: Boolean(round.submitted),
          }));
        });
        const casesWithAdditionalAppeal = withAppealScoreState(mergedCases, appealScoreRequests).map(item => ({
          ...item,
          appealAdditionalActive: requestsByCase.get(normalizeAppealCaseId(item.caseId)) || null,
        }));
        return buildResult(casesWithAdditionalAppeal, appealMap.size);
}

export default function DashboardMockup({
  currentUser,
  caseAgentDirectory = [],
  dashboardSubTab,
  recoveryOnly = false,
  caseDetailWorkspaceMode = false,
  externalSelectedAgent,
  externalSelectedMonthKey,
  externalSelectedWeek,
  externalSelectedYear,
  externalSelectedCaseId,
  externalSelectedCaseAgent,
  caseFilterResetKey = 0,
  roleScopedAgentNames,
  canViewAgentsInOverview = false,
  canDownloadCaseAudio = false,
  canViewAnalytics = false,
  reportCenter = false,
  dataRefreshKey,
  onRefreshData,
  dataCheckedAt = 0,
  analyticsContent,
  reportGeneratorContent,
  onEffectiveCasesChange,
  onSelectedAgentChange,
  onSelectedMonthKeyChange,
  onSelectedWeekChange,
  onOpenCaseDetail,
  onOpenEvaluationEdit,
  onCloseCaseDetail,
  onOpenAppealCase,
  onGeneratePdf,
  onShareCaseDetail,
}: {
  currentUser: any;
  caseAgentDirectory?: CaseAgentDirectoryEntry[];
  dashboardSubTab: "overview" | "case-detail";
  recoveryOnly?: boolean;
  caseDetailWorkspaceMode?: boolean;
  externalSelectedAgent?: string;
  externalSelectedMonthKey?: string;
  externalSelectedWeek?: string;
  externalSelectedYear?: string;
  externalSelectedCaseId?: string;
  externalSelectedCaseAgent?: string;
  caseFilterResetKey?: number;
  roleScopedAgentNames?: string[];
  canViewAgentsInOverview?: boolean;
  canDownloadCaseAudio?: boolean;
  canViewAnalytics?: boolean;
  reportCenter?: boolean;
  dataRefreshKey?: number;
  onRefreshData?: () => void;
  dataCheckedAt?: number;
  analyticsContent?: React.ReactNode;
  reportGeneratorContent?: React.ReactNode;
  onEffectiveCasesChange?: (cases: any[]) => void;
  onSelectedAgentChange?: (agentName: string) => void;
  onSelectedMonthKeyChange?: (monthKey: string) => void;
  onSelectedWeekChange?: (week: string) => void;
  onOpenCaseDetail?: (caseId?: string, agentName?: string) => void;
  onOpenEvaluationEdit?: (caseId: string, agentName?: string) => void;
  onCloseCaseDetail?: () => void;
  onOpenAppealCase?: (caseId: string, agentName?: string) => void;
  onGeneratePdf?: (caseId: string, agentName?: string, pdfType?: string) => void;
  onShareCaseDetail?: (caseId: string, agentName?: string) => void;
}) {
  const firstDayOfCurrentMonth = new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
  const currentMonthKey = getMonthKey(firstDayOfCurrentMonth);

  const liveEvaluationActivity = useEvaluationActivity();
  const [centralRecoveryActivity, setCentralRecoveryActivity] = useState<EvaluationActivity[] | null>(null);
  const [readOnlyRecoveryState, setReadOnlyRecovery] = useState(recoveryOnly);
  const readOnlyRecovery = recoveryOnly || readOnlyRecoveryState;
  // This projection is for Dashboard display only. The original live state
  // and authoritative mutation/export checks remain unchanged.
  const evaluationActivity = useMemo(() => readOnlyRecovery
    ? centralRecoveryActivity
      ? { ...liveEvaluationActivity, ready: true, error: false, records:centralRecoveryActivity, now:Date.now() }
      : { ...liveEvaluationActivity, ready: true, error: false }
    : liveEvaluationActivity, [liveEvaluationActivity, readOnlyRecovery, centralRecoveryActivity]);
  const [reportGeneratorOpen, setReportGeneratorOpen] = useState(false);
  const dashboardAccountScope = [
    String(currentUser?.username || "").trim().toLowerCase(),
    String(currentUser?.role || "").trim().toLowerCase(),
    String(currentUser?.teamName || currentUser?.team || "").trim().toLowerCase(),
  ].join("|");
  // Personal recovery has no verified team/role overrides. Match stable target
  // usernames only, never infer an entitlement from a name or browser role.
  const ownRecoveryResult = <T extends {cases: CaseItem[];noCaseEvaluations: StoredEvaluation[];appealMergeCount:number}>(result:T):T => {
    if (!currentUser?.personalRecovery) return result;
    const username = String(currentUser.username || "").trim().toLowerCase();
    const owns = (item:{targetUsername?:string}) => Boolean(username) && String(item.targetUsername || "").trim().toLowerCase() === username;
    const cases = result.cases.filter(owns);
    return {...result,cases,noCaseEvaluations:result.noCaseEvaluations.filter(owns),appealMergeCount:cases.filter(item=>item.hasAppealHistory).length};
  };
  const [initialDashboardCache] = useState<DashboardWorkbookCacheV155 | null>(() => {
    if (dashboardWorkbookCacheV155?.accountScope === dashboardAccountScope) return ownRecoveryResult(dashboardWorkbookCacheV155);
    if (!String(currentUser?.username || "").trim()) return null;
    const saved = readDashboardRecoverySnapshot<CaseItem, StoredEvaluation>(dashboardAccountScope);
    if (!saved) return null;
    // JSON restores timestamps as strings. The case date filters require Date objects.
    return ownRecoveryResult({
      accountScope: dashboardAccountScope,
      cacheKey: String(dataRefreshKey ?? "default"),
      cachedAt: saved.cachedAt,
      cases: saved.cases.map((item) => ({
        ...item,
        auditDateObj: item.auditDateObj ? new Date(String(item.auditDateObj)) : null,
      })),
      noCaseEvaluations: saved.noCaseEvaluations,
      appealMergeCount: saved.appealMergeCount,
    });
  });
  const initialDashboardCacheKey = useRef(String(dataRefreshKey ?? "default"));
  const [sourceCases, setAllCases] = useState<CaseItem[]>(() => initialDashboardCache?.cases || []);
  const allCases = useMemo(() => withEvaluationActivity(sourceCases, evaluationActivity), [sourceCases, evaluationActivity]);
  const markCaseAppealSubmitted = (caseId: string, agentName?: string, monthKey?: string) => {
    const submittedIds = new Set(splitAppealCaseIds(caseId));
    setAllCases((cases) => {
      const owner = agentName || cases.find(item =>
        splitAppealCaseIds(item.caseId).some(id => submittedIds.has(id)))?.agent;
      const submittedMonth = monthKey || cases.find(item => isSameCanonicalAgent(item.agent, owner) &&
        splitAppealCaseIds(item.caseId).some(id => submittedIds.has(id)))?.monthKey;
      const inSubmittedMonth = (item: CaseItem) => isSameCanonicalAgent(item.agent, owner) && item.monthKey === submittedMonth;
      const previousCount = Math.max(0, ...cases.filter(inSubmittedMonth)
        .map(item => item.pendingAppealCaseCount || 0));
      return cases.map(item => inSubmittedMonth(item) ? {
        ...item,
        appealScoreMonthKey: submittedMonth,
        pendingAppealCaseCount: previousCount + submittedIds.size,
        hasAppealHistory: item.hasAppealHistory || splitAppealCaseIds(item.caseId).some(id => submittedIds.has(id)),
      } : item);
    });
    dashboardWorkbookCacheV155 = null;
  };
  const [noCaseEvaluations, setNoCaseEvaluations] = useState<StoredEvaluation[]>(() => initialDashboardCache?.noCaseEvaluations || []);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [lastLoadedAt, setLastLoadedAt] = useState(() => initialDashboardCache?.cachedAt || 0);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);
  const [quotaReadWaitMs, setQuotaReadWaitMs] = useState(() => firestoreReadWaitMs());
  const [readDiagnosticsOpen, setReadDiagnosticsOpen] = useState(false);
  const [readDiagnosticsEnabled, setReadDiagnosticsEnabled] = useState(() => isFirestoreReadDiagnosticsEnabled());
  const [readDiagnostics, setReadDiagnostics] = useState(() => getFirestoreReadDiagnostics());
  useEffect(() => {
    // Local UI clock only. Does not query Firestore or keep hidden tabs alive.
    const refresh = () => {
      setQuotaReadWaitMs(firestoreReadWaitMs());
      if (readDiagnosticsOpen) setReadDiagnostics(getFirestoreReadDiagnostics());
    };
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener("storage", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("storage", refresh); };
  }, [readDiagnosticsOpen]);
  const loadRetriesRef = useRef({ key: dataRefreshKey, count: 0 });
  useEffect(() => {
    const deadline = nextAppealScoreDeadline(allCases);
    if (deadline === null) return;
    const timer = window.setTimeout(() => {
      dashboardWorkbookCacheV155 = null;
      setLoadRetryNonce(value => value + 1);
    }, Math.min(2_147_483_647, Math.max(0, deadline - Date.now()) + 25));
    return () => window.clearTimeout(timer);
  }, [allCases]);
  const [selectedAgent, setSelectedAgent] = useState<string>(externalSelectedAgent || "");
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => {
    const requestedMonth = String(externalSelectedMonthKey || "").trim();
    return requestedMonth !== "all" && isQaDashboardSupportedMonthKey(requestedMonth)
      ? requestedMonth
      : currentMonthKey;
  });
  const [selectedYear, setSelectedYear] = useState<string>(() => {
    const externalYear =
      String(externalSelectedYear || "").match(/^\d{4}$/)?.[0] ||
      String(externalSelectedMonthKey || "").match(/^(\d{4})-/)?.[1];
    return externalYear && externalYear >= "2026" ? externalYear : String(TODAY.getFullYear());
  });
  const [selectedWeek, setSelectedWeek] = useState<string>(externalSelectedWeek || "all");
  const [selectedCaseKey, setSelectedCaseKey] = useState<string>("");
  // bulk-case-detail-pdf-v1
  const [bulkCasePdfBusy, setBulkCasePdfBusy] = useState(false);
  const [bulkCasePdfProgress, setBulkCasePdfProgress] = useState("");
  // bulk-case-pdf-role-scopes-v2
  const [bulkCasePdfMode, setBulkCasePdfMode] = useState<"all" | "my" | "">("");
  // bulk-case-pdf-filter-teamname-v3
  const [bulkCasePdfSelectedTeam, setBulkCasePdfSelectedTeam] = useState(() =>
    window.sessionStorage.getItem("qa_analytics_team_v134") || "all"
  );

  useEffect(() => {
    const syncTeam = (event?: Event) => {
      const detailTeam = String((event as CustomEvent)?.detail?.team || "").trim();
      const storedTeam = window.sessionStorage.getItem("qa_analytics_team_v134") || "all";
      setBulkCasePdfSelectedTeam(detailTeam || storedTeam);
    };
    window.addEventListener("qa-dashboard-team-filter-change", syncTeam);
    return () => window.removeEventListener("qa-dashboard-team-filter-change", syncTeam);
  }, []);
  // bulk-case-pdf-permission-v1
  const [bulkCasePdfPermissionEnabled, setBulkCasePdfPermissionEnabled] = useState(() =>
    (!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role))
  );

  useEffect(() => {
    let active = true;
    const fallback = !recoveryOnly && (!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role));
    setBulkCasePdfPermissionEnabled(fallback);
    if (recoveryOnly) return;
    const roleKey = String(currentUser?.role || "")
      .trim()
      .toLowerCase()
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ");

    void fetchStoredRolePermissions()
      .then((rows) => {
        if (!active) return;
        const matched = rows.find((row) =>
          String(row.roleName || "")
            .trim()
            .toLowerCase()
            .replace(/[-_]+/g, " ")
            .replace(/\s+/g, " ") === roleKey
        );
        const storedValue = matched?.permissions?.generateAllCasePdf;
        setBulkCasePdfPermissionEnabled(
          typeof storedValue === "boolean" ? storedValue : fallback
        );
      })
      .catch(() => {
        if (active) setBulkCasePdfPermissionEnabled(fallback);
      });

    return () => {
      active = false;
    };
  }, [currentUser?.role]);
  const [caseIdSearch, setCaseIdSearch] = useState<string>("");
  const [evaluationSearchOpen, setEvaluationSearchOpen] = useState(false);
  const [caseRecordFilter, setCaseRecordFilter] = useState<CaseRecordFilter>("all");
  const [caseRecordingFilter, setCaseRecordingFilter] = useState<CaseRecordingFilter>("none");
  const [caseSearchSubmitNonce, setCaseSearchSubmitNonce] = useState(0);
  const [caseSearchFeedback, setCaseSearchFeedback] = useState<"idle" | "found" | "multiple" | "not-found">("idle");
  const caseSearchHandledNonceRef = useRef(0);
  const [caseSearchHistory, setCaseSearchHistory] = useState<string[]>([]);
  const [caseSearchHistoryOpen, setCaseSearchHistoryOpen] = useState(false);
  const [dateFrom, setDateFrom] = useState<string>(formatInputDate(firstDayOfCurrentMonth));
  const [dateTo, setDateTo] = useState<string>(formatInputDate(TODAY));
  const [currentPeriodNotice, setCurrentPeriodNotice] = useState("");
  const [appealMergeCount, setAppealMergeCount] = useState(() => initialDashboardCache?.appealMergeCount || 0);
  const [overviewMode] = useState<"all" | "originalOnly" | "revisedOnly">("all");
  const [selectedTopicCode, setSelectedTopicCode] = useState("");
  const [analyticsTrendMode, setAnalyticsTrendMode] = useState<"weekly" | "monthly" | "yearly">("weekly");

  // data-analytics-dashboard-case-source-v24
  useEffect(() => {
    if (isLoading || loadError) return;
    onEffectiveCasesChange?.(allCases);
  }, [allCases, isLoading, loadError, onEffectiveCasesChange]);

  const [slideOverOpen, setSlideOverOpen] = useState(false);


  function closeCaseDetail() {
    setSlideOverOpen(false);
    setSelectedCaseKey("");
    if (caseDetailWorkspaceMode || externalSelectedCaseId) {
      onCloseCaseDetail?.();
    }
  }

  useEffect(() => {
    if (!caseDetailWorkspaceMode && !externalSelectedCaseId) {
      setSlideOverOpen(false);
    }
  }, [caseDetailWorkspaceMode, externalSelectedCaseId]);

  const songkranTheme = useMemo(() => isSongkranThemeActive(), []);
  const caseSearchHistoryStorageKey = useMemo(() => {
    const identity = String(
      currentUser?.username || currentUser?.email || currentUser?.displayName || currentUser?.name || "guest"
    ).trim().toLowerCase();
    return `${CASE_SEARCH_HISTORY_STORAGE_PREFIX}:${identity || "guest"}`;
  }, [currentUser]);
  const roleScopedAgentList = useMemo(
    () => dedupeAgentNames((roleScopedAgentNames || []).map((name) => toTitleCaseName(String(name || "").trim())).filter(Boolean)),
    [roleScopedAgentNames]
  );

  const overviewCanSelectAgents =
    dashboardSubTab === "overview" &&
    canViewAgentsInOverview;
  const overviewSelfOnly =
    dashboardSubTab === "overview" &&
    !overviewCanSelectAgents;
  const overviewResolvedAgent = useMemo(() => {
    const candidates = [
      currentUser?.agentName,
      currentUser?.displayName,
      currentUser?.username,
    ]
      .map((value) => toTitleCaseName(String(value || "").trim()))
      .filter(Boolean);
    const matchedCase = allCases.find((item) =>
      candidates.some((candidate) => isSameAgent(item.agent, candidate))
    );
    return matchedCase?.agent || candidates[0] || "";
  }, [allCases, currentUser?.agentName, currentUser?.displayName, currentUser?.username]);
  const overviewAgentScopeList = useMemo(
    () =>
      overviewSelfOnly && overviewResolvedAgent
        ? [overviewResolvedAgent]
        : roleScopedAgentList,
    [overviewResolvedAgent, overviewSelfOnly, roleScopedAgentList]
  );

  useEffect(() => {
    if (dashboardSubTab !== "overview") return;
    if (overviewSelfOnly && overviewResolvedAgent) {
      setSelectedAgent(overviewResolvedAgent);
      onSelectedAgentChange?.(overviewResolvedAgent);
    }
  }, [
    dashboardSubTab,
    onSelectedAgentChange,
    overviewResolvedAgent,
    overviewSelfOnly,
  ]);

  const effectiveMonthKeyForAgentVisibility = useMemo(() => {
    if (selectedMonthKey && selectedMonthKey !== "all") return selectedMonthKey;
    return getEffectiveMonthKeyFromDateRange(dateFrom, dateTo);
  }, [selectedMonthKey, dateFrom, dateTo]);

  useEffect(() => {
    if (overviewSelfOnly || typeof externalSelectedAgent !== "string") return;

    const requestedAgent = String(externalSelectedAgent || "").trim();
    const resolvedAgent = requestedAgent
      ? allCases.find((item) => isSameCanonicalAgent(item.agent, requestedAgent))?.agent || requestedAgent
      : "";

    if (resolvedAgent !== selectedAgent) {
      setSelectedAgent(resolvedAgent);
      // agent-keeps-period-v32
      // Agent Performance and Case Records can be backed by differently-normalized
      // names. Resolve the clicked Analytics name to the canonical Case Records name
      // before filtering so the list never falls to 0 until a browser refresh.
      setCaseIdSearch("");
      setSelectedCaseKey("");
      setSlideOverOpen(false);
    }
  }, [
    externalSelectedAgent,
    selectedAgent,
    overviewAgentScopeList.length,
    allCases,
  ]);

  useEffect(() => {
    const requestedExternalMonth = String(externalSelectedMonthKey || "").trim();
    const safeExternalMonth =
      requestedExternalMonth === "all" || isQaDashboardSupportedMonthKey(requestedExternalMonth)
        ? requestedExternalMonth
        : "";
    if (
      safeExternalMonth &&
      safeExternalMonth !== selectedMonthKey
    ) {
      setSelectedMonthKey(safeExternalMonth);
    }
    const requestedExternalYear =
      String(externalSelectedYear || "").match(/^\d{4}$/)?.[0] ||
      String(externalSelectedMonthKey || "").match(/^(\d{4})-/)?.[1];
    const externalYear =
      requestedExternalYear && requestedExternalYear >= "2026"
        ? requestedExternalYear
        : "";

    // The embedded Yearly view represents the complete selected year. Clear a
    // stale month/date range even when the shared month value was already "all".
    if (
      safeExternalMonth === "all" &&
      externalYear &&
      (dateFrom || dateTo)
    ) {
      setDateFrom("");
      setDateTo("");
    }

    if (externalYear && externalYear !== selectedYear) {
      setSelectedYear(externalYear);
    }
  }, [
    dateFrom,
    dateTo,
    externalSelectedMonthKey,
    externalSelectedYear,
    selectedMonthKey,
    selectedYear,
  ]);

  useEffect(() => {
    if (typeof externalSelectedWeek === "string" && externalSelectedWeek !== selectedWeek) {
      setSelectedWeek(externalSelectedWeek);
    }
  }, [externalSelectedWeek, selectedWeek]);

  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(caseSearchHistoryStorageKey) || "[]");
      const normalized = Array.isArray(stored)
        ? stored
            .map((value) => String(value || "").trim().toUpperCase())
            .filter(Boolean)
            .slice(0, CASE_SEARCH_HISTORY_LIMIT)
        : [];
      setCaseSearchHistory([...new Set(normalized)]);
    } catch {
      setCaseSearchHistory([]);
    }
  }, [caseSearchHistoryStorageKey]);

  const rememberCaseSearch = (rawCaseId: string) => {
    const normalized = String(rawCaseId || "").trim().toUpperCase();
    if (!normalized) return;

    setCaseSearchHistory((current) => {
      const next = [normalized, ...current.filter((value) => value !== normalized)].slice(0, CASE_SEARCH_HISTORY_LIMIT);
      try {
        window.localStorage.setItem(caseSearchHistoryStorageKey, JSON.stringify(next));
      } catch {
        // Keep the in-memory history available when browser storage is blocked.
      }
      return next;
    });
  };

  const runCaseSearch = (rawCaseId = caseIdSearch) => {
    const normalized = String(rawCaseId || "").trim().toUpperCase();
    setCaseIdSearch(normalized);
    setCaseSearchFeedback("idle");
    if (normalized) {
      setCaseRecordFilter("all");
    setCaseRecordingFilter("none");
      setSelectedWeek("all");
      onSelectedWeekChange?.("all");
      setSelectedTopicCode("");
    }
    setSelectedCaseKey("");
    setSlideOverOpen(false);
    setCaseSearchHistoryOpen(false);
    if (normalized) {
      rememberCaseSearch(normalized);
      setCaseSearchSubmitNonce((current) => current + 1);
    }
  };

  // dashboard-case-navigation-v1
  const clearCaseSearch = useCallback(() => {
    setCaseIdSearch("");
    setCaseRecordFilter("all");
    setCaseRecordingFilter("none");
    setSelectedCaseKey("");
    setSlideOverOpen(false);
    setCaseSearchHistoryOpen(false);
    setCaseSearchFeedback("idle");
    setSelectedTopicCode("");
  }, []);

  // A repeated click on the same Agent is still a new navigation action.
  // Clear only case filters; the user's Period, Team and Agent remain selected.
  useEffect(() => {
    clearCaseSearch();
  }, [caseFilterResetKey, clearCaseSearch]);

  useEffect(() => {
    const pendingCaseId = caseIdSearch.trim();
    if (!pendingCaseId || caseSearchFeedback !== "idle") return;

    const timerId = window.setTimeout(() => {
      runCaseSearch(pendingCaseId);
    }, 350);

    return () => window.clearTimeout(timerId);
  }, [caseIdSearch, caseSearchFeedback]);

  const clearCaseSearchHistory = () => {
    setCaseSearchHistory([]);
    try {
      window.localStorage.removeItem(caseSearchHistoryStorageKey);
    } catch {
      // Clearing the visible history should still work when browser storage is blocked.
    }
    setCaseSearchHistoryOpen(false);
  };

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | undefined;
    if (loadRetriesRef.current.key !== dataRefreshKey) loadRetriesRef.current = { key: dataRefreshKey, count: 0 };
    const loadWorkbook = async () => {
      const cacheKey = String(dataRefreshKey ?? "default");
      let cached = dashboardWorkbookCacheV155?.accountScope === dashboardAccountScope
        ? dashboardWorkbookCacheV155 : initialDashboardCache;
      try {
        // Large complete snapshots live only in IndexedDB. Web Storage may
        // still contain a smaller, older copy: check both before reusing it.
        const ownerRecovery = recoveryOnly && currentUser?.draftOnly && !currentUser.personalRecovery && String(currentUser.username||"").trim().toLowerCase()==="songpon" && isQualityAssuranceRole(currentUser.role);
        const persisted = currentUser?.personalRecovery ? await readPersonalDashboardRecovery<CaseItem,StoredEvaluation>(String(currentUser.username||"")) : ownerRecovery ? await readOwnerDashboardRecovery<CaseItem,StoredEvaluation>(String(currentUser.username||"")) : await readDashboardRecoverySnapshotForView<CaseItem,StoredEvaluation>(dashboardAccountScope);
        if (cancelled) return;
        if (persisted && (!cached || (recoveryOnly
          ? persisted.cases.length > cached.cases.length || (persisted.cases.length === cached.cases.length && persisted.cachedAt > cached.cachedAt)
          : persisted.cachedAt > cached.cachedAt || (persisted.cachedAt === cached.cachedAt && persisted.cases.length > cached.cases.length)))) {
          cached = {
            ...persisted, accountScope:dashboardAccountScope, cacheKey:initialDashboardCacheKey.current,
            cases:persisted.cases.map(item=>({...item,
              auditDateObj:item.auditDateObj?new Date(String(item.auditDateObj)):null})),
          };
        }
        if (recoveryOnly) {
          const centralGrant=currentUser?.personalRecovery?currentUser.recoveryGrant:null;
          if(centralGrant){
            try{
              const backup=await fetchQaCentralRecovery(centralGrant);
              const records=decodeQaRecoveryEvaluationRows(backup.evaluations);
              const report=filterQaRecoveryReport(await loadCanonicalReportData({
                cachedEvaluations:records,cachedAppealEvents:backup.appeals as UsageLogEvent[]
              }),centralGrant);
              if(cancelled)return;
              setCentralRecoveryActivity(backup.activity.map(row=>normalizeEvaluationActivity(row,String(row.id||""))).filter((row):row is EvaluationActivity=>Boolean(row)));
              setAllCases(report.cases);setNoCaseEvaluations(report.noCaseEvaluations);setAppealMergeCount(report.appealMergeCount);
              setLastLoadedAt(Date.parse(centralGrant.sourceReadAt));
              setReadOnlyRecovery(true);
              setLoadError("ข้อมูลสำรองกลางล่าสุดตามสิทธิ์ · ดูอย่างเดียว");
              if(report.cases.length&&!report.cases.some(row=>row.monthKey===selectedMonthKey)){
                const latestMonth=report.cases.map(row=>row.monthKey).filter(Boolean).sort().at(-1);
                if(latestMonth){setSelectedMonthKey(latestMonth);setSelectedYear(latestMonth.slice(0,4));onSelectedMonthKeyChange?.(latestMonth);}
              }
              return;
            }catch(error){
              if(cancelled)return;
              // A failed central backup request must not erase an independently
              // scoped local backup. Continue to the personal-only recovery below.
              setCentralRecoveryActivity(null);
            }
          }
          // A normal session reaching this branch has a retained verified role.
          // Keep its mounted snapshot and existing role filters without live reads.
          if (!currentUser?.draftOnly && sourceCases.length) {
            setReadOnlyRecovery(true);
            setLoadError("Firestore จำกัดการอ่านข้อมูลชั่วคราว · แสดงข้อมูลสำรองล่าสุดตามสิทธิ์เดิม");
            setQuotaReadWaitMs(firestoreReadWaitMs());
            return;
          }
          // Independent owner verification is required before owner recovery mounts.
          // Never refresh live case data or promote a stale snapshot to live data.
          const ownUsername=String(currentUser?.username||"").trim().toLowerCase();
          // Legacy browser caches may predate the team-scoped snapshot format.
          // Only records carrying this independently verified stable username are eligible.
          const ownRecords=currentUser?.personalRecovery ? readCachedEvaluationsForDisplay().filter(record=>Boolean(ownUsername)&&String(record.targetUsername||"").trim().toLowerCase()===ownUsername) : [];
          const ownLocal={cases:mapStoredEvaluationsToCaseItems(ownRecords).filter(item=>isQaDashboardSupportedMonthKey(item.monthKey)),noCaseEvaluations:ownRecords.filter(item=>isNoCaseEvaluation(item)&&isQaDashboardSupportedMonthKey(getStoredEvaluationMonthKey(item))),appealMergeCount:0};
          const recovered = ownRecoveryResult(cached || (currentUser?.personalRecovery ? ownLocal : await loadCanonicalReportData({cachedEvaluations: (!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) ? readCachedEvaluationsForDisplay() : []})));
          if(currentUser?.personalRecovery && !recovered.cases.length && ownLocal.cases.length){recovered.cases=ownLocal.cases;recovered.noCaseEvaluations=ownLocal.noCaseEvaluations;}
          if (cancelled) return;
          const cases = recovered.cases.map(item => ({...item, auditDateObj:item.auditDateObj ? new Date(String(item.auditDateObj)) : null}));
          setAllCases(cases);
          setNoCaseEvaluations(recovered.noCaseEvaluations);
          setAppealMergeCount(recovered.appealMergeCount);
          if (cached) setLastLoadedAt(cached.cachedAt);
          setReadOnlyRecovery(true);
          setLoadError(currentUser?.personalRecovery ? (cases.length ? "ข้อมูลสำรองล่าสุดของคุณ · ดูอย่างเดียว" : "ยังไม่มีข้อมูลสำรองที่ยืนยันว่าเป็นของบัญชีนี้ในเครื่อง") : cached ? "Emergency access · ข้อมูลสำรองล่าสุดของบัญชีนี้ (ดูอย่างเดียว)" : "Emergency access · ข้อมูลจากไฟล์อ้างอิงในระบบเท่านั้น ไม่ใช่ข้อมูล Firebase ล่าสุด");
          if (cases.length && !cases.some(item => item.monthKey === selectedMonthKey)) {
            const latestMonth=cases.map(item=>item.monthKey).filter(Boolean).sort().at(-1);
            if(latestMonth){setSelectedMonthKey(latestMonth);setSelectedYear(latestMonth.slice(0,4));onSelectedMonthKeyChange?.(latestMonth);}
          }
          return;
        }
        const hasVisibleSnapshot = sourceCases.length > 0 || Boolean(cached?.cases.length);
        const currentQuotaWaitMs = firestoreReadWaitMs();
        // A refresh event can be emitted by several mounted Dashboard helpers.
        // During the shared quota cooldown, keep the complete mounted snapshot
        // entirely stable instead of toggling loading-dependent filters and
        // case-detail effects on every event (which appears as rapid flashing).
        if (hasVisibleSnapshot && currentQuotaWaitMs > 0) {
          if (cached && (cached.cachedAt > lastLoadedAt ||
            (cached.cachedAt === lastLoadedAt && cached.cases.length > sourceCases.length))) {
            setAllCases(cached.cases);
            setNoCaseEvaluations(cached.noCaseEvaluations);
            setAppealMergeCount(cached.appealMergeCount);
            setLastLoadedAt(cached.cachedAt);
          }
          setIsLoading(false);
          setIsRefreshing(false);
          setLoadError("Firestore จำกัดการอ่านข้อมูลชั่วคราว · หลีกเลี่ยงการกดอัปเดตซ้ำ และตรวจสอบโควตาที่ Firebase Console");
          setReadOnlyRecovery(true);
          setQuotaReadWaitMs(currentQuotaWaitMs);
          return;
        }
        setIsLoading(!hasVisibleSnapshot);
        setIsRefreshing(hasVisibleSnapshot);
        setLoadError("");
        // If any tab has already hit the shared display-read quota, do not
        // treat a fresh local snapshot as live or open another full-history scan.
        // The catch path below restores account-scoped read-only data.
        assertFirestoreReadAllowed();
        const result = cached && cached.accountScope === dashboardAccountScope && cached.cacheKey === cacheKey && cached.cases.length && Date.now() - cached.cachedAt < 5 * 60_000
          ? cached : await loadCanonicalReportData();
        if (cancelled) return;
        const cachedAt = "cachedAt" in result ? result.cachedAt : Date.now();
        dashboardWorkbookCacheV155 = result.cases.length ? { ...result, accountScope: dashboardAccountScope, cacheKey, cachedAt } : null;
        if (result.cases.length && String(currentUser?.username || "").trim()) {
          saveDashboardRecoverySnapshot(dashboardAccountScope, {
            cases: result.cases,
            noCaseEvaluations: result.noCaseEvaluations,
            appealMergeCount: result.appealMergeCount,
            cachedAt,
          });
        }
        setAllCases(result.cases);
        setNoCaseEvaluations(result.noCaseEvaluations);
        setAppealMergeCount(result.appealMergeCount);
        setLastLoadedAt(cachedAt);
        setReadOnlyRecovery(false);
        setQuotaReadWaitMs(firestoreReadWaitMs());
        loadRetriesRef.current.count = 0;
      } catch (error: any) {
        if (cancelled) return;
        noteFirestoreReadError(error);
        console.error("Dashboard refresh failed; keeping the last complete result", error);
        setLoadError(isFirestoreQuotaError(error)
          ? "Firestore จำกัดการอ่านข้อมูลชั่วคราว · หลีกเลี่ยงการกดอัปเดตซ้ำ และตรวจสอบโควตาที่ Firebase Console"
          : "อัปเดตข้อมูลไม่สำเร็จ กรุณาตรวจการเชื่อมต่อแล้วลองอีกครั้ง");
        setReadOnlyRecovery(true);
        setQuotaReadWaitMs(firestoreReadWaitMs());
        // Preserve a complete mounted snapshot first. A fresh tab can recover
        // its own persisted copy, or display official workbooks without reads
        // to Firestore. Legacy unscoped evaluation caches are QA-only.
        if (!sourceCases.length || (cached && (cached.cachedAt > lastLoadedAt ||
          (cached.cachedAt === lastLoadedAt && cached.cases.length > sourceCases.length)))) {
          try {
            const saved = cached || await readDashboardRecoverySnapshotForView<CaseItem,StoredEvaluation>(dashboardAccountScope);
            const recovered = saved || await loadCanonicalReportData({cachedEvaluations:
              (!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) ? readCachedEvaluationsForDisplay() : []});
            if (cancelled) return;
            const cases = recovered.cases.map(item=>({...item,
              auditDateObj:item.auditDateObj?new Date(String(item.auditDateObj)):null}));
            setAllCases(cases);setNoCaseEvaluations(recovered.noCaseEvaluations);setAppealMergeCount(recovered.appealMergeCount);
            if (saved) setLastLoadedAt(saved.cachedAt);
            if (cases.length && !cases.some(item=>item.monthKey===selectedMonthKey)) {
              const latestMonth=cases.map(item=>item.monthKey).filter(Boolean).sort().at(-1);
              if(latestMonth){setSelectedMonthKey(latestMonth);setSelectedYear(latestMonth.slice(0,4));onSelectedMonthKeyChange?.(latestMonth);}
            }
          } catch (recoveryError) {
            console.warn("Dashboard display recovery is unavailable",recoveryError);
          }
        }
        if (!recoveryOnly && !isFirestoreQuotaError(error) && loadRetriesRef.current.count < 2 && navigator.onLine !== false) {
          loadRetriesRef.current.count += 1;
          retryTimer = window.setTimeout(() => setLoadRetryNonce((value) => value + 1), 15_000);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    };
    void loadWorkbook();
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
    };
  }, [dataRefreshKey, loadRetryNonce, dashboardAccountScope, recoveryOnly]);

  const visibleAgentList = useMemo(() => {
    const scopedCases = overviewAgentScopeList.length
      ? allCases.filter((item) => overviewAgentScopeList.some((agent) => isSameAgent(item.agent, agent)))
      : allCases;

    const monthScopedCases = (() => {
      if (selectedMonthKey && selectedMonthKey !== "all") {
        return scopedCases.filter((item) => item.monthKey === selectedMonthKey);
      }

      const rangeMonthKey = getEffectiveMonthKeyFromDateRange(dateFrom, dateTo);
      if (rangeMonthKey && rangeMonthKey !== "unknown") {
        return scopedCases.filter((item) => item.monthKey === rangeMonthKey || isWithinDateRange(item.auditDateObj, dateFrom, dateTo));
      }

      return scopedCases.filter((item) => isWithinDateRange(item.auditDateObj, dateFrom, dateTo));
    })();

    const agentsFromCases = monthScopedCases.map((item) => String(item.agent || "").trim()).filter(Boolean);
    const agentsFromNoCaseResults = noCaseEvaluations
      .filter((item) => {
        const monthKey = getStoredEvaluationMonthKey(item);
        if (
          effectiveMonthKeyForAgentVisibility &&
          effectiveMonthKeyForAgentVisibility !== "all" &&
          monthKey !== effectiveMonthKeyForAgentVisibility
        ) return false;
        const agent = item.agentName || item.targetDisplayName;
        return (
          !overviewAgentScopeList.length ||
          overviewAgentScopeList.some((scopedAgent) =>
            isSameAgent(agent, scopedAgent)
          )
        );
      })
      .map((item) => String(item.agentName || item.targetDisplayName || "").trim())
      .filter(Boolean);

    const mergedAgents = dedupeAgentNames([
      ...agentsFromCases,
      ...agentsFromNoCaseResults,
    ]).filter(
      (name) => !shouldHideAgentByMonth(name, effectiveMonthKeyForAgentVisibility)
    );

    if (overviewAgentScopeList.length) {
      return mergedAgents
        .filter((agent) => overviewAgentScopeList.some((scopedAgent) => isSameAgent(agent, scopedAgent)))
        .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    }

    return mergedAgents.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  }, [allCases, selectedMonthKey, dateFrom, dateTo, effectiveMonthKeyForAgentVisibility, noCaseEvaluations, overviewAgentScopeList]);

  useEffect(() => {
    // A detail link may target another month/Agent. Do not reconcile its
    // unrelated Dashboard filters against the currently visible Agent list.
    if (dashboardSubTab === "case-detail" && externalSelectedCaseId) return;
    if (overviewSelfOnly && overviewAgentScopeList.length) {
      const lockedAgent = overviewAgentScopeList[0];
      if (lockedAgent && !isSameAgent(selectedAgent || "", lockedAgent)) {
        setSelectedAgent(lockedAgent);
      }
      onSelectedAgentChange?.(lockedAgent || "");
      return;
    }

    // Do not clear an Agent selection while a refresh is still resolving.
    // Agent Performance uses the last complete snapshot immediately, so the case list
    // must never flash to 0 cases just because the visible-agent list is transient.
    if (isLoading || !allCases.length) return;

    // Keep an explicitly selected Agent even when the chosen Week contains zero cases.
    // Only reset when the Agent is outside the authorized role scope.
    if (
      selectedAgent &&
      overviewAgentScopeList.length &&
      !overviewAgentScopeList.some((agent) => isSameAgent(agent, selectedAgent))
    ) {
      setSelectedAgent("");
      onSelectedAgentChange?.("");
    }
  }, [visibleAgentList, selectedAgent, onSelectedAgentChange, overviewAgentScopeList, overviewSelfOnly, isLoading, allCases.length, dashboardSubTab, externalSelectedCaseId]);

  // The embedded Analytics filter is authoritative for the overview case table.
  // Read its selection directly so the table cannot lag behind Agent Performance.
  const effectiveSelectedAgent =
    overviewSelfOnly && overviewAgentScopeList.length
      ? overviewAgentScopeList[0]
      : dashboardSubTab === "overview" && canViewAnalytics && typeof externalSelectedAgent === "string"
        ? String(externalSelectedAgent || "").trim()
        : String(selectedAgent || "").trim();

  const agentCases = useMemo(() => {
    const scopedCases = overviewAgentScopeList.length
      ? allCases.filter((item) => overviewAgentScopeList.some((agent) => isSameAgent(item.agent, agent)))
      : allCases;

    if (!effectiveSelectedAgent) {
      return scopedCases;
    }

    return scopedCases.filter((item) => isSameAgent(item.agent, effectiveSelectedAgent));
  }, [allCases, effectiveSelectedAgent, overviewAgentScopeList]);

  const authorizedSearchCases = useMemo(() => {
    if (overviewSelfOnly) {
      const selfAgent = overviewResolvedAgent || effectiveSelectedAgent;
      return selfAgent
        ? allCases.filter((item) => isSameAgent(item.agent, selfAgent))
        : [];
    }

    if (overviewAgentScopeList.length) {
      return allCases.filter((item) =>
        overviewAgentScopeList.some((agent) => isSameAgent(item.agent, agent))
      );
    }

    return allCases;
  }, [allCases, effectiveSelectedAgent, overviewAgentScopeList, overviewResolvedAgent, overviewSelfOnly]);

  const agentNoCaseMonthKeys = useMemo(() => {
    return noCaseEvaluations
      .filter((item) => {
        const agent = item.agentName || item.targetDisplayName;
        if (effectiveSelectedAgent) {
          return isSameAgent(agent, effectiveSelectedAgent);
        }
        return (
          !overviewAgentScopeList.length ||
          overviewAgentScopeList.some((name) => isSameAgent(agent, name))
        );
      })
      .map(getStoredEvaluationMonthKey)
      .filter((monthKey) => isQaDashboardSupportedMonthKey(monthKey));
  }, [effectiveSelectedAgent, noCaseEvaluations, overviewAgentScopeList]);

  const yearOptions = useMemo(() => {
    const sourceCases = overviewAgentScopeList.length
      ? allCases.filter((item) => overviewAgentScopeList.some((agent) => isSameAgent(item.agent, agent)))
      : allCases;

    const years = [...new Set(
      [
        ...sourceCases.map((item) => String(item.monthKey || "").slice(0, 4)),
        ...agentNoCaseMonthKeys.map((monthKey) => monthKey.slice(0, 4)),
      ]
        .filter((year) => /^\d{4}$/.test(year) && year >= "2026")
    )].sort((a, b) => b.localeCompare(a));

    const currentYear = String(TODAY.getFullYear());
    return [...new Set([currentYear, ...years])].sort((a, b) => b.localeCompare(a));
  }, [agentNoCaseMonthKeys, allCases, overviewAgentScopeList]);

  const monthOptions = useMemo(() => {
    const availableMonthKeys = [...new Set(
      [
        ...agentCases.map((item) => item.monthKey),
        ...agentNoCaseMonthKeys,
      ]
        .filter((monthKey) => isQaDashboardSupportedMonthKey(monthKey) && monthKey.startsWith(`${selectedYear}-`))
    )];
    const monthKeysWithCases = new Set(
      agentCases
        .map((item) => item.monthKey)
        .filter((monthKey) => monthKey.startsWith(`${selectedYear}-`))
    );
    const selectedMonthInYear =
      selectedMonthKey !== "all" &&
      isQaDashboardSupportedMonthKey(selectedMonthKey) &&
      selectedMonthKey.startsWith(`${selectedYear}-`)
        ? selectedMonthKey
        : "";
    const monthKeys = selectedMonthInYear
      ? [...new Set([...availableMonthKeys, selectedMonthInYear])]
      : availableMonthKeys;

    return monthKeys
      .sort((a, b) => b.localeCompare(a))
      .map((monthKey) => ({
        value: monthKey,
        label: getMonthLabel(new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)) - 1, 1)),
        hasCases:
          monthKeysWithCases.has(monthKey) ||
          agentNoCaseMonthKeys.includes(monthKey),
      }));
  }, [agentCases, agentNoCaseMonthKeys, selectedYear, selectedMonthKey]);

  const resetToCurrentPeriod = () => {
    setSelectedYear(String(TODAY.getFullYear()));
    setSelectedMonthKey(currentMonthKey);
    onSelectedMonthKeyChange?.(currentMonthKey);
    setSelectedWeek("all");
    onSelectedWeekChange?.("all");
    setDateFrom(formatInputDate(firstDayOfCurrentMonth));
    setDateTo(formatInputDate(TODAY));
    setCaseIdSearch("");
    setCaseSearchHistoryOpen(false);
    setSelectedCaseKey("");
    setSlideOverOpen(false);
    setCurrentPeriodNotice("");
  };

  useEffect(() => {
    if (!yearOptions.length || yearOptions.includes(selectedYear)) return;
    const fallbackYear = yearOptions[0];
    setSelectedYear(fallbackYear);
    setSelectedMonthKey("all");
    onSelectedMonthKeyChange?.("all");
    setSelectedWeek("all");
    onSelectedWeekChange?.("all");
  }, [yearOptions, selectedYear, onSelectedMonthKeyChange, onSelectedWeekChange]);

  useEffect(() => {
    if (dashboardSubTab === "overview") return;
    if (isLoading || !allCases.length) return;
    if (selectedMonthKey !== "all" && !monthOptions.some((item) => item.value === selectedMonthKey)) {
      const fallbackMonthKey = monthOptions[0]?.value || "all";
      setSelectedMonthKey(fallbackMonthKey);
      onSelectedMonthKeyChange?.(fallbackMonthKey);
      setCurrentPeriodNotice(
        selectedMonthKey === currentMonthKey && fallbackMonthKey !== "all"
          ? `No cases in current month · Showing ${monthOptions[0]?.label || fallbackMonthKey}`
          : ""
      );
    }
  }, [dashboardSubTab, selectedMonthKey, monthOptions, onSelectedMonthKeyChange, isLoading, allCases.length, currentMonthKey]);

  useEffect(() => {
    if (selectedMonthKey === "all") {
      return;
    }

    const [year, month] = selectedMonthKey.split("-").map(Number);
    if (!year || !month) return;

    const firstDay = new Date(year, month - 1, 1);
    const isCurrentMonth = year === TODAY.getFullYear() && month === TODAY.getMonth() + 1;
    const lastDay = isCurrentMonth ? TODAY : new Date(year, month, 0);

    setDateFrom(formatInputDate(firstDay));
    setDateTo(formatInputDate(lastDay));
  }, [selectedMonthKey, selectedYear]);

  // period-master-filter-v31
  const dateFilteredCases = useMemo(() => {
    // A selected Week is the master Period. Do not pre-filter it by Month/Year/date range.
    // This keeps cross-month weeks such as 31/08/2026 - 06/09/2026 complete.
    if (selectedWeek !== "all") {
      return agentCases;
    }

    if (selectedMonthKey && selectedMonthKey !== "all") {
      return agentCases.filter((item) => item.monthKey === selectedMonthKey);
    }
    if (!dateFrom && !dateTo && /^\d{4}$/.test(selectedYear)) {
      return agentCases.filter(
        (item) => String(item.monthKey || "").slice(0, 4) === selectedYear
      );
    }
    return agentCases.filter((item) => isWithinDateRange(item.auditDateObj, dateFrom, dateTo));
  }, [agentCases, dateFrom, dateTo, selectedMonthKey, selectedYear, selectedWeek]);

  const searchScopedCases = useMemo(() => {
    const keyword = caseIdSearch.trim().toLowerCase();
    if (!keyword) return dateFilteredCases;

    return authorizedSearchCases.filter((item) =>
      String(item.caseId || "").toLowerCase().includes(keyword)
    );
  }, [authorizedSearchCases, caseIdSearch, dateFilteredCases]);

  const weekLabels = useMemo(() => {
    return [...new Set(searchScopedCases.map((item) => item.weekLabel).filter(Boolean))].sort((left, right) =>
      compareWeekLabels(right, left)
    );
  }, [searchScopedCases]);

  useEffect(() => {
    if (selectedWeek !== "all" && !weekLabels.includes(selectedWeek)) {
      setSelectedWeek("all");
      onSelectedWeekChange?.("all");
    }
  }, [selectedWeek, weekLabels, onSelectedWeekChange]);

  const selectWeeklySnapshot = (week: string) => {
    setSelectedWeek(week);
    onSelectedWeekChange?.(week);
    setSelectedCaseKey("");
    setSlideOverOpen(false);

    if (week === "all") {
      if (selectedMonthKey !== "all") {
        const [year, month] = selectedMonthKey.split("-").map(Number);
        if (year && month) {
          const from = new Date(year, month - 1, 1);
          const isCurrentMonth = year === TODAY.getFullYear() && month === TODAY.getMonth() + 1;
          const to = isCurrentMonth ? TODAY : new Date(year, month, 0);
          setDateFrom(formatInputDate(from));
          setDateTo(formatInputDate(to));
        }
      }
    } else {
      const range = parseWeekLabelRange(week);
      if (range) {
        setDateFrom(formatInputDate(range.from));
        setDateTo(formatInputDate(range.to > TODAY ? TODAY : range.to));
      }
    }

    window.requestAnimationFrame(() => {
      document.getElementById("qa-dashboard-results-v36")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  const updateDateRange = (nextFrom: string, nextTo: string) => {
    setSelectedMonthKey("all");
    onSelectedMonthKeyChange?.("all");
    setDateFrom(nextFrom);
    setDateTo(nextTo);
    setSelectedWeek("all");
    onSelectedWeekChange?.("all");
    setSelectedCaseKey("");
    setSlideOverOpen(false);
  };

  const clearDateRange = () => {
    updateDateRange("", "");
  };

  const caseExplorerCasesBase = useMemo(() => {
    let nextCases = dateFilteredCases;

    if (selectedWeek !== "all") {
      nextCases = nextCases.filter((item) => item.weekLabel === selectedWeek);
    }

    if (selectedTopicCode) {
      nextCases = nextCases.filter((item) => {
        const topic = item.topics.find((entry) => entry.code === selectedTopicCode);
        return Boolean(topic && topic.score < topic.max);
      });
    }

    return nextCases;
  }, [dateFilteredCases, selectedTopicCode, selectedWeek]);

  const dashboardCasesBase = useMemo(() => excludeTestEvaluations(caseExplorerCasesBase), [caseExplorerCasesBase]);

  const dashboardCases = useMemo(() => {
    let nextCases = dashboardCasesBase;
    if (overviewMode === "revisedOnly") {
      nextCases = dashboardCasesBase.filter((item) => item.reviewStatus === "Revised");
    } else if (overviewMode === "originalOnly") {
      nextCases = dashboardCasesBase.filter((item) => item.reviewStatus === "Original");
    }
    return [...nextCases].sort(compareCaseAuditDateAndWaitingTime);
  }, [dashboardCasesBase, overviewMode]);

  const caseExplorerCandidates = useMemo(() => {
    const keyword = caseIdSearch.trim().toLowerCase();
    if (!keyword) {
      return caseExplorerCasesBase.filter((item) =>
        overviewMode === "revisedOnly" ? item.reviewStatus === "Revised" :
        overviewMode === "originalOnly" ? item.reviewStatus === "Original" : true
      ).sort(compareCaseAuditDateAndWaitingTime);
    }

    return authorizedSearchCases
      .filter((item) => String(item.caseId || "").toLowerCase().includes(keyword))
      .sort(compareCaseAuditDateAndWaitingTime);
  }, [authorizedSearchCases, caseIdSearch, caseExplorerCasesBase, overviewMode]);

  const visibleCaseExplorerCandidates = useMemo(() => caseExplorerCandidates.filter(item => !evaluationCaseBlocked(item, evaluationActivity, currentUser)), [caseExplorerCandidates, evaluationActivity, currentUser?.role]);
  const caseExplorerAppealCount = useMemo(() => visibleCaseExplorerCandidates.filter(isAppealCaseRecord).length, [visibleCaseExplorerCandidates]);
  const caseRecordingCounts = useMemo(() => {
    const scopedCases = filterCaseRecords(visibleCaseExplorerCandidates, caseRecordFilter);
    return {
      all: scopedCases.filter((item) => hasCaseVoiceRecording(item)).length,
      Merchant: scopedCases.filter((item) => hasCaseVoiceRecording(item, "Merchant")).length,
      Customer: scopedCases.filter((item) => hasCaseVoiceRecording(item, "Customer")).length,
      Rider: scopedCases.filter((item) => hasCaseVoiceRecording(item, "Rider")).length,
    };
  }, [visibleCaseExplorerCandidates, caseRecordFilter]);
  const caseExplorerCases = useMemo(
    () => filterCaseVoiceRecordings(filterCaseRecords(visibleCaseExplorerCandidates, caseRecordFilter), caseRecordingFilter),
    [visibleCaseExplorerCandidates, caseRecordFilter, caseRecordingFilter]
  );

  useEffect(() => {
    if (!caseSearchSubmitNonce || caseSearchHandledNonceRef.current === caseSearchSubmitNonce) return;
    caseSearchHandledNonceRef.current = caseSearchSubmitNonce;

    const normalized = caseIdSearch.trim().toLowerCase();
    if (!normalized) return;

    if (!caseExplorerCases.length) {
      setCaseSearchFeedback("not-found");
      return;
    }

    const exactMatch = caseExplorerCases.find(
      (item) => String(item.caseId || "").trim().toLowerCase() === normalized
    );
    const targetCase = exactMatch || (caseExplorerCases.length === 1 ? caseExplorerCases[0] : null);

    if (targetCase) {
      setSelectedCaseKey(targetCase.key);
      setCaseSearchFeedback("found");
    } else {
      setCaseSearchFeedback("multiple");
    }

    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        document
          .getElementById("qa-unified-case-explorer-v160")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [caseExplorerCases, caseIdSearch, caseSearchSubmitNonce]);

  const revisedCount = useMemo(
    () => dashboardCasesBase.filter((item) => item.reviewStatus === "Revised").length,
    [dashboardCasesBase]
  );

  const detailTargetCase = useMemo(() => {
    if (dashboardSubTab !== "case-detail" || !externalSelectedCaseId) return null;
    const caseId = String(externalSelectedCaseId).trim().toLowerCase();
    return authorizedSearchCases.find((item) =>
      String(item.caseId || "").trim().toLowerCase() === caseId &&
      (!externalSelectedCaseAgent || isSameCanonicalAgent(item.agent, externalSelectedCaseAgent))
    ) || null;
  }, [authorizedSearchCases, dashboardSubTab, externalSelectedCaseId, externalSelectedCaseAgent]);

  useEffect(() => {
    if (detailTargetCase) setSlideOverOpen(true);
  }, [detailTargetCase]);

  const activeSelectedCase = useMemo(() => {
    if (dashboardSubTab === "case-detail" && externalSelectedCaseId) return detailTargetCase;
    if (!selectedCaseKey) return null;
    return caseExplorerCases.find((item) => item.key === selectedCaseKey) || null;
  }, [caseExplorerCases, selectedCaseKey, dashboardSubTab, externalSelectedCaseId, detailTargetCase]);
  const selectedCaseResult = useMonthlyResultLock(readOnlyRecovery ? "" : activeSelectedCase?.agent || "", readOnlyRecovery ? "" : activeSelectedCase?.monthKey || "");

  const selectedCaseTeam = useMemo(
    () => resolveCaseAgentTeam(activeSelectedCase, caseAgentDirectory),
    [activeSelectedCase, caseAgentDirectory]
  );

  // selected-case-refresh-stability-v1
  useEffect(() => {
    if (dashboardSubTab === "case-detail" && externalSelectedCaseId) return;

    // Keep the current selection while a refresh is resolving or temporarily
    // failing. Clearing it here used to make Selected Case disappear and not
    // return after the case list was repopulated.
    if (isLoading || loadError) return;

    if (!caseExplorerCases.length) {
      if (selectedCaseKey !== "") setSelectedCaseKey("");
      if (slideOverOpen) setSlideOverOpen(false);
      return;
    }

    if (!selectedCaseKey) return;

    const stillExists = caseExplorerCases.some((item) => item.key === selectedCaseKey);
    if (!stillExists) {
      setSelectedCaseKey("");
      setSlideOverOpen(false);
    }
  }, [caseExplorerCases, selectedCaseKey, slideOverOpen, dashboardSubTab, externalSelectedCaseId, isLoading, loadError]);

  const isAllAgentsView = !effectiveSelectedAgent;
  const summary = useMemo(() => buildAgentSummary(dashboardCases), [dashboardCases]);
  const appealScoreHold = useMemo(() => {
    const agents = effectiveSelectedAgent ? [effectiveSelectedAgent] : overviewAgentScopeList.length ? overviewAgentScopeList : [...new Set([...allCases.map(row => row.agent), ...evaluationActivity.records.map(row => row.displayName)])];
    const months = selectedMonthKey && selectedMonthKey !== "all" ? [selectedMonthKey] : [...new Set(dashboardCases.map(row => row.monthKey))];
    return evaluationScopeHold(evaluationActivity, agents, months) || getAppealScoreHold(dashboardCases);
  }, [dashboardCases, evaluationActivity, effectiveSelectedAgent, overviewAgentScopeList, allCases, selectedMonthKey]);

  const metricAverageDisplay = summary.averageDisplay;
  const metricCaseCount = dashboardCases.length;
  const visibleTargetAgents = useMemo(() => {
    if (overviewAgentScopeList.length) return overviewAgentScopeList;
    const realCases = excludeTestEvaluations(allCases).filter((item) => {
      if (selectedMonthKey && selectedMonthKey !== "all") return item.monthKey === selectedMonthKey;
      const rangeMonthKey = getEffectiveMonthKeyFromDateRange(dateFrom, dateTo);
      return (rangeMonthKey && rangeMonthKey !== "unknown" && item.monthKey === rangeMonthKey) ||
        isWithinDateRange(item.auditDateObj, dateFrom, dateTo);
    });
    const realNoCaseAgents = noCaseEvaluations.filter((item) =>
      !isTestCaseEvaluation(item) && (!effectiveMonthKeyForAgentVisibility || effectiveMonthKeyForAgentVisibility === "all" ||
        getStoredEvaluationMonthKey(item) === effectiveMonthKeyForAgentVisibility)
    );
    return visibleAgentList.filter((agent) => realCases.some((item) => isSameAgent(item.agent, agent)) ||
      realNoCaseAgents.some((item) => isSameAgent(item.agentName || item.targetDisplayName, agent)));
  }, [overviewAgentScopeList, visibleAgentList, allCases, selectedMonthKey, dateFrom, dateTo, noCaseEvaluations, effectiveMonthKeyForAgentVisibility]);
  const evaluatedAgentNames = useMemo(() => {
    return dedupeAgentNames(dashboardCases.map((item) => item.agent).filter(Boolean));
  }, [dashboardCases]);
  // data-dashboard-team-target-v152
  const progressTarget = isAllAgentsView
    ? Math.max(evaluatedAgentNames.length, 1) * CASE_TARGET
    : CASE_TARGET;
  const progressCompleted = metricCaseCount;
  const progressComplete = progressCompleted >= progressTarget;
  const progressSubText = isAllAgentsView
    ? `${Math.max(evaluatedAgentNames.length, 1)} agent(s) x ${CASE_TARGET} cases monthly target`
    : progressComplete
    ? "Target reached"
    : "Target not reached";

  const effectiveViewMonthKey =
    selectedMonthKey === "all"
      ? getEffectiveMonthKeyFromDateRange(dateFrom, dateTo)
      : selectedMonthKey;
  const isMonthlyView = selectedMonthKey !== "all";
  const isYearlyView =
    !isMonthlyView &&
    !dateFrom &&
    !dateTo &&
    /^\d{4}$/.test(selectedYear);

  const kpiScoreTarget = getKpiScoreTarget(effectiveViewMonthKey);
  const kpiPeriodCases = useMemo(() => {
    const realCases = excludeTestEvaluations(agentCases);
    if (selectedMonthKey && selectedMonthKey !== "all") {
      return realCases.filter((item) => item.monthKey === selectedMonthKey);
    }
    if (isYearlyView) {
      return realCases.filter(
        (item) => String(item.monthKey || "").slice(0, 4) === selectedYear
      );
    }
    return realCases.filter((item) => isWithinDateRange(item.auditDateObj, dateFrom, dateTo));
  }, [agentCases, dateFrom, dateTo, isYearlyView, selectedMonthKey, selectedYear]);

  const hasNoCaseMonthlyResult = useMemo(() => {
    if (
      !isMonthlyView ||
      isAllAgentsView ||
      kpiPeriodCases.length > 0 ||
      !effectiveSelectedAgent
    ) return false;

    return noCaseEvaluations.some(
      (item) =>
        getStoredEvaluationMonthKey(item) === effectiveViewMonthKey &&
        isSameAgent(
          item.agentName || item.targetDisplayName,
          effectiveSelectedAgent
        )
    );
  }, [
    effectiveSelectedAgent,
    effectiveViewMonthKey,
    isAllAgentsView,
    isMonthlyView,
    kpiPeriodCases.length,
    noCaseEvaluations,
  ]);

  const kpiTargetAgentCount = useMemo(() => {
    if (!isAllAgentsView) return 1;
    return Math.max(
      dedupeAgentNames(kpiPeriodCases.map((item) => item.agent).filter(Boolean)).length,
      1
    );
  }, [isAllAgentsView, kpiPeriodCases]);

  // Full authorized month, not the narrowed week, search results or date range.
  const monthlyKpiCases = useMemo(
    () => isMonthlyView && !isAllAgentsView
      ? selectMonthlyKpiCases(authorizedSearchCases, effectiveSelectedAgent, selectedMonthKey)
      : [],
    [authorizedSearchCases, effectiveSelectedAgent, isAllAgentsView, isMonthlyView, selectedMonthKey]
  );
  const monthlyKpiResult = useMemo(
    () => calculateMonthlyKpi(monthlyKpiCases.map((item) => item.finalScore)),
    [monthlyKpiCases]
  );

  const qaCanGenerateAllCasePdf = bulkCasePdfPermissionEnabled && !readOnlyRecovery && !recoveryOnly;
  const normalizedBulkCasePdfRole = String(currentUser?.role || "")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
  const isSeniorBulkCasePdfRole = normalizedBulkCasePdfRole === "senior";

  // bulk-case-pdf-weekly-v4
  const isWeeklyCasePdfView = selectedWeek !== "all";
  const bulkCasePdfExportMonthKey = selectedMonthKey !== "all" ? selectedMonthKey : effectiveViewMonthKey;

  const monthlyCasePdfCases = useMemo(() => {
    if (!qaCanGenerateAllCasePdf || (!isMonthlyView && !isWeeklyCasePdfView)) return [];
    return allCases
      .filter((item) =>
        Boolean(String(item.caseId || "").trim()) &&
        !isTestCaseEvaluation(item) &&
        (isWeeklyCasePdfView
          ? item.weekLabel === selectedWeek
          : item.monthKey === selectedMonthKey)
      )
      .map((item) => {
        const team = resolveCaseAgentTeam(item, caseAgentDirectory);
        return { ...item, teamName: team.teamName || "" };
      });
  }, [
    allCases,
    caseAgentDirectory,
    isMonthlyView,
    isWeeklyCasePdfView,
    qaCanGenerateAllCasePdf,
    selectedMonthKey,
    selectedWeek,
  ]);

  const allCasePdfCases = useMemo(() => {
    let scopedCases = monthlyCasePdfCases;

    if (selectedAgent && selectedAgent !== "all") {
      scopedCases = scopedCases.filter((item) => isSameAgent(item.agent, selectedAgent));
    }

    if (bulkCasePdfSelectedTeam && bulkCasePdfSelectedTeam !== "all") {
      scopedCases = scopedCases.filter((item) =>
        normalizeText(item.teamName) === normalizeText(bulkCasePdfSelectedTeam)
      );
    }

    return scopedCases;
  }, [bulkCasePdfSelectedTeam, monthlyCasePdfCases, selectedAgent]);

  const myCasePdfCases = useMemo(() => {
    if (!qaCanGenerateAllCasePdf || !isSeniorBulkCasePdfRole || (!isMonthlyView && !isWeeklyCasePdfView)) return [];
    const currentUsername = String(currentUser?.username || "").trim().toLowerCase();
    const selfAgent = String(currentUser?.agentName || currentUser?.displayName || "").trim();
    return monthlyCasePdfCases.filter((item) => {
      const targetUsername = String(item.targetUsername || "").trim().toLowerCase();
      if (currentUsername && targetUsername) return currentUsername === targetUsername;
      return Boolean(selfAgent) && isSameAgent(item.agent, selfAgent);
    });
  }, [
    currentUser?.agentName,
    currentUser?.displayName,
    currentUser?.username,
    isMonthlyView,
    isSeniorBulkCasePdfRole,
    isWeeklyCasePdfView,
    monthlyCasePdfCases,
    qaCanGenerateAllCasePdf,
    selectedMonthKey,
  ]);

  const handleGenerateCasePdf = async (mode: "all" | "my") => {
    if (!qaCanGenerateAllCasePdf || bulkCasePdfBusy) return;
    if (!isMonthlyView && !isWeeklyCasePdfView) {
      alert("กรุณาเลือก Month หรือ Week ก่อน Gen PDF");
      return;
    }
    if (mode === "my" && !isSeniorBulkCasePdfRole) return;

    const targetCases = mode === "my" ? myCasePdfCases : allCasePdfCases;
    if (!targetCases.length) {
      alert(mode === "my" ? "ไม่พบ Case ของคุณสำหรับเดือนที่เลือก" : "ไม่พบ Case สำหรับเดือนที่เลือก");
      return;
    }

    setBulkCasePdfMode(mode);
    setBulkCasePdfBusy(true);
    setBulkCasePdfProgress(`0/${targetCases.length}`);
    try {
      const result = await generateBulkCaseDetailPdf({
        cases: targetCases,
        currentUser,
        monthKey: bulkCasePdfExportMonthKey,
        weekLabel: isWeeklyCasePdfView ? selectedWeek : "",
        onProgress: (done, total) => setBulkCasePdfProgress(`${done}/${total}`),
      });
      // case-pdf-agent-center-filename-v6
      const safeFilterFilePart = (value: unknown, fallback: string) => {
        const text = String(value || "").trim() || fallback;
        return text
          .replace(/\s*-\s*/g, "_to_")
          .replace(/\//g, "-")
          .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]+/g, "_")
          .replace(/\s+/g, "_")
          .replace(/_+/g, "_")
          .replace(/^_+|_+$/g, "") || fallback;
      };
      const periodForFile = isWeeklyCasePdfView
        ? safeFilterFilePart(selectedWeek, "Weekly")
        : safeFilterFilePart(currentViewingMonthLabel || selectedMonthKey, selectedMonthKey || "Month");
      const teamForFile =
        bulkCasePdfSelectedTeam && bulkCasePdfSelectedTeam !== "all"
          ? safeFilterFilePart(bulkCasePdfSelectedTeam, "Team")
          : "All_Teams";
      const agentNameForFile =
        mode === "my"
          ? ""
          : selectedAgent && selectedAgent !== "all"
            ? String(selectedAgent).trim()
            : "";
      const agentForFile = mode === "my"
        ? "My_Cases"
        : agentNameForFile
          ? safeFilterFilePart(agentNameForFile, "Agent")
          : "All_Agents";
      const filterFileName = `QA_Case_Detail_${periodForFile}_${teamForFile}_${agentForFile}.pdf`;
      downloadGeneratedPdfFile({ ...result, fileName: filterFileName });
      setBulkCasePdfProgress(`${result.caseCount}/${result.caseCount}`);
      // bulk-case-pdf-final-signed-v8
      // bulk-case-pdf-final-signed-any-status-v9
      if (Array.isArray(result.missingSignedAgents) && result.missingSignedAgents.length) {
        window.alert(`Gen PDF สำเร็จ แต่ไม่พบเอกสาร Signature สำหรับ: \n- ${result.missingSignedAgents.join("\n- ")}\n\nระบบข้ามเฉพาะหน้า Signature และยังรวม Case ของ Agent เหล่านี้ตามปกติ`);
      }
    } catch (error) {
      // bulk-weekly-summary-v29b
      console.error(mode === "my" ? "Gen My Case PDF failed:" : "Gen All Case PDF failed:", error);
      alert(error instanceof Error ? error.message : mode === "my" ? "Gen My Case PDF ไม่สำเร็จ" : "Gen All Case PDF ไม่สำเร็จ");
    } finally {
      setBulkCasePdfBusy(false);
      setBulkCasePdfMode("");
    }
  };

  const handleGenerateAllCasePdf = async () => handleGenerateCasePdf("all");
  const handleGenerateMyCasePdf = async () => handleGenerateCasePdf("my");

  const qaCanBrowseMonthlyKpiAgents =
    (!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) &&
    overviewCanSelectAgents;
  const qaMonthlyKpiAgentOptions = useMemo(
    () => isMonthlyView && qaCanBrowseMonthlyKpiAgents
      ? visibleAgentList
          .map((agent) => ({
            agent,
            cases: selectMonthlyKpiCases(authorizedSearchCases, agent, selectedMonthKey),
          }))
          .sort((a, b) => {
            const aComplete = a.cases.length >= CASE_TARGET ? 1 : 0;
            const bComplete = b.cases.length >= CASE_TARGET ? 1 : 0;
            return aComplete - bComplete || a.agent.localeCompare(b.agent);
          })
      : [],
    [authorizedSearchCases, isMonthlyView, qaCanBrowseMonthlyKpiAgents, selectedMonthKey, visibleAgentList]
  );
  const qaIncompleteMonthlyKpiAgentOptions = useMemo(
    () => qaMonthlyKpiAgentOptions.filter((option) => option.cases.length < CASE_TARGET),
    [qaMonthlyKpiAgentOptions]
  );
  const monthlyKpiNeedsAttention =
    !isAllAgentsView
      ? monthlyKpiResult.count < CASE_TARGET
      : qaCanBrowseMonthlyKpiAgents && qaIncompleteMonthlyKpiAgentOptions.length > 0;
  const monthlyKpiQuotaReady = useMemo(() => {
    if (!isMonthlyView) return true; // Annual reporting retains its existing policy.
    if (!isAllAgentsView) return monthlyKpiResult.status !== "pending";
    const agents = dedupeAgentNames([...visibleTargetAgents, ...kpiPeriodCases.map((item) => item.agent)]);
    // 11 + 9 cases cannot finalize both agents, even though the team has 20.
    return agents.length > 0 && agents.every((agent) =>
      selectMonthlyKpiCases(kpiPeriodCases, agent, selectedMonthKey).length >= CASE_TARGET
    );
  }, [isMonthlyView, isAllAgentsView, monthlyKpiResult.status, visibleTargetAgents, kpiPeriodCases, selectedMonthKey]);

  const kpiScopeSummary = useMemo(() => {
    const caseCount = isMonthlyView && !isAllAgentsView ? monthlyKpiResult.count : kpiPeriodCases.length;
    const average = isMonthlyView && !isAllAgentsView ? (monthlyKpiResult.average ?? 0) : caseCount
      ? kpiPeriodCases.reduce((sum, item) => sum + item.finalScore, 0) / caseCount
      : 0;
    const volumeTarget = isAllAgentsView
      ? kpiTargetAgentCount * CASE_TARGET
      : CASE_TARGET;
    const scorePassed = caseCount > 0 && average >= kpiScoreTarget;
    const volumePassed = caseCount >= volumeTarget;
    const status =
      isMonthlyView && !monthlyKpiQuotaReady
        ? "in-progress"
        : caseCount === 0
        ? hasNoCaseMonthlyResult
          ? "not-passed"
          : "not-started"
        : scorePassed
          ? "passed"
          : "not-passed";

    return {
      average,
      caseCount,
      volumeTarget,
      scorePassed,
      volumePassed,
      passed: status === "passed",
      status,
    };
  }, [hasNoCaseMonthlyResult, isAllAgentsView, isMonthlyView, monthlyKpiResult, monthlyKpiQuotaReady, kpiPeriodCases, kpiScoreTarget, kpiTargetAgentCount]);

  const currentGradeDisplay =
    metricCaseCount === 0
      ? hasNoCaseMonthlyResult
        ? scoreToGrade(0, effectiveViewMonthKey)
        : "-"
      : !isAllAgentsView && metricCaseCount < CASE_TARGET
      ? "-"
      : scoreToGrade(Number(metricAverageDisplay), effectiveViewMonthKey);

  const currentGradeSub =
    metricCaseCount === 0
      ? hasNoCaseMonthlyResult
        ? `No evaluated case · Grade ${scoreToGrade(0, effectiveViewMonthKey)} applied for this month`
        : "No evaluated case in selected month"
      : isAllAgentsView
      ? "Team grade calculated from current average score"
      : metricCaseCount < CASE_TARGET
      ? "Grade will appear when completed 10 cases"
      : isNewPolicyMonth(effectiveViewMonthKey)
      ? "Calculated from new criteria (effective Apr 2026 onward)"
      : "Calculated from previous criteria";

  const monthlyAgentCompleted =
    isMonthlyView &&
    !isAllAgentsView &&
    (kpiScopeSummary.caseCount >= CASE_TARGET || hasNoCaseMonthlyResult);
  const monthlyAgentGrade: Grade | null = monthlyAgentCompleted
    ? scoreToGrade(
        hasNoCaseMonthlyResult ? 0 : kpiScopeSummary.average,
        effectiveViewMonthKey
      )
    : null;
  const incentiveResult = getIncentiveResult(
    kpiScopeSummary.caseCount,
    kpiScopeSummary.average,
    effectiveViewMonthKey
  );

  const overviewCaseSearchResults = useMemo(() => {
    const keyword = caseIdSearch.trim().toLowerCase();
    if (!keyword) return [];

    return authorizedSearchCases
      .filter((item) => String(item.caseId || "").toLowerCase().includes(keyword));
  }, [authorizedSearchCases, caseIdSearch]);

  const scoreDistributionData = useMemo(() => {
    if (isNewPolicyMonth(effectiveViewMonthKey)) {
      const buckets = [
        { label: "90-100", value: 0 },
        { label: "85-89", value: 0 },
        { label: "80-84", value: 0 },
        { label: "<80", value: 0 },
      ];

      dashboardCases.forEach((item) => {
        const score = item.finalScore;
        if (score >= 90) buckets[0].value += 1;
        else if (score >= 85) buckets[1].value += 1;
        else if (score >= 80) buckets[2].value += 1;
        else buckets[3].value += 1;
      });

      return buckets;
    }

    const buckets = [
      { label: "90-100", value: 0 },
      { label: "80-89", value: 0 },
      { label: "70-79", value: 0 },
      { label: "60-69", value: 0 },
      { label: "<60", value: 0 },
    ];

    dashboardCases.forEach((item) => {
      const score = item.finalScore;
      if (score >= 90) buckets[0].value += 1;
      else if (score >= 80) buckets[1].value += 1;
      else if (score >= 70) buckets[2].value += 1;
      else if (score >= 60) buckets[3].value += 1;
      else buckets[4].value += 1;
    });

    return buckets;
  }, [dashboardCases, effectiveViewMonthKey]);

  const reviewMixChartData = useMemo(() => {
    const revised = dashboardCases.filter((item) => item.reviewStatus === "Revised").length;
    const original = dashboardCases.filter((item) => item.reviewStatus === "Original").length;

    return [
      { label: "Original", value: original, tone: "bg-slate-400" },
      { label: "Revised", value: revised, tone: songkranTheme ? "bg-cyan-500" : "bg-violet-600" },
    ];
  }, [dashboardCases, songkranTheme]);

  const weeklyTrendData = useMemo(() => {
    const weekMap = new Map<string, number[]>();

    excludeTestEvaluations(searchScopedCases).forEach((item) => {
      const week = item.weekLabel || "Unknown";
      if (!weekMap.has(week)) weekMap.set(week, []);
      weekMap.get(week)!.push(item.finalScore);
    });

    return [...weekMap.entries()].map(([label, scores]) => ({
      label,
      value: scores.reduce((sum, score) => sum + score, 0) / Math.max(scores.length, 1),
    }));
  }, [searchScopedCases]);

  const monthlyTrendData = useMemo(() => {
    const monthMap = new Map<string, number[]>();
    excludeTestEvaluations(agentCases)
      .filter((item) => item.monthKey.startsWith(`${selectedYear}-`))
      .forEach((item) => {
        if (!monthMap.has(item.monthKey)) monthMap.set(item.monthKey, []);
        monthMap.get(item.monthKey)!.push(item.finalScore);
      });

    return [...monthMap.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([monthKey, scores]) => ({
        label: getMonthLabel(new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)) - 1, 1)),
        value: scores.reduce((sum, score) => sum + score, 0) / Math.max(scores.length, 1),
      }));
  }, [agentCases, selectedYear]);

  const yearlyTrendData = useMemo(() => {
    const yearMap = new Map<string, number[]>();
    excludeTestEvaluations(agentCases).forEach((item) => {
      const year = String(item.monthKey || "").slice(0, 4);
      if (!/^\d{4}$/.test(year)) return;
      if (!yearMap.has(year)) yearMap.set(year, []);
      yearMap.get(year)!.push(item.finalScore);
    });

    return [...yearMap.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([label, scores]) => ({
        label,
        value: scores.reduce((sum, score) => sum + score, 0) / Math.max(scores.length, 1),
      }));
  }, [agentCases]);

  const performanceTrendData =
    analyticsTrendMode === "monthly"
      ? monthlyTrendData
      : analyticsTrendMode === "yearly"
        ? yearlyTrendData
        : weeklyTrendData;

  const recentMonthlyAnalytics = useMemo(() => {
    const [anchorYear, anchorMonth] = effectiveViewMonthKey.split("-").map(Number);
    const anchorDate = anchorYear && anchorMonth
      ? new Date(anchorYear, anchorMonth - 1, 1)
      : new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
    const monthKeys = [0, 1, 2].map((monthsBack) =>
      getMonthKey(new Date(anchorDate.getFullYear(), anchorDate.getMonth() - monthsBack, 1))
    );

    const currentScopeCases = excludeTestEvaluations(agentCases).filter((item) => monthKeys.includes(item.monthKey));

    return monthKeys.map((monthKey) => {
      const monthCases = currentScopeCases.filter((item) => item.monthKey === monthKey);
      const monthScores = monthCases.map((item) => item.finalScore);
      const monthTarget = isAllAgentsView ? Math.max(visibleTargetAgents.length, 1) * CASE_TARGET : CASE_TARGET;
      const caseCount = monthCases.length;
      return {
        monthKey,
        label: getMonthLabel(new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)) - 1, 1)),
        average: monthScores.length
          ? Number((monthScores.reduce((sum, score) => sum + score, 0) / monthScores.length).toFixed(2))
          : 0,
        cases: caseCount,
        completion: monthTarget ? Number(((caseCount / monthTarget) * 100).toFixed(1)) : 0,
      };
    });
  }, [agentCases, effectiveViewMonthKey, isAllAgentsView, visibleTargetAgents.length]);

  const agentAverageChartData = useMemo(() => {
    const agentMap = new Map<string, number[]>();

    dashboardCases.forEach((item) => {
      const agent = item.agent || "Unknown";
      if (!agentMap.has(agent)) agentMap.set(agent, []);
      agentMap.get(agent)!.push(item.finalScore);
    });

    const allAgentNames = isAllAgentsView ? visibleTargetAgents : evaluatedAgentNames;

    return allAgentNames
      .map((agent) => {
        const scores = agentMap.get(agent) || [];
        return {
          label: agent.split(" ")[0] || agent,
          value: scores.length
            ? Number((scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(2))
            : 0,
        };
      })
      .sort((a, b) => b.value - a.value);
  }, [dashboardCases, evaluatedAgentNames, isAllAgentsView, visibleTargetAgents]);

  const agentCaseVolumeChartData = useMemo(() => {
    const countMap = new Map<string, number>();

    dashboardCases.forEach((item) => {
      const agent = item.agent || "Unknown";
      countMap.set(agent, (countMap.get(agent) || 0) + 1);
    });

    return (isAllAgentsView ? visibleTargetAgents : evaluatedAgentNames)
      .map((agent) => ({
        label: agent.split(" ")[0] || agent,
        value: countMap.get(agent) || 0,
      }))
      .sort((a, b) => b.value - a.value);
  }, [dashboardCases, evaluatedAgentNames, isAllAgentsView, visibleTargetAgents]);

  const agentCaseScoreTrendData = useMemo(() => {
    return dashboardCases
      .slice()
      .sort(compareCaseAuditDateAndWaitingTime)
      .map((item) => ({
        label: item.caseId,
        value: item.finalScore,
      }));
  }, [dashboardCases]);

  const currentViewingMonthLabel =
    isYearlyView
      ? `Year ${selectedYear}`
      : selectedMonthKey === "all"
      ? dateFrom || dateTo
        ? getMonthLabel(new Date(Number(effectiveViewMonthKey.slice(0, 4)), Number(effectiveViewMonthKey.slice(5, 7)) - 1, 1))
        : "All History"
      : monthOptions.find((m) => m.value === selectedMonthKey)?.label || "-";

  const dashboardEvaluationTarget = kpiScopeSummary.volumeTarget;
  const yearlyGrade: Grade | null =
    isYearlyView && metricCaseCount > 0
      ? scoreToGrade(Number(metricAverageDisplay), `${selectedYear}-12`)
      : null;

  const kpiStatusLabel =
    isYearlyView
      ? kpiScopeSummary.caseCount === 0
        ? "Not Started"
        : kpiScopeSummary.scorePassed
          ? "Passed"
          : "Not Passed"
      : !isMonthlyView
      ? "Select Month"
      : kpiScopeSummary.status === "passed"
      ? "Passed"
      : kpiScopeSummary.status === "not-passed"
        ? "Not Passed"
        : kpiScopeSummary.status === "in-progress"
          ? "—"
          : "Not Started";
  const incentiveSummaryValue = monthlyAgentCompleted
    ? formatCurrencyTHB(incentiveResult.cash)
    : "Pending";
  const incentiveSummarySub = monthlyAgentCompleted
    ? incentiveResult.promo > 0
      ? `Eligible · + ${incentiveResult.promo.toLocaleString("en-US")} RBH Promo`
      : incentiveResult.cash > 0
        ? "Eligible · Monthly target completed"
        : `Grade ${monthlyAgentGrade || "-"} · Not Eligible`
    : `${kpiScopeSummary.caseCount}/${dashboardEvaluationTarget} evaluated · Complete the monthly target first`;
  const approvedAppealCount = dashboardCases.filter((item) => item.appealStatus === "Approved").length;
  const partialAppealCount = dashboardCases.filter((item) => item.appealStatus === "Partially Approved").length;
  const rejectedAppealCount = dashboardCases.filter((item) => item.appealStatus === "Rejected").length;
  const overviewKpiItemsV93 = [
    {
      label: "Quality Score (Avg.)",
      value: metricAverageDisplay,
      note: `${metricCaseCount} case(s) in ${currentViewingMonthLabel} · ${effectiveSelectedAgent || "All Agents"}`,
      icon: "☆",
      iconTone: "bg-violet-50 text-violet-600",
      valueTone: "text-slate-900",
    },
    {
      label: "KPI Status",
      value: kpiStatusLabel,
      note: isMonthlyView && !monthlyKpiQuotaReady
        ? isAllAgentsView
          ? "รอประเมินครบ 10 เคสต่อคน · ยังไม่สรุป KPI"
          : `${monthlyKpiResult.count}/10 เคส · รอประเมินครบ 10 เคสเพื่อสรุป KPI`
        : `Quality Score (Avg.) ${kpiScopeSummary.average.toFixed(2)}% · Target ${kpiScoreTarget}%`,
      icon: kpiScopeSummary.status === "passed" ? "✓" : kpiScopeSummary.status === "not-passed" ? "!" : "…",
      iconTone: kpiScopeSummary.status === "passed" ? "bg-emerald-50 text-emerald-600" : kpiScopeSummary.status === "not-passed" ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600",
      valueTone: kpiScopeSummary.status === "passed" ? "text-emerald-700" : kpiScopeSummary.status === "not-passed" ? "text-rose-600" : "text-amber-700",
    },
    {
      label: "Cases Evaluated",
      value: String(metricCaseCount),
      note: isYearlyView
        ? `${metricCaseCount} case(s) evaluated in ${selectedYear}`
        : `${Math.min(metricCaseCount, dashboardEvaluationTarget)}/${dashboardEvaluationTarget} monthly target`,
      icon: "▤",
      iconTone: "bg-sky-50 text-sky-600",
      valueTone: "text-slate-900",
    },
    {
      label: "Appeal Results",
      value: String(approvedAppealCount + partialAppealCount + rejectedAppealCount),
      note: `${approvedAppealCount} Approved · ${partialAppealCount} Partially Approved · ${rejectedAppealCount} Rejected`,
      icon: "↻",
      iconTone: approvedAppealCount + partialAppealCount + rejectedAppealCount ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500",
      valueTone: approvedAppealCount + partialAppealCount + rejectedAppealCount ? "text-emerald-700" : "text-slate-600",
    },
    {
      // dashboard-overall-grade-all-agents-final-v156
      label: "Overall Grade",
      value: isYearlyView
        ? yearlyGrade || "No Data"
        : isAllAgentsView
          ? monthlyKpiQuotaReady && currentGradeDisplay !== "-"
            ? currentGradeDisplay
            : "Pending"
          : monthlyAgentCompleted && monthlyAgentGrade
            ? monthlyAgentGrade
            : "Pending",
      note: isYearlyView
        ? yearlyGrade
          ? `Annual score band · ${currentGradeTone(yearlyGrade).level}`
          : `No evaluated cases in ${selectedYear}`
        : isAllAgentsView && monthlyKpiQuotaReady && currentGradeDisplay !== "-"
          ? `Final monthly team grade · ${currentGradeTone(currentGradeDisplay).level}`
          : monthlyAgentCompleted
            ? currentGradeTone(monthlyAgentGrade || currentGradeDisplay).level
            : currentGradeDisplay && currentGradeDisplay !== "-"
              ? `Current score band: ${currentGradeDisplay} · Finalizes after ${dashboardEvaluationTarget} evaluated cases`
              : `Finalizes after ${dashboardEvaluationTarget} evaluated cases`,
      icon: "◇",
      iconTone: "bg-fuchsia-50 text-fuchsia-600",
      valueTone: isYearlyView
        ? yearlyGrade
          ? currentGradeTone(yearlyGrade).levelText
          : "text-slate-500"
        : isAllAgentsView && monthlyKpiQuotaReady && currentGradeDisplay !== "-"
          ? currentGradeTone(currentGradeDisplay).levelText
          : monthlyAgentCompleted
            ? currentGradeTone(monthlyAgentGrade || currentGradeDisplay).levelText
            : "text-amber-700",
    },
  ];

  const displayedOverviewKpiItems = overviewKpiItemsV93.map(item =>
    appealScoreHold && ["Quality Score (Avg.)", "KPI Status", "Overall Grade"].includes(item.label)
      ? { ...item, value: appealScoreHold.label, note: appealScoreHold.message,
          icon: "…", iconTone: workflowStatusTone(appealScoreHold.label), valueTone: workflowStatusTextTone(appealScoreHold.label) }
      : item);

  const performanceSummaryItems: PerformanceSummaryItem[] = [
    {
      label: "Average Score",
      value: metricAverageDisplay,
      sub: `${metricCaseCount} case(s) in current view`,
      valueClassName: songkranTheme ? "text-cyan-700" : "text-violet-900",
    },
    {
      label: isAllAgentsView ? "Team Grade" : "Agent Grade",
      value: !isMonthlyView
        ? "Select Month"
        : isAllAgentsView
        ? currentGradeDisplay === "-"
          ? "Pending"
          : `${currentGradeDisplay} · ${currentGradeTone(currentGradeDisplay).level}`
        : monthlyAgentCompleted && monthlyAgentGrade
          ? `${monthlyAgentGrade} · ${currentGradeTone(monthlyAgentGrade).level}`
          : "Pending",
      sub: !isMonthlyView
        ? "Monthly grade requires a selected month"
        : isAllAgentsView
        ? currentGradeSub
        : monthlyAgentCompleted
          ? "Final monthly grade after completing the target"
          : `${kpiScopeSummary.caseCount}/${dashboardEvaluationTarget} evaluated · Grade finalizes at monthly completion`,
      valueClassName: !isMonthlyView
        ? "text-slate-600"
        : isAllAgentsView
        ? currentGradeTone(currentGradeDisplay).levelText
        : monthlyAgentCompleted && monthlyAgentGrade
          ? currentGradeTone(monthlyAgentGrade).levelText
          : "text-amber-700",
    },
    {
      label: "Evaluation Progress",
      value: isMonthlyView ? `${kpiScopeSummary.caseCount}/${kpiScopeSummary.volumeTarget}` : "—",
      sub: !isMonthlyView
        ? "Monthly progress requires a selected month"
        : isAllAgentsView
        ? `${kpiTargetAgentCount} agent(s) × ${CASE_TARGET} cases monthly target`
        : kpiScopeSummary.volumePassed
          ? "Monthly target completed"
          : `${Math.max(0, CASE_TARGET - kpiScopeSummary.caseCount)} case(s) remaining`,
      valueClassName: !isMonthlyView
        ? "text-slate-600"
        : kpiScopeSummary.volumePassed
          ? "text-emerald-700"
          : "text-amber-700",
    },
    {
      label: isAllAgentsView ? "Team KPI" : "Agent KPI",
      value: kpiStatusLabel,
      sub: isMonthlyView
        ? `Quality Score (Avg.) ${kpiScopeSummary.average.toFixed(2)}% · Target ${kpiScoreTarget}% · Grade and incentive are calculated separately`
        : "KPI is calculated one month at a time",
      valueClassName: !isMonthlyView
        ? "text-slate-600"
        : kpiScopeSummary.status === "passed"
          ? "text-emerald-700"
          : kpiScopeSummary.status === "not-passed"
            ? "text-rose-700"
            : kpiScopeSummary.status === "in-progress"
              ? "text-amber-700"
              : "text-slate-600",
      state: isMonthlyView ? kpiScopeSummary.status : "period-view",
    },
  ];
  const gradeGuideRows = getGradeGuideRows(effectiveViewMonthKey);
  const summaryScopeLabel = `${effectiveSelectedAgent || "All Agents"} · ${currentViewingMonthLabel}`;

  const quickYearOptions: CompactSelectOption[] = yearOptions.map((year) => ({ value: year, label: year }));
  const quickMonthOptions: CompactSelectOption[] = [
    ...monthOptions.map((item) => {
      const match = item.label.match(/^(.+?)\s+(\d{4})$/);
      return {
        ...item,
        label: item.label,
        parts: match ? [match[1], match[2]] : [item.label],
      };
    }),
    { value: "all", label: "All History" },
  ];
  const selectedMonthHasCases =
    selectedMonthKey === "all" || monthOptions.some((item) => item.value === selectedMonthKey && item.hasCases);
  const visiblePeriodNotice =
    currentPeriodNotice ||
    (!selectedMonthHasCases && selectedMonthKey !== "all"
      ? `No cases for ${effectiveSelectedAgent || "All Agents"} in ${currentViewingMonthLabel}`
      : "");
  const todayDisplayLabel = TODAY.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  });
  const quickAgentOptions: CompactSelectOption[] = [
    { value: "", label: "All Agents" },
    ...visibleAgentList.map((agent) => {
      const words = agent.trim().split(/\s+/).filter(Boolean);
      return {
        value: agent,
        label: agent,
        parts: words.length > 1 ? [words[0], words.slice(1).join(" ")] : [agent],
      };
    }),
  ];
  const overviewAgentOptionsV94 =
    overviewSelfOnly && overviewAgentScopeList.length
      ? quickAgentOptions.filter(
          (option) =>
            Boolean(option.value)
        )
      : quickAgentOptions;

  const renderDashboardSearchControls = () => typeof document !== "undefined" ? createPortal(
    <div className="qa-dashboard-floating-search-root" data-search-evaluation-floating-v20261109="true">
      <button
        type="button"
        aria-label="เปิดค้นหา Evaluation ID"
        title="ค้นหา Evaluation ID"
        onClick={() => setEvaluationSearchOpen(true)}
        className="qa-dashboard-floating-search-button flex items-center justify-center rounded-full border border-violet-200 bg-white text-violet-700 shadow-[0_5px_16px_rgba(76,29,149,0.16)] transition hover:bg-violet-50 hover:text-violet-800 focus-visible:outline focus-visible:outline-4 focus-visible:outline-violet-200"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className="h-5 w-5"><circle cx="10.8" cy="10.8" r="6.7"/><path d="m16 16 5 5"/></svg>
      </button>
      {evaluationSearchOpen ? (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setEvaluationSearchOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-label="ค้นหา Evaluation ID" className="w-full max-w-lg rounded-[26px] border border-violet-100 bg-white p-5 shadow-[0_24px_80px_rgba(30,20,70,0.24)] sm:p-6" onKeyDown={(event) => { if (event.key === "Escape") setEvaluationSearchOpen(false); }}>
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="text-lg font-black text-slate-900">ค้นหา Evaluation ID</h2>
              <button type="button" title="ปิด" aria-label="ปิดหน้าต่างค้นหา" onClick={() => setEvaluationSearchOpen(false)} className="rounded-full p-2 text-slate-500 hover:bg-violet-50 hover:text-violet-700">✕</button>
            </div>
            <div className="relative">
              <input
                autoFocus
                type="search"
                aria-label="Evaluation ID"
                value={caseIdSearch}
                onChange={(event) => {
                  setCaseIdSearch(event.target.value);
                  setCaseRecordFilter("all");
    setCaseRecordingFilter("none");
                  setSelectedCaseKey("");
                  setSlideOverOpen(false);
                  setCaseSearchFeedback("idle");
                }}
                onKeyDown={(event) => { if (event.key === "Enter") { runCaseSearch(); setEvaluationSearchOpen(false); } }}
                placeholder="Search Evaluation ID"
                className="h-12 w-full min-w-0 rounded-xl border border-violet-200 bg-white px-4 pr-16 text-sm font-semibold text-slate-950 outline-none placeholder:text-slate-400 focus:border-violet-500 focus:ring-4 focus:ring-violet-100"
              />
              <button type="button" onClick={clearCaseSearch} disabled={!caseIdSearch} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-violet-700 hover:text-fuchsia-700 disabled:opacity-40">ล้าง</button>
            </div>
            <button type="button" onClick={() => { runCaseSearch(); setEvaluationSearchOpen(false); }} className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-gradient-to-r from-violet-600 to-indigo-800 text-sm font-black text-white shadow-md transition hover:brightness-110">
              ค้นหา
            </button>
            {caseIdSearch.trim() && caseSearchFeedback === "not-found" ? (
              <p role="status" className="mt-3 text-xs font-bold text-rose-700">ไม่พบ Evaluation ID นี้ภายใต้สิทธิ์การเข้าถึงของคุณ</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>, document.body
  ) : null;

  const refreshStatus = (
    <div data-dashboard-refresh-state={isLoading ? "loading" : isRefreshing ? "refreshing" : loadError ? "error" : "idle"} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white px-4 py-2 text-xs text-slate-600">
      <span role="status" aria-live="polite">
        {isLoading || isRefreshing ? "กำลังอัปเดตข้อมูล · แสดงข้อมูลล่าสุดที่โหลดสำเร็จ" : loadError ? `${loadError}${sourceCases.length ? " · ยังแสดงข้อมูลเดิมอยู่ (ข้อมูลสำรอง ไม่ใช่ข้อมูลสด) · ดูอย่างเดียว อาจยังไม่ครบล่าสุด" : ""}${lastLoadedAt ? " · สำเนาวันที่ " + new Date(lastLoadedAt).toLocaleString("th-TH", {timeZone:"Asia/Bangkok"}) : ""}` : `ตรวจข้อมูลล่าสุด ${Math.max(lastLoadedAt, dataCheckedAt) ? new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(Math.max(lastLoadedAt, dataCheckedAt)) : "—"} · ตรวจอัปเดตอัตโนมัติทุก 15 นาที`}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {quotaReadWaitMs > 0 ? (
          <span data-firestore-read-pause="true" className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">
            จำกัดการโหลดข้อมูลจำนวนมากชั่วคราว · ตรวจสอบการเชื่อมต่อได้โดยไม่ต้องรอหมดเวลา
          </span>
        ) : null}
        {(!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) ? (
          <button type="button" onClick={() => { setReadDiagnosticsOpen(value => !value); setReadDiagnostics(getFirestoreReadDiagnostics()); }}
            className="rounded-lg border border-slate-200 px-3 py-1.5 font-bold text-slate-700">ตรวจ Reads</button>
        ) : null}
        <button type="button" disabled={isLoading || isRefreshing}
          title={quotaReadWaitMs > 0 ? "ตรวจการฟื้นตัวของ Firestore (จำกัดครั้ง ไม่โหลดข้อมูลซ้ำ)" : "ตรวจข้อมูลล่าสุดจากระบบ"}
          onClick={() => { if (firestoreReadWaitMs() > 0) { window.dispatchEvent(new Event("qa-dashboard:quota-recovery-check")); return; } if (recoveryOnly) window.dispatchEvent(new Event("qa-dashboard:quota-recovery-check")); loadRetriesRef.current.count = 0; if (onRefreshData) onRefreshData(); else setLoadRetryNonce((value) => value + 1); }}
          className="rounded-lg border border-sky-200 px-3 py-1.5 font-bold text-sky-700 disabled:opacity-50">อัปเดตข้อมูล</button>
      </div>
      {readDiagnosticsOpen && (!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) ? (
        <div data-firestore-read-diagnostics="true" className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <strong>ตรวจ Reads เฉพาะแท็บนี้</strong>
            <button type="button" className="rounded-md border border-slate-300 bg-white px-2 py-1 font-bold"
              onClick={() => { const enabled = setFirestoreReadDiagnosticsEnabled(!readDiagnosticsEnabled); setReadDiagnosticsEnabled(enabled); setReadDiagnostics(getFirestoreReadDiagnostics()); }}>
              {readDiagnosticsEnabled ? "หยุดเก็บสถิติ" : "เริ่มเก็บสถิติ"}
            </button>
            <button type="button" className="rounded-md border border-slate-300 bg-white px-2 py-1 font-bold"
              onClick={() => setReadDiagnostics(getFirestoreReadDiagnostics())}>รีเฟรชตัวเลข</button>
          </div>
          <p className="mt-2 text-slate-600">นับเอกสารที่ Query/Listener ส่งกลับในเบราว์เซอร์นี้เท่านั้น ไม่ใช่ยอด Reads ที่ Firebase คิดโควต้าจริง และไม่รวมการใช้งานจากเครื่องอื่น</p>
          <div className="mt-2 max-h-44 overflow-auto">
            {Object.entries(readDiagnostics).sort((a,b)=>b[1].returnedDocuments-a[1].returnedDocuments).map(([name, value]) => (
              <div key={name} className="flex justify-between gap-3 border-b border-slate-200 py-1">
                <span className="break-all">{name}</span>
                <span className="shrink-0 tabular-nums">{value.queries} ครั้ง / {value.returnedDocuments} เอกสาร</span>
              </div>
            ))}
            {!Object.keys(readDiagnostics).length ? <p className="py-2 text-slate-500">ยังไม่มีข้อมูล · กดเริ่มเก็บสถิติ แล้วใช้งาน Dashboard ตามปกติ</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );

  const recoveryAnalyticsData = useMemo(() => readOnlyRecovery
    ? {cases:sourceCases,noCaseEvaluations,appealMergeCount} : undefined,
    [readOnlyRecovery,sourceCases,noCaseEvaluations,appealMergeCount]);
  const displayAnalyticsContent = readOnlyRecovery && React.isValidElement(analyticsContent)
    ? React.cloneElement(analyticsContent as React.ReactElement<any>, {displayRecoveryData:recoveryAnalyticsData,canExportAnalytics:false})
    : analyticsContent;

  if (isLoading && !lastLoadedAt && !sourceCases.length) {
    return <LoadingMascot message="กำลังโหลดข้อมูล" subMessage="กรุณารอสักครู่..." />;
  }

  if (loadError && !lastLoadedAt && !sourceCases.length) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#f6f2ff] via-[#fcfbff] to-[#f3e8ff] p-6">
        <div className="max-w-xl rounded-3xl border border-rose-200 bg-white px-6 py-5 text-rose-700 shadow-sm">
          <div className="text-lg font-semibold">{currentUser?.personalRecovery ? "ยังไม่มีข้อมูลคะแนนสำรองของบัญชีนี้" : "โหลดไฟล์ไม่สำเร็จ"}</div>
          <div className="mt-2 text-sm">{loadError}</div>
          <div className="mt-3">{refreshStatus}</div>
        </div>
      </div>
    );
  }

  if (caseDetailWorkspaceMode && dashboardSubTab === "case-detail") {
    return (
      <div data-case-detail-workspace-v54="true" className="min-h-[calc(100vh-52px)] bg-[#f8f6ff]">
        {activeSelectedCase ? (
          <SlideOverCaseDetail
            embedded
            readOnly={readOnlyRecovery}
            open
            caseItem={{ ...activeSelectedCase, teamName: selectedCaseTeam.teamName || "" }}
            currentUser={currentUser}
            onClose={closeCaseDetail}
            onOpenAppealCase={onOpenAppealCase}
            onGeneratePdf={onGeneratePdf}
            reportCenter={reportCenter}
            onShareCaseDetail={onShareCaseDetail}
            onAppealSubmitted={markCaseAppealSubmitted}
          />
        ) : (
          <div className="mx-auto flex min-h-[420px] max-w-3xl items-center justify-center p-6">
            <div className="w-full rounded-[20px] border border-violet-200 bg-white px-5 py-8 text-center shadow-sm">
              <div className="text-sm font-bold text-slate-800">{isLoading ? "กำลังเปิด Case Detail" : "ไม่พบเคสนี้ภายใต้สิทธิ์การเข้าถึงของคุณ"}</div>
              <div className="mt-1 text-xs text-slate-500">{externalSelectedCaseId || "เคสที่เลือก"}</div>
              <button type="button" onClick={closeCaseDetail} className="mt-4 rounded-xl border border-violet-200 bg-white px-4 py-2 text-xs font-bold text-violet-700">กลับ QA Dashboard</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-overview-self-current-v93="true"
      data-overview-agent-permission-v94="true"
      className={`relative min-h-screen ${
        songkranTheme
          ? "bg-gradient-to-br from-cyan-50 via-sky-50 to-fuchsia-50"
          : "bg-[linear-gradient(180deg,#f2eff9_0%,#f7f8fc_32%,#eef6f3_100%)]"
      }`}
    >
      {songkranTheme ? <SongkranBackdrop /> : null}

      <PageHero
        eyebrow="QA Performance Center"
        title="QA Dashboard"
        subtitle="ดูภาพรวม วิเคราะห์แนวโน้ม และตรวจรายละเอียดเคสในพื้นที่เดียว"
      />
      <WeekdayDashboardLayout>
      <div className="mx-auto max-w-[1720px] px-6 pt-4 lg:px-8">{refreshStatus}</div>
      {false ? (
      <div>
        {songkranTheme ? <SongkranBackdrop /> : null}

        <div className="mx-auto max-w-[1720px] px-6 py-8 lg:px-8 lg:py-10">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-4xl">
              <div className="text-xs font-semibold uppercase tracking-[0.35em] text-violet-200">
                QA Dashboard
              </div>
              <div className="mt-2 text-3xl font-bold tracking-tight lg:text-4xl">
                Agent Performance Dashboard
              </div>
              <div className="mt-3 max-w-3xl text-sm leading-6 text-violet-100/95">
                Dashboard / Case Detail เธเธฃเนเธญเธกเธเนเธญเธกเธนเธฅ Original เนเธฅเธฐ Revised เธเธฒเธ QA_RawData_March-May2026 +
                Appleal ROWDATA
              </div>
              {songkranTheme ? (
                <div className="mt-4 inline-flex rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white/95 backdrop-blur-sm">
                  Songkran Festival Theme โ€ข Auto reset after 25 Apr 2026
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-4 rounded-[28px] border border-white/10 bg-white/10 px-4 py-4 backdrop-blur-sm">
              <LogoHeaderBox />
              <div className="hidden sm:block">
                <div className="text-xs font-semibold uppercase tracking-[0.28em] text-violet-200">
                  Robinhood QA
                </div>
                <div className="mt-1 text-lg font-semibold text-white">
                  Quality Monitoring Workspace
                </div>
                <div className="mt-1 text-sm text-violet-100/90">
                  Corporate dashboard for audit tracking and case review
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      ) : null}

      <div className="mx-auto min-w-0 max-w-[1720px] px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
            {/* data-hide-duplicate-case-quick-controls-v134 */}
            {dashboardSubTab === "overview" ? (
            <div data-performance-center-filters-v160="true" data-qa-dashboard-control-center-v163="true" data-control-center-two-tone-v164="true" data-control-center-natural-scroll-v165="true" className="relative rounded-[22px] border border-violet-200 bg-[#f6f3fb] p-3 text-slate-900 shadow-[0_18px_42px_rgba(76,29,149,0.18)] sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-gradient-to-r from-violet-950 via-violet-800 to-fuchsia-700 px-4 py-3 text-white shadow-[0_8px_22px_rgba(76,29,149,0.24)]">
                <div>
                  <div className="text-sm font-bold tracking-wide text-white">QA Dashboard</div>
                  <div className="mt-1 text-[11px] font-medium text-violet-100">คะแนน ผลงาน และรายการประเมินในพื้นที่ทำงานเดียว</div>
                </div>
              </div>
              {canViewAnalytics && analyticsContent ? (
                <div id="qa-dashboard-control-center-performance-v163" className="mt-4 min-w-0" />
              ) : (
                <div className="mt-4 grid min-w-0 gap-3 rounded-2xl border border-violet-100 bg-white p-4 md:grid-cols-3">
                  <div className="min-w-0">
                    <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">Year</div>
                    <CompactAlignedSelect ariaLabel="Dashboard Year" value={selectedYear} options={quickYearOptions} onChange={setSelectedYear} />
                  </div>
                  <div className="min-w-0">
                    <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">Month</div>
                    <CompactAlignedSelect ariaLabel="Dashboard Month" value={selectedMonthKey} options={quickMonthOptions} onChange={(value) => {
                      setSelectedMonthKey(value);
                      onSelectedMonthKeyChange?.(value);
                    }} />
                  </div>
                  <div className="min-w-0">
                    <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">Agent</div>
                    {overviewSelfOnly ? (
                      <div className="flex h-12 items-center rounded-xl bg-white px-4 text-sm font-semibold text-slate-900">{effectiveSelectedAgent || overviewResolvedAgent || "-"}</div>
                    ) : (
                      <CompactAlignedSelect ariaLabel="Dashboard Agent" value={selectedAgent} options={overviewAgentOptionsV94} onChange={(value) => {
                        setSelectedAgent(value);
                        onSelectedAgentChange?.(value);
                      }} />
                    )}
                  </div>
                </div>
              )}
              {renderDashboardSearchControls()}
            </div>
            ) : null}

            {/* data-case-history-filters-v133 */}
            <Panel
              className={dashboardSubTab === "case-detail" ? "relative z-[80] overflow-visible" : "hidden"}
              aria-hidden={dashboardSubTab !== "case-detail"}
            >
              <PanelHeader
                title="Filters"
                subtitle="เลือกปี เดือน ผู้ถูกประเมิน เลขเคส และช่วงวันที่"
              />
              <PanelBody className="!p-4 lg:!p-5">
                <div
                  data-current-period-controls-v44="true"
                  className="mb-4 flex flex-col gap-2 rounded-2xl border border-violet-100 bg-violet-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full border border-violet-200 bg-white px-3 py-1.5 font-semibold text-violet-700">
                      Today · {todayDisplayLabel}
                    </span>
                    {visiblePeriodNotice ? (
                      <span className="font-semibold text-amber-700">{visiblePeriodNotice}</span>
                    ) : (
                      <span className="text-slate-500">Current period is shown first</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={resetToCurrentPeriod}
                    className="h-9 shrink-0 rounded-xl bg-violet-600 px-4 text-xs font-semibold text-white transition hover:bg-violet-700"
                  >
                    Current Month
                  </button>
                </div>
                <div data-responsive-dashboard-v46="true" className="grid min-w-0 gap-4 lg:grid-cols-2 2xl:grid-cols-12">
                  <div className="min-w-0 2xl:col-span-2">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-violet-700">Year</div>
                    <CompactAlignedSelect
                      ariaLabel="Year"
                      value={selectedYear}
                      options={quickYearOptions}
                      onChange={(value) => {
                        setSelectedYear(value);
                        const availableMonths = [...new Set(
                          agentCases
                            .map((item) => item.monthKey)
                            .filter((monthKey) => /^\d{4}-\d{2}$/.test(monthKey) && monthKey.startsWith(`${value}-`))
                        )].sort((a, b) => b.localeCompare(a));
                        const currentMonth = `${value}-${String(TODAY.getMonth() + 1).padStart(2, "0")}`;
                        const nextMonth = availableMonths.includes(currentMonth)
                          ? currentMonth
                          : availableMonths[0] || "all";
                        setSelectedMonthKey(nextMonth);
                        onSelectedMonthKeyChange?.(nextMonth);
                        setCurrentPeriodNotice("");
                        setSelectedWeek("all");
                        onSelectedWeekChange?.("all");
                        setSelectedCaseKey("");
                        setSlideOverOpen(false);
                      }}
                    />
                  </div>

                  <div className="min-w-0 2xl:col-span-3">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-violet-700">Month</div>
                    <CompactAlignedSelect
                      ariaLabel="Month"
                      value={selectedMonthKey}
                      options={quickMonthOptions}
                      onChange={(value) => {
                        setSelectedMonthKey(value);
                        onSelectedMonthKeyChange?.(value);
                        if (value === "all") {
                          setDateFrom("");
                          setDateTo("");
                        }
                        setCurrentPeriodNotice("");
                        setSelectedWeek("all");
                        onSelectedWeekChange?.("all");
                        setSelectedCaseKey("");
                        setSlideOverOpen(false);
                      }}
                    />
                  </div>

                  <div className="min-w-0 2xl:col-span-4">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-violet-700">Agent Name</div>
                    {overviewAgentScopeList.length ? (
                      <div className="flex h-12 min-w-0 items-center justify-center truncate rounded-xl border border-violet-200 bg-gradient-to-r from-violet-50 to-fuchsia-50 px-4 text-center text-sm font-semibold text-violet-800">{effectiveSelectedAgent || "-"}</div>
                    ) : (
                      <CompactAlignedSelect
                        ariaLabel="Agent Name"
                        value={selectedAgent}
                        options={quickAgentOptions}
                        onChange={(value) => {
                          setSelectedAgent(value);
                          onSelectedAgentChange?.(value);
                          // Agent is a secondary filter; keep the active Week/Month/Year Period.
                          setCaseIdSearch("");
                          setCaseSearchHistoryOpen(false);
                          setSelectedCaseKey("");
                          setSlideOverOpen(false);
                          setCurrentPeriodNotice("");
                        }}
                      />
                    )}
                  </div>

                  <div className="min-w-0 lg:order-5 lg:col-span-2 2xl:col-span-12">
                    <div className="relative mb-2 flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold uppercase tracking-wide text-violet-700">Search Case ID</div>
                      <button
                        type="button"
                        data-case-search-history-v41="true"
                        onClick={() => setCaseSearchHistoryOpen((open) => !open)}
                        className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[10px] font-bold text-violet-700 transition hover:bg-violet-100"
                        aria-expanded={caseSearchHistoryOpen}
                      >
                        History ({caseSearchHistory.length})
                      </button>
                      {caseSearchHistoryOpen ? (
                        <div className="absolute right-0 top-8 z-[70] w-60 rounded-2xl border border-violet-100 bg-white p-3 shadow-[0_18px_45px_rgba(76,29,149,0.18)]">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">Recent searches</span>
                            {caseSearchHistory.length ? (
                              <button type="button" onClick={clearCaseSearchHistory} className="text-[10px] font-bold text-rose-600 hover:text-rose-700">Clear history</button>
                            ) : null}
                          </div>
                          <div className="space-y-1.5">
                            {caseSearchHistory.length ? caseSearchHistory.map((caseId) => (
                              <button
                                key={caseId}
                                type="button"
                                onClick={() => runCaseSearch(caseId)}
                                className="flex w-full items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:border-violet-200 hover:bg-violet-50 hover:text-violet-700"
                              >
                                <span>{caseId}</span>
                                <span aria-hidden="true">↗</span>
                              </button>
                            )) : (
                              <div className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-center text-xs text-slate-400">No recent searches</div>
                            )}
                          </div>
                        </div>
                      ) : null}
                    </div>
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] gap-2">
                      <input
                        type="search"
                        value={caseIdSearch}
                        onChange={(event) => {
                          setCaseIdSearch(event.target.value);
            setCaseRecordFilter("all");
    setCaseRecordingFilter("none");
                          setSelectedCaseKey("");
                          setSlideOverOpen(false);
                          setCaseSearchFeedback("idle");
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") runCaseSearch();
                        }}
                        placeholder="Search any case ID"
                        className="h-12 min-w-0 rounded-xl border border-violet-200 bg-white px-4 text-sm text-slate-800 outline-none transition placeholder:text-ellipsis focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
                      />
                      <button type="button" onClick={() => runCaseSearch()} className="h-12 rounded-xl bg-violet-600 px-4 text-xs font-bold text-white transition hover:bg-violet-700">Search</button>
                      <button type="button" onClick={clearCaseSearch} disabled={!caseIdSearch.trim()} className="h-12 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-500 transition hover:border-violet-200 hover:bg-violet-50 hover:text-violet-700 disabled:cursor-not-allowed disabled:opacity-40">Clear</button>
                    </div>
                  </div>

                  <div className="min-w-0 lg:order-4 2xl:order-none 2xl:col-span-3">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-violet-700">Date Range</div>
                    <DateRangePicker dateFrom={dateFrom} dateTo={dateTo} onChange={updateDateRange} onClear={clearDateRange} />
                  </div>
                </div>
              </PanelBody>
            </Panel>

        <div className="mt-4 space-y-4">
          {false && !caseIdSearch.trim() ? <section className="qa-weekly-tabs-v36 min-w-0 rounded-[20px] border border-slate-300 bg-white px-5 py-4 shadow-[0_6px_18px_rgba(15,23,42,0.06)]" aria-label="Weekly View">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
              <div className="shrink-0">
                <div className="text-sm font-semibold text-slate-900">Weekly View</div>
                <div className="text-xs text-slate-500">Select a week to filter and jump to results</div>
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap gap-2" role="tablist" aria-label="Weekly View">
                <button type="button" role="tab" aria-selected={selectedWeek === "all"} onClick={() => selectWeeklySnapshot("all")} className={`shrink-0 rounded-full border px-4 py-2 text-xs font-bold transition ${selectedWeek === "all" ? "border-violet-600 bg-gradient-to-r from-violet-700 to-fuchsia-600 text-white shadow-sm" : "border-violet-200 bg-white text-violet-700 hover:bg-violet-50"}`}>All Weeks</button>
                {weekLabels.map((week) => <button key={week} type="button" role="tab" aria-selected={selectedWeek === week} onClick={() => selectWeeklySnapshot(week)} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-bold transition ${selectedWeek === week ? "border-violet-600 bg-gradient-to-r from-violet-700 to-fuchsia-600 text-white shadow-sm" : "border-slate-200 bg-white text-slate-700 hover:border-violet-300 hover:bg-violet-50"}`}>{formatCompactWeekLabel(week)}</button>)}
              </div>
              <div className="flex shrink-0 items-center gap-2 text-xs font-bold text-slate-600">
                <span>{dashboardCases.length} cases</span>
                <span className="text-slate-300">|</span>
                <span className="text-fuchsia-700">Avg {buildAgentSummary(dashboardCases).averageDisplay}</span>
              </div>
            </div>
          </section> : null}
          <div id="qa-dashboard-results-v36" className="scroll-mt-4 space-y-6">
            {(
              (dashboardSubTab === "overview" && canViewAnalytics && Boolean(analyticsContent)) ||
              dashboardCases.length > 0 ||
              Boolean(caseIdSearch.trim()) ||
              Boolean(effectiveSelectedAgent)
            ) ? (
              dashboardSubTab === "overview" ? (
                <>
                  <div
                    data-overview-kpi-grid-v93="true"
                    data-kpi-quality-score-target={KPI_QUALITY_SCORE_TARGET}
                    className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
                  >
                    {displayedOverviewKpiItems.map((item) => (
                      <div key={item.label} data-dashboard-metric={item.label} data-appeal-score-state={appealScoreHold && item.value === appealScoreHold.label ? "held" : "ready"} className="rounded-[18px] border border-violet-200/80 bg-gradient-to-br from-white via-white to-violet-50/80 p-5 shadow-[0_9px_24px_rgba(76,29,149,0.09)]">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-slate-600">{item.label}</div>
                            <div className={`mt-2 font-bold tracking-tight ${appealScoreHold && item.value === appealScoreHold.label ? "text-lg" : "truncate text-[28px]"} ${item.valueTone}`}>{item.value}</div>
                          </div>
                          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-normal ${item.iconTone}`}><FestivalMetricIcon kind={item.label} fallback={item.icon} /></div>
                        </div>
                        <div className="mt-2 text-[10px] font-medium leading-5 text-slate-600">{item.note}</div>
                      </div>
                    ))}
                  </div>

                  <div id="qa-dashboard-announcement-ticker" className="empty:hidden" />

                  {canViewAnalytics && analyticsContent ? (
                    <section
                      data-performance-analytics-v162="authoritative"
                      className="overflow-hidden rounded-[22px] border border-violet-300/80 bg-gradient-to-b from-violet-50/80 via-[#f7f8fc] to-emerald-50/40 shadow-[0_14px_34px_rgba(76,29,149,0.13)]"
                    >
                      {displayAnalyticsContent}
                    </section>
                  ) : null}

                  {false ? (
                  <>
                  <Panel>
                    <PanelHeader
                      title={isAllAgentsView ? "Team Overview Scope" : "Agent Overview Scope"}
                      subtitle={isAllAgentsView ? "ผลการประเมินรายเดือนของ Agent ในทีม" : "ผลการประเมินของ Agent และช่วงเวลาที่เลือก"}
                    />
                    <PanelBody>
                      <div className="grid gap-4 md:grid-cols-3">
                        <div className="rounded-2xl border border-violet-200 bg-violet-50 px-4 py-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">
                            Viewing Agent
                          </div>
                          <div className="mt-2 text-sm font-bold text-slate-900">
                            {effectiveSelectedAgent || "All Agents"}
                          </div>
                        </div>

                        <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-700">
                            Viewing Month
                          </div>
                          <div className="mt-2 text-sm font-bold text-slate-900">
                            {currentViewingMonthLabel}
                          </div>
                        </div>

                        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                            Viewing Week
                          </div>
                          <div className="mt-2 text-sm font-bold text-slate-900">
                            {selectedWeek === "all" ? "All Weeks" : selectedWeek}
                          </div>
                        </div>
                      </div>
                    </PanelBody>
                  </Panel>

                  <div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-4">
                    <MetricCard
                      title="Average Score"
                      value={metricAverageDisplay}
                      sub={`${metricCaseCount} case(s) in current view`}
                      accent={
                        songkranTheme
                          ? "from-white via-cyan-50/50 to-fuchsia-50/60 border-cyan-200/80"
                          : "from-white via-violet-50/50 to-fuchsia-50/60 border-violet-200/80"
                      }
                      valueClassName={songkranTheme ? "text-cyan-700" : "text-violet-900"}
                      helper={
                        <span className="inline-flex rounded-full border border-violet-200 bg-violet-100 px-2.5 py-1 text-[11px] font-semibold text-violet-700">
                          {isAllAgentsView ? "Team Score" : "Agent Score"}
                        </span>
                      }
                    />

                    <MetricCard
                      title={isAllAgentsView ? "Current Team Grade" : "Current Grade"}
                      value={currentGradeDisplay}
                      sub={currentGradeSub}
                      accent={currentGradeTone(currentGradeDisplay).card}
                      valueClassName={currentGradeTone(currentGradeDisplay).levelText}
                      helper={
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${currentGradeTone(
                              currentGradeDisplay
                            ).badge}`}
                          >
                            Grade {currentGradeDisplay}
                          </span>
                          <span
                            className={`text-[12px] font-semibold ${currentGradeTone(currentGradeDisplay).levelText}`}
                          >
                            Status: {currentGradeTone(currentGradeDisplay).level}
                          </span>
                        </div>
                      }
                    />

                    <div data-dashboard-kpi-summary-v41="true" data-dashboard-kpi-state-v42={kpiScopeSummary.status} className="h-full">
                      <MetricCard
                        title={isAllAgentsView ? "Team KPI" : "Agent KPI"}
                        value={
                          kpiScopeSummary.status === "passed"
                            ? "Passed"
                            : kpiScopeSummary.status === "not-passed"
                              ? "Not Passed"
                              : kpiScopeSummary.status === "in-progress"
                                ? "In Progress"
                                : "Not Started"
                        }
                        sub={`Average ${kpiScopeSummary.average.toFixed(2)}/${kpiScoreTarget} · Cases ${kpiScopeSummary.caseCount}/${kpiScopeSummary.volumeTarget}`}
                        accent={
                          kpiScopeSummary.status === "passed"
                            ? "from-emerald-50 via-white to-emerald-100/70 border-emerald-200"
                            : kpiScopeSummary.status === "not-passed"
                              ? "from-rose-50 via-white to-rose-100/60 border-rose-200"
                              : kpiScopeSummary.status === "in-progress"
                                ? "from-amber-50 via-white to-amber-100/60 border-amber-200"
                                : "from-slate-50 via-white to-violet-50 border-slate-200"
                        }
                        valueClassName={`${
                          kpiScopeSummary.status === "passed"
                            ? "text-emerald-700"
                            : kpiScopeSummary.status === "not-passed"
                              ? "text-rose-700"
                              : kpiScopeSummary.status === "in-progress"
                                ? "text-amber-700"
                                : "text-slate-600"
                        } !text-[28px]`}
                        helper={
                          kpiScopeSummary.status === "passed" || kpiScopeSummary.status === "not-passed" ? (
                            <div className="flex flex-wrap gap-2">
                              <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${kpiScopeSummary.scorePassed ? "border-emerald-200 bg-emerald-100 text-emerald-700" : "border-rose-200 bg-rose-100 text-rose-700"}`}>
                                Score {kpiScopeSummary.scorePassed ? "✓" : "✕"}
                              </span>
                              <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                                Volume ✓
                              </span>
                            </div>
                          ) : (
                            <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${kpiScopeSummary.status === "in-progress" ? "border-amber-200 bg-amber-100 text-amber-700" : "border-slate-200 bg-slate-100 text-slate-600"}`}>
                              {kpiScopeSummary.status === "in-progress" ? `${kpiScopeSummary.caseCount}/${kpiScopeSummary.volumeTarget} evaluated` : "Waiting for evaluations"}
                            </span>
                          )
                        }
                      />
                    </div>

                    <MetricCard
                      title="Evaluation Progress"
                      value={`${progressCompleted}/${progressTarget}`}
                      sub={progressSubText}
                      accent={
                        progressComplete
                          ? "from-emerald-50 via-white to-emerald-100/70 border-emerald-200"
                          : "from-amber-50 via-white to-amber-100/70 border-amber-200"
                      }
                      valueClassName={progressComplete ? "text-emerald-700" : "text-amber-700"}
                      helper={
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                            progressComplete
                              ? "border-emerald-200 bg-emerald-100 text-emerald-700"
                              : "border-amber-200 bg-amber-100 text-amber-700"
                          }`}
                        >
                          {progressComplete ? "Completed" : "In Progress"}
                        </span>
                      }
                    />
                  </div>
                  </>
                  ) : null}

                  <div
                    data-dashboard-priority-v49="true"
                    data-overview-daily-v92="true"
                    className="hidden"
                    aria-hidden="true"
                  >
                    <div className="min-w-0 space-y-4">
                      <Panel>
                        <PanelHeader title="Topic Scores" subtitle="คะแนนเฉลี่ยรายหัวข้อและประเด็นที่ควรพัฒนา" />
                        <PanelBody>
                          <TopicPerformanceTable items={summary.topicPerformance} />
                        </PanelBody>
                      </Panel>

                      <Panel>
                        <div
                          data-compact-grade-mix-v49="true"
                          className="grid min-w-0 gap-3 px-4 py-4 lg:grid-cols-[minmax(150px,0.65fr)_minmax(0,3fr)] lg:items-center"
                        >
                          <div className="min-w-0">
                            <div className="text-base font-semibold text-slate-900">Grade Mix</div>
                            <div className="mt-1 text-xs leading-5 text-slate-500">Select a grade to view Case IDs</div>
                          </div>
                          <GradeMix
                            gradeCounts={summary.gradeCounts}
                            cases={dashboardCases}
                            onOpenCase={(item) => {
                              setSelectedCaseKey(item.key);
                              onOpenCaseDetail?.(item.caseId, item.agent);
                              setSlideOverOpen(true);
                            }}
                          />
                        </div>
                      </Panel>
                    </div>

                    <Panel>
                      <PanelHeader
                        title="Grade & Incentive"
                        subtitle={getGradePolicyLabel(effectiveViewMonthKey)}
                      />
                      <PanelBody className="space-y-4">
                        {!isAllAgentsView ? (
                          <div
                            data-incentive-panel-restored-v45="true"
                            data-incentive-state={!isMonthlyView ? "select-month" : monthlyAgentCompleted ? "calculated" : "pending"}
                            className={`rounded-2xl border px-4 py-4 ${
                              !isMonthlyView
                                ? "border-slate-200 bg-slate-50"
                                : monthlyAgentCompleted
                                  ? incentiveResult.cash > 0
                                    ? "border-emerald-200 bg-emerald-50"
                                    : "border-slate-200 bg-slate-50"
                                  : "border-amber-200 bg-amber-50"
                            }`}
                          >
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              {effectiveSelectedAgent}
                            </div>
                            <div className="mt-2 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                              <div className="text-lg font-semibold text-slate-900">
                                {!isMonthlyView
                                  ? "Select Month"
                                  : monthlyAgentCompleted
                                    ? `Grade ${monthlyAgentGrade} · ${incentiveResult.remark}`
                                    : "Incentive Pending"}
                              </div>
                              <div className={`text-xl font-bold ${
                                !isMonthlyView
                                  ? "text-slate-600"
                                  : monthlyAgentCompleted && incentiveResult.cash > 0
                                    ? "text-emerald-700"
                                    : "text-amber-700"
                              }`}>
                                {!isMonthlyView
                                  ? "Monthly View"
                                  : monthlyAgentCompleted
                                    ? incentiveSummaryValue
                                    : `${kpiScopeSummary.caseCount}/${CASE_TARGET} cases`}
                              </div>
                            </div>
                            <div className="mt-2 text-xs leading-5 text-slate-600">
                              {!isMonthlyView
                                ? "Select one month to calculate KPI, final grade and incentive."
                                : incentiveSummarySub}
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-xs leading-5 text-violet-700">
                            Select an Agent to see the completed monthly grade and calculated incentive.
                          </div>
                        )}

                        <div data-month-policy-guide-v43={effectiveViewMonthKey} className="overflow-hidden rounded-2xl border border-violet-100">
                          {gradeGuideRows.map((row) => {
                            const rowIncentive = getIncentiveByGrade(row.grade, effectiveViewMonthKey);
                            const active = monthlyAgentCompleted && monthlyAgentGrade === row.grade;
                            return (
                              <div
                                key={row.grade}
                                className={`grid grid-cols-[40px_minmax(0,1fr)_minmax(105px,auto)] items-center gap-3 border-b border-violet-100 px-3 py-3 last:border-b-0 ${
                                  active ? "bg-violet-100/80" : "bg-white"
                                }`}
                              >
                                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border text-xs font-semibold ${gradeTone(row.grade)}`}>
                                  {row.grade}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-slate-900">{row.range}</div>
                                  <div className="mt-0.5 text-[11px] text-slate-500">{rowIncentive.remark}</div>
                                </div>
                                <div className="text-right text-xs font-semibold leading-5 text-slate-700">
                                  {rowIncentive.label}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="text-xs leading-5 text-slate-500">
                          Showing only {currentViewingMonthLabel}. January and April special promo conditions appear only when that month is selected.
                        </div>
                      </PanelBody>
                    </Panel>

                    {false ? (
                    <Panel>
                    <PanelHeader
                      title={isAllAgentsView ? "Team Monthly Analytics" : "Agent Monthly Analytics"}
                      subtitle={
                        isAllAgentsView
                          ? "ผลการประเมินของทีมย้อนหลัง 3 เดือน"
                          : "ผลการประเมินของ Agent ย้อนหลัง 3 เดือน"
                      }
                    />
                    <PanelBody>
                      <div className="grid gap-3">
                        {recentMonthlyAnalytics.map((item) => (
                          <div key={item.monthKey} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-700">{item.label}</div>
                              <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="rounded-xl bg-violet-50 px-2 py-2">
                                <div className="text-[10px] font-bold text-violet-500">Avg</div>
                                <div className="text-sm font-bold text-violet-900">{item.average || "-"}</div>
                              </div>
                              <div className="rounded-xl bg-sky-50 px-2 py-2">
                                <div className="text-[10px] font-bold text-sky-500">Cases</div>
                                <div className="text-sm font-bold text-sky-900">{item.cases}</div>
                              </div>
                              <div className="rounded-xl bg-emerald-50 px-2 py-2">
                                <div className="text-[10px] font-bold text-emerald-500">Target</div>
                                <div className="text-sm font-bold text-emerald-900">{item.completion}%</div>
                              </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </PanelBody>
                    </Panel>
                    ) : null}
                  </div>

                  <div data-monthly-analytics-v43="true" className="hidden" aria-hidden="true">
                    <Panel>
                      <PanelHeader
                        title={isAllAgentsView ? "Team Monthly Analytics" : "Agent Monthly Analytics"}
                        subtitle={
                          isAllAgentsView
                            ? "คะแนนเฉลี่ย จำนวนเคส และความคืบหน้าของทีมย้อนหลัง 3 เดือน"
                            : "คะแนนเฉลี่ย จำนวนเคส และความคืบหน้าของ Agent ย้อนหลัง 3 เดือน"
                        }
                      />
                      <PanelBody>
                        <div className="grid gap-4 md:grid-cols-3">
                          {recentMonthlyAnalytics.map((item) => (
                            <div
                              key={item.monthKey}
                              className={`rounded-2xl border px-4 py-4 ${
                                item.monthKey === effectiveViewMonthKey
                                  ? "border-violet-300 bg-violet-50 shadow-sm"
                                  : "border-slate-200 bg-white"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="text-sm font-semibold text-slate-900">{item.label}</div>
                                {item.monthKey === effectiveViewMonthKey ? (
                                  <span className="rounded-full bg-violet-700 px-2.5 py-1 text-[10px] font-semibold text-white">
                                    {item.monthKey === currentMonthKey ? "Current" : "Selected"}
                                  </span>
                                ) : null}
                              </div>
                              {item.cases > 0 ? (
                                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                                  <div className="rounded-xl bg-white px-2 py-3">
                                    <div className="text-[10px] font-semibold uppercase text-slate-500">Average</div>
                                    <div className="mt-1 text-base font-bold text-violet-900">{item.average}</div>
                                  </div>
                                  <div className="rounded-xl bg-white px-2 py-3">
                                    <div className="text-[10px] font-semibold uppercase text-slate-500">Cases</div>
                                    <div className="mt-1 text-base font-bold text-sky-800">{item.cases}</div>
                                  </div>
                                  <div className="rounded-xl bg-white px-2 py-3">
                                    <div className="text-[10px] font-semibold uppercase text-slate-500">Target</div>
                                    <div className="mt-1 text-base font-bold text-emerald-700">{item.completion}%</div>
                                  </div>
                                </div>
                              ) : (
                                <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white px-3 py-5 text-center text-xs font-semibold text-slate-400">
                                  No cases in this month
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </PanelBody>
                    </Panel>
                  </div>

                  {false ? (
                  <>
                  {!isAllAgentsView ? (
                    <Panel>
                      <PanelHeader title="Agent Additional Details" subtitle="ข้อมูลประกอบผลการประเมินและรายละเอียดเพิ่มเติมของ Agent" />
                      <PanelBody>
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="rounded-2xl border border-fuchsia-200 bg-fuchsia-50 px-4 py-4">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-fuchsia-700">Estimated Incentive</div>
                            <div className="mt-2 text-2xl font-bold text-fuchsia-800">{incentiveDisplay}</div>
                            <div className="mt-1 text-xs text-fuchsia-700">{incentiveResult.remark}</div>
                          </div>
                          <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-4">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-sky-700">Review Mix</div>
                            <div className="mt-2 text-2xl font-bold text-sky-800">{revisedCount}</div>
                            <div className="mt-1 text-xs text-sky-700">Revised case(s) in current view</div>
                          </div>
                        </div>
                      </PanelBody>
                    </Panel>
                  ) : null}

                  <div data-grade-guide-restored-v42="true">
                  <Panel>
                    <PanelHeader
                      title="QA Grade & Incentive Guide"
                      subtitle={
                        getIncentivePolicyKey(effectiveViewMonthKey) === "JAN_FEB_2026"
                          ? "January-February 2026 uses the special 80/70/60 grading policy. Monthly incentive is calculated only when the agent has at least 10 reviewed cases."
                          : getIncentivePolicyKey(effectiveViewMonthKey) === "MAR_2026"
                            ? "March 2026 uses the March-only grading policy. Monthly incentive is calculated only when the agent has at least 10 reviewed cases."
                            : "April 2026 onward uses the current grading policy. Monthly incentive is calculated only when the agent has at least 10 reviewed cases."
                      }
                    />
                    <div className="flex justify-end px-5 py-3">
                      <button
                        type="button"
                        onClick={() => setGradeGuideOpen((open) => !open)}
                        className="rounded-full border border-violet-200 bg-violet-50 px-4 py-2 text-xs font-semibold text-violet-700 transition hover:bg-violet-100"
                        aria-expanded={gradeGuideOpen}
                      >
                        {gradeGuideOpen ? "Hide guide" : "Show guide"} {gradeGuideOpen ? "▴" : "▾"}
                      </button>
                    </div>
                    {gradeGuideOpen ? (
                      <PanelBody className="space-y-6">
                      {getIncentivePolicyKey(effectiveViewMonthKey) === "APR_2026_ONWARD" ? (
                        <>
                          <div className="overflow-x-auto rounded-2xl border border-violet-100">
                            <table className="min-w-[860px] w-full text-sm">
                              <thead>
                                <tr className="bg-violet-950 text-[11px] text-white">
                                  <th className="px-4 py-3 text-left">Score Range</th>
                                  <th className="px-4 py-3 text-left">Level</th>
                                  <th className="px-4 py-3 text-center">Grade</th>
                                  <th className="px-4 py-3 text-left">Meaning</th>
                                </tr>
                              </thead>
                              <tbody>
                                <tr className="bg-white">
                                  <td className="border-t border-slate-200 px-4 py-3">90-100</td>
                                  <td className="border-t border-slate-200 px-4 py-3">Excellent</td>
                                  <td className="border-t border-slate-200 px-4 py-3 text-center">
                                    <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                                      A
                                    </span>
                                  </td>
                                  <td className="border-t border-slate-200 px-4 py-3">
                                    Meets all key standards
                                  </td>
                                </tr>
                                <tr className="bg-white">
                                  <td className="border-t border-slate-200 px-4 py-3">85-89</td>
                                  <td className="border-t border-slate-200 px-4 py-3">Strong</td>
                                  <td className="border-t border-slate-200 px-4 py-3 text-center">
                                    <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700">
                                      B
                                    </span>
                                  </td>
                                  <td className="border-t border-slate-200 px-4 py-3">
                                    Meets most standards
                                  </td>
                                </tr>
                                <tr className="bg-white">
                                  <td className="border-t border-slate-200 px-4 py-3">80-84</td>
                                  <td className="border-t border-slate-200 px-4 py-3">Standard</td>
                                  <td className="border-t border-slate-200 px-4 py-3 text-center">
                                    <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                                      C
                                    </span>
                                  </td>
                                  <td className="border-t border-slate-200 px-4 py-3">
                                    Acceptable but still has gaps
                                  </td>
                                </tr>
                                <tr className="bg-white">
                                  <td className="border-t border-slate-200 px-4 py-3">&lt;80</td>
                                  <td className="border-t border-slate-200 px-4 py-3">
                                    Improvement Needed
                                  </td>
                                  <td className="border-t border-slate-200 px-4 py-3 text-center">
                                    <span className="inline-flex rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">
                                      D
                                    </span>
                                  </td>
                                  <td className="border-t border-slate-200 px-4 py-3">
                                    Below company standard
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>

                          <div className="grid gap-6 xl:grid-cols-2">
                            <div className="overflow-x-auto rounded-2xl border border-violet-100">
                              <table className="min-w-[420px] w-full text-sm">
                                <thead>
                                  <tr className="bg-slate-900 text-[11px] text-white">
                                    <th className="px-4 py-3 text-left">General Month</th>
                                    <th className="px-4 py-3 text-center">Grade</th>
                                    <th className="px-4 py-3 text-center">Incentive</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr className="bg-white">
                                    <td className="border-t border-slate-200 px-4 py-3">Excellent</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">A</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">1,000</td>
                                  </tr>
                                  <tr className="bg-white">
                                    <td className="border-t border-slate-200 px-4 py-3">Strong</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">B</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">700</td>
                                  </tr>
                                  <tr className="bg-white">
                                    <td className="border-t border-slate-200 px-4 py-3">Standard</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">C</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">500</td>
                                  </tr>
                                  <tr className="bg-white">
                                    <td className="border-t border-slate-200 px-4 py-3">
                                      Improvement Needed
                                    </td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">D</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">0</td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>

                            <div className="overflow-x-auto rounded-2xl border border-violet-100">
                              <table className="min-w-[520px] w-full text-sm">
                                <thead>
                                  <tr className="bg-fuchsia-700 text-[11px] text-white">
                                    <th className="px-4 py-3 text-left">January / April</th>
                                    <th className="px-4 py-3 text-center">Grade</th>
                                    <th className="px-4 py-3 text-center">Cash</th>
                                    <th className="px-4 py-3 text-center">RBH Promo</th>
                                    <th className="px-4 py-3 text-center">Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr className="bg-white">
                                    <td className="border-t border-slate-200 px-4 py-3">Excellent</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">A</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">1,000</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">500</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">1,000</td>
                                  </tr>
                                  <tr className="bg-white">
                                    <td className="border-t border-slate-200 px-4 py-3">Strong</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">B</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">700</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">300</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">700</td>
                                  </tr>
                                  <tr className="bg-white">
                                    <td className="border-t border-slate-200 px-4 py-3">Standard</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">C</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">500</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">150</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">500</td>
                                  </tr>
                                  <tr className="bg-white">
                                    <td className="border-t border-slate-200 px-4 py-3">
                                      Improvement Needed
                                    </td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">D</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">0</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">0</td>
                                    <td className="border-t border-slate-200 px-4 py-3 text-center">0</td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </>
                      ) : getIncentivePolicyKey(effectiveViewMonthKey) === "JAN_FEB_2026" ? (
                        <div className="overflow-x-auto rounded-2xl border border-violet-100">
                          <table className="min-w-[760px] w-full text-sm">
                            <thead>
                              <tr className="bg-violet-950 text-[11px] text-white">
                                <th className="px-4 py-3 text-left">Score Range</th>
                                <th className="px-4 py-3 text-left">Level</th>
                                <th className="px-4 py-3 text-center">Grade</th>
                                <th className="px-4 py-3 text-center">Incentive (THB)</th>
                                <th className="px-4 py-3 text-left">Remark</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[
                                ["80-100", "Excellent", "A", "1,000"],
                                ["70-79", "Strong", "B", "500"],
                                ["60-69", "Standard", "C", "300"],
                                ["<60", "Improvement Needed", "D", "0"],
                              ].map(([range, level, grade, incentive]) => (
                                <tr key={grade} className="bg-white">
                                  <td className="border-t border-slate-200 px-4 py-3">{range}</td>
                                  <td className="border-t border-slate-200 px-4 py-3">{level}</td>
                                  <td className="border-t border-slate-200 px-4 py-3 text-center">
                                    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${gradeTone(grade as Grade)}`}>
                                      {grade}
                                    </span>
                                  </td>
                                  <td className="border-t border-slate-200 px-4 py-3 text-center">{incentive}</td>
                                  <td className="border-t border-slate-200 px-4 py-3">January-February 2026 only</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="min-w-[860px] w-full text-sm">
                            <thead>
                              <tr className="bg-violet-950 text-[11px] text-white">
                                <th className="px-4 py-3 text-left">Score Range</th>
                                <th className="px-4 py-3 text-left">Level</th>
                                <th className="px-4 py-3 text-center">Grade</th>
                                <th className="px-4 py-3 text-center">Incentive (THB)</th>
                                <th className="px-4 py-3 text-left">Meaning</th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr className="bg-white">
                                <td className="border-t border-slate-200 px-4 py-3">90-100</td>
                                <td className="border-t border-slate-200 px-4 py-3">Excellent</td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">
                                  <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                                    A
                                  </span>
                                </td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">1,000</td>
                                <td className="border-t border-slate-200 px-4 py-3">Meets all key standards</td>
                              </tr>
                              <tr className="bg-white">
                                <td className="border-t border-slate-200 px-4 py-3">80-89</td>
                                <td className="border-t border-slate-200 px-4 py-3">Strong</td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">
                                  <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700">
                                    B
                                  </span>
                                </td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">700</td>
                                <td className="border-t border-slate-200 px-4 py-3">Meets most standards</td>
                              </tr>
                              <tr className="bg-white">
                                <td className="border-t border-slate-200 px-4 py-3">70-79</td>
                                <td className="border-t border-slate-200 px-4 py-3">Standard</td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">
                                  <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                                    C
                                  </span>
                                </td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">300</td>
                                <td className="border-t border-slate-200 px-4 py-3">Minimum pass level</td>
                              </tr>
                              <tr className="bg-white">
                                <td className="border-t border-slate-200 px-4 py-3">60-69</td>
                                <td className="border-t border-slate-200 px-4 py-3">Improvement Needed</td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">
                                  <span className="inline-flex rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">
                                    D
                                  </span>
                                </td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">0</td>
                                <td className="border-t border-slate-200 px-4 py-3">Below company standard</td>
                              </tr>
                              <tr className="bg-white">
                                <td className="border-t border-slate-200 px-4 py-3">&lt;60</td>
                                <td className="border-t border-slate-200 px-4 py-3">Unsatisfactory</td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">
                                  <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                                    F
                                  </span>
                                </td>
                                <td className="border-t border-slate-200 px-4 py-3 text-center">0</td>
                                <td className="border-t border-slate-200 px-4 py-3">Significant quality issue</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                      </PanelBody>
                    ) : null}
                  </Panel>
                  </div>
                  </>
                  ) : null}

                  {false && canViewAnalytics ? (
                    <div className="grid gap-4 xl:grid-cols-2">
                      <PremiumBarChart
                        title="Score Distribution"
                        subtitle="Case count by score range"
                        data={scoreDistributionData}
                      />

                      <PremiumReviewMixCard
                        title="Review Status Mix"
                        subtitle="Original vs Revised in current view"
                        data={reviewMixChartData}
                      />
                    </div>
                  ) : null}

                  <section
                    id="qa-unified-case-explorer-v160"
                    data-unified-case-explorer-v160="true"
                    data-case-record-card-row-v161="true"
                    className="scroll-mt-36 overflow-hidden rounded-[22px] border border-slate-300 bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)]"
                  >
                    <div className="flex flex-col gap-3 border-b border-slate-200 bg-gradient-to-r from-emerald-50 via-white to-violet-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-700">Case Records</div>
                        <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-950">Cases in Current View</h2>
                        <p className="mt-1 text-xs font-medium text-slate-600">
                          {caseIdSearch.trim()
                            ? "แสดงผลการประเมินที่มีสิทธิ์เข้าถึงจากทุกเดือน"
                            : selectedTopicCode
                              ? `Topic ${selectedTopicCode}: แสดงเฉพาะเคสที่ถูกหักในหัวข้อนี้`
                              : "รายการเคสที่ตรงกับตัวกรองปัจจุบัน · เลือกเคสเพื่อดูรายละเอียด"}
                        </p>
                        <div className="mt-3">
                          <CaseRecordFilterButtons
                            value={caseRecordFilter}
                            onChange={(mode) => { setCaseRecordFilter(mode); if (mode === "all") setCaseRecordingFilter("none"); }}
                            allCount={caseExplorerCandidates.length}
                            appealCount={caseExplorerAppealCount}
                            recordingFilter={caseRecordingFilter}
                            onRecordingFilterChange={setCaseRecordingFilter}
                            recordingCounts={caseRecordingCounts}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {canDownloadCaseAudio ? <QaAudioDownload user={currentUser} cases={caseExplorerCases} filter={caseRecordingFilter} /> : null}
                        {qaCanGenerateAllCasePdf && (isWeeklyCasePdfView || (isMonthlyView && selectedMonthKey !== "all")) ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleGenerateAllCasePdf()}
                              disabled={bulkCasePdfBusy || !allCasePdfCases.length}
                              className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-700 px-3 py-2 text-[10px] font-black text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
                              title={isWeeklyCasePdfView
                                ? `รวม Case Detail เฉพาะสัปดาห์ ${selectedWeek} เป็น PDF ไฟล์เดียว โดยใช้ Appeal ล่าสุดแทน Original เมื่อมีอุทธรณ์`
                                : "รวม Case Detail ทุกเคสของเดือนที่เลือกเป็น PDF ไฟล์เดียว โดยใช้ Appeal ล่าสุดแทน Original เมื่อมีอุทธรณ์"}
                            >
                              <span aria-hidden="true">▤</span>
                              {bulkCasePdfBusy && bulkCasePdfMode === "all"
                                ? `กำลัง Gen ${bulkCasePdfProgress}`
                                : `Gen All Case PDF (${allCasePdfCases.length})`}
                            </button>
                            {isSeniorBulkCasePdfRole ? (
                              <button
                                type="button"
                                onClick={() => void handleGenerateMyCasePdf()}
                                disabled={bulkCasePdfBusy || !myCasePdfCases.length}
                                className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-white px-3 py-2 text-[10px] font-black text-violet-700 shadow-sm transition hover:-translate-y-0.5 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-50"
                                title="รวมเฉพาะ Case Detail ของฉันในเดือนที่เลือกเป็น PDF ไฟล์เดียว"
                              >
                                <span aria-hidden="true">▤</span>
                                {bulkCasePdfBusy && bulkCasePdfMode === "my"
                                  ? `กำลัง Gen ${bulkCasePdfProgress}`
                                  : `Gen My Case PDF (${myCasePdfCases.length})`}
                              </button>
                            ) : null}
                          </>
                        ) : null}
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-3 py-2 text-[10px] font-bold text-emerald-700"><span className="h-2 w-2 rounded-full bg-emerald-500" />KPI Passed ≥ {KPI_QUALITY_SCORE_TARGET}%</span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-3 py-2 text-[10px] font-bold text-rose-700"><span className="h-2 w-2 rounded-full bg-rose-500" />Not Passed &lt; {KPI_QUALITY_SCORE_TARGET}%</span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-3 py-2 text-[10px] font-bold text-sky-700"><span className="h-2 w-2 rounded-full bg-sky-500" />Appeal Updated</span>
                        {selectedTopicCode ? (
                          <button type="button" onClick={() => setSelectedTopicCode("")} className="rounded-full border border-violet-300 bg-white px-3 py-2 text-xs font-bold text-violet-800">Clear Topic</button>
                        ) : null}
                        <span data-case-record-count="true" role="status" className="rounded-full border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">{caseExplorerCases.length} Cases</span>
                      </div>
                    </div>

                    <div className="grid min-w-0 xl:grid-cols-[minmax(0,2.5fr)_minmax(340px,0.85fr)]">
                      <div className="min-w-0 overflow-x-auto border-b border-slate-200 xl:border-b-0 xl:border-r">
                        <div className={`${caseRecordingFilter !== "none" ? "min-w-[1170px]" : "min-w-[1020px]"} bg-slate-50/80 p-3`}>
                          <div
                            data-case-record-header-v163="true"
                            className={`relative grid qa-case-record-grid ${caseRecordingFilter !== "none" ? "qa-case-record-grid--with-audio" : ""} items-center gap-2 overflow-hidden rounded-2xl border border-violet-400/70 px-4 py-3 text-[9px] font-bold uppercase tracking-[0.1em] text-white shadow-[0_8px_22px_rgba(76,29,149,0.18)]`}
                            style={{ background: "linear-gradient(90deg, #3b0764 0%, #6b21a8 52%, #312e81 100%)" }}
                          >
                            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-cyan-300" />
                            <span data-case-record-column="case-id">Case ID</span>
                            <span data-case-record-column="case-date" className="pl-1 text-center">Case Date</span>
                            <span data-case-record-column="audit-date" className="text-center">Audit Date</span>
                            <span data-case-record-column="agent">Agent</span>
                            <span data-case-record-column="intent">Intent</span>
                            {caseRecordingFilter !== "none" ? <span data-case-record-column="recordings" className="text-center normal-case tracking-normal"><span className="inline-flex items-center justify-center gap-1 rounded-full border border-white/30 bg-white/15 px-2 py-1 text-[10px]">♫ ไฟล์เสียงในเคส</span></span> : null}
                            <span data-case-record-column="score" className="text-center text-violet-50">Score</span>
                            <span data-case-record-column="grade" className="text-center text-violet-50">Grade</span>
                            <span data-case-record-column="kpi-status" className="text-center leading-3 text-violet-50">KPI<br />Status</span>
                          </div>
                          <div className="mt-2 max-h-[500px] space-y-2 overflow-y-auto pr-1">
                            {caseExplorerCases.length ? caseExplorerCases.map((item) => {
                              const isSelected = activeSelectedCase?.key === item.key;
                              const intent = splitCaseNavigatorIntent(item.inquiryTh, item.inquiryEn);
                              const scorePassed = item.finalScore >= KPI_QUALITY_SCORE_TARGET;
                              const hasAppealChange = (item.appealStatus === "Approved" || item.appealStatus === "Partially Approved") || item.reviewStatus === "Revised";
                              return (
                                <div
                                  key={item.key}
                                  data-case-record-id={item.caseId}
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => {
                                    if (window.getSelection()?.toString().trim()) return;
                                    rememberCaseSearch(item.caseId);
                                    setSelectedCaseKey(item.key);
                                    setSlideOverOpen(false);
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key !== "Enter" && event.key !== " ") return;
                                    event.preventDefault();
                                    rememberCaseSearch(item.caseId);
                                    setSelectedCaseKey(item.key);
                                    setSlideOverOpen(false);
                                  }}
                                  className={`qa-case-watermark-card group relative grid w-full cursor-pointer qa-case-record-grid ${caseRecordingFilter !== "none" ? "qa-case-record-grid--with-audio" : ""} items-center gap-2 overflow-hidden rounded-2xl border px-4 py-3 text-left text-xs transition-all duration-200 ${
                                    isSelected
                                      ? "border-violet-400 bg-gradient-to-r from-violet-50 via-white to-white shadow-[0_8px_22px_rgba(109,40,217,0.12)]"
                                      : hasAppealChange
                                        ? "border-sky-200 bg-sky-50/55 hover:border-sky-400 hover:shadow-[0_7px_18px_rgba(14,165,233,0.11)]"
                                        : scorePassed
                                        ? "border-emerald-100 bg-white hover:border-emerald-300 hover:shadow-[0_7px_18px_rgba(16,185,129,0.08)]"
                                        : "border-rose-200 bg-rose-50/45 hover:border-rose-300 hover:shadow-[0_7px_18px_rgba(244,63,94,0.09)]"
                                  }`}
                                >
                                  <CaseWatermarks item={item} />
                                  <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${hasAppealChange ? "bg-sky-500" : scorePassed ? "bg-emerald-500" : "bg-rose-500"}`} />
                                  <span data-case-record-column="case-id" className="min-w-0 cursor-text select-text">
                                    <span className="block font-bold text-slate-950">{item.caseId}</span>
                                    {isSelected ? <span className="mt-1 block text-[9px] font-bold text-violet-700">Selected case</span> : hasAppealChange ? <span className="mt-1 block text-[9px] font-bold text-sky-700">Appeal updated</span> : null}
                                  </span>
                                  <span data-case-record-column="case-date" className="cursor-text select-text pl-1 text-center font-medium text-slate-700">{item.caseDate || item.auditDate || "-"}</span>
                                  <span data-case-record-column="audit-date" className="min-w-0 cursor-text select-text break-words pl-1 text-center text-[11px] leading-4 font-medium text-slate-700">{item.evaluationAuditDate || item.auditTimestamp || "-"}</span>
                                  <span data-case-record-column="agent" className="min-w-0 cursor-text select-text">
                                    <span className="block truncate font-semibold text-slate-800">{item.agent || "-"}</span>
                                  </span>
                                  <span data-case-record-column="intent" className="min-w-0 cursor-text select-text">
                                    <span className={`block truncate font-semibold ${hasAppealChange ? "text-sky-900" : scorePassed ? "text-slate-900" : "text-rose-700"}`} title={intent.thai}>{intent.thai}</span>
                                    {intent.english ? <span className={`mt-1 block truncate text-[10px] font-medium ${hasAppealChange ? "text-sky-600" : scorePassed ? "text-slate-500" : "text-rose-500"}`} title={intent.english}>{intent.english}</span> : null}
                                  </span>
                                  {caseRecordingFilter !== "none" ? <span data-case-record-column="recordings" className="min-w-0"><CaseRecordingIndicators callLogs={item.callLogs} />{canDownloadCaseAudio ? <QaAudioDownload user={currentUser} cases={[item]} filter={caseRecordingFilter} mode="case" /> : null}</span> : null}
                                  <span data-case-record-column="score" className={`w-fit cursor-text select-text rounded-full px-2.5 py-2 font-bold tabular-nums ${scorePassed ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>{formatCaseScore(item.finalScore)}</span>
                                  <span data-case-record-column="grade" className={`inline-flex h-8 w-8 cursor-text select-text items-center justify-center rounded-lg border font-bold ${gradeTone(item.grade)}`}>{item.grade}</span>
                                  <span data-case-record-column="kpi-status" className={`w-fit cursor-text select-text rounded-full border px-2.5 py-1 text-[10px] font-bold ${scorePassed ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"}`}>{scorePassed ? "KPI Passed" : "KPI Not Passed"}</span>
                                </div>
                              );
                            }) : (
                              <div className="px-5 py-16 text-center text-sm font-medium text-slate-500">{caseRecordingFilter !== "none" ? "ไม่พบเคสที่มีไฟล์เสียงตรงตามประเภทที่เลือก" : caseRecordFilter === "appeals" ? "ไม่พบเคสอุทธรณ์ตามตัวกรองปัจจุบัน" : "ไม่พบเคสตามขอบเขตที่เลือก"}</div>
                            )}
                          </div>
                        </div>
                      </div>

                      <aside className="min-w-0 bg-gradient-to-b from-emerald-50/70 to-white p-5">
                        {activeSelectedCase ? (() => {
                          const intent = splitCaseNavigatorIntent(activeSelectedCase.inquiryTh, activeSelectedCase.inquiryEn);
                          const scorePassed = activeSelectedCase.finalScore >= KPI_QUALITY_SCORE_TARGET;
                          const hasAppealChange = (activeSelectedCase.appealStatus === "Approved" || activeSelectedCase.appealStatus === "Partially Approved") || activeSelectedCase.reviewStatus === "Revised";
                          const originalScore = typeof activeSelectedCase.previousScore === "number" ? activeSelectedCase.previousScore : activeSelectedCase.finalScore;
                          const selectedStatusLabel = activeSelectedCase.appealStatus ? appealWorkflowLabel(activeSelectedCase.appealStatus) : activeSelectedCase.reviewStatus;
                          const selectedStatusTone = activeSelectedCase.appealStatus === "Rejected"
                            ? "border-rose-200 bg-rose-50 text-rose-700"
                            : activeSelectedCase.appealStatus === "Approved"
                              ? "border-sky-200 bg-sky-50 text-sky-700"
                              : activeSelectedCase.reviewStatus === "Revised"
                                ? "border-sky-200 bg-sky-50 text-sky-700"
                                : "border-slate-200 bg-slate-100 text-slate-700";
                          return (
                            <div className="cursor-text select-text">
                              <div className="qa-case-watermark-card flex items-start justify-between gap-4 rounded-2xl border border-violet-200 bg-gradient-to-r from-violet-50 via-white to-violet-50/50 p-4">
                                <CaseWatermarks item={activeSelectedCase} />
                                <div className="min-w-0">
                                  <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-violet-700">Selected Case</div>
                                  <div className="mt-1 truncate text-xl font-bold text-slate-950">{activeSelectedCase.caseId}</div>
                                  <SelectedCaseAppealCountdownV64 caseItem={activeSelectedCase} readOnly={readOnlyRecovery} />
                                  {isTestCaseEvaluation(activeSelectedCase) ? <TestCaseBadge /> : null}
                                </div>
                                <div className={`rounded-full px-4 py-2 text-right ${scorePassed ? "bg-emerald-100" : "bg-rose-100"}`}>
                                  <div className={`text-xl font-bold tabular-nums ${scorePassed ? "text-emerald-700" : "text-rose-700"}`}>{formatCaseScore(activeSelectedCase.finalScore)}</div>
                                  <div className="text-[10px] font-semibold text-slate-500">Grade {activeSelectedCase.grade}</div>
                                </div>
                              </div>
                              {hasAppealChange ? (
                                <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3">
                                  <div className="text-[9px] font-bold uppercase tracking-wide text-sky-700">Appeal Updated</div>
                                  <div className="mt-1 flex items-center gap-2 text-xs font-bold text-slate-700">
                                    <span>Original {formatCaseScore(originalScore)}</span>
                                    <span className="text-sky-500">→</span>
                                    <span className={scorePassed ? "text-emerald-700" : "text-rose-700"}>Revised {formatCaseScore(activeSelectedCase.finalScore)}</span>
                                  </div>
                                </div>
                              ) : null}
                              <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50 p-3">
                                <div className="text-[9px] font-bold uppercase tracking-wide text-violet-700">Intent</div>
                                <div className={`mt-1 text-xs font-semibold leading-5 ${scorePassed ? "text-slate-900" : "text-rose-700"}`}>{intent.thai}</div>
                                {intent.english ? <div className={`mt-1 text-[11px] font-medium ${scorePassed ? "text-slate-600" : "text-rose-500"}`}>{intent.english}</div> : null}
                              </div>
                              <div className="mt-3 grid grid-cols-2 gap-2">
                                <div className="rounded-xl border border-slate-300 bg-white p-3"><div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Agent</div><div className="mt-1 truncate text-xs font-bold text-slate-900">{activeSelectedCase.agent || "-"}</div></div>
                                <div className="rounded-xl border border-slate-300 bg-white p-3"><div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Review Status</div><span data-workflow-status="true" className={`mt-1 inline-flex max-w-full rounded-xl border px-2.5 py-1 text-[10px] font-bold leading-relaxed ${selectedStatusTone}`}>{selectedStatusLabel}</span></div>
                                <div data-case-team-field="lead" className="min-w-0 rounded-xl border border-slate-300 bg-white p-3">
                                  <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Team Lead</div>
                                  <div className="mt-1 break-words text-xs font-bold leading-5 text-slate-900">{selectedCaseTeam.teamLead || "ยังไม่ระบุ"}</div>
                                </div>
                                <div data-case-team-field="team" className="min-w-0 rounded-xl border border-slate-300 bg-white p-3">
                                  <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Team Name</div>
                                  <div className="mt-1 break-words text-xs font-bold leading-5 text-slate-900">{selectedCaseTeam.teamName || "ยังไม่ระบุ"}</div>
                                </div>
                                <div className="rounded-xl border border-slate-300 bg-white p-3"><div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Case Date</div><div className="mt-1 text-xs font-bold text-slate-900">{activeSelectedCase.caseDate || activeSelectedCase.auditDate || "-"}</div></div>
                                <div className="rounded-xl border border-slate-300 bg-white p-3">
                                  <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Audit Date</div>
                                  <div className="mt-1 text-xs font-bold text-slate-900">{activeSelectedCase.evaluationAuditDate || activeSelectedCase.auditTimestamp || "-"}</div>
                                  {activeSelectedCase.lastUpdatedAt ? (
                                    <div className="mt-2">
                                      <div className="text-[9px] font-bold uppercase tracking-wide text-rose-600">Last Updated</div>
                                      <div className="mt-1 text-xs font-bold text-rose-600">{activeSelectedCase.lastUpdatedAt}</div>
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                              <div className={`mt-3 flex items-center gap-3 rounded-xl border p-3 ${scorePassed ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50"}`}>
                                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base font-bold text-white ${scorePassed ? "bg-emerald-500" : "bg-rose-500"}`}>{scorePassed ? "✓" : "!"}</span>
                                <div>
                                  <div className={`text-[9px] font-bold uppercase tracking-wide ${scorePassed ? "text-emerald-700" : "text-rose-700"}`}>KPI Status</div>
                                  <div className={`mt-0.5 text-sm font-bold ${scorePassed ? "text-emerald-800" : "text-rose-800"}`}>{scorePassed ? "Passed" : "Not Passed"} · KPI {KPI_QUALITY_SCORE_TARGET}%</div>
                                </div>
                              </div>
                              {activeSelectedCase.appealStatus ? (
                                <div className={`mt-3 rounded-xl border p-3 ${activeSelectedCase.appealStatus === "Rejected" ? "border-rose-200 bg-rose-50" : "border-sky-200 bg-sky-50"}`}>
                                  <div className={`text-[10px] font-bold ${activeSelectedCase.appealStatus === "Rejected" ? "text-rose-700" : "text-sky-700"}`}>Appeal Context Available</div>
                                  <div className="mt-1 text-[11px] font-medium leading-5 text-slate-700">Appeal Reason · Original Comment · {activeSelectedCase.appealStatus === "Rejected" ? "Reject Reason" : "Revised Comment"}</div>
                                </div>
                              ) : null}
                              <div className="mt-4 grid gap-2">
                                {(!currentUser?.personalRecovery && isQualityAssuranceRole(currentUser?.role)) ? (
                                  <button
                                    type="button"
                                    onClick={() => onOpenEvaluationEdit?.(activeSelectedCase.caseId, activeSelectedCase.agent)}
                                    disabled={readOnlyRecovery || !selectedCaseResult.editable}
                                    className="w-full cursor-pointer rounded-xl border border-[#155B83] bg-[#F3F8FB] px-4 py-3 text-sm font-black text-[#155B83] shadow-sm transition hover:bg-[#E5F0F5] disabled:cursor-not-allowed disabled:opacity-50"
                                    title={selectedCaseResult.message || "เปิดแบบประเมินเคสนี้ในโหมดแก้ไขคะแนน"}
                                  >
                                    Edit Evaluation
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => onOpenCaseDetail?.(activeSelectedCase.caseId, activeSelectedCase.agent)}
                                  className="w-full cursor-pointer rounded-xl bg-[#155B83] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#104A6B]"
                                  title="เปิด Case Detail เป็น Tab ภายใน QA Dashboard"
                                >
                                  Open Full Case Detail
                                </button>
                              </div>
                            </div>
                          );
                        })() : (
                          <div className="flex min-h-[300px] flex-col items-center justify-center text-center">
                            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-white text-xl text-emerald-700">▣</div>
                            <div className="mt-3 text-sm font-bold text-slate-900">Select a case</div>
                            <div className="mt-1 max-w-xs text-xs font-medium leading-5 text-slate-500">เลือกรายการด้านซ้ายเพื่อดูข้อมูลสรุปก่อนเปิด Case Detail</div>
                          </div>
                        )}
                      </aside>
                    </div>
                  </section>

                  <SlideOverCaseDetail
                    open={slideOverOpen}
                    readOnly={readOnlyRecovery}
                    caseItem={{ ...activeSelectedCase, teamName: selectedCaseTeam.teamName || "" }}
                    currentUser={currentUser}
                    onClose={closeCaseDetail}
                    onOpenAppealCase={onOpenAppealCase}
                    onGeneratePdf={onGeneratePdf}
                    reportCenter={reportCenter}
                    onShareCaseDetail={onShareCaseDetail}
                    onAppealSubmitted={markCaseAppealSubmitted}
                  />

                </>
              ) : (
                <>
                  <Panel>
                    <PanelHeader title="Current View" subtitle="ผู้ถูกประเมินและช่วงเวลาที่เลือก" />
                    <PanelBody>
                      <div className="grid gap-4 md:grid-cols-3">
                        <div className="rounded-2xl border border-violet-200 bg-violet-50 px-4 py-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">
                            Viewing Agent
                          </div>
                          <div className="mt-2 text-sm font-bold text-slate-900">
                            {effectiveSelectedAgent || "All Agents"}
                          </div>
                        </div>

                        <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-700">
                            Viewing Month
                          </div>
                          <div className="mt-2 text-sm font-bold text-slate-900">
                            {currentViewingMonthLabel}
                          </div>
                        </div>

                        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                            Viewing Week
                          </div>
                          <div className="mt-2 text-sm font-bold text-slate-900">
                            {selectedWeek === "all" ? "All Weeks" : selectedWeek}
                          </div>
                        </div>
                      </div>
                    </PanelBody>
                  </Panel>

                  <Panel>
                    <div
                      data-case-navigator-header-v52="true"
                      className="flex items-start justify-between gap-4 border-b border-violet-100 bg-gradient-to-r from-violet-50 via-white to-fuchsia-50 px-4 py-3.5 lg:px-5"
                    >
                      <div className="min-w-0">
                        <div className="text-[17px] font-black tracking-tight text-slate-950">Case Navigator</div>
                        <div className="mt-0.5 text-xs font-semibold text-slate-500">เลือกเคสเพื่อดูรายละเอียดการประเมิน</div>
                      </div>
                      <span className="inline-flex shrink-0 items-center rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-black text-sky-700 shadow-sm">
                        {dashboardCases.length} Cases
                      </span>
                    </div>
                    <PanelBody className="!p-3.5 lg:!p-4">
                      {!dashboardCases.length ? (
                        <div className="rounded-2xl border border-dashed border-violet-200 bg-white/80 p-8 text-center text-sm text-slate-500">
                          {hasNoCaseMonthlyResult
                            ? `เดือนนี้ไม่มีเคสประเมินของ ${effectiveSelectedAgent} · Score = 0.00 · Grade = ${currentGradeDisplay}`
                            : "กรุณาเลือก Agent หรือค้นหา Case ID"}
                        </div>
                      ) : (
                        <div data-case-navigator-grid-v52="true" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                          {dashboardCases.map((item) => (
                            <CaseNavigatorCard
                              key={item.key}
                              item={item}
                              isSelected={activeSelectedCase?.key === item.key}
                              onSelect={() => {
                                setSelectedCaseKey(item.key);
                                onOpenCaseDetail?.(item.caseId, item.agent);
                                setSlideOverOpen(true);
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </PanelBody>
                  </Panel>

                  <SlideOverCaseDetail
                    open={slideOverOpen}
                    readOnly={readOnlyRecovery}
                    caseItem={{ ...activeSelectedCase, teamName: selectedCaseTeam.teamName || "" }}
                    currentUser={currentUser}
                    onClose={closeCaseDetail}
                    onOpenAppealCase={onOpenAppealCase}
                    onGeneratePdf={onGeneratePdf}
                    reportCenter={reportCenter}
                    onShareCaseDetail={onShareCaseDetail}
                    onAppealSubmitted={markCaseAppealSubmitted}
                  />
                </>
              )
            ) : (
              <Panel>
                <PanelHeader title="Dashboard" />
                <PanelBody>
                  <div className="rounded-2xl border border-dashed border-violet-200 bg-white/80 p-8 text-center text-sm text-slate-500">{"กรุณาเลือก Agent หรือค้นหา Case ID\n                  "}</div>
                </PanelBody>
              </Panel>
            )}
          </div>
        </div>
      </div>
      </WeekdayDashboardLayout>
      {reportGeneratorOpen && reportGeneratorContent ? createPortal(
        <div role="dialog" aria-modal="true" aria-label="Generate QA Report" onKeyDown={(event) => { if (event.key === "Escape") setReportGeneratorOpen(false); }} className="fixed inset-0 z-[190] overflow-y-auto bg-slate-950/65 px-3 py-5 sm:px-6">
          <div className="mx-auto max-w-[1220px] overflow-hidden rounded-[24px] bg-white shadow-2xl">
            <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-violet-100 bg-white px-5 py-3 shadow-sm">
              <div><div className="text-sm font-bold text-slate-900">Generate Report</div><div className="text-xs text-slate-500">สร้าง PDF หรือ Excel จาก QA Dashboard</div></div>
              <button type="button" autoFocus onClick={() => setReportGeneratorOpen(false)} aria-label="Close report generator" className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-violet-50">Close ×</button>
            </div>
            {reportGeneratorContent}
          </div>
        </div>,
        document.body
      ) : null}
    </div>
  );
}

