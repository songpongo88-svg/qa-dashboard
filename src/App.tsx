import { buildAppealDiscussionTasks } from "./appealDiscussionTasks";
import { WORKSPACE_PERMISSION_KEYS, WORKSPACE_PAGE_PERMISSION, defaultWorkspacePermissions, effectiveWorkspacePermission } from "./lib/workspaceRolePermissions.mjs";
import { parseQaRecoveryGrant, sameQaRecoveryGrant, type QaRecoveryGrant } from "./qaCentralRecovery";
import { effectiveIndividualPermission } from "./lib/individualPermissions.mjs";
import { fetchIndividualPermissions, type IndividualPermissionSnapshot } from "./individualPermissionStore";
import { qaSessionPredatesReset, QA_SESSION_RESET_BEFORE_MS } from "./lib/qaSessionReset.mjs";
import { useEvaluationActivity } from "./EvaluationActivityContext";
import { evaluationCaseBlocked } from "./evaluationActivity";
import { InkLoginArtwork } from './lineDrawing/InkLogin';
import { LineDrawingCollection } from './lineDrawing/LineDrawing';
import { useLineDrawingRelease, type LineDrawingRelease } from './lineDrawing/release';
import { LINE_DRAWING_THEME, isLineDrawingTheme } from './lineDrawing/model.mjs';
import { restoreLineDrawingCollection, upgradeLineDrawingCollection, useLineDrawingCollectionAccount, type LineDrawingCollectionState } from './lineDrawing/account';
import ThemePreview, { WEEKDAY_LABELS, FESTIVAL_LABELS } from "./ThemePreview.tsx";
import { useFestivalTheme } from "./festivalThemes/store";
import { FestivalIcon } from "./festivalThemes/Festival";
import { TextbookIcon, useTextbookTheme } from "./textbookThemes/TextbookIcon";
import { SpecialCollection } from "./specialThemes/SpecialCollection";
import { CharacterCollection } from "./characterThemes/CharacterCollection";
import { restoreCharacterCollection, useCharacterCollectionAccount, type CharacterCollectionState } from "./characterThemes/account";
import { characterThemeFor } from "./characterThemes/model.mjs";
import { useSpecialThemeUsage, type SpecialUsage } from "./specialThemes/usage";
import { SPECIAL_THEMES, hasSpecialThemeAccess, isSpecialTheme } from "./specialThemes/model.mjs";
import { WEEKDAY_IDS } from "./weekdayCollection.mjs";
import { WeatherCollection, WeatherSidebarLabel } from "./weather/Weather";
import { useLoginAppearance } from "./loginThemes/appearance";
import { loginThemeStyle } from "./loginThemes/model.mjs";
import { LoginFeatureIcon } from "./loginThemes/LoginFeatureIcon";
import "./loginThemes/login.css";
import "./themePickerCollections.css";
import "./dashboardShortcuts.css";
import QuickAccessMenu from "./QuickAccessMenu";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ThankYouSupportPopup from "./ThankYouSupportPopup";
import { QA_CURRENT_USER_STORAGE_KEY, readCurrentUserStorage, saveCurrentUserStorage, clearCurrentUserStorage, readLocalStorageSafely, writeLocalStorageSafely, writeSessionStorageSafely } from "./currentUserStorage";
import { collection as firestoreCollection, doc, getDoc, getDocs, getDocsFromServer, limit as firestoreProbeLimit, query as firestoreProbeQuery, serverTimestamp, setDoc } from "firebase/firestore";
import * as XLSX from "xlsx";
import DashboardMockup from "./DashboardMockup";
import QASparks from "./QASparks";
import SparksMining from "./SparksMining";
import { syncSparksQaPasswordChange, signInSparksWithQaPassword } from "./sparksQaPasswordLogin";
import SparksAccessGate, { SparksEnabledOnly } from "./SparksAccessGate";
import HiddenTreasure from "./HiddenTreasure";
import { DailyCheckinLoginPrompt } from "./DailyCheckinQuest";
import { ProfileMakeoverAutoClaim } from "./ProfileMakeoverQuest";
import AppealMockup from "./AppealMockup";
import AppealRequestsMockup, { buildAppealRequests } from "./AppealRequestsMockup";
import { appealWorkflowStatus, appealWorkflowLabel, scopeAppealRequests } from "./appealWorkflow";
import { WORKFLOW_STATUS, coachingStatusText } from "./workflowStatusLabels";
import EvaluationActivityProvider from "./EvaluationActivityProvider";
import { fetchAppealInboxSnapshot, fetchAppealDiscussionInboxEvents, fetchAppealEvents, clearAppealEventReadCache } from "./appealStore";
import AppealOverrideMockup, { buildAppealCaseOverrides } from "./AppealOverrideMockup";
import QARubricMockup from "./QARubricMockup";
import SummaryMockup from "./SummaryMockup";
import ReportCenterMockup from "./ReportCenterMockup";
import { WeeklySongponWorkspace } from "./WeeklySongponReview";
import SignatureCenterMockup from "./SignatureCenterMockup";
import PresentationMockup from "./PresentationMockup";
import CoachingMockup from "./CoachingMockup";
import MonthlyCoachingWorkspace from "./MonthlyCoachingWorkspace";
import { fetchStoredCoachingRecords, type StoredCoachingRecord } from "./coachingStore";
import { coachingEndTime, isAssignedCoach, recordVisibleToUser } from "./monthlyCoachingModel";
import AnnouncementHub from "./AnnouncementHub";
import UsageLogMockup from "./UsageLogMockup";
import UserRoleAdminMockup, { MaintenancePanel } from "./UserRoleAdminMockup";
import CreateEvaluationMockup, { EvaluationSubmitPayload } from "./CreateEvaluationMockup";
import { withConsistentUserNames } from "./lib/userNames";
import PreTestMockup from "./PreTestMockup";
import TrainingAttendanceMockup from "./TrainingAttendanceMockup";
import ScheduleMockup, { ScheduleSidebarCard } from "./ScheduleMockup";
import { upsertStoredEvaluation, isTestCaseEvaluation, invalidateStoredEvaluationCache } from "./evaluationStore";
import { useDeletedEvaluationRecovery } from "./useDeletedEvaluationRecovery";
import { useDashboardAutoRefresh } from "./useDashboardAutoRefresh";
import { fetchDashboardRevision } from "./dashboardRevision";
import { firestoreReadWaitMs, isFirestoreQuotaError, noteFirestoreReadError, recordFirestoreSnapshotDocs, hasFirestoreReadBackoff, probeFirestoreReadRecovery, noteFirestoreDisplayReadSuccess } from "./firestoreReadPolicy";
import { maintenanceStateAt, type MaintenanceControlState } from "./maintenanceControlStore";
import PageHero from "./PageHero";
import TeamChatMockup, { ChatAttachment, ChatMessage, OnlineUser, WebRtcSignal } from "./TeamChatMockup";
import CallHistoryMockup from "./CallHistoryMockup";
import {
  fetchUsageLogsByEventTypes,
  isUsageLogEventTypeDisabled,
  logUsageEvent,
  UsageLogEvent,
} from "./usageLog";
import {
  fetchStoredMaintenanceState,
  fetchStoredRolePermissions,
  fetchStoredUserProfiles,
  upsertStoredUserProfiles,
  StoredMaintenanceState,
  StoredRolePermission,
  StoredUserProfile,
} from "./userRoleStore";
import {
  createStoredPasswordResetRequest,
  fetchStoredPasswordResetRequests,
  updateStoredPasswordResetRequest,
} from "./passwordResetStore";
import { scoreToGrade } from "./lib/scoreIncentivePolicy";
import { firebaseDb } from "./firebaseClient";
import { isThemeUsageReadFresh } from "./themeUsageReadPolicy";
import { clearStoredProfilePhoto, fetchStoredProfilePhoto, upsertStoredProfilePhoto } from "./profilePhotoStore";
import { appendUserProfileHistory } from "./profileHistoryStore";
import TermsWorkspace, { TermsAccessBoundary } from "./knowledge/Terms";
import UserGuide, { GuideDrawer } from "./knowledge/UserGuide";
import { bundledGuideRepository } from "./knowledge/guideStore";

// data-password-history-v83
import {
  createStoredUserSession,
  revokeAllStoredUserSessions,
  SESSION_INACTIVITY_MS,
  SESSION_POLICY_VERSION,
  touchStoredUserSession,
  validateStoredUserSession,
} from "./sessionStore";

// data-session-policy-v1

type UserRole = string;
type RolePermissionKey =
  | "viewDashboard"
  | "viewAgentsInOverview"
  | "viewAllAgents"
  | "viewSummary"
  | "viewCoaching"
  | "viewAppeal"
  | "submitAppeal"
  | "reviewAppeals"
  | "appealOverride"
  | "viewRubric"
  | "manageRubric"
  | "createEvaluation"
  | "takePreTest"
  | "managePreTest"
  | "viewPreTestResults"
  | "resetPreTestRetake"
  | "exportPreTestResults"
  | "viewTrainingCheckIn"
  | "viewTrainingAttendance"
  | "checkInTrainingSelf"
  | "manageTrainingSessions"
  | "manageTrainingRoster"
  | "manualUpdateTrainingAttendance"
  | "exportTrainingAttendance"
  | "viewUsageLog"
  | "exportPdf"
  | "generateAllCasePdf"
  | "viewReportCenter"
  | "viewQaSlides"
  | "viewSchedule"
  | "manageSchedule"
  | "viewQaSparks"
  | "downloadCaseAudio"
  | "exportAppealRawdata"
  | "viewUserDirectory"
  | "viewAllTeams"
  | "viewOwnTeam"
  | "qaEvaluationTarget"
  | "manageUsers"
  | "manageTeams"
  | "manageRoles"
  | "resetPassword"
  | "manageMaintenance"
  | "useTeamChat";

// bulk-case-pdf-permission-v1 — declared in source to keep build/runtime keys aligned.
type RolePermissions = Record<RolePermissionKey, boolean>;
// The current user override is not a Role, is never persisted in role settings,
// and cannot collide with a custom role name.
const INDIVIDUAL_PERMISSION_CONTEXT = Symbol("individualPermissionContext");
type RolePermissionMap = Record<string, RolePermissions> & { [INDIVIDUAL_PERMISSION_CONTEXT]?: IndividualPermissionSnapshot };

type UserAccount = {
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
  agentName: string;
  email?: string;
  workSim?: string;
  teamLead?: string;
  teamName?: string;
  status?: "Active" | "Suspended";
  suspendReason?: string;
  suspendEffectiveDate?: string;
};

type UserProfileSnapshot = {
  username: string;
  displayName: string;
  role: UserRole;
  agentName: string;
  email?: string;
  workSim?: string;
  teamLead?: string;
  teamName?: string;
  status?: "Active" | "Suspended";
  suspendReason?: string;
  suspendEffectiveDate?: string;
};

type CurrentUser = {
  draftOnly?: boolean;
  personalRecovery?: boolean;
  recoveryGrant?: QaRecoveryGrant | null;
  username: string;
  displayName: string;
  role: UserRole;
  agentName: string;
  email?: string;
  loginAt: string;
  sessionId?: string;
  sessionPolicyVersion?: string;
  sessionExpiresAt?: string;
};

type BuildMeta = {
  appName?: string;
  version: string;
  displayVersion?: string;
  updatedAt: string;
  releaseLabel: string;
  author: string;
  buildNumber: number;
  releaseNotesTitle?: string;
  releaseNotes: string[];
  changedFiles: string[];
  commitHash?: string;
  commitMessage?: string;
  timezone?: string;
};

// deploy-version-embedded-sha-v1
const EMBEDDED_DEPLOY_COMMIT_SHA = String(import.meta.env.VITE_DEPLOY_COMMIT_SHA || "").trim();

class SignatureCenterErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { errorMessage: string }
> {
  state = { errorMessage: "" };

  static getDerivedStateFromError(error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error || "Unknown error");
    return { errorMessage };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error("Signature Center crashed", error, info);
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="min-h-screen bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 p-6">
          <div className="mx-auto mt-10 max-w-3xl rounded-[28px] border border-rose-200 bg-white p-6 shadow-xl shadow-rose-100">
            <p className="text-xs font-black uppercase tracking-[0.2em] text-rose-600">Signatures Error</p>
            <h1 className="mt-2 text-2xl font-black text-slate-950">Signatures เปิดไม่สำเร็จ</h1>
            <p className="mt-2 text-sm font-semibold text-slate-600">
              ระบบจับข้อผิดพลาดไว้แล้วเพื่อไม่ให้หน้าขาว กรุณา Refresh อีกครั้ง หรือส่งข้อความด้านล่างให้ผู้ดูแลระบบตรวจสอบ
            </p>
            <pre className="mt-4 max-h-48 overflow-auto whitespace-pre-wrap rounded-2xl bg-rose-50 p-4 text-xs font-semibold text-rose-700">
              {this.state.errorMessage}
            </pre>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

type AppTab =
  | "dashboard"
  | "qa-sparks"
  | "appeal"
  | "create-evaluation"
  | "pre-test"
  | "training-attendance"
  | "schedule"
  | "appeal-requests"
  | "appeal-override"
  | "task-inbox"
  | "team-chat"
  | "call-history"
  | "summary"
  | "report-center"
  | "weekly-operations"
  | "signature-center"
  | "presentation-builder"
  | "coaching"
  | "rubric"
  | "terms"
  | "terms-management"
  | "user-guide"
  | "usage-log"
  | "user-roles";

type CaseWorkspaceTabKey = `case:${string}`;
type WorkspaceTabKey = AppTab | "case-detail" | CaseWorkspaceTabKey;
type UserAdminSection = "users" | "roles" | "maintenance";

function WorkspaceKeepAlive({
  activeKey,
  retainedKeys,
  children,
}: {
  activeKey: AppTab;
  retainedKeys: AppTab[];
  children: React.ReactNode;
}) {
  const cachedViewsRef = useRef(new Map<AppTab, React.ReactNode>());
  cachedViewsRef.current.set(activeKey, children);

  for (const cachedKey of cachedViewsRef.current.keys()) {
    if (!retainedKeys.includes(cachedKey)) {
      cachedViewsRef.current.delete(cachedKey);
    }
  }

  return (
    <>
      {Array.from(cachedViewsRef.current.entries()).map(([tabKey, view]) => (
        <section
          key={tabKey}
          data-retained-workspace-tab={tabKey}
          aria-hidden={tabKey !== activeKey}
          style={{ display: tabKey === activeKey ? "block" : "none" }}
        >
          {view}
        </section>
      ))}
    </>
  );
}

type SidebarNavItem = {
  key: string;
  label: string;
  description: string;
  icon: string;
  allowed: boolean;
  active: boolean;
  onClick: () => void;
  badge?: number | string;
  danger?: boolean;
};

type SidebarNavGroup = {
  id: string;
  title: string;
  description: string;
  items: SidebarNavItem[];
};

type MaintenanceState = {
  enabled: boolean;
  message: string;
  updatedAt: string;
  updatedBy: string;
};

type QaThemeId =
  | "robinhood"
  | "pink"
  | "yellow"
  | "lilac"
  | "ocean"
  | "emerald"
  | "midnight"
  | "graphite"
  | "textbook-train"
  | "kitty-pink"
  | "doraemon-blue"
  | "honey-bear"
  | "bunny-melody"
  | "froggy-green"
  | "starry-cat"
  | "special-coastal"
  | "special-volcanic"
  | "special-misty"
  | "line-drawing-ink-paper";

type QaThemeOption = {
  id: QaThemeId;
  label: string;
  swatches: [string, string, string];
  patternImage?: string;
  sceneImage?: string;
  description?: string;
};

const USER_ACCOUNTS: UserAccount[] = [
  {
    username: "Songpon",
    password: "",
    displayName: "Songpon Phothong",
    role: "Quality Assurance",
    agentName: "Songpon Phothong",
    email: "Songpon@robinhood.co.th",
    status: "Active",
  },
];
const STORAGE_KEY = QA_CURRENT_USER_STORAGE_KEY;
const REMEMBERED_USERNAME_KEY = "qa_remembered_username";
const PASSWORD_OVERRIDE_KEY = "qa_password_overrides";
const PASSWORD_RECORD_KEY = "qa_password_records";
const QA_THEME_STORAGE_KEY = "qa-dashboard:theme-v1";
const QA_CUSTOM_THEME_STORAGE_KEY = "qa-dashboard:custom-theme-v1";
const QA_THEME_USAGE_CACHE_KEY = "qa-dashboard:theme-usage-cache-v1";
function isCachedThemeUsageFresh(): boolean {
  try {
    return isThemeUsageReadFresh(window.localStorage.getItem(QA_THEME_USAGE_CACHE_KEY));
  } catch {
    return false; // Browser localStorage can be unavailable.
  }
}
type QaThemeCollectionId = "color" | "thai-lessons" | "character" | "festival" | "weekday" | "weather" | "special" | "line-drawing";
const QA_THEME_COLLECTION_IDS: QaThemeCollectionId[] = ["color", "thai-lessons", "character", "festival", "weekday", "weather", "special", "line-drawing"];
const QA_THEME_OPTIONS: QaThemeOption[] = [
  { id: "robinhood", label: "Robinhood Purple", swatches: ["#7027a9", "#4c1d78", "#d946a8"] },
  { id: "pink", label: "Pink Blossom", swatches: ["#db2777", "#9d174d", "#fb72b6"] },
  { id: "yellow", label: "Sunshine Yellow", swatches: ["#ca8a04", "#854d0e", "#facc15"] },
  { id: "lilac", label: "Lilac Sky", swatches: ["#7562bd", "#51449a", "#6da8ff"] },
  { id: "ocean", label: "Ocean Blue", swatches: ["#0877a6", "#155e75", "#38bdf8"] },
  { id: "emerald", label: "Emerald Mint", swatches: ["#0f8a78", "#115e59", "#5ee0b5"] },
  { id: "midnight", label: "Midnight Violet", swatches: ["#43308a", "#22164f", "#8b72ff"] },
  { id: "graphite", label: "Graphite Mono", swatches: ["#3f4653", "#20242c", "#8d96a5"] },
  { id: "textbook-train", label: "ตา-มา-รถ-ไฟ ป.1", swatches: ["#315e70", "#a65340", "#f1e4c5"], sceneImage: "/textbook-theme/landscape-watercolor-v2.jpg", description: "บทเรียนภาษาไทย ป.1 · รถไฟ คุณตา นักเรียน และภาพสีน้ำหนังสือเรียน" },
  { id: "kitty-pink", label: "Hello Kitty", swatches: ["#f472b6", "#be185d", "#fbcfe8"], patternImage: "/theme-kitty-pink.png", description: "Hello Kitty · โบว์และหัวใจ" },
  { id: "doraemon-blue", label: "Doraemon", swatches: ["#38bdf8", "#0369a1", "#facc15"], patternImage: "/theme-doraemon-blue.png", description: "Doraemon · กระดิ่ง เมฆ และดาว" },
  { id: "honey-bear", label: "Honey Bear", swatches: ["#fbbf24", "#92400e", "#fde68a"], patternImage: "/theme-honey-bear.png", description: "หมีน้ำผึ้ง · ผึ้งและดอกไม้" },
  { id: "bunny-melody", label: "My Melody", swatches: ["#fb7185", "#a21caf", "#fce7f3"], patternImage: "/theme-bunny-melody.png", description: "My Melody · หัวใจและดอกไม้" },
  { id: "froggy-green", label: "Keroppi", swatches: ["#4ade80", "#15803d", "#a7f3d0"], patternImage: "/theme-froggy-green.png", description: "Keroppi · ใบบัวและฟองน้ำ" },
  { id: "starry-cat", label: "Kuromi", swatches: ["#8b5cf6", "#312e81", "#f9a8d4"], patternImage: "/theme-starry-cat.png", description: "Kuromi · พระจันทร์และดาว" },
  ...SPECIAL_THEMES.map((theme) => ({ id: theme.id as QaThemeId, label: theme.label,
    swatches: theme.swatches as [string, string, string], sceneImage: theme.image, description: theme.description })),
  { id: LINE_DRAWING_THEME.id as QaThemeId, label: LINE_DRAWING_THEME.label, swatches: LINE_DRAWING_THEME.swatches as [string,string,string], sceneImage: LINE_DRAWING_THEME.image, description: LINE_DRAWING_THEME.description },
];
const INACTIVITY_LIMIT_MS = SESSION_INACTIVITY_MS;
const RECOVERY_RESTORE_HINT = "qa:owner-recovery:last-activity:v1";
const PERSONAL_RECOVERY_HINT = "qa:personal-recovery:username:v1";
const QA_SESSION_RESET_MARKER = "qa:session-reset:2026-12-10";
// This is only a hint to reverify the server cookie, never an authorization grant.
function recoveryRestoreHintIsRecent() {
  try { const last=Number(window.sessionStorage.getItem(RECOVERY_RESTORE_HINT)||0);return last>QA_SESSION_RESET_BEFORE_MS && last<=Date.now() && Date.now()-last<INACTIVITY_LIMIT_MS; } catch {return false;}
}
function clearRecoveryRestoreHint() { try {window.sessionStorage.removeItem(RECOVERY_RESTORE_HINT);window.sessionStorage.removeItem(PERSONAL_RECOVERY_HINT);} catch {} }
function personalRecoveryCandidate() { try { return recoveryRestoreHintIsRecent() ? window.sessionStorage.getItem(PERSONAL_RECOVERY_HINT) || "" : ""; } catch { return ""; } }
const WARNING_BEFORE_MS = 1 * 60 * 1000;
const WARNING_TIME_MS = INACTIVITY_LIMIT_MS - WARNING_BEFORE_MS;
// Match the existing production quota-protection cadence while also
// preventing hidden tabs, focus storms and concurrent validation requests.
// Central revocation checks can be delayed by up to fifteen minutes.
const SESSION_CHECK_INTERVAL_MS = 15 * 60 * 1000;
const SESSION_TOUCH_INTERVAL_MS = 30 * 60 * 1000;
const TEMP_PASSWORD_VALID_DAYS = 15;
const PERMANENT_PASSWORD_VALID_MONTHS = 6;

const PASSWORD_RESET_ADMIN_USERNAMES = new Set([
  "anucha",
  "krivut",
  "phrommarin",
  "songpon",
  "suphitcha",
]);

const PASSWORD_RESET_ADMIN_DISPLAY_NAMES = new Set([
  "anucha makundin",
  "krivut vongkampan",
  "phrommarin thaithorn",
  "songpon phothong",
  "suphitcha keawliam",
]);

const SONGKRAN_THEME_START = new Date(2026, 3, 1, 0, 0, 0);
const SONGKRAN_THEME_END = new Date(2026, 4, 25, 23, 59, 59);

const DEFAULT_BUILD_META: BuildMeta = {
  appName: "qa-dashboard",
  version: "1.0.0",
  displayVersion: "1.0.0",
  updatedAt: "16/04/2026 00:00:00",
  releaseLabel: "v1.0.0",
  author: "Songpon Phothong",
  buildNumber: 0,
  releaseNotesTitle: "Latest Updates",
  releaseNotes: ["Initial tracked release"],
  changedFiles: [],
  commitHash: "",
  commitMessage: "",
  timezone: "Asia/Bangkok",
};

const QA_DATA_REFRESH_STORAGE_KEY = "qa-dashboard-data-refresh-key";
const ACTIVE_TAB_SESSION_STORAGE_KEY = "qa-dashboard:active-tab-session";
const OPEN_WORKSPACE_TABS_SESSION_STORAGE_KEY = "qa-dashboard:open-workspace-tabs-v36";
const ACTIVE_WORKSPACE_TAB_SESSION_STORAGE_KEY = "qa-dashboard:active-workspace-tab-v36";
const SIDEBAR_GROUPS_SESSION_STORAGE_KEY = "qa-dashboard:sidebar-groups-v36";
const CENTRAL_EVALUATION_TEXT_LIMIT = 32000;

function readStoredQaTheme(): QaThemeId {
  try {
    const stored = window.localStorage.getItem(QA_THEME_STORAGE_KEY);
    // Special themes restore only after the current account's unlock has been checked.
    return !isSpecialTheme(stored) && !isLineDrawingTheme(stored) && QA_THEME_OPTIONS.some((theme) => theme.id === stored)
      ? stored as QaThemeId
      : "robinhood";
  } catch {
    return "robinhood";
  }
}
type QaThemeUsagePercent = Record<QaThemeCollectionId, number>;

function readThemeUsageCache(): QaThemeUsagePercent | null {
  try {
    const raw = window.localStorage.getItem(QA_THEME_USAGE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const values = parsed?.percent;
    if (!values) return null;
    return {
      color: Number(values.color) || 0,
      "thai-lessons": Number(values["thai-lessons"]) || 0,
      character: Number(values.character) || 0,
      festival: Number(values.festival) || 0,
      weekday: Number(values.weekday) || 0,
      weather: Number(values.weather) || 0,
      special: Number(values.special) || 0,
      "line-drawing": Number(values["line-drawing"]) || 0,
    };
  } catch {
    return null;
  }
}

function writeThemeUsageCache(percent: QaThemeUsagePercent) {
  try {
    window.localStorage.setItem(
      QA_THEME_USAGE_CACHE_KEY,
      JSON.stringify({ percent, updatedAt: new Date().toISOString() })
    );
  } catch {
    // Usage cache is optional; Firebase remains the source of truth.
  }
}

function themeCollectionFromProfile(row: any): QaThemeCollectionId {
  if (String(row?.themeId || row?.theme_id || "") === "textbook-train") return "thai-lessons";
  const storedCollection = String(row?.themeCollection || row?.theme_collection || "").trim().toLowerCase();
  if (QA_THEME_COLLECTION_IDS.includes(storedCollection as QaThemeCollectionId)) {
    return storedCollection as QaThemeCollectionId;
  }

  const preference = String(row?.themePreference || row?.theme_preference || "").trim();
  if (preference === "weather-auto") return "weather";
  if (preference === "weekday-auto" || /^weekday-/.test(preference)) return "weekday";

  const themeId = String(row?.themeId || row?.theme_id || "robinhood") as QaThemeId;
  if (isLineDrawingTheme(themeId)) return "line-drawing";
  if (isSpecialTheme(themeId)) return "special";
  return QA_THEME_OPTIONS.find((theme) => theme.id === themeId)?.patternImage ? "character" : "color";
}

function getCurrentThemePreferenceSnapshot(themeId: QaThemeId, fallbackPreference = "") {
  let customPreference = "";
  try {
    customPreference = window.localStorage.getItem(QA_CUSTOM_THEME_STORAGE_KEY) || "";
  } catch {
    customPreference = fallbackPreference;
  }

  const root = document.documentElement;
  const specialAllowed = root.dataset.qaSpecialUnlocked === "true";
  const activeLine = isLineDrawingTheme(themeId) && root.dataset.qaLineDrawingAllowed === "true" && !customPreference;
  if (isLineDrawingTheme(themeId) && !activeLine) themeId = "robinhood";
  const activeSpecial = specialAllowed && isSpecialTheme(themeId) && !customPreference;
  if (isSpecialTheme(themeId) && !specialAllowed) themeId = "robinhood";
  const collection: QaThemeCollectionId =
    activeLine ? "line-drawing" : activeSpecial
      ? "special"
      : themeId === "textbook-train" && !customPreference ? "thai-lessons"
      : root.dataset.qaWeatherCollection === "auto"
      ? "weather"
      : root.dataset.qaWeekdayCollection === "auto"
        ? "weekday"
        : QA_THEME_OPTIONS.find((theme) => theme.id === themeId)?.patternImage
          ? "character"
          : "color";

  return {
    themeId,
    themePreference: customPreference,
    themeCollection: collection,
  };
}

async function persistUserThemePreference(
  username: string,
  snapshot: ReturnType<typeof getCurrentThemePreferenceSnapshot>
) {
  const safeUsername = String(username || "").trim();
  if (!safeUsername) return;
  await setDoc(
    doc(firebaseDb, "qa_user_profiles", safeUsername),
    {
      themeId: snapshot.themeId,
      themePreference: snapshot.themePreference,
      themeCollection: snapshot.themeCollection,
      themeUpdatedAt: new Date().toISOString(),
      themeUpdatedAtServer: serverTimestamp(),
    },
    { merge: true }
  );
}

function useUserThemePreference(username: string | undefined, specialUsage: SpecialUsage, lineRelease: Pick<LineDrawingRelease, "allowed" | "ready"> = { allowed: false, ready: false }) {
  const [selectedTheme, setSelectedTheme] = useState<QaThemeId>(() => readStoredQaTheme());
  const [restoredForUser, setRestoredForUser] = useState("");
  const [appearanceRevision, setAppearanceRevision] = useState(0);
  const selectionRevisionRef = useRef(0);
  const accountEpochRef = useRef(0);
  const sessionPreferenceRef = useRef("");
  const lastSignatureRef = useRef("");
  const saveQueueRef = useRef(Promise.resolve());

  useEffect(() => {
    accountEpochRef.current += 1;
    setRestoredForUser("");
    lastSignatureRef.current = "";
    if (!username) {
      setSelectedTheme(readStoredQaTheme());
      return;
    }
    let cancelled = false, restored = false, loading = false;
    const selectionRevision = selectionRevisionRef.current;
    const restore = async () => {
      if (loading || restored) return;
      loading = true;
      try {
        const profileSnapshot = await getDoc(doc(firebaseDb, "qa_user_profiles", username));
        if (cancelled) return;
        const profile = profileSnapshot.data() || {};
        restoreCharacterCollection(username, profile);
        restoreLineDrawingCollection(username, profile);
        const storedThemeId = String(profile.themeId || profile.theme_id || "");
        const storedPreference = String(profile.themePreference || profile.theme_preference || "");
        const hasStoredTheme = QA_THEME_OPTIONS.some(theme => theme.id === storedThemeId);
        const allowed = !isSpecialTheme(storedThemeId) || hasSpecialThemeAccess(profile);

        // A choice made while the profile is loading takes precedence over that read.
        if (selectionRevisionRef.current === selectionRevision) {
          setSelectedTheme(hasStoredTheme && allowed ? storedThemeId as QaThemeId : readStoredQaTheme());
          sessionPreferenceRef.current = storedPreference === "weather-auto" || storedPreference === "weekday-auto" || /^weekday-/.test(storedPreference) ? storedPreference : "";
          try {
            if (storedPreference === "weather-auto" || storedPreference === "weekday-auto" || /^weekday-/.test(storedPreference)) {
              window.localStorage.setItem(QA_CUSTOM_THEME_STORAGE_KEY, storedPreference);
            } else if (hasStoredTheme) {
              window.localStorage.removeItem(QA_CUSTOM_THEME_STORAGE_KEY);
            }
          } catch { /* The runtime can still apply the preference for this session. */ }
          if (hasStoredTheme || storedPreference) {
            lastSignatureRef.current = [username, storedThemeId, storedPreference, themeCollectionFromProfile(profile)].join("|");
          }
        }
        restored = true;
        setRestoredForUser(username);
        setAppearanceRevision(revision => revision + 1);
      } catch (error) {
        // Never write a temporary default over an unread account preference.
        console.warn("User theme preference restore skipped", error);
      } finally { loading = false; }
    };
    void restore();
    window.addEventListener("online", restore);
    return () => { cancelled = true; accountEpochRef.current += 1; window.removeEventListener("online", restore); };
  }, [username]);

  useLayoutEffect(() => {
    document.documentElement.dataset.qaLineDrawingAllowed = lineRelease.allowed ? "true" : "false";
    document.documentElement.dataset.qaTheme = isLineDrawingTheme(selectedTheme) && !lineRelease.allowed ? "robinhood" : selectedTheme;
    // Initial rendering uses a safe fallback; only a restored account can replace storage.
    if (username && restoredForUser === username && !(isLineDrawingTheme(selectedTheme) && !lineRelease.allowed)) {
      try { window.localStorage.setItem(QA_THEME_STORAGE_KEY, selectedTheme); }
      catch { /* Theme still applies when storage is unavailable. */ }
    }
  }, [selectedTheme, username, restoredForUser, lineRelease.allowed]);

  useEffect(() => {
    if (username && restoredForUser === username && lineRelease.ready && !lineRelease.allowed && isLineDrawingTheme(selectedTheme)) setSelectedTheme("robinhood");
  }, [username, restoredForUser, lineRelease.ready, lineRelease.allowed, selectedTheme]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.qaSpecialUnlocked = username && specialUsage.ready && specialUsage.unlocked ? "true" : "false";
    const syncSkin = () => {
      const id = root.dataset.qaTheme || "";
      if (root.dataset.qaSpecialUnlocked === "true" && isSpecialTheme(id)) {
        if (root.dataset.qaSpecialTheme !== id) root.dataset.qaSpecialTheme = id;
      } else if (root.dataset.qaSpecialTheme) delete root.dataset.qaSpecialTheme;
    };
    syncSkin();
    const observer = new MutationObserver(syncSkin);
    observer.observe(root, { attributes: true, attributeFilter: ["data-qa-theme", "data-qa-special-unlocked"] });
    return () => { observer.disconnect(); delete root.dataset.qaSpecialTheme; root.dataset.qaSpecialUnlocked = "false"; };
  }, [username, specialUsage.ready, specialUsage.unlocked]);

  useEffect(() => {
    if (restoredForUser === username && specialUsage.ready && !specialUsage.unlocked && isSpecialTheme(selectedTheme)) {
      setSelectedTheme("robinhood");
    }
  }, [username, restoredForUser, specialUsage.ready, specialUsage.unlocked, selectedTheme]);

  useEffect(() => {
    if (!username || restoredForUser !== username) return;
    // Notify runtimes after React has committed the restored base theme to storage.
    window.dispatchEvent(new CustomEvent("qa-appearance-change", { detail: { preference: sessionPreferenceRef.current, restoredForUser: true } }));
  }, [username, restoredForUser, appearanceRevision]);

  useEffect(() => {
    if (!username || restoredForUser !== username) return;
    if (isLineDrawingTheme(selectedTheme) && !lineRelease.allowed) return;
    // A temporary rendering fallback is never a new preference for a Special theme.
    if (isSpecialTheme(selectedTheme) && (!specialUsage.ready || !specialUsage.unlocked)) return;
    let cancelled = false;
    let timer: ReturnType<typeof window.setTimeout> | undefined;
    const sync = (event?: Event) => {
      const preference = (event as CustomEvent | undefined)?.detail?.preference;
      if (typeof preference === "string") sessionPreferenceRef.current = preference;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (cancelled) return;
        const snapshot = getCurrentThemePreferenceSnapshot(selectedTheme, sessionPreferenceRef.current);
        const signature = [username, snapshot.themeId, snapshot.themePreference, snapshot.themeCollection].join("|");
        if (lastSignatureRef.current === signature) return;
        lastSignatureRef.current = signature;
        const accountEpoch = accountEpochRef.current;
        saveQueueRef.current = saveQueueRef.current.then(async () => {
          if (accountEpochRef.current !== accountEpoch) return;
          try {
            await persistUserThemePreference(username, snapshot);
            window.dispatchEvent(new Event("qa-theme-usage-updated"));
          } catch (error) {
            if (accountEpochRef.current === accountEpoch && lastSignatureRef.current === signature) lastSignatureRef.current = "";
            console.warn("User theme preference save skipped", error);
          }
        });
      }, 0);
    };
    window.addEventListener("qa-appearance-change", sync);
    window.addEventListener("online", sync);
    sync();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("qa-appearance-change", sync);
      window.removeEventListener("online", sync);
    };
  }, [username, restoredForUser, selectedTheme, specialUsage.ready, specialUsage.unlocked, appearanceRevision, lineRelease.allowed]);

  const selectTheme = (themeId: QaThemeId) => {
    if (isLineDrawingTheme(themeId) && !lineRelease.allowed) return;
    if (isSpecialTheme(themeId) && (!specialUsage.ready || !specialUsage.unlocked)) return;
    selectionRevisionRef.current += 1;
    sessionPreferenceRef.current = "";
    try {
      window.localStorage.setItem(QA_THEME_STORAGE_KEY, themeId);
      window.localStorage.removeItem(QA_CUSTOM_THEME_STORAGE_KEY);
    } catch {}
    setSelectedTheme(themeId);
    setAppearanceRevision(revision => revision + 1);
  };
  return [isLineDrawingTheme(selectedTheme) && !lineRelease.allowed ? "robinhood" as QaThemeId : selectedTheme, selectTheme, Boolean(username) && restoredForUser === username && !(isLineDrawingTheme(selectedTheme) && !lineRelease.allowed && !lineRelease.ready), sessionPreferenceRef.current] as const;
}

const VALID_APP_TABS = new Set<AppTab>([
  "dashboard",
  "qa-sparks",
  "appeal",
  "create-evaluation",
  "pre-test",
  "training-attendance",
  "schedule",
  "appeal-requests",
  "appeal-override",
  "task-inbox",
  "team-chat",
  "call-history",
  "summary",
  "report-center",
  "weekly-operations",
  "signature-center",
  "presentation-builder",
  "coaching",
  "rubric",
  "terms",
  "terms-management",
  "user-guide",
  "usage-log",
  "user-roles",
]);

function normalizeAppTab(value: string | null | undefined): AppTab | "" {
  const normalized = String(value || "").trim();
  return VALID_APP_TABS.has(normalized as AppTab) ? (normalized as AppTab) : "";
}

function normalizeUserAdminSection(value: unknown): UserAdminSection {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "users" || normalized === "roles" || normalized === "maintenance"
    ? normalized
    : "maintenance";
}

const VALID_WORKSPACE_TAB_KEYS = new Set<WorkspaceTabKey>([
  ...Array.from(VALID_APP_TABS),
  "case-detail",
]);

const WORKSPACE_TAB_LABELS: Record<AppTab | "case-detail", string> = {
  dashboard: "QA Dashboard",
  "qa-sparks": "QA Sparks",
  "case-detail": "Cases",
  appeal: "Appeal Cases",
  "create-evaluation": "Evaluate",
  "pre-test": "Pre-Test",
  "training-attendance": "Training",
  schedule: "SCH",
  "appeal-requests": "Appeal Review",
  "appeal-override": "Late Appeal",
  "task-inbox": "Inbox",
  "team-chat": "Chat",
  "call-history": "Calls",
  summary: "Analytics",
  "report-center": "Report Center",
  "weekly-operations": "Weekly Operations Review",
  "signature-center": "Signatures",
  "presentation-builder": "QA Slides",
  coaching: "Coaching",
  rubric: "Rubrics",
  "terms": "Terms & Acknowledgements",
  "terms-management": "T&C Management",
  "user-guide": "คู่มือการใช้งาน",
  "usage-log": "Login Log",
  "user-roles": "Administration",
};

function buildCaseWorkspaceKey(caseId: string, agentName = ""): CaseWorkspaceTabKey {
  const safeCaseId = String(caseId || "").trim();
  const safeAgent = String(agentName || "").trim();
  return `case:${encodeURIComponent(safeCaseId)}|${encodeURIComponent(safeAgent)}` as CaseWorkspaceTabKey;
}

function parseCaseWorkspaceKey(value: unknown) {
  const normalized = String(value || "");
  if (!normalized.startsWith("case:")) return { caseId: "", agentName: "" };
  const payload = normalized.slice(5);
  const separatorIndex = payload.indexOf("|");
  const encodedCaseId = separatorIndex >= 0 ? payload.slice(0, separatorIndex) : payload;
  const encodedAgent = separatorIndex >= 0 ? payload.slice(separatorIndex + 1) : "";
  try {
    return {
      caseId: decodeURIComponent(encodedCaseId || ""),
      agentName: decodeURIComponent(encodedAgent || ""),
    };
  } catch {
    return { caseId: encodedCaseId, agentName: encodedAgent };
  }
}

function isCaseWorkspaceTabKey(value: unknown): value is CaseWorkspaceTabKey {
  return String(value || "").startsWith("case:") && Boolean(parseCaseWorkspaceKey(value).caseId);
}

function normalizeWorkspaceTabKey(value: unknown): WorkspaceTabKey | "" {
  const normalized = String(value || "").trim();
  if (isCaseWorkspaceTabKey(normalized)) return normalized as CaseWorkspaceTabKey;
  return VALID_WORKSPACE_TAB_KEYS.has(normalized as AppTab | "case-detail")
    ? (normalized as AppTab | "case-detail")
    : "";
}

function getCurrentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

const DASHBOARD_SELECTED_MONTH_SESSION_KEY = "qa_case_selected_month_v134";
const DASHBOARD_CALENDAR_MONTH_SESSION_KEY = "qa_dashboard_calendar_month_v169";

function getInitialDashboardMonthKey() {
  const currentMonthKey = getCurrentMonthKey();
  if (typeof window === "undefined") return currentMonthKey;

  const storedCalendarMonth = window.sessionStorage.getItem(DASHBOARD_CALENDAR_MONTH_SESSION_KEY);
  const storedSelectedMonth = window.sessionStorage.getItem(DASHBOARD_SELECTED_MONTH_SESSION_KEY) || "";

  if (storedCalendarMonth !== currentMonthKey) {
    writeSessionStorageSafely(DASHBOARD_CALENDAR_MONTH_SESSION_KEY, currentMonthKey);
    writeSessionStorageSafely(DASHBOARD_SELECTED_MONTH_SESSION_KEY, currentMonthKey);
    writeSessionStorageSafely("qa_case_selected_year_v163", currentMonthKey.slice(0, 4));
    writeSessionStorageSafely("qa_case_selected_week_v134", "all");
    writeSessionStorageSafely("qa_analytics_selected_month_v134", currentMonthKey);
    writeSessionStorageSafely("qa_analytics_selected_week_v134", "all");
    writeSessionStorageSafely("qa_analytics_mode_v134", "monthly");
    writeSessionStorageSafely("qa_analytics_periods_v134", "[]");
    return currentMonthKey;
  }

  return /^\d{4}-\d{2}$/.test(storedSelectedMonth) || storedSelectedMonth === "all"
    ? storedSelectedMonth
    : currentMonthKey;
}

function formatWorkSimNumber(value: unknown) {
  const digits = String(value || "").replace(/\D+/g, "");
  if (!digits) return "—";
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 9) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  }
  return digits;
}

function SidebarGlyph({ name }: { name: string }) {
  const festival = useFestivalTheme();
  const textbook = useTextbookTheme();
  if (festival && !["key", "logout"].includes(name)) return <FestivalIcon themeId={festival.id} kind={name} className="h-5 w-5 shrink-0" />;
  if (textbook && !festival) return <TextbookIcon kind={name} className="h-5 w-5 shrink-0" />;
  const paths: Record<string, string> = {
    dashboard: "M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z",
    chart: "M4 19V9 M10 19V5 M16 19v-7 M2 19h20",
    document: "M6 3h9l3 3v15H6z M14 3v4h4 M9 12h6 M9 16h6",
    add: "M12 5v14 M5 12h14",
    queue: "M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5",
    appeal: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
    target: "M12 3v3 M12 18v3 M3 12h3 M18 12h3 M8 8a6 6 0 1 0 8 8",
    chat: "M4 5h16v11H8l-4 4z M8 9h8 M8 12h5",
    check: "M5 3h14v18H5z M8 12l3 3 5-6",
    list: "M4 6h16 M4 12h16 M4 18h16",
    presentation: "M3 3h18v14H3z M8 21l4-4 4 4 M8 8h8 M8 12h5",
    signature: "M3 17c3-6 5-10 7-10 3 0-1 9 2 9 2 0 3-5 5-5 1 0 0 4 4 4 M3 21h18",
    phone: "M5 4h4l2 5-3 2c2 4 4 6 8 8l2-3 3 2v3c0 1-1 2-2 2C10 21 3 14 3 6c0-1 1-2 2-2z",
    users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M3 21c0-5 2-8 6-8s6 3 6 8 M17 7h4 M19 5v4",
    clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2",
    key: "M8 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M10 13l8-8 2 2-2 2 2 2-3 3-2-2-3 3",
    theme: "M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h3a6 6 0 0 0-3-9z",
    gift: "M3 9h18v12H3z M2 6h20v4H2z M12 6v15 M12 6c-5 0-6-1.5-5-3s5 0 5 3z M12 6c5 0 6-1.5 5-3s-5 0-5 3z",
    logout: "M10 4H4v16h6 M14 8l4 4-4 4 M18 12H9",
  };
  return <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.document} /></svg>;
}

function compactCentralStoreText(value: unknown, fallback = "") {
  const text = String(value ?? fallback ?? "");
  if (text.length <= CENTRAL_EVALUATION_TEXT_LIMIT) return text;
  return `${text.slice(0, CENTRAL_EVALUATION_TEXT_LIMIT)}... [truncated for central storage]`;
}

function compactCentralEvidenceUrl(value: unknown, index: number) {
  const text = String(value || "").trim();
  if (!text) return "";
  const label = `Attached evidence ${index + 1}`;

  if (/^data:/i.test(text)) {
    const mime = text.slice(5, text.indexOf(";") > 5 ? text.indexOf(";") : 40);
    return `${label} (${mime || "local file"})`;
  }

  if (/^blob:/i.test(text)) return `${label} (browser local preview)`;
  if (text.length > CENTRAL_EVALUATION_TEXT_LIMIT) return `${label} (${text.slice(0, 160)}...)`;
  return text;
}

function compactCentralEvidenceUrls(values: unknown) {
  if (!Array.isArray(values)) return [];
  return values.map(compactCentralEvidenceUrl).filter(Boolean);
}

function compactCentralRawPreview(
  value: Record<string, string | number> | undefined,
  compactEvidenceUrls: string[]
) {
  const preview = value || {};
  return Object.fromEntries(
    Object.entries(preview).map(([key, rawValue]) => {
      if (typeof rawValue === "number") return [key, rawValue];
      const normalizedKey = key.toLowerCase();
      if (
        compactEvidenceUrls.length &&
        (normalizedKey.includes("image") ||
          normalizedKey.includes("evidence") ||
          normalizedKey.includes("pdf") ||
          normalizedKey.includes("url"))
      ) {
        return [key, compactEvidenceUrls.join("\n")];
      }
      return [key, compactCentralStoreText(rawValue)];
    })
  ) as Record<string, string | number>;
}

const DEFAULT_MAINTENANCE_STATE: MaintenanceState = {
  enabled: false,
  message: "QA Dashboard is under maintenance. Please try again later.",
  updatedAt: "",
  updatedBy: "",
};
const MAINTENANCE_POLL_INTERVAL_MS = 5 * 60 * 1000;
const INBOX_POLL_INTERVAL_MS = 15 * 60 * 1000;
const PASSWORD_RESET_POLL_INTERVAL_MS = 5 * 60 * 1000;
const USER_ACCESS_EVENT_TYPES = [
  "user_role_updated",
  "user_profile_saved",
  "role_permissions_saved",
];
const PASSWORD_EVENT_TYPES = [
  "password_reset_request",
  "password_reset_approved",
  "password_reset_rejected",
  "password_changed",
];
const INBOX_EVENT_TYPES = [
  "appeal_request_submitted",
  "appeal_request_reviewed",
  "appeal_request_reset",
  "appeal_case_override_added",
  "appeal_case_override_removed",
  "qa_evaluation_submitted",
  ...PASSWORD_EVENT_TYPES,
];
const CHAT_EVENT_TYPES = [
  "user_presence",
  "chat_message",
  "chat_message_edited",
  "chat_message_deleted",
  "chat_call_invite",
  "chat_call_response",
  "chat_call_ended",
  "chat_webrtc_signal",
];
// Disable the optional Team Chat / Call background Firestore polling by default.
// Re-enable only by setting VITE_QA_TEAM_CHAT_ENABLED=1 after migrating chat off Firestore.
// QA case chat transcripts and call logs are separate and remain untouched.
const CHAT_FEATURE_ENABLED = import.meta.env.VITE_QA_TEAM_CHAT_ENABLED === "1";
const CHAT_SUPABASE_POLLING_ENABLED = CHAT_FEATURE_ENABLED && CHAT_EVENT_TYPES.some((eventType) => !isUsageLogEventTypeDisabled(eventType));

type PasswordResetRequest = {
  requestId: string;
  username: string;
  displayName: string;
  email: string;
  requestedAt: string;
  status: "Pending" | "Approved" | "Rejected";
  tempPassword?: string;
};

type PasswordRecord = {
  password: string;
  kind: "temporary" | "permanent" | "legacy";
  issuedAt: string;
  expiresAt: string;
  eventType: string;
};

type InboxTaskItem = {
  id: string;
  type: "appeal-discussion" | "appeal" | "appeal-result" | "appeal-override" | "password" | "evaluation" | "coaching";
  title: string;
  description: string;
  badge: string;
  count: number;
  unread: boolean;
  actionLabel: string;
  appealRequestId?: string;
  caseId?: string;
  agentName?: string;
  mailTemplate?: {
    subject: string;
    to: string;
    from: string;
    status: string;
    body: string[];
    footer?: string;
  };
};

const INBOX_READ_KEY = "qa_inbox_read_tasks";
const CHAT_READ_KEY = "qa_chat_read_at";
const PASSWORD_EXPIRY_WARNING_DAYS = 30;
const ONLINE_USER_WINDOW_MS = 90 * 1000;
const CHAT_CALL_TIMEOUT_MS = 45 * 1000;
const CHAT_HISTORY_RESET_AT = "2026-05-15T10:40:51+07:00";
const V8_EFFECTIVE_FILE_NAME = "QA_Score_Dashboard_byDao_V8.xlsx";
let v8EffectiveRowsCache: Promise<unknown[][] | null> | null = null;

const ROLE_OPTIONS: UserRole[] = ["Admin Live Chat", "Virtual Rider", "Senior", "Supervisor", "Quality Assurance"];

const PERMISSION_KEYS: RolePermissionKey[] = [
  "viewDashboard",
  "viewAgentsInOverview",
  "viewAllAgents",
  "viewSummary",
  "viewCoaching",
  "viewAppeal",
  "submitAppeal",
  "reviewAppeals",
  "appealOverride",
  "viewRubric",
  "manageRubric",
  "createEvaluation",
  "takePreTest",
  "managePreTest",
  "viewPreTestResults",
  "resetPreTestRetake",
  "exportPreTestResults",
  "viewTrainingCheckIn",
  "viewTrainingAttendance",
  "checkInTrainingSelf",
  "manageTrainingSessions",
  "manageTrainingRoster",
  "manualUpdateTrainingAttendance",
  "exportTrainingAttendance",
  "viewUsageLog",
  "exportPdf",
  "generateAllCasePdf",
  ...WORKSPACE_PERMISSION_KEYS as RolePermissionKey[],
  "exportAppealRawdata",
  "viewUserDirectory",
  "viewAllTeams",
  "viewOwnTeam",
  "qaEvaluationTarget",
  "manageUsers",
  "manageTeams",
  "manageRoles",
  "resetPassword",
  "manageMaintenance",
];

const DEFAULT_TEAM_ASSIGNMENTS: Record<string, { teamLead: string; teamName: string }> = {
  songpon: { teamLead: "Preeyapat Rujum", teamName: "Preeyapat Team" },
};

const ROLE_PERMISSION_DEFAULTS: Record<string, RolePermissions> = {
  "Admin Live Chat": {
    ...defaultWorkspacePermissions("Admin Live Chat"),
    viewDashboard: true,
    viewAgentsInOverview: false,
    viewAllAgents: false,
    viewSummary: true,
    viewCoaching: false,
    viewAppeal: true,
    submitAppeal: true,
    reviewAppeals: false,
    appealOverride: false,
    viewRubric: true,
    manageRubric: false,
    createEvaluation: true,
    takePreTest: true,
    managePreTest: false,
    viewPreTestResults: false,
    resetPreTestRetake: false,
    exportPreTestResults: false,
    viewTrainingCheckIn: true,
    viewTrainingAttendance: true,
    checkInTrainingSelf: true,
    manageTrainingSessions: false,
    manageTrainingRoster: false,
    manualUpdateTrainingAttendance: false,
    exportTrainingAttendance: false,
    viewUsageLog: false,
    exportPdf: false,
    generateAllCasePdf: false,
    exportAppealRawdata: false,
    viewUserDirectory: false,
    viewAllTeams: false,
    viewOwnTeam: true,
    qaEvaluationTarget: true,
    manageUsers: false,
    manageTeams: false,
    manageRoles: false,
    resetPassword: false,
    manageMaintenance: false,
    useTeamChat: true,
  },
  "Virtual Rider": {
    ...defaultWorkspacePermissions("Virtual Rider"),
    viewDashboard: true,
    viewAgentsInOverview: false,
    viewAllAgents: false,
    viewSummary: true,
    viewCoaching: false,
    viewAppeal: true,
    submitAppeal: true,
    reviewAppeals: false,
    appealOverride: false,
    viewRubric: true,
    manageRubric: false,
    createEvaluation: true,
    takePreTest: true,
    managePreTest: false,
    viewPreTestResults: false,
    resetPreTestRetake: false,
    exportPreTestResults: false,
    viewTrainingCheckIn: true,
    viewTrainingAttendance: true,
    checkInTrainingSelf: true,
    manageTrainingSessions: false,
    manageTrainingRoster: false,
    manualUpdateTrainingAttendance: false,
    exportTrainingAttendance: false,
    viewUsageLog: false,
    exportPdf: false,
    generateAllCasePdf: false,
    exportAppealRawdata: false,
    viewUserDirectory: false,
    viewAllTeams: false,
    viewOwnTeam: true,
    qaEvaluationTarget: true,
    manageUsers: false,
    manageTeams: false,
    manageRoles: false,
    resetPassword: false,
    manageMaintenance: false,
    useTeamChat: true,
  },
  Senior: {
    ...defaultWorkspacePermissions("Senior"),
    viewDashboard: true,
    viewAgentsInOverview: false,
    viewAllAgents: true,
    viewSummary: true,
    viewCoaching: true,
    viewAppeal: true,
    submitAppeal: true,
    reviewAppeals: false,
    appealOverride: false,
    viewRubric: true,
    manageRubric: false,
    createEvaluation: true,
    takePreTest: true,
    managePreTest: false,
    viewPreTestResults: false,
    resetPreTestRetake: false,
    exportPreTestResults: false,
    viewTrainingCheckIn: true,
    viewTrainingAttendance: true,
    checkInTrainingSelf: true,
    manageTrainingSessions: false,
    manageTrainingRoster: false,
    manualUpdateTrainingAttendance: false,
    exportTrainingAttendance: false,
    viewUsageLog: false,
    exportPdf: true,
    generateAllCasePdf: false,
    exportAppealRawdata: false,
    viewUserDirectory: false,
    viewAllTeams: true,
    viewOwnTeam: true,
    qaEvaluationTarget: true,
    manageUsers: false,
    manageTeams: false,
    manageRoles: false,
    resetPassword: false,
    manageMaintenance: false,
    useTeamChat: true,
  },
  Supervisor: {
    ...defaultWorkspacePermissions("Supervisor"),
    viewDashboard: true,
    viewAgentsInOverview: false,
    viewAllAgents: true,
    viewSummary: true,
    viewCoaching: true,
    viewAppeal: true,
    submitAppeal: true,
    reviewAppeals: true,
    appealOverride: true,
    viewRubric: true,
    manageRubric: false,
    createEvaluation: true,
    takePreTest: true,
    managePreTest: true,
    viewPreTestResults: true,
    resetPreTestRetake: true,
    exportPreTestResults: true,
    viewTrainingCheckIn: true,
    viewTrainingAttendance: true,
    checkInTrainingSelf: true,
    manageTrainingSessions: true,
    manageTrainingRoster: true,
    manualUpdateTrainingAttendance: true,
    exportTrainingAttendance: true,
    viewUsageLog: false,
    exportPdf: true,
    generateAllCasePdf: false,
    exportAppealRawdata: true,
    viewUserDirectory: false,
    viewAllTeams: true,
    viewOwnTeam: true,
    qaEvaluationTarget: true,
    manageUsers: false,
    manageTeams: false,
    manageRoles: false,
    resetPassword: true,
    manageMaintenance: false,
    useTeamChat: true,
  },
  "Quality Assurance": {
    ...(Object.fromEntries(PERMISSION_KEYS.map((key) => [key, true])) as RolePermissions),
    qaEvaluationTarget: false,
  },
};

function getDefaultRolePermissions(role: UserRole): RolePermissions {
  const normalizedRole = normalizeRoleName(role);
  return {
    ...ROLE_PERMISSION_DEFAULTS["Admin Live Chat"],
    ...(ROLE_PERMISSION_DEFAULTS[normalizedRole] || {}),
    ...defaultWorkspacePermissions(normalizedRole),
    // SKY CC is a separate head-office role, not a QA evaluation target.
    ...(normalizedRole === "SKY CC" ? { qaEvaluationTarget: false } : {}),
  };
}

function normalizeRoleName(value: unknown): UserRole {
  const roleName = String(value || "").trim();
  const normalized = roleName.toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
  if (normalized === "agent" || normalized === "admin live chat") return "Admin Live Chat";
  if (normalized === "sky cc") return "SKY CC";
  if (normalized === "virtual rider") return "Virtual Rider";
  if (normalized === "senior") return "Senior";
  if (normalized === "supervisor") return "Supervisor";
  if (normalized === "quality assurance" || normalized === "qa") return "Quality Assurance";
  if (
    normalized === "head of operation and customer fulfillment" ||
    normalized === "department head"
  ) return "Department Head";
  return roleName;
}

// data-restore-original-role-agent-scope-v132
function isSelfOnlyAgentScopeRole(role: unknown) {
  const normalized = String(role || "")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");

  return (
    normalized === "admin live chat" ||
    normalized === "admin" ||
    normalized === "damin" ||
    normalized === "agent"
  );
}

function roleHasAllAgentScope(role: unknown) {
  return !isSelfOnlyAgentScopeRole(role);
}

function buildRolePermissionOverrides(logs: UsageLogEvent[]) {
  const permissionMap: RolePermissionMap = {};
  const savedRoles = new Set<string>();

  ROLE_OPTIONS.forEach((role) => {
    permissionMap[role] = getDefaultRolePermissions(role);
  });

  logs.forEach((item) => {
    if (item.event_type !== "role_permissions_saved") return;
    const roleName = normalizeRoleName(item.details?.roleName);
    const permissions = item.details?.permissions;
    const normalizedRole = roleName.toLowerCase();
    if (savedRoles.has(normalizedRole)) return;
    if (!roleName || !permissions || typeof permissions !== "object") return;
    savedRoles.add(normalizedRole);

    const current = permissionMap[roleName] || getDefaultRolePermissions(roleName);
    const next = { ...current };
    PERMISSION_KEYS.forEach((key) => {
      const value = (permissions as Record<string, unknown>)[key];
      if (typeof value === "boolean") next[key] = value;
    });
    permissionMap[roleName] = roleName === "Quality Assurance"
      ? { ...next, viewUserDirectory: true, viewAllTeams: true, viewOwnTeam: true, qaEvaluationTarget: false, manageUsers: true, manageTeams: true, manageRoles: true, manageRubric: true, manageMaintenance: true }
      : next;
  });

  return permissionMap;
}

function hasRolePermission(user: CurrentUser | null, permissions: RolePermissionMap, key: RolePermissionKey) {
  if (!user) return false;
  if (user.personalRecovery) return key === "viewQaSparks" || (user.recoveryGrant?.scope === "all" && ["viewAllAgents","viewAgentsInOverview"].includes(key));
  if (user.draftOnly) return ["createEvaluation","viewAgentsInOverview","viewAllAgents","viewAllTeams","viewOwnTeam","viewSummary","viewQaSparks"].includes(key);
  const displayName = String(user.displayName || "").trim().toLowerCase();
  const username = String(user.username || "").trim().toLowerCase();

  const withIndividual = (roleValue: boolean) => effectiveIndividualPermission(user, permissions[INDIVIDUAL_PERMISSION_CONTEXT], key, roleValue);
  // Explicit workspace settings also apply to the system owner; role eligibility cannot be widened.
  if (WORKSPACE_PERMISSION_KEYS.includes(key)) return withIndividual(effectiveWorkspacePermission(user.role, key, permissions[user.role]));
  if (key === "generateAllCasePdf" || key === "exportAppealRawdata") return withIndividual(Boolean((permissions[user.role] || getDefaultRolePermissions(user.role))[key]));
  if (key === "viewAllAgents" || key === "viewAgentsInOverview") {
    return roleHasAllAgentScope(user.role);
  }

  if (user.role === "Quality Assurance" && (displayName === "songpon phothong" || username === "songpon")) return withIndividual(true);
  return withIndividual(Boolean((permissions[user.role] || getDefaultRolePermissions(user.role))[key]));
}

function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && value.trim().length > 0;
}

function canAccessCoaching(user: CurrentUser | null) {
  if (!user) return false;
  const displayName = String(user.displayName || "").trim().toLowerCase();
  const username = String(user.username || "").trim().toLowerCase();
  return (user.role === "Supervisor" || user.role === "Quality Assurance") && (displayName === "songpon phothong" || username === "songpon");
}

function canAccessUsageLog(user: CurrentUser | null) {
  if (!user) return false;
  const displayName = String(user.displayName || "").trim().toLowerCase();
  const username = String(user.username || "").trim().toLowerCase();
  return (user.role === "Supervisor" || user.role === "Quality Assurance") && (displayName === "songpon phothong" || username === "songpon");
}

function canAccessPasswordResetAdmin(user: CurrentUser | null) {
  if (!user) return false;
  const displayName = String(user.displayName || "").trim().toLowerCase();
  const username = String(user.username || "").trim().toLowerCase();
  return (user.role === "Supervisor" || user.role === "Quality Assurance") && (PASSWORD_RESET_ADMIN_USERNAMES.has(username) || PASSWORD_RESET_ADMIN_DISPLAY_NAMES.has(displayName));
}

function canAccessAppealRequests(user: CurrentUser | null) {
  if (!user) return false;
  const displayName = String(user.displayName || "").trim().toLowerCase();
  const username = String(user.username || "").trim().toLowerCase();
  return (user.role === "Supervisor" || user.role === "Quality Assurance") && (displayName === "songpon phothong" || username === "songpon");
}

function canAccessUserRoleAdmin(user: CurrentUser | null) {
  if (!user) return false;
  const displayName = String(user.displayName || "").trim().toLowerCase();
  const username = String(user.username || "").trim().toLowerCase();
  return user.role === "Quality Assurance" && (displayName === "songpon phothong" || username === "songpon");
}

function canBypassMaintenance(user: CurrentUser | null) {
  return canAccessUserRoleAdmin(user);
}

function isSongkranThemeActive() {
  return false;
}

function normalizeInboxText(value: unknown) {
  return String(value ?? "")
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function compactInboxText(value: unknown) {
  return normalizeInboxText(value).replace(/[^a-z0-9]/g, "");
}

function buildInboxHeaderHelper(headerRow: unknown[]) {
  const map = new Map<string, number[]>();
  headerRow.forEach((header, index) => {
    const key = normalizeInboxText(header);
    if (!key) return;
    const current = map.get(key) || [];
    current.push(index);
    map.set(key, current);
  });

  const getValue = (row: unknown[], headerName: string, fallback: unknown = null) => {
    const indexes = map.get(normalizeInboxText(headerName));
    if (!indexes?.length) return fallback;
    for (const index of indexes) {
      const value = row[index];
      if (value !== null && value !== undefined && value !== "") return value;
    }
    return fallback;
  };

  const getLastValue = (row: unknown[], headerName: string, fallback: unknown = null) => {
    const indexes = map.get(normalizeInboxText(headerName));
    if (!indexes?.length) return fallback;
    for (let i = indexes.length - 1; i >= 0; i -= 1) {
      const value = row[indexes[i]];
      if (value !== null && value !== undefined && value !== "") return value;
    }
    return fallback;
  };

  return { getValue, getLastValue };
}

function excelInboxDateToJSDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    return new Date(parsed.y, parsed.m - 1, parsed.d, parsed.H || 0, parsed.M || 0, parsed.S || 0);
  }
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatInboxDate(value: unknown) {
  const date = excelInboxDateToJSDate(value);
  if (!date) return String(value || "").trim();
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
}

function formatInboxDateTime(value: unknown) {
  const date = excelInboxDateToJSDate(value);
  if (!date) return String(value || "").trim();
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

function getInboxWeekLabel(row: unknown[], helper: ReturnType<typeof buildInboxHeaderHelper>) {
  const weekLabel = String(helper.getValue(row, "Week Label", "") || "").trim();
  if (weekLabel) return weekLabel;
  const weekStart = helper.getValue(row, "Week Start", "");
  const weekEnd = helper.getValue(row, "Week End", "");
  const startLabel = formatInboxDate(weekStart);
  const endLabel = formatInboxDate(weekEnd);
  return startLabel && endLabel ? `${startLabel} - ${endLabel}` : "-";
}

function scoreToInboxGrade(score: number, auditDate: unknown): string {
  const date = excelInboxDateToJSDate(auditDate);
  const monthKey = date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}` : "unknown";
  return scoreToGrade(score, monthKey);
}

function isInboxSamePerson(a: unknown, b: unknown) {
  const left = compactInboxText(a);
  const right = compactInboxText(b);
  return Boolean(left && right && (left === right || left.includes(right) || right.includes(left)));
}

function isInboxCaseOwner(currentUser: CurrentUser, agentName: string, account?: UserAccount) {
  return [currentUser.username, currentUser.displayName, currentUser.agentName, account?.username, account?.displayName, account?.agentName]
    .filter(Boolean)
    .some((identity) => isInboxSamePerson(identity, agentName));
}

async function buildV8CaseUploadInboxTasks(
  currentUser: CurrentUser,
  effectiveUserAccounts: UserAccount[],
  readIds: string[]
): Promise<InboxTaskItem[]> {
  try {
    if (!v8EffectiveRowsCache) {
      v8EffectiveRowsCache = fetch(`/${V8_EFFECTIVE_FILE_NAME}`, { cache: "force-cache" })
        .then(async (response) => {
          if (!response.ok) return null;
          const buffer = await response.arrayBuffer();
          const workbook = XLSX.read(buffer, { type: "array", cellDates: false });
          const sheet = workbook.Sheets["Effective_Data"];
          if (!sheet) return null;
          return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null, raw: true });
        })
        .catch(() => null);
    }

    const rows = await v8EffectiveRowsCache;
    if (!rows?.length) return [];
    const headerIndex = rows.findIndex((row) => {
      const normalized = row.map((value) => normalizeInboxText(value));
      return normalized.includes("agent name") && normalized.includes("case id") && normalized.includes("final score");
    });
    if (headerIndex < 0) return [];

    const helper = buildInboxHeaderHelper(rows[headerIndex]);
    const dataRows = rows.slice(headerIndex + 1).filter((row) => helper.getValue(row, "Case ID") && helper.getValue(row, "Agent Name"));
    const weekEntries = dataRows
      .map((row) => ({
        label: getInboxWeekLabel(row, helper),
        startTime: excelInboxDateToJSDate(helper.getValue(row, "Week Start", ""))?.getTime() || 0,
      }))
      .filter((item) => item.label && item.label !== "-")
      .sort((a, b) => a.startTime - b.startTime || a.label.localeCompare(b.label));
    const latestWeekLabel = weekEntries.length ? weekEntries[weekEntries.length - 1].label : "";
    if (!latestWeekLabel) return [];

    const currentAccount = effectiveUserAccounts.find((account) =>
      [account.username, account.displayName, account.agentName].some((identity) => isInboxSamePerson(identity, currentUser.username))
    );
    const seenCaseIds = new Set<string>();

    return dataRows
      .filter((row) => getInboxWeekLabel(row, helper) === latestWeekLabel)
      .map((row) => {
        const caseId = String(helper.getValue(row, "Case ID", "") || "").trim();
        const agentName = String(helper.getValue(row, "Agent Name", "") || "").trim();
        const auditDate = helper.getValue(row, "Audit Date", "");
        const finalScore = Number(helper.getLastValue(row, "Final Score", 0) || 0);
        const grade = scoreToInboxGrade(finalScore, auditDate);
        return { row, caseId, agentName, auditDate, finalScore, grade };
      })
      .filter((item) => {
        if (!item.caseId || !isInboxCaseOwner(currentUser, item.agentName, currentAccount)) return false;
        const key = item.caseId.toLowerCase();
        if (seenCaseIds.has(key)) return false;
        seenCaseIds.add(key);
        return true;
      })
      .map((item) => {
        const scoreText = Number.isFinite(item.finalScore) ? item.finalScore.toFixed(2) : "-";
        const id = `v8-new-case-${latestWeekLabel}-${item.caseId}-${scoreText}`;
        return {
          id,
          type: "evaluation",
          title: `New QA case uploaded: ${item.caseId}`,
          description: `A new QA result for week ${latestWeekLabel} is ready. Score ${scoreText}/100, Grade ${item.grade}.`,
          badge: "New Case",
          count: 1,
          unread: !readIds.includes(id),
          actionLabel: "Open case detail",
          caseId: item.caseId,
          agentName: item.agentName,
          mailTemplate: {
            subject: `New QA case uploaded: ${item.caseId}`,
            to: currentUser.displayName || currentUser.username,
            from: "QA Dashboard System",
            status: `Score ${scoreText}/100 — Grade ${item.grade}`,
            body: [
              `Case ID: ${item.caseId}`,
              `Week: ${latestWeekLabel}`,
              `Case Date: ${formatInboxDate(item.auditDate) || "-"}`,
              `Score: ${scoreText}/100`,
              `Grade: ${item.grade}`,
            ],
            footer: "Open this task to review the Case Detail for this uploaded QA result.",
          },
        } as InboxTaskItem;
      });
  } catch {
    return [];
  }
}

function formatThaiDayDate(input: string | Date) {
  return new Intl.DateTimeFormat("th-TH", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(new Date(input));
}

function formatSessionDurationClock(startedAt: string, now: Date) {
  const start = new Date(startedAt).getTime();
  const current = now.getTime();

  if (Number.isNaN(start) || current <= start) {
    return "00:00:00";
  }

  const totalSeconds = Math.floor((current - start) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatSessionDuration(startedAt: string, now: Date) {
  const start = new Date(startedAt).getTime();
  const current = now.getTime();

  if (Number.isNaN(start) || current <= start) {
    return "00 hrs. 00 mins. 00 เน€เธเธเน€เธเธ”mins.";
  }

  const totalSeconds = Math.floor((current - start) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${String(hours).padStart(2, "0")} hrs. ${String(minutes).padStart(2, "0")} mins. ${String(seconds).padStart(2, "0")} เน€เธเธเน€เธเธ”mins.`;
}

function readStoredUser(): CurrentUser | null {
  try {
    const raw = readCurrentUserStorage();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CurrentUser>;
    if (
      !parsed ||
      typeof parsed.username !== "string" ||
      typeof parsed.displayName !== "string" ||
      typeof parsed.role !== "string" ||
      typeof parsed.agentName !== "string"
    ) {
      return null;
    }
    return {
      username: parsed.username,
      displayName: parsed.displayName,
      role: parsed.role,
      agentName: parsed.agentName,
      email: typeof parsed.email === "string" ? parsed.email : "",
      loginAt: typeof parsed.loginAt === "string" ? parsed.loginAt : "",
      sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : "",
      sessionPolicyVersion:
        typeof parsed.sessionPolicyVersion === "string" ? parsed.sessionPolicyVersion : "",
      sessionExpiresAt:
        typeof parsed.sessionExpiresAt === "string" ? parsed.sessionExpiresAt : "",
    };
  } catch {
    return null;
  }
}

function readPasswordOverrides(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PASSWORD_OVERRIDE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writePasswordOverrides(value: Record<string, string>) {
  localStorage.setItem(PASSWORD_OVERRIDE_KEY, JSON.stringify(value));
}

function readLocalPasswordRecords(): Record<string, PasswordRecord> {
  try {
    const raw = localStorage.getItem(PASSWORD_RECORD_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, PasswordRecord>;
  } catch {
    return {};
  }
}

function writeLocalPasswordRecords(value: Record<string, PasswordRecord>) {
  localStorage.setItem(PASSWORD_RECORD_KEY, JSON.stringify(value));
}

function saveLocalPasswordRecord(username: string, record: PasswordRecord) {
  const current = readLocalPasswordRecords();
  current[username.trim().toLowerCase()] = record;
  writeLocalPasswordRecords(current);
}

function removeLocalPasswordRecord(username: string) {
  const current = readLocalPasswordRecords();
  delete current[username.trim().toLowerCase()];
  writeLocalPasswordRecords(current);
}

function getLocalPasswordRecord(username: string): PasswordRecord | null {
  const record = readLocalPasswordRecords()[username.trim().toLowerCase()];
  if (!record || typeof record.password !== "string" || !record.password) return null;
  return record;
}

function getLatestPasswordRecord(primary: PasswordRecord | null, fallback: PasswordRecord | null) {
  if (!primary) return fallback;
  if (!fallback) return primary;

  const primaryTime = new Date(primary.issuedAt || "").getTime();
  const fallbackTime = new Date(fallback.issuedAt || "").getTime();
  if (Number.isFinite(fallbackTime) && (!Number.isFinite(primaryTime) || fallbackTime > primaryTime)) {
    return fallback;
  }
  return primary;
}

function savePasswordOverride(username: string, newPassword: string) {
  const current = readPasswordOverrides();
  current[username.trim().toLowerCase()] = newPassword;
  writePasswordOverrides(current);

  let actorUsername = username;
  let actorName = username;

  try {
    const currentUserRaw = readCurrentUserStorage();
    const currentUser =
      currentUserRaw
        ? JSON.parse(currentUserRaw)
        : null;

    actorUsername =
      String(
        currentUser?.username ||
          username
      ).trim() || username;
    actorName =
      String(
        currentUser?.displayName ||
          currentUser?.username ||
          username
      ).trim() || username;
  } catch {
    actorUsername = username;
    actorName = username;
  }

  const resetByAnotherUser =
    actorUsername
      .trim()
      .toLowerCase() !==
    username
      .trim()
      .toLowerCase();

  void appendUserProfileHistory({
    username,
    title: resetByAnotherUser
      ? "Password Reset"
      : "Password Changed",
    updatedBy: actorName,
    changes: [
      {
        field: "Password",
        before: "Protected",
        after: resetByAnotherUser
          ? "Temporary password issued"
          : "Updated successfully",
      },
    ],
  });
}

function removePasswordOverride(username: string) {
  const current = readPasswordOverrides();
  delete current[username.trim().toLowerCase()];
  writePasswordOverrides(current);
  removeLocalPasswordRecord(username);
}

function getEffectivePassword(account: UserAccount) {
  const overrides = readPasswordOverrides();
  return overrides[account.username.trim().toLowerCase()] || account.password;
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

function passwordPolicyError(value: string) {
  if (value.length < 8) return "Password must be at least 8 characters";
  if (!/[A-Z]/.test(value)) return "Password must include at least one uppercase letter";
  if (!/[a-z]/.test(value)) return "Password must include at least one lowercase letter";
  if (!/[0-9]/.test(value)) return "Password must include at least one number";
  if (!/[^A-Za-z0-9]/.test(value)) return "Password must include at least one special character";
  return "";
}

function generateTemporaryPassword() {
  const suffix = Math.random().toString(36).slice(2, 8);
  const number = Math.floor(100 + Math.random() * 900);
  return `Qa#${number}${suffix}A`;
}

function getResetRequestId(log: UsageLogEvent) {
  return typeof log.details?.requestId === "string" ? log.details.requestId : log.id || "";
}

function getResetRequestUsername(log: UsageLogEvent) {
  return String(log.target_agent || log.username || log.details?.username || "").trim();
}

function addDays(value: Date, days: number) {
  const next = new Date(value);
  next.setDate(next.getDate() + days);
  return next;
}

function addMonths(value: Date, months: number) {
  const next = new Date(value);
  next.setMonth(next.getMonth() + months);
  return next;
}

function isPastDate(value?: string) {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getTime() < Date.now();
}

function parseDateOnly(value?: string) {
  const text = String(value || "").trim();
  if (!text) return null;
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  const slashMatch = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashMatch) return new Date(Number(slashMatch[3]), Number(slashMatch[2]) - 1, Number(slashMatch[1]));
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function isSuspendDateEffective(value?: string) {
  const suspendDate = parseDateOnly(value);
  if (!suspendDate) return false;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return suspendDate.getTime() <= today.getTime();
}

function isAccountSuspended(account?: { status?: string; accountStatus?: string; suspendEffectiveDate?: string; suspendDate?: string; suspend_date?: string } | null) {
  if (!account) return false;
  const statusText = String(account.status || account.accountStatus || "").trim().toLowerCase();
  return statusText.includes("suspend") || isSuspendDateEffective(account.suspendEffectiveDate || account.suspendDate || account.suspend_date);
}

function buildSuspendedMessage(account?: { suspendReason?: string; suspendEffectiveDate?: string; suspendDate?: string; suspend_date?: string } | null) {
  const reason = String(account?.suspendReason || "").trim();
  const date = String(account?.suspendEffectiveDate || account?.suspendDate || account?.suspend_date || "").trim();
  const details = [date ? `effective ${date}` : "", reason].filter(Boolean).join(" - ");
  return details ? ` (${details})` : "";
}

function daysUntilDate(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Math.ceil((date.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

function getInboxReadStorageKey(user: CurrentUser | null) {
  const owner = user?.username?.trim().toLowerCase() || "guest";
  return `${INBOX_READ_KEY}:${owner}`;
}

function readInboxReadIds(user: CurrentUser | null) {
  try {
    const raw = localStorage.getItem(getInboxReadStorageKey(user));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

function saveInboxReadIds(user: CurrentUser | null, ids: string[]) {
  localStorage.setItem(getInboxReadStorageKey(user), JSON.stringify(Array.from(new Set(ids))));
}

function getChatReadStorageKey(user: CurrentUser | null) {
  const owner = user?.username?.trim().toLowerCase() || "guest";
  return `${CHAT_READ_KEY}:${owner}`;
}

function readChatReadMap(user: CurrentUser | null) {
  try {
    const raw = localStorage.getItem(getChatReadStorageKey(user));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveChatReadMap(user: CurrentUser | null, value: Record<string, string>) {
  localStorage.setItem(getChatReadStorageKey(user), JSON.stringify(value));
}

function getPasswordRecordFromEvent(item: UsageLogEvent): PasswordRecord | null {
  const password = item.details?.password;
  if (typeof password !== "string" || !password) return null;

  const rawKind = item.details?.passwordKind;
  const kind: PasswordRecord["kind"] =
    rawKind === "temporary" || item.event_type === "password_reset_approved"
      ? "temporary"
      : rawKind === "permanent" || item.event_type === "password_changed"
        ? "permanent"
        : "legacy";
  const rawIssuedAt = String(item.details?.issuedAt || item.details?.changedAt || item.created_at || new Date().toISOString());
  const issuedDate = new Date(rawIssuedAt);
  const issuedAt = Number.isNaN(issuedDate.getTime()) ? new Date().toISOString() : issuedDate.toISOString();
  const fallbackExpiry =
    kind === "temporary"
      ? addDays(new Date(issuedAt), TEMP_PASSWORD_VALID_DAYS).toISOString()
      : addMonths(new Date(issuedAt), PERMANENT_PASSWORD_VALID_MONTHS).toISOString();

  return {
    password,
    kind,
    issuedAt,
    expiresAt: String(item.details?.expiresAt || fallbackExpiry),
    eventType: item.event_type,
  };
}

function getPasswordRecordFromStoredProfile(profile: StoredUserProfile | null | undefined): PasswordRecord | null {
  const rawProfile = (profile || {}) as any;
  const password = String(rawProfile.password || "");
  if (!password) return null;

  const rawKind = String(rawProfile.passwordKind || rawProfile.password_kind || "").trim().toLowerCase();
  const kind: PasswordRecord["kind"] =
    rawKind === "temporary"
      ? "temporary"
      : rawKind === "permanent"
        ? "permanent"
        : "legacy";

  const rawIssuedAt = String(
    rawProfile.passwordIssuedAt ||
      rawProfile.password_issued_at ||
      rawProfile.updatedAt ||
      rawProfile.updated_at ||
      new Date().toISOString()
  );

  const issuedDate = new Date(rawIssuedAt);
  const issuedAt = Number.isNaN(issuedDate.getTime()) ? new Date().toISOString() : issuedDate.toISOString();
  const fallbackExpiry =
    kind === "temporary"
      ? addDays(new Date(issuedAt), TEMP_PASSWORD_VALID_DAYS).toISOString()
      : addMonths(new Date(issuedAt), PERMANENT_PASSWORD_VALID_MONTHS).toISOString();

  return {
    password,
    kind,
    issuedAt,
    expiresAt: String(rawProfile.passwordExpiresAt || rawProfile.password_expires_at || fallbackExpiry),
    eventType: "qa_user_profiles",
  };
}


function getRoleUpdateUsername(log: UsageLogEvent) {
  return String(log.target_agent || log.details?.username || "").trim();
}

function getProfileUpdateUsername(log: UsageLogEvent) {
  return String(log.target_agent || log.details?.username || "").trim();
}

function buildUserRoleOverrides(logs: UsageLogEvent[]) {
  const overrides: Record<string, UserRole> = {};

  logs.forEach((item) => {
    if (item.event_type !== "user_role_updated") return;
    const normalizedUsername = getRoleUpdateUsername(item).toLowerCase();
    const newRole = normalizeRoleName(item.details?.newRole);
    if (!normalizedUsername || overrides[normalizedUsername] || !isUserRole(newRole)) return;
    overrides[normalizedUsername] = newRole;
  });

  return overrides;
}

function buildUserProfileOverrides(logs: UsageLogEvent[]) {
  const profiles: Record<string, UserProfileSnapshot> = {};

  logs.forEach((item) => {
    if (item.event_type !== "user_profile_saved") return;
    const username = getProfileUpdateUsername(item);
    const normalizedUsername = username.toLowerCase();
    const role = normalizeRoleName(item.details?.role);
    if (!username || profiles[normalizedUsername] || !isUserRole(role)) return;

    const status = item.details?.status === "Suspended" ? "Suspended" : "Active";
    profiles[normalizedUsername] = withConsistentUserNames({
      username,
      displayName: String(item.details?.displayName || item.details?.agentName || username),
      agentName: String(item.details?.agentName || item.details?.displayName || username),
      email: String(item.details?.email || ""),
      workSim: String(item.details?.workSim || item.details?.workSimNumber || "").replace(/\D+/g, ""),
      teamLead: String(item.details?.teamLead || DEFAULT_TEAM_ASSIGNMENTS[normalizedUsername]?.teamLead || ""),
      teamName: String(item.details?.teamName || DEFAULT_TEAM_ASSIGNMENTS[normalizedUsername]?.teamName || ""),
      role,
      status,
      suspendReason: String(item.details?.suspendReason || ""),
      suspendEffectiveDate: String(item.details?.suspendEffectiveDate || item.details?.suspendDate || ""),
    });
  });

  return profiles;
}

function buildUserProfileOverridesFromStore(rows: StoredUserProfile[]) {
  const profiles: Record<string, UserProfileSnapshot> = {};
  rows.forEach((row) => {
    const username = String(row.username || "").trim();
    if (!username) return;
    profiles[username.toLowerCase()] = withConsistentUserNames({
      username,
      displayName: row.displayName || row.agentName || username,
      agentName: row.agentName || row.displayName || username,
      email: row.email || "",
      workSim: row.workSim || "",
      teamLead: row.teamLead || "",
      teamName: row.teamName || "",
      role: normalizeRoleName(row.role || "Admin Live Chat"),
      status: row.status === "Suspended" ? "Suspended" : "Active",
      suspendReason: row.suspendReason || "",
      suspendEffectiveDate: row.suspendEffectiveDate || "",
    });
  });
  return profiles;
}

function buildRolePermissionOverridesFromStore(rows: StoredRolePermission[]) {
  const permissionMap = buildRolePermissionOverrides([]);
  const latestPermissionByRole = new Map<string, StoredRolePermission>();

  rows.forEach((row) => {
    const roleName = normalizeRoleName(row.roleName);
    if (!roleName) return;
    const existing = latestPermissionByRole.get(roleName);
    const existingUpdatedAt = Date.parse(existing?.updatedAt || "") || 0;
    const candidateUpdatedAt = Date.parse(row.updatedAt || "") || 0;
    if (!existing || candidateUpdatedAt >= existingUpdatedAt) {
      latestPermissionByRole.set(roleName, { ...row, roleName });
    }
  });

  latestPermissionByRole.forEach((row, roleName) => {
    const current = permissionMap[roleName] || getDefaultRolePermissions(roleName);
    const next = { ...current };
    PERMISSION_KEYS.forEach((key) => {
      const value = row.permissions?.[key];
      if (typeof value === "boolean") next[key] = value;
    });
    permissionMap[roleName] = roleName === "Quality Assurance"
      ? { ...next, viewUserDirectory: true, viewAllTeams: true, viewOwnTeam: true, qaEvaluationTarget: false, manageUsers: true, manageTeams: true, manageRoles: true, manageMaintenance: true }
      : next;
  });

  return permissionMap;
}

function buildMaintenanceStateFromStore(row: StoredMaintenanceState | null) {
  if (!row) return null;
  return {
    enabled: row.enabled === true,
    message: row.message || DEFAULT_MAINTENANCE_STATE.message,
    updatedAt: row.updatedAt || "",
    updatedBy: row.updatedBy || "",
  };
}

function buildEffectiveUserAccounts(
  baseAccounts: UserAccount[],
  profileOverrides: Record<string, UserProfileSnapshot>,
  roleOverrides: Record<string, UserRole>
) {
  const merged = new Map<string, UserAccount>();

  baseAccounts.forEach((account) => {
    const normalizedUsername = account.username.trim().toLowerCase();
    const profile = profileOverrides[normalizedUsername];
    merged.set(normalizedUsername, {
      ...account,
      ...(DEFAULT_TEAM_ASSIGNMENTS[normalizedUsername] || {}),
      ...profile,
      username: profile?.username || account.username,
      password: account.password,
      role: profile?.role || roleOverrides[normalizedUsername] || account.role,
    });
  });

  Object.entries(profileOverrides).forEach(([normalizedUsername, profile]) => {
    if (merged.has(normalizedUsername)) return;
    merged.set(normalizedUsername, {
      username: profile.username,
      password: "",
      displayName: profile.displayName,
      role: profile.role,
      agentName: profile.agentName,
      email: profile.email,
      workSim: profile.workSim,
      teamLead: profile.teamLead,
      teamName: profile.teamName,
      status: profile.status,
      suspendReason: profile.suspendReason,
      suspendEffectiveDate: profile.suspendEffectiveDate,
    });
  });

  return Array.from(merged.values());
}

async function getCentralEffectiveUserAccounts() {
  try {
    const storedProfiles = await fetchStoredUserProfiles();
    if (storedProfiles.length) {
      return buildEffectiveUserAccounts(
        USER_ACCOUNTS,
        buildUserProfileOverridesFromStore(storedProfiles),
        {}
      );
    }
  } catch {
    // Fall through to the legacy event-log path for older deployments.
  }

  try {
    const logs = await fetchUsageLogsByEventTypes(USER_ACCESS_EVENT_TYPES, 500);
    return buildEffectiveUserAccounts(
      USER_ACCOUNTS,
      buildUserProfileOverrides(logs),
      buildUserRoleOverrides(logs)
    );
  } catch {
    return USER_ACCOUNTS;
  }
}

async function getCentralPasswordOverride(username: string) {
  const record = await getCentralPasswordRecord(username);
  return record?.password || "";
}

async function getCentralPasswordRecordOnly(username: string): Promise<PasswordRecord | null> {
  const normalized = username.trim().toLowerCase();

  try {
    const storedProfiles = await fetchStoredUserProfiles();
    const profile = storedProfiles.find((row) => row.username.trim().toLowerCase() === normalized);
    const profileRecord = getPasswordRecordFromStoredProfile(profile);
    if (profileRecord) return profileRecord;
  } catch {
    // Fallback to legacy password events/local records.
  }

  const logs = await fetchUsageLogsByEventTypes(PASSWORD_EVENT_TYPES, 500);
  const passwordEvent = logs.find((item) => {
    const target = getResetRequestUsername(item).toLowerCase();
    return (
      target === normalized &&
      (item.event_type === "password_reset_approved" || item.event_type === "password_changed") &&
      typeof item.details?.password === "string"
    );
  });

  return passwordEvent ? getPasswordRecordFromEvent(passwordEvent) : null;
}

async function getCentralPasswordRecord(username: string): Promise<PasswordRecord | null> {
  const localRecord = getLocalPasswordRecord(username);
  try {
    const centralRecord = await getCentralPasswordRecordOnly(username);
    return getLatestPasswordRecord(centralRecord, localRecord);
  } catch {
    return localRecord;
  }
}

function isPasswordRecordNewer(candidate: PasswordRecord | null, baseline: PasswordRecord | null) {
  if (!candidate) return false;
  if (!baseline) return true;
  const candidateTime = new Date(candidate.issuedAt || "").getTime();
  const baselineTime = new Date(baseline.issuedAt || "").getTime();
  return Number.isFinite(candidateTime) && (!Number.isFinite(baselineTime) || candidateTime > baselineTime);
}

function buildResetRequests(logs: UsageLogEvent[]) {
  const decisions = new Map<string, UsageLogEvent>();
  logs.forEach((item) => {
    if (item.event_type !== "password_reset_approved" && item.event_type !== "password_reset_rejected") return;
    const requestId = getResetRequestId(item);
    if (requestId && !decisions.has(requestId)) decisions.set(requestId, item);
  });

  return logs
    .filter((item) => item.event_type === "password_reset_request")
    .map((item): PasswordResetRequest => {
      const requestId = getResetRequestId(item);
      const decision = requestId ? decisions.get(requestId) : undefined;
      const status =
        decision?.event_type === "password_reset_approved"
          ? "Approved"
          : decision?.event_type === "password_reset_rejected"
            ? "Rejected"
            : "Pending";
      return {
        requestId,
        username: getResetRequestUsername(item),
        displayName: item.display_name || String(item.details?.displayName || ""),
        email: String(item.details?.email || ""),
        requestedAt: item.created_at || "",
        status,
        tempPassword: typeof decision?.details?.password === "string" ? decision.details.password : "",
      };
    });
}

function buildMaintenanceState(logs: UsageLogEvent[]) {
  const latest = logs.find((item) => item.event_type === "system_maintenance_saved");
  if (!latest) return DEFAULT_MAINTENANCE_STATE;
  return {
    enabled: latest.details?.enabled === true,
    message: String(latest.details?.message || DEFAULT_MAINTENANCE_STATE.message),
    updatedAt: String(latest.details?.updatedAt || latest.created_at || ""),
    updatedBy: String(latest.details?.updatedBy || latest.display_name || latest.username || ""),
  };
}

function buildChatMessages(logs: UsageLogEvent[]) {
  const resetAt = new Date(CHAT_HISTORY_RESET_AT).getTime();
  const sortedLogs = [...logs].sort(
    (a, b) => new Date(a.created_at || "").getTime() - new Date(b.created_at || "").getTime()
  );
  const messages = new Map<string, ChatMessage>();

  sortedLogs.forEach((item) => {
    const createdAtMs = new Date(item.created_at || "").getTime();
    if (
      Number.isFinite(resetAt) &&
      Number.isFinite(createdAtMs) &&
      createdAtMs <= resetAt &&
      (
        item.event_type === "chat_message" ||
        item.event_type === "chat_call_invite" ||
        item.event_type === "chat_call_response" ||
        item.event_type === "chat_call_ended" ||
        item.event_type === "chat_message_edited" ||
        item.event_type === "chat_message_deleted"
      )
    ) {
      return;
    }

    if (item.event_type === "chat_message" || item.event_type === "chat_call_invite") {
      const id = item.event_type === "chat_call_invite"
        ? String(item.details?.callId || item.id || `${item.username}-${item.created_at}`)
        : item.id || `${item.username}-${item.created_at}`;
      const attachment =
        item.details?.attachment && typeof item.details.attachment === "object"
          ? (item.details.attachment as ChatAttachment)
          : undefined;
      const message = String(item.details?.message || "");
      if (item.event_type === "chat_message" && !message && !attachment) return;

      messages.set(id, {
        id,
        createdAt: item.created_at || new Date().toISOString(),
        username: item.username || "",
        displayName: item.display_name || item.username || "",
        role: item.role || "",
        message,
        room: item.details?.room === "private" ? "private" : "team",
        toUsername: typeof item.details?.toUsername === "string" ? item.details.toUsername : "",
        toDisplayName: typeof item.details?.toDisplayName === "string" ? item.details.toDisplayName : "",
        attachment,
        kind: item.event_type === "chat_call_invite" ? "call" : "message",
        callId: item.event_type === "chat_call_invite" ? id : undefined,
        callStatus: item.event_type === "chat_call_invite" ? "pending" : undefined,
      });
    }

    if (item.event_type === "chat_call_response" || item.event_type === "chat_call_ended") {
      const callId = String(item.details?.callId || "");
      const existing = messages.get(callId);
      if (!existing) return;
      const response = item.event_type === "chat_call_ended" ? "ended" : String(item.details?.response || "");
      const callStatus =
        response === "accepted" || response === "declined" || response === "ended" || response === "missed"
          ? response
          : existing.callStatus;
      messages.set(callId, {
        ...existing,
        callStatus,
        callRespondedBy: item.display_name || item.username || existing.callRespondedBy,
        message:
          callStatus === "accepted"
            ? `${item.display_name || item.username} accepted the call.`
            : callStatus === "declined"
              ? `${item.display_name || item.username} declined the call.`
              : callStatus === "ended"
                ? `${item.display_name || item.username} ended the call.`
                : callStatus === "missed"
                  ? "Call was not answered."
                  : existing.message,
      });
    }

    if (item.event_type === "chat_message_edited") {
      const messageId = String(item.details?.messageId || "");
      const existing = messages.get(messageId);
      if (!existing) return;
      messages.set(messageId, {
        ...existing,
        message: String(item.details?.message || existing.message),
        edited: true,
      });
    }

    if (item.event_type === "chat_message_deleted") {
      const messageId = String(item.details?.messageId || "");
      if (!messageId) return;
      messages.delete(messageId);
    }
  });

  const now = Date.now();
  return Array.from(messages.values())
    .map((message) => {
      if (message.kind !== "call" || message.callStatus !== "pending") return message;
      const createdAt = new Date(message.createdAt).getTime();
      if (Number.isNaN(createdAt) || now - createdAt < CHAT_CALL_TIMEOUT_MS) return message;
      return {
        ...message,
        callStatus: "missed" as const,
        message: "Call was not answered.",
      };
    })
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

function buildOnlineUsers(logs: UsageLogEvent[]) {
  const now = Date.now();
  const users = new Map<string, OnlineUser>();

  logs.forEach((item) => {
    if (item.event_type !== "user_presence" || !item.username || !item.created_at) return;
    const createdAt = new Date(item.created_at).getTime();
    if (Number.isNaN(createdAt) || now - createdAt > ONLINE_USER_WINDOW_MS) return;
    const normalizedUsername = item.username.trim().toLowerCase();
    if (!normalizedUsername || users.has(normalizedUsername)) return;

    users.set(normalizedUsername, {
      username: item.username,
      displayName: item.display_name || item.username,
      role: item.role || "",
      agentName: item.agent_name || "",
      lastSeenAt: item.created_at,
    });
  });

  return Array.from(users.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function buildWebRtcSignals(logs: UsageLogEvent[]) {
  return logs
    .filter((item) => item.event_type === "chat_webrtc_signal")
    .map((item): WebRtcSignal | null => {
      const details = item.details || {};
      const callId = String(details.callId || "");
      const toUsername = String(details.toUsername || "");
      const type = String(details.type || "");
      if (!callId || !toUsername || !["offer", "answer", "candidate", "hangup"].includes(type)) return null;
      const payload =
        details.payload && typeof details.payload === "object"
          ? (details.payload as Record<string, unknown>)
          : {};
      return {
        id: item.id || `${item.username || "signal"}-${item.created_at || ""}-${type}`,
        callId,
        fromUsername: item.username || "",
        toUsername,
        type: type as WebRtcSignal["type"],
        payload,
        createdAt: item.created_at || "",
      };
    })
    .filter((item): item is WebRtcSignal => Boolean(item))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

function canCurrentUserSeeWebRtcSignal(signal: WebRtcSignal, user: CurrentUser | null) {
  if (!user) return false;
  const myUsername = user.username.trim().toLowerCase();
  return signal.fromUsername.trim().toLowerCase() === myUsername || signal.toUsername.trim().toLowerCase() === myUsername;
}

function formatHeaderDateTime(value: Date) {
  return value.toLocaleString("th-TH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getChatRoomKeyForUser(message: ChatMessage, user: CurrentUser | null) {
  if (!user) return "team";
  if (message.room === "team") return "team";
  const myUsername = user.username.toLowerCase();
  const sender = message.username.toLowerCase();
  const target = String(message.toUsername || "").toLowerCase();
  const otherUsername = sender === myUsername ? target : sender;
  return `private:${otherUsername}`;
}

function canCurrentUserSeeChatMessage(message: ChatMessage, user: CurrentUser | null) {
  if (!user) return false;
  if (message.room === "team") return true;
  const myUsername = user.username.trim().toLowerCase();
  const sender = message.username.trim().toLowerCase();
  const target = String(message.toUsername || "").trim().toLowerCase();
  return sender === myUsername || target === myUsername;
}

function playChatNotificationSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    gain.gain.setValueAtTime(0.08, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.22);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.22);
  } catch {
    // Browser may block sound until the user interacts with the page.
  }
}

function getResetRequestDecisionStatus(logs: UsageLogEvent[], requestId: string): PasswordResetRequest["status"] {
  const decision = logs.find((item) => {
    if (item.event_type !== "password_reset_approved" && item.event_type !== "password_reset_rejected") return false;
    return getResetRequestId(item) === requestId;
  });

  if (decision?.event_type === "password_reset_approved") return "Approved";
  if (decision?.event_type === "password_reset_rejected") return "Rejected";
  return "Pending";
}

function SongkranBackdrop({ compact = false }: { compact?: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-r from-cyan-200/20 via-fuchsia-200/15 to-sky-200/20" />
      <div className="absolute left-[-60px] top-[-30px] h-44 w-44 rounded-full bg-cyan-300/25 blur-3xl" />
      <div className="absolute right-[-20px] top-8 h-36 w-36 rounded-full bg-fuchsia-300/20 blur-3xl" />
      <div className="absolute bottom-[-30px] left-1/4 h-44 w-44 rounded-full bg-sky-300/18 blur-3xl" />
      <div className="absolute bottom-2 right-1/4 h-28 w-28 rounded-full bg-violet-300/18 blur-2xl" />
      {!compact ? (
        <>
          <div className="absolute left-4 top-4 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.22em] text-white/90 backdrop-blur-sm">
            Songkran Festival
          </div>
          <div className="absolute bottom-4 right-4 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-[11px] font-semibold text-white/90 backdrop-blur-sm">
            Water splash theme — resets after 25 Apr 2026
          </div>
        </>
      ) : null}
    </div>
  );
}

function SongkranFlowerCorner({ className = "" }: { className?: string }) {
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

function SongkranBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-[11px] font-semibold text-cyan-700 shadow-sm">
      Songkran Theme
    </span>
  );
}

function FestiveIllustration() {
  return (
    <div className="relative mt-8 h-[280px] w-full overflow-hidden rounded-[30px] border border-white/15 bg-white/10 backdrop-blur-sm">
      <svg viewBox="0 0 700 360" className="h-full w-full">
        <defs>
          <linearGradient id="waterRibbon1" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#7dd3fc" />
            <stop offset="50%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#e879f9" />
          </linearGradient>
          <linearGradient id="waterRibbon2" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#f9a8d4" />
            <stop offset="50%" stopColor="#93c5fd" />
            <stop offset="100%" stopColor="#67e8f9" />
          </linearGradient>
        </defs>
        <path d="M-20 230 C 90 170, 150 280, 260 220 S 430 160, 540 210 S 650 250, 740 205" fill="none" stroke="url(#waterRibbon1)" strokeWidth="18" strokeLinecap="round" opacity="0.9" />
        <path d="M-10 270 C 90 220, 180 320, 300 260 S 460 200, 560 255 S 650 300, 730 250" fill="none" stroke="url(#waterRibbon2)" strokeWidth="12" strokeLinecap="round" opacity="0.8" />
      </svg>
    </div>
  );
}

function LogoBox() {
  return (
    <div className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-white/12 shadow-[0_12px_34px_rgba(0,0,0,0.16)] backdrop-blur-sm sm:h-20 sm:w-20 sm:rounded-[26px]">
      <SongkranFlowerCorner className="-right-2 -top-2 scale-75 opacity-80" />
      <img src="/robinhood-logo.png" alt="Robinhood Logo" className="relative z-10 h-10 w-10 object-contain sm:h-14 sm:w-14" />
    </div>
  );
}

function NavButton({
  active,
  label,
  onClick,
  songkranTheme = false,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  songkranTheme?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative inline-flex min-w-[92px] items-center justify-center overflow-hidden rounded-[14px] border px-3.5 py-2 text-sm font-semibold transition ${
        active
          ? songkranTheme
            ? "border-sky-500 bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-[0_10px_24px_rgba(37,99,235,0.22)]"
            : "border-slate-900 bg-slate-900 text-white shadow-[0_10px_24px_rgba(15,23,42,0.18)]"
          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
      }`}
    >
      <span className="relative z-10">{label}</span>
    </button>
  );
}

function NavSectionLabel({
  label,
  tone = "violet",
}: {
  label: string;
  tone?: "violet" | "fuchsia" | "slate";
}) {
  const toneClass =
    tone === "fuchsia"
      ? "border-slate-200 bg-slate-50 text-slate-500"
      : tone === "slate"
        ? "border-slate-200 bg-slate-50 text-slate-600"
        : "border-slate-200 bg-slate-50 text-slate-600";

  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] ${toneClass}`}>
      {label}
    </span>
  );
}

function AccountActionButton({
  label,
  onClick,
  tone = "neutral",
}: {
  label: string;
  onClick: () => void;
  tone?: "neutral" | "amber" | "rose";
}) {
  const toneClass =
    tone === "amber"
      ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
      : tone === "rose"
        ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex min-h-[38px] items-center justify-center rounded-[14px] border px-3.5 py-2 text-sm font-semibold transition ${toneClass}`}
    >
      {label}
    </button>
  );
}

function HeaderSelect({
  label,
  helper,
  value,
  onChange,
  options,
}: {
  label: string;
  helper?: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  const selectedLabel = options.find((option) => option.value === value)?.label || label;
  const sortedOptions = [...options].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));

  return (
    <label className="group flex w-full min-w-0 flex-col gap-2 md:w-[220px] md:shrink-0 xl:w-[230px]">
      <span className="pl-1 text-[10px] font-black uppercase tracking-[0.22em] text-slate-500 group-focus-within:text-violet-700">{label}</span>
      <div className="relative overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-[0_16px_34px_rgba(15,23,42,0.06)] transition group-focus-within:border-violet-300 group-focus-within:ring-4 group-focus-within:ring-violet-100/70 group-hover:border-violet-200">
        <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-violet-700 via-fuchsia-500 to-sky-400 opacity-80" />
        <select
          value={value}
          aria-label={`${label}: ${selectedLabel}`}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-[62px] w-full appearance-none bg-transparent px-5 py-3 pr-11 text-[14px] font-black text-slate-950 outline-none"
        >
          <option value="">{label}</option>
          {sortedOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {helper ? (
          <span className="pointer-events-none absolute bottom-2 left-5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            {helper}
          </span>
        ) : null}
        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-violet-700">&#9662;</span>
      </div>
    </label>
  );
}

function DashboardSubButton({
  active,
  label,
  onClick,
  songkranTheme = false,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  songkranTheme?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative overflow-hidden rounded-2xl px-4 py-2 text-sm font-semibold transition ${
        active
          ? songkranTheme
            ? "border border-cyan-200 bg-gradient-to-r from-cyan-100 via-sky-100 to-fuchsia-100 text-cyan-800 shadow-sm"
            : "border border-violet-300 bg-violet-100 text-violet-800"
          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      <span className="relative z-10">{label}</span>
    </button>
  );
}

function SessionWarningModal({
  open,
  onStayLoggedIn,
  onLogoutNow,
}: {
  open: boolean;
  onStayLoggedIn: () => void;
  onLogoutNow: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 px-4">
      <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-2xl">
        <div className="text-lg font-bold text-slate-900">Session Timeout Warning</div>
        <div className="mt-3 text-sm leading-6 text-slate-600">
          You have been inactive for almost 2 hours. Your session will be logged out automatically in 1 minute unless you choose to stay signed in.
        </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onLogoutNow} className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100">Log Out Now</button>
          <button type="button" onClick={onStayLoggedIn} className="rounded-2xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-800">Stay Logged In</button>
        </div>
      </div>
    </div>
  );
}


function PasswordVisibilityInput({
  value,
  onChange,
  onKeyDown,
  placeholder = "",
  className = "",
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  className?: string;
  ariaLabel: string;
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="relative">
      <input
        type={showPassword ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`${className} pr-12`}
      />
      <button
        type="button"
        onClick={() => setShowPassword((current) => !current)}
        aria-label={showPassword ? "Hide password" : "Show password"}
        tabIndex={-1}
        className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-violet-700 focus:outline-none focus:ring-2 focus:ring-violet-200"
      >
        {showPassword ? (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 3l18 18" />
            <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
            <path d="M9.9 4.3A9.8 9.8 0 0 1 12 4c6 0 9.75 8 9.75 8a17.6 17.6 0 0 1-2.6 3.6" />
            <path d="M6.5 6.5C3.8 8.4 2.25 12 2.25 12S6 20 12 20a9.7 9.7 0 0 0 4.1-.9" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2.25 12S6 4 12 4s9.75 8 9.75 8S18 20 12 20 2.25 12 2.25 12Z" />
            <path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
          </svg>
        )}
      </button>
    </div>
  );
}

function ChangePasswordModal({
  open,
  onClose,
  currentPasswordInput,
  setCurrentPasswordInput,
  newPasswordInput,
  setNewPasswordInput,
  confirmNewPasswordInput,
  setConfirmNewPasswordInput,
  promptReason,
  error,
  success,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  currentPasswordInput: string;
  setCurrentPasswordInput: (value: string) => void;
  newPasswordInput: string;
  setNewPasswordInput: (value: string) => void;
  confirmNewPasswordInput: string;
  setConfirmNewPasswordInput: (value: string) => void;
  promptReason?: string;
  error: string;
  success: string;
  onSubmit: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/50 px-4">
      <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-2xl">
        <div className="text-xl font-bold text-slate-900">Create New Password</div>
        <div className="mt-2 text-sm text-slate-500">
          {promptReason || "Update your password for this browser."}
        </div>
        <div className="mt-4 rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-xs font-semibold leading-5 text-violet-800">
          <ul className="list-disc space-y-1 pl-4">
            <li>&#3605;&#3657;&#3629;&#3591;&#3617;&#3637;&#3629;&#3618;&#3656;&#3634;&#3591;&#3609;&#3657;&#3629;&#3618; 8 &#3605;&#3633;&#3623;&#3629;&#3633;&#3585;&#3625;&#3619;</li>
            <li>&#3605;&#3657;&#3629;&#3591;&#3617;&#3637; &#3605;&#3633;&#3623;&#3614;&#3636;&#3617;&#3614;&#3660;&#3651;&#3627;&#3597;&#3656; A-Z</li>
            <li>&#3605;&#3657;&#3629;&#3591;&#3617;&#3637; &#3605;&#3633;&#3623;&#3614;&#3636;&#3617;&#3614;&#3660;&#3648;&#3621;&#3655;&#3585; a-z</li>
            <li>&#3605;&#3657;&#3629;&#3591;&#3617;&#3637; &#3605;&#3633;&#3623;&#3648;&#3621;&#3586; 0-9</li>
            <li>&#3605;&#3657;&#3629;&#3591;&#3617;&#3637; &#3629;&#3633;&#3585;&#3586;&#3619;&#3632;&#3614;&#3636;&#3648;&#3624;&#3625; &#3648;&#3594;&#3656;&#3609; @ # !</li>
          </ul>
        </div>
        <div className="mt-6 space-y-4">
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">Current Password</label>
            <PasswordVisibilityInput value={currentPasswordInput} onChange={setCurrentPasswordInput} ariaLabel="Current Password" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">New Password</label>
            <PasswordVisibilityInput value={newPasswordInput} onChange={setNewPasswordInput} ariaLabel="New Password" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">Confirm New Password</label>
            <PasswordVisibilityInput value={confirmNewPasswordInput} onChange={setConfirmNewPasswordInput} ariaLabel="Confirm New Password" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
          </div>
          {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{error}</div> : null}
          {success ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{success}</div> : null}
        </div>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={onSubmit} className="rounded-2xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800">Save Password</button>
        </div>
      </div>
    </div>
  );
}

function ForgotPasswordModal({
  open,
  onClose,
  usernameInput,
  setUsernameInput,
  emailInput,
  setEmailInput,
  error,
  success,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  usernameInput: string;
  setUsernameInput: (value: string) => void;
  emailInput: string;
  setEmailInput: (value: string) => void;
  error: string;
  success: string;
  onSubmit: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/50 px-4">
      <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-2xl">
        <div className="text-xl font-bold text-slate-900">Forgot Password</div>
        <div className="mt-2 text-sm leading-6 text-slate-500">
          Enter your username and registered email. The system will create a temporary password, sign you in automatically, and require a new password.
        </div>
        <div className="mt-6 space-y-4">
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">Username</label>
            <input type="text" value={usernameInput} onChange={(e) => setUsernameInput(e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">Registered Email</label>
            <input type="email" value={emailInput} onChange={(e) => setEmailInput(e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
          </div>
          {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{error}</div> : null}
          {success ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{success}</div> : null}
        </div>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={onSubmit} className="rounded-2xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800">Verify and Continue</button>
        </div>
      </div>
    </div>
  );
}

function ResetPasswordModal({
  open,
  onClose,
  selectedUsername,
  setSelectedUsername,
  onReset,
  resultMessage,
  resetRequests,
  currentUsername,
  accounts,
  onRefreshRequests,
  onApproveRequest,
  onRejectRequest,
}: {
  open: boolean;
  onClose: () => void;
  selectedUsername: string;
  setSelectedUsername: (value: string) => void;
  onReset: () => void;
  resultMessage: string;
  resetRequests: PasswordResetRequest[];
  currentUsername: string;
  accounts: UserAccount[];
  onRefreshRequests: () => void;
  onApproveRequest: (request: PasswordResetRequest) => void;
  onRejectRequest: (request: PasswordResetRequest) => void;
}) {
  if (!open) return null;
  const normalizedCurrentUsername = currentUsername.trim().toLowerCase();
  const resettableUsers = accounts.filter((item) => item.username.trim().toLowerCase() !== normalizedCurrentUsername);
  const pendingRequests = resetRequests.filter((item) => item.status === "Pending");
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/50 px-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[28px] bg-white p-6 shadow-2xl">
        <div className="text-xl font-bold text-slate-900">Reset Password</div>
        <div className="mt-2 text-sm text-slate-500">Review password reset requests and provide a temporary password after approval.</div>
        <div className="mt-6 space-y-4">
          <div className="rounded-3xl border border-violet-100 bg-violet-50/60 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-violet-700">Pending Requests</div>
                <div className="mt-1 text-sm text-slate-600">{pendingRequests.length} request(s) waiting for review</div>
              </div>
              <button type="button" onClick={onRefreshRequests} className="rounded-2xl border border-violet-200 bg-white px-4 py-2 text-sm font-semibold text-violet-700 hover:bg-violet-50">Refresh</button>
            </div>

            <div className="mt-4 space-y-3">
              {pendingRequests.length ? (
                pendingRequests.map((request) => (
                  <div key={request.requestId} className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div>
                        <div className="text-base font-bold text-slate-950">{request.displayName || request.username}</div>
                        <div className="mt-1 text-sm text-slate-500">{request.username} / {request.email}</div>
                        <div className="mt-1 text-xs text-slate-400">Requested: {request.requestedAt ? new Date(request.requestedAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" }) : "-"}</div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {request.username.trim().toLowerCase() === normalizedCurrentUsername ? (
                          <div className="w-full text-xs font-semibold text-amber-600 lg:text-right">Another reset admin must review your own request.</div>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onApproveRequest(request)}
                          disabled={request.username.trim().toLowerCase() === normalizedCurrentUsername}
                          className="rounded-2xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onRejectRequest(request)}
                          disabled={request.username.trim().toLowerCase() === normalizedCurrentUsername}
                          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="rounded-2xl border border-dashed border-violet-200 bg-white px-4 py-6 text-center text-sm text-slate-500">No pending password reset requests.</div>
              )}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">Select Agent</label>
            <select value={selectedUsername} onChange={(e) => setSelectedUsername(e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100">
              <option value="">Select Agent</option>
              {resettableUsers.map((item) => (
                <option key={item.username} value={item.username}>{item.displayName}</option>
              ))}
            </select>
          </div>
          {resultMessage ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{resultMessage}</div> : null}
        </div>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={onReset} className="rounded-2xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700">Reset to Default</button>
        </div>
      </div>
    </div>
  );
}

function LoginFeatureCard({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="relative overflow-hidden rounded-[20px] border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm">
      <SongkranFlowerCorner className="-right-2 -top-2 scale-75 opacity-70" />
      <div className="text-[11px] uppercase tracking-[0.18em] text-violet-100/80">{title}</div>
      <div className="mt-2 text-sm font-semibold leading-6 text-white/95">{desc}</div>
    </div>
  );
}

function MetaChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full border border-slate-200 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-slate-600 shadow-sm backdrop-blur-sm">
      {children}
    </span>
  );
}

function HeaderInfoChip({
  label,
  value,
  wide = false,
}: {
  label: string;
  value: string;
  wide?: boolean;
}) {
  return (
    <div
      className={`inline-flex min-h-[38px] items-center gap-2 rounded-[14px] border border-slate-200 bg-slate-50 px-3 py-2 ${
        wide ? "min-w-[260px] justify-between" : "justify-between"
      }`}
    >
      <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">{label}</span>
      <span className={`font-semibold text-slate-800 ${wide ? "text-xs" : "text-sm"}`}>{value}</span>
    </div>
  );
}

function VersionPill({ meta, className = "" }: { meta: BuildMeta; className?: string }) {
  const baseVersion = meta.displayVersion || meta.releaseLabel?.replace(/^v/, "") || meta.version || "1.0.0";
  const commitShort = String(meta.commitHash || "").trim().slice(0, 7);
  const versionText = commitShort && !baseVersion.includes(commitShort)
    ? `${baseVersion}:${commitShort}`
    : baseVersion;
  const updatedText = meta.updatedAt || "Asia/Bangkok";

  return (
    <div className={`rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left ${className}`}>
      <div className="text-sm font-black text-slate-950">Version: {versionText}</div>
      <div className="mt-1 text-xs font-semibold text-slate-500">{updatedText}</div>
    </div>
  );
}

function ReleaseNotesButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-[38px] items-center justify-center rounded-[14px] border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
    >
      Release Notes
    </button>
  );
}

function ReleaseNotesModal({
  open,
  onClose,
  meta,
}: {
  open: boolean;
  onClose: () => void;
  meta: BuildMeta;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/50 px-4">
      <div className="w-full max-w-3xl rounded-[30px] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-violet-600">
              {meta.releaseNotesTitle || "Release Notes"}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-2xl font-bold tracking-tight text-slate-900">
                v{meta.displayVersion || meta.version}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <MetaChip>Updated {meta.updatedAt}</MetaChip>
              <MetaChip>by {meta.author}</MetaChip>
              {meta.commitHash ? <MetaChip>{meta.commitHash.slice(0, 7)}</MetaChip> : null}
            </div>
            {meta.commitMessage ? (
              <div className="mt-3 max-w-2xl rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                {meta.commitMessage}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div>
            <div className="text-sm font-bold text-slate-900">{meta.releaseNotesTitle || "Latest Updates"}</div>
            <div className="mt-3 space-y-3">
              {meta.releaseNotes.length ? (
                meta.releaseNotes.map((item, index) => (
                  <div
                    key={`${item}-${index}`}
                    className="rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-slate-800"
                  >
                    {item}
                  </div>
                ))
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                  No release notes found for this build.
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="text-sm font-bold text-slate-900">Changed Files</div>
            <div className="mt-3 space-y-3">
              {meta.changedFiles.length ? (
                meta.changedFiles.map((item, index) => (
                  <div
                    key={`${item}-${index}`}
                    className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 break-all"
                  >
                    {item}
                  </div>
                ))
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                  No changed file list found for this build.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskInboxMockup({
  currentUser,
  tasks,
  onOpenTask,
  onMarkRead,
}: {
  currentUser?: { role?: string };
  tasks: InboxTaskItem[];
  onOpenTask: (task: InboxTaskItem) => void;
  onMarkRead: (id: string) => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [inboxFilter, setInboxFilter] = useState<"all" | "unread">("all");
  const [searchText, setSearchText] = useState("");
  const [showMobileDetail, setShowMobileDetail] = useState(false);
  const activity = useEvaluationActivity();
  const readableTasks = tasks.filter(task => !task.caseId || !evaluationCaseBlocked(task, activity, currentUser));
  const unreadCount = readableTasks.filter(task => task.unread).length;
  const visibleTasks = readableTasks.filter(task =>
    (inboxFilter === "all" || task.unread) &&
    (!searchText.trim() || [task.title, task.description, task.badge, task.caseId, task.agentName, task.mailTemplate?.subject]
      .some(value => String(value || "").toLocaleLowerCase("th").includes(searchText.trim().toLocaleLowerCase("th"))))
  );
  const selectedTask = readableTasks.find(task => task.id === selectedId) || null;

  const selectTask = (task: InboxTaskItem) => {
    setSelectedId(task.id);
    setShowMobileDetail(true);
    if (task.unread) onMarkRead(task.id);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#f6f2ff] via-white to-[#f3e8ff] px-3 py-4 sm:px-5 lg:px-8">
      <div className="mx-auto max-w-[1600px] overflow-hidden rounded-[26px] border border-violet-200 bg-white shadow-[0_18px_50px_rgba(88,28,135,0.10)]">
        <PageHero
          eyebrow="Workspace"
          title="Inbox"
          subtitle="อ่านรายการและดำเนินการจากพื้นที่เดียว"
          workspaceTitle="QA Inbox"
          workspaceSubtitle="คลิกรายการด้านซ้ายเพื่อดูรายละเอียดด้านขวา"
        />
        <div className="grid min-h-[min(75vh,780px)] lg:grid-cols-[minmax(300px,36%)_minmax(0,64%)]">
          <section aria-label="Inbox list" className={`min-w-0 border-violet-100 lg:border-r ${showMobileDetail ? "hidden lg:flex" : "flex"} flex-col`}>
            <div className="sticky top-0 z-10 border-b border-violet-100 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-extrabold text-slate-900">รายการที่ได้รับ <span className="text-violet-700">({tasks.length})</span></h2>
                <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-bold text-violet-700">{unreadCount} ยังไม่อ่าน</span>
              </div>
              <label className="mt-3 block">
                <span className="sr-only">ค้นหา Inbox</span>
                <input value={searchText} onChange={event => setSearchText(event.target.value)}
                  placeholder="ค้นหาเลขเคส ผู้ส่ง หรือข้อความ"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100" />
              </label>
              <div className="mt-3 flex items-center gap-2">
                {([{ key: "all", label: "ทั้งหมด" }, { key: "unread", label: "ยังไม่อ่าน" }] as const).map(option => (
                  <button key={option.key} type="button" onClick={() => setInboxFilter(option.key)}
                    aria-pressed={inboxFilter === option.key}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${inboxFilter === option.key ? "bg-violet-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-violet-50"}`}>{option.label}</button>
                ))}
              </div>
            </div>
            <div className="max-h-[70vh] flex-1 overflow-y-auto">
              {visibleTasks.map(task => (
                <button key={task.id} type="button" onClick={() => selectTask(task)}
                  aria-pressed={selectedId === task.id}
                  className={`relative flex w-full items-start gap-3 border-b border-slate-100 px-4 py-3 text-left transition hover:bg-violet-50/70 ${selectedId === task.id ? "bg-violet-50" : "bg-white"}`}>
                  <span className={`absolute bottom-0 left-0 top-0 w-[3px] ${selectedId === task.id ? "bg-violet-600" : "bg-transparent"}`} />
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-100 text-xs font-extrabold text-violet-800">{String(task.badge || task.title || "I").slice(0,2).toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className={`truncate text-xs ${task.unread ? "font-extrabold text-slate-900" : "font-semibold text-slate-600"}`}>{task.badge} · {task.agentName || "QA Dashboard"}</span>
                      {task.unread ? <span className="h-2 w-2 shrink-0 rounded-full bg-violet-600" aria-label="ยังไม่อ่าน" /> : null}
                    </span>
                    <span className={`mt-1 block truncate text-sm ${task.unread ? "font-extrabold text-slate-950" : "font-semibold text-slate-700"}`}>{task.caseId ? task.caseId + " · " : ""}{task.title}</span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">{task.description}</span>
                    {task.count > 1 ? <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">{task.count} รายการ</span> : null}
                  </span>
                </button>
              ))}
              {!visibleTasks.length ? <p className="px-5 py-12 text-center text-sm text-slate-500">ไม่มีรายการตามตัวกรองที่เลือก</p> : null}
            </div>
          </section>
          <section aria-label="Inbox detail" className={`min-w-0 ${showMobileDetail ? "block" : "hidden lg:block"}`}>
            {selectedTask ? (
              <div className="max-h-[78vh] overflow-y-auto p-4 sm:p-6 lg:p-8">
                <button type="button" onClick={() => setShowMobileDetail(false)}
                  className="mb-4 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-violet-700 lg:hidden">← กลับไป Inbox</button>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-[11px] font-bold text-violet-700">{selectedTask.badge}</span>
                  <span className="text-xs font-semibold text-slate-500">{selectedTask.unread ? "ยังไม่อ่าน" : "อ่านแล้ว"} · {selectedTask.count} รายการ</span>
                </div>
                <h2 className="mt-4 text-xl font-extrabold text-slate-950 sm:text-2xl">{selectedTask.title}</h2>
                {selectedTask.caseId ? <p className="mt-2 text-sm font-bold text-violet-700">Case ID: {selectedTask.caseId}</p> : null}
                <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600">{selectedTask.description}</p>
                {selectedTask.mailTemplate ? (
                  <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-base font-extrabold text-slate-900">{selectedTask.mailTemplate.subject}</h3>
                      <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-violet-700">{selectedTask.mailTemplate.status}</span>
                    </div>
                    <div className="mt-3 space-y-1 text-xs text-slate-600">
                      <p>จาก: {selectedTask.mailTemplate.from || "-"}</p>
                      <p>ถึง: {selectedTask.mailTemplate.to || "-"}</p>
                    </div>
                    <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-sm leading-7 text-slate-700">
                      {selectedTask.mailTemplate.body.map((line,index) => <p key={index}>{line}</p>)}
                    </div>
                    {selectedTask.mailTemplate.footer ? <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{selectedTask.mailTemplate.footer}</p> : null}
                  </div>
                ) : null}
                <div className="mt-6 border-t border-slate-200 pt-5">
                  <button type="button" onClick={() => onOpenTask(selectedTask)}
                    className="rounded-xl bg-violet-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-violet-800">
                    {selectedTask.actionLabel || "เปิดดำเนินการ"} →
                  </button>
                  <p className="mt-3 text-xs leading-5 text-slate-500">ดำเนินการด้วยขั้นตอนและสิทธิ์ของระบบเดิม เพื่อไม่ให้เกิดการอนุมัติหรือบันทึกเคสซ้ำ</p>
                </div>
              </div>
            ) : (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center p-8 text-center">
                <div className="rounded-2xl bg-violet-50 p-5 text-3xl">✉</div>
                <h2 className="mt-4 text-lg font-extrabold text-slate-800">เลือกรายการจาก Inbox</h2>
                <p className="mt-2 text-sm text-slate-500">รายละเอียดจะปรากฏที่นี่ โดยไม่ต้องเปิดการ์ดขนาดใหญ่</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function MaintenanceScreen({
  state,
  onLogout,
  showLogout,
}: {
  state: MaintenanceState;
  onLogout?: () => void;
  showLogout?: boolean;
}) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-violet-950 to-fuchsia-900 px-5 py-8 text-white">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-4xl items-center justify-center">
        <div className="w-full overflow-hidden rounded-[36px] border border-white/15 bg-white/10 p-8 text-center shadow-[0_32px_90px_rgba(15,23,42,0.35)] backdrop-blur-xl">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-[28px] border border-white/20 bg-white/15">
            <img src="/robinhood-logo.png" alt="Robinhood QA" className="h-12 w-12 rounded-2xl bg-white/90 object-contain p-2" />
          </div>
          <div className="mt-6 text-xs font-black uppercase tracking-[0.3em] text-violet-200">Maintenance Mode</div>
          <h1 lang="en" className="mt-3 text-5xl font-black leading-none tracking-tight sm:text-7xl">OUT OF SERVICE</h1>
          <div className="mx-auto mt-4 max-w-2xl text-base leading-7 text-violet-100">
            {state.message || DEFAULT_MAINTENANCE_STATE.message}
          </div>
          <div className="mt-6 rounded-3xl border border-white/10 bg-white/10 px-4 py-3.5 text-sm font-semibold text-violet-100">
            Usage log is paused for non-admin users while maintenance mode is active.
            {state.updatedBy ? ` Last updated by ${state.updatedBy}.` : ""}
          </div>
          {showLogout ? (
            <button
              type="button"
              onClick={onLogout}
              className="mt-6 rounded-2xl border border-white/20 bg-white px-6 py-3 text-sm font-black text-violet-800 shadow-sm transition hover:bg-violet-50"
            >
              Sign out
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function FloatingChatWidget({
  open,
  currentUser,
  messages,
  onlineUsers,
  unreadCounts,
  totalUnread,
  onToggle,
  onOpenFullChat,
  onSendMessage,
  onRefresh,
}: {
  open: boolean;
  currentUser: CurrentUser;
  messages: ChatMessage[];
  onlineUsers: OnlineUser[];
  unreadCounts: Record<string, number>;
  totalUnread: number;
  onToggle: () => void;
  onOpenFullChat: () => void;
  onSendMessage: (message: string, toUser?: OnlineUser) => Promise<void>;
  onRefresh: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [selectedUsername, setSelectedUsername] = useState("team");
  const [sending, setSending] = useState(false);
  const myUsername = currentUser.username.toLowerCase();
  const unreadBadge = totalUnread > 9 ? "9+" : String(totalUnread);
  const privateUsers = onlineUsers.filter((user) => user.username.toLowerCase() !== myUsername);
  const selectedUser = privateUsers.find((user) => user.username === selectedUsername);
  const selectedRoomKey = selectedUser ? `private:${selectedUser.username.toLowerCase()}` : "team";
  const selectedRoomTitle = selectedUser ? selectedUser.displayName || selectedUser.username : "Team Room";
  const roomMessages = [...messages]
    .filter((message) => {
      if (message.deleted) return false;
      if (!selectedUser) return message.room === "team";
      if (message.room !== "private") return false;
      const otherUsername = selectedUser.username.toLowerCase();
      const sender = message.username.toLowerCase();
      const target = String(message.toUsername || "").toLowerCase();
      return (sender === myUsername && target === otherUsername) || (sender === otherUsername && target === myUsername);
    })
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-5);

  useEffect(() => {
    if (selectedUsername === "team") return;
    if (!privateUsers.some((user) => user.username === selectedUsername)) {
      setSelectedUsername("team");
    }
  }, [privateUsers, selectedUsername]);

  const handleSend = async () => {
    const message = draft.trim();
    if (!message || sending) return;
    setSending(true);
    await onSendMessage(message, selectedUser);
    setDraft("");
    setSending(false);
  };

  return (
    <div className="dashboard-chat-widget">
      {open ? (
        <div role="dialog" aria-label="Team Chat" className="dashboard-chat-panel w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_28px_80px_rgba(15,23,42,0.24)]">
          <div className="bg-gradient-to-r from-slate-950 via-violet-900 to-fuchsia-700 px-4 py-4 text-white">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-violet-100">Collaboration</div>
                <div className="mt-1 text-lg font-black">Team Chat</div>
                <div className="mt-1 text-xs font-semibold text-violet-100">
                  {onlineUsers.length} online user(s) — {totalUnread} unread message(s)
                </div>
              </div>
              <button
                type="button"
                onClick={onToggle}
                className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-black text-white transition hover:bg-white/20"
              >
                Hide
              </button>
            </div>
          </div>

          <div className="border-b border-slate-200 bg-white px-3 py-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">Selected Room</div>
                <div className="text-sm font-black text-slate-950">{selectedRoomTitle}</div>
              </div>
              <button
                type="button"
                onClick={onRefresh}
                className="rounded-full border border-slate-200 px-3 py-1 text-xs font-bold text-slate-500 transition hover:border-violet-200 hover:text-violet-700"
              >
                Refresh
              </button>
            </div>
            <div className="max-h-[190px] space-y-2 overflow-y-auto pr-1">
              <button
                type="button"
                onClick={() => setSelectedUsername("team")}
                className={`relative w-full rounded-2xl border px-3 py-2 text-left transition ${
                  selectedUsername === "team"
                    ? "border-violet-400 bg-violet-50 text-violet-800"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-violet-200"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-black">Team Room</div>
                    <div className="text-[10px] font-semibold text-slate-400">Everyone</div>
                  </div>
                  {unreadCounts.team ? (
                    <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">
                      {unreadCounts.team}
                    </span>
                  ) : null}
                </div>
              </button>
              {privateUsers.map((user) => {
                const roomKey = `private:${user.username.toLowerCase()}`;
                return (
                  <button
                    key={user.username}
                    type="button"
                    onClick={() => setSelectedUsername(user.username)}
                    className={`relative w-full rounded-2xl border px-3 py-2 text-left transition ${
                      selectedUsername === user.username
                        ? "border-sky-400 bg-sky-50 text-sky-800"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-black">{user.displayName || user.username}</div>
                        <div className="text-[10px] font-semibold text-emerald-600">Online</div>
                      </div>
                      {unreadCounts[roomKey] ? (
                        <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">
                          {unreadCounts[roomKey]}
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-h-[260px] space-y-2 overflow-y-auto bg-slate-50 px-3 py-3">
            {roomMessages.map((message) => {
              const isMine = message.username.toLowerCase() === myUsername;
              const isUnread = !isMine && (unreadCounts[getChatRoomKeyForUser(message, currentUser)] || 0) > 0;
              return (
                <div
                  key={message.id}
                  className={`rounded-2xl border px-3 py-2 text-sm shadow-sm ${
                    isUnread ? "border-rose-200 bg-white" : "border-slate-200 bg-white/80"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="truncate text-xs font-black text-slate-950">
                      {isMine ? "You" : message.displayName}
                    </div>
                    <div className="shrink-0 text-[11px] font-semibold text-slate-400">
                      {new Date(message.createdAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </div>
                  <div className={`mt-1 line-clamp-2 text-xs leading-5 ${message.deleted ? "italic text-slate-400" : "text-slate-600"}`}>
                    {message.kind === "call"
                      ? message.callStatus === "missed"
                        ? "Missed call"
                        : message.callStatus === "accepted"
                          ? "Answered call"
                          : message.callStatus === "declined"
                            ? "Declined call"
                            : message.callStatus === "ended"
                              ? "Call ended"
                              : "Ringing call"
                      : message.attachment
                        ? `${message.message || "Attachment"} — ${message.attachment.name}`
                        : message.message || "-"}
                  </div>
                  {isUnread ? (
                    <div className="mt-2 inline-flex rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.12em] text-rose-600">
                      New
                    </div>
                  ) : null}
                </div>
              );
            })}

            {!roomMessages.length ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm font-semibold text-slate-500">
                {selectedUser ? "No private messages with this user yet." : "No team messages yet."}
              </div>
            ) : null}
          </div>

          <div className="border-t border-slate-200 bg-white p-3">
            <div className="flex gap-2">
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={selectedUser ? `Send private message to ${selectedUser.displayName || selectedUser.username}` : "Send message to Team Room"}
                className="min-w-0 flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 outline-none transition focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-100"
              />
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!draft.trim() || sending}
                className="rounded-2xl bg-violet-700 px-4 py-2 text-sm font-black text-white transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                Send
              </button>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-slate-400">
                {selectedUser ? "Private: only sender and receiver can see this." : "Team: visible to everyone."}
              </div>
              <button
                type="button"
                onClick={onOpenFullChat}
                className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-black text-violet-700 transition hover:bg-violet-100"
              >
                Open Team Chat Center
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={onToggle}
        className="dashboard-chat-launcher group relative flex items-center justify-center rounded-full bg-gradient-to-br from-violet-700 via-fuchsia-600 to-rose-500 text-white shadow-[0_18px_45px_rgba(109,40,217,0.35)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_55px_rgba(109,40,217,0.42)]"
        aria-label="Open floating team chat"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className="text-sm font-black">{open ? "Chat" : "Chat"}</span>
        {totalUnread > 0 ? (
          <span className="absolute -right-1 -top-1 inline-flex min-w-7 items-center justify-center rounded-full border-2 border-white bg-rose-600 px-2 py-1 text-xs font-black text-white shadow-lg">
            {unreadBadge}
          </span>
        ) : null}
      </button>
    </div>
  );
}

function ThemePickerModal({
  lineRelease,
  lineVersion,
  open,
  selectedTheme,
  specialUsage,
  characterVersion,
  onSelect,
  onClose,
}: {
  open: boolean;
  selectedTheme: QaThemeId;
  specialUsage: SpecialUsage;
  characterVersion: CharacterCollectionState;
  lineRelease: LineDrawingRelease;
  lineVersion: LineDrawingCollectionState;
  onSelect: (theme: QaThemeId) => void;
  onClose: () => void;
}) {
  const [collection, setCollection] = useState("color");
  const [customCollectionSelected, setCustomCollectionSelected] = useState(false);
  const [festivalOverride, setFestivalOverride] = useState(false);
  const cachedThemeUsage = useMemo(() => readThemeUsageCache(), []);
  const [themeUsagePercent, setThemeUsagePercent] = useState<QaThemeUsagePercent>(() =>
    cachedThemeUsage || {
      color: 0,
      "thai-lessons": 0,
      character: 0,
      festival: 0,
      weekday: 0,
      weather: 0,
      special: 0,
      "line-drawing": 0,
    }
  );
  const [themeUsageReady, setThemeUsageReady] = useState(() => Boolean(cachedThemeUsage));
  const themeUsageRefreshInFlight = useRef(false);

  const refreshThemeUsage = useCallback(async (force = false) => {
    // Decorative collection-use percentages may reuse a fresh display cache;
    // permission, suspension, and login reads still use authoritative data.
    if (firestoreReadWaitMs() > 0 || themeUsageRefreshInFlight.current || (!force && isCachedThemeUsageFresh())) return;
    themeUsageRefreshInFlight.current = true;
    try {
      const snapshot = await getDocs(firestoreCollection(firebaseDb, "qa_user_profiles"));
      recordFirestoreSnapshotDocs("themes:decorative-profile-summary", snapshot.docs.length);
      const activeProfiles = snapshot.docs
        .map((item) => item.data())
        .filter((row: any) => String(row?.status || "Active") !== "Suspended");
      const total = activeProfiles.length;
      const counts: Record<QaThemeCollectionId, number> = {
        color: 0,
        "thai-lessons": 0,
        character: 0,
        festival: 0,
        weekday: 0,
        weather: 0,
        special: 0,
        "line-drawing": 0,
      };
      activeProfiles.forEach((row: any) => {
        counts[themeCollectionFromProfile(row)] += 1;
      });
      const nextPercent: QaThemeUsagePercent = {
        color: total ? Math.round((counts.color / total) * 100) : 0,
        "thai-lessons": total ? Math.round((counts["thai-lessons"] / total) * 100) : 0,
        character: total ? Math.round((counts.character / total) * 100) : 0,
        festival: total ? Math.round((counts.festival / total) * 100) : 0,
        weekday: total ? Math.round((counts.weekday / total) * 100) : 0,
        weather: total ? Math.round((counts.weather / total) * 100) : 0,
        special: total ? Math.round((counts.special / total) * 100) : 0,
        "line-drawing": total ? Math.round((counts["line-drawing"] / total) * 100) : 0,
      };
      setThemeUsagePercent(nextPercent);
      writeThemeUsageCache(nextPercent);
      setThemeUsageReady(true);
    } catch (error) {
      // Keep the last cached percentage visible. Do not show loading/error text in the picker.
      noteFirestoreReadError(error);
      console.warn("Theme usage summary unavailable", error);
    } finally {
      themeUsageRefreshInFlight.current = false;
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    const latestCached = readThemeUsageCache();
    if (latestCached) {
      setThemeUsagePercent(latestCached);
      setThemeUsageReady(true);
    }
    void refreshThemeUsage();
    let refreshTimer: ReturnType<typeof window.setTimeout> | undefined;
    const handleThemeUsageUpdated = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void refreshThemeUsage(true), 120);
    };
    window.addEventListener("qa-theme-usage-updated", handleThemeUsageUpdated);
    return () => {
      window.clearTimeout(refreshTimer);
      window.removeEventListener("qa-theme-usage-updated", handleThemeUsageUpdated);
    };
  }, [open, refreshThemeUsage]);

  useEffect(() => {
    if (!open) return;
    const sync = () => {
      setCustomCollectionSelected(document.documentElement.dataset.qaWeekdayCollection === "auto");
      setFestivalOverride(Boolean(document.documentElement.dataset.qaFestivalOverride));
    };
    sync();
    setCollection(document.documentElement.dataset.qaFestivalOverride ? "festival"
      : document.documentElement.dataset.qaLineDrawingTheme ? "line-drawing"
      : document.documentElement.dataset.qaSpecialTheme ? "special"
      : document.documentElement.dataset.qaWeatherCollection === "auto" ? "weather"
      : document.documentElement.dataset.qaWeekdayCollection === "auto" ? "weekday"
      : selectedTheme === "textbook-train" ? "thai-lessons"
      : QA_THEME_OPTIONS.find((theme) => theme.id === selectedTheme)?.patternImage ? "character" : "color");
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-qa-weekday-collection", "data-qa-festival-override"] });
    return () => observer.disconnect();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  useEffect(() => { if (!lineRelease.allowed && collection === "line-drawing") setCollection("color"); }, [lineRelease.allowed, collection]);
  if (!open) return null;

  return (
    <div
      data-theme-picker-v1="true"
      className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="qa-theme-picker-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] border border-violet-200 bg-white shadow-[0_28px_80px_rgba(30,16,60,0.28)]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-violet-100 bg-gradient-to-r from-violet-50 via-white to-fuchsia-50 px-5 py-5 sm:px-6">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-violet-100 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.15em] text-violet-700">
              <SidebarGlyph name="theme" />
              Appearance
            </div>
            <h2 id="qa-theme-picker-title" className="text-xl font-medium text-slate-950">
              เลือก Theme ที่ต้องการ
            </h2>
            <p className="mt-1 text-sm font-normal text-slate-500">
              เลือก Collection แล้วดูภาพตัวอย่างก่อนใช้งาน
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-xl text-slate-500 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700"
            aria-label="ปิดหน้าต่างเลือก Theme"
          >
            ×
          </button>
        </header>

        <div className="qa-theme-collection-navigation">
          <div className="qa-theme-collection-label">Collection</div>
          <div role="tablist" aria-label="Theme Collections" className="qa-theme-collection-tabs">
            {[
              ["color", "Color Collection"],
              ["thai-lessons", "Thai Lessons Collection"],
              ["character", "Character Collection"],
              ["festival", "Festival Collection"],
              ["weekday", "7 Days Collection"],
              ["weather", "Weather Collection"],
              ["special", "Special Collection"],
              ...(lineRelease.allowed ? [["line-drawing", "Line Drawing Collection"]] : []),
            ].map(([id, label], index, items) => (
              <button key={id} id={`qa-collection-tab-${id}`} type="button" role="tab"
                aria-selected={collection === id} aria-controls="qa-theme-collection-panel"
                tabIndex={collection === id ? 0 : -1}
                onClick={() => setCollection(id)}
                onKeyDown={(event) => {
                  const next = event.key === "ArrowRight" ? (index + 1) % items.length
                    : event.key === "ArrowLeft" ? (index + items.length - 1) % items.length
                    : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
                  if (next < 0) return;
                  event.preventDefault();
                  setCollection(items[next][0]);
                  document.getElementById(`qa-collection-tab-${items[next][0]}`)?.focus();
                }}>{label}</button>
            ))}
          </div>
        </div>
        {themeUsageReady ? (
          <div className="px-5 pt-3 text-right text-xs font-normal text-slate-500 sm:px-6">
            {`ผู้ใช้งาน ${themeUsagePercent[collection as QaThemeCollectionId] ?? 0}% เลือกใช้ Collection นี้`}
          </div>
        ) : null}
        <div id="qa-theme-collection-panel" role="tabpanel" aria-labelledby={`qa-collection-tab-${collection}`}
          data-qa-picker-collection={collection}
          className="qa-theme-collection-panel grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2 sm:p-6">
          <LineDrawingCollection release={lineRelease} version={lineVersion} onUpgrade={upgradeLineDrawingCollection} selectedTheme={selectedTheme} onSelect={id => onSelect(id as QaThemeId)} />
          <WeatherCollection />
          <SpecialCollection usage={specialUsage} selectedTheme={selectedTheme} onSelect={(id) => {
            if (specialUsage.ready && specialUsage.unlocked) onSelect(id as QaThemeId);
          }} />
          <CharacterCollection version={characterVersion} selectedTheme={selectedTheme} onSelect={id => onSelect(id as QaThemeId)} />
          {collection === "thai-lessons" ? (
            <article data-qa-theme-collection="thai-lessons" className="qa-thai-lessons-card"
              data-selected={selectedTheme === "textbook-train" && !customCollectionSelected && !festivalOverride}>
              <button type="button" className="qa-thai-lessons-hitarea"
                aria-label="เลือกใช้ธีมตา-มา-รถ-ไฟ ป.1"
                aria-pressed={selectedTheme === "textbook-train" && !customCollectionSelected && !festivalOverride}
                onClick={() => { onSelect("textbook-train"); onClose(); }} />
              <div className="qa-thai-lessons-cover">
                <img src="/textbook-theme/landscape-watercolor-v2.jpg" loading="lazy" alt="ภาพสีน้ำรถไฟที่สถานีชนบท คุณตาอ่านหนังสือกับนักเรียน" />
                <span className="qa-thai-lessons-cover-action" aria-hidden="true">
                  {selectedTheme === "textbook-train" && !customCollectionSelected && !festivalOverride ? "กำลังใช้งานธีมนี้ ✓" : "เลือกใช้ธีมนี้"}
                </span>
                <span className="qa-thai-lessons-cover-stamp">ป.1</span>
              </div>
              <div className="qa-thai-lessons-details">
                <span className="qa-thai-lessons-eyebrow">THAI LESSONS COLLECTION</span>
                <h3>ตา-มา-รถ-ไฟ ป.1</h3>
                <p>รถไฟ คุณตาและนักเรียน ภาพสีน้ำบนกระดาษครีม พร้อมไอคอนหนังสือเรียน</p>
                <span className="qa-thai-lessons-action" aria-hidden="true">
                  {selectedTheme === "textbook-train" && !customCollectionSelected && !festivalOverride ? "กำลังใช้งานธีมนี้ ✓" : "เลือกใช้ธีมนี้"}
                </span>
              </div>
            </article>
          ) : null}
          {QA_THEME_OPTIONS.filter((theme) => theme.id !== "textbook-train" && !isSpecialTheme(theme.id) && !isLineDrawingTheme(theme.id) && !(theme.patternImage && characterVersion.version === 2)).map((theme) => {
            const selected = theme.id === selectedTheme && !customCollectionSelected && !festivalOverride && document.documentElement.dataset.qaWeatherCollection !== "auto";
            return (
              <button
                key={theme.id}
                data-qa-theme-collection={theme.patternImage ? "character" : "color"}
                data-qa-color-option={theme.patternImage ? undefined : theme.id}
                style={theme.patternImage ? undefined : { "--color-accent": theme.swatches[0], "--color-deep": theme.swatches[1], "--color-highlight": theme.swatches[2] } as React.CSSProperties}
                type="button"
                onClick={() => onSelect(theme.id)}
                aria-pressed={selected}
                className={`flex min-h-[76px] items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                  selected
                    ? "border-violet-500 bg-violet-50 shadow-[0_8px_24px_rgba(109,40,217,0.12)] ring-2 ring-violet-100"
                    : "border-slate-200 bg-white hover:border-violet-300 hover:bg-violet-50/50"
                }`}
              >
                <span className={`relative flex min-w-[72px] shrink-0 items-center justify-center gap-1 ${theme.patternImage ? "" : "qa-color-preview"}`} aria-hidden="true">
                  {!theme.patternImage && !theme.sceneImage && <span className="qa-color-preview-window"><span className="qa-color-preview-sidebar" /><span className="qa-color-preview-content"><i className="qa-color-preview-heading" /><span><i /><i /></span><i className="qa-color-preview-action" /></span></span>}
                  {theme.patternImage ? (
                    <span
                      className="h-12 w-[72px] rounded-xl border border-white/80 bg-center shadow-sm"
                      style={{
                        backgroundColor: theme.swatches[2],
                        backgroundImage: `url(${theme.patternImage})`,
                        backgroundSize: "92px 92px",
                      }}
                    />
                  ) : theme.sceneImage ? (
                    <span className="h-12 w-[88px] overflow-hidden rounded-xl border border-[#d7c39a] bg-[#f8f0db] shadow-sm">
                      <img src={theme.sceneImage} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </span>
                  ) : theme.swatches.map((color, index) => (
                    <span
                      key={color}
                      className={`qa-color-swatch ${index === 1 ? "h-10 w-6" : "h-10 w-3"} rounded-full`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="qa-color-name block text-sm font-medium text-slate-900">
                    {theme.label}
                  </span>
                  <span className="mt-1 block text-xs font-normal text-slate-500">
                    {selected ? "✓ กำลังใช้งาน" : theme.description || "ใช้โทนสีนี้"}
                  </span>
                </span>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm ${
                    selected ? "bg-violet-700 text-white" : "border border-slate-200 text-transparent"
                  }`}
                  aria-hidden="true"
                >
                  ✓
                </span>
              </button>
            );
          })}
        </div>

        <footer className="flex items-center justify-end gap-3 border-t border-slate-100 bg-slate-50 px-5 py-3 text-xs font-normal text-slate-500 sm:px-6">

          <button type="button" onClick={onClose} className="rounded-xl bg-slate-900 px-4 py-2 font-medium text-white transition hover:bg-violet-800">
            เสร็จแล้ว
          </button>
        </footer>
      </section>
    </div>
  );
}

// No account details, cached cases or privileged workspace actions are mounted
// while the authoritative permission/session read is unavailable.
function QaAccessRecoveryScreen({ quota, busy, message, onRetry, onLogout, ownerCandidate, onReauthenticate }: {
  quota: boolean; busy: boolean; message: string; onRetry: () => void; onLogout: () => void; ownerCandidate?: string; onReauthenticate?: () => void;
}) {
  const retryRef = useRef(onRetry);
  retryRef.current = onRetry;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const nextAutoRetry = useRef(Date.now() + 300_000);
  const nextManualRetry = useRef(0);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (quota && !busyRef.current && document.visibilityState === "visible" && navigator.onLine !== false && now >= nextAutoRetry.current) {
        nextAutoRetry.current = now + 300_000;
        nextManualRetry.current = now + 60_000;
        retryRef.current();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [quota]);
  const manualRetry = () => {
    const now = Date.now();
    if (busyRef.current || now < nextManualRetry.current) return;
    nextManualRetry.current = now + 60_000;
    nextAutoRetry.current = now + 300_000;
    setClock(now);
    retryRef.current();
  };
  const cooldown = Math.max(0, Math.ceil((nextManualRetry.current - clock) / 1000));
  const sparksAvailable = ["supabase", "hybrid"].includes(String(import.meta.env?.VITE_SPARKS_AUTH_MODE || ""));
  return (
    <main data-qa-access-recovery="true" className="min-h-screen bg-slate-50 px-5 py-10 text-slate-900" style={{ fontFamily: "var(--qa-web-font)" }}>
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center gap-3 border-b border-slate-200 pb-5">
          <img src="/robinhood-logo.png" alt="" className="h-10 w-10 object-contain" />
          <div><div className="text-lg font-semibold">Robinhood QA Operations</div><div className="text-xs text-slate-500">Limited Access</div></div>
        </header>
        <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" aria-live="polite">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-700">{quota ? "Firestore quota limit" : "Access verification unavailable"}</div>
          <h1 className="mt-2 text-xl font-semibold">{quota ? "ฐานข้อมูลจำกัดการใช้งานชั่วคราว" : "ตรวจสอบสิทธิ์ไม่สำเร็จ"}</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">{quota ? "ระบบยังเปิดอยู่ แต่ไม่สามารถตรวจสอบสิทธิ์และโหลดข้อมูล QA จากฐานข้อมูลได้ในขณะนี้ ไม่จำเป็นต้องออกจากระบบเพื่อทดลองเชื่อมต่อใหม่" : message}</p>
          <p className="mt-2 text-sm leading-6 text-slate-600">ข้อมูลเคส คะแนน รายงาน และการแก้ไขสิทธิ์ยังไม่เปิดให้ใช้งาน จนกว่าจะตรวจสอบสิทธิ์กับระบบกลางสำเร็จ</p>
          {quota && <p className="mt-3 text-xs text-slate-500">ระบบตรวจสอบการเชื่อมต่อใหม่อัตโนมัติทุก 5 นาทีขณะเปิดหน้านี้และออนไลน์</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" disabled={busy || cooldown > 0} onClick={manualRetry} className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "กำลังตรวจสอบ..." : cooldown > 0 ? "ลองใหม่ได้ใน " + cooldown + " วินาที" : "ตรวจสอบการเชื่อมต่อใหม่"}</button>
            {quota && ownerCandidate && onReauthenticate && <button type="button" disabled={busy} onClick={onReauthenticate} className="rounded-xl border border-violet-300 px-4 py-2 text-sm font-medium text-violet-800 disabled:opacity-50">ยืนยันด้วยรหัสผ่าน QA เดิม</button>}
            <button type="button" disabled={busy} onClick={onLogout} className="rounded-xl border border-slate-300 px-4 py-2 text-sm disabled:opacity-50">ออกจากระบบ</button>
          </div>
        </section>
        {sparksAvailable && <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">QA Sparks</h2><p className="mt-1 text-sm leading-6 text-slate-600">เปิดระบบแยกและยืนยันตัวตนผ่านอีเมล โดยไม่ใช้สิทธิ์ QA Dashboard ที่ยังตรวจสอบไม่ได้</p>
          <a href="/?sparks=1" className="mt-3 inline-flex rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium">เปิด QA Sparks</a>
        </section>}
      </div>
    </main>
  );
}

export default function App() {
  const [globalSidebarCollapsed, setGlobalSidebarCollapsed] = useState(false);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [storedUserCandidate] = useState<CurrentUser | null>(() => readStoredUser());
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const offlineQa = currentUser?.draftOnly === true;
  const verifiedOwnerRecovery = offlineQa && !currentUser?.personalRecovery && currentUser?.username === "songpon" && currentUser?.role === "Quality Assurance";
  const offlineQaRef = useRef(false);
  offlineQaRef.current = offlineQa;
  const ownerRecoveryGrantRef = useRef(0);
  const recoveryIdentityLeaseMs = 15 * 60_000;
  const recoveryActivityWriteRef = useRef(0);
  // A single generation prevents an automatic recovery from overriding a manual login.
  const recoveryAutoAttemptRef = useRef(0);
  const [recoverySparksActor, setRecoverySparksActor] = useState<{username:string;displayName:string;role:string;status:string}|null>(null);
  const [recoveryCentralReady, setRecoveryCentralReady] = useState(false);
  const [recoveryResumeBusy, setRecoveryResumeBusy] = useState(false);
  const recoveryResumeAttemptRef = useRef(0);
  const recoveryResumeInFlightRef = useRef(false);
  const recoveryResumeActorRef = useRef("");
  recoveryResumeActorRef.current = currentUser ? `${currentUser.username}:${currentUser.loginAt}:${currentUser.draftOnly === true}` : "";
  const [ownerRecoveryDirectory, setOwnerRecoveryDirectory] = useState<Array<{username:string;displayName:string;agentName:string;role:string}>>([]);
  const [ownerRecoveryNotice, setOwnerRecoveryNotice] = useState("");
  const ownerQuotaLoginRef = useRef(false);
  const ownerRecoveryFailureRef = useRef("");
  const characterVersion = useCharacterCollectionAccount(currentUser?.username);
  const lineDrawingVersion = useLineDrawingCollectionAccount(currentUser?.username);
  const specialUsage = useSpecialThemeUsage(currentUser?.username);
  const lineDrawingRelease = useLineDrawingRelease(currentUser);
  const [selectedTheme, setSelectedTheme, themePreferenceReady, themePreference] = useUserThemePreference(currentUser?.username, specialUsage, lineDrawingRelease);
  const [coachingAssignmentAllowed, setCoachingAssignmentAllowed] = useState(false);
  const [coachingRecords, setCoachingRecords] = useState<StoredCoachingRecord[]>([]);
  const [coachingAppointmentsOpen, setCoachingAppointmentsOpen] = useState(false);
  const [sessionValidationPending, setSessionValidationPending] = useState(
    () => Boolean(storedUserCandidate) || recoveryRestoreHintIsRecent() || new URLSearchParams(window.location.search).get("qa-recovery") === "1"
  );
  const [sessionRestoreQuota, setSessionRestoreQuota] = useState(false);
  const freshAccessRequiredRef = useRef(false);
  const [sessionRestoreAttempt, setSessionRestoreAttempt] = useState(0);
  const [username, setUsername] = useState(
    () => readLocalStorageSafely(REMEMBERED_USERNAME_KEY) || ""
  );
  const loginTheme = useLoginAppearance({
    authenticated: Boolean(currentUser),
    accountUsername: currentUser?.username || "",
    loginUsername: username,
    lineDrawingPublished: lineDrawingRelease.ready && lineDrawingRelease.published,
    ready: themePreferenceReady && characterVersion.ready && (!isLineDrawingTheme(selectedTheme) || lineDrawingVersion.ready) && (!isSpecialTheme(selectedTheme) || (specialUsage.ready && specialUsage.unlocked)),
    themeId: selectedTheme,
    preference: themePreference,
    characterVersion: characterVersion.version,
    lineDrawingVersion: lineDrawingVersion.version,
  });
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginStep, setLoginStep] = useState<"username" | "password">("username");
  const [loginUsernameStatus, setLoginUsernameStatus] = useState<
    "idle" | "checking" | "valid" | "invalid"
  >("idle");
  const [verifiedLoginDisplayName, setVerifiedLoginDisplayName] = useState("");
  const [rememberLogin, setRememberLogin] = useState(
    () => Boolean(readLocalStorageSafely(REMEMBERED_USERNAME_KEY))
  );
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [temporaryLoginNotice, setTemporaryLoginNotice] = useState("");
  const [showSessionWarning, setShowSessionWarning] = useState(false);

  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState("");
  const [newPasswordInput, setNewPasswordInput] = useState("");
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState("");
  const [changePasswordError, setChangePasswordError] = useState("");
  const [changePasswordSuccess, setChangePasswordSuccess] = useState("");
  const [changePasswordPromptReason, setChangePasswordPromptReason] = useState("");

  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState(false);
  const [forgotUsernameInput, setForgotUsernameInput] = useState("");
  const [forgotEmailInput, setForgotEmailInput] = useState("");
  const [forgotPasswordError, setForgotPasswordError] = useState("");
  const [forgotPasswordSuccess, setForgotPasswordSuccess] = useState("");

  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false);
  const [resetTargetUsername, setResetTargetUsername] = useState("");
  const [resetResultMessage, setResetResultMessage] = useState("");
  const [passwordResetRequests, setPasswordResetRequests] = useState<PasswordResetRequest[]>([]);
  const [inboxTasks, setInboxTasks] = useState<InboxTaskItem[]>([]);
  const [inboxReturnTitle, setInboxReturnTitle] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [webRtcSignals, setWebRtcSignals] = useState<WebRtcSignal[]>([]);
  const [roleOverrides, setRoleOverrides] = useState<Record<string, UserRole>>({});
  const [profileOverrides, setProfileOverrides] = useState<Record<string, UserProfileSnapshot>>({});
  const [rolePermissions, setRolePermissions] = useState<RolePermissionMap>(() => buildRolePermissionOverrides([]));
  const [accessRulesReady, setAccessRulesReady] = useState(false);
  const [individualPermissionError, setIndividualPermissionError] = useState("");
  const [individualPermissionQuota, setIndividualPermissionQuota] = useState(false);
  // Retain only permissions verified for this exact live session in this tab.
  const verifiedAccessRef = useRef<{ identity: string; verifiedAt: number } | null>(null);
  const permissionActorRef = useRef("");
  permissionActorRef.current = currentUser ? currentUser.username + ":" + (currentUser.sessionId || "") : "";
  const [individualPermissionRefreshing, setIndividualPermissionRefreshing] = useState(false);
  const [buildMeta, setBuildMeta] = useState<BuildMeta>(() => ({
    ...DEFAULT_BUILD_META,
    commitHash: EMBEDDED_DEPLOY_COMMIT_SHA || DEFAULT_BUILD_META.commitHash,
  }));
  const activeThemeOption = useMemo(
    () => QA_THEME_OPTIONS.find((theme) => theme.id === selectedTheme) || QA_THEME_OPTIONS[0],
    [selectedTheme]
  );
  const [effectiveThemeId, setEffectiveThemeId] = useState(() => document.documentElement.dataset.qaTheme || selectedTheme);
  const [sidebarThemeCollection, setSidebarThemeCollection] = useState<"weekday" | "weather" | "festival" | "">("");

  useEffect(() => {
    const syncSidebarThemeCollection = () => {
      let customPreference = "";
      try {
        customPreference = window.localStorage.getItem(QA_CUSTOM_THEME_STORAGE_KEY) || "";
      } catch {
        customPreference = "";
      }

      const root = document.documentElement;
      setEffectiveThemeId(root.dataset.qaTheme || selectedTheme);
      if (root.dataset.qaFestivalOverride) {
        setSidebarThemeCollection("festival");
        return;
      }
      if (customPreference === "weather-auto" || root.dataset.qaWeatherCollection === "auto") {
        setSidebarThemeCollection("weather");
        return;
      }
      if (customPreference === "weekday-auto" || /^weekday-/.test(customPreference) || root.dataset.qaWeekdayCollection === "auto") {
        setSidebarThemeCollection("weekday");
        return;
      }
      if (root.dataset.qaFestivalOverride) {
        setSidebarThemeCollection("festival");
        return;
      }
      setSidebarThemeCollection("");
    };

    syncSidebarThemeCollection();
    const observer = new MutationObserver(syncSidebarThemeCollection);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-qa-theme", "data-qa-weekday-collection", "data-qa-weather-collection", "data-qa-festival-override"],
    });
    window.addEventListener("qa-appearance-change", syncSidebarThemeCollection);
    window.addEventListener("storage", syncSidebarThemeCollection);
    return () => {
      observer.disconnect();
      window.removeEventListener("qa-appearance-change", syncSidebarThemeCollection);
      window.removeEventListener("storage", syncSidebarThemeCollection);
    };
  }, []);

  const activeThemePreviewOption = QA_THEME_OPTIONS.find(theme => theme.id === effectiveThemeId) || activeThemeOption;
  const activeWeekdayIndex = WEEKDAY_IDS.indexOf(effectiveThemeId);
  const sidebarThemeLabel =
    effectiveThemeId === "textbook-train" ? "บทเรียนภาษาไทย · ตา-มา-รถ-ไฟ ป.1" : isLineDrawingTheme(effectiveThemeId) ? `Line Drawing · Ink & Paper${lineDrawingVersion.version === 2 ? " 2.0" : ""}` : characterVersion.version === 2 && characterThemeFor(effectiveThemeId)
      ? `Character V2 · ${activeThemePreviewOption.label}`
      : isSpecialTheme(effectiveThemeId)
      ? `Special · ${activeThemePreviewOption.label}`
      : FESTIVAL_LABELS[effectiveThemeId]
      ? `Festival · ${FESTIVAL_LABELS[effectiveThemeId]}`
      : activeWeekdayIndex >= 0
        ? `7 Days · วัน${WEEKDAY_LABELS[activeWeekdayIndex]}`
        : sidebarThemeCollection === "weather"
          ? "Weather Collection"
          : activeThemePreviewOption.label;

  // data-create-evaluation-multitab-v5
  const [normalMaintenanceState, setMaintenanceState] = useState<MaintenanceState>(DEFAULT_MAINTENANCE_STATE);
  type BackupMaintenanceRow = {enabled:boolean;message:string;updated_at:string;ends_at:string|null;control_state?:MaintenanceControlState|null};
  const [emergencyMaintenance,setEmergencyMaintenance]=useState<BackupMaintenanceRow|null>(null);
  const [emergencyClock,setEmergencyClock]=useState(Date.now());
  const [emergencyBusy,setEmergencyBusy]=useState(false);

  const backupEffective=emergencyMaintenance?.control_state?maintenanceStateAt(emergencyMaintenance.control_state,emergencyClock):null;
  const emergencyActive=backupEffective ? backupEffective.enabled : Boolean(emergencyMaintenance?.enabled && (!emergencyMaintenance.ends_at || Date.parse(emergencyMaintenance.ends_at)>emergencyClock));
  const backupMaintenanceIncident=emergencyActive||backupEffective?.status==="scheduled";
  const maintenanceState:MaintenanceState=emergencyActive?{...normalMaintenanceState,enabled:true,message:backupEffective?.message||emergencyMaintenance!.message,updatedAt:emergencyMaintenance!.updated_at,updatedBy:"songpon"}:normalMaintenanceState;
  useEffect(()=>{
    let cancelled=false,checking=false;
    const refresh=async()=>{
      if(checking||navigator.onLine===false)return;
      checking=true;
      try{
        const res=await fetch("/api/sparks-auth?action=qa-emergency-maintenance",{cache:"no-store",signal:AbortSignal.timeout(12000)});
        if(!res.ok)return;
        const row=await res.json();
        if(!cancelled&&typeof row.enabled==="boolean"&&typeof row.updated_at==="string")setEmergencyMaintenance(old=>!old||Date.parse(row.updated_at)>=Date.parse(old.updated_at)?row:old);
      }catch{}finally{checking=false;}
    };
    const tick=()=>{setEmergencyClock(Date.now());if(document.visibilityState==="visible")void refresh();};
    tick();const timer=window.setInterval(tick,15000);
    window.addEventListener("focus",tick);window.addEventListener("online",tick);
    return()=>{cancelled=true;window.clearInterval(timer);window.removeEventListener("focus",tick);window.removeEventListener("online",tick);};
  },[]);
  // Use the original Maintenance panel and its confirmation, not a second UI.
  const changeEmergencyMaintenance=async(operation:"save"|"restore"|"cancel",state:MaintenanceControlState)=>{
    if(emergencyBusy||!emergencyMaintenance)throw Error("ยังตรวจสอบสถานะ Maintenance จากระบบสำรองไม่ได้");
    setEmergencyBusy(true);
    try{
      const res=await fetch("/api/sparks-auth",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({action:"qa-emergency-maintenance",operation,state,expected:emergencyMaintenance.updated_at}),signal:AbortSignal.timeout(25000)});
      const row=await res.json().catch(()=>null);
      if(!res.ok||!row?.control_state||typeof row.updated_at!=="string")throw Error(row?.error||"บันทึกไม่สำเร็จ กรุณายืนยันบัญชี Owner และตรวจสถานะอีกครั้ง");
      setEmergencyMaintenance(row);setEmergencyClock(Date.now());
      return row as BackupMaintenanceRow;
    }finally{setEmergencyBusy(false);}
  };
  const [userAdminSection, setUserAdminSection] = useState<UserAdminSection>(() => {
    try {
      return normalizeUserAdminSection(new URL(window.location.href).searchParams.get("adminSection"));
    } catch {
      return "maintenance";
    }
  });
  const [showReleaseNotesModal, setShowReleaseNotesModal] = useState(false);
  const [guideDrawerOpen, setGuideDrawerOpen] = useState(false);
  const closeGuideDrawer = useCallback(() => setGuideDrawerOpen(false), []);
  const [floatingChatOpen, setFloatingChatOpen] = useState(false);
  const [liveNow, setLiveNow] = useState(() => new Date());
  const [workspaceProfilePhoto, setWorkspaceProfilePhoto] = useState("");
  const [workspaceProfilePhotoUploading, setWorkspaceProfilePhotoUploading] = useState(false);
  const [workspaceProfilePhotoError, setWorkspaceProfilePhotoError] = useState("");
  const [qaDataRefreshKey, setQaDataRefreshKey] = useState(() => {
    const stored = Number(window.localStorage.getItem(QA_DATA_REFRESH_STORAGE_KEY) || 0);
    return Number.isFinite(stored) ? stored : 0;
  });
  const [qaDataCheckedAt, setQaDataCheckedAt] = useState(0);

  const refreshQaDashboardData = useCallback(() => {
    if(offlineQaRef.current) return Date.now();
    const nextKey = Date.now();
    invalidateStoredEvaluationCache();
    clearAppealEventReadCache(true);
    setQaDataRefreshKey(nextKey);
    try { window.localStorage.setItem(QA_DATA_REFRESH_STORAGE_KEY, String(nextKey)); } catch { /* Refresh still works without browser storage. */ }
    window.dispatchEvent(new CustomEvent("qa-dashboard-data-refresh", { detail: nextKey }));
    return nextKey;
  }, []);

  useEffect(() => {
    const refreshDeletedCase = () => { refreshQaDashboardData(); };
    window.addEventListener("qa-dashboard:evaluation-deleted", refreshDeletedCase);
    return () => window.removeEventListener("qa-dashboard:evaluation-deleted", refreshDeletedCase);
  }, [refreshQaDashboardData]);

  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    try {
      const initialTab = normalizeAppTab(new URL(window.location.href).searchParams.get("tab"));
      const storedTab = normalizeAppTab(window.sessionStorage.getItem(ACTIVE_TAB_SESSION_STORAGE_KEY));
      const requestedTab = initialTab || storedTab || "dashboard";
      return requestedTab === "summary" ? "dashboard" : requestedTab;
    } catch {
      return "dashboard";
    }
  });
  const [dashboardSubTab, setDashboardSubTab] = useState<"overview" | "case-detail">("overview");

  useDashboardAutoRefresh(Boolean(currentUser) && activeTab === "dashboard", qaDataRefreshKey, refreshQaDashboardData, fetchDashboardRevision, setQaDataCheckedAt);

  // Recover display reads without treating a cached response as quota recovery.
  // This never grants permissions, resumes offline identities or writes data.
  useEffect(() => {
    if (!currentUser?.sessionId || offlineQa) return;
    let disposed = false, checking = false;
    const check = async () => {
      if (disposed || checking || document.visibilityState !== "visible" || navigator.onLine === false || !hasFirestoreReadBackoff()) return;
      checking = true;
      try {
        const recovered = await probeFirestoreReadRecovery(async () => {
          const name = String(import.meta.env.VITE_FIREBASE_QA_EVALUATION_COLLECTION || import.meta.env.VITE_QA_EVALUATION_TABLE || "qa_evaluations");
          const result = await getDocsFromServer(firestoreProbeQuery(firestoreCollection(firebaseDb, name), firestoreProbeLimit(1)));
          recordFirestoreSnapshotDocs("quota:recovery-probe", result.docs.length);
        });
        if (recovered && !disposed && !offlineQaRef.current) refreshQaDashboardData();
      } finally { checking = false; }
    };
    const request = () => { void check(); };
    request();
    const timer = window.setInterval(request, 60_000);
    window.addEventListener("qa-dashboard:quota-recovery-check", request);
    window.addEventListener("focus", request);
    window.addEventListener("online", request);
    document.addEventListener("visibilitychange", request);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("qa-dashboard:quota-recovery-check", request);
      window.removeEventListener("focus", request);
      window.removeEventListener("online", request);
      document.removeEventListener("visibilitychange", request);
    };
  }, [currentUser?.username, currentUser?.sessionId, offlineQa, refreshQaDashboardData]);

  const [openWorkspaceTabs, setOpenWorkspaceTabs] = useState<WorkspaceTabKey[]>(() => {
    try {
      const stored = JSON.parse(window.sessionStorage.getItem(OPEN_WORKSPACE_TABS_SESSION_STORAGE_KEY) || "[]");
      const valid = Array.isArray(stored)
        ? stored.map(normalizeWorkspaceTabKey).filter(Boolean) as WorkspaceTabKey[]
        : [];
      return ["dashboard", ...valid.filter((item) => item !== "dashboard" && item !== "summary" && item !== "case-detail")];
    } catch {
      return ["dashboard"];
    }
  });
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<WorkspaceTabKey>(() => {
    const stored = normalizeWorkspaceTabKey(window.sessionStorage.getItem(ACTIVE_WORKSPACE_TAB_SESSION_STORAGE_KEY));
    return stored && stored !== "summary" && stored !== "case-detail"
      ? stored
      : (activeTab as WorkspaceTabKey) || "dashboard";
  });
  const dashboardShortcutsVisible = activeTab === "dashboard" && activeWorkspaceTab === "dashboard";

  useEffect(() => {
    if (!dashboardShortcutsVisible || dashboardSubTab !== "overview") {
      setCoachingAppointmentsOpen(false);
    }
    if (!dashboardShortcutsVisible) {
      setFloatingChatOpen(false);
      setGuideDrawerOpen(false);
    }
  }, [dashboardShortcutsVisible, dashboardSubTab]);
  const [sidebarGroupsOpen, setSidebarGroupsOpen] = useState<Record<string, boolean>>(() => {
    const defaults = { performance: true, qa: false, appeals: false, quality: false, tools: false, workspace: false, admin: false, system: false, account: false };
    try {
      const stored = JSON.parse(window.sessionStorage.getItem(SIDEBAR_GROUPS_SESSION_STORAGE_KEY) || "{}");
      return { ...defaults, ...(stored && typeof stored === "object" ? stored : {}) };
    } catch {
      return defaults;
    }
  });
  const [accountMenuValue, setAccountMenuValue] = useState("");
  const [sidebarPermissionNotice, setSidebarPermissionNotice] = useState("");

  // data-workspace-view-state-v134
  const [selectedAgentGlobal, setSelectedAgentGlobal] = useState("");
  const [selectedMonthGlobal, setSelectedMonthGlobal] = useState(() => getCurrentMonthKey());
  const [selectedWeekGlobal, setSelectedWeekGlobal] = useState("all");

  const [caseSelectedAgent, setCaseSelectedAgent] = useState(
    () => window.sessionStorage.getItem("qa_case_selected_agent_v134") || ""
  );
  const [caseFilterResetKey, setCaseFilterResetKey] = useState(0);
  const resetDashboardCaseFilters = useCallback(() => {
    setCaseFilterResetKey((key) => key + 1);
  }, []);
  const [caseSelectedMonth, setCaseSelectedMonth] = useState(
    () => getInitialDashboardMonthKey()
  );
  const [caseSelectedWeek, setCaseSelectedWeek] = useState(
    () => window.sessionStorage.getItem("qa_case_selected_week_v134") || "all"
  );
  const [caseSelectedYear, setCaseSelectedYear] = useState(
    () => window.sessionStorage.getItem("qa_case_selected_year_v163") || String(new Date().getFullYear())
  );

  const [dashboardSummarySelectedAgent, setDashboardSummarySelectedAgent] = useState(
    () => window.sessionStorage.getItem("qa_dashboard_summary_selected_agent_v167") || ""
  );

  const [analyticsSelectedAgent, setAnalyticsSelectedAgent] = useState(
    () => window.sessionStorage.getItem("qa_analytics_selected_agent_v134") || ""
  );
  const [analyticsSelectedMonth, setAnalyticsSelectedMonth] = useState(
    () => window.sessionStorage.getItem("qa_analytics_selected_month_v134") || getCurrentMonthKey()
  );
  const [analyticsSelectedWeek, setAnalyticsSelectedWeek] = useState(
    () => window.sessionStorage.getItem("qa_analytics_selected_week_v134") || "all"
  );

  useEffect(() => {
    writeSessionStorageSafely("qa_case_selected_agent_v134", caseSelectedAgent);
    writeSessionStorageSafely(DASHBOARD_SELECTED_MONTH_SESSION_KEY, caseSelectedMonth);
    writeSessionStorageSafely(DASHBOARD_CALENDAR_MONTH_SESSION_KEY, getCurrentMonthKey());
    writeSessionStorageSafely("qa_case_selected_week_v134", caseSelectedWeek);
    writeSessionStorageSafely("qa_case_selected_year_v163", caseSelectedYear);
  }, [caseSelectedAgent, caseSelectedMonth, caseSelectedWeek, caseSelectedYear]);

  useEffect(() => {
    writeSessionStorageSafely("qa_dashboard_summary_selected_agent_v167", dashboardSummarySelectedAgent);
  }, [dashboardSummarySelectedAgent]);

  useEffect(() => {
    writeSessionStorageSafely("qa_analytics_selected_agent_v134", analyticsSelectedAgent);
    writeSessionStorageSafely("qa_analytics_selected_month_v134", analyticsSelectedMonth);
    writeSessionStorageSafely("qa_analytics_selected_week_v134", analyticsSelectedWeek);
  }, [analyticsSelectedAgent, analyticsSelectedMonth, analyticsSelectedWeek]);
  const [selectedAppealCaseId, setSelectedAppealCaseId] = useState("");
  const [selectedDashboardCaseId, setSelectedDashboardCaseId] = useState("");
  const [selectedRubricCode, setSelectedRubricCode] = useState("");
  const [shareLinkMessage, setShareLinkMessage] = useState("");

  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestIncomingChatRef = useRef("");
  const profilePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const loginAgentScopeSeededRef = useRef(false);
  const currentUserWasRestoredRef = useRef(Boolean(storedUserCandidate));
  const restoredLoginLoggedRef = useRef(false);
  const lastSessionTouchRef = useRef(0);
  const usernameValidationRequestRef = useRef(0);
  const automaticLoginRequestRef = useRef(0);
  const workspaceTabDragRef = useRef<WorkspaceTabKey | null>(null);
  const workspaceScrollPositionsRef = useRef(new Map<WorkspaceTabKey, number>());

  useEffect(() => {
    const rememberActiveTabScroll = () => {
      workspaceScrollPositionsRef.current.set(activeWorkspaceTab, window.scrollY);
    };

    rememberActiveTabScroll();
    window.addEventListener("scroll", rememberActiveTabScroll, { passive: true });
    return () => window.removeEventListener("scroll", rememberActiveTabScroll);
  }, [activeWorkspaceTab]);

  useLayoutEffect(() => {
    const savedScrollTop = workspaceScrollPositionsRef.current.get(activeWorkspaceTab) || 0;
    window.scrollTo({ top: savedScrollTop, left: 0, behavior: "auto" });
  }, [activeWorkspaceTab]);

  // data-auth-workspace-reset-v40
  const resetWorkspaceSessionState = () => {
    setActiveTab("dashboard");
    setDashboardSubTab("overview");
    setOpenWorkspaceTabs(["dashboard"]);
    setActiveWorkspaceTab("dashboard");
    setSelectedDashboardCaseId("");
    setSelectedAppealCaseId("");
    setSelectedRubricCode("");
    setAccountMenuValue("");
    setUserAdminSection("maintenance");
    setShareLinkMessage("");

    const currentDashboardMonth = getCurrentMonthKey();
    setCaseSelectedMonth(currentDashboardMonth);
    setCaseSelectedYear(currentDashboardMonth.slice(0, 4));
    setCaseSelectedWeek("all");
    setAnalyticsSelectedMonth(currentDashboardMonth);
    setAnalyticsSelectedWeek("all");
    writeSessionStorageSafely(DASHBOARD_CALENDAR_MONTH_SESSION_KEY, currentDashboardMonth);
    writeSessionStorageSafely(DASHBOARD_SELECTED_MONTH_SESSION_KEY, currentDashboardMonth);
    writeSessionStorageSafely("qa_case_selected_year_v163", currentDashboardMonth.slice(0, 4));
    writeSessionStorageSafely("qa_case_selected_week_v134", "all");
    writeSessionStorageSafely("qa_analytics_selected_month_v134", currentDashboardMonth);
    writeSessionStorageSafely("qa_analytics_selected_week_v134", "all");
    writeSessionStorageSafely("qa_analytics_mode_v134", "monthly");
    writeSessionStorageSafely("qa_analytics_periods_v134", "[]");

    writeSessionStorageSafely(ACTIVE_TAB_SESSION_STORAGE_KEY, "dashboard");
    writeSessionStorageSafely(
      OPEN_WORKSPACE_TABS_SESSION_STORAGE_KEY,
      JSON.stringify(["dashboard"])
    );
    writeSessionStorageSafely(ACTIVE_WORKSPACE_TAB_SESSION_STORAGE_KEY, "dashboard");

    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.set("tab", "dashboard");
    ["workspace", "subTab", "caseId", "agent", "rubricCode", "adminSection"].forEach((key) => {
      cleanUrl.searchParams.delete(key);
    });
    window.history.replaceState({}, "", cleanUrl.toString());
  };

  // Only the independently verified active owner may open local-only QA.
  // Never persist a synthetic Firestore session or derive access from browser roles.
  const verifyOwnerRecovery = async () => {
    const response = await fetch("/api/sparks-auth?action=qa-owner-recovery", {cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(35000)});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return { denied: response.status === 401 || response.status === 403, result:null };
    return {denied:false,result};
  };
  const enterOwnerRecovery = async (candidate: string, typedPassword?: string, isCurrent = () => true) => {
    if (candidate.trim().toLowerCase() !== "songpon") return false;
    ownerRecoveryFailureRef.current = "";
    try {
      if (typedPassword) await signInSparksWithQaPassword(candidate, typedPassword);
      if (!isCurrent()) return false;
      const verification = await verifyOwnerRecovery();
      if (!isCurrent()) return false;
      const result = verification.result;
      if (result?.ok === true && result.recovery === false) { ownerQuotaLoginRef.current=false; return false; }
      if (result?.ok !== true || result.recovery !== true || result.actor?.username !== "songpon" ||
          result.actor?.role !== "Quality Assurance" || result.actor?.status !== "Active" || !Array.isArray(result.directory)) {
        ownerRecoveryFailureRef.current = "ตรวจสอบสิทธิ์สำรองไม่สำเร็จ กรุณายืนยันตัวตนอีกครั้ง";return false;
      }
      try {window.sessionStorage.removeItem(PERSONAL_RECOVERY_HINT);} catch {}
      writeSessionStorageSafely(QA_SESSION_RESET_MARKER,"1");
      const next:CurrentUser = {username:result.actor.username,displayName:result.actor.displayName,agentName:result.actor.displayName,role:"Quality Assurance",loginAt:new Date().toISOString(),draftOnly:true};
      ownerRecoveryGrantRef.current = Date.now()+recoveryIdentityLeaseMs;
      recoveryActivityWriteRef.current=Date.now();
      writeSessionStorageSafely(RECOVERY_RESTORE_HINT,String(recoveryActivityWriteRef.current));
      setRecoverySparksActor(result.actor);
      setRecoveryCentralReady(false);
      setOwnerRecoveryDirectory(result.directory.filter((row:any)=>row?.status==="Active" && typeof row.username==="string" && typeof row.displayName==="string" && !["Quality Assurance","SKY CC"].includes(row.role)).map((row:any)=>({username:row.username,displayName:row.displayName,agentName:row.displayName,role:String(row.role||"")})));
      offlineQaRef.current=true;
      setIndividualPermissionError("");setIndividualPermissionQuota(false);setSessionRestoreQuota(false);
      setAccessRulesReady(true);setSessionValidationPending(false);setCurrentUser(next);
      setShowChangePasswordModal(false);setShowResetPasswordModal(false);setPassword("");setLoginError("");
      setOwnerRecoveryNotice("ข้อมูลสำรองล่าสุด · Save Draft ได้ · ยังไม่สามารถบันทึกข้อมูลกลาง");
      const url=new URL(window.location.href);url.searchParams.delete("qa-recovery");
      const tab=url.searchParams.get("tab")==="create-evaluation"?"create-evaluation":"dashboard";
      url.searchParams.set("tab",tab);url.searchParams.delete("workspace");url.searchParams.delete("editCaseId");
      window.history.replaceState({}, "", url.toString());
      setActiveTab(tab);setActiveWorkspaceTab(tab);setOpenWorkspaceTabs(tab==="dashboard"?["dashboard"]:["dashboard","create-evaluation"]);
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      ownerRecoveryFailureRef.current = error instanceof Error ? error.message : "ไม่สามารถเชื่อมต่อระบบยืนยันตัวตนสำรองได้";
      return false;
    }
  };

  // A second, intentionally narrower recovery mode. It uses the same independent
  // password/identity verifier, but NEVER inherits owner or Role permissions.
  const verifyPersonalRecovery = async () => {
    const response = await fetch("/api/sparks-auth?action=qa-personal-recovery", {cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(35000)});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return {denied: response.status === 401 || response.status === 403, result:null};
    return {denied:false,result};
  };
  const enterPersonalRecovery = async (candidate: string, typedPassword?: string, isCurrent = () => true) => {
    const expected = candidate.trim().toLowerCase();
    if (!expected || expected === "songpon") return false;
    ownerRecoveryFailureRef.current = "";
    try {
      if (typedPassword) await signInSparksWithQaPassword(candidate,typedPassword);
      if (!isCurrent()) return false;
      const {result} = await verifyPersonalRecovery();
      if (!isCurrent()) return false;
      if (result?.ok === true && result.recovery === false) { ownerQuotaLoginRef.current=false; return false; }
      const actor = result?.actor;
      if (result?.ok !== true || result.recovery !== true || String(actor?.username || "").trim().toLowerCase() !== expected || actor?.status !== "Active" || typeof actor.displayName !== "string" || typeof actor.role !== "string") {
        ownerRecoveryFailureRef.current = "กรุณายืนยันตัวตนด้วยรหัสผ่าน QA เดิม"; return false;
      }
      if (maintenanceState.enabled) {ownerRecoveryFailureRef.current=maintenanceState.message || DEFAULT_MAINTENANCE_STATE.message;return false;}
      const recoveryGrant=parseQaRecoveryGrant(result.centralRecovery,expected);
      const next: CurrentUser = {username:actor.username,displayName:actor.displayName,agentName:recoveryGrant?.agentName||actor.displayName,role:normalizeRoleName(actor.role),loginAt:new Date().toISOString(),draftOnly:true,personalRecovery:true,recoveryGrant};
      ownerRecoveryGrantRef.current = Date.now()+recoveryIdentityLeaseMs;
      recoveryActivityWriteRef.current=Date.now();
      writeSessionStorageSafely(RECOVERY_RESTORE_HINT,String(recoveryActivityWriteRef.current));
      writeSessionStorageSafely(PERSONAL_RECOVERY_HINT,expected);
      writeSessionStorageSafely(QA_SESSION_RESET_MARKER,"1");
      setRecoverySparksActor(actor);setRecoveryCentralReady(false);
      setOwnerRecoveryDirectory([]);
      setRoleOverrides({});setProfileOverrides({});setRolePermissions(buildRolePermissionOverrides([]));
      offlineQaRef.current=true;
      setIndividualPermissionError("");setIndividualPermissionQuota(false);setSessionRestoreQuota(false);
      setAccessRulesReady(true);setSessionValidationPending(false);setCurrentUser(next);
      setShowChangePasswordModal(false);setShowResetPasswordModal(false);setPassword("");setLoginError("");
      setOwnerRecoveryNotice(recoveryGrant ? "Firestore quota · ข้อมูลสำรองกลางตามสิทธิ์ที่ตรวจสอบแล้ว · อ่านอย่างเดียว" : "Firestore quota · ดูข้อมูลล่าสุดของบัญชีนี้แบบอ่านอย่างเดียว");
      setDashboardSubTab("overview");setSelectedDashboardCaseId("");setSelectedAgentGlobal(recoveryGrant?.scope==="all"?"":next.agentName);
      const url=new URL(window.location.href);url.searchParams.delete("qa-recovery");
      url.searchParams.set("tab","dashboard");url.searchParams.delete("workspace");url.searchParams.delete("editCaseId");url.searchParams.delete("caseId");url.searchParams.delete("subTab");url.searchParams.delete("agent");
      window.history.replaceState({}, "", url.toString());
      setActiveTab("dashboard");setActiveWorkspaceTab("dashboard");setOpenWorkspaceTabs(["dashboard"]);
      return true;
    } catch(error) {
      if (!isCurrent()) return false;
      ownerRecoveryFailureRef.current = error instanceof Error ? error.message : "ไม่สามารถยืนยันตัวตนสำรองได้";
      return false;
    }
  };

  const activateUserSession = async (user: CurrentUser) => {
    try {
      const session = await createStoredUserSession(user);
      const authenticatedUser: CurrentUser = {
        ...user,
        sessionId: session.sessionId,
        sessionPolicyVersion: SESSION_POLICY_VERSION,
        sessionExpiresAt: session.expiresAt,
      };

      currentUserWasRestoredRef.current = false;
      restoredLoginLoggedRef.current = true;
      lastSessionTouchRef.current = Date.now();
      saveCurrentUserStorage(authenticatedUser);
      if (rememberLogin) {
        writeLocalStorageSafely(REMEMBERED_USERNAME_KEY, authenticatedUser.username);
      } else {
        writeLocalStorageSafely(REMEMBERED_USERNAME_KEY, null);
      }
      resetWorkspaceSessionState();
      setCurrentUser(authenticatedUser);
      return authenticatedUser;
    } catch (error) {
      console.error("Secure session creation failed", error);
      if (isFirestoreQuotaError(error)) {
        ownerQuotaLoginRef.current=true;
        if(await (user.username.trim().toLowerCase()==="songpon" ? enterOwnerRecovery(user.username,password.trim()) : enterPersonalRecovery(user.username,password.trim()))) return null;
        setLoginError(ownerRecoveryFailureRef.current || "ไม่สามารถยืนยันสิทธิ์สำรองได้");return null;
      }
      setLoginError("Unable to create a secure session. Please try signing in again.");
      return null;
    }
  };

  useEffect(() => {
    let cancelled = false;

    async function restoreSecureSession() {
      const storedUser = sessionRestoreAttempt > 0 ? readStoredUser() : storedUserCandidate;
      // Owner-requested reset: only clear QA session metadata. Drafts and cached
      // evaluations are intentionally untouched. No old browser token creates a session.
      let browserResetSeen = false, tabResetSeen = false, hadRecoveryHint = false;
      try { browserResetSeen = window.localStorage.getItem(QA_SESSION_RESET_MARKER) === "1"; } catch {}
      try {
        tabResetSeen = window.sessionStorage.getItem(QA_SESSION_RESET_MARKER) === "1";
        hadRecoveryHint = Boolean(window.sessionStorage.getItem(RECOVERY_RESTORE_HINT));
      } catch {}
      const resetNeeded = (!browserResetSeen && !tabResetSeen) || (hadRecoveryHint && !tabResetSeen);
      writeLocalStorageSafely(QA_SESSION_RESET_MARKER,"1");
      writeSessionStorageSafely(QA_SESSION_RESET_MARKER,"1");
      if (resetNeeded || (storedUser && qaSessionPredatesReset(storedUser.loginAt))) {
        clearCurrentUserStorage();clearRecoveryRestoreHint();
        const url=new URL(window.location.href);url.searchParams.delete("qa-recovery");window.history.replaceState({},"",url.toString());
        if (!cancelled) {setSessionRestoreQuota(false);setSessionValidationPending(false);setCurrentUser(null);setLoginError("");}
        return;
      }
      const legacyRecovery = new URLSearchParams(window.location.search).get("qa-recovery") === "1";
      const personalCandidate = personalRecoveryCandidate();
      // Prefer a valid central session after a reload. Recovery hints are not permissions.
      // The quota catch below still independently verifies the same account if Firebase is unavailable.
      const hasCentralCandidate = Boolean(storedUser?.sessionId && storedUser.sessionPolicyVersion === SESSION_POLICY_VERSION);
      if (!hasCentralCandidate && personalCandidate && await enterPersonalRecovery(personalCandidate,undefined,()=>!cancelled)) return;
      if (cancelled) return;
      if (!hasCentralCandidate && !personalCandidate && (legacyRecovery || recoveryRestoreHintIsRecent()) && recoveryRestoreHintIsRecent() && await enterOwnerRecovery("songpon",undefined,()=>!cancelled)) return;
      if (cancelled) return;
      if (!storedUser) {
        setSessionRestoreQuota(false);
        setSessionValidationPending(false);
        return;
      }

      try {
        let restoredUser = storedUser;

        if (!storedUser.sessionId || storedUser.sessionPolicyVersion !== SESSION_POLICY_VERSION) {
          // An obsolete browser record cannot create a new central QA session.
          clearCurrentUserStorage();
          if (!cancelled) {
            setCurrentUser(null);
            setLoginError("The security session was updated. Please sign in again.");
          }
          return;
        } else {
          const validation = await validateStoredUserSession(
            storedUser.sessionId,
            storedUser.username
          );
          if (cancelled) return;

          if (!validation.valid) {
            clearCurrentUserStorage();
            if (!cancelled) {
              setSessionRestoreQuota(false);
              setCurrentUser(null);
              setLoginError(
                validation.reason === "expired"
                  ? "Your session expired after 2 hours of inactivity. Please sign in again."
                  : "Your session is no longer active. Please sign in again."
              );
            }
            return;
          }

          restoredUser = {
            ...storedUser,
            sessionExpiresAt: validation.session.expiresAt,
          };
          saveCurrentUserStorage(restoredUser);
        }

        if (!cancelled) {
          lastSessionTouchRef.current = Date.now();
          setSessionRestoreQuota(false);
          setCurrentUser(restoredUser);
        }
      } catch (error) {
        if (cancelled) return;
        if (isFirestoreQuotaError(error) && storedUser.sessionId && storedUser.sessionPolicyVersion === SESSION_POLICY_VERSION) {
          noteFirestoreReadError(error);
          freshAccessRequiredRef.current = true;
          // Keep the candidate solely for a fresh verification attempt; never authorize from browser storage.
          if (!cancelled && await (storedUser.username.trim().toLowerCase() === "songpon" ? enterOwnerRecovery(storedUser.username,undefined,()=>!cancelled) : enterPersonalRecovery(storedUser.username,undefined,()=>!cancelled))) return;
          if (!cancelled) {
            if(storedUser.username.trim().toLowerCase()==="songpon") {ownerQuotaLoginRef.current=true;setSessionRestoreQuota(false);setUsername(storedUser.username);setLoginStep("password");setLoginError("Firebase ติดโควตา กรุณา Login ด้วยรหัสผ่านเดิม");}
            else if (/^[a-z0-9._-]{2,64}$/i.test(storedUser.username.trim())) {ownerQuotaLoginRef.current=true;setSessionRestoreQuota(false);setUsername(storedUser.username);setVerifiedLoginDisplayName(storedUser.username);setLoginStep("password");setLoginError("Firebase ติดโควตา กรุณายืนยันรหัสผ่าน QA เดิมเพื่อเปิดข้อมูลของคุณ");}
            else setSessionRestoreQuota(true);
          }
          return;
        }
        console.error("Secure session restore failed", error);
        if (!cancelled) setSessionRestoreQuota(false);
        clearCurrentUserStorage();
        if (!cancelled) {
          setCurrentUser(null);
          setLoginError(
            "The secure session could not be verified. Please sign in again."
          );
        }
      } finally {
        if (!cancelled) setSessionValidationPending(false);
      }
    }

    void restoreSecureSession();

    return () => {
      cancelled = true;
    };
  }, [storedUserCandidate, sessionRestoreAttempt]);

  const welcomeName = useMemo(() => {
    if (!currentUser) return "";
    return currentUser.displayName || currentUser.username;
  }, [currentUser]);

  const songkranTheme = useMemo(() => isSongkranThemeActive(), []);
  const effectiveUserAccounts = useMemo(
    () => buildEffectiveUserAccounts(USER_ACCOUNTS, profileOverrides, roleOverrides),
    [profileOverrides, roleOverrides]
  );

  // Reports share the same effective directory as Administration. Project only
  // display and scope fields; never pass account credentials to reports.
  const reportUserDirectory = useMemo<StoredUserProfile[]>(() => effectiveUserAccounts.map(account => ({
    username: account.username,
    displayName: account.displayName,
    agentName: account.agentName,
    email: account.email || "",
    role: account.role,
    teamLead: account.teamLead || "",
    teamName: account.teamName || "",
    status: account.status || "Active",
    suspendReason: account.suspendReason || "",
    suspendEffectiveDate: account.suspendEffectiveDate || "",
  })), [effectiveUserAccounts]);

  const caseAgentDirectory = useMemo(
    () => effectiveUserAccounts.map(({ username, displayName, agentName, teamLead, teamName }) => ({
      username, displayName, agentName, teamLead, teamName,
    })),
    [effectiveUserAccounts]
  );

  useEffect(() => {
    if (currentUser || loginStep !== "username") return;

    const typedUsername = username.trim();
    const requestId = ++usernameValidationRequestRef.current;

    setPassword("");
    setVerifiedLoginDisplayName("");
    setTemporaryLoginNotice("");

    if (!typedUsername) {
      setLoginUsernameStatus("idle");
      if (loginError === "ไม่พบ User นี้") setLoginError("");
      return;
    }

    if (typedUsername.length < 2) {
      setLoginUsernameStatus("idle");
      setLoginError("");
      return;
    }

    setLoginUsernameStatus("checking");
    setLoginError("");

    const timer = window.setTimeout(async () => {
      try {
        const normalizedUsername = typedUsername.toLowerCase();
        let account: UserAccount | null =
          normalizedUsername === "songpon" ? USER_ACCOUNTS[0] : null;

        if (!account) {
          const centralAccounts = await getCentralEffectiveUserAccounts();
          account =
            centralAccounts.find(
              (item) => item.username.trim().toLowerCase() === normalizedUsername
            ) || null;
        }

        if (!account) {
          const profileIds = Array.from(
            new Set([
              typedUsername,
              typedUsername.charAt(0).toUpperCase() + typedUsername.slice(1),
              typedUsername.toLowerCase(),
            ].filter(Boolean))
          );

          for (const profileId of profileIds) {
            const snapshot = await getDoc(doc(firebaseDb, "qa_user_profiles", profileId));
            if (!snapshot.exists()) continue;
            const profile = snapshot.data() as any;
            account = {
              username: String(profile.username || profileId),
              password: String(profile.password || ""),
              displayName: String(profile.displayName || profile.agentName || profileId),
              role: normalizeRoleName(profile.role || "Admin Live Chat"),
              agentName: String(profile.agentName || profile.displayName || profileId),
              email: String(profile.email || ""),
              workSim: String(
                profile.workSim ||
                  profile.workSimNumber ||
                  (Array.isArray(profile.devices)
                    ? (profile.devices.find((device: any) => device?.isPrimary === true) || profile.devices[0])?.workSim
                    : "") ||
                  ""
              ).replace(/\D+/g, ""),
              teamLead: String(profile.teamLead || ""),
              teamName: String(profile.teamName || ""),
              status: profile.status === "Suspended" ? "Suspended" : "Active",
              suspendReason: String(profile.suspendReason || ""),
              suspendEffectiveDate: String(profile.suspendEffectiveDate || ""),
            };
            break;
          }
        }

        if (requestId !== usernameValidationRequestRef.current) return;
        if (!account && firestoreReadWaitMs()>0 && /^[a-z0-9._-]{2,64}$/i.test(typedUsername)) {
          ownerQuotaLoginRef.current=true;setUsername(typedUsername);setVerifiedLoginDisplayName(typedUsername);setLoginUsernameStatus("valid");setLoginStep("password");return;
        }
        if (!account) {
          setLoginUsernameStatus("invalid");
          setLoginError("ไม่พบ User นี้");
          return;
        }
        if (isAccountSuspended(account)) {
          setLoginUsernameStatus("invalid");
          setLoginError(`บัญชีนี้ถูกระงับการใช้งาน${buildSuspendedMessage(account)}`);
          return;
        }

        const candidateUser: CurrentUser = {
          username: account.username,
          displayName: account.displayName,
          role: normalizeRoleName(account.role),
          agentName: account.agentName,
          email: account.email || "",
          loginAt: new Date().toISOString(),
        };

        if (maintenanceState.enabled && !canBypassMaintenance(candidateUser)) {
          setLoginUsernameStatus("invalid");
          setLoginError(maintenanceState.message || DEFAULT_MAINTENANCE_STATE.message);
          return;
        }

        setUsername(account.username);
        setVerifiedLoginDisplayName(account.displayName || account.agentName || account.username);
        setLoginUsernameStatus("valid");
        setLoginStep("password");
        setPassword("");
        setLoginError("");
        window.setTimeout(() => {
          document.querySelector<HTMLInputElement>('input[aria-label="Login Password"]')?.focus();
        }, 80);
      } catch (error) {
        if (requestId !== usernameValidationRequestRef.current) return;
        if (isFirestoreQuotaError(error) && /^[a-z0-9._-]{2,64}$/i.test(typedUsername)) {
          noteFirestoreReadError(error);ownerQuotaLoginRef.current=true;setUsername(typedUsername);setVerifiedLoginDisplayName(typedUsername);setLoginUsernameStatus("valid");setLoginStep("password");return;
        }
        console.error("Username validation failed", error);
        setLoginUsernameStatus("invalid");
        setLoginError("ไม่สามารถตรวจสอบ User ได้ กรุณาลองใหม่อีกครั้ง");
      }
    }, 550);

    return () => window.clearTimeout(timer);
  }, [currentUser, loginStep, username, maintenanceState.enabled, maintenanceState.message]);

  const workspaceTeamName = useMemo(() => {
    if (!currentUser) return "-";

    const normalize = (value: unknown) => String(value || "").trim().toLowerCase();
    const currentUsername = normalize(currentUser.username);
    const currentDisplayName = normalize(currentUser.displayName);
    const currentAgentName = normalize(currentUser.agentName);

    const matchedAccount = effectiveUserAccounts.find((account) => {
      const accountValues = [
        normalize(account.username),
        normalize(account.displayName),
        normalize(account.agentName),
        normalize(account.email),
      ].filter(Boolean);

      return (
        accountValues.includes(currentUsername) ||
        accountValues.includes(currentDisplayName) ||
        accountValues.includes(currentAgentName)
      );
    });

    return String(matchedAccount?.teamName || "-").trim() || "-";
  }, [currentUser, effectiveUserAccounts]);

  const workspaceTeamLeadName = useMemo(() => {
    if (!currentUser) return "-";

    const normalize = (value: unknown) => String(value || "").trim().toLowerCase();
    const currentUsername = normalize(currentUser.username);
    const currentDisplayName = normalize(currentUser.displayName);
    const currentAgentName = normalize(currentUser.agentName);

    const matchedAccount = effectiveUserAccounts.find((account) => {
      const accountValues = [
        normalize(account.username),
        normalize(account.displayName),
        normalize(account.agentName),
        normalize(account.email),
      ].filter(Boolean);

      return (
        accountValues.includes(currentUsername) ||
        accountValues.includes(currentDisplayName) ||
        accountValues.includes(currentAgentName)
      );
    });

    return String(matchedAccount?.teamLead || "-").trim() || "-";
  }, [currentUser, effectiveUserAccounts]);

  const workspaceWorkSim = useMemo(() => {
    if (!currentUser) return "—";

    const normalize = (value: unknown) => String(value || "").trim().toLowerCase();
    const currentIdentities = [
      currentUser.username,
      currentUser.displayName,
      currentUser.agentName,
      currentUser.email,
    ].map(normalize).filter(Boolean);
    const matchedAccount = effectiveUserAccounts.find((account) =>
      [
        account.username,
        account.displayName,
        account.agentName,
        account.email,
      ].map(normalize).filter(Boolean).some((identity) => currentIdentities.includes(identity))
    );

    return formatWorkSimNumber(matchedAccount?.workSim);
  }, [currentUser, effectiveUserAccounts]);

  const workspaceInitials = useMemo(() => {
    const source = welcomeName || currentUser?.username || "";
    const parts = source.trim().split(/\s+/).filter(Boolean);
    const initials = parts.length >= 2
      ? `${parts[0][0] || ""}${parts[1][0] || ""}`
      : source.slice(0, 2);
    return initials.toUpperCase() || "QA";
  }, [currentUser, welcomeName]);

  useEffect(() => {
    let cancelled = false;

    async function loadWorkspaceProfilePhoto() {
      if (offlineQa) return;
      if (!currentUser?.username) {
        setWorkspaceProfilePhoto("");
        setWorkspaceProfilePhotoError("");
        return;
      }

      setWorkspaceProfilePhotoError("");
      const storedPhoto = await fetchStoredProfilePhoto(currentUser.username);
      if (!cancelled) {
        setWorkspaceProfilePhoto(storedPhoto?.photoDataUrl || "");
      }
    }

    void loadWorkspaceProfilePhoto();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.username]);


  useEffect(() => {
    const syncRefreshKey = (value: unknown) => {
      const nextKey = Number(value || 0);
      if (Number.isFinite(nextKey) && nextKey > 0) {
        setQaDataRefreshKey(nextKey);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === QA_DATA_REFRESH_STORAGE_KEY) syncRefreshKey(event.newValue);
    };

    const handleLocalRefresh = (event: Event) => {
      syncRefreshKey((event as CustomEvent<number>).detail);
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("qa-dashboard-data-refresh", handleLocalRefresh);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("qa-dashboard-data-refresh", handleLocalRefresh);
    };
  }, []);
  useEffect(() => {
    let active = true;
    let timer = 0;
    let coachingCheckInFlight = false;
    let lastCoachingCheckAt = 0;
    const coachingCheckIntervalMs = 20 * 60_000;

    const refreshCoachingAssignmentAccess = async (forceRefresh = false) => {
      // Manual Coaching refresh is immediate. Focus/timer checks share a
      // throttle so switching windows cannot trigger repeat Firestore reads.
      const now = Date.now();
      if (coachingCheckInFlight || (!forceRefresh && now - lastCoachingCheckAt < coachingCheckIntervalMs)) return;
      coachingCheckInFlight = true;
      lastCoachingCheckAt = now;
      if (!currentUser || offlineQa) {
        if (active) setCoachingAssignmentAllowed(false);
        coachingCheckInFlight = false;
        return;
      }
      try {
        const rows = await fetchStoredCoachingRecords({ forceRefresh });
        if (!active) return;
        setCoachingRecords(rows);
        setCoachingAssignmentAllowed(
          rows.some((record) =>
            recordVisibleToUser(record, {
              username: currentUser.username,
              displayName: currentUser.displayName,
              agentName: currentUser.agentName,
              role: currentUser.role,
              status: "Active",
            })
          )
        );
      } catch {
        // Preserve original deny-on-failure behavior for Coaching access.
        if (active) {
          setCoachingAssignmentAllowed(false);
          setCoachingRecords([]);
        }
      } finally {
        coachingCheckInFlight = false;
      }
    };

    void refreshCoachingAssignmentAccess();
    const handleRefresh = () => void refreshCoachingAssignmentAccess(true);
    const pollIfVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) void refreshCoachingAssignmentAccess();
    };
    window.addEventListener("qa-coaching-refresh", handleRefresh);
    window.addEventListener("focus", pollIfVisible);
    timer = window.setInterval(pollIfVisible, coachingCheckIntervalMs);

    return () => {
      active = false;
      window.removeEventListener("qa-coaching-refresh", handleRefresh);
      window.removeEventListener("focus", pollIfVisible);
      if (timer) window.clearInterval(timer);
    };
  }, [currentUser?.username, currentUser?.displayName, currentUser?.agentName, currentUser?.role, offlineQa]);

  const dashboardCoachingAppointments = useMemo(() => {
    if (!currentUser) return [];

    const actor = {
      username: currentUser.username,
      displayName: currentUser.displayName,
      agentName: currentUser.agentName,
      role: currentUser.role,
      status: "Active" as const,
    };

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bangkok",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    return coachingRecords
      .filter((record) => recordVisibleToUser(record, actor))
      .filter((record) => {
        const date = String(record.appointment?.date || "").trim();
        if (!date || date < today) return false;
        return !["Closed", "No Coaching Required"].includes(record.status);
      })
      .sort((left, right) => {
        const leftKey = `${left.appointment?.date || ""}T${left.appointment?.startTime || "23:59"}`;
        const rightKey = `${right.appointment?.date || ""}T${right.appointment?.startTime || "23:59"}`;
        return leftKey.localeCompare(rightKey);
      });
  }, [coachingRecords, currentUser]);

  const roleScopedAgentNames = useMemo(() => {
    if (currentUser?.personalRecovery) return currentUser.recoveryGrant?.scope==="all"?[]:[currentUser.agentName].filter(Boolean);
    if (!currentUser || roleHasAllAgentScope(currentUser.role)) return [];
    return [currentUser.agentName || currentUser.displayName || currentUser.username].filter(Boolean);
  }, [currentUser]);
  const overviewAgentSelectionAllowed = currentUser
    ? hasRolePermission(
        currentUser,
        rolePermissions,
        "viewAgentsInOverview"
      )
    : false;
  const reportCenterAllowed = hasRolePermission(currentUser, rolePermissions, "viewReportCenter");
  const qaSlidesAllowed = hasRolePermission(currentUser, rolePermissions, "viewQaSlides");
  const scheduleAllowed = hasRolePermission(currentUser, rolePermissions, "viewSchedule");
  const manageScheduleAllowed = scheduleAllowed && hasRolePermission(currentUser, rolePermissions, "manageSchedule");
  const qaSparksPageAllowed = hasRolePermission(currentUser, rolePermissions, "viewQaSparks");
  const downloadCaseAudioAllowed = hasRolePermission(currentUser, rolePermissions, "downloadCaseAudio");
  const analyticsAllowed = currentUser
    ? hasRolePermission(
        currentUser,
        rolePermissions,
        "viewSummary"
      )
    : false;
  const analyticsAllAgentsAllowed = currentUser
    ? hasRolePermission(
        currentUser,
        rolePermissions,
        "viewAllAgents"
      )
    : false;
  const analyticsAllTeamsAllowed = currentUser
    ? hasRolePermission(
        currentUser,
        rolePermissions,
        "viewAllTeams"
      )
    : false;
  const analyticsOwnTeamAllowed = currentUser
    ? hasRolePermission(
        currentUser,
        rolePermissions,
        "viewOwnTeam"
      )
    : false;
  const analyticsExportAllowed = currentUser
    ? hasRolePermission(
        currentUser,
        rolePermissions,
        "exportPdf"
      )
    : false;
  const weeklyOperationsAllowed = reportCenterAllowed && analyticsAllowed && analyticsExportAllowed && analyticsAllAgentsAllowed && analyticsAllTeamsAllowed && roleScopedAgentNames.length === 0;
  // data-overview-agent-permission-v94-app
  // data-analytics-permission-scope-v95-app
  const qaEvaluationAgentOptions = useMemo(() => {
    if (offlineQa) return ownerRecoveryDirectory;
    return effectiveUserAccounts
      .filter((account) => account.status !== "Suspended")
      .filter((account) => Boolean((rolePermissions[account.role] || getDefaultRolePermissions(account.role)).qaEvaluationTarget))
      .map((account) => ({
        username: account.username,
        displayName: account.displayName,
        agentName: account.agentName || account.displayName,
        role: account.role,
        email: account.email,
      }));
  }, [effectiveUserAccounts, rolePermissions, offlineQa, ownerRecoveryDirectory]);
  const currentUsernameKey = currentUser?.username?.trim().toLowerCase() || "";
  const currentDisplayNameKey = currentUser?.displayName?.trim().toLowerCase() || "";

  const coachingAllowed = currentUser
    ? currentUser.role === "Admin Live Chat" ||
      hasRolePermission(currentUser, rolePermissions, "viewCoaching") ||
      coachingAssignmentAllowed
    : false;
  const usageLogAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "viewUsageLog") : false;
  const createEvaluationAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "createEvaluation") : false;
  const deletedEvaluationRecovery = useDeletedEvaluationRecovery(
    Boolean(currentUser && !offlineQa && accessRulesReady && !individualPermissionError && !sessionValidationPending && createEvaluationAllowed),
    refreshQaDashboardData
  );
  const takePreTestAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "takePreTest") : false;
  const managePreTestAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "managePreTest") : false;
  const viewPreTestResultsAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "viewPreTestResults") : false;
  const resetPreTestRetakeAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "resetPreTestRetake") : false;
  const exportPreTestResultsAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "exportPreTestResults") : false;
  const preTestAllowed = Boolean(currentUser) && (takePreTestAllowed || managePreTestAllowed || viewPreTestResultsAllowed);
  const viewTrainingCheckInAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "viewTrainingCheckIn") : false;
  const viewTrainingAttendanceAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "viewTrainingAttendance") : false;
  const checkInTrainingSelfAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "checkInTrainingSelf") : false;
  const manageTrainingSessionsAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "manageTrainingSessions") : false;
  const manageTrainingRosterAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "manageTrainingRoster") : false;
  const manualUpdateTrainingAttendanceAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "manualUpdateTrainingAttendance") : false;
  const exportTrainingAttendanceAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "exportTrainingAttendance") : false;
  const trainingAttendanceAllowed = Boolean(currentUser) && (viewTrainingCheckInAllowed || viewTrainingAttendanceAllowed);
  const appealReviewActionAllowed = currentUser?.role === "Quality Assurance" && hasRolePermission(currentUser, rolePermissions, "reviewAppeals");
  const appealRawdataExportAllowed = appealReviewActionAllowed && hasRolePermission(currentUser, rolePermissions, "exportAppealRawdata");
  // Every signed-in role can track its scoped cases. Decisions remain QA-only.
  const appealRequestsAllowed = !offlineQa && Boolean(currentUser);
  const appealSeniorAgentNames = useMemo(() => {
    if (!["Senior", "Supervisor"].includes(String(currentUser?.role || ""))) return null;
    const seniorAccount = effectiveUserAccounts.find(account =>
      account.username.toLowerCase() === String(currentUser.username || "").toLowerCase()
    );
    const team = String(seniorAccount?.teamName || "").trim().toLowerCase();
    const seniorName = String(seniorAccount?.agentName || seniorAccount?.displayName || "").trim().toLowerCase();
    if (!team && !seniorName) return [];
    return effectiveUserAccounts
      .filter(account => {
        const accountTeam = String(account.teamName || "").trim().toLowerCase();
        const accountLead = String(account.teamLead || "").trim().toLowerCase();
        return (Boolean(team) && accountTeam === team) || (Boolean(seniorName) && accountLead === seniorName);
      })
      .flatMap(account => [account.agentName, account.displayName].map(value => String(value || "").trim()).filter(Boolean));
  }, [currentUser, effectiveUserAccounts]);
  // The Review filters this directory to Senior/Supervisor and the exact case owner.
  // Selecting a recipient grants discussion access, not score/review permissions.
  const appealSeniorOptions = useMemo(() =>
    effectiveUserAccounts
      .map(account => ({
        username: account.username,
        displayName: account.displayName || account.agentName || account.username,
        role: String(account.role || ""),
        agentName: account.agentName || "",
      }))
      .sort((left, right) => left.role.localeCompare(right.role) ||
        left.displayName.localeCompare(right.displayName)),
    [effectiveUserAccounts]
  );
  const appealOverrideAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "appealOverride") : false;
  const rubricAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "viewRubric") : false;
  const rubricManageAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "manageRubric") : false;
  const passwordResetAdminAllowed = currentUser ? hasRolePermission(currentUser, rolePermissions, "resetPassword") : false;
  const passwordResetShortcutAllowed = !offlineQa && Boolean(currentUser) && (
    passwordResetAdminAllowed ||
    PASSWORD_RESET_ADMIN_USERNAMES.has(currentUsernameKey) ||
    PASSWORD_RESET_ADMIN_DISPLAY_NAMES.has(currentDisplayNameKey)
  );
  const pendingPasswordResetRequestCount = passwordResetRequests.filter(
    (request) =>
      request.status === "Pending" &&
      request.username.trim().toLowerCase() !== currentUsernameKey
  ).length;
  const userDirectoryAllowed = !offlineQa && Boolean(currentUser);
  const roleManagementAllowed = Boolean(currentUser) && hasRolePermission(currentUser, rolePermissions, "manageRoles");
  const termsManageAllowed = Boolean(currentUser) && hasRolePermission(currentUser, rolePermissions, "manageUsers");
  const guideManageAllowed = Boolean(currentUser) && hasRolePermission(currentUser, rolePermissions, "manageRubric");
  const knowledgePermissions = useMemo(() => Object.fromEntries(PERMISSION_KEYS.map((key) => [key, hasRolePermission(currentUser, rolePermissions, key)])), [currentUser, rolePermissions]);
  const maintenanceAdminAllowed = verifiedOwnerRecovery || (Boolean(currentUser) && hasRolePermission(currentUser, rolePermissions, "manageMaintenance"));
  const roleAdminAllowed = Boolean(currentUser) && (
    userDirectoryAllowed || roleManagementAllowed || maintenanceAdminAllowed
  );
  const teamChatAllowed = Boolean(currentUser && CHAT_FEATURE_ENABLED && hasRolePermission(currentUser, rolePermissions, "useTeamChat"));
  const maintenanceBlocked = Boolean(currentUser) && (emergencyActive ? !(verifiedOwnerRecovery || (!offlineQa && canBypassMaintenance(currentUser))) : !offlineQa && maintenanceState.enabled && !hasRolePermission(currentUser, rolePermissions, "manageMaintenance"));
  const canUseAdminAccountMenu = Boolean(currentUser) && (
    usageLogAllowed || roleAdminAllowed || passwordResetShortcutAllowed
  );
  const performanceMenuValue =
    activeTab === "dashboard" || activeTab === "summary" || activeTab === "report-center" || activeTab === "signature-center" || activeTab === "presentation-builder" || (activeTab === "coaching" && coachingAllowed)
      ? activeTab
      : "";
  const reviewMenuValue =
    activeTab === "appeal" ||
    (activeTab === "pre-test" && preTestAllowed) ||
    (activeTab === "training-attendance" && trainingAttendanceAllowed) ||
    (activeTab === "create-evaluation" && createEvaluationAllowed) ||
    activeTab === "appeal-requests" ||
    activeTab === "appeal-override" ||
    (activeTab === "rubric" && rubricAllowed)
      ? activeTab
      : "";
  const accountMenuDisplayValue = activeTab === "usage-log" || activeTab === "user-roles" ? activeTab : accountMenuValue;
  const unreadInboxTaskCount = inboxTasks.filter((item) => item.unread).length;
  const retainedWorkspaceAppTabs = useMemo(() => {
    const retained = new Set<AppTab>(["dashboard"]);
    openWorkspaceTabs.forEach((workspaceKey) => {
      retained.add(
        workspaceKey === "case-detail" || isCaseWorkspaceTabKey(workspaceKey)
          ? "dashboard"
          : workspaceKey
      );
    });
    return Array.from(retained);
  }, [openWorkspaceTabs]);
  const shortBuildHash = (EMBEDDED_DEPLOY_COMMIT_SHA || buildMeta.commitHash || "").slice(0, 7);
  const chatUnreadCounts = useMemo(() => {
    const readMap = currentUser ? readChatReadMap(currentUser) : {};
    const counts: Record<string, number> = {};
    chatMessages.forEach((message) => {
      if (!currentUser || message.username.toLowerCase() === currentUser.username.toLowerCase()) return;
      const roomKey = getChatRoomKeyForUser(message, currentUser);
      const readAt = readMap[roomKey] ? new Date(readMap[roomKey]).getTime() : 0;
      const sentAt = new Date(message.createdAt).getTime();
      if (!Number.isNaN(sentAt) && sentAt > readAt) {
        counts[roomKey] = (counts[roomKey] || 0) + 1;
      }
    });
    return counts;
  }, [chatMessages, currentUser]);
  const totalChatUnreadCount = Object.values(chatUnreadCounts).reduce((sum, count) => sum + count, 0);
  const totalCallHistoryCount = chatMessages.filter((message) => message.kind === "call").length;
  const missedCallHistoryCount = chatMessages.filter((message) => message.kind === "call" && message.callStatus === "missed").length;
  const accountOptions = canUseAdminAccountMenu
    ? [
        ...(roleAdminAllowed ? [{ value: "user-roles", label: "Administration" }] : []),
        ...(passwordResetShortcutAllowed ? [{ value: "reset-password", label: "Password Reset" }] : []),
        ...(usageLogAllowed ? [{ value: "usage-log", label: "Login Log" }] : []),
        { value: "change-password", label: "My Password" },
        { value: "logout", label: "Sign Out" },
      ]
    : [
        { value: "change-password", label: "My Password" },
        { value: "logout", label: "Sign Out" },
      ];

  function buildWorkspaceUrl(params: Record<string, string | undefined>) {
    const nextParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value) nextParams.set(key, value);
    });
    return `${window.location.origin}${window.location.pathname}?${nextParams.toString()}`;
  }

  const getTabBlockedReason = useCallback((tab: AppTab) => {
    if (currentUser?.personalRecovery && !["dashboard","qa-sparks","user-guide"].includes(tab)) return "Firebase quota: only personal cached data verified";
    // Navigation is not authorization to read live data or commit writes.
    if (verifiedOwnerRecovery) return "";
    if (currentUser?.draftOnly && !["dashboard","create-evaluation","summary","qa-sparks","user-guide"].includes(tab)) return "Firebase quota: temporarily unavailable";
    if (!currentUser || sessionValidationPending || !accessRulesReady) return "";
    const workspacePermission = WORKSPACE_PAGE_PERMISSION[tab as keyof typeof WORKSPACE_PAGE_PERMISSION] as RolePermissionKey | undefined;
    if (workspacePermission && !hasRolePermission(currentUser, rolePermissions, workspacePermission)) return `missing ${workspacePermission} permission`;
    if (tab === "weekly-operations" && !weeklyOperationsAllowed) return "missing full-scope weekly operations permission";
    if (tab === "summary" && !analyticsAllowed) return "missing viewSummary permission";
    if (tab === "coaching" && !coachingAllowed) return "missing viewCoaching permission";
    if (tab === "usage-log" && !usageLogAllowed) return "missing viewUsageLog permission";
    if (tab === "appeal-requests" && !appealRequestsAllowed) return "missing reviewAppeals permission";
    if (tab === "appeal-override" && !appealOverrideAllowed) return "missing appealOverride permission";
    if (tab === "create-evaluation" && !createEvaluationAllowed) return "missing createEvaluation permission";
    if (tab === "pre-test" && !preTestAllowed) return "missing pre-test permission";
    if (tab === "training-attendance" && !trainingAttendanceAllowed) return "missing training attendance permission";
    if (tab === "user-roles" && !roleAdminAllowed) return "missing user role admin permission";
    if (tab === "terms-management" && !termsManageAllowed) return "missing manageUsers permission";
    if ((tab === "team-chat" || tab === "call-history") && !teamChatAllowed) return "missing useTeamChat permission";
    return "";
  }, [
    accessRulesReady,
    rolePermissions,
    analyticsAllowed,
    weeklyOperationsAllowed,
    appealOverrideAllowed,
    appealRequestsAllowed,
    coachingAllowed,
    createEvaluationAllowed,
    currentUser,
    sessionValidationPending,
    preTestAllowed,
    roleAdminAllowed,
    verifiedOwnerRecovery,
    termsManageAllowed,
    teamChatAllowed,
    trainingAttendanceAllowed,
    usageLogAllowed,
  ]);

  const applyRouteParams = useCallback((tab: AppTab, params: URLSearchParams) => {
    const requestedCaseId = params.get("caseId")?.trim() || "";
    const requestedAgent = params.get("agent")?.trim() || "";
    const requestedRubricCode = params.get("rubricCode")?.trim() || "";

    if (tab === "dashboard") {
      setDashboardSubTab(requestedCaseId ? "case-detail" : "overview");
      setSelectedDashboardCaseId(requestedCaseId);
      if (requestedAgent) setSelectedAgentGlobal(requestedAgent);
      return;
    }

    if (tab === "appeal") {
      setSelectedMonthGlobal("all");
      setSelectedAppealCaseId(requestedCaseId);
      if (requestedAgent) setSelectedAgentGlobal(requestedAgent);
      return;
    }

    if (tab === "user-roles") {
      setUserAdminSection(normalizeUserAdminSection(params.get("adminSection")));
      return;
    }

    if (tab === "rubric") {
      setSelectedRubricCode(requestedRubricCode);
    }
  }, []);

  const writeWorkspaceRoute = useCallback((
    tab: AppTab,
    options: {
      replace?: boolean;
      params?: Record<string, string | undefined>;
    } = {}
  ) => {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("tab", tab);
    Object.entries(options.params || {}).forEach(([key, value]) => {
      if (value) {
        nextUrl.searchParams.set(key, value);
      } else {
        nextUrl.searchParams.delete(key);
      }
    });

    const method = options.replace ? "replaceState" : "pushState";
    window.history[method]({}, "", nextUrl.toString());
  }, []);

  const navigateToTab = useCallback((
    tab: AppTab,
    options: {
      replace?: boolean;
      params?: Record<string, string | undefined>;
      workspaceKey?: WorkspaceTabKey;
    } = {}
  ) => {
    const unifiedTab = tab === "summary" ? "dashboard" : tab;
    const blockedReason = getTabBlockedReason(unifiedTab);
    const nextTab = blockedReason ? "dashboard" : unifiedTab;

    if (blockedReason) {
      console.warn(`Navigation blocked for ${unifiedTab}: ${blockedReason}`);
    }

    writeSessionStorageSafely(ACTIVE_TAB_SESSION_STORAGE_KEY, nextTab);
    setActiveTab(nextTab);

    const requestedSubTab = options.params?.subTab;
    const nextWorkspaceTab: WorkspaceTabKey = blockedReason
      ? "dashboard"
      : options.workspaceKey || (nextTab === "dashboard" && requestedSubTab === "case-detail"
        ? buildCaseWorkspaceKey(options.params?.caseId || "", options.params?.agent || "")
        : nextTab);
    setOpenWorkspaceTabs((current) => current.includes(nextWorkspaceTab) ? current : [...current, nextWorkspaceTab]);
    setActiveWorkspaceTab(nextWorkspaceTab);

    const nextParams = new URLSearchParams(window.location.search);
    nextParams.set("tab", nextTab);
    Object.entries(options.params || {}).forEach(([key, value]) => {
      if (value) {
        nextParams.set(key, value);
      } else {
        nextParams.delete(key);
      }
    });
    applyRouteParams(nextTab, nextParams);

    writeWorkspaceRoute(nextTab, {
      replace: options.replace || Boolean(blockedReason),
      params: blockedReason ? {} : { ...options.params, workspace: nextWorkspaceTab },
    });
  }, [applyRouteParams, getTabBlockedReason, writeWorkspaceRoute]);

  const syncRouteFromLocation = useCallback((options: { replace?: boolean } = {}) => {
    const params = new URLSearchParams(window.location.search);
    const requestedLegacyTab =
      normalizeAppTab(params.get("tab")) ||
      normalizeAppTab(window.sessionStorage.getItem(ACTIVE_TAB_SESSION_STORAGE_KEY)) ||
      "dashboard";
    const requestedTab = requestedLegacyTab === "summary" ? "dashboard" : requestedLegacyTab;
    const blockedReason = getTabBlockedReason(requestedTab);
    const nextTab = blockedReason ? "dashboard" : requestedTab;

    if (blockedReason) {
      console.warn(`Navigation redirected from ${requestedTab}: ${blockedReason}`);
    }

    writeSessionStorageSafely(ACTIVE_TAB_SESSION_STORAGE_KEY, nextTab);
    setActiveTab(nextTab);
    const normalizedRouteWorkspaceTab = normalizeWorkspaceTabKey(params.get("workspace"));
    const routeWorkspaceTab = normalizedRouteWorkspaceTab === "summary" || normalizedRouteWorkspaceTab === "case-detail"
      ? "dashboard"
      : normalizedRouteWorkspaceTab;
    const nextWorkspaceTab: WorkspaceTabKey = blockedReason
      ? "dashboard"
      : nextTab === "dashboard" && params.get("caseId")?.trim()
        ? buildCaseWorkspaceKey(params.get("caseId")!.trim(), params.get("agent")?.trim() || "")
        : routeWorkspaceTab || nextTab;
    setOpenWorkspaceTabs((current) => current.includes(nextWorkspaceTab) ? current : [...current, nextWorkspaceTab]);
    setActiveWorkspaceTab(nextWorkspaceTab);
    applyRouteParams(nextTab, params);

    const urlTab = normalizeAppTab(params.get("tab"));
    if (options.replace || !urlTab || blockedReason || requestedLegacyTab === "summary") {
      writeWorkspaceRoute(nextTab, {
        replace: true,
        params: blockedReason || requestedLegacyTab === "summary" ? {} : Object.fromEntries(params.entries()),
      });
    }
  }, [applyRouteParams, getTabBlockedReason, writeWorkspaceRoute]);

  useEffect(() => {
    writeSessionStorageSafely(ACTIVE_TAB_SESSION_STORAGE_KEY, activeTab);
  }, [activeTab]);

  useEffect(() => {
    writeSessionStorageSafely(OPEN_WORKSPACE_TABS_SESSION_STORAGE_KEY, JSON.stringify(openWorkspaceTabs));
    writeSessionStorageSafely(ACTIVE_WORKSPACE_TAB_SESSION_STORAGE_KEY, activeWorkspaceTab);
  }, [openWorkspaceTabs, activeWorkspaceTab]);

  useEffect(() => {
    writeSessionStorageSafely(SIDEBAR_GROUPS_SESSION_STORAGE_KEY, JSON.stringify(sidebarGroupsOpen));
  }, [sidebarGroupsOpen]);

  useEffect(() => {
    if (!sidebarPermissionNotice) return;
    const timer = window.setTimeout(() => setSidebarPermissionNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [sidebarPermissionNotice]);

  const activateWorkspaceTab = useCallback((workspaceKey: WorkspaceTabKey) => {
    if (isCaseWorkspaceTabKey(workspaceKey)) {
      const { caseId, agentName } = parseCaseWorkspaceKey(workspaceKey);
      setDashboardSubTab("case-detail");
      setSelectedDashboardCaseId(caseId);
      if (agentName) {
        setSelectedAgentGlobal(agentName);
      }
      navigateToTab("dashboard", {
        workspaceKey,
        params: { subTab: "case-detail", caseId, agent: agentName },
      });
      return;
    }

    if (workspaceKey === "case-detail" || workspaceKey === "summary") {
      setDashboardSubTab("overview");
      setSelectedDashboardCaseId("");
      navigateToTab("dashboard", {
        workspaceKey: "dashboard",
        params: { subTab: "overview", caseId: "", agent: "" },
      });
      return;
    }

    if (workspaceKey === "dashboard") {
      setDashboardSubTab("overview");
      navigateToTab("dashboard", {
        workspaceKey,
        params: { subTab: "overview", caseId: "", agent: "" },
      });
      return;
    }

    navigateToTab(workspaceKey as AppTab, { workspaceKey });
  }, [navigateToTab, selectedAgentGlobal, selectedDashboardCaseId]);

  const closeWorkspaceTab = useCallback((workspaceKey: WorkspaceTabKey) => {
    if (workspaceKey === "dashboard") return;
    const currentIndex = openWorkspaceTabs.indexOf(workspaceKey);
    if (currentIndex === -1) return;
    const nextTabs = openWorkspaceTabs.filter((item) => item !== workspaceKey);
    setOpenWorkspaceTabs((current) => current.filter((item) => item !== workspaceKey));
    if (activeWorkspaceTab === workspaceKey) {
      const fallback = nextTabs[Math.max(0, currentIndex - 1)] || "dashboard";
      activateWorkspaceTab(fallback);
    }
  }, [activeWorkspaceTab, activateWorkspaceTab, openWorkspaceTabs]);

  // A saved review can finish after the reviewer switches workspace tabs.
  const closeWorkspaceTabRef = useRef(closeWorkspaceTab);
  useLayoutEffect(() => {
    closeWorkspaceTabRef.current = closeWorkspaceTab;
  }, [closeWorkspaceTab]);

  const reorderWorkspaceTab = useCallback((
    sourceKey: WorkspaceTabKey,
    targetKey: WorkspaceTabKey,
    placeAfter: boolean
  ) => {
    if (sourceKey === "dashboard" || sourceKey === targetKey) return;
    setOpenWorkspaceTabs((current) => {
      if (!current.includes(sourceKey) || !current.includes(targetKey)) return current;
      const next = current.filter((item) => item !== sourceKey);
      const targetIndex = next.indexOf(targetKey);
      const rawInsertIndex = targetKey === "dashboard"
        ? 1
        : targetIndex + (placeAfter ? 1 : 0);
      const insertIndex = Math.min(Math.max(rawInsertIndex, 1), next.length);
      next.splice(insertIndex, 0, sourceKey);
      return next;
    });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      syncRouteFromLocation();
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [syncRouteFromLocation]);

  async function copyShareLink(label: string, url: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = url;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setShareLinkMessage(`${label} link copied.`);
    } catch {
      setShareLinkMessage(`Copy failed. Please copy this link manually: ${url}`);
    }

    window.setTimeout(() => setShareLinkMessage(""), 3500);
  }

  function shareCaseDetailLink(caseId?: string, agentName?: string) {
    const shareUrl = buildWorkspaceUrl({
      tab: "dashboard",
      subTab: "case-detail",
      caseId: caseId || "",
      agent: agentName || "",
    });
    void copyShareLink("Case Detail", shareUrl);
  }

  function shareRubricLink(rubricCode?: string) {
    void copyShareLink("QA Rubric", buildWorkspaceUrl({ tab: "rubric", rubricCode: rubricCode || "" }));
  }

  const handlePerformanceMenuChange = (value: string) => {
    if (value === "coaching" && !coachingAllowed) return;
    if (value === "dashboard" || value === "summary" || value === "report-center" || value === "signature-center" || value === "presentation-builder" || value === "coaching") {
      navigateToTab(value);
    }
  };

  const handleReviewMenuChange = (value: string) => {
    if (value === "create-evaluation" && !createEvaluationAllowed) return;
    if (value === "pre-test" && !preTestAllowed) return;
    if (value === "training-attendance" && !trainingAttendanceAllowed) return;
    if (value === "appeal-requests" && !appealRequestsAllowed) return;
    if (value === "appeal-override" && !appealOverrideAllowed) return;
    if (value === "appeal" || value === "create-evaluation" || value === "pre-test" || value === "training-attendance" || value === "appeal-requests" || value === "appeal-override" || value === "rubric") {
      navigateToTab(value);
    }
  };

  const handleAccountMenuChange = (value: string) => {
    if (offlineQa && value !== "logout") {
      if (verifiedOwnerRecovery && value==="usage-log") {navigateToTab("usage-log");return;}
      if (verifiedOwnerRecovery && value==="user-roles") {navigateToTab("user-roles");return;}
      setSidebarPermissionNotice(value);return;
    }
    setAccountMenuValue(value);

    if (value === "change-password") {
      resetChangePasswordState();
      setShowChangePasswordModal(true);
    } else if (value === "usage-log" && usageLogAllowed) {
      navigateToTab("usage-log");
    } else if (value === "user-roles" && roleAdminAllowed) {
      navigateToTab("user-roles");
    } else if (value === "reset-password" && passwordResetShortcutAllowed) {
      resetPasswordModalState();
      setShowResetPasswordModal(true);
      void loadPasswordResetRequests();
    } else if (value === "logout") {
      handleLogout();
    }

    window.setTimeout(() => {
      setAccountMenuValue("");
    }, 0);
  };

  const notifyQaDataChanged = () => {
    refreshQaDashboardData();
  };

  const handleEvaluationSubmitted = async (payload: EvaluationSubmitPayload) => {
    if (offlineQa) return;
    if (!currentUser) return;
    const submittedAtMs = Date.now();
    const normalizedCaseId = String(payload.caseId || "UNTITLED").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "-");
    const normalizedAgent = String(payload.agentName || payload.targetDisplayName || "UNKNOWN").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const generatedEvaluationKey = [
      "web-eval",
      normalizedCaseId,
      normalizedAgent,
      payload.auditDate || "no-date",
      submittedAtMs,
    ].join("|");
    const evaluationKey = payload.evaluationKey || generatedEvaluationKey;
    const evaluationId = payload.recordId || evaluationKey.replace(/[^a-zA-Z0-9_-]/g, "_");
    const compactEvidenceUrls = compactCentralEvidenceUrls(payload.evidenceUrls || []);
    const compactRawDataPreview = compactCentralRawPreview(payload.rawDataPreview || {}, compactEvidenceUrls);

    try {
      await upsertStoredEvaluation({
        editingWorkflowToken: payload.editingWorkflowToken,
        id: evaluationId,
        evaluationKey,
        isTestCase: isTestCaseEvaluation(payload),
        evaluationType: payload.evaluationType || "case",
        evaluationMonthKey: payload.evaluationMonthKey,
        caseId: compactCentralStoreText(payload.caseId),
        agentName: compactCentralStoreText(payload.agentName),
        targetUsername: compactCentralStoreText(payload.targetUsername),
        targetDisplayName: compactCentralStoreText(payload.targetDisplayName),
        targetEmail: compactCentralStoreText(payload.targetEmail || ""),
        targetRole: compactCentralStoreText(payload.targetRole),
        auditDate: compactCentralStoreText(payload.auditDate),
        auditTimestamp: compactCentralStoreText(payload.auditTimestamp),
        waitingTime: compactCentralStoreText(payload.waitingTime),
        serviceTime: compactCentralStoreText(payload.serviceTime),
        caseUrl: compactCentralStoreText(payload.caseUrl),
        inquiry: compactCentralStoreText(payload.inquiry),
        caseDescription: compactCentralStoreText(payload.caseDescription),
        processReference: compactCentralStoreText(payload.processReference || ""),
        evidenceUrls: compactEvidenceUrls,
        callLogs: (payload.callLogs || []).map((item) => ({
          id: compactCentralStoreText(item.id),
          phoneNumber: compactCentralStoreText(item.phoneNumber),
          direction: item.direction === "Inbound" ? "Inbound" : "Outbound",
          contactType:
            item.contactType === "Customer" || item.contactType === "Rider" || item.contactType === "Merchant"
              ? item.contactType
              : undefined,
          callDate: compactCentralStoreText(item.callDate),
          callTime: compactCentralStoreText(item.callTime),
          duration: compactCentralStoreText(item.duration),
          note: compactCentralStoreText(item.note || ""),
          recordingUrl: compactCentralStoreText(item.recordingUrl || ""),
          recordingName: compactCentralStoreText(item.recordingName || ""),
          recordingType: compactCentralStoreText(item.recordingType || ""),
        })),
        criticalError: payload.criticalError,
        finalScore: payload.finalScore,
        grade: compactCentralStoreText(payload.grade),
        qaScheme: compactCentralStoreText(payload.qaScheme),
        rubricName: compactCentralStoreText(payload.rubricName),
        rubricPeriod: compactCentralStoreText(payload.rubricPeriod),
        completedTopics: payload.completedTopics,
        totalTopics: payload.totalTopics,
        strengths: (payload.strengths || []).map((item) => compactCentralStoreText(item)),
        improvements: (payload.improvements || []).map((item) => compactCentralStoreText(item)),
        topics: (payload.topics || []).map((topic) => ({
          ...topic,
          title: compactCentralStoreText(topic.title),
          comment: compactCentralStoreText(topic.comment),
        })),
        rawDataPreview: compactRawDataPreview,
        evaluatorUsername: currentUser.username || "",
        evaluatorName: currentUser.displayName || currentUser.username || "",
        submittedAt: new Date().toISOString(),
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error || "Unknown error");
      console.warn("Evaluation store save failed.", error);
      void logUsageEvent(currentUser, "qa_evaluation_save_failed", {
        tab: "create-evaluation",
        case_id: payload.caseId,
        target_agent: payload.targetUsername || payload.agentName,
        details: {
          caseId: payload.caseId,
          agentName: payload.agentName,
          error: compactCentralStoreText(errorMessage),
          evidenceCount: payload.evidenceUrls?.length || 0,
          attemptedAt: new Date().toISOString(),
        },
      });
      throw new Error(`บันทึกเคสประเมินลงฐานกลางไม่สำเร็จ: ${errorMessage}`);
    }

    notifyQaDataChanged();

    void (async () => {
      try {
        await logUsageEvent(currentUser, isTestCaseEvaluation(payload) ? "qa_test_evaluation_submitted" : "qa_evaluation_submitted", {
          tab: "create-evaluation",
          case_id: payload.caseId,
          target_agent: payload.targetUsername || payload.agentName,
          details: {
            caseId: payload.caseId,
            agentName: payload.agentName,
            targetUsername: payload.targetUsername,
            targetDisplayName: payload.targetDisplayName,
            targetRole: payload.targetRole,
            auditDate: payload.auditDate,
            auditTimestamp: payload.auditTimestamp,
            isTestCase: isTestCaseEvaluation(payload),
            finalScore: payload.finalScore,
            grade: payload.grade,
            qaScheme: payload.qaScheme,
            rubricName: payload.rubricName,
            completedTopics: payload.completedTopics,
            totalTopics: payload.totalTopics,
            criticalError: payload.criticalError,
            evidenceCount: payload.evidenceUrls?.length || 0,
            topicCount: payload.topics?.length || 0,
            evaluatorName: currentUser.displayName || currentUser.username,
            evaluatorUsername: currentUser.username,
            savedAt: new Date().toISOString(),
          },
        });
        await loadInboxTasks();
      } catch (error) {
        console.warn("Post-submit usage log or inbox refresh skipped", error);
      }
    })();
  };

  const loadInboxTasks = async () => {
    if (offlineQaRef.current) return;
    if (!currentUser) {
      setInboxTasks([]);
      return;
    }
    // Inbox is a display projection, not an access/approval authority.
    // Preserve the current badge when Firestore reports quota exhaustion.
    if (firestoreReadWaitMs() > 0) return;

    try {
      const [logs, passwordRecord, appealInbox] = await Promise.all([
        fetchUsageLogsByEventTypes(INBOX_EVENT_TYPES, 1500),
        getCentralPasswordRecord(currentUser.username),
        fetchAppealInboxSnapshot(currentUser),
      ]);
      const { events: appealLogs, discussions: discussionInboxLogs } = appealInbox;
      const readIds = readInboxReadIds(currentUser);
      const nextTasks: InboxTaskItem[] = buildAppealDiscussionTasks(discussionInboxLogs, currentUser, readIds);
      const appealRequests = buildAppealRequests(appealLogs);
      // Surface additional-appeal permission decisions in the case owner's own Inbox.
      // This is a live projection of existing appeal events, not a new notification database.
      const inboxIdentities = [currentUser.username, currentUser.displayName, currentUser.agentName]
        .map(value => String(value || "").replace(/\\s+/g, "").toLocaleLowerCase("th")).filter(Boolean);
      for (const item of appealRequests) {
        const ownerIdentities = [item.agent, item.submittedBy, item.submittedByUsername]
          .map(value => String(value || "").replace(/\\s+/g, "").toLocaleLowerCase("th")).filter(Boolean);
        if (!scopeAppealRequests([item], { ...currentUser, role: "Admin" }).length) continue;
        const workflowStatus = appealWorkflowStatus(item);
        const access = item.additionalAccessRequest;
        const round = item.additionalRound;
        if (workflowStatus === "Request Additional Appeal" && access) {
          const id = `additional-access-pending-${item.requestId}-${access.requestId}`;
          nextTasks.push({
            id, type: "appeal-result", badge: appealWorkflowLabel(workflowStatus),
            title: `รออนุมัติสิทธิ์อุทธรณ์เพิ่มเติม: ${item.caseId}`,
            description: `ส่งคำขอแล้ว · หัวข้อ ${access.topics.join(", ")} · รอ QA ตรวจสอบสิทธิ์`,
            count: 1, unread: !readIds.includes(id), actionLabel: "เปิด Case Detail",
            caseId: item.caseId, agentName: item.agent,
          });
        } else if (workflowStatus === "Additional Request Rejected" && access) {
          const id = `additional-access-rejected-${item.requestId}-${access.requestId}`;
          nextTasks.push({
            id, type: "appeal-result", badge: appealWorkflowLabel(workflowStatus),
            title: `คำขออุทธรณ์เพิ่มเติมไม่ผ่าน: ${item.caseId}`,
            description: `QA ไม่อนุมัติสิทธิ์ · ${access.decisionReason || "เปิดเคสเพื่อดูรายละเอียด"}`,
            count: 1, unread: !readIds.includes(id), actionLabel: "ดูผลใน Case Detail",
            caseId: item.caseId, agentName: item.agent,
          });
        } else if (workflowStatus === "Awaiting Additional Submission" && round) {
          const expiresAt = Date.parse(String(round.expiresAt || ""));
          const stillActive = Number.isFinite(expiresAt) && expiresAt > Date.now();
          const id = `additional-access-${stillActive ? "approved" : "expired"}-${item.requestId}-${round.roundId}`;
          nextTasks.push({
            id, type: "appeal-result",
            badge: stillActive ? WORKFLOW_STATUS.awaitingAdditional : WORKFLOW_STATUS.additionalExpired,
            title: `${stillActive ? "ยื่นอุทธรณ์เพิ่มเติมได้แล้ว" : "สิทธิ์ยื่นเพิ่มเติมหมดอายุ"}: ${item.caseId}`,
            description: stillActive
              ? `QA อนุมัติแล้ว · หัวข้อ ${round.topics.map(topic => topic.code).join(", ")} · ยื่นก่อน ${formatInboxDateTime(round.expiresAt)}`
              : `หมดเวลายื่นอุทธรณ์เพิ่มเติม · ${formatInboxDateTime(round.expiresAt)}`,
            count: 1, unread: !readIds.includes(id),
            actionLabel: stillActive ? "ไปยื่นอุทธรณ์เพิ่มเติม" : "เปิดดูสถานะเคส",
            caseId: item.caseId, agentName: item.agent,
            mailTemplate: {
              subject: `${stillActive ? "QA อนุมัติสิทธิ์ยื่นเพิ่มเติมแล้ว" : "สิทธิ์ยื่นอุทธรณ์เพิ่มเติมหมดอายุ"} — ${item.caseId}`,
              to: item.agent, from: "QA Dashboard", status: stillActive ? WORKFLOW_STATUS.awaitingAdditional : WORKFLOW_STATUS.additionalExpired,
              body: [
                `Case ID: ${item.caseId}`,
                `หัวข้อที่เปิดสิทธิ์: ${round.topics.map(topic => topic.code).join(", ")}`,
                `เวลาเริ่มสิทธิ์: ${formatInboxDateTime(round.openedAt)}`,
                `หมดเขต: ${formatInboxDateTime(round.expiresAt)}`,
                "กลับไปที่ Case Detail แล้วกด ยื่นอุทธรณ์เพิ่มเติม เพื่อกรอกเหตุผลและแนบหลักฐาน",
              ],
            },
          });
        }
      }

      const v8CaseUploadTasks = await buildV8CaseUploadInboxTasks(currentUser, effectiveUserAccounts, readIds);
      nextTasks.push(...v8CaseUploadTasks);

      const coachingRows = await fetchStoredCoachingRecords().catch(() => []);
      const coachingActor = {
        username: currentUser.username,
        displayName: currentUser.displayName,
        agentName: currentUser.agentName,
        role: currentUser.role,
        status: "Active" as const,
      };
      coachingRows
        .filter((record) => isAssignedCoach(record, coachingActor))
        .filter((record) => ["Waiting Senior", "QA Reviewed"].includes(record.status))
        .forEach((record) => {
          const meeting = record.appointment;
          const dateText = meeting?.date
            ? (/^\d{4}-\d{2}-\d{2}$/.test(meeting.date)
                ? meeting.date.split("-").reverse().join("/")
                : meeting.date)
            : "-";
          const endTime = meeting ? coachingEndTime(meeting.startTime, Number(meeting.duration || 0)) : "";
          const timeText = meeting?.startTime
            ? `${meeting.startTime}${endTime ? `–${endTime}` : ""}`
            : "-";
          const id = `coaching-${record.id}-${record.status}-${record.coachId || currentUser.username}`;
          nextTasks.push({
            id,
            type: "coaching",
            title: record.status === "QA Reviewed"
              ? `Coaching returned: ${record.agent}`
              : `Coaching assigned: ${record.agent}`,
            description: record.status === "QA Reviewed"
              ? `QA ส่ง Coaching กลับมาให้แก้ไข • ${dateText} • ${timeText}`
              : `คุณถูกเลือกเป็นผู้ Coaching • ${dateText} • ${timeText} • ${meeting?.method || "-"}`,
            badge: coachingStatusText(record.status),
            count: 1,
            unread: !readIds.includes(id),
            actionLabel: "Open Coaching",
            agentName: record.agent,
          });
        });

      if (appealReviewActionAllowed) {
        appealRequests
          .filter((item) => ["Pending", "Pending (Additional)", "Request Additional Appeal", "Approved (Access)"].includes(appealWorkflowStatus(item)) && !item.editingDraft)
          .forEach((item) => {
            const id = `appeal-review-${item.requestId}-${item.caseId}-${appealWorkflowStatus(item)}-${item.additionalRound?.roundId || item.additionalAccessRequest?.requestId || "original"}`;
            nextTasks.push({
              id,
              type: "appeal",
              title: `${appealWorkflowLabel(appealWorkflowStatus(item))}: ${item.caseId}`,
              description: `${item.agent || "Case owner"} · ${appealWorkflowLabel(appealWorkflowStatus(item))}`,
              badge: "Review",
              count: 1,
              unread: !readIds.includes(id),
              actionLabel: "เปิด Appeal Review",
              appealRequestId: item.requestId,
              caseId: item.caseId,
              agentName: item.agent,
              mailTemplate: {
                subject: `Appeal request waiting: ${item.caseId}`,
                to: currentUser.displayName || currentUser.username,
                from: "QA Dashboard System",
                status: appealWorkflowLabel(appealWorkflowStatus(item)),
                body: [
                  `Case ID: ${item.caseId}`,
                  `Agent: ${item.agent || "-"}`,
                  `Submitted by: ${item.submittedBy || "-"}`,
                  `Submitted at: ${formatInboxDateTime(item.submittedAt) || "-"}`,
                  `Current score: ${item.finalScore || "-"} / Grade ${item.grade || "-"}`,
                ],
                footer: "Open Case Detail from this task. Use Review > Appeal Requests when you are ready to approve or reject the appeal.",
              },
            });
          });
      }

      if (false && appealRequestsAllowed) {
        const pendingCount = appealRequests.filter((item) => item.status === "Pending").length;
        if (pendingCount > 0) {
          const id = `appeal-review-${pendingCount}`;
          nextTasks.push({
            id,
            type: "appeal",
            title: "Appeal review waiting",
            description: `${pendingCount} appeal request(s) are waiting for review and decision.`,
            badge: "Review",
            count: pendingCount,
            unread: !readIds.includes(id),
            actionLabel: "Open review inbox",
            mailTemplate: {
              subject: "เน€เธเธเน€เธเธ•เน€เธเธเน€เธเธ’เน€เธเธเน€เธยเน€เธเธ’เน€เธเธเน€เธเธเน€เธเธเน€เธโ€”เน€เธยเน€เธเธเน€เธโ€เน€เธยเน€เธเธเน€เธเธเน€เธยเน€เธเธ”เน€เธยเน€เธเธ’เน€เธเธเน€เธโ€เน€เธเธ’",
              to: currentUser.displayName || currentUser.username,
              from: "QA Dashboard System",
              status: "Pending Review",
              body: [
                `เน€เธเธเน€เธเธ•เน€เธยเน€เธเธ“เน€เธยเน€เธเธเน€เธเธเน€เธเธเน€เธโ€”เน€เธยเน€เธเธเน€เธโ€เน€เธยเน€เธยเน€เธเธ“เน€เธยเน€เธเธเน€เธย ${pendingCount} เน€เธเธเน€เธเธ’เน€เธเธเน€เธยเน€เธเธ’เน€เธเธเน€เธเธเน€เธเธเน€เธยเน€เธเธ’เน€เธเธเน€เธยเน€เธเธ”เน€เธยเน€เธเธ’เน€เธเธเน€เธโ€เน€เธเธ’`,
                "เน€เธยเน€เธเธเน€เธเธเน€เธโ€เน€เธเธ’เน€เธโฌเน€เธยเน€เธเธ”เน€เธโ€ Appeal Requests เน€เธโฌเน€เธยเน€เธเธ—เน€เธยเน€เธเธเน€เธโ€ขเน€เธเธเน€เธเธเน€เธยเน€เธเธเน€เธเธเน€เธยเน€เธเธเน€เธเธ’เน€เธเธเน€เธเธ…เน€เธเธเน€เธโฌเน€เธเธเน€เธเธ•เน€เธเธเน€เธโ€ เน€เธยเน€เธยเน€เธยเน€เธยเน€เธยเน€เธยเน€เธเธเน€เธยเน€เธยเน€เธยเน€เธเธเน€เธเธเน€เธเธ—เน€เธเธเน€เธยเน€เธเธเน€เธเธเน€เธโฌเน€เธเธเน€เธยเน€เธโ€ขเน€เธย เน€เธยเน€เธเธ…เน€เธเธเน€เธยเน€เธเธ‘เน€เธยเน€เธโ€”เน€เธเธ–เน€เธยเน€เธยเน€เธเธ…เน€เธโฌเน€เธยเน€เธยเน€เธย Approve เน€เธเธเน€เธเธเน€เธเธ—เน€เธเธ Reject",
              ],
              footer: "เน€เธเธเน€เธเธ…เน€เธเธ‘เน€เธย Save Review เน€เธเธเน€เธเธเน€เธยเน€เธยเน€เธยเน€เธเธเน€เธยเน€เธยเน€เธยเน€เธยเน€เธยเน€เธเธ…เน€เธยเน€เธเธ…เน€เธเธ‘เน€เธยเน€เธยเน€เธยเน€เธเธเน€เธเธ‘เน€เธย Inbox เน€เธยเน€เธเธเน€เธยเน€เธโฌเน€เธยเน€เธยเน€เธเธ’เน€เธยเน€เธเธเน€เธยเน€เธโฌเน€เธยเน€เธเธเน€เธยเน€เธโ€เน€เธเธเน€เธเธเน€เธเธ‘เน€เธโ€ขเน€เธยเน€เธยเน€เธเธเน€เธเธ‘เน€เธโ€ขเน€เธเธ”",
            },
          });
        }
      }

      appealRequests
        .filter((item) => item.status === "Approved" || item.status === "Rejected" || item.status === "Partially Approved")
        .filter((item) => {
          const currentIdentities = [
            currentUser.username,
            currentUser.displayName,
            currentUser.agentName,
          ].map((value) => String(value || "").trim().toLowerCase()).filter(Boolean);
          const requestIdentities = [
            item.agent,
            item.submittedBy,
            item.submittedByUsername,
          ].map((value) => String(value || "").trim().toLowerCase()).filter(Boolean);
          return requestIdentities.some((value) => currentIdentities.includes(value));
        })
        .forEach((item) => {
          const id = `appeal-result-${item.requestId}-${item.status}-${item.reviewedAt || "reviewed"}`;
          nextTasks.push({
            id, type: "appeal-result", title: `Appeal result: ${item.caseId}`,
            description: `ผลพิจารณา: ${item.status} • ` + item.topics.map(topic => `หัวข้อ ${topic.code}: ${topic.decision}`).join(" • "),
            badge: appealWorkflowLabel(item.status), count: 1, unread: !readIds.includes(id), actionLabel: "Open Case Detail",
            caseId: item.caseId, agentName: item.agent,
            mailTemplate: {
              subject: `ผลอุทธรณ์เคส ${item.caseId}`, to: item.submittedBy || item.agent,
              from: "QA Dashboard System", status: appealWorkflowLabel(item.status),
              body: [`Case ID: ${item.caseId}`, `Agent: ${item.agent || "-"}`, `ผลพิจารณา: ${item.status}`,
                ...item.topics.map(topic => `หัวข้อ ${topic.code}: ${topic.decision} • ${topic.decision === "Rejected" ? topic.rejectReason || "" : topic.revisedComment || ""}`),
                `Review Summary: ${item.reviewSummary || "-"}`],
              footer: "เปิด Case Detail เพื่อตรวจคะแนนล่าสุดและผลพิจารณาแต่ละหัวข้อ",
            },
          });
        });

      const submittedAppealCaseIds = new Set(
        appealRequests
          .filter((item) => item.status !== "Reset")
          .map((item) => String(item.caseId || "").trim().toLowerCase())
      );
      const activeAppealOverrides = buildAppealCaseOverrides(logs).filter((item) => {
        if (submittedAppealCaseIds.has(item.caseId.trim().toLowerCase())) return false;
        const target = item.targetAgent.trim().toLowerCase();
        return Boolean(
          target &&
            (target === currentUser.username.trim().toLowerCase() ||
              target === currentUser.displayName.trim().toLowerCase() ||
              target === currentUser.agentName.trim().toLowerCase())
        );
      });

      activeAppealOverrides.forEach((item) => {
        const id = `appeal-override-${item.caseId}-${item.addedAt || "active"}`;
        nextTasks.push({
          id,
          type: "appeal-override",
          title: `Appeal reopened: ${item.caseId}`,
          description: item.note
            ? `This case is allowed for appeal after deadline. Note: ${item.note}`
            : "This case is allowed for appeal after deadline. Open Case Detail to submit appeal.",
          badge: "Appeal",
          count: 1,
          unread: !readIds.includes(id),
          actionLabel: "Open case detail",
          caseId: item.caseId,
          agentName: item.targetAgent,
          mailTemplate: {
            subject: `เน€เธโฌเน€เธยเน€เธเธ”เน€เธโ€เน€เธเธเน€เธเธ”เน€เธโ€”เน€เธยเน€เธเธ”เน€เธยเน€เธเธเน€เธเธ—เน€เธยเน€เธยเน€เธเธเน€เธเธเน€เธโ€”เน€เธยเน€เธเธเน€เธโ€เน€เธยเน€เธโฌเน€เธยเน€เธเธ ${item.caseId}`,
            to: item.targetAgent || currentUser.displayName || currentUser.username,
            from: "Quality Assurance / Songpon Phothong",
            status: "Appeal Override",
            body: [
              `เน€เธโฌเน€เธยเน€เธเธ ${item.caseId} เน€เธยเน€เธโ€เน€เธยเน€เธเธเน€เธเธ‘เน€เธยเน€เธเธเน€เธเธ”เน€เธโ€”เน€เธยเน€เธเธ”เน€เธยเน€เธยเน€เธเธเน€เธยเน€เธเธเน€เธเธ—เน€เธยเน€เธยเน€เธเธเน€เธเธเน€เธโ€”เน€เธยเน€เธเธเน€เธโ€เน€เธยเน€เธยเน€เธโ€เน€เธย เน€เธยเน€เธเธเน€เธยเน€เธโฌเน€เธเธ…เน€เธเธเน€เธยเน€เธเธ“เน€เธเธเน€เธยเน€เธโ€เน€เธเธเน€เธเธเน€เธยเน€เธยเน€เธยเน€เธโ€ขเน€เธเธ”เน€เธยเน€เธเธ…เน€เธยเน€เธเธ`,
              item.note ? `Reason / Note: ${item.note}` : "Reason / Note: เน€เธโฌเน€เธยเน€เธเธ”เน€เธโ€เน€เธเธเน€เธเธ”เน€เธโ€”เน€เธยเน€เธเธ”เน€เธยเน€เธยเน€เธเธ”เน€เธโฌเน€เธเธเน€เธเธเน€เธยเน€เธโ€เน€เธเธ QA",
            ],
            footer: "เน€เธเธเน€เธเธ”เน€เธโ€”เน€เธยเน€เธเธ”เน€เธยเน€เธยเน€เธเธ•เน€เธยเน€เธเธเน€เธเธ‘เน€เธยเน€เธยเน€เธยเน€เธเธเน€เธเธ–เน€เธโ€เน€เธโฌเน€เธยเน€เธเธ—เน€เธยเน€เธเธเน€เธยเน€เธยเน€เธยเน€เธเธเน€เธเธ—เน€เธยเน€เธยเน€เธยเน€เธโ€เน€เธย 1 เน€เธยเน€เธเธเน€เธเธ‘เน€เธยเน€เธยเน€เธโ€ขเน€เธยเน€เธเธเน€เธโฌเน€เธยเน€เธเธ เน€เธยเน€เธเธ…เน€เธเธเน€เธโ€ขเน€เธยเน€เธเธเน€เธยเน€เธโฌเน€เธยเน€เธยเน€เธยเน€เธโฌเน€เธยเน€เธยเน€เธเธ’เน€เธยเน€เธเธเน€เธยเน€เธโฌเน€เธยเน€เธเธเน€เธโฌเน€เธโ€”เน€เธยเน€เธเธ’เน€เธยเน€เธเธ‘เน€เธยเน€เธย",
          },
        });
      });

      logs
        .filter((item) => item.event_type === "qa_evaluation_submitted")
        .filter((item) => {
          const details = item.details || {};
          const currentIdentities = [
            currentUser.username,
            currentUser.displayName,
            currentUser.agentName,
            currentUser.email,
          ].map((value) => String(value || "").trim().toLowerCase()).filter(Boolean);
          const targetIdentities = [
            item.target_agent,
            details.targetUsername,
            details.targetDisplayName,
            details.agentName,
            details.targetEmail,
          ].map((value) => String(value || "").trim().toLowerCase()).filter(Boolean);
          return targetIdentities.some((value) => currentIdentities.includes(value));
        })
        .slice(0, 25)
        .forEach((item) => {
          const details = item.details || {};
          const caseId = String(item.case_id || details.caseId || "-");
          const agentName = String(details.agentName || details.targetDisplayName || currentUser.agentName || "");
          const finalScore = Number(details.finalScore || 0);
          const grade = String(details.grade || "-");
          const strengths = Array.isArray(details.strengths) ? details.strengths.map((value) => String(value)) : [];
          const improvements = Array.isArray(details.improvements) ? details.improvements.map((value) => String(value)) : [];
          const submittedAt = String(details.submittedAt || item.created_at || "");
          const id = `qa-evaluation-result-${caseId}-${submittedAt || item.id || "submitted"}`;
          nextTasks.push({
            id,
            type: "evaluation",
            title: `QA Evaluation Result — ${caseId}`,
            description: `You have a new QA evaluation result for case ${caseId}. Score ${finalScore}/100, Grade ${grade}.`,
            badge: "QA Result",
            count: 1,
            unread: !readIds.includes(id),
            actionLabel: "Open case detail",
            caseId,
            agentName,
            mailTemplate: {
              subject: `QA Evaluation Result — ${caseId}`,
              to: String(details.targetDisplayName || agentName || currentUser.displayName || currentUser.username),
              from: String(details.evaluatorName || "Quality Assurance"),
              status: `Score ${finalScore}/100 — Grade ${grade}`,
              body: [
                `You have been evaluated for case ${caseId}.`,
                `Final Score: ${finalScore}/100`,
                `Grade: ${grade}`,
                `Case Date: ${String(details.auditDate || "-")}`,
                strengths.length ? `Strong points: ${strengths.join(" | ")}` : "Strong points: Please open Case Detail to review the topic summary.",
                improvements.length ? `Improvement focus: ${improvements.join(" | ")}` : "Improvement focus: No major low-score topic captured in this evaluation.",
              ],
              footer: "Open this task to view the Case Detail. The generated PDF button will be available after the Case Detail PDF step is connected.",
            },
          });
        });

      const passwordDaysLeft = daysUntilDate(passwordRecord?.expiresAt);
      if (!passwordRecord) {
        const id = `password-setup-${currentUser.username.toLowerCase()}`;
        nextTasks.push({
          id,
          type: "password",
          title: "Create your new password",
          description: "Your current login still uses the default password cycle. Please create a new password to start the 6-month security period.",
          badge: "Password",
          count: 1,
          unread: !readIds.includes(id),
          actionLabel: "Create password",
        });
      } else if (passwordRecord.kind === "temporary") {
        const id = `password-temporary-${currentUser.username.toLowerCase()}-${passwordRecord.expiresAt.slice(0, 10)}`;
        nextTasks.push({
          id,
          type: "password",
          title: "Temporary password active",
          description:
            passwordDaysLeft !== null
              ? `Your temporary password expires in ${Math.max(passwordDaysLeft, 0)} day(s). Please create a permanent password.`
              : "Your temporary password is active. Please create a permanent password.",
          badge: "Password",
          count: 1,
          unread: !readIds.includes(id),
          actionLabel: "Create password",
        });
      } else if (passwordRecord.kind === "permanent" && passwordDaysLeft !== null && passwordDaysLeft <= PASSWORD_EXPIRY_WARNING_DAYS) {
        const id = `password-expiry-${currentUser.username.toLowerCase()}-${passwordRecord.expiresAt.slice(0, 10)}`;
        nextTasks.push({
          id,
          type: "password",
          title: passwordDaysLeft < 0 ? "Password expired" : "Password expiry reminder",
          description:
            passwordDaysLeft < 0
              ? "Your password has passed the 6-month security period. Please create a new password."
              : `Your password will expire in ${passwordDaysLeft} day(s). You can update it before it expires.`,
          badge: "Password",
          count: 1,
          unread: !readIds.includes(id),
          actionLabel: "Update password",
        });
      }

      if (buildMeta.buildNumber > 0) {
        const id = `evaluation-update-${currentUser.username.toLowerCase()}-${buildMeta.buildNumber}`;
        nextTasks.push({
          id,
          type: "evaluation",
          title: "QA evaluation update",
          description:
            !hasRolePermission(currentUser, rolePermissions, "viewAllAgents")
              ? "New QA dashboard data has been published. Open your dashboard to review the latest evaluation result."
              : "New QA data has been published. Open Overview to review the latest team results.",
          badge: "QA Result",
          count: 1,
          unread: !readIds.includes(id),
          actionLabel: "Open dashboard",
        });
      }

      setInboxTasks(nextTasks);
    } catch (error) {
      // Preserve the last verified Inbox while a source-case check is unavailable.
      noteFirestoreReadError(error);
      console.warn("Inbox refresh failed", error);
    }
  };

  const loadMaintenanceState = async () => {
    try {
      const storedMaintenance = buildMaintenanceStateFromStore(await fetchStoredMaintenanceState());
      if (storedMaintenance) {
        setMaintenanceState(storedMaintenance);
        return;
      }
    } catch {
      // Fall back to the legacy event log while the new tables are not installed.
    }

    try {
      const logs = await fetchUsageLogsByEventTypes(["system_maintenance_saved"], 50);
      setMaintenanceState(buildMaintenanceState(logs));
    } catch {
      setMaintenanceState(DEFAULT_MAINTENANCE_STATE);
    }
  };

  const handleMaintenanceChanged = async () => {
    await loadMaintenanceState();
  };

  const loadChatData = async () => {
    if (offlineQaRef.current) return;
    if (!currentUser) {
      setChatMessages([]);
      setOnlineUsers([]);
      setWebRtcSignals([]);
      return;
    }
    if (!CHAT_SUPABASE_POLLING_ENABLED) {
      setChatMessages([]);
      setOnlineUsers([]);
      setWebRtcSignals([]);
      return;
    }

    try {
      const logs = await fetchUsageLogsByEventTypes(CHAT_EVENT_TYPES, 300);
      const nextMessages = buildChatMessages(logs).filter((message) => canCurrentUserSeeChatMessage(message, currentUser));
      const nextSignals = buildWebRtcSignals(logs).filter((signal) => canCurrentUserSeeWebRtcSignal(signal, currentUser));
      const latestIncomingMessage = nextMessages
        .filter((message) => message.username.toLowerCase() !== currentUser.username.toLowerCase())
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
      if (latestIncomingMessage) {
        const latestKey = `${latestIncomingMessage.id}:${latestIncomingMessage.createdAt}`;
        if (!latestIncomingChatRef.current) {
          latestIncomingChatRef.current = latestKey;
        } else if (latestIncomingChatRef.current !== latestKey) {
          latestIncomingChatRef.current = latestKey;
          playChatNotificationSound();
        }
      }
      setChatMessages(nextMessages);
      setWebRtcSignals(nextSignals);
      setOnlineUsers(buildOnlineUsers(logs));
    } catch {
      setChatMessages([]);
      setOnlineUsers([]);
      setWebRtcSignals([]);
    }
  };

  const sendPresence = async () => {
    if (offlineQaRef.current) return;
    if (!currentUser) return;
    if (!CHAT_SUPABASE_POLLING_ENABLED) return;
    await logUsageEvent(currentUser, "user_presence", {
      tab: activeTab,
      details: { activeTab },
    });
  };

  const sendChatMessage = async (message: string, toUser?: OnlineUser, attachment?: ChatAttachment) => {
    if (!currentUser) return;
    await logUsageEvent(currentUser, "chat_message", {
      tab: "team-chat",
      target_agent: toUser?.username || "",
      details: {
        message,
        room: toUser ? "private" : "team",
        toUsername: toUser?.username || "",
        toDisplayName: toUser?.displayName || "",
        attachment,
      },
    });
    await sendPresence();
    await loadChatData();
  };

  const editChatMessage = async (message: ChatMessage, nextMessage: string) => {
    if (!currentUser) return;
    await logUsageEvent(currentUser, "chat_message_edited", {
      tab: "team-chat",
      target_agent: message.toUsername || "",
      details: {
        messageId: message.id,
        message: nextMessage,
      },
    });
    await loadChatData();
  };

  const deleteChatMessage = async (message: ChatMessage) => {
    if (!currentUser) return;
    await logUsageEvent(currentUser, "chat_message_deleted", {
      tab: "team-chat",
      target_agent: message.toUsername || "",
      details: {
        messageId: message.id,
      },
    });
    await loadChatData();
  };

  const startChatCall = async (toUser?: OnlineUser) => {
    if (!currentUser) return undefined;
    const isPrivate = Boolean(toUser);
    const callId = `call-${currentUser.username}-${Date.now()}`;
    await logUsageEvent(currentUser, "chat_call_invite", {
      tab: "team-chat",
      target_agent: toUser?.username || "",
      details: {
        callId,
        message: isPrivate
          ? `${currentUser.displayName} started a private call invite for ${toUser?.displayName || toUser?.username}.`
          : `${currentUser.displayName} started a group call invite.`,
        room: isPrivate ? "private" : "team",
        toUsername: toUser?.username || "",
        toDisplayName: toUser?.displayName || "",
      },
    });
    await loadChatData();
    return callId;
  };

  const respondChatCall = async (message: ChatMessage, response: "accepted" | "declined") => {
    if (!currentUser) return;
    await logUsageEvent(currentUser, "chat_call_response", {
      tab: "team-chat",
      target_agent: message.username || "",
      details: {
        callId: message.callId || message.id,
        response,
        room: message.room,
        toUsername: message.username,
        toDisplayName: message.displayName,
      },
    });
    await loadChatData();
  };

  const endChatCall = async (message: ChatMessage) => {
    if (!currentUser) return;
    await logUsageEvent(currentUser, "chat_call_ended", {
      tab: "team-chat",
      target_agent: message.username || "",
      details: {
        callId: message.callId || message.id,
        room: message.room,
      },
    });
    await loadChatData();
  };

  const sendWebRtcSignal = async (signal: Omit<WebRtcSignal, "id" | "createdAt" | "fromUsername">) => {
    if (!currentUser) return;
    await logUsageEvent(currentUser, "chat_webrtc_signal", {
      tab: "team-chat",
      target_agent: signal.toUsername,
      details: {
        callId: signal.callId,
        toUsername: signal.toUsername,
        type: signal.type,
        payload: signal.payload,
      },
    });
    await loadChatData();
  };

  const markChatRoomRead = useCallback((roomKey: string) => {
    const readMap = readChatReadMap(currentUser);
    saveChatReadMap(currentUser, {
      ...readMap,
      [roomKey]: new Date().toISOString(),
    });
  }, [currentUser]);

  const loadRoleOverrides = async () => {
    // Do not infer Inherit Role from a failed authoritative individual read.
    const actor = currentUser;
    if (actor?.draftOnly) return;
    const identity = actor ? actor.username + ":" + (actor.sessionId || "") : "";
    const stillCurrent = () => permissionActorRef.current === identity;
    const retainVerifiedAccess = () => {
      const verified = verifiedAccessRef.current;
      if (!actor?.sessionId || !stillCurrent() || !verified || verified.identity !== identity || Date.now() - verified.verifiedAt >= INACTIVITY_LIMIT_MS) return false;
      setIndividualPermissionError("");
      setIndividualPermissionQuota(true);
      setAccessRulesReady(true);
      return true;
    };
    try {
      // Verify the inexpensive authoritative permission request before any broad role/profile/log reads.
      const individual = actor ? await fetchIndividualPermissions(actor).then(snapshot => ({ snapshot, error: "", quota: false })).catch(error => {
        const quota = isFirestoreQuotaError(error);
        if (quota) { noteFirestoreReadError(error); freshAccessRequiredRef.current = true; }
        return { snapshot: null, error: String(error?.message || "ตรวจสอบสิทธิ์รายบุคคลไม่สำเร็จ"), quota };
      }) : { snapshot: null, error: "", quota: false };
      if (!stillCurrent()) return;
      if (individual.error) {
        if (individual.quota && retainVerifiedAccess()) return;
        if (individual.quota && actor && actor.username.trim().toLowerCase() !== "songpon" && await enterPersonalRecovery(actor.username)) return;
        verifiedAccessRef.current = null;
        if (individual.quota && actor?.username.trim().toLowerCase() === "songpon") {
          if (await enterOwnerRecovery(actor.username)) return;
          ownerQuotaLoginRef.current=true; // Keep the current session; a quota failure is not a logout.
        }
        if (!stillCurrent()) return;
        if (individual.quota && actor && /^[a-z0-9._-]{2,64}$/i.test(actor.username.trim())) {
          beginQuotaReauthentication(actor.username);
          return;
        }
        setIndividualPermissionError(individual.error);
        setIndividualPermissionQuota(individual.quota);
        setAccessRulesReady(false);
        return;
      }
      const requireFresh = freshAccessRequiredRef.current;
      let nextOverrides: Record<string, UserRole> = {};
      let nextProfiles: Record<string, UserProfileSnapshot> = {};
      let nextPermissions = buildRolePermissionOverrides([]);
      let loadedPersistentStore = false;

      try {
        const [storedProfiles, storedPermissions] = await Promise.all([
          fetchStoredUserProfiles({ requireFresh }),
          fetchStoredRolePermissions({ requireFresh }),
        ]);
        if (storedProfiles.length) {
          nextProfiles = {
            ...nextProfiles,
            ...buildUserProfileOverridesFromStore(storedProfiles),
          };
          loadedPersistentStore = true;
        }
        if (storedPermissions.length) {
          nextPermissions = {
            ...nextPermissions,
            ...buildRolePermissionOverridesFromStore(storedPermissions),
          };
          loadedPersistentStore = true;
        }
      } catch (error) {
        if (requireFresh || isFirestoreQuotaError(error)) throw error;
        // The new persistent tables may not exist yet; legacy logs still keep the app usable.
      }

      if (!loadedPersistentStore) {
        const logs = await fetchUsageLogsByEventTypes(USER_ACCESS_EVENT_TYPES, 500).catch(() => [] as UsageLogEvent[]);
        nextOverrides = buildUserRoleOverrides(logs);
        nextProfiles = buildUserProfileOverrides(logs);
        nextPermissions = buildRolePermissionOverrides(logs);
      }

      if (!stillCurrent()) return;
      if (individual.snapshot) nextPermissions[INDIVIDUAL_PERMISSION_CONTEXT] = individual.snapshot;
      setRoleOverrides(nextOverrides);
      setProfileOverrides(nextProfiles);
      setRolePermissions(nextPermissions);
      setIndividualPermissionError("");
      setIndividualPermissionQuota(false);
      freshAccessRequiredRef.current = false;
      verifiedAccessRef.current = actor?.sessionId && individual.snapshot?.profileAvailable && individual.snapshot.status === "Active" && individual.snapshot.username.trim().toLowerCase() === actor.username.trim().toLowerCase() ? { identity, verifiedAt: Date.now() } : null;
      setAccessRulesReady(true);

      setCurrentUser((previousUser) => {
        if (!previousUser) return previousUser;
        const normalizedUsername = previousUser.username.trim().toLowerCase();
        const baseAccount = USER_ACCOUNTS.find((account) => account.username.trim().toLowerCase() === normalizedUsername);
        const profile = nextProfiles[normalizedUsername];
        const nextRole = individual.snapshot?.role || profile?.role || nextOverrides[normalizedUsername] || baseAccount?.role;
        const nextDisplayName = profile?.displayName || previousUser.displayName;
        const nextAgentName = profile?.agentName || previousUser.agentName;
        const nextEmail = profile?.email || previousUser.email;
        if (
          (!nextRole || nextRole === previousUser.role) &&
          nextDisplayName === previousUser.displayName &&
          nextAgentName === previousUser.agentName &&
          nextEmail === previousUser.email
        ) {
          return previousUser;
        }
        return {
          ...previousUser,
          role: nextRole || previousUser.role,
          displayName: nextDisplayName,
          agentName: nextAgentName,
          email: nextEmail,
        };
      });
    } catch (error) {
      if (!stillCurrent()) return;
      const quota = isFirestoreQuotaError(error);
      if (quota) { noteFirestoreReadError(error); freshAccessRequiredRef.current = true; }
      if (quota && retainVerifiedAccess()) return;
      if (quota && actor && actor.username.trim().toLowerCase() !== "songpon" && await enterPersonalRecovery(actor.username)) return;
      verifiedAccessRef.current = null;
      if (quota && actor?.username.trim().toLowerCase() === "songpon") {
        if(await enterOwnerRecovery(actor.username))return;
        ownerQuotaLoginRef.current=true; // Keep the current session; a quota failure is not a logout.
      }
      if (!stillCurrent()) return;
      if (quota && actor && /^[a-z0-9._-]{2,64}$/i.test(actor.username.trim())) {
        beginQuotaReauthentication(actor.username);
        return;
      }
      setIndividualPermissionQuota(quota);
      setIndividualPermissionError("โหลดสิทธิ์การเข้าถึงไม่สำเร็จ กรุณาลองใหม่");
      setAccessRulesReady(false);
    }
  };

  useEffect(() => {
    if (!currentUser) return;
    syncRouteFromLocation({ replace: true });
  }, [currentUser, syncRouteFromLocation]);

  useEffect(() => {
    void loadMaintenanceState();
    let lastRequestedAt = Date.now();
    const pollIfDue = () => {
      // A hidden tab cannot display maintenance. Check immediately when it
      // becomes visible again if the normal 5-minute window elapsed.
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      const now = Date.now();
      if (now - lastRequestedAt < MAINTENANCE_POLL_INTERVAL_MS) return;
      lastRequestedAt = now;
      void loadMaintenanceState();
    };
    const timer = window.setInterval(pollIfDue, MAINTENANCE_POLL_INTERVAL_MS);
    window.addEventListener("focus", pollIfDue);
    document.addEventListener("visibilitychange", pollIfDue);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", pollIfDue);
      document.removeEventListener("visibilitychange", pollIfDue);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveNow(new Date());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!currentUser || sessionValidationPending || !accessRulesReady || verifiedOwnerRecovery) return;

    if (activeTab === "coaching" && !coachingAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
    if (activeTab === "usage-log" && !usageLogAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
    if (activeTab === "appeal-requests" && !appealRequestsAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
    if (activeTab === "appeal-override" && !appealOverrideAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
    if (activeTab === "create-evaluation" && !createEvaluationAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
    if (activeTab === "pre-test" && !preTestAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
    if (activeTab === "training-attendance" && !trainingAttendanceAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
    if (activeTab === "user-roles" && !roleAdminAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
    if ((activeTab === "team-chat" || activeTab === "call-history") && !teamChatAllowed) {
      navigateToTab("dashboard", { replace: true });
    }
  }, [accessRulesReady, activeTab, appealOverrideAllowed, appealRequestsAllowed, coachingAllowed, createEvaluationAllowed, currentUser, navigateToTab, preTestAllowed, roleAdminAllowed, sessionValidationPending, teamChatAllowed, trainingAttendanceAllowed, usageLogAllowed, verifiedOwnerRecovery]);

  useEffect(() => {
    let cancelled = false;

    if (!currentUser) {
      verifiedAccessRef.current = null;
      setRoleOverrides({});
      setProfileOverrides({});
      setIndividualPermissionError("");
      setIndividualPermissionQuota(false);
      setAccessRulesReady(false);
      return () => {
        cancelled = true;
      };
    }

    if (currentUser.draftOnly) { setAccessRulesReady(true); return; }
    if (verifiedAccessRef.current?.identity !== permissionActorRef.current) verifiedAccessRef.current = null;
    setAccessRulesReady(false);

    void (async () => {
      if (!cancelled) await loadRoleOverrides();
    })();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.username, currentUser?.sessionId, offlineQa]);

  // Revalidate retained permissions on a bounded cadence and on return to the tab.
  // Never extend a verified snapshot merely because Firestore is unavailable.
  useEffect(() => {
    if (!currentUser?.sessionId || offlineQa || !individualPermissionQuota || individualPermissionError) return;
    let cancelled = false, checking = false, lastCheck = Date.now();
    const check = async () => {
      if (cancelled || checking || document.visibilityState !== "visible") return;
      const verified = verifiedAccessRef.current;
      if (!verified || verified.identity !== permissionActorRef.current || Date.now() - verified.verifiedAt >= INACTIVITY_LIMIT_MS) {
        verifiedAccessRef.current = null;
        const name = currentUser.username;
        beginQuotaReauthentication(name);
        const request = ++recoveryAutoAttemptRef.current;
        const isCurrent = () => recoveryAutoAttemptRef.current === request;
        const recovered = await (name.trim().toLowerCase() === "songpon" ? enterOwnerRecovery(name, undefined, isCurrent) : enterPersonalRecovery(name, undefined, isCurrent));
        if (!recovered && isCurrent()) setLoginError("กรุณายืนยันด้วยรหัสผ่าน QA เดิม");
        return;
      }
      if (Date.now() - lastCheck < 60_000 || firestoreReadWaitMs() > 0) return;
      checking = true; lastCheck = Date.now();
      try { await loadRoleOverrides(); } finally { checking = false; }
    };
    const timer = window.setInterval(() => void check(), 30_000);
    const onReturn = () => void check();
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener("focus", onReturn); document.removeEventListener("visibilitychange", onReturn); };
  }, [currentUser?.username, currentUser?.sessionId, offlineQa, individualPermissionQuota, individualPermissionError]);

  useEffect(() => {
    if (!currentUser || offlineQa || !accessRulesReady || individualPermissionError) return;
    if (maintenanceBlocked) return;
    logUsageEvent(currentUser, "tab_view", {
      tab: activeTab,
      details: { dashboardSubTab },
    });
  }, [activeTab, dashboardSubTab, currentUser, maintenanceBlocked, accessRulesReady, individualPermissionError]);

  const lastInboxPolledAtRef = useRef(0);
  const inboxPollIdentityRef = useRef("");
  useEffect(() => {
    if (!currentUser || maintenanceBlocked) {
      setInboxTasks([]);
      lastInboxPolledAtRef.current = 0;
      inboxPollIdentityRef.current = "";
      return;
    }
    // Account/role changes need a new projection; incidental object changes do not.
    const identity = currentUser.username + ":" + currentUser.role;
    if (inboxPollIdentityRef.current !== identity) {
      inboxPollIdentityRef.current = identity;
      lastInboxPolledAtRef.current = 0;
    }
    const refreshInbox = () => {
      if (firestoreReadWaitMs() > 0 || navigator.onLine === false) return;
      lastInboxPolledAtRef.current = Date.now();
      void loadInboxTasks();
    };
    const pollIfDue = () => {
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      if (Date.now() - lastInboxPolledAtRef.current < INBOX_POLL_INTERVAL_MS) return;
      refreshInbox();
    };
    // A profile/directory update can re-run this effect without any new Inbox data.
    // Reuse the cadence rather than issuing a new full projection on each render.
    pollIfDue();
    const timer = window.setInterval(pollIfDue, INBOX_POLL_INTERVAL_MS);
    // Explicit QA/appeal updates remain immediate even during the background cooldown.
    window.addEventListener("qa-dashboard-data-refresh", refreshInbox);
    document.addEventListener("visibilitychange", pollIfDue);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("qa-dashboard-data-refresh", refreshInbox);
      document.removeEventListener("visibilitychange", pollIfDue);
    };
  }, [currentUser, appealRequestsAllowed, maintenanceBlocked, effectiveUserAccounts]);

  useEffect(() => {
    // Opening Inbox should not force a full history read if a recent result exists.
    if (!currentUser || maintenanceBlocked || activeTab !== "task-inbox") return;
    if (Date.now() - lastInboxPolledAtRef.current < 2 * 60_000) return;
    lastInboxPolledAtRef.current = Date.now();
    void loadInboxTasks();
  }, [activeTab, currentUser?.username, maintenanceBlocked]);

  // password reset shortcut badge polling
  useEffect(() => {
    if (!currentUser || maintenanceBlocked || !passwordResetShortcutAllowed) {
      setPasswordResetRequests([]);
      return;
    }

    void loadPasswordResetRequests(true);
    let lastBackgroundCheck = Date.now();
    const checkIfDue = () => {
      if (document.visibilityState !== "visible" || navigator.onLine === false || firestoreReadWaitMs() > 0) return;
      const now = Date.now();
      if (now - lastBackgroundCheck < PASSWORD_RESET_POLL_INTERVAL_MS) return;
      lastBackgroundCheck = now;
      void loadPasswordResetRequests(true);
    };
    const timer = window.setInterval(checkIfDue, PASSWORD_RESET_POLL_INTERVAL_MS);
    window.addEventListener("focus", checkIfDue);
    document.addEventListener("visibilitychange", checkIfDue);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkIfDue);
      document.removeEventListener("visibilitychange", checkIfDue);
    };
  }, [currentUser?.username, currentUser?.role, currentUser?.loginAt, maintenanceBlocked, passwordResetShortcutAllowed]);

  // data-password-reset-badge-cleanup-v1
  useEffect(() => {
    if (!currentUser || maintenanceBlocked || !passwordResetShortcutAllowed) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const requests = await fetchStoredPasswordResetRequests();
        const pendingRequests = requests.filter(
          (request) => request.status === "Pending"
        );

        let resolvedCount = 0;

        for (const request of pendingRequests) {
          const latestPasswordRecord = await getCentralPasswordRecord(
            request.username
          ).catch(() => null);

          if (!latestPasswordRecord) continue;

          const requestedAt = new Date(request.requestedAt || "").getTime();
          const issuedAt = new Date(latestPasswordRecord.issuedAt || "").getTime();

          if (
            !Number.isFinite(requestedAt) ||
            !Number.isFinite(issuedAt) ||
            issuedAt < requestedAt
          ) {
            continue;
          }

          await updateStoredPasswordResetRequest(request.requestId, {
            status: "Approved",
            reviewedAt:
              latestPasswordRecord.issuedAt || new Date().toISOString(),
            reviewedBy: "System Auto Recovery",
          });
          resolvedCount += 1;
        }

        const refreshedRequests = resolvedCount
          ? await fetchStoredPasswordResetRequests()
          : requests;

        if (!cancelled) {
          setPasswordResetRequests(refreshedRequests);
        }
      } catch (error) {
        console.warn("Password reset history reconciliation failed", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    currentUser?.username,
    maintenanceBlocked,
    passwordResetShortcutAllowed,
  ]);

  useEffect(() => {
    if (!currentUser || maintenanceBlocked || !CHAT_SUPABASE_POLLING_ENABLED) {
      setChatMessages([]);
      setOnlineUsers([]);
      setWebRtcSignals([]);
      return;
    }

    void sendPresence();
    void loadChatData();

    const presenceTimer = window.setInterval(() => {
      void sendPresence();
    }, 30000);
    const chatTimer = window.setInterval(() => {
      void loadChatData();
    }, 5000);

    return () => {
      window.clearInterval(presenceTimer);
      window.clearInterval(chatTimer);
    };
  }, [currentUser, activeTab, maintenanceBlocked]);

  useEffect(() => {
    let isMounted = true;

    fetch(`/build-meta.json?ts=${Date.now()}`)
      .then((response) => {
        if (!response.ok) throw new Error("build-meta not found");
        return response.json();
      })
      .then((data) => {
        if (!isMounted) return;
        setBuildMeta({
          appName: String(data?.appName ?? DEFAULT_BUILD_META.appName),
          version: String(data?.version ?? DEFAULT_BUILD_META.version),
          displayVersion: String(data?.displayVersion ?? DEFAULT_BUILD_META.displayVersion),
          updatedAt: String(data?.updatedAt ?? DEFAULT_BUILD_META.updatedAt),
          releaseLabel: String(data?.releaseLabel ?? DEFAULT_BUILD_META.releaseLabel),
          author: String(data?.author ?? DEFAULT_BUILD_META.author),
          buildNumber: Number(data?.buildNumber ?? DEFAULT_BUILD_META.buildNumber),
          releaseNotesTitle: String(data?.releaseNotesTitle ?? DEFAULT_BUILD_META.releaseNotesTitle),
          releaseNotes: Array.isArray(data?.releaseNotes)
            ? data.releaseNotes.map((item: unknown) => String(item))
            : DEFAULT_BUILD_META.releaseNotes,
          changedFiles: Array.isArray(data?.changedFiles)
            ? data.changedFiles.map((item: unknown) => String(item))
            : DEFAULT_BUILD_META.changedFiles,
          commitHash: EMBEDDED_DEPLOY_COMMIT_SHA || String(data?.commitHash ?? DEFAULT_BUILD_META.commitHash),
          commitMessage: String(data?.commitMessage ?? DEFAULT_BUILD_META.commitMessage),
          timezone: String(data?.timezone ?? DEFAULT_BUILD_META.timezone),
        });
      })
      .catch(() => {
        if (!isMounted) return;
        setBuildMeta({
          ...DEFAULT_BUILD_META,
          commitHash: EMBEDDED_DEPLOY_COMMIT_SHA || DEFAULT_BUILD_META.commitHash,
        });
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (sessionValidationPending || offlineQa) return;
    if (currentUser) {
      saveCurrentUserStorage(currentUser);
    }
  }, [currentUser, sessionValidationPending]);

  useEffect(() => {
    if (!currentUser) return;

    const scopedAgent = currentUser.agentName || currentUser.displayName || currentUser.username;
    if (roleHasAllAgentScope(currentUser.role)) {
      if (loginAgentScopeSeededRef.current || selectedAgentGlobal) {
        setSelectedAgentGlobal("");
        loginAgentScopeSeededRef.current = false;
      }
      return;
    }

    loginAgentScopeSeededRef.current = false;
    if (scopedAgent && selectedAgentGlobal !== scopedAgent) {
      setSelectedAgentGlobal(scopedAgent);
    }
  }, [currentUser, selectedAgentGlobal]);

  const clearSessionTimers = () => {
    if (warningTimerRef.current) {
      clearTimeout(warningTimerRef.current);
      warningTimerRef.current = null;
    }

    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
  };

  const resetPasswordModalState = () => {
    setResetTargetUsername("");
    setResetResultMessage("");
  };

  const resetChangePasswordState = () => {
    setCurrentPasswordInput("");
    setNewPasswordInput("");
    setConfirmNewPasswordInput("");
    setChangePasswordError("");
    setChangePasswordSuccess("");
    setChangePasswordPromptReason("");
  };

  const resetForgotPasswordState = () => {
    setForgotUsernameInput("");
    setForgotEmailInput("");
    setForgotPasswordError("");
    setForgotPasswordSuccess("");
  };

  const markInboxTaskRead = (taskId: string) => {
    const readIds = readInboxReadIds(currentUser);
    saveInboxReadIds(currentUser, [...readIds, taskId]);
    setInboxTasks((previousTasks) =>
      previousTasks.map((task) => (task.id === taskId ? { ...task, unread: false } : task))
    );
  };

  const handleOpenInboxTask = async (task: InboxTaskItem) => {
    markInboxTaskRead(task.id);
    setInboxReturnTitle(task.title);

    if (task.type === "appeal-discussion") {
      if (appealRequestsAllowed && task.appealRequestId) navigateToTab("appeal-requests", {
        workspaceKey: `appeal-review:${encodeURIComponent(task.appealRequestId)}|${encodeURIComponent(task.caseId || "")}` as WorkspaceTabKey,
        params: { requestId: task.appealRequestId, discussion: "1" },
      });
      return;
    }

    if (task.type === "appeal") {
      if (appealRequestsAllowed) {
        navigateToTab("appeal-requests", task.appealRequestId ? {
          workspaceKey: `appeal-review:${encodeURIComponent(task.appealRequestId)}|${encodeURIComponent(task.caseId || "")}` as WorkspaceTabKey,
          params: { requestId: "" },
        } : undefined);
      }
      return;
    }

    if (task.type === "appeal-result") {
      setDashboardSubTab("case-detail");
      setSelectedAppealCaseId("");
      setSelectedDashboardCaseId(task.caseId || "");
      setSelectedAgentGlobal(task.agentName || currentUser?.agentName || "");
      navigateToTab("dashboard", {
        params: {
          subTab: "case-detail",
          caseId: task.caseId || "",
          agent: task.agentName || currentUser?.agentName || "",
        },
      });
      return;
    }

    if (task.type === "appeal-override") {
      setDashboardSubTab("case-detail");
      setSelectedAppealCaseId("");
      setSelectedDashboardCaseId(task.caseId || "");
      setSelectedAgentGlobal(task.agentName || currentUser?.agentName || "");
      navigateToTab("dashboard", {
        params: {
          subTab: "case-detail",
          caseId: task.caseId || "",
          agent: task.agentName || currentUser?.agentName || "",
        },
      });
      return;
    }

    if (task.type === "password") {
      const latestPasswordRecord = currentUser
        ? await getCentralPasswordRecord(currentUser.username).catch(() => null)
        : null;
      const latestDaysLeft = daysUntilDate(latestPasswordRecord?.expiresAt);

      if (
        latestPasswordRecord?.kind === "permanent" &&
        (latestDaysLeft === null || latestDaysLeft > PASSWORD_EXPIRY_WARNING_DAYS)
      ) {
        setInboxTasks((previousTasks) => previousTasks.filter((item) => item.id !== task.id && item.type !== "password"));
        void loadInboxTasks();
        return;
      }

      resetChangePasswordState();
      setChangePasswordPromptReason(task.description);
      setShowChangePasswordModal(true);
      return;
    }

    if (task.type === "coaching") {
      setSelectedAgentGlobal(task.agentName || "");
      navigateToTab("coaching", {
        params: {
          agent: task.agentName || "",
        },
      });
      return;
    }

    if (task.type === "evaluation") {
      setDashboardSubTab(task.caseId ? "case-detail" : "overview");
      setSelectedAppealCaseId("");
      setSelectedDashboardCaseId(task.caseId || "");
      setSelectedAgentGlobal(task.agentName || currentUser?.agentName || "");
      navigateToTab("dashboard", {
        params: {
          subTab: task.caseId ? "case-detail" : "overview",
          caseId: task.caseId || "",
          agent: task.agentName || currentUser?.agentName || "",
        },
      });
      return;
    }

    setDashboardSubTab("overview");
    if (currentUser && !hasRolePermission(currentUser, rolePermissions, "viewAllAgents")) {
      setSelectedAgentGlobal(currentUser.agentName || currentUser.displayName || currentUser.username);
    }
    navigateToTab("dashboard", { params: { subTab: "overview", caseId: "", agent: "" } });
  };

  const openUserAdminSection = (section: UserAdminSection) => {
    setUserAdminSection(section);
    navigateToTab("user-roles", { params: { adminSection: section } });
  };

  const openTaskInbox = () => {
    setInboxReturnTitle("");
    navigateToTab("task-inbox");
    if (!offlineQa) void loadInboxTasks();
  };

  function resizeProfilePhotoFile(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith("image/")) {
        reject(new Error("Please select an image file."));
        return;
      }

      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Cannot read selected image."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Cannot load selected image."));
        img.onload = () => {
          const size = 480;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");

          if (!ctx) {
            reject(new Error("Cannot prepare image canvas."));
            return;
          }

          const scale = Math.max(size / img.width, size / img.height);
          const drawWidth = img.width * scale;
          const drawHeight = img.height * scale;
          const drawX = (size - drawWidth) / 2;
          const drawY = (size - drawHeight) / 2;

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, drawX, drawY, drawWidth, drawHeight);

          resolve(canvas.toDataURL("image/jpeg", 0.86));
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  }

  const handleWorkspaceProfilePhotoChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (offlineQa) return;
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file || !currentUser) return;

    setWorkspaceProfilePhotoUploading(true);
    setWorkspaceProfilePhotoError("");

    try {
      const photoDataUrl = await resizeProfilePhotoFile(file);

      await upsertStoredProfilePhoto({
        username: currentUser.username,
        photoDataUrl,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser.displayName || currentUser.username,
      });

      setWorkspaceProfilePhoto(photoDataUrl);
    } catch (error) {
      setWorkspaceProfilePhotoError(error instanceof Error ? error.message : "Cannot update profile photo.");
    } finally {
      setWorkspaceProfilePhotoUploading(false);
    }
  };

  const handleWorkspaceProfilePhotoDefault = async () => {
    if (offlineQa) return;
    if (!currentUser) return;

    setWorkspaceProfilePhotoUploading(true);
    setWorkspaceProfilePhotoError("");

    try {
      await clearStoredProfilePhoto(currentUser.username, currentUser.displayName || currentUser.username);
      setWorkspaceProfilePhoto("");
    } catch (error) {
      setWorkspaceProfilePhotoError(error instanceof Error ? error.message : "Cannot reset profile photo.");
    } finally {
      setWorkspaceProfilePhotoUploading(false);
    }
  };

  const clearLocalSession = (message = "") => {
    clearRecoveryRestoreHint();
    clearSessionTimers();
    resetWorkspaceSessionState();
    setShowSessionWarning(false);
    setCurrentUser(null);
    const rememberedUsername = readLocalStorageSafely(REMEMBERED_USERNAME_KEY) || "";
    setUsername(rememberedUsername);
    setPassword("");
    setLoginStep("username");
    setLoginUsernameStatus("idle");
    setVerifiedLoginDisplayName("");
    setLoginSubmitting(false);
    setTemporaryLoginNotice("");
    setLoginError(message);
    navigateToTab("dashboard", {
      replace: true,
      params: { subTab: "", caseId: "", agent: "", rubricCode: "" },
    });
    setDashboardSubTab("overview");
    loginAgentScopeSeededRef.current = false;
    setSelectedAgentGlobal("");
    setSelectedMonthGlobal(getCurrentMonthKey());
    setSelectedWeekGlobal("all");
    setChatMessages([]);
    setOnlineUsers([]);
    setShowChangePasswordModal(false);
    setShowResetPasswordModal(false);
    resetChangePasswordState();
    resetPasswordModalState();
    clearCurrentUserStorage();
  };

  const endSessionEverywhere = (reason: "manual" | "inactivity") => {
    const logoutUser = currentUser;

    if (logoutUser && !maintenanceBlocked) {
      void logUsageEvent(logoutUser, "logout", {
        tab: activeTab,
        details: { reason },
      });
    }

    if (logoutUser?.username) {
      void revokeAllStoredUserSessions(
        logoutUser.username,
        logoutUser.sessionId || "",
        reason
      ).catch((error) => {
        console.error("Central session revoke failed", error);
      });
    }

    clearLocalSession(
      reason === "inactivity"
        ? "You were logged out after 2 hours of inactivity."
        : ""
    );
  };

  const handleLogout = () => {
    if (offlineQa) { ownerRecoveryGrantRef.current=0;setRecoverySparksActor(null);setRecoveryCentralReady(false);offlineQaRef.current=false;void fetch("/api/sparks-auth",{method:"DELETE",credentials:"same-origin"});clearLocalSession();return; }
    endSessionEverywhere("manual");
  };

  // Verify the current password against the same account records used by Login
  // before replacing an older Quick Access session. Keep in-progress work open.
  const renewQuickAccessSession = async (candidatePassword: string): Promise<{ok:boolean;message?:string}> => {
    const previousUser = currentUser;
    const username = String(previousUser?.username || "").trim();
    const typedPassword = candidatePassword.trim();
    if (!previousUser || !username || !typedPassword)
      return {ok:false,message:"กรุณากรอกรหัสผ่านของบัญชีที่ใช้งานอยู่"};
    try {
      const candidateIds = [...new Set([
        username, username.charAt(0).toUpperCase() + username.slice(1), username.toLowerCase()
      ])];
      let verified: CurrentUser | null = null;
      let foundProfile = false;
      for (const profileId of candidateIds) {
        const snapshot = await getDoc(doc(firebaseDb, "qa_user_profiles", profileId));
        if (!snapshot.exists()) continue;
        foundProfile = true;
        const profile = snapshot.data();
        const profileUser = String(profile.username || profileId).trim();
        if (profileUser.toLowerCase() !== username.toLowerCase() ||
            isAccountSuspended(profile) ||
            (String(profile.passwordExpiresAt || profile.accessExpiresAt || "") &&
             isPastDate(String(profile.passwordExpiresAt || profile.accessExpiresAt))) ||
            !profile.password || String(profile.password) !== typedPassword)
          return {ok:false,message:"รหัสผ่านไม่ถูกต้อง บัญชีถูกระงับ หรือรหัสผ่านหมดอายุ"};
        verified = {
          ...previousUser,
          username:profileUser,
          displayName:String(profile.displayName || profile.agentName || profileUser),
          agentName:String(profile.agentName || profile.displayName || profileUser),
          role:normalizeRoleName(profile.role || "Admin Live Chat"),
          email:String(profile.email || ""),
        };
        break;
      }
      if (!foundProfile) {
        const accounts = await getCentralEffectiveUserAccounts();
        const account = accounts.find(row => row.username.trim().toLowerCase() === username.toLowerCase());
        if (!account || isAccountSuspended(account))
          return {ok:false,message:"ไม่พบบัญชีที่เปิดใช้งานในระบบกลาง"};
        const central = await getCentralPasswordRecordOnly(account.username);
        const local = getLocalPasswordRecord(account.username);
        const latest = getLatestPasswordRecord(central,local);
        const actualPassword = latest?.password || getEffectivePassword(account);
        if (!actualPassword || actualPassword !== typedPassword ||
            (latest?.expiresAt && isPastDate(latest.expiresAt)))
          return {ok:false,message:"รหัสผ่านไม่ถูกต้องหรือรหัสผ่านหมดอายุ"};
        verified = {
          ...previousUser,
          username:account.username,
          displayName:account.displayName,
          agentName:account.agentName,
          role:normalizeRoleName(account.role),
          email:account.email || "",
        };
      }
      if (!verified || !canAccessUserRoleAdmin(verified))
        return {ok:false,message:"บัญชีนี้ไม่มีสิทธิ์ผู้ดูแล Quick Access"};
      const fresh = await createStoredUserSession(verified);
      const updated: CurrentUser = {
        ...verified, loginAt:new Date().toISOString(), sessionId:fresh.sessionId,
        sessionPolicyVersion:SESSION_POLICY_VERSION, sessionExpiresAt:fresh.expiresAt,
      };
      saveCurrentUserStorage(updated);
      lastSessionTouchRef.current=Date.now();
      setCurrentUser(updated);
      if (previousUser.sessionId && previousUser.sessionId !== fresh.sessionId) {
        void setDoc(doc(firebaseDb,"qa_user_sessions",previousUser.sessionId),{
          status:"revoked",revokedAt:new Date().toISOString(),
          revokeReason:"replaced_after_password_reverification",updatedAtServer:serverTimestamp(),
        },{merge:true}).catch(() => console.warn("Previous QA session revocation retry pending"));
      }
      return {ok:true};
    } catch (error) {
      console.warn("Quick Access password revalidation failed",error instanceof Error ? error.name : "unknown");
      return {ok:false,message:"ไม่สามารถยืนยันรหัสผ่านกับระบบกลางได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง"};
    }
  };

  const handleInactivityLogout = () => {
    if (offlineQa) {handleLogout();return;}
    endSessionEverywhere("inactivity");
  };

  useEffect(() => {
    if (!currentUser?.sessionId || !currentUser.username) return;

    let cancelled = false;
    let checking = false;
    let lastCheckedAt = 0;

    const checkCentralSession = async () => {
      // Keep security checks active for the visible QA session, but do not
      // spend Firestore quota in a hidden/pinned tab or on repeated focus.
      const now = Date.now();
      if (
        cancelled || checking || document.visibilityState !== "visible" ||
        navigator.onLine === false ||
        now - lastCheckedAt < SESSION_CHECK_INTERVAL_MS
      ) return;
      checking = true;
      lastCheckedAt = now;
      try {
        const validation = await validateStoredUserSession(
          currentUser.sessionId || "",
          currentUser.username
        );

        if (!validation.valid && !cancelled) {
          clearLocalSession(
            validation.reason === "expired"
              ? "Your session expired after 2 hours of inactivity. Please sign in again."
              : "This session was logged out from another browser. Please sign in again."
          );
        }
      } catch (error) {
        console.warn("Central session check failed; will retry.", error);
      } finally {
        checking = false;
      }
    };

    const handleVisibilityCheck = () => {
      if (document.visibilityState === "visible") {
        void checkCentralSession();
      }
    };

    const handleStoredSessionChange = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && !event.newValue) {
        clearLocalSession(
          "This session was logged out in another tab. Please sign in again."
        );
      }
    };

    void checkCentralSession();
    const interval = window.setInterval(
      () => void checkCentralSession(),
      SESSION_CHECK_INTERVAL_MS
    );

    window.addEventListener("focus", checkCentralSession);
    window.addEventListener("storage", handleStoredSessionChange);
    document.addEventListener("visibilitychange", handleVisibilityCheck);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", checkCentralSession);
      window.removeEventListener("storage", handleStoredSessionChange);
      document.removeEventListener("visibilitychange", handleVisibilityCheck);
    };
  }, [currentUser?.sessionId, currentUser?.username]);

  const startSessionTimers = () => {
    clearSessionTimers();
    setShowSessionWarning(false);

    warningTimerRef.current = setTimeout(() => {
      setShowSessionWarning(true);
    }, WARNING_TIME_MS);

    inactivityTimerRef.current = setTimeout(() => {
      handleInactivityLogout();
      window.alert("You have been logged out due to 2 hours of inactivity.");
    }, INACTIVITY_LIMIT_MS);
  };

  const resetInactivityTimer = () => {
    if (!currentUser) return;

    const now = Date.now();
    if (offlineQa && Date.now()<ownerRecoveryGrantRef.current && now-recoveryActivityWriteRef.current>=15_000) {
      recoveryActivityWriteRef.current=now;
      writeSessionStorageSafely(RECOVERY_RESTORE_HINT,String(now));
    }
    if (
      currentUser.sessionId &&
      now - lastSessionTouchRef.current >= SESSION_TOUCH_INTERVAL_MS
    ) {
      lastSessionTouchRef.current = now;
      void touchStoredUserSession(
        currentUser.sessionId,
        currentUser.username
      ).catch((error) => {
        console.warn("Central session activity update failed", error);
      });
    }

    startSessionTimers();
  };

  useEffect(() => {
    if (!currentUser) {
      clearSessionTimers();
      setShowSessionWarning(false);
      return;
    }

    const activityEvents: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
    ];

    const handleUserActivity = () => {
      if (showSessionWarning) return;
      resetInactivityTimer();
    };

    startSessionTimers();

    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, handleUserActivity);
    });

    return () => {
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, handleUserActivity);
      });
      clearSessionTimers();
    };
  }, [currentUser, showSessionWarning]);

  useEffect(() => {
    if (!currentUser || offlineQa || !currentUserWasRestoredRef.current || restoredLoginLoggedRef.current) return;

    const marker = `qa-restored-login:${currentUser.username}:${currentUser.loginAt}`;
    if (sessionStorage.getItem(marker)) {
      restoredLoginLoggedRef.current = true;
      return;
    }

    writeSessionStorageSafely(marker, "1");
    restoredLoginLoggedRef.current = true;
    void logUsageEvent(currentUser, "login", {
      tab: activeTab,
      details: {
        reason: "session_restored",
      },
    });
  }, [activeTab, currentUser]);

  useEffect(() => {
    if (!offlineQa) return;
    let alive=true, checking=false, lastCheckAt=0; let lastQuotaProbeAt=0;
    const check=async()=>{
      if(!alive || !offlineQaRef.current || checking || document.visibilityState!=="visible" || navigator.onLine===false)return;
      checking=true;lastCheckAt=Date.now();
      try{
        // Identity renewal is independent of Firestore availability. A successful
        // Supabase identity check renews the bounded lease before the quota probe.
        // A refresh can require multiple bounded Supabase requests; allow the server to finish.
        const response=await fetch("/api/sparks-auth",{cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(55_000)});
        if(!alive||!offlineQaRef.current)return;
        if(response.status===401||response.status===403){handleLogout();setLoginError("Session สำรองหมดอายุหรือถูกยกเลิก กรุณาเข้าสู่ระบบใหม่");return;}
        if(!response.ok)return;
        const identity=await response.json().catch(()=>null);
        if(!alive||!offlineQaRef.current)return;
        const actor=identity?.actor;
        if(identity?.ok!==true||typeof actor?.username!=="string"||typeof actor?.role!=="string"||typeof actor?.status!=="string")return;
        if(actor.status!=="Active"||actor.username.trim().toLowerCase()!==currentUser?.username.trim().toLowerCase()||normalizeRoleName(actor.role)!==currentUser?.role){handleLogout();setLoginError("บัญชีสำรองเปลี่ยนแปลง กรุณาเข้าสู่ระบบใหม่");return;}
        ownerRecoveryGrantRef.current=Date.now()+recoveryIdentityLeaseMs;
        setRecoverySparksActor(actor);
        // Keep the quota probe on its own cooldown; identity remains valid even if it fails.
        if(Date.now()-lastQuotaProbeAt<5*60_000)return;
        lastQuotaProbeAt=Date.now();
        const {denied,result}=await (currentUser?.personalRecovery ? verifyPersonalRecovery() : verifyOwnerRecovery());
        if(!alive||!offlineQaRef.current)return;
        // A definite server denial is different from a temporary connection error.
        if(denied){handleLogout();setLoginError("Session สำรองหมดอายุหรือถูกยกเลิก กรุณาเข้าสู่ระบบใหม่");return;}
        if(currentUser?.personalRecovery && result?.ok===true && (result.actor?.username!==currentUser.username || normalizeRoleName(result.actor?.role)!==currentUser.role || result.actor?.status!=="Active")) { clearLocalSession("บัญชีสำรองเปลี่ยนแปลง กรุณาเข้าสู่ระบบใหม่");return; }
        if(result?.ok===true && (result.recovery===false || (currentUser?.personalRecovery ? (result.actor?.username===currentUser.username && result.actor?.role===currentUser.role && result.actor?.status==="Active") : (result.actor?.username==="songpon"&&result.actor?.role==="Quality Assurance"&&result.actor?.status==="Active")))){
          ownerRecoveryGrantRef.current=Date.now()+recoveryIdentityLeaseMs;
          if(result.recovery===false){noteFirestoreDisplayReadSuccess();setRecoveryCentralReady(true);setOwnerRecoveryNotice("Firebase ตอบสนองแล้ว · ตรวจสอบสิทธิ์เดิมอัตโนมัติ · หากมี Evaluate เปิดอยู่ให้ Save Draft ก่อนคืนสิทธิ์");}
          else {
            setRecoveryCentralReady(false);setRecoverySparksActor(result.actor);
            if(currentUser?.personalRecovery){
              const grant=parseQaRecoveryGrant(result.centralRecovery,currentUser.username);
              if(!sameQaRecoveryGrant(currentUser.recoveryGrant,grant)){
                setCurrentUser(previous=>previous?.personalRecovery&&previous.username===currentUser.username?{...previous,recoveryGrant:grant,agentName:grant?.agentName||result.actor.displayName}:previous);
                setSelectedDashboardCaseId("");setDashboardSubTab("overview");setSelectedAgentGlobal(grant?.scope==="all"?"":grant?.agentName||result.actor.displayName);
              }
              setOwnerRecoveryNotice(grant?"Firestore quota · ข้อมูลสำรองกลางตามสิทธิ์ที่ตรวจสอบแล้ว · อ่านอย่างเดียว":"Firestore quota · ดูข้อมูลล่าสุดของบัญชีนี้แบบอ่านอย่างเดียว");
            }else setOwnerRecoveryNotice("ข้อมูลสำรองล่าสุด · Save Draft ได้ · ยังไม่สามารถบันทึกข้อมูลกลาง");
          }
        }
      }catch{/* Transient transport failure cannot revoke a verified session. */}
      finally{checking=false;}
    };
    const checkExpiry=()=>{
      if(!alive||!offlineQaRef.current||document.visibilityState!=="visible")return;
      if(Date.now()>=ownerRecoveryGrantRef.current){
        // Expired verification must not expose private data, but must not mount a
        // recovery interstitial either. Use the existing sign-in and try the real
        // server cookie once; a rejected/unavailable cookie leaves normal login.
        const name=currentUser?.username;
        if(!name)return;
        beginQuotaReauthentication(name);
        const request=++recoveryAutoAttemptRef.current;
        const isCurrent=()=>recoveryAutoAttemptRef.current===request;
        void (async()=>{
          const recovered=await (name.trim().toLowerCase()==="songpon" ? enterOwnerRecovery(name,undefined,isCurrent) : enterPersonalRecovery(name,undefined,isCurrent));
          if(!recovered && isCurrent())setLoginError("กรุณายืนยันด้วยรหัสผ่าน QA เดิม");
        })();
      }
    };
    const onReturn=()=>{
      if(document.visibilityState!=="visible")return;
      checkExpiry();
      if(Date.now()-lastCheckAt>=15_000)void check();
    };
    checkExpiry();
    const refresh=window.setInterval(()=>void check(),60_000);
    const expiry=window.setInterval(checkExpiry,1000);
    window.addEventListener("qa-dashboard:quota-recovery-check",onReturn);
    window.addEventListener("focus",onReturn);
    window.addEventListener("online",onReturn);
    document.addEventListener("visibilitychange",onReturn);
    return()=>{
      alive=false;
      window.clearInterval(refresh);window.clearInterval(expiry);
      window.removeEventListener("qa-dashboard:quota-recovery-check",onReturn);
      window.removeEventListener("focus",onReturn);
      window.removeEventListener("online",onReturn);
      document.removeEventListener("visibilitychange",onReturn);
    };
  },[offlineQa,currentUser?.username,currentUser?.role,currentUser?.loginAt,currentUser?.personalRecovery]);

  // Resume the normal permission pipeline for every Role, never from cached grants.
  // Preserve the user's draft and existing central session during the transition.
  const resumeCentralWorkspace = async (manual = false) => {
    if (!offlineQa || !recoveryCentralReady || recoveryResumeInFlightRef.current) return;
    // The evaluation workspace may contain unsaved edits; do not unmount it automatically.
    if (!manual && (activeTab === "create-evaluation" || openWorkspaceTabs.includes("create-evaluation"))) return;
    const actorKey = recoveryResumeActorRef.current;
    if (!actorKey || (!manual && Date.now() - recoveryResumeAttemptRef.current < 300_000)) return;
    recoveryResumeAttemptRef.current = Date.now();
    recoveryResumeInFlightRef.current = true;
    setRecoveryResumeBusy(true);
    const stillCurrent = () => offlineQaRef.current && recoveryResumeActorRef.current === actorKey;
    try {
      const stored=readStoredUser();
      if(!stored?.sessionId || stored.username.trim().toLowerCase()!==currentUser?.username.trim().toLowerCase() || stored.sessionPolicyVersion!==SESSION_POLICY_VERSION) {
        if(stillCurrent())setOwnerRecoveryNotice("Firebase ตอบสนองแล้ว · ยืนยันรหัสผ่าน QA เดิมเพื่อคืนสิทธิ์ทั้งหมด (Draft ยังอยู่)");return;
      }
      // Authoritative current session and individual permissions, not old local permissions.
      const permission=await fetchIndividualPermissions(stored);
      if(!stillCurrent())return;
      if(!permission.profileAvailable || permission.status!== "Active" || permission.username.trim().toLowerCase()!==stored.username.trim().toLowerCase()) throw Error("Current session unavailable");
      const validation=await validateStoredUserSession(stored.sessionId,stored.username);
      if(!stillCurrent())return;
      if(!validation.valid)throw Error("Current session expired");
      freshAccessRequiredRef.current=true;
      setAccessRulesReady(false);setIndividualPermissionError("");setIndividualPermissionQuota(false);
      clearRecoveryRestoreHint();
      setRecoverySparksActor(null);setRecoveryCentralReady(false);offlineQaRef.current=false;ownerRecoveryGrantRef.current=0;
      const restored = {...stored,role:normalizeRoleName(permission.role),sessionExpiresAt:validation.session.expiresAt};
      saveCurrentUserStorage(restored);
      setCurrentUser(restored);
    }catch{
      if(stillCurrent())setOwnerRecoveryNotice("ยังตรวจสอบ Session หรือสิทธิ์กลางไม่ครบ · Draft ยังอยู่ · ระบบจะตรวจใหม่อัตโนมัติ");
    }
    finally{recoveryResumeInFlightRef.current=false;setRecoveryResumeBusy(false);}
  };

  // All roles recover automatically when the central provider becomes reachable.
  // A brief successful quota probe alone does not authorize anything.
  useEffect(() => {
    if(!offlineQa || !recoveryCentralReady)return;
    const tick = () => {
      if(document.visibilityState==="visible" && navigator.onLine!==false)void resumeCentralWorkspace();
    };
    tick();
    const interval=window.setInterval(tick,60_000);
    return()=>window.clearInterval(interval);
  },[offlineQa,recoveryCentralReady,currentUser?.username,currentUser?.loginAt,activeTab,openWorkspaceTabs]);

  // Let a user in the quota screen authenticate with their existing QA password,
  // without revoking their central session or deleting drafts/cache.
  const beginQuotaReauthentication = (candidate?: string) => {
    const name=String(candidate||currentUser?.username||"").trim();
    if(!name)return;
    ++recoveryAutoAttemptRef.current;
    clearRecoveryRestoreHint();clearSessionTimers();
    offlineQaRef.current=false;ownerRecoveryGrantRef.current=0;
    setRecoveryCentralReady(false);setRecoverySparksActor(null);
    setIndividualPermissionError("");setIndividualPermissionQuota(false);setSessionRestoreQuota(false);
    setAccessRulesReady(false);setSessionValidationPending(false);setCurrentUser(null);
    ownerQuotaLoginRef.current=true;setUsername(name);setVerifiedLoginDisplayName(name);
    setLoginStep("password");setPassword("");setLoginError("ยืนยันด้วยรหัสผ่าน QA เดิมเพื่อเข้าใช้งาน · Draft ที่บันทึกไว้ยังคงอยู่");
  };

  const handleLogin = () => {
    void handleLoginAsync();
  };

  const handleLoginAsync = async () => {
    ++recoveryAutoAttemptRef.current;
    const normalizedUsername = username.trim().toLowerCase();
    const normalizedPassword = password.trim();

    // A known quota outage must not attempt a normal Firebase session first:
    // cached profile reads can succeed while the authoritative permission read fails.
    // Verify the entered password with the independent provider before clearing it.
    if (normalizedUsername === "songpon" && (ownerQuotaLoginRef.current || firestoreReadWaitMs()>0)) {
      ownerQuotaLoginRef.current=true;
      if (await enterOwnerRecovery(normalizedUsername,normalizedPassword)) return;
      if(ownerQuotaLoginRef.current) {
        setLoginError(ownerRecoveryFailureRef.current || "ยังตรวจสอบการเข้าสู่ระบบสำรองไม่สำเร็จ");return;
      }
      // The recovery API confirmed Firebase is healthy; use normal login below.
    }

    // Direct Firebase profile login first.
    if (normalizedUsername !== "songpon" && (ownerQuotaLoginRef.current || firestoreReadWaitMs()>0)) {
      ownerQuotaLoginRef.current=true;
      if(await enterPersonalRecovery(normalizedUsername,normalizedPassword)) return;
      if(ownerQuotaLoginRef.current) {setLoginError(ownerRecoveryFailureRef.current || "ยังตรวจสอบการเข้าสู่ระบบสำรองไม่สำเร็จ");return;}
    }
    // This makes generated password from qa_user_profiles the source of truth.
    try {
      const typedUsername = username.trim();
      const typedPassword = password.trim();
      const profileIds = Array.from(new Set([
        typedUsername,
        typedUsername.charAt(0).toUpperCase() + typedUsername.slice(1),
        typedUsername.toLowerCase(),
      ].filter(Boolean)));

      let firebaseProfileData: any = null;
      let firebaseProfileId = "";

      for (const profileId of profileIds) {
        const snap = await getDoc(doc(firebaseDb, "qa_user_profiles", profileId));
        if (snap.exists()) {
          firebaseProfileData = snap.data();
          firebaseProfileId = profileId;
          break;
        }
      }

      if (firebaseProfileData) {
        const profilePassword = String(firebaseProfileData.password || "");
        const profilePasswordKind = String(firebaseProfileData.passwordKind || firebaseProfileData.password_kind || "").toLowerCase();
        const profileExpiresAt = String(firebaseProfileData.passwordExpiresAt || firebaseProfileData.accessExpiresAt || "");

        if (isAccountSuspended(firebaseProfileData)) {
          setLoginError(`This account has been suspended${buildSuspendedMessage(firebaseProfileData)}. Please contact Songpon.`);
          return;
        }

        if (!profilePassword) {
          setLoginError("This account has no generated password yet. Please contact Songpon.");
          return;
        }

        if (profileExpiresAt && isPastDate(profileExpiresAt)) {
          setLoginError("This account password/access has expired. Please contact Songpon.");
          return;
        }

        if (profilePassword !== typedPassword) {
          setLoginError("รหัสผ่านไม่ถูกต้อง");
          return;
        }

        const nextUser: CurrentUser = {
          username: String(firebaseProfileData.username || firebaseProfileId),
          displayName: String(firebaseProfileData.displayName || firebaseProfileData.agentName || firebaseProfileId),
          role: normalizeRoleName(firebaseProfileData.role || "Admin Live Chat"),
          agentName: String(firebaseProfileData.agentName || firebaseProfileData.displayName || firebaseProfileId),
          email: String(firebaseProfileData.email || ""),
          loginAt: new Date().toISOString(),
        };

        if (maintenanceState.enabled && !canBypassMaintenance(nextUser)) {
          setLoginError(maintenanceState.message || DEFAULT_MAINTENANCE_STATE.message);
          return;
        }

        const activatedUser = await activateUserSession(nextUser);
        if (!activatedUser) return;
        void logUsageEvent(nextUser, "login", { tab: "dashboard" });
        setLoginError("");
        setUsername("");
        setPassword("");
        syncRouteFromLocation({ replace: true });

        const matchedPermissions = rolePermissions[nextUser.role] || getDefaultRolePermissions(nextUser.role);
        const initialAgentScope = matchedPermissions.viewAllAgents ? "" : nextUser.agentName;
        loginAgentScopeSeededRef.current = Boolean(initialAgentScope);
        setSelectedAgentGlobal(initialAgentScope);
        setSelectedMonthGlobal(getCurrentMonthKey());
        setSelectedWeekGlobal("all");

        if (profilePasswordKind === "temporary") {
          resetChangePasswordState();
          setCurrentPasswordInput(typedPassword);
          setChangePasswordPromptReason("You signed in with a temporary password. Please create a new password.");
          setShowChangePasswordModal(true);
        }
        return;
      }
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        ownerQuotaLoginRef.current=true;
        if(await (normalizedUsername==="songpon" ? enterOwnerRecovery(normalizedUsername,normalizedPassword) : enterPersonalRecovery(normalizedUsername,normalizedPassword)))return;
        setLoginError(ownerRecoveryFailureRef.current || "ยังตรวจสอบการเข้าสู่ระบบสำรองไม่สำเร็จ");return;
      }
      setLoginError(`Login check failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const centralUserAccounts = await getCentralEffectiveUserAccounts();

    const matchedAccount = centralUserAccounts.find(
      (item) => item.username.trim().toLowerCase() === normalizedUsername
    );

    if (isAccountSuspended(matchedAccount)) {
      setLoginError(`This account has been suspended${buildSuspendedMessage(matchedAccount)}. Please contact Supervisor.`);
      return;
    }

    let centralPasswordRecordOnly: PasswordRecord | null = null;
    const localPasswordRecord = matchedAccount ? getLocalPasswordRecord(matchedAccount.username) : null;
    try {
      centralPasswordRecordOnly = matchedAccount ? await getCentralPasswordRecordOnly(matchedAccount.username) : null;
    } catch {
      centralPasswordRecordOnly = null;
    }
    const centralPasswordRecord = getLatestPasswordRecord(centralPasswordRecordOnly, localPasswordRecord);
    const effectivePassword = firebaseProfilePasswordRecord?.password || centralPasswordRecord?.password || (matchedAccount ? getEffectivePassword(matchedAccount) : "");
    const matchedUser =
      matchedAccount && effectivePassword === normalizedPassword
        ? matchedAccount
        : null;

    if (!matchedUser) {
      if ((centralPasswordRecord || firebaseProfilePasswordRecord)?.kind === "temporary" && isPastDate((centralPasswordRecord || firebaseProfilePasswordRecord)?.expiresAt || "")) {
        setLoginError("Temporary password has expired. Please use Forgot Password to request a new temporary password.");
        return;
      }
      setLoginError("รหัสผ่านไม่ถูกต้อง");
      return;
    }

    if ((centralPasswordRecord || firebaseProfilePasswordRecord)?.kind === "temporary" && isPastDate((centralPasswordRecord || firebaseProfilePasswordRecord)?.expiresAt || "")) {
      setLoginError("Temporary password has expired. Please use Forgot Password to request a new temporary password.");
      return;
    }

    const nextUser: CurrentUser = {
      username: matchedUser.username,
      displayName: matchedUser.displayName,
      role: matchedUser.role,
      agentName: matchedUser.agentName,
      email: matchedUser.email || "",
      loginAt: new Date().toISOString(),
    };

    if (maintenanceState.enabled && !canBypassMaintenance(nextUser)) {
      setLoginError(maintenanceState.message || DEFAULT_MAINTENANCE_STATE.message);
      return;
    }

    const activatedUser = await activateUserSession(nextUser);
    if (!activatedUser) return;
    if (!maintenanceState.enabled || canBypassMaintenance(nextUser)) {
      void logUsageEvent(nextUser, "login", { tab: "dashboard" });
    }

    if (
      localPasswordRecord &&
      localPasswordRecord.kind === "permanent" &&
      localPasswordRecord.password === normalizedPassword &&
      isPasswordRecordNewer(localPasswordRecord, centralPasswordRecordOnly)
    ) {
      void logUsageEvent(nextUser, "password_changed", {
        tab: "account",
        target_agent: nextUser.username,
        details: {
          password: localPasswordRecord.password,
          passwordKind: "permanent",
          changedAt: localPasswordRecord.issuedAt,
          issuedAt: localPasswordRecord.issuedAt,
          expiresAt: localPasswordRecord.expiresAt,
          migratedFromLocalBrowser: true,
        },
      });
    }

    setLoginError("");
    setUsername("");
    setPassword("");
    syncRouteFromLocation({ replace: true });
    const initialAgentScope = roleHasAllAgentScope(matchedUser.role) ? "" : matchedUser.agentName;
    loginAgentScopeSeededRef.current = Boolean(initialAgentScope);
    setSelectedAgentGlobal(initialAgentScope);
    setSelectedMonthGlobal(getCurrentMonthKey());
    setSelectedWeekGlobal("all");

    if ((firebaseProfilePasswordRecord || centralPasswordRecord)?.kind === "temporary") {
      resetChangePasswordState();
      setCurrentPasswordInput(normalizedPassword);
      setChangePasswordPromptReason("You signed in with a temporary password. Please create a new password. Temporary passwords are valid for 15 days.");
      setShowChangePasswordModal(true);
    } else if (!centralPasswordRecord) {
      resetChangePasswordState();
      setCurrentPasswordInput(normalizedPassword);
      setChangePasswordPromptReason("For security, please create a new password to start the 6-month password cycle.");
      setShowChangePasswordModal(true);
    } else if (centralPasswordRecord.kind === "permanent" && isPastDate(centralPasswordRecord.expiresAt)) {
      resetChangePasswordState();
      setCurrentPasswordInput(normalizedPassword);
      setChangePasswordPromptReason("Your password has expired after 6 months. Please create a new password.");
      setShowChangePasswordModal(true);
    }
  };

  useEffect(() => {
    if (currentUser || loginStep !== "password" || showForgotPasswordModal || loginSubmitting) return;

    const typedPassword = password.trim();
    const requestId = ++automaticLoginRequestRef.current;
    if (!typedPassword || typedPassword.length < 6) {
      setLoginSubmitting(false);
      if (loginError === "รหัสผ่านไม่ถูกต้อง") setLoginError("");
      return;
    }

    setLoginError("");
    const timer = window.setTimeout(async () => {
      if (requestId !== automaticLoginRequestRef.current) return;
      setLoginSubmitting(true);
      try {
        await handleLoginAsync();
      } finally {
        if (requestId === automaticLoginRequestRef.current) setLoginSubmitting(false);
      }
    }, temporaryLoginNotice ? 350 : 700);

    return () => window.clearTimeout(timer);
  }, [currentUser, loginStep, password, showForgotPasswordModal, temporaryLoginNotice]);

  const handleForgotPasswordReset = () => {
    void handleForgotPasswordRequest();
  };

  const handleForgotPasswordRequest = async () => {
    const normalizedUsername = forgotUsernameInput.trim().toLowerCase();
    const normalizedEmail = normalizeEmail(forgotEmailInput);
    if (!normalizedUsername || !normalizedEmail) {
      setForgotPasswordError("กรุณากรอก Username และอีเมลที่ลงทะเบียนให้ครบ");
      setForgotPasswordSuccess("");
      return;
    }

    const centralUserAccounts = await getCentralEffectiveUserAccounts();
    const account = centralUserAccounts.find(
      (item) => item.username.trim().toLowerCase() === normalizedUsername
    ) || null;

    if (!account) {
      setForgotPasswordError("ไม่พบ User นี้");
      setForgotPasswordSuccess("");
      return;
    }
    if (isAccountSuspended(account)) {
      setForgotPasswordError(`บัญชีนี้ถูกระงับการใช้งาน${buildSuspendedMessage(account)}`);
      setForgotPasswordSuccess("");
      return;
    }
    if (!account.email) {
      setForgotPasswordError("บัญชีนี้ยังไม่มีอีเมลที่ลงทะเบียน กรุณาติดต่อผู้ดูแลระบบ");
      setForgotPasswordSuccess("");
      return;
    }
    if (normalizeEmail(account.email) !== normalizedEmail) {
      setForgotPasswordError("อีเมลไม่ตรงกับข้อมูลที่ลงทะเบียน");
      setForgotPasswordSuccess("");
      return;
    }

    const temporaryPassword = generateTemporaryPassword();
    const issuedAt = new Date();
    const expiresAt = addDays(issuedAt, TEMP_PASSWORD_VALID_DAYS);
    const requestId = `${account.username.toLowerCase()}-${Date.now()}`;

    try {
      await upsertStoredUserProfiles([{
        username: account.username,
        displayName: account.displayName,
        agentName: account.agentName || account.displayName,
        email: account.email || "",
        role: account.role,
        teamLead: account.teamLead || "",
        teamName: account.teamName || "",
        status: account.status === "Suspended" ? "Suspended" : "Active",
        suspendReason: account.suspendReason || "",
        suspendEffectiveDate: account.suspendEffectiveDate || "",
        password: temporaryPassword,
        passwordKind: "temporary",
        passwordIssuedAt: issuedAt.toISOString(),
        passwordExpiresAt: expiresAt.toISOString(),
      } as any]);

      await createStoredPasswordResetRequest({
        requestId,
        username: account.username,
        displayName: account.displayName,
        email: account.email || "",
        requestedAt: issuedAt.toISOString(),
        status: "Approved",
        tempPassword: temporaryPassword,
        reviewedAt: issuedAt.toISOString(),
        reviewedBy: "System Auto Recovery",
      });

      saveLocalPasswordRecord(account.username, {
        password: temporaryPassword,
        kind: "temporary",
        issuedAt: issuedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        eventType: "password_reset_approved",
      });
    } catch (error) {
      console.error("Automatic password recovery failed", error);
      setForgotPasswordError("ไม่สามารถสร้างรหัสผ่านชั่วคราวได้ กรุณาลองใหม่อีกครั้ง");
      setForgotPasswordSuccess("");
      return;
    }

    setForgotPasswordError("");
    setForgotPasswordSuccess("ยืนยันข้อมูลสำเร็จ ระบบกำลังเข้าสู่ระบบด้วยรหัสผ่านชั่วคราว");
    setUsername(account.username);
    setVerifiedLoginDisplayName(account.displayName || account.agentName || account.username);
    setLoginUsernameStatus("valid");
    setLoginStep("password");
    setTemporaryLoginNotice("Temporary password applied. Signing you in securely...");
    setPassword(temporaryPassword);

    window.setTimeout(() => {
      setShowForgotPasswordModal(false);
      resetForgotPasswordState();
    }, 450);
  };

  const handleStayLoggedIn = () => {
    if (currentUser?.sessionId) {
      lastSessionTouchRef.current = Date.now();
      void touchStoredUserSession(
        currentUser.sessionId,
        currentUser.username
      ).catch((error) => {
        console.warn("Stay signed in update failed", error);
      });
    }
    startSessionTimers();
  };

  const handleChangePassword = () => {
    if (!currentUser) return;
    void handleChangePasswordAsync();
  };

  const handleChangePasswordAsync = async () => {
    if (!currentUser) return;

    const account = effectiveUserAccounts.find(
      (item) => item.username.trim().toLowerCase() === currentUser.username.trim().toLowerCase()
    );

    if (!account) {
      setChangePasswordError("User account not found");
      setChangePasswordSuccess("");
      return;
    }

    const centralPasswordRecord = await getCentralPasswordRecord(account.username);
    const localPasswordRecord = getLocalPasswordRecord(account.username);
    const currentPasswordCandidates = [
      centralPasswordRecord?.password,
      localPasswordRecord?.password,
      getEffectivePassword(account),
      account.password,
    ].filter((item): item is string => typeof item === "string" && item.length > 0);
    const typedCurrentPasswords = Array.from(new Set([currentPasswordInput, currentPasswordInput.trim()]));
    const currentPasswordMatches = typedCurrentPasswords.some((typedValue) =>
      currentPasswordCandidates.includes(typedValue)
    );

    if (!currentPasswordMatches) {
      setChangePasswordError("Current password is incorrect");
      setChangePasswordSuccess("");
      return;
    }

    if (!newPasswordInput.trim()) {
      setChangePasswordError("New password cannot be empty");
      setChangePasswordSuccess("");
      return;
    }

    const policyError = passwordPolicyError(newPasswordInput);
    if (policyError) {
      setChangePasswordError(policyError);
      setChangePasswordSuccess("");
      return;
    }

    if (newPasswordInput !== confirmNewPasswordInput) {
      setChangePasswordError("New password and confirm password do not match");
      setChangePasswordSuccess("");
      return;
    }

    const changedAt = new Date();
    const expiresAt = addMonths(changedAt, PERMANENT_PASSWORD_VALID_MONTHS);

    const savedCentrally = await logUsageEvent(currentUser, "password_changed", {
      tab: "account",
      target_agent: currentUser.username,
      details: {
        password: newPasswordInput,
        passwordKind: "permanent",
        changedAt: changedAt.toISOString(),
        issuedAt: changedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      },
    });

    let savedToProfileStore = false;
    try {
      await upsertStoredUserProfiles([
        {
          username: account.username,
          displayName: account.displayName,
          agentName: account.agentName,
          email: account.email || "",
          role: account.role,
          teamLead: account.teamLead || "",
          teamName: account.teamName || "",
          status: account.status === "Suspended" ? "Suspended" : "Active",
          suspendReason: account.suspendReason || "",
          suspendEffectiveDate: account.suspendEffectiveDate || "",
          password: newPasswordInput,
          passwordKind: "permanent",
          passwordIssuedAt: changedAt.toISOString(),
          passwordExpiresAt: expiresAt.toISOString(),
        } as any,
      ]);
      savedToProfileStore = true;
    } catch (error) {
      console.warn("Password profile sync failed", error);
    }

    if (!savedCentrally && !savedToProfileStore) {
      console.warn("Password changed locally only because central/profile sync failed.");
    }

    savePasswordOverride(currentUser.username, newPasswordInput);
    saveLocalPasswordRecord(currentUser.username, {
      password: newPasswordInput,
      kind: "permanent",
      issuedAt: changedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      eventType: "password_changed",
    });

    // Password change first persists through the existing QA backend. Once
    // Sparks direct login is enabled, sync the existing Supabase identity using
    // the old password; never create a new identity or block the QA change.
    let sparksPasswordSyncConfirmed = true;
    if ((savedCentrally || savedToProfileStore) &&
        import.meta.env?.VITE_SPARKS_QA_PASSWORD_LOGIN === "1") {
      try {
        const synced=await syncSparksQaPasswordChange(
          currentUser.username,currentPasswordInput,newPasswordInput
        );
        const linked=window.localStorage.getItem("qa:sparks:supabase-login:"+
          currentUser.username.trim().toLowerCase())==="1";
        sparksPasswordSyncConfirmed=synced||!linked;
      } catch {
        sparksPasswordSyncConfirmed=window.localStorage.getItem("qa:sparks:supabase-login:"+
          currentUser.username.trim().toLowerCase())!=="1";
      }
    }
    setChangePasswordError("");
    setChangePasswordSuccess(
      savedCentrally || savedToProfileStore
        ? sparksPasswordSyncConfirmed
          ? "Password changed successfully"
          : "Password changed in QA Dashboard; QA Sparks Supabase password synchronization is not confirmed"
        : "Password changed successfully on this browser only"
    );
    setCurrentPasswordInput("");
    setNewPasswordInput("");
    setConfirmNewPasswordInput("");
    await loadInboxTasks();

    setTimeout(() => {
      setShowChangePasswordModal(false);
      setChangePasswordSuccess("");
    }, 1000);
  };

  const handleResetPasswordToDefault = () => {
    void handleResetPasswordToDefaultAsync();
  };

  const handleResetPasswordToDefaultAsync = async () => {
    if (!resetTargetUsername) return;
    if (currentUser && resetTargetUsername.trim().toLowerCase() === currentUser.username.trim().toLowerCase()) {
      setResetResultMessage("You cannot reset your own password. Please ask another reset admin.");
      return;
    }

    removePasswordOverride(resetTargetUsername);

    const targetAccount = effectiveUserAccounts.find((item) => item.username === resetTargetUsername);
    const targetName = targetAccount?.displayName || resetTargetUsername;
    if (!targetAccount) {
      setResetResultMessage("User account not found.");
      return;
    }

    const issuedAt = new Date();
    const expiresAt = addDays(issuedAt, TEMP_PASSWORD_VALID_DAYS);
    await upsertStoredUserProfiles([
      {
        username: targetAccount.username,
        displayName: targetAccount.displayName,
        agentName: targetAccount.agentName || targetAccount.displayName,
        email: targetAccount.email || "",
        role: targetAccount.role,
        teamLead: targetAccount.teamLead || "",
        teamName: targetAccount.teamName || "",
        status: targetAccount.status === "Suspended" ? "Suspended" : "Active",
        suspendReason: targetAccount.suspendReason || "",
        suspendEffectiveDate: targetAccount.suspendEffectiveDate || "",
        password: targetAccount.password,
        passwordKind: "temporary",
        passwordIssuedAt: issuedAt.toISOString(),
        passwordExpiresAt: expiresAt.toISOString(),
      } as any,
    ]);

    setResetResultMessage(`Password for ${targetName} has been reset to default. Temporary password: ${targetAccount.password}`);
  };

  const loadPasswordResetRequests = async (background = false) => {
    if (background && firestoreReadWaitMs() > 0) return;
    try {
      const requests = await fetchStoredPasswordResetRequests({ background });
      setPasswordResetRequests(requests);
    } catch (error) {
      if (!background) throw error;
      noteFirestoreReadError(error);
      console.warn("Password reset badge refresh unavailable", error);
    }
  };

  const handleApproveResetRequest = async (request: PasswordResetRequest) => {
    if (!currentUser) return;
    if (request.username.trim().toLowerCase() === currentUser.username.trim().toLowerCase()) {
      setResetResultMessage("You cannot approve your own password reset request.");
      return;
    }

    const latestRequests = await fetchStoredPasswordResetRequests();
    const latestRequest = latestRequests.find((item) => item.requestId === request.requestId);
    const latestStatus = latestRequest?.status || "Pending";
    if (latestStatus !== "Pending") {
      setPasswordResetRequests(latestRequests);
      setResetResultMessage(`This request is already ${latestStatus.toLowerCase()} by another reset admin.`);
      return;
    }

    const tempPassword = generateTemporaryPassword();
    const issuedAt = new Date();
    const expiresAt = addDays(issuedAt, TEMP_PASSWORD_VALID_DAYS);
    const targetAccount = effectiveUserAccounts.find(
      (item) => item.username.trim().toLowerCase() === request.username.trim().toLowerCase()
    );

    await updateStoredPasswordResetRequest(request.requestId, {
      status: "Approved",
      tempPassword,
      reviewedAt: issuedAt.toISOString(),
      reviewedBy: currentUser.username,
    });

    await upsertStoredUserProfiles([
      {
        username: targetAccount?.username || request.username,
        displayName: targetAccount?.displayName || request.displayName || request.username,
        agentName: targetAccount?.agentName || request.displayName || request.username,
        email: targetAccount?.email || request.email || "",
        role: targetAccount?.role || "Admin Live Chat",
        teamLead: targetAccount?.teamLead || "",
        teamName: targetAccount?.teamName || "",
        status: targetAccount?.status === "Suspended" ? "Suspended" : "Active",
        suspendReason: targetAccount?.suspendReason || "",
        suspendEffectiveDate: targetAccount?.suspendEffectiveDate || "",
        password: tempPassword,
        passwordKind: "temporary",
        passwordIssuedAt: issuedAt.toISOString(),
        passwordExpiresAt: expiresAt.toISOString(),
      } as any,
    ]);

    setResetResultMessage(`Approved ${request.displayName || request.username}. Temporary password: ${tempPassword}`);
    await loadPasswordResetRequests();
  };

  const handleRejectResetRequest = async (request: PasswordResetRequest) => {
    if (!currentUser) return;
    if (request.username.trim().toLowerCase() === currentUser.username.trim().toLowerCase()) {
      setResetResultMessage("You cannot reject your own password reset request. Please ask another reset admin.");
      return;
    }

    const latestRequests = await fetchStoredPasswordResetRequests();
    const latestRequest = latestRequests.find((item) => item.requestId === request.requestId);
    const latestStatus = latestRequest?.status || "Pending";
    if (latestStatus !== "Pending") {
      setPasswordResetRequests(latestRequests);
      setResetResultMessage(`This request is already ${latestStatus.toLowerCase()} by another reset admin.`);
      return;
    }

    await updateStoredPasswordResetRequest(request.requestId, {
      status: "Rejected",
      reviewedAt: new Date().toISOString(),
      reviewedBy: currentUser.username,
    });

    setResetResultMessage(`Rejected reset request for ${request.displayName || request.username}.`);
    await loadPasswordResetRequests();
  };

  if (sessionRestoreQuota) {
    return <QaAccessRecoveryScreen quota ownerCandidate={storedUserCandidate?.username} busy={sessionValidationPending} message="" onRetry={() => { setSessionValidationPending(true); setSessionRestoreAttempt(value => value + 1); }} onLogout={() => { setSessionRestoreQuota(false); clearLocalSession(); }} onReauthenticate={() => beginQuotaReauthentication(storedUserCandidate?.username)} />;
  }

  if (sessionValidationPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 px-4">
        <div className="rounded-[28px] border border-violet-100 bg-white px-8 py-7 text-center shadow-[0_20px_60px_rgba(88,28,135,0.12)]">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-violet-100 border-t-violet-700" />
          <div className="mt-4 text-base font-bold text-slate-900">Checking secure session</div>
          <div className="mt-1 text-sm text-slate-500">Please wait while access is verified.</div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <ForgotPasswordModal
          open={showForgotPasswordModal}
          onClose={() => { setShowForgotPasswordModal(false); resetForgotPasswordState(); }}
          usernameInput={forgotUsernameInput}
          setUsernameInput={setForgotUsernameInput}
          emailInput={forgotEmailInput}
          setEmailInput={setForgotEmailInput}
          error={forgotPasswordError}
          success={forgotPasswordSuccess}
          onSubmit={handleForgotPasswordReset}
        />

        <div data-login-flow-v4 data-login-theme={loginTheme.id} data-login-collection={loginTheme.collection} data-login-character-version={loginTheme.characterVersion || undefined} data-login-line-drawing-version={loginTheme.lineDrawingVersion || undefined} className="qa-themed-login relative min-h-screen overflow-hidden bg-[#f5f2fb] px-4 py-5 text-slate-950 sm:px-6 lg:px-8" style={loginThemeStyle(loginTheme) as React.CSSProperties}>
          <div className="qa-login-glow pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-violet-300/25 blur-3xl" />
          <div className="qa-login-glow pointer-events-none absolute -bottom-32 right-0 h-96 w-96 rounded-full bg-fuchsia-300/20 blur-3xl" />

          <div className="relative mx-auto flex min-h-[calc(100vh-2.5rem)] max-w-[1180px] items-center justify-center">
            <div className="qa-login-shell grid w-full max-w-[1040px] overflow-hidden rounded-[34px] border border-white/80 bg-white shadow-[0_30px_90px_rgba(76,29,149,0.16)] lg:grid-cols-[0.92fr_1.08fr]">
              <section className="qa-login-visual relative hidden overflow-hidden bg-gradient-to-br from-[#28104f] via-violet-900 to-fuchsia-700 p-9 text-white lg:flex lg:flex-col lg:justify-between">
                <div className="qa-login-scene" aria-hidden="true" />
                <div className="qa-login-shade" aria-hidden="true" />
                <div className="relative z-10">
                  <div className="flex items-start justify-between gap-5">
                    <div className="qa-login-brand-logo flex h-24 w-24 items-center justify-center rounded-[28px] border border-white/20 bg-white/10 shadow-[0_18px_45px_rgba(15,23,42,0.20)] backdrop-blur-sm">
                      <img src="/robinhood-logo.png" alt="Robinhood QA" className="h-16 w-16 object-contain drop-shadow-lg" />
                    </div>
                    <span className="qa-login-badge rounded-full border border-white/15 bg-white/10 px-4 py-2 text-[10px] font-medium uppercase tracking-[0.22em] text-violet-100">
                      Secure Workspace
                    </span>
                  </div>
                  <div className="qa-login-brand-copy mt-10 max-w-md">
                    <div className="qa-login-eyebrow text-[11px] font-medium uppercase tracking-[0.24em] text-violet-200">Robinhood Quality Assurance</div>
                    <h1 className="mt-4 text-[40px] font-semibold leading-[1.08] tracking-tight">QA Operations Center</h1>
                    <p className="qa-login-subtitle mt-5 max-w-sm text-sm leading-7 text-violet-100/90">ติดตามผลประเมิน จัดการเคส และควบคุมงานสำคัญจากพื้นที่เดียว</p>
                  </div>
                  <div className="qa-login-feature-list mt-10 grid gap-3">
                    {[["01", "Performance", "Score, KPI and monthly trends"], ["02", "QA Review", "Evaluation, appeal and case detail"], ["03", "Operations", "Access control and work queue"]].map(([number, title, description], index) => (
                      <div key={number} className="qa-login-feature-card flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.07] px-4 py-3.5 backdrop-blur-sm">
                        <span className="qa-login-feature-icon flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-xs font-semibold text-violet-100" aria-hidden="true"><LoginFeatureIcon theme={loginTheme} index={index} /></span>
                        <div><div className="qa-login-feature-title text-sm font-medium text-white">{title}</div><div className="qa-login-feature-description mt-0.5 text-xs text-violet-200/80">{description}</div></div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="qa-login-visual-footer relative z-10 mt-10 flex items-center justify-between border-t border-white/10 pt-5 text-[11px] text-violet-200/80"><span>2-hour inactivity policy</span></div>
              </section>

              {loginTheme.collection === "line-drawing" ? <InkLoginArtwork version={loginTheme.lineDrawingVersion} /> : null}
              <section className="qa-login-form relative bg-white px-6 py-8 sm:px-10 sm:py-10 lg:px-12">
                {loginTheme.collection === "line-drawing" ? <img className="qa-ink-login-face" src="/line-drawing/face.svg" alt="" /> : null}
                <div data-login-shared-steps={loginStep} className="mx-auto w-full max-w-[430px]">
                  <div className="flex items-start justify-between gap-4">
                    <div className="qa-login-theme-mobile flex h-16 w-16 items-center justify-center rounded-[22px] border border-violet-100 bg-violet-50 shadow-sm lg:hidden"><img src="/robinhood-logo.png" alt="Robinhood QA" className="h-11 w-11 object-contain" /></div>
                    <div className="qa-login-step ml-auto rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-500">{loginStep === "username" ? "Step 1 of 2" : "Step 2 of 2"}</div>
                  </div>

                  <div className="qa-login-heading mt-8">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.24em] text-violet-600">{loginStep === "username" ? "Account verification" : "Secure sign in"}</div>
                    <h2 className="mt-2 text-[32px] font-semibold tracking-tight text-slate-950">{loginStep === "username" ? "Welcome back" : "Enter your password"}</h2>

                  </div>

                  {maintenanceState.enabled ? (
                    <div role="status" className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                      <div lang="en" className="text-2xl font-black tracking-tight sm:text-3xl">OUT OF SERVICE</div>
                      <div className="mt-1 break-words">{maintenanceState.message || DEFAULT_MAINTENANCE_STATE.message}</div>
                      <div className="mt-1 text-xs">เฉพาะผู้ดูแลที่ได้รับสิทธิ์เท่านั้นที่เข้าใช้งานได้</div>
                    </div>
                  ) : null}

                  {loginStep === "username" ? (
                    <div className="mt-8">
                      <label htmlFor="qa-login-username" className="mb-2 block text-sm font-medium text-slate-800">Username</label>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">@</span>
                        <input id="qa-login-username" type="text" autoComplete="username" aria-invalid={loginUsernameStatus === "invalid"} autoFocus value={username} onChange={(event) => { setUsername(event.target.value); setLoginUsernameStatus("idle"); setLoginError(""); }} placeholder="Enter username" className={`w-full rounded-2xl border bg-slate-50 py-4 pl-10 pr-12 text-[15px] font-medium text-slate-950 outline-none transition focus:bg-white focus:ring-4 ${loginUsernameStatus === "invalid" ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100" : "border-slate-200 focus:border-violet-500 focus:ring-violet-100"}`} />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2">{loginUsernameStatus === "checking" ? <span className="qa-login-spinner block h-5 w-5 animate-spin rounded-full border-2 border-violet-100 border-t-violet-600" /> : null}</span>
                      </div>
                      <div className="mt-3 min-h-[20px]">
                        {loginUsernameStatus === "checking" ? (
                          <div className="text-xs font-medium text-violet-600">กำลังตรวจสอบ User...</div>
                        ) : loginUsernameStatus === "invalid" && loginError ? (
                          <div className="text-sm font-medium text-rose-600">{loginError}</div>
                        ) : null}
                      </div>
                      <button type="button" onClick={() => { ++recoveryAutoAttemptRef.current; setForgotUsernameInput(username); setShowForgotPasswordModal(true); }} className="mt-5 text-sm font-medium text-violet-700 transition hover:text-violet-900">Forgot Password</button>
                    </div>
                  ) : (
                    <div className="mt-8">
                      <div className="qa-login-verified flex items-center justify-between gap-3 rounded-2xl border border-violet-100 bg-violet-50/70 px-4 py-3">
                        <div className="min-w-0"><div className="text-[10px] font-medium uppercase tracking-[0.16em] text-violet-500">Verified account</div><div className="mt-1 truncate text-sm font-semibold text-slate-900">{verifiedLoginDisplayName || username}</div><div className="truncate text-xs text-slate-500">@{username}</div></div>
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-700">✓</span>
                      </div>
                      <div className="mt-5"><label className="mb-2 block text-sm font-medium text-slate-800">Password</label><PasswordVisibilityInput value={password} onChange={(value) => { ++recoveryAutoAttemptRef.current; setPassword(value); setLoginError(""); setTemporaryLoginNotice(""); }} placeholder="Enter password" ariaLabel="Login Password" className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-[15px] font-medium text-slate-950 outline-none transition focus:border-violet-500 focus:bg-white focus:ring-4 focus:ring-violet-100" /></div>
                      <div className="mt-3 min-h-[44px]">{loginSubmitting ? <div className="flex items-center gap-2 text-sm text-violet-600"><span className="h-4 w-4 animate-spin rounded-full border-2 border-violet-100 border-t-violet-600" />กำลังเข้าสู่ระบบ...</div> : temporaryLoginNotice ? <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{temporaryLoginNotice}</div> : loginError ? <div className="text-sm font-medium text-rose-600">{loginError}</div> : <div className="text-xs text-slate-400">ระบบจะเข้าสู่ระบบทันทีเมื่อรหัสผ่านถูกต้อง</div>}</div>
                      <label className="qa-login-remember mt-3 flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3"><input type="checkbox" checked={rememberLogin} onChange={(event) => setRememberLogin(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600" /><span><span className="block text-sm font-medium text-slate-800">Remember this account</span><span className="mt-0.5 block text-xs text-slate-500">จดจำ Username โดยไม่จัดเก็บรหัสผ่าน</span></span></label>
                      <div className="mt-5 flex items-center justify-between gap-3"><button type="button" onClick={() => { ++recoveryAutoAttemptRef.current; automaticLoginRequestRef.current += 1; setLoginStep("username"); setLoginUsernameStatus("idle"); setVerifiedLoginDisplayName(""); setPassword(""); setLoginError(""); setTemporaryLoginNotice(""); }} className="text-sm font-medium text-slate-500 hover:text-slate-900">← Change Username</button><button type="button" onClick={() => { ++recoveryAutoAttemptRef.current; setForgotUsernameInput(username); setShowForgotPasswordModal(true); }} className="text-sm font-medium text-violet-700 hover:text-violet-900">Forgot Password</button></div>
                    </div>
                  )}

                  {["supabase","hybrid"].includes(String(import.meta.env?.VITE_SPARKS_AUTH_MODE||"")) ? (
                    <div data-sparks-direct-login-link="true" className="mt-6 rounded-2xl border border-violet-200 bg-violet-50/70 px-4 py-3">
                      <div className="text-xs font-semibold text-violet-900">เข้า QA Sparks แยกจาก Dashboard</div>
                      <div className="mt-1 text-[11px] leading-5 text-violet-700">เข้าสู่ระบบด้วย Supabase และยืนยัน OTP ทางอีเมล ไม่ต้อง Login Dashboard ก่อน</div>
                      <a href="/?sparks=1" className="mt-2 inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs font-bold text-violet-800 transition hover:bg-violet-100">
                        เปิด QA Sparks ผ่าน Supabase <span aria-hidden="true">↗</span>
                      </a>
                    </div>
                  ) : null}
                  <div className="qa-login-session-footer mt-8 border-t border-slate-100 pt-5">
                    <VersionPill meta={buildMeta} className="qa-login-version w-full" />
                    <div className="mt-4 flex items-center justify-between gap-4 text-[11px] text-slate-400">
                      <span className="whitespace-nowrap">Session: 2 hours</span>
                    </div>
                  </div>
                </div>
              </section>
              {loginTheme.collection === "line-drawing" ? <div className="qa-ink-login-meta"><VersionPill meta={buildMeta} /><span>Session: 2 hours</span></div> : null}
            </div>
          </div>
        </div>
      </>
    );
  }

  if (individualPermissionError) {
    return <QaAccessRecoveryScreen quota={individualPermissionQuota} ownerCandidate={currentUser?.username} busy={individualPermissionRefreshing} message={individualPermissionError}
      onRetry={() => { setIndividualPermissionRefreshing(true); void loadRoleOverrides().finally(() => setIndividualPermissionRefreshing(false)); }}
      onLogout={handleLogout} onReauthenticate={() => beginQuotaReauthentication(currentUser?.username)} />;
  }

  // access-rules-ready-gate-v1
  // Do not render Dashboard/navigation with fallback permissions while the
  // persistent role rules are still resolving. This prevents Admin menus and
  // scoped data from flashing, disappearing, or being recalculated twice.
  if (!accessRulesReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 px-4">
        <div className="rounded-[28px] border border-violet-100 bg-white px-8 py-7 text-center shadow-[0_20px_60px_rgba(88,28,135,0.12)]">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-violet-100 border-t-violet-700" />
          <div className="mt-4 text-base font-bold text-slate-900">Loading access rules</div>
          <div className="mt-1 text-sm text-slate-500">กำลังตรวจสอบ Role และสิทธิ์ก่อนแสดงข้อมูล</div>
        </div>
      </div>
    );
  }

  if (maintenanceBlocked) {
    return <MaintenanceScreen state={maintenanceState} onLogout={handleLogout} showLogout />;
  }

  const toggleSidebarGroup = (groupId: string) => {
    setSidebarGroupsOpen((current) => ({ ...current, [groupId]: !current[groupId] }));
  };

  const sidebarGroups: SidebarNavGroup[] = [
    {
      id: "performance",
      title: "Performance",
      description: "ภาพรวม วิเคราะห์ผล และตรวจรายละเอียดเคสในหน้าเดียว",
      items: [
        { key: "dashboard", label: "QA Dashboard", description: "ดู KPI วิเคราะห์แนวโน้ม ค้นหาเคสทุกเดือน และเปิด Case Detail ในพื้นที่เดียว", icon: "chart", allowed: true, active: activeTab === "dashboard", onClick: () => activateWorkspaceTab("dashboard") },
      ],
    },
    {
      id: "operations",
      title: "Operations",
      description: "Weekly Business & Operations Review · Songpon",
      items: [
        { key: "weekly-operations", label: "Weekly Operations Review", description: "QA, Coaching, SCH และ Export Excel เฉพาะ Songpon", icon: "chart", allowed: weeklyOperationsAllowed, active: activeWorkspaceTab === "weekly-operations", onClick: () => activateWorkspaceTab("weekly-operations") },
      ],
    },
    {
      id: "reports",
      title: "Reports",
      description: "ศูนย์กลางการสร้างและส่งออกรายงาน",
      items: [
        { key: "report-center", label: "Report Center", description: "Monthly, Yearly, Weekly, Compare, Case Detail และ PDF / Excel", icon: "chart", allowed: reportCenterAllowed, active: activeWorkspaceTab === "report-center", onClick: () => activateWorkspaceTab("report-center") },
      ],
    },
    {
      id: "qa",
      title: "QA Work",
      description: "สร้างและบันทึกผลประเมิน QA",
      items: [
        { key: "create-evaluation", label: "Evaluate", description: "สร้าง Draft ตรวจ Rubric แนบหลักฐาน และบันทึกผลประเมิน", icon: "add", allowed: createEvaluationAllowed, active: activeWorkspaceTab === "create-evaluation", onClick: () => activateWorkspaceTab("create-evaluation") },
      ],
    },
    {
      id: "appeals",
      title: "Appeals",
      description: "งานอุทธรณ์และการอนุมัติแก้ไข",
      items: [
        { key: "appeal", label: "Appeal Cases", description: "ดูเคสอุทธรณ์ ผลตัดสิน Timeline และเหตุผลการพิจารณา", icon: "appeal", allowed: true, active: activeWorkspaceTab === "appeal", onClick: () => activateWorkspaceTab("appeal") },
        { key: "appeal-requests", label: "Appeal Review", description: "ตรวจคำขออุทธรณ์และบันทึกผลอนุมัติหรือปฏิเสธ", icon: "queue", allowed: appealRequestsAllowed, active: activeWorkspaceTab === "appeal-requests", onClick: () => activateWorkspaceTab("appeal-requests") },
        { key: "appeal-override", label: "Late Appeal", description: "เปิดสิทธิ์ให้เคสยื่นอุทธรณ์หลังหมดเวลา", icon: "target", allowed: appealOverrideAllowed, active: activeWorkspaceTab === "appeal-override", onClick: () => activateWorkspaceTab("appeal-override") },
      ],
    },
    {
      id: "quality",
      title: "Quality",
      description: "เครื่องมือพัฒนาคุณภาพและการเรียนรู้",
      items: [
        { key: "coaching", label: "Coaching", description: "บันทึกและติดตามการโค้ช", icon: "chat", allowed: coachingAllowed, active: activeWorkspaceTab === "coaching", onClick: () => activateWorkspaceTab("coaching") },
        { key: "pre-test", label: "Pre-Test", description: "ทำข้อสอบ สร้างชุดคำถาม ตรวจผล และเปิด Retake", icon: "check", allowed: preTestAllowed, active: activeWorkspaceTab === "pre-test", onClick: () => activateWorkspaceTab("pre-test") },
        { key: "rubric", label: "Rubrics", description: "จัดการเกณฑ์คะแนน แบบฟอร์ม และช่วงเวลาที่ใช้งาน", icon: "list", allowed: rubricAllowed, active: activeWorkspaceTab === "rubric", onClick: () => activateWorkspaceTab("rubric") },
        { key: "training-attendance", label: "Training", description: "สร้าง Session จัดรายชื่อ และบันทึกเข้าออกอบรม", icon: "check", allowed: trainingAttendanceAllowed, active: activeWorkspaceTab === "training-attendance", onClick: () => activateWorkspaceTab("training-attendance") },
      ],
    },
    {
      id: "tools",
      title: "Documents",
      description: "สไลด์ รายงาน และเอกสารลงนาม",
      items: [
        { key: "presentation-builder", label: "QA Slides", description: "สร้างสไลด์ QA รายสัปดาห์ รายเดือน รายปี และเปรียบเทียบ · PowerPoint", icon: "presentation", allowed: qaSlidesAllowed, active: activeWorkspaceTab === "presentation-builder", onClick: () => activateWorkspaceTab("presentation-builder") },
        { key: "signature-center", label: "Signatures", description: "ติดตามการลงนาม เอกสาร Incentive และไฟล์ส่งออก", icon: "signature", allowed: true, active: activeWorkspaceTab === "signature-center", onClick: () => activateWorkspaceTab("signature-center") },
        { key: "user-guide", label: "คู่มือการใช้งาน", description: "คู่มือครบทุกหัวข้อ อ่าน ค้นหา และดาวน์โหลด PDF", icon: "list", allowed: true, active: activeWorkspaceTab === "user-guide", onClick: () => activateWorkspaceTab("user-guide") },
      ],
    },
    {
      id: "workspace",
      title: "Workspace",
      description: "พื้นที่ทำงานและการประสานงานของทีม",
      items: [
        { key: "schedule", label: "SCH", description: "ดูตารางกะรายเดือน กะวันนี้ และ OT พร้อมอัปโหลด Excel", icon: "clock", allowed: scheduleAllowed, active: activeWorkspaceTab === "schedule", onClick: () => activateWorkspaceTab("schedule") },
        ...(CHAT_FEATURE_ENABLED ? [
          { key: "call-history", label: "Calls", description: "ดูประวัติสายเข้า สายออก สายพลาด และสายที่จบแล้ว", icon: "phone", allowed: teamChatAllowed, active: activeWorkspaceTab === "call-history", onClick: () => activateWorkspaceTab("call-history") },
          { key: "team-chat", label: "Chat", description: "สนทนาในห้องทีม ส่งข้อความส่วนตัว ไฟล์ และ Call Invite", icon: "chat", allowed: teamChatAllowed, active: activeWorkspaceTab === "team-chat", onClick: () => activateWorkspaceTab("team-chat"), badge: totalChatUnreadCount },
        ] : []),
        { key: "task-inbox", label: "Inbox", description: "ดูงานใหม่ ผล QA การแจ้งเตือน และงานตรวจสอบ", icon: "queue", allowed: true, active: activeWorkspaceTab === "task-inbox", onClick: openTaskInbox, badge: unreadInboxTaskCount },
      ],
    },
    {
      id: "admin",
      title: "Admin",
      description: "จัดการผู้ใช้ สิทธิ์ และประวัติระบบ",
      items: [
        { key: "usage-log", label: "Login Log", description: "ดูประวัติการเข้าสู่ระบบและออกจากระบบ", icon: "clock", allowed: usageLogAllowed, active: activeWorkspaceTab === "usage-log", onClick: () => activateWorkspaceTab("usage-log") },
        { key: "reset-password", label: "Password Reset", description: "รีเซ็ตรหัสผ่านให้ผู้ใช้งาน", icon: "appeal", allowed: passwordResetShortcutAllowed, active: false, onClick: () => handleAccountMenuChange("reset-password"), badge: pendingPasswordResetRequestCount },
        { key: "admin-users", label: "Users", description: "สร้าง แก้ไข เปิดหรือระงับบัญชีผู้ใช้งาน", icon: "users", allowed: userDirectoryAllowed, active: activeWorkspaceTab === "user-roles" && userAdminSection === "users", onClick: () => openUserAdminSection("users") },
        { key: "admin-roles", label: "Roles & Permissions", description: "จัดการ Role และกำหนดสิทธิ์การเข้าถึง", icon: "key", allowed: roleManagementAllowed, active: activeWorkspaceTab === "user-roles" && userAdminSection === "roles", onClick: () => openUserAdminSection("roles") },
        { key: "terms-management", label: "T&C Management", description: "ตรวจสถานะและหลักฐานการยอมรับรายบุคคล", icon: "check", allowed: termsManageAllowed, active: activeWorkspaceTab === "terms-management", onClick: () => activateWorkspaceTab("terms-management") },
      ],
    },
    {
      id: "rewards",
      title: "Rewards",
      description: "QA Sparks และสิทธิประโยชน์สำหรับผู้ใช้งาน",
      items: [
        { key: "qa-sparks", label: "QA Sparks", description: "ยอด Sparks รายการรางวัล และประวัติของคุณ", icon: "gift", allowed: qaSparksPageAllowed, active: activeWorkspaceTab === "qa-sparks", onClick: () => activateWorkspaceTab("qa-sparks") },
      ],
    },
    {
      id: "system",
      title: "System",
      description: "ตั้งค่าการเปิดใช้งานระบบ",
      items: [
        { key: "system-setup", label: "System Setup", description: "Cloud Status · การย้ายฐานข้อมูล · Maintenance Mode", icon: "clock", allowed: maintenanceAdminAllowed, active: activeWorkspaceTab === "user-roles" && userAdminSection === "maintenance", onClick: () => openUserAdminSection("maintenance") },
      ],
    },
    {
      id: "account",
      title: "Account",
      description: "ตั้งค่าบัญชีและออกจากระบบ",
      items: [
        { key: "change-password", label: "My Password", description: "เปลี่ยนรหัสผ่านของบัญชีตัวเอง", icon: "key", allowed: true, active: false, onClick: () => handleAccountMenuChange("change-password") },
        // Terms & Acknowledgements is intentionally available from Profile only.
        { key: "logout", label: "Sign Out", description: "ออกจากระบบ", icon: "logout", allowed: true, active: false, onClick: () => handleAccountMenuChange("logout"), danger: true },
      ],
    },
  ];

  return (
    <EvaluationActivityProvider localRecovery={offlineQa}>
      <TermsAccessBoundary localRecovery={offlineQa} key={currentUser.username} user={{ ...currentUser, teamName: workspaceTeamName }} onLogout={handleLogout}>
        <style>{`
          :root { --qa-sidebar-width: ${globalSidebarCollapsed ? "80px" : "296px"}; }
          body { padding-left: var(--qa-sidebar-width); transition: padding-left .22s ease; }
          .qa-global-sidebar-v39 { width: var(--qa-sidebar-width); font-family: "Kanit", ui-sans-serif, system-ui, sans-serif; }
          .qa-sidebar-nav-v39 { scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.32) transparent; }
          @media (max-width: 900px) {
            :root { --qa-sidebar-width: 80px; }
            .qa-sidebar-label, .qa-sidebar-section-label, .qa-sidebar-deploy-block, .qa-sidebar-badge-text { display: none !important; }
          }
        `}</style>
        <aside data-navigation-labels-v50="true" data-admin-sidebar-v56="true" data-sidebar-soft-v87="true" className="qa-global-sidebar-v39 fixed inset-y-0 left-0 z-[90] flex flex-col overflow-hidden border-r border-violet-300/70 bg-gradient-to-b from-violet-900 via-violet-800 to-fuchsia-700 px-3 py-3 text-white shadow-[8px_0_30px_rgba(76,29,149,0.14)] transition-[width] duration-200" aria-label="QA workspace navigation">
          <div className="qa-organization-brand" aria-label="Robinhood QA Dashboard">
            <img src="/robinhood-logo.png" alt="Robinhood" width="40" height="40" />
            {!globalSidebarCollapsed ? <div className="qa-sidebar-label"><strong>QA Dashboard</strong><span>Robinhood Live Chat</span></div> : null}
          </div>
          <div className={`rounded-[22px] border border-white/20 bg-white/10 ${globalSidebarCollapsed ? "p-2" : "p-4"}`}>
            <input ref={profilePhotoInputRef} type="file" accept="image/*" onChange={handleWorkspaceProfilePhotoChange} className="hidden" />
            <div className={`flex items-center ${globalSidebarCollapsed ? "justify-center" : "gap-3"}`}>
              <div className="relative shrink-0">
                <button type="button" onClick={() => profilePhotoInputRef.current?.click()} disabled={offlineQa || workspaceProfilePhotoUploading} className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-[18px] border border-white/30 bg-white/15 text-base font-semibold shadow-[0_8px_20px_rgba(30,14,75,0.18)]" aria-label={"Profile. Deploy Version " + (shortBuildHash || (buildMeta.commitHash ? buildMeta.commitHash.slice(0, 7) : "pending"))}>
                  {workspaceProfilePhoto ? <img src={workspaceProfilePhoto} alt={welcomeName ? welcomeName + " profile photo" : "Profile photo"} className="h-full w-full object-cover" /> : <span>{workspaceInitials}</span>}
                </button>
                <span className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-violet-900 bg-emerald-400" aria-hidden="true" />
              </div>
              {!globalSidebarCollapsed ? <div className="qa-sidebar-label min-w-0 flex-1"><div className="truncate text-[15px] font-semibold">{welcomeName}</div><div className="mt-0.5 truncate text-[10px] font-normal text-violet-200">{currentUser.role}</div><div className="truncate text-[10px] font-normal text-violet-300">{workspaceTeamName}</div><div className="mt-1 flex min-w-0 items-center gap-1.5 text-[10px]"><svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-fuchsia-200" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v5h4"/><rect x="9.5" y="11" width="6" height="6" rx="1"/></svg><span className="shrink-0 text-violet-300">Work SIM</span><span className="truncate font-medium text-white">{workspaceWorkSim}</span></div></div> : null}
            </div>
            {!globalSidebarCollapsed ? <div className="qa-sidebar-deploy-block mt-3 flex items-center justify-between gap-2 border-t border-white/15 pt-2.5">
              <div><div className="text-[9px] font-medium uppercase tracking-[0.14em] text-violet-300">Deploy Version</div><div className="text-[9px] font-normal text-violet-200">Current production</div></div>
              <span className="rounded-lg bg-white px-2.5 py-1 text-[10px] font-semibold tracking-wider text-violet-800">{shortBuildHash || (buildMeta.commitHash ? buildMeta.commitHash.slice(0, 7) : "pending")}</span>
            </div> : null}
            {!globalSidebarCollapsed && <button type="button" onClick={() => activateWorkspaceTab("terms")} className="qa-sidebar-label mt-2 w-full rounded-lg border border-white/20 px-2 py-1.5 text-left text-[10px] font-medium text-white hover:bg-white/10">Profile · Terms & Acknowledgements</button>}
            {scheduleAllowed ? <ScheduleSidebarCard currentUser={currentUser} collapsed={globalSidebarCollapsed} onOpen={() => activateWorkspaceTab("schedule")} /> : null}
            <button
              type="button"
              onClick={() => {if (!offlineQa) setThemePickerOpen(true);}}
              aria-label={`Theme ปัจจุบัน ${sidebarThemeLabel}. กดเพื่อเปลี่ยน Theme`}
              className={`mt-2 flex w-full items-center rounded-xl border border-white/15 bg-white/10 text-white transition hover:bg-white/20 ${
                globalSidebarCollapsed ? "justify-center px-2 py-2" : "gap-2 px-2.5 py-2 text-left"
              }`}
            >
              <WeatherSidebarLabel />
              <ThemePreview themeId={effectiveThemeId} option={activeThemePreviewOption} characterVersion={characterVersion.version} lineDrawingVersion={lineDrawingVersion.version} />
              {!globalSidebarCollapsed ? (
                <>
                  <span className="qa-sidebar-label min-w-0 flex-1">
                    <span className="block text-[9px] font-normal uppercase tracking-[0.12em] text-violet-300">Theme</span>
                    <span className="block truncate text-[10px] font-medium text-white">{sidebarThemeLabel}</span>
                  </span>
                  <svg viewBox="0 0 24 24" className="qa-sidebar-label h-4 w-4 shrink-0 text-violet-200" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
                </>
              ) : null}
            </button>
          </div>

          <nav className="qa-sidebar-nav-v39 mt-3 flex-1 space-y-1 overflow-y-auto overflow-x-hidden pb-2" aria-label="Main navigation">
            {sidebarGroups.map((group) => {
              const visibleItems = group.items;
              const quotaUnavailable = (key:string) => offlineQa && !(verifiedOwnerRecovery && !["change-password","reset-password"].includes(key)) && !(currentUser.personalRecovery ? ["dashboard","qa-sparks","user-guide","logout"] : ["dashboard","create-evaluation","summary","qa-sparks","user-guide","logout"]).includes(key);
              const navigationAllowed = (item:SidebarNavItem) => item.allowed || (verifiedOwnerRecovery && !["change-password","reset-password"].includes(item.key));
              const isOpen = sidebarGroupsOpen[group.id] !== false;
              return <section key={group.id} className="rounded-xl">
                {!globalSidebarCollapsed ? <button type="button" onClick={() => toggleSidebarGroup(group.id)} aria-label={group.title} aria-expanded={isOpen} title={group.description} className="qa-sidebar-section-label flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[10px] font-medium uppercase tracking-[0.16em] text-violet-300 transition hover:bg-white/10 hover:text-white">
                  <span>{group.title}</span>
                  <svg viewBox="0 0 24 24" className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </button> : null}
                {(globalSidebarCollapsed || isOpen) ? <div className="space-y-0.5">
                  {visibleItems.map((item) => <button key={item.key} type="button" onClick={() => { if (quotaUnavailable(item.key) || !navigationAllowed(item)) { setSidebarPermissionNotice(item.label); return; } setSidebarPermissionNotice(""); item.onClick(); }} aria-label={quotaUnavailable(item.key) ? `${item.label}. ฐานข้อมูลยังไม่พร้อม` : navigationAllowed(item) ? item.label : `${item.label}. ไม่มีสิทธิ์ใช้งาน`} aria-disabled={quotaUnavailable(item.key) || !navigationAllowed(item)} aria-current={item.active ? "page" : undefined} data-qa-nav-key={item.key} title={quotaUnavailable(item.key) ? `${item.label} - ฐานข้อมูลยังไม่พร้อม` : navigationAllowed(item) ? `${item.label} - ${item.description}` : `${item.label} - ไม่มีสิทธิ์ใช้งาน: ${item.description}`} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${quotaUnavailable(item.key) ? "text-white/85 hover:bg-white/10" : !navigationAllowed(item) ? "cursor-not-allowed border border-white/10 text-violet-300/70 hover:bg-white/5" : item.active ? "bg-white text-violet-800 shadow-sm" : item.danger ? "qa-sidebar-danger text-rose-100 hover:bg-rose-500/20" : "text-white hover:bg-white/10"}`}>
                    <SidebarGlyph name={item.icon} />
                    {!globalSidebarCollapsed ? <span className="qa-sidebar-label min-w-0 flex-1 truncate">{item.label}</span> : null}
                    {quotaUnavailable(item.key) ? <svg viewBox="0 0 24 24" className="ml-auto h-4 w-4 shrink-0 opacity-75" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg> : !navigationAllowed(item) ? <svg viewBox="0 0 24 24" className="ml-auto h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg> : null}
                    {navigationAllowed(item) && item.badge ? <span className="ml-auto rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-semibold text-white">{item.badge}</span> : null}
                  </button>)}
                </div> : null}
              </section>;
            })}
          </nav>
          {effectiveThemeId === "textbook-train" && !globalSidebarCollapsed ? (
            <div className="qa-thai-lessons-sidebar-art" aria-hidden="true"><strong>ตา-มา-รถ-ไฟ ป.1</strong><small>บทเรียนภาษาไทย</small></div>
          ) : null}
          <div className="border-t border-white/15 pt-2">
            <button type="button" onClick={() => setGlobalSidebarCollapsed((value) => !value)} aria-label={globalSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"} className="flex w-full items-center justify-center rounded-xl border border-white/25 px-3 py-2.5 text-xs font-medium text-white transition hover:bg-white/10"><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{globalSidebarCollapsed ? <path d="m9 18 6-6-6-6"/> : <path d="m15 18-6-6 6-6"/>}</svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label ml-2">Collapse Sidebar</span> : null}</button>
          </div>

          <nav className="hidden" aria-hidden="true">
            <div>
              {!globalSidebarCollapsed ? <div className="qa-sidebar-section-label px-3 text-[10px] font-black uppercase tracking-[0.2em] text-violet-300">Performance</div> : null}
              <div className="mt-1.5 space-y-0.5">
                {coachingAllowed ? <button type="button" onClick={() => handlePerformanceMenuChange("coaching")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "coaching" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16v10H8l-4 4z"/><path d="M8 10h8"/><path d="M8 13h5"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Coaching</span> : null}</button> : null}
                <button type="button" onClick={() => handlePerformanceMenuChange("dashboard")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "dashboard" ? "bg-white/15 text-white" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Dashboard</span> : null}</button>
                <button type="button" onClick={() => { setDashboardSubTab("case-detail"); navigateToTab("dashboard", { params: { subTab: "case-detail", caseId: selectedDashboardCaseId || "", agent: selectedAgentGlobal || "" } }); }} className={`flex w-full items-center gap-3 rounded-xl py-1.5 pl-8 pr-3 text-left text-xs font-bold transition ${activeTab === "dashboard" && dashboardSubTab === "case-detail" ? "bg-white text-violet-800" : "text-violet-100 hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h9l3 3v15H6z"/><path d="M14 3v4h4"/><path d="M9 12h6"/><path d="M9 16h6"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Case Detail Workspace</span> : null}</button>
                <button type="button" onClick={() => handlePerformanceMenuChange("presentation-builder")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "presentation-builder" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="14" rx="2"/><path d="M8 21l4-4 4 4"/><path d="M8 8h8"/><path d="M8 12h5"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Presentation Builder</span> : null}</button>
                <button type="button" onClick={() => handlePerformanceMenuChange("signature-center")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "signature-center" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17c3-6 5-10 7-10 3 0-1 9 2 9 2 0 3-5 5-5 1 0 0 4 4 4"/><path d="M3 21h18"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Signature Center</span> : null}</button>
                <button type="button" onClick={() => handlePerformanceMenuChange("summary")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "summary" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 19V9"/><path d="M10 19V5"/><path d="M16 19v-7"/><path d="M2 19h20"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Summary</span> : null}</button>
              </div>
            </div>

            <div>
              {!globalSidebarCollapsed ? <div className="qa-sidebar-section-label px-3 text-[10px] font-black uppercase tracking-[0.2em] text-violet-300">QA Review</div> : null}
              <div className="mt-1.5 space-y-0.5">
                {appealOverrideAllowed ? <button type="button" onClick={() => handleReviewMenuChange("appeal-override")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "appeal-override" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v3"/><path d="M12 18v3"/><path d="M3 12h3"/><path d="M18 12h3"/><circle cx="12" cy="12" r="4"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Appeal Override</span> : null}</button> : null}
                <button type="button" onClick={() => handleReviewMenuChange("appeal")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "appeal" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Appeals</span> : null}</button>
                {createEvaluationAllowed ? <button type="button" onClick={() => handleReviewMenuChange("create-evaluation")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "create-evaluation" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Create Evaluation</span> : null}</button> : null}
                {preTestAllowed ? <button type="button" onClick={() => handleReviewMenuChange("pre-test")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "pre-test" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4l11-11-4-4L4 16z"/><path d="m13 7 4 4"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Pre-Test</span> : null}</button> : null}
                {appealRequestsAllowed ? <button type="button" onClick={() => handleReviewMenuChange("appeal-requests")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "appeal-requests" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="m8 12 3 3 5-6"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Appeal Review</span> : null}</button> : null}
                {rubricAllowed ? <button type="button" onClick={() => handleReviewMenuChange("rubric")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "rubric" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Rubric</span> : null}</button> : null}
                {trainingAttendanceAllowed ? <button type="button" onClick={() => handleReviewMenuChange("training-attendance")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "training-attendance" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M3 10h18"/><path d="m8 15 2 2 5-5"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Training Attendance</span> : null}</button> : null}
              </div>
            </div>

            <div>
              {!globalSidebarCollapsed ? <div className="qa-sidebar-section-label px-3 text-[10px] font-black uppercase tracking-[0.2em] text-violet-300">Workspace</div> : null}
              <div className="mt-1.5 space-y-0.5">
                {usageLogAllowed ? <button type="button" onClick={() => handleAccountMenuChange("usage-log")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "usage-log" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Activity Log</span> : null}</button> : null}
                {teamChatAllowed ? <button type="button" onClick={() => navigateToTab("call-history")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "call-history" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-3 2c1.5 3 3 4.5 6 6l2-3 5 2v4c0 1-1 2-2 2C10 21 3 14 3 6c0-1 1-2 2-2z"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Call History</span> : null}</button> : null}
                {teamChatAllowed ? <button type="button" onClick={() => navigateToTab("team-chat")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "team-chat" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8"/><path d="M8 12h5"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Team Chat</span> : null}</button> : null}
                {roleAdminAllowed ? <button type="button" onClick={() => handleAccountMenuChange("user-roles")} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "user-roles" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 2-6 6-6s6 2 6 6"/><path d="M17 7h4"/><path d="M19 5v4"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Users &amp; Roles</span> : null}</button> : null}
                <button type="button" onClick={openTaskInbox} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition ${activeTab === "task-inbox" ? "bg-white text-violet-800" : "text-white hover:bg-white/10"}`}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Work Queue</span> : null}{unreadInboxTaskCount ? <span className="ml-auto rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-black text-white">{unreadInboxTaskCount}</span> : null}</button>
              </div>
            </div>
          </nav>

          <div className="hidden">
            <button type="button" onClick={() => handleAccountMenuChange("change-password")} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-bold text-white transition hover:bg-white/10"><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="3"/><path d="m10 13 8-8 2 2-2 2 2 2-3 3-2-2-3 3"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Change Password</span> : null}</button>
            {passwordResetShortcutAllowed ? <button type="button" onClick={() => handleAccountMenuChange("reset-password")} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-bold text-white transition hover:bg-white/10"><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Password Reset</span> : null}{pendingPasswordResetRequestCount ? <span className="ml-auto rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-violet-950">{pendingPasswordResetRequestCount}</span> : null}</button> : null}
            <button type="button" onClick={() => handleAccountMenuChange("logout")} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-100 transition hover:bg-rose-500/20"><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 4H4v16h6"/><path d="m14 8 4 4-4 4"/><path d="M18 12H9"/></svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label">Sign Out</span> : null}</button>
            <button type="button" onClick={() => setGlobalSidebarCollapsed((value) => !value)} className="mt-2 flex w-full items-center justify-center rounded-xl border border-white/20 px-3 py-2 text-xs font-black text-white transition hover:bg-white/10" aria-label={globalSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}><svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{globalSidebarCollapsed ? <path d="m9 18 6-6-6-6"/> : <path d="m15 18-6-6 6-6"/>}</svg>{!globalSidebarCollapsed ? <span className="qa-sidebar-label ml-2">Collapse Sidebar</span> : null}</button>
          </div>
        </aside>

        {deletedEvaluationRecovery.error ? <div className="fixed right-6 bottom-6 z-[140] max-w-sm rounded-2xl border border-amber-200 bg-white p-4 text-sm text-slate-800 shadow-lg" role="alert">
          <p>{deletedEvaluationRecovery.error}</p>
          <button type="button" onClick={deletedEvaluationRecovery.retry} className="mt-3 rounded-xl bg-violet-700 px-4 py-2 font-bold text-white">ลองอีกครั้ง</button>
        </div> : null}

        {sidebarPermissionNotice ? <div className="qa-sidebar-permission-toast-v39 fixed right-6 top-24 z-[140] flex w-[min(360px,calc(100vw-2rem))] items-start gap-3 rounded-2xl border border-amber-200 bg-white p-4 text-slate-800 shadow-[0_18px_45px_rgba(30,41,59,0.22)]" role="status" aria-live="polite">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></div>
          <div className="min-w-0 flex-1"><div className="font-black text-slate-900">{offlineQa ? "ฐานข้อมูลยังไม่พร้อม: " : "ไม่มีสิทธิ์ใช้งาน "}{sidebarPermissionNotice}</div><div className="mt-1 text-sm text-slate-600">{offlineQa ? "สิทธิ์ของบัญชีไม่ได้ถูกเปลี่ยน ระบบยังตรวจสอบข้อมูลกลางของเมนูนี้ไม่ได้" : "กรุณาติดต่อ Admin หากต้องการเปิดสิทธิ์เมนูนี้"}</div></div>
          <button type="button" onClick={() => setSidebarPermissionNotice("")} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label="Close permission notice">×</button>
        </div> : null}

      <SessionWarningModal open={showSessionWarning} onStayLoggedIn={handleStayLoggedIn} onLogoutNow={handleLogout} />

      <ReleaseNotesModal open={showReleaseNotesModal} onClose={() => setShowReleaseNotesModal(false)} meta={buildMeta} />

      <ThemePickerModal
        open={!offlineQa && themePickerOpen}
        selectedTheme={selectedTheme}
        lineRelease={lineDrawingRelease}
        lineVersion={lineDrawingVersion}
        specialUsage={specialUsage}
        characterVersion={characterVersion}
        onSelect={setSelectedTheme}
        onClose={() => setThemePickerOpen(false)}
      />

      <ChangePasswordModal
        open={!offlineQa && showChangePasswordModal}
        onClose={() => { setShowChangePasswordModal(false); resetChangePasswordState(); }}
        currentPasswordInput={currentPasswordInput}
        setCurrentPasswordInput={setCurrentPasswordInput}
        newPasswordInput={newPasswordInput}
        setNewPasswordInput={setNewPasswordInput}
        confirmNewPasswordInput={confirmNewPasswordInput}
        setConfirmNewPasswordInput={setConfirmNewPasswordInput}
        promptReason={changePasswordPromptReason}
        error={changePasswordError}
        success={changePasswordSuccess}
        onSubmit={handleChangePassword}
      />

      <ResetPasswordModal
        open={!offlineQa && showResetPasswordModal}
        onClose={() => { setShowResetPasswordModal(false); resetPasswordModalState(); }}
        selectedUsername={resetTargetUsername}
        setSelectedUsername={setResetTargetUsername}
        onReset={handleResetPasswordToDefault}
        resultMessage={resetResultMessage}
        resetRequests={passwordResetRequests}
        currentUsername={currentUser?.username || ""}
        accounts={effectiveUserAccounts}
        onRefreshRequests={loadPasswordResetRequests}
        onApproveRequest={(request) => {
          void handleApproveResetRequest(request);
        }}
        onRejectRequest={(request) => {
          void handleRejectResetRequest(request);
        }}
      />

      <div data-qa-theme-surface-v1="true" className="min-h-screen bg-slate-100">
        {/* data-announcement-hub-v2 */}
        {!offlineQa && <AnnouncementHub
          currentUser={currentUser}
          users={effectiveUserAccounts}
          shortcutVisible={dashboardShortcutsVisible}
          onOpenShortcut={() => {
            setFloatingChatOpen(false);
            setGuideDrawerOpen(false);
            setCoachingAppointmentsOpen(false);
          }}
          onNavigateToSparks={() => navigateToTab("qa-sparks")}
        />}

        <div data-workspace-tabs-draggable-v46="true" data-case-workspace-tabs-v54="true" className="qa-workspace-tabs-v36 sticky top-0 z-[70] border-b border-violet-200 bg-gradient-to-r from-white via-violet-50/80 to-fuchsia-50/70 px-3 py-2 shadow-[0_8px_24px_rgba(76,29,149,0.08)] backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-0.5" role="tablist" aria-label="Open workspace tabs">
            {openWorkspaceTabs.map((workspaceKey) => {
              const isActive = activeWorkspaceTab === workspaceKey;
              const label = isCaseWorkspaceTabKey(workspaceKey)
                ? parseCaseWorkspaceKey(workspaceKey).caseId
                : WORKSPACE_TAB_LABELS[workspaceKey];
              return <div
                key={workspaceKey}
                draggable={workspaceKey !== "dashboard"}
                onDragStart={(event) => {
                  if (workspaceKey === "dashboard") return;
                  workspaceTabDragRef.current = workspaceKey;
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", workspaceKey);
                }}
                onDragOver={(event) => {
                  if (!workspaceTabDragRef.current) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const sourceKey = normalizeWorkspaceTabKey(event.dataTransfer.getData("text/plain")) || workspaceTabDragRef.current;
                  if (!sourceKey) return;
                  const bounds = event.currentTarget.getBoundingClientRect();
                  reorderWorkspaceTab(sourceKey, workspaceKey, event.clientX >= bounds.left + bounds.width / 2);
                  workspaceTabDragRef.current = null;
                }}
                onDragEnd={() => {
                  workspaceTabDragRef.current = null;
                }}
                className={`group flex shrink-0 items-center rounded-xl border transition ${workspaceKey === "dashboard" ? "cursor-default" : "cursor-grab active:cursor-grabbing"} ${isActive ? "border-violet-500 bg-gradient-to-r from-violet-700 to-fuchsia-600 text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-violet-300 hover:bg-violet-50"}`}
              >
                {workspaceKey !== "dashboard" ? <span className={`ml-2 text-xs ${isActive ? "text-violet-100" : "text-slate-400"}`} aria-hidden="true">⠿</span> : null}
                <button type="button" role="tab" data-qa-nav-key={isCaseWorkspaceTabKey(workspaceKey) ? "case-detail" : workspaceKey} aria-selected={isActive} aria-label={`Open ${label}`} onClick={() => activateWorkspaceTab(workspaceKey)} className="max-w-[220px] truncate px-3 py-2 text-xs font-bold">{label}</button>
                {workspaceKey !== "dashboard" ? <button type="button" onClick={() => closeWorkspaceTab(workspaceKey)} aria-label={`Close ${label} tab`} className={`mr-1 flex h-6 w-6 items-center justify-center rounded-lg text-sm font-black transition ${isActive ? "text-violet-100 hover:bg-white/20 hover:text-white" : "text-slate-400 hover:bg-violet-100 hover:text-violet-700"}`}>×</button> : <span className={`mr-2 text-[9px] font-bold ${isActive ? "text-violet-200" : "text-slate-400"}`}>PIN</span>}
              </div>;
            })}
            </div>
            {!offlineQa && <QuickAccessMenu username={currentUser.username} sessionId={currentUser.sessionId || ""} canManage={canAccessUserRoleAdmin(currentUser)}
              onRenewSession={renewQuickAccessSession}
              onReauthenticate={() => {
                if (window.confirm("Session ของ Quick Access ไม่ถูกต้อง\nกรุณาบันทึกงานที่ยังไม่บันทึกก่อนออกจากระบบ\n\nต้องการออกจากระบบเพื่อ Login ใหม่หรือไม่?")) {
                  handleLogout();
                }
              }} />}
          </div>
        </div>
        {!offlineQa && individualPermissionQuota && <div role="status" className="mx-4 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">Firestore quota · ใช้สิทธิ์ล่าสุดของ Session นี้ · ข้อมูลกลางบางรายการอาจยังไม่พร้อม <button type="button" disabled={individualPermissionRefreshing} onClick={() => { setIndividualPermissionRefreshing(true); void loadRoleOverrides().finally(() => setIndividualPermissionRefreshing(false)); }} className="ml-3 rounded border border-amber-300 px-2 py-1">ตรวจสอบอีกครั้ง</button></div>}
        {offlineQa && recoveryCentralReady && <div role="status" className="mx-4 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{ownerRecoveryNotice}{recoveryCentralReady && <><button type="button" disabled={recoveryResumeBusy} onClick={()=>void resumeCentralWorkspace(true)} className="ml-3 rounded border border-amber-300 px-2 py-1">{recoveryResumeBusy ? "กำลังตรวจสอบ..." : "คืนสิทธิ์ปกติ (Save Draft ก่อน)"}</button><button type="button" disabled={recoveryResumeBusy} onClick={()=>beginQuotaReauthentication(currentUser.username)} className="ml-2 rounded border border-amber-300 px-2 py-1">ยืนยันรหัสผ่าน QA เดิม</button></>}</div>}

        {inboxReturnTitle && activeTab !== "task-inbox" ? (
          <div className="mx-auto w-full max-w-[1600px] px-4 pt-4 sm:px-5 lg:px-6 2xl:px-8">
            <div className="flex flex-col gap-3 rounded-[24px] border border-violet-200 bg-white px-4 py-3 shadow-[0_14px_36px_rgba(88,28,135,0.10)] sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-violet-700">Opened from Inbox</div>
                <div className="mt-1 text-sm font-bold text-slate-700">{inboxReturnTitle}</div>
              </div>
              <button
                type="button"
                onClick={openTaskInbox}
                className="rounded-2xl bg-slate-950 px-4 py-2.5 text-sm font-black text-white shadow-sm transition hover:bg-violet-800"
              >
                Back to Inbox
              </button>
            </div>
          </div>
        ) : null}

        {shareLinkMessage ? (
          <div className="mx-auto w-full max-w-[1600px] px-4 pt-4 sm:px-5 lg:px-6 2xl:px-8">
            <div className="rounded-[20px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-black text-emerald-900 shadow-[0_12px_28px_rgba(16,185,129,0.12)]">
              {shareLinkMessage}
            </div>
          </div>
        ) : null}

        {!offlineQa && <SparksEnabledOnly>
        <HiddenTreasure username={currentUser.username} sessionId={currentUser.sessionId||""}
          caseId={activeTab==="dashboard"&&(dashboardSubTab==="case-detail"||isCaseWorkspaceTabKey(activeWorkspaceTab))
            ? selectedDashboardCaseId||"" :activeTab==="rubric"&&rubricAllowed?"QA-RUBRIC"
            :activeTab==="coaching"&&coachingAllowed?"QA-COACHING":""}
          active={Boolean((activeTab==="dashboard"&&(dashboardSubTab==="case-detail"||isCaseWorkspaceTabKey(activeWorkspaceTab))&&selectedDashboardCaseId)
            ||(activeTab==="rubric"&&rubricAllowed)||(activeTab==="coaching"&&coachingAllowed))}/>
        </SparksEnabledOnly>}
        <WorkspaceKeepAlive key={currentUser.username+":"+currentUser.loginAt+":"+(offlineQa?"recovery":"live")} activeKey={activeTab} retainedKeys={retainedWorkspaceAppTabs.filter(tab => !getTabBlockedReason(tab))}>
          {getTabBlockedReason(activeTab) ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700" role="status">{offlineQa ? "ฐานข้อมูลยังไม่พร้อมสำหรับเมนูนี้ สิทธิ์บัญชีไม่ได้ถูกเปลี่ยน" : "คุณไม่มีสิทธิ์เปิดหน้านี้ กรุณาติดต่อ QA หากต้องการใช้งาน"}</div>
          ) : verifiedOwnerRecovery && activeTab === "appeal-requests" ? (
            <AppealRequestsMockup currentUser={currentUser} recoveryReadOnly allowReview={false} allowRawdataExport={false} allowedAgentNames={null} />
          ) : verifiedOwnerRecovery && activeTab === "report-center" ? (
            <ReportCenterMockup currentUser={currentUser} recoveryReadOnly canViewAllAgents canExport={false} />
          ) : verifiedOwnerRecovery && activeTab === "rubric" ? (
            <QARubricMockup currentUser={currentUser} canManageRubric={false} initialRubricCode={selectedRubricCode} onShareLink={shareRubricLink} />
          ) : verifiedOwnerRecovery && activeTab === "schedule" ? (
            <ScheduleMockup currentUser={currentUser} canManagePermission={false} />
          ) : verifiedOwnerRecovery && activeTab === "appeal" ? (
            <AppealMockup currentUser={currentUser} recoveryReadOnly externalSelectedAgent={selectedAgentGlobal} externalSelectedCaseId={selectedAppealCaseId} roleScopedAgentNames={roleScopedAgentNames} onSelectedAgentChange={setSelectedAgentGlobal} />
          ) : verifiedOwnerRecovery && !["dashboard","create-evaluation","summary","qa-sparks","user-guide","appeal","appeal-requests","report-center","rubric","schedule"].includes(activeTab) && !(activeTab === "user-roles" && userAdminSection === "maintenance") ? (
            <div className="min-h-screen bg-slate-50 p-6" data-qa-recovery-workspace={activeTab}>
              <PageHero eyebrow="QA Operations" title={sidebarGroups.flatMap(group=>group.items).find(item=>item.key===(activeTab==="user-roles"?(userAdminSection==="users"?"admin-users":"admin-roles"):activeTab))?.label || activeTab} subtitle="Read-only recovery" />
              <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
                <h2 className="text-lg font-bold text-slate-900">ข้อมูลในหน้านี้ยังไม่พร้อม</h2>
                <p className="mt-2 text-sm text-slate-600">เปิด Tab ได้ตามปกติ แต่ยังไม่มีข้อมูลสำรองของหน้านี้ที่ตรวจสอบได้ การบันทึกหรือเปลี่ยนแปลงข้อมูลยังไม่เปิดใช้งาน</p>
                {activeTab==="user-roles" && userAdminSection==="users" && ownerRecoveryDirectory.length>0 ? <div className="mt-4 overflow-x-auto"><p className="mb-2 text-xs text-slate-500">รายชื่อเป้าหมาย QA ที่ยืนยันได้จากระบบสำรอง ไม่ใช่รายชื่อผู้ใช้ทั้งหมด</p><table className="w-full text-left text-sm"><thead><tr><th className="p-2">Username</th><th className="p-2">Name</th><th className="p-2">Role</th></tr></thead><tbody>{ownerRecoveryDirectory.map(row=><tr key={row.username} className="border-t"><td className="p-2">{row.username}</td><td className="p-2">{row.displayName}</td><td className="p-2">{row.role}</td></tr>)}</tbody></table></div>:null}
                <button type="button" className="mt-4 rounded-xl border border-violet-200 px-4 py-2 text-sm font-semibold text-violet-800" onClick={()=>window.dispatchEvent(new Event("qa-dashboard:quota-recovery-check"))}>ตรวจสอบการเชื่อมต่อ</button>
              </section>
            </div>
          ) : activeTab === "user-guide" ? (
            <UserGuide user={currentUser} permissions={knowledgePermissions} canManage={guideManageAllowed} repository={offlineQa ? bundledGuideRepository : undefined} />
          ) : activeTab === "terms" ? (
            <TermsWorkspace user={currentUser} />
          ) : activeTab === "terms-management" && termsManageAllowed ? (
            <TermsWorkspace user={currentUser} management canManage={termsManageAllowed} />
          ) : activeTab === "qa-sparks" ? (
            <SparksAccessGate username={currentUser.username} sessionId={currentUser.sessionId || ""}><QASparks active={activeTab === "qa-sparks"} username={currentUser.username} displayName={currentUser.displayName || currentUser.username} adminAccess={!currentUser.personalRecovery && canAccessUserRoleAdmin(currentUser)} adminSessionId={currentUser.sessionId || ""} verifiedSparksActor={offlineQa ? recoverySparksActor : null} /></SparksAccessGate>
          ) : activeTab === "dashboard" ? (
            <>
              <DashboardMockup
              key={currentUser.username + ":" + (currentUser.personalRecovery ? "personal-recovery:"+ (currentUser.recoveryGrant ? currentUser.recoveryGrant.generation+":"+currentUser.recoveryGrant.scope : "local") : "normal")}
              currentUser={currentUser}
              recoveryOnly={offlineQa || individualPermissionQuota}
              caseAgentDirectory={currentUser.personalRecovery ? [] : caseAgentDirectory}
              dashboardSubTab={dashboardSubTab}
              caseDetailWorkspaceMode={isCaseWorkspaceTabKey(activeWorkspaceTab)}
              externalSelectedAgent={caseSelectedAgent}
              externalSelectedMonthKey={caseSelectedMonth}
              externalSelectedWeek={caseSelectedWeek}
              externalSelectedYear={caseSelectedYear}
              externalSelectedCaseId={selectedDashboardCaseId}
              externalSelectedCaseAgent={isCaseWorkspaceTabKey(activeWorkspaceTab) ? parseCaseWorkspaceKey(activeWorkspaceTab).agentName : selectedAgentGlobal}
              caseFilterResetKey={caseFilterResetKey}
              roleScopedAgentNames={roleScopedAgentNames}
              canViewAgentsInOverview={overviewAgentSelectionAllowed}
              canDownloadCaseAudio={downloadCaseAudioAllowed}
              canViewAnalytics={analyticsAllowed}
              onRefreshData={offlineQa ? undefined : refreshQaDashboardData}
              dataCheckedAt={qaDataCheckedAt}
              dataRefreshKey={qaDataRefreshKey}
              analyticsContent={analyticsAllowed ? (
                <SummaryMockup
                  userDirectory={reportUserDirectory}
                  embedded
                  currentUser={currentUser}
                  externalSelectedAgent={dashboardSummarySelectedAgent}
                  externalSelectedMonth={caseSelectedMonth}
                  externalSelectedWeek={caseSelectedWeek}
                  roleScopedAgentNames={roleScopedAgentNames}
                  canViewAllAgents={analyticsAllAgentsAllowed}
                  canViewAllTeams={analyticsAllTeamsAllowed}
                  canViewOwnTeam={analyticsOwnTeamAllowed}
                  canExportAnalytics={analyticsExportAllowed}
                  dataRefreshKey={qaDataRefreshKey}
                  onSelectedAgentChange={(agent) => {
                    const nextAgent = agent === "all" ? "" : agent;
                    setDashboardSummarySelectedAgent(nextAgent);
                    setCaseSelectedAgent(nextAgent);
                    resetDashboardCaseFilters();
                  }}
                  onAgentPerformanceCaseSelect={(agent) => {
                    const nextAgent = agent === "all" ? "" : agent;
                    setDashboardSummarySelectedAgent(nextAgent);
                    setCaseSelectedAgent(nextAgent);
                    resetDashboardCaseFilters();
                  }}
                  onResetCaseFilters={resetDashboardCaseFilters}
                  onSelectedMonthChange={setCaseSelectedMonth}
                  onSelectedWeekChange={setCaseSelectedWeek}
                  onSelectedYearChange={setCaseSelectedYear}
                />
              ) : null}
              reportGeneratorContent={reportCenterAllowed ? (
                <ReportCenterMockup
                            userDirectory={reportUserDirectory}
                            currentUser={currentUser}
                            roleScopedAgentNames={roleScopedAgentNames}
                            canExport={analyticsAllowed && analyticsExportAllowed}
                            canViewAllAgents={analyticsAllAgentsAllowed}
                            canViewAllTeams={analyticsAllTeamsAllowed}
                            canViewOwnTeam={analyticsOwnTeamAllowed}
                          />
              ) : null}
              onSelectedAgentChange={setCaseSelectedAgent}
              onSelectedMonthKeyChange={setCaseSelectedMonth}
              onSelectedWeekChange={setCaseSelectedWeek}
              onShareCaseDetail={currentUser.personalRecovery ? undefined : shareCaseDetailLink}
              onCloseCaseDetail={() => {
                if (isCaseWorkspaceTabKey(activeWorkspaceTab)) {
                  closeWorkspaceTab(activeWorkspaceTab);
                  return;
                }
                setSelectedDashboardCaseId("");
                navigateToTab("dashboard", {
                  replace: true,
                  workspaceKey: "case-detail",
                  params: {
                    subTab: "case-detail",
                    caseId: "",
                    agent: selectedAgentGlobal || "",
                  },
                });
              }}
              onOpenCaseDetail={(caseId, agentName) => {
                const caseWorkspaceKey = buildCaseWorkspaceKey(caseId || "", agentName || "");
                setDashboardSubTab("case-detail");
                setSelectedDashboardCaseId(caseId || "");
                if (agentName) {
                  setSelectedAgentGlobal(agentName);
                }
                navigateToTab("dashboard", {
                  workspaceKey: caseWorkspaceKey,
                  params: {
                    subTab: "case-detail",
                    caseId: caseId || "",
                    agent: agentName || "",
                  },
                });
                if (!offlineQa) logUsageEvent(currentUser, "case_detail_open", {
                  tab: "dashboard",
                  case_id: caseId || "",
                  target_agent: agentName || "",
                });
              }}
              onOpenAppealCase={(caseId, agentName) => {
                if (offlineQa && !verifiedOwnerRecovery) return;
                if (!offlineQa) logUsageEvent(currentUser, "appeal_case_open", {
                  tab: "appeal",
                  case_id: caseId,
                  target_agent: agentName || "",
                });
                setSelectedAppealCaseId(caseId);
                if (agentName) {
                  setSelectedAgentGlobal(agentName);
                  setCaseSelectedAgent(agentName);
                }
                navigateToTab("appeal", {
                  workspaceKey: "appeal",
                  params: { caseId, agent: agentName || "" },
                });
              }}
              onGeneratePdf={(caseId, agentName, pdfType) => {
                if (!offlineQa) logUsageEvent(currentUser, "pdf_generate", {
                  tab: "dashboard",
                  case_id: caseId,
                  target_agent: agentName || "",
                  details: { pdfType: pdfType || "case_detail" },
                });
              }}
            />
            </>
          ) : activeTab === "appeal" ? (
          <AppealMockup
            currentUser={currentUser}
            externalSelectedAgent={selectedAgentGlobal}
            externalSelectedCaseId={selectedAppealCaseId}
            roleScopedAgentNames={roleScopedAgentNames}
            onSelectedAgentChange={setSelectedAgentGlobal}
            onGeneratePdf={(caseId, agentName, pdfType) => {
              logUsageEvent(currentUser, "pdf_generate", {
                tab: "appeal",
                case_id: caseId,
                target_agent: agentName || "",
                details: { pdfType: pdfType || "appeal" },
              });
            }}
          />
        ) : activeTab === "create-evaluation" && createEvaluationAllowed ? (
          <CreateEvaluationMockup
            agentOptions={qaEvaluationAgentOptions}
            currentUser={currentUser}
            onSubmitEvaluation={handleEvaluationSubmitted}
          />
        ) : activeTab === "pre-test" && preTestAllowed ? (
          <PreTestMockup
            currentUser={currentUser}
            canTakePreTest={takePreTestAllowed}
            canManagePreTest={managePreTestAllowed}
            canViewPreTestResults={viewPreTestResultsAllowed}
            canResetPreTestRetake={resetPreTestRetakeAllowed}
            canExportPreTestResults={exportPreTestResultsAllowed}
          />
        ) : activeTab === "training-attendance" && trainingAttendanceAllowed ? (
          <TrainingAttendanceMockup
            currentUser={currentUser}
            accounts={effectiveUserAccounts}
            canViewTrainingCheckIn={viewTrainingCheckInAllowed}
            canViewTrainingAttendance={viewTrainingAttendanceAllowed}
            canCheckInTrainingSelf={checkInTrainingSelfAllowed}
            canManageTrainingSessions={manageTrainingSessionsAllowed}
            canManageTrainingRoster={manageTrainingRosterAllowed}
            canManualUpdateTrainingAttendance={manualUpdateTrainingAttendanceAllowed}
            canExportTrainingAttendance={exportTrainingAttendanceAllowed}
          />
        ) : activeTab === "appeal-requests" && appealRequestsAllowed ? (
          <AppealRequestsMockup
            currentUser={currentUser}
            allowReview={appealReviewActionAllowed}
            allowRawdataExport={appealRawdataExportAllowed}
            allowedAgentNames={appealSeniorAgentNames}
            seniorOptions={appealSeniorOptions}
            additionalCaseTopics={dashboardEffectiveCases || []}
            onTasksChanged={loadInboxTasks}
          />
        ) : activeTab === "appeal-override" && appealOverrideAllowed ? (
          <AppealOverrideMockup currentUser={currentUser} />
        ) : activeTab === "task-inbox" ? (
          <TaskInboxMockup
            currentUser={currentUser}
            tasks={inboxTasks}
            onOpenTask={handleOpenInboxTask}
            onMarkRead={markInboxTaskRead}
          />
        ) : activeTab === "team-chat" ? (
          <TeamChatMockup
            currentUser={currentUser}
            messages={chatMessages}
            onlineUsers={onlineUsers}
            unreadCounts={chatUnreadCounts}
            onSendMessage={sendChatMessage}
            onEditMessage={editChatMessage}
            onDeleteMessage={deleteChatMessage}
            onStartCall={startChatCall}
            onCallResponse={respondChatCall}
            onEndCall={endChatCall}
            webRtcSignals={webRtcSignals}
            onSendWebRtcSignal={sendWebRtcSignal}
            onMarkRoomRead={markChatRoomRead}
            onRefresh={() => {
              void sendPresence();
              void loadChatData();
            }}
          />
        ) : activeTab === "call-history" ? (
          <CallHistoryMockup
            currentUser={currentUser}
            messages={chatMessages}
            onOpenChat={() => {
              navigateToTab("team-chat");
              void sendPresence();
              void loadChatData();
            }}
          />
        ) : activeTab === "schedule" ? (
          <ScheduleMockup currentUser={currentUser} canManagePermission={manageScheduleAllowed} userDirectory={reportUserDirectory} />
        ) : activeTab === "weekly-operations" && weeklyOperationsAllowed ? (
          <WeeklySongponWorkspace canExport={weeklyOperationsAllowed} />
        ) : activeTab === "report-center" ? (
          <ReportCenterMockup
            userDirectory={reportUserDirectory}
            currentUser={currentUser}
            roleScopedAgentNames={roleScopedAgentNames}
            canExport={analyticsAllowed && analyticsExportAllowed}
            canViewAllAgents={analyticsAllAgentsAllowed}
            canViewAllTeams={analyticsAllTeamsAllowed}
            canViewOwnTeam={analyticsOwnTeamAllowed}
          />
        ) : activeTab === "summary" && analyticsAllowed ? (
          <SummaryMockup
            userDirectory={reportUserDirectory}
            currentUser={currentUser}
            externalSelectedAgent={analyticsSelectedAgent}
            externalSelectedMonth={analyticsSelectedMonth}
            externalSelectedWeek={analyticsSelectedWeek}
            roleScopedAgentNames={roleScopedAgentNames}
            canViewAllAgents={analyticsAllAgentsAllowed}
            canViewAllTeams={analyticsAllTeamsAllowed}
            canViewOwnTeam={analyticsOwnTeamAllowed}
            canExportAnalytics={analyticsExportAllowed}
            dataRefreshKey={qaDataRefreshKey}
            onSelectedAgentChange={setAnalyticsSelectedAgent}
            onSelectedMonthChange={setAnalyticsSelectedMonth}
            onSelectedWeekChange={setAnalyticsSelectedWeek}
          />
        ) : activeTab === "signature-center" ? (
          <SignatureCenterErrorBoundary key="signature-center">
            <SignatureCenterMockup currentUser={currentUser} accounts={effectiveUserAccounts} />
          </SignatureCenterErrorBoundary>
        ) : activeTab === "presentation-builder" ? (
          <PresentationMockup
            userDirectory={reportUserDirectory}
            currentUser={currentUser}
            roleScopedAgentNames={roleScopedAgentNames}
            dataRefreshKey={qaDataRefreshKey}
            canViewAllAgents={analyticsAllAgentsAllowed}
            canViewAllTeams={analyticsAllTeamsAllowed}
            canViewOwnTeam={analyticsOwnTeamAllowed}
            canExport={analyticsAllowed && analyticsExportAllowed}
          />
        ) : activeTab === "coaching" && coachingAllowed ? (
          currentUser?.role === 'Quality Assurance' || currentUser?.role === 'Senior' || currentUser?.role === 'Admin Live Chat' || currentUser?.role === 'SKY CC' || coachingAssignmentAllowed ? <MonthlyCoachingWorkspace key={currentUser.username} currentUser={currentUser} allowSkyRead={currentUser.role === 'SKY CC' && hasRolePermission(currentUser, rolePermissions, 'viewCoaching') && analyticsAllAgentsAllowed && roleScopedAgentNames.length === 0} allowSkyPdf={analyticsExportAllowed} accounts={effectiveUserAccounts.map(account => ({ ...account, qaEvaluationTarget: Boolean((rolePermissions[account.role] || getDefaultRolePermissions(account.role)).qaEvaluationTarget) }))} onOpenCase={(caseId, agentName) => {
            setSelectedDashboardCaseId(caseId);
            setDashboardSubTab("case-detail");
            navigateToTab("dashboard", { params: { subTab: "case-detail", caseId, agent: agentName } });
          }} /> : <CoachingMockup
            currentUser={currentUser}
            externalSelectedAgent={selectedAgentGlobal}
            externalSelectedMonth={selectedMonthGlobal}
            externalSelectedWeek={selectedWeekGlobal}
            roleScopedAgentNames={roleScopedAgentNames}
            onSelectedAgentChange={setSelectedAgentGlobal}
            onSelectedMonthChange={setSelectedMonthGlobal}
            onSelectedWeekChange={setSelectedWeekGlobal}
          />
        ) : activeTab === "usage-log" && usageLogAllowed ? (
          <UsageLogMockup userDirectory={reportUserDirectory} />
        ) : activeTab === "user-roles" && ((verifiedOwnerRecovery && userAdminSection==="maintenance") || (backupMaintenanceIncident && userAdminSection==="maintenance" && canBypassMaintenance(currentUser))) ? (
          <MaintenancePanel recoveryReadOnly verifiedActor={currentUser} backupControl={emergencyMaintenance} onBackupSave={changeEmergencyMaintenance} saving={emergencyBusy} maintenanceState={maintenanceState} maintenanceMessage={maintenanceState.message} onMessageChange={()=>{}} onSaveMaintenanceMode={()=>{throw Error("ยังไม่สามารถบันทึก Maintenance ใน Firestore");}} onExportPdf={()=>{}} />
        ) : activeTab === "user-roles" && roleAdminAllowed ? (
          <UserRoleAdminMockup
            initialTab={userAdminSection}
            showPrimaryTabs={false}
            accounts={effectiveUserAccounts}
            currentUser={currentUser}
            roleOverrides={roleOverrides}
            rolePermissions={rolePermissions}
            maintenanceState={maintenanceState}
            onMaintenanceChanged={handleMaintenanceChanged}
            onRolesChanged={loadRoleOverrides}
          />
        ) : activeTab === "rubric" && rubricAllowed ? (
          <QARubricMockup currentUser={currentUser} canManageRubric={rubricManageAllowed} initialRubricCode={selectedRubricCode} onShareLink={shareRubricLink} />
          ) : (
            <QARubricMockup currentUser={currentUser} canManageRubric={rubricManageAllowed} initialRubricCode={selectedRubricCode} onShareLink={shareRubricLink} />
          )}
        </WorkspaceKeepAlive>
      </div>
      {dashboardShortcutsVisible && dashboardSubTab === "overview" && dashboardCoachingAppointments.length ? (
        <>
          {coachingAppointmentsOpen ? (
            <section
              className="dashboard-coaching-panel w-[min(390px,calc(100vw-7rem))] overflow-hidden rounded-[22px] border border-violet-200 bg-white shadow-[0_20px_55px_rgba(76,29,149,0.22)]"
              aria-label="Coaching appointments"
            >
              <div className="flex items-start justify-between gap-3 border-b border-violet-100 bg-violet-50/80 px-4 py-3">
                <div>
                  <div className="text-[9px] font-black uppercase tracking-[0.16em] text-violet-600">Coaching Appointment</div>
                  <div className="mt-0.5 text-sm font-black text-slate-900">นัดหมายที่เกี่ยวข้องกับคุณ</div>
                </div>
                <button
                  type="button"
                  onClick={() => setCoachingAppointmentsOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white hover:text-slate-700"
                  aria-label="ปิดนัดหมาย Coaching"
                >
                  ×
                </button>
              </div>
              <div className="max-h-[330px] divide-y divide-slate-100 overflow-y-auto">
                {dashboardCoachingAppointments.map((record) => {
                  const meeting = record.appointment!;
                  const endTime = coachingEndTime(meeting.startTime, Number(meeting.duration || 0));
                  const coach = record.coachName || record.coachedBy || record.seniorName || "-";
                  const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(meeting.date || "")
                    ? meeting.date.split("-").reverse().join("/")
                    : meeting.date || "-";
                  return (
                    <div key={record.id} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-black text-slate-900">
                            {dateLabel} · {meeting.startTime || "-"}{endTime ? `–${endTime}` : ""}
                          </div>
                          <div className="mt-1 truncate text-xs font-semibold text-slate-600">
                            {coach} · {meeting.method || "-"}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-violet-50 px-2 py-1 text-[9px] font-black text-violet-700">
                          {record.status === "Appointment Scheduled" ? "นัดหมายแล้ว" : record.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="border-t border-violet-100 bg-slate-50/70 px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => {
                    setCoachingAppointmentsOpen(false);
                    activateWorkspaceTab("coaching");
                  }}
                  className="rounded-xl bg-violet-700 px-3 py-2 text-xs font-black text-white transition hover:bg-violet-800"
                >
                  เปิด Coaching
                </button>
              </div>
            </section>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setFloatingChatOpen(false);
              setGuideDrawerOpen(false);
              setCoachingAppointmentsOpen((open) => !open);
            }}
            className="dashboard-coaching-shortcut grid place-items-center rounded-full border border-violet-200 bg-white text-violet-700 shadow-[0_8px_24px_rgba(76,29,149,0.15)] transition hover:-translate-y-0.5 hover:bg-violet-50"
            aria-label="ดูนัดหมาย Coaching"
            title="นัดหมาย Coaching"
            aria-expanded={coachingAppointmentsOpen}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M16 3v4M8 3v4M3 10h18" />
              <path d="M8 14h3M8 17h6" />
            </svg>
            <span className="absolute -right-1 -top-1 inline-flex min-w-5 items-center justify-center rounded-full border-2 border-white bg-violet-700 px-1.5 py-0.5 text-[9px] font-black text-white">
              {dashboardCoachingAppointments.length}
            </span>
          </button>
        </>
      ) : null}
      {!offlineQa && dashboardShortcutsVisible && <button type="button" className="guide-help-button" aria-label="คู่มือหน้านี้" title="คู่มือหน้านี้" aria-haspopup="dialog" aria-expanded={guideDrawerOpen} onClick={() => {
        setFloatingChatOpen(false);
        setCoachingAppointmentsOpen(false);
        setGuideDrawerOpen(true);
      }}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M12 5.5C9.4 3.8 6.1 3.2 3 4v15c3.1-.8 6.4-.2 9 1.5 2.6-1.7 5.9-2.3 9-1.5V4c-3.1-.8-6.4-.2-9 1.5Z" />
          <path d="M12 5.5v15M6 8h3M6 11h3M15 8h3M15 11h3" />
        </svg>
      </button>}
      {!offlineQa && dashboardShortcutsVisible && guideDrawerOpen && <GuideDrawer user={currentUser} permissions={knowledgePermissions} canManage={guideManageAllowed} context={dashboardSubTab === "case-detail" ? "case-detail" : activeWorkspaceTab} onClose={closeGuideDrawer} />}
      {dashboardShortcutsVisible && teamChatAllowed ? (
        <FloatingChatWidget
          open={floatingChatOpen}
          currentUser={currentUser}
          messages={chatMessages}
          onlineUsers={onlineUsers}
          unreadCounts={chatUnreadCounts}
          totalUnread={totalChatUnreadCount}
          onToggle={() => {
            const nextOpen = !floatingChatOpen;
            setCoachingAppointmentsOpen(false);
            setGuideDrawerOpen(false);
            setFloatingChatOpen(nextOpen);
            if (nextOpen) {
              void sendPresence();
              void loadChatData();
            }
          }}
          onOpenFullChat={() => {
            setFloatingChatOpen(false);
            navigateToTab("team-chat", { workspaceKey: "team-chat" });
            void sendPresence();
            void loadChatData();
          }}
          onSendMessage={async (message, toUser) => {
            await sendChatMessage(message, toUser);
            await loadChatData(true);
          }}
          onRefresh={() => {
            void sendPresence();
            void loadChatData();
          }}
        />
      ) : null}
      {!offlineQa && <ThankYouSupportPopup key={currentUser.username+":"+(currentUser.sessionId||"")} username={currentUser.username} sessionId={currentUser.sessionId||""}/> }
      {!offlineQa && import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY !== "1" ? <SparksEnabledOnly>
        <SparksMining key={currentUser.username+":"+(currentUser.sessionId||"")} username={currentUser.username} sessionId={currentUser.sessionId || ""} active={true} />
        <DailyCheckinLoginPrompt key={currentUser.username + ":" + (currentUser.sessionId || "")} username={currentUser.username} sessionId={currentUser.sessionId || ""} />
        <ProfileMakeoverAutoClaim key={currentUser.username} username={currentUser.username} sessionId={currentUser.sessionId || ""}/>
      </SparksEnabledOnly> : null}
      </TermsAccessBoundary>
    </EvaluationActivityProvider>
  );
}

