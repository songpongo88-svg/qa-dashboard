import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appealPath = path.join(root, "src", "AppealMockup.tsx");
const appealRequestsPath = path.join(root, "src", "AppealRequestsMockup.tsx");
const appealStorePath = path.join(root, "src", "appealStore.ts");
const marker = "appeal-reviewer-loading-fix-v64";

function replaceRequired(source, before, after, label) {
  if (!source.includes(before)) {
    throw new Error(`Appeal v64 missing anchor: ${label}`);
  }
  return source.replace(before, after);
}

function patchAppealMockup() {
  let source = fs.readFileSync(appealPath, "utf8");
  if (source.includes(`// ${marker}-mockup`)) return;

  source = replaceRequired(
    source,
    `import { richTextToPlainText } from "./richText";`,
    `import { richTextToPlainText } from "./richText";\nimport { fetchStoredUserProfiles } from "./userRoleStore";\n// ${marker}-mockup`,
    "AppealMockup user profile import"
  );

  source = replaceRequired(
    source,
    `        const firebaseMapped: AppealCaseItem[] = [];\n        let firebaseLoadError = "";`,
    `        // Show the static appeal workbook immediately. Firebase is an enhancement, not a reason to block the whole page.\n        const initialReviewedCases = collapseAppealRowsToLatest(mapped).sort(\n          (a, b) => b.appealTimestampRank - a.appealTimestampRank\n        );\n        setAllCases(initialReviewedCases);\n        setReviewedSourceInfo({\n          staticCount: initialReviewedCases.length,\n          firebaseCount: 0,\n          error: "",\n        });\n        setIsLoading(false);\n\n        const reviewerNameByUsername = new Map<string, string>();\n        try {\n          const profiles = await Promise.race([\n            fetchStoredUserProfiles(),\n            new Promise<any[]>((_, reject) =>\n              window.setTimeout(() => reject(new Error("User profile lookup timeout")), 5000)\n            ),\n          ]);\n          profiles.forEach((profile: any) => {\n            const username = String(profile?.username || "").trim().toLowerCase();\n            const fullName = canonicalizeAgentName(profile?.agentName || profile?.displayName || "");\n            if (username && fullName) reviewerNameByUsername.set(username, fullName);\n          });\n        } catch (profileError) {\n          console.warn("Appeal reviewer profile lookup skipped", profileError);\n        }\n\n        const resolveReviewerFullName = (usernameValue: unknown, rawNameValue: unknown) => {\n          const username = String(usernameValue || "").trim();\n          const profileName = reviewerNameByUsername.get(username.toLowerCase()) || "";\n          if (profileName) return profileName;\n\n          const currentUsername = String(currentUser?.username || "").trim().toLowerCase();\n          if (username && currentUsername && username.toLowerCase() === currentUsername) {\n            const currentCandidates = [currentUser?.agentName, currentUser?.displayName]\n              .map((value) => canonicalizeAgentName(value || ""))\n              .filter(Boolean)\n              .sort((a, b) => b.split(/\\s+/).length - a.split(/\\s+/).length);\n            const currentFullName = currentCandidates.find((value) => value.split(/\\s+/).length >= 2);\n            if (currentFullName) return currentFullName;\n          }\n\n          const rawName = canonicalizeAgentName(rawNameValue || "");\n          if (rawName && rawName.split(/\\s+/).length >= 2) return rawName;\n          // Do not guess the historical reviewer. If reviewer identity is absent,
          // keep it empty so the PDF cannot attribute the review to the wrong QA.
          return rawName || username || "-";\n        };\n\n        const firebaseMapped: AppealCaseItem[] = [];\n        let firebaseLoadError = "";`,
    "AppealMockup non-blocking initial render and reviewer profile map"
  );

  // Keep the complete event list, including additional Actions, when adding
  // the existing timeout to an unpatched Appeal Cases component.
  const appealLoad = source.match(/const appealEvents = \(await (fetchAppealEvents\([\s\S]*?\n          \))\) as UsageLogEvent\[\];/);
  if (!appealLoad) throw new Error("Appeal v64 missing anchor: AppealMockup Firebase timeout");
  source = source.replace(appealLoad[0], `const appealEvents = (await Promise.race([
            ${appealLoad[1]},
            new Promise<UsageLogEvent[]>((_, reject) =>
              window.setTimeout(() => reject(new Error("Firebase appeal load timeout after 8 seconds")), 8000)
            ),
          ])) as UsageLogEvent[];`);

  source = replaceRequired(
    source,
    `            const reviewedByName = String(\n              request.reviewedByUsername || request.reviewedBy || ""\n            ).trim();`,
    `            const reviewedByName = resolveReviewerFullName(\n              request.reviewedByUsername || "",\n              request.reviewedBy || ""\n            );`,
    "AppealMockup reviewer full-name resolution"
  );

  fs.writeFileSync(appealPath, source, "utf8");
}

