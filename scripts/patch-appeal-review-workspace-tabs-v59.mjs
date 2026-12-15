import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reviewPath = path.join(root, "src", "AppealRequestsMockup.tsx");
const appPath = path.join(root, "src", "App.tsx");
const marker = "appeal-review-workspace-tabs-v59";

function replaceRequired(source, before, after, label) {
  if (!source.includes(before)) {
    throw new Error(`Appeal Review v59: ${label} anchor not found.`);
  }
  return source.replace(before, after);
}

function patchAppealReviewComponent() {
  let source = fs.readFileSync(reviewPath, "utf8");
  if (source.includes(`// ${marker}-review`)) return;

  if (source.includes("  allowReview = false,")) {
    source = replaceRequired(
      source,
      `  agentDirectory = [],\n  externalCaseDetailCases = [],`,
      `  agentDirectory = [],\n  externalCaseDetailCases = [],\n  externalRequestId,\n  onOpenRequestWorkspace,`,
      "Extended Appeal Review workspace props"
    );
    source = replaceRequired(
      source,
      `  externalCaseDetailCases?: any[];\n  allowReview?: boolean;`,
      `  externalCaseDetailCases?: any[];\n  externalRequestId?: string;\n  onOpenRequestWorkspace?: (requestId: string, caseId: string) => void;\n  allowReview?: boolean;\n  // ${marker}-review`,
      "Extended Appeal Review workspace types"
    );
  } else {
  source = replaceRequired(
    source,
    `  currentUser,\n  agentDirectory,\n  externalCaseDetailCases,\n  onTasksChanged,\n}: {\n  currentUser: any;\n  agentDirectory?: CaseAgentDirectoryEntry[];\n  externalCaseDetailCases?: any[];\n  onTasksChanged?: () => void;`,
    `  currentUser,\n  agentDirectory,\n  externalCaseDetailCases,\n  externalRequestId,\n  onOpenRequestWorkspace,\n  onTasksChanged,\n}: {\n  currentUser: any;\n  agentDirectory?: CaseAgentDirectoryEntry[];\n  externalCaseDetailCases?: any[];\n  externalRequestId?: string;\n  onOpenRequestWorkspace?: (requestId: string, caseId: string) => void;\n  onTasksChanged?: () => void;\n  // ${marker}-review`,
    "Appeal Review workspace props"
  );
  }

  if (source.includes('  const standaloneRequestId = useMemo(() => {')) {
    source = replaceRequired(source,
      `  const standaloneRequestId = useMemo(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("requestId") || "";
  }, []);`,
      `  const standaloneRequestId = String(externalRequestId || "").trim();`,
      "workspace request id source");
  } else if (!source.includes('  const standaloneRequestId =')) {
    source = replaceRequired(source,
      '  const [listTab, setListTab] = useState<AppealListTab>("pending");',
      '  const standaloneRequestId = String(externalRequestId || "").trim();\n  const [listTab, setListTab] = useState<AppealListTab>("pending");',
      "fallback workspace request id source");
  }

  // A case workspace must open the actual review form, not the informational preview.
  // v55 gates that form behind detailRequestId; an independently opened workspace
  // has a request ID but no Action-button click to populate that local state.
  source = replaceRequired(
    source,
    `  const isReviewDetailOpen = Boolean(selectedRequest && detailRequestId === selectedRequest.requestId);`,
    `  const isReviewDetailOpen = Boolean(selectedRequest && (
    detailRequestId === selectedRequest.requestId ||
    (standaloneRequestId && selectedRequest.requestId === standaloneRequestId)
  ));`,
    "workspace opens full Appeal Review detail"
  );

  source = replaceRequired(
    source,
    `                              openAppealReviewTab(item);`,
    `                              onOpenRequestWorkspace?.(item.requestId, item.caseId);`,
    "Case ID internal workspace action"
  );

  // Remove the four KPI cards above the Appeal Cases workspace.
  const summaryStartToken = `        <div className="grid gap-4 border-b border-violet-100 p-5 md:grid-cols-4">`;
  const summaryStart = source.indexOf(summaryStartToken);
  const workspaceGridToken = `        <div\n          className={standaloneRequestId`;
  const workspaceGrid = source.indexOf(workspaceGridToken, summaryStart);
  if (summaryStart < 0 || workspaceGrid < 0) {
    throw new Error("Appeal Review v59: summary cards/workspace grid anchors not found.");
  }
  source = source.slice(0, summaryStart) + source.slice(workspaceGrid);

  // Status in Information is text-only but follows the status color.
  source = replaceRequired(
    source,
    `<div className="grid grid-cols-[155px_minmax(0,1fr)] gap-4 py-3 text-sm"><div className="font-bold text-slate-500">Status</div><div className="font-semibold text-slate-900">{selectedRequest.status || "-"}</div></div>`,
    `<div className="grid grid-cols-[155px_minmax(0,1fr)] gap-4 py-3 text-sm"><div className="font-bold text-slate-500">Status</div><div className={"font-extrabold " + (selectedRequest.lastAdditionalStatus === "Pending (Additional)" ? "text-amber-700" : selectedRequest.lastAdditionalStatus === "Expired (Additional)" ? "text-orange-700" : selectedRequest.lastAdditionalStatus === "Cancelled (Additional)" ? "text-slate-600" : selectedRequest.status === "Approved" ? "text-emerald-700" : selectedRequest.status === "Pending" ? "text-amber-700" : selectedRequest.status === "Rejected" ? "text-rose-700" : selectedRequest.status === "Reset" ? "text-sky-700" : "text-slate-900")}>{selectedRequest.lastAdditionalStatus || selectedRequest.status || "-"}</div></div>`,
    "Information status color"
  );

  source = source.replace(
    `Select a row for Information • Click Case ID to open Appeal Review in a new tab`,
    `Select a row for Information • Click Case ID to open a workspace tab`
  );
  source = source.replace(
    `title="Open Appeal Review in new tab"`,
    `title="Open Appeal Review workspace tab"`
  );

  fs.writeFileSync(reviewPath, source, "utf8");
}

function patchAppWorkspaceTabs() {
  let source = fs.readFileSync(appPath, "utf8");
  if (source.includes(`// ${marker}-app`)) return;

  source = replaceRequired(
    source,
    `type CaseWorkspaceTabKey = \`case:\${string}\`;\ntype WorkspaceTabKey = AppTab | "case-detail" | CaseWorkspaceTabKey;`,
    `type CaseWorkspaceTabKey = \`case:\${string}\`;\ntype AppealReviewWorkspaceTabKey = \`appeal-review:\${string}\`;\ntype WorkspaceTabKey = AppTab | "case-detail" | CaseWorkspaceTabKey | AppealReviewWorkspaceTabKey;`,
    "workspace tab type"
  );

  const helperAnchor = `function normalizeWorkspaceTabKey(value: unknown): WorkspaceTabKey | "" {`;
  const helperBlock = `function buildAppealReviewWorkspaceKey(requestId: string, caseId: string): AppealReviewWorkspaceTabKey {\n  return \`appeal-review:\${encodeURIComponent(String(requestId || "").trim())}|\${encodeURIComponent(String(caseId || "").trim())}\` as AppealReviewWorkspaceTabKey;\n}\n\nfunction parseAppealReviewWorkspaceKey(value: unknown) {\n  const normalized = String(value || "");\n  if (!normalized.startsWith("appeal-review:")) return { requestId: "", caseId: "" };\n  const payload = normalized.slice("appeal-review:".length);\n  const separatorIndex = payload.indexOf("|");\n  const encodedRequestId = separatorIndex >= 0 ? payload.slice(0, separatorIndex) : payload;\n  const encodedCaseId = separatorIndex >= 0 ? payload.slice(separatorIndex + 1) : "";\n  try {\n    return {\n      requestId: decodeURIComponent(encodedRequestId || ""),\n      caseId: decodeURIComponent(encodedCaseId || ""),\n    };\n  } catch {\n    return { requestId: encodedRequestId, caseId: encodedCaseId };\n  }\n}\n\nfunction isAppealReviewWorkspaceTabKey(value: unknown): value is AppealReviewWorkspaceTabKey {\n  return String(value || "").startsWith("appeal-review:") && Boolean(parseAppealReviewWorkspaceKey(value).requestId);\n}\n\n// ${marker}-app\n\n`;
  source = replaceRequired(source, helperAnchor, helperBlock + helperAnchor, "Appeal workspace helpers");

  source = replaceRequired(
    source,
    `  if (isCaseWorkspaceTabKey(normalized)) return normalized as CaseWorkspaceTabKey;\n  return VALID_WORKSPACE_TAB_KEYS.has(normalized as AppTab | "case-detail")`,
    `  if (isCaseWorkspaceTabKey(normalized)) return normalized as CaseWorkspaceTabKey;\n  if (isAppealReviewWorkspaceTabKey(normalized)) return normalized as AppealReviewWorkspaceTabKey;\n  return VALID_WORKSPACE_TAB_KEYS.has(normalized as AppTab | "case-detail")`,
    "normalize Appeal workspace tab"
  );

  source = replaceRequired(
    source,
    `      retained.add(\n        workspaceKey === "case-detail" || isCaseWorkspaceTabKey(workspaceKey)\n          ? "dashboard"\n          : workspaceKey\n      );`,
    `      retained.add(\n        workspaceKey === "case-detail" || isCaseWorkspaceTabKey(workspaceKey)\n          ? "dashboard"\n          : isAppealReviewWorkspaceTabKey(workspaceKey)\n            ? "appeal-requests"\n            : workspaceKey as AppTab\n      );`,
    "retained Appeal Review workspace"
  );

  source = replaceRequired(
    source,
    `  const activateWorkspaceTab = useCallback((workspaceKey: WorkspaceTabKey) => {\n    if (isCaseWorkspaceTabKey(workspaceKey)) {`,
    `  const activateWorkspaceTab = useCallback((workspaceKey: WorkspaceTabKey) => {\n    if (isAppealReviewWorkspaceTabKey(workspaceKey)) {\n      navigateToTab("appeal-requests", {\n        workspaceKey,\n        params: { requestId: "" },\n      });\n      return;\n    }\n\n    if (isCaseWorkspaceTabKey(workspaceKey)) {`,
    "activate Appeal Review workspace"
  );

  source = replaceRequired(
    source,
    `              const label = isCaseWorkspaceTabKey(workspaceKey)\n                ? parseCaseWorkspaceKey(workspaceKey).caseId\n                : WORKSPACE_TAB_LABELS[workspaceKey];`,
    `              const label = isCaseWorkspaceTabKey(workspaceKey)\n                ? parseCaseWorkspaceKey(workspaceKey).caseId\n                : isAppealReviewWorkspaceTabKey(workspaceKey)\n                  ? (parseAppealReviewWorkspaceKey(workspaceKey).caseId || "Appeal Review")\n                  : WORKSPACE_TAB_LABELS[workspaceKey as AppTab | "case-detail"];`,
    "Appeal workspace tab label"
  );

  const reviewWorkspacePropsAnchor = `            externalCaseDetailCases={dashboardEffectiveCases || []}\n`;
  const reviewWorkspaceProps = `            externalCaseDetailCases={dashboardEffectiveCases || []}
            externalRequestId={isAppealReviewWorkspaceTabKey(activeWorkspaceTab) ? parseAppealReviewWorkspaceKey(activeWorkspaceTab).requestId : ""}
            onReviewSaved={(requestId) => {
              if (parseAppealReviewWorkspaceKey(activeWorkspaceTab).requestId === requestId) {
                closeWorkspaceTabRef.current(activeWorkspaceTab);
              }
            }}
            onOpenRequestWorkspace={(requestId, caseId) => {
              const workspaceKey = buildAppealReviewWorkspaceKey(requestId, caseId);
              navigateToTab("appeal-requests", {
                workspaceKey,
                params: { requestId: "" },
              });
            }}
`;
  source = replaceRequired(source, reviewWorkspacePropsAnchor, reviewWorkspaceProps, "Appeal Review workspace wiring");

  fs.writeFileSync(appPath, source, "utf8");
}

patchAppealReviewComponent();
patchAppWorkspaceTabs();
console.log("Appeal Review v59 applied: summary cards removed, Case ID opens an internal workspace tab, and Information status uses status colors.");