function patchAppealRequests() {
  let source = fs.readFileSync(appealRequestsPath, "utf8");
  if (source.includes(`// ${marker}-requests`)) return;

  source = replaceRequired(
    source,
    `          reviewedAt: new Date().toISOString(),\n          topics: topicsForReview,`,
    `          reviewedAt: new Date().toISOString(),\n          reviewedBy: String(\n            currentUser?.agentName || currentUser?.displayName || currentUser?.username || ""\n          ).trim(),\n          reviewedByUsername: String(currentUser?.username || "").trim(),\n          // ${marker}-requests\n          topics: topicsForReview,`,
    "AppealRequests reviewer identity details"
  );

  fs.writeFileSync(appealRequestsPath, source, "utf8");
}

function patchAppealStore() {
  let source = fs.readFileSync(appealStorePath, "utf8");
  if (source.includes(`// ${marker}-store`)) return;

  source = replaceRequired(
    source,
    `  const fullReviewerName = canonicalizeAgentName(user.agentName || user.displayName);`,
    `  const reviewerNameCandidates = [user.agentName, user.displayName]\n    .map((value) => canonicalizeAgentName(value || ""))\n    .filter(Boolean)\n    .sort((a, b) => b.split(/\\s+/).length - a.split(/\\s+/).length);\n  const fullReviewerName = reviewerNameCandidates[0] || canonicalizeAgentName(user.username || "");\n  // ${marker}-store`,
    "appealStore full reviewer selection"
  );

  source = replaceRequired(
    source,
    `      agent_name: canonicalizeAgentName(user.agentName),`,
    `      agent_name: fullReviewerName,`,
    "appealStore agent_name"
  );

  fs.writeFileSync(appealStorePath, source, "utf8");
}


function patchBoundedAppealLoading() {
  let source = fs.readFileSync(appealPath, "utf8");
  if (source.includes("// appeal-bounded-loading-v65")) return;
  source = replaceRequired(source, "import { richTextToPlainText } from \"./richText\";", "import { richTextToPlainText } from \"./richText\";\nimport { firestoreReadWaitMs, isFirestoreQuotaError } from \"./firestoreReadPolicy\";\n// appeal-bounded-loading-v65", "quota policy import");
  source = replaceRequired(source, "export default function AppealMockup({", "async function appealLoadDeadline<T>(work: Promise<T>, ms: number, label: string): Promise<T> {\n  let timer: ReturnType<typeof setTimeout> | undefined;\n  try {\n    return await Promise.race([\n      work,\n      new Promise<T>((_, reject) => {\n        timer = setTimeout(() => reject(new Error(label + \" timeout\")), ms);\n      }),\n    ]);\n  } finally {\n    if (timer !== undefined) clearTimeout(timer);\n  }\n}\n\nexport default function AppealMockup({", "bounded request helper");
  source = replaceRequired(source, "  const [allCases, setAllCases] = useState<AppealCaseItem[]>([]);", "  const [rawAppealCases, setAllCases] = useState<AppealCaseItem[]>([]);\n  // Case Detail date updates are a view projection, not a network reload trigger.\n  const allCases = useMemo(\n    () => rawAppealCases.map((item) => applyCaseDetailDateSource(item, externalCaseDetailCases || [])),\n    [rawAppealCases, externalCaseDetailCases]\n  );\n  // Compare actual directory content rather than a changing array reference.\n  const agentDirectoryKey = JSON.stringify(agentDirectory || []);", "separate Case Detail dates from network loads");
  source = replaceRequired(source, "  const [isLoading, setIsLoading] = useState(true);", "  const [isLoading, setIsLoading] = useState(true);\n  const [isRefreshing, setIsRefreshing] = useState(false);\n  const [retryableLoadError, setRetryableLoadError] = useState(false);\n  const hasDisplayedAppeals = React.useRef(false);\n  const hasCompleteAppeals = React.useRef(false);\n  const refreshInProgress = React.useRef(false);\n  const retryCount = React.useRef(0);", "refresh state");
  source = replaceRequired(source, "  useEffect(() => {\n    const loadWorkbook = async () => {\n      try {\n        setIsLoading(true);\n        setLoadError(\"\");", "  const requestAppealRefresh = () => {\n    if (refreshInProgress.current) return;\n    refreshInProgress.current = true;\n    setAppealReloadKey((current) => current + 1);\n  };\n\n  useEffect(() => {\n    let disposed = false;\n    const controller = new AbortController();\n    const loadWorkbook = async () => {\n      try {\n        refreshInProgress.current = true;\n        setIsRefreshing(true);\n        setRetryableLoadError(false);\n        if (!hasDisplayedAppeals.current) setIsLoading(true);\n        setLoadError(\"\");", "single flight and cancellation");
  source = replaceRequired(source, "        const [rawResponse, appealResponse] = await Promise.all([\n          fetch(\"/QA_RawData_March-May2026.xlsx\"),\n          fetch(\"/Appleal ROWDATA.xlsx\"),\n        ]);\n\n        if (!rawResponse.ok) throw new Error(\"เนเธกเนเธเธเนเธเธฅเน QA_RawData_March-May2026.xlsx เนเธเนเธเธฅเน€เธ”เธญเธฃเน public\");\n        if (!appealResponse.ok)\n          throw new Error(\"เนเธกเนเธเธเนเธเธฅเน Appleal ROWDATA.xlsx เนเธเนเธเธฅเน€เธ”เธญเธฃเน public\");\n\n        const rawBuffer = await rawResponse.arrayBuffer();\n", "        const readWorkbook = async (url: string) => {\n          const response = await fetch(url, { signal: controller.signal });\n          if (!response.ok) throw new Error(\"โหลดไฟล์ \" + url + \" ไม่สำเร็จ (\" + response.status + \")\");\n          return response.arrayBuffer();\n        };\n        const [rawBuffer, appealBuffer] = await appealLoadDeadline(Promise.all([\n          readWorkbook(\"/QA_RawData_March-May2026.xlsx\"),\n          readWorkbook(\"/Appleal ROWDATA.xlsx\"),\n        ]), 15000, \"Appeal workbook\");\n        if (disposed) return;\n", "bounded workbook download and body");
  source = replaceRequired(source, "        const appealBuffer = await appealResponse.arrayBuffer();\n", "", "remove redundant body read");
  source = replaceRequired(source, "        setAllCases(initialReviewedCases);\n        setReviewedSourceInfo({\n          staticCount: initialReviewedCases.length,\n          firebaseCount: 0,\n          error: \"\",\n        });\n        setIsLoading(false);", "        if (disposed) return;\n        if (!hasDisplayedAppeals.current) {\n          setAllCases(initialReviewedCases);\n          setReviewedSourceInfo({\n            staticCount: initialReviewedCases.length,\n            firebaseCount: 0,\n            error: \"กำลังอัปเดตผลอุทธรณ์จาก Firebase\",\n          });\n          hasDisplayedAppeals.current = true;\n        }\n        setIsLoading(false);", "retain mounted view while refreshing");
  source = replaceRequired(source, "        const firebaseMapped: AppealCaseItem[] = [];\n        let firebaseLoadError = \"\";", "        if (disposed) return;\n        const firebaseMapped: AppealCaseItem[] = [];\n        let firebaseLoadError = \"\";\n        let transientFirebaseError = false;", "live status");
  source = replaceRequired(source, "          ])) as UsageLogEvent[];\n\n          const firebaseAppealRequests", "          ])) as UsageLogEvent[];\n          if (disposed) return;\n\n          const firebaseAppealRequests", "ignore late results");
  source = replaceRequired(source, "        } catch (firebaseError) {\n          console.warn(\"Load Firebase appeal events failed\", firebaseError);", "        } catch (firebaseError) {\n          if (disposed) return;\n          console.warn(\"Load Firebase appeal events failed\", firebaseError);\n          const errorText = String((firebaseError as { code?: string })?.code || \"\") + \" \" +\n            String((firebaseError as Error)?.message || firebaseError);\n          transientFirebaseError = isFirestoreQuotaError(firebaseError) ||\n            /timeout|network|offline|unavailable|deadline.exceeded/i.test(errorText);\n          if (/permission.denied|unauthenticated/i.test(errorText)) transientFirebaseError = false;", "classify transient errors without bypassing permissions");
  source = replaceRequired(source, "        setAllCases(\n          reviewedCases.map((item) => applyCaseDetailDateSource(item, externalCaseDetailCases || []))\n        );\n        setReviewedSourceInfo({\n          staticCount: staticCasesWithoutFirebaseDuplicate.length,\n          firebaseCount: firebaseMapped.length,\n          error: firebaseLoadError,\n        });\n      } catch (error: any) {\n        console.error(error);\n        setLoadError(error?.message || \"โหลดไฟล์ Excel ไม่สำเร็จ\");\n      } finally {\n        setIsLoading(false);\n      }\n    };\n\n    loadWorkbook();\n  }, [appealReloadKey, agentDirectory, externalCaseDetailCases]);", "        if (disposed) return;\n        if (firebaseLoadError && transientFirebaseError && hasCompleteAppeals.current) {\n          setReviewedSourceInfo((previous) => ({\n            ...previous,\n            error: \"แสดงข้อมูลล่าสุดที่โหลดสำเร็จ • \" + firebaseLoadError,\n          }));\n        } else {\n          setAllCases(reviewedCases);\n          setReviewedSourceInfo({\n            staticCount: staticCasesWithoutFirebaseDuplicate.length,\n            firebaseCount: firebaseMapped.length,\n            error: firebaseLoadError ? \"แสดงเฉพาะข้อมูลย้อนหลัง • \" + firebaseLoadError : \"\",\n          });\n          hasCompleteAppeals.current = !firebaseLoadError;\n        }\n        hasDisplayedAppeals.current = true;\n        setRetryableLoadError(transientFirebaseError);\n        if (!firebaseLoadError) retryCount.current = 0;\n      } catch (error: any) {\n        if (disposed) return;\n        console.error(error);\n        if (hasDisplayedAppeals.current) {\n          setReviewedSourceInfo((previous) => ({\n            ...previous,\n            error: \"อัปเดตไม่สำเร็จ แสดงข้อมูลเดิม • \" + (error?.message || \"โหลดไฟล์ Excel ไม่สำเร็จ\"),\n          }));\n        } else {\n          setLoadError(error?.message || \"โหลดไฟล์ Excel ไม่สำเร็จ\");\n        }\n      } finally {\n        controller.abort();\n        if (!disposed) {\n          refreshInProgress.current = false;\n          setIsLoading(false);\n          setIsRefreshing(false);\n        }\n      }\n    };\n\n    void loadWorkbook();\n    return () => {\n      disposed = true;\n      controller.abort();\n      refreshInProgress.current = false;\n    };\n  }, [appealReloadKey, agentDirectoryKey]);\n\n  useEffect(() => {\n    if (!retryableLoadError || isRefreshing) return;\n    const delay = Math.max(\n      Math.min(300000, 60000 * 2 ** Math.min(retryCount.current, 3)),\n      firestoreReadWaitMs() + 1000\n    );\n    const eligibleAt = Date.now() + delay;\n    let timer: ReturnType<typeof setTimeout> | undefined;\n    const retry = () => {\n      if (timer !== undefined) clearTimeout(timer);\n      const wait = Math.max(eligibleAt - Date.now(), firestoreReadWaitMs());\n      const visible = document.visibilityState === \"visible\" &&\n        Boolean(document.querySelector('[data-retained-workspace-tab=\"appeal\"][aria-hidden=\"false\"]'));\n      if (wait > 0 || !visible || navigator.onLine === false || refreshInProgress.current) {\n        timer = setTimeout(retry, Math.max(1000, wait > 0 ? wait : 60000));\n        return;\n      }\n      retryCount.current += 1;\n      requestAppealRefresh();\n    };\n    timer = setTimeout(retry, delay);\n    window.addEventListener(\"online\", retry);\n    window.addEventListener(\"focus\", retry);\n    return () => {\n      if (timer !== undefined) clearTimeout(timer);\n      window.removeEventListener(\"online\", retry);\n      window.removeEventListener(\"focus\", retry);\n    };\n  }, [retryableLoadError, isRefreshing, appealReloadKey]);", "finish load, preserve authorized mounted data, bounded retry");
  source = replaceRequired(source, "        <div className=\"mt-2 text-sm\">{loadError}</div>", "        <div className=\"mt-2 text-sm\">{loadError}</div>\n        <button type=\"button\" onClick={requestAppealRefresh} disabled={isRefreshing}\n          className=\"mt-4 rounded-xl bg-violet-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-60\">\n          ลองใหม่\n        </button>", "retry after initial workbook error");
  // Newer Appeal Cases layouts omit the legacy manual refresh button.
  // Keep its single-flight behavior when that button is still present.
  const legacyRefreshHandler = "onClick={() => setAppealReloadKey((current) => current + 1)}";
  const layoutOmitsLegacyRefresh = source.includes("// appeal-dashboard-layout-v34") &&
    !source.includes(legacyRefreshHandler) && !source.includes("Refresh Appeals");
  if (!layoutOmitsLegacyRefresh) {
    source = replaceRequired(
      source,
      "            " + legacyRefreshHandler + "\n            className=\"rounded-xl bg-violet-700 px-4 py-2 text-xs font-black text-white transition hover:bg-violet-800\"\n          >\n            Refresh Appeals",
      "            onClick={requestAppealRefresh}\n            disabled={isRefreshing}\n            className=\"rounded-xl bg-violet-700 px-4 py-2 text-xs font-black text-white transition hover:bg-violet-800 disabled:cursor-wait disabled:opacity-60\"\n          >\n            {isRefreshing ? \"Refreshing Appeals...\" : \"Refresh Appeals\"}",
      "disable duplicate refresh"
    );
  }
  fs.writeFileSync(appealPath, source, "utf8");
}

patchAppealMockup();
patchBoundedAppealLoading();
patchAppealRequests();
patchAppealStore();
console.log("Patched Appeal reviewer full-name resolution and non-blocking Firebase loading.");
