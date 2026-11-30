import { useEvaluationActivity, EvaluationActivityUnavailable } from "./EvaluationActivityContext";
import { evaluationActivityMonth, evaluationScopeHold } from "./evaluationActivity";
import { assertEvaluationScopeComplete } from "./evaluationEditingStore";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { fetchStoredEvaluations, excludeTestEvaluations, isNoCaseEvaluation, StoredEvaluation } from "./evaluationStore";
import { getIncentiveByScore, scoreToGrade } from "./lib/scoreIncentivePolicy";
import PageHero from "./PageHero";

type CurrentUser = { username: string; displayName: string; role: string; agentName: string };
type PresentationMockupProps = {
  currentUser: CurrentUser;
  roleScopedAgentNames?: string[];
  dataRefreshKey?: number;
  reportCenter?: boolean;
  reportExportOnly?: boolean;
};
type WeekBucket = { key: string; label: string; start: Date; end: Date; cases: StoredEvaluation[] };
type TopicRow = { id: string; code: string; title: string; score: number; max: number; percent: number; cases: number };
type TagRate = { name: string; count: number; percent: number };
type TopicComparison = {
  id: string;
  code: string;
  title: string;
  previousPercent: number;
  currentPercent: number;
  changePercent: number | null;
  tags: TagRate[];
};

const COLORS = {
  navy: "142B4D", purple: "5B35C9", purpleDark: "4A178B", purpleSoft: "F6F3FD",
  purpleLight: "9C7CE7", green: "009B76", red: "C23B5A", panel: "F6F6FB",
  border: "DCE3EE", muted: "596D8B", white: "FFFFFF",
};
const TOPIC_COLORS = [
  { background: "F5F1FD", accent: "7444EA" },
  { background: "EFF4FF", accent: "386FF3" },
  { background: "EEFAF6", accent: "009D80" },
  { background: "FFF8E9", accent: "DE920C" },
];
const ERROR_TAG_LIMIT = 6;
const errorTagFootnote = (total: number) => `สัดส่วนข้อผิดพลาด (%) = จำนวนเคสที่พบ QA Tag แต่ละประเภท ÷ เคสที่ประเมินทั้งหมด (${total} เคส) × 100 | 1 เคสพบได้หลายประเภท | % การเปลี่ยนแปลงเทียบสัปดาห์ก่อน`;
const KPI_TARGET = 85;
const MONTHLY_CASE_TARGET = 10;

function clean(value: unknown) { return String(value ?? "").replace(/\s+/g, " ").trim(); }
function normalizeText(value: string) { return clean(value).toLowerCase(); }
function agentKey(value: string) { return normalizeText(value).replace(/[^a-z0-9ก-๙]/gi, ""); }

function parseAuditDate(value: string) {
  const text = clean(value);
  if (!text) return null;
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slash) return new Date(Number(slash[3]), Number(slash[2]) - 1, Number(slash[1]));
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
function startOfWeek(date: Date) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  copy.setDate(copy.getDate() + (day === 0 ? -6 : 1 - day));
  copy.setHours(0, 0, 0, 0);
  return copy;
}
function addDays(date: Date, days: number) { const copy = new Date(date); copy.setDate(copy.getDate() + days); return copy; }
function formatIsoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function formatMonthKey(date: Date) { return formatIsoDate(date).slice(0, 7); }
function formatThaiShortDate(date: Date) { return date.toLocaleDateString("th-TH", { day: "2-digit", month: "short", year: "numeric" }); }
function formatWeekLabel(start: Date, end: Date) { return `${formatThaiShortDate(start)} - ${formatThaiShortDate(end)}`; }
function scoreOf(item: StoredEvaluation) { const score = Number(item.finalScore); return Number.isFinite(score) ? score : 0; }
function avgScore(items: StoredEvaluation[]) { return items.length ? items.reduce((sum, item) => sum + scoreOf(item), 0) / items.length : 0; }
function percentOf(score: number, max: number) { return max > 0 ? Math.max(0, Math.min(100, (score / max) * 100)) : 0; }
function truncateText(text: string, max = 48) { const value = clean(text); return value.length <= max ? value : `${value.slice(0, max - 1).trim()}…`; }
function caseAgentName(item: StoredEvaluation) { return clean(item.targetDisplayName || item.agentName || item.targetUsername) || "ไม่ระบุ Agent"; }
function caseTeamName(item: StoredEvaluation) {
  const preview = item.rawDataPreview || {};
  return clean(preview.Team || preview["Team Name"] || preview["Agent Team"] || preview["ทีม"] || "Unassigned Team");
}
function reviewStatusOf(item: StoredEvaluation) {
  const preview = item.rawDataPreview || {};
  const raw = [preview["Review Status"], preview["Latest Appeal Status"], preview["Data Source"], preview["Appeal Status"]].map(clean).join(" ").toLowerCase();
  return /revised|appeal[_\s-]?approved|approved appeal/.test(raw) ? "Revised" : "Original";
}

function buildWeekBuckets(cases: StoredEvaluation[]) {
  const map = new Map<string, WeekBucket>();
  cases.forEach((item) => {
    const date = parseAuditDate(item.auditDate || item.submittedAt || item.createdAt || "");
    if (!date) return;
    const start = startOfWeek(date);
    const end = addDays(start, 6);
    const key = formatIsoDate(start);
    const existing = map.get(key);
    if (existing) existing.cases.push(item);
    else map.set(key, { key, label: formatWeekLabel(start, end), start, end, cases: [item] });
  });
  return Array.from(map.values()).sort((left, right) => right.start.getTime() - left.start.getTime());
}
function topicKey(code: string, title: string) { return clean(code) || normalizeText(title); }
function topicOrder(code: string, title: string) { const match = `${code} ${title}`.match(/\d+/); return match ? Number(match[0]) : 999; }
function buildTopicRows(cases: StoredEvaluation[]) {
  const map = new Map<string, TopicRow>();
  cases.forEach((item) => (item.topics || []).forEach((topic) => {
    const title = clean(topic.title || topic.code) || "ไม่ระบุหัวข้อ";
    const code = clean(topic.code);
    const id = topicKey(code, title);
    const row = map.get(id) || { id, code, title, score: 0, max: 0, percent: 0, cases: 0 };
    row.score += Number(topic.score) || 0;
    row.max += Number(topic.max) || 0;
    row.cases += 1;
    row.percent = percentOf(row.score, row.max);
    map.set(id, row);
  }));
  return Array.from(map.values()).filter((row) => row.max > 0).sort((left, right) => topicOrder(left.code, left.title) - topicOrder(right.code, right.title));
}
function buildTagRates(cases: StoredEvaluation[], topicId: string) {
  const counts = new Map<string, { name: string; count: number }>();
  cases.forEach((item) => {
    const topic = (item.topics || []).find((candidate) => topicKey(candidate.code, candidate.title) === topicId);
    if (!topic) return;
    // Only persisted QA error Tags, never inferred deduction subtopics.
    const seen = new Set<string>();
    (topic.issueTags || []).map(clean).filter(Boolean).forEach((name) => {
      const key = normalizeText(name);
      if (seen.has(key)) return;
      seen.add(key);
      const row = counts.get(key) || { name, count: 0 };
      row.count += 1;
      counts.set(key, row);
    });
  });
  return Array.from(counts.values()).map(({ name, count }) => ({ name, count, percent: cases.length ? (count / cases.length) * 100 : 0 })).sort((left, right) => right.count - left.count || left.name.localeCompare(right.name, "th"));
}
function buildTopicComparisons(currentCases: StoredEvaluation[], comparisonCases: StoredEvaluation[]) {
  const currentRows = buildTopicRows(currentCases);
  const comparisonRows = buildTopicRows(comparisonCases);
  const currentMap = new Map(currentRows.map((row) => [row.id, row]));
  const comparisonMap = new Map(comparisonRows.map((row) => [row.id, row]));
  const ids = Array.from(new Set([...currentRows.map((row) => row.id), ...comparisonRows.map((row) => row.id)]));
  return ids.map((id) => {
    const current = currentMap.get(id);
    const previous = comparisonMap.get(id);
    const currentPercent = current?.percent || 0;
    const previousPercent = previous?.percent || 0;
    return {
      id, code: current?.code || previous?.code || "", title: current?.title || previous?.title || "ไม่ระบุหัวข้อ",
      previousPercent, currentPercent,
      changePercent: previousPercent > 0 ? ((currentPercent - previousPercent) / previousPercent) * 100 : null,
      tags: buildTagRates(currentCases, id),
    } satisfies TopicComparison;
  }).sort((left, right) => topicOrder(left.code, left.title) - topicOrder(right.code, right.title)).slice(0, 4);
}
function gradeMix(cases: StoredEvaluation[], monthKey: string) {
  const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, F: 0, G: 0 };
  cases.forEach((item) => {
    const grade = clean(item.grade).toUpperCase() || scoreToGrade(scoreOf(item), monthKey, item.criticalError);
    counts[grade] = (counts[grade] || 0) + 1;
  });
  return counts;
}
function totalIncentive(cases: StoredEvaluation[], monthKey: string) {
  const groups = new Map<string, StoredEvaluation[]>();
  cases.forEach((item) => { const agent = caseAgentName(item); groups.set(agent, [...(groups.get(agent) || []), item]); });
  return Array.from(groups.values()).reduce((sum, rows) => rows.length < MONTHLY_CASE_TARGET ? sum : sum + getIncentiveByScore(avgScore(rows), monthKey, rows.some((row) => row.criticalError)).cash, 0);
}
// Report-only horizontal Robinhood mark, from the existing approved November report.
const QA_REPORT_LOGO = "data:image/png;base64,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";

export default function PresentationMockup({ currentUser, roleScopedAgentNames, dataRefreshKey = 0, reportCenter = false, reportExportOnly = false }: PresentationMockupProps) {
  const evaluationActivity = useEvaluationActivity();
  const [evaluations, setEvaluations] = useState<StoredEvaluation[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [selectedWeekKey, setSelectedWeekKey] = useState("");
  const [comparisonWeekKey, setComparisonWeekKey] = useState("");
  const [selectedTeam, setSelectedTeam] = useState("all");
  const [selectedAgent, setSelectedAgent] = useState("all");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErrorMessage("");
    fetchStoredEvaluations(1000).then((rows) => { if (alive) setEvaluations(excludeTestEvaluations(rows).filter((item) => !isNoCaseEvaluation(item))); }).catch((error) => {
      console.warn("Load presentation evaluations failed", error);
      if (alive) setErrorMessage("โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [dataRefreshKey]);

  const roleScopedEvaluations = useMemo(() => {
    if (!roleScopedAgentNames?.length) return evaluations;
    const allowed = new Set(roleScopedAgentNames.map(agentKey).filter(Boolean));
    return allowed.size ? evaluations.filter((item) => [item.agentName, item.targetDisplayName, item.targetUsername].map(agentKey).some((name) => allowed.has(name))) : evaluations;
  }, [evaluations, roleScopedAgentNames]);
  const weekBuckets = useMemo(() => buildWeekBuckets(roleScopedEvaluations), [roleScopedEvaluations]);
  useEffect(() => { if (!selectedWeekKey && weekBuckets[0]) setSelectedWeekKey(weekBuckets[0].key); }, [selectedWeekKey, weekBuckets]);
  useEffect(() => {
    const currentIndex = weekBuckets.findIndex((week) => week.key === selectedWeekKey);
    const suggested = weekBuckets[currentIndex + 1] || weekBuckets.find((week) => week.key !== selectedWeekKey);
    const valid = weekBuckets.some((week) => week.key === comparisonWeekKey && week.key !== selectedWeekKey);
    if (!valid) setComparisonWeekKey(suggested?.key || "");
  }, [comparisonWeekKey, selectedWeekKey, weekBuckets]);

  const teamOptions = useMemo<string[]>(() => Array.from(new Set<string>(roleScopedEvaluations.map(caseTeamName))).sort((a, b) => a.localeCompare(b, "th")), [roleScopedEvaluations]);
  const agentOptions = useMemo<string[]>(() => Array.from(new Set<string>(roleScopedEvaluations.filter((item) => selectedTeam === "all" || caseTeamName(item) === selectedTeam).map(caseAgentName))).sort((a, b) => a.localeCompare(b, "th")), [roleScopedEvaluations, selectedTeam]);
  useEffect(() => { if (selectedAgent !== "all" && !agentOptions.includes(selectedAgent)) setSelectedAgent("all"); }, [agentOptions, selectedAgent]);

  const selectedWeek = useMemo(() => weekBuckets.find((week) => week.key === selectedWeekKey), [selectedWeekKey, weekBuckets]);
  const comparisonWeek = useMemo(() => weekBuckets.find((week) => week.key === comparisonWeekKey), [comparisonWeekKey, weekBuckets]);
  const inScope = useCallback((item: StoredEvaluation) => (selectedTeam === "all" || caseTeamName(item) === selectedTeam) && (selectedAgent === "all" || caseAgentName(item) === selectedAgent), [selectedAgent, selectedTeam]);
  const currentCases = useMemo(() => (selectedWeek?.cases || []).filter(inScope), [inScope, selectedWeek]);
  const comparisonCases = useMemo(() => (comparisonWeek?.cases || []).filter(inScope), [comparisonWeek, inScope]);
  const currentAverage = avgScore(currentCases);
  const comparisonAverage = avgScore(comparisonCases);
  const weekChange = comparisonAverage > 0 ? ((currentAverage - comparisonAverage) / comparisonAverage) * 100 : null;
  const currentMonthKey = selectedWeek ? formatMonthKey(selectedWeek.start) : "";
  const overallGrade = scoreToGrade(currentAverage, currentMonthKey, currentCases.some((item) => item.criticalError));
  const agentCount = new Set(currentCases.map(caseAgentName)).size;
  const incentive = totalIncentive(currentCases, currentMonthKey);
  const reviewCounts = useMemo(() => { const revised = currentCases.filter((item) => reviewStatusOf(item) === "Revised").length; return { original: currentCases.length - revised, revised }; }, [currentCases]);
  const grades = useMemo(() => gradeMix(currentCases, currentMonthKey), [currentCases, currentMonthKey]);
  const topics = useMemo(() => buildTopicComparisons(currentCases, comparisonCases), [comparisonCases, currentCases]);
  const scoreAgents = useMemo(() => { const names = [...currentCases, ...comparisonCases].map(caseAgentName); return names.length ? Array.from(new Set(names)) : roleScopedAgentNames || []; }, [comparisonCases, currentCases, roleScopedAgentNames]);
  const scoreMonths = useMemo(() => Array.from(new Set([...currentCases, ...comparisonCases].map(evaluationActivityMonth).filter(Boolean))), [comparisonCases, currentCases]);
  const evaluationHold = evaluationScopeHold(evaluationActivity, scoreAgents, scoreMonths);
  const scopeLabel = selectedAgent !== "all" ? selectedAgent : selectedTeam !== "all" ? selectedTeam : "All Teams / All Agents";

  const handleExportPptx = useCallback(async () => {
    if (!selectedWeek || !comparisonWeek || !currentCases.length) return;
    try {
      setExporting(true);
      setStatusMessage("กำลังสร้าง PowerPoint...");
      await assertEvaluationScopeComplete(scoreAgents, scoreMonths);
      const { default: PptxGenJS } = await import("pptxgenjs");
      const pptx = new PptxGenJS();
      pptx.layout = "LAYOUT_WIDE";
      pptx.author = currentUser.displayName || currentUser.username || "QA Dashboard";
      pptx.company = "Robinhood";
      pptx.subject = "QA Weekly Comparison";
      pptx.title = `QA Weekly Comparison ${comparisonWeek.label} vs ${selectedWeek.label}`;
      pptx.theme = { headFontFace: "Kanit", bodyFontFace: "Kanit" };

      const slide = pptx.addSlide();
      slide.background = { color: COLORS.white };
      const elements = buildWeeklySlide({ selectedWeek, comparisonWeek, scopeLabel, currentCases, currentAverage, comparisonAverage, weekChange, overallGrade, agentCount, incentive, reviewCounts, grades, topics, selectedAgent });
      // Both the browser preview and the editable PowerPoint use the same 1280 × 720 design.
      for (const e of elements) {
        const box = { x: e.x / 96, y: e.y / 96, w: e.w / 96, h: e.h / 96 };
        if (e.kind === "logo") {
          slide.addImage({ ...box, data: QA_REPORT_LOGO });
        } else if (e.kind === "rect") {
          slide.addShape(e.radius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, { ...box, rectRadius: (e.radius || 0) / 96, fill: { color: e.fill || COLORS.white }, line: { color: e.stroke || e.fill || COLORS.white, width: e.stroke ? 0.65 : 0 } });
        } else {
          slide.addText(e.value || "", { ...box, fontFace: "Kanit", fontSize: (e.size || 12) * 0.75, color: e.color || COLORS.navy, bold: Boolean(e.bold), align: e.align || "left", lang: "th-TH", margin: 0, valign: "middle", fit: "shrink", breakLine: false });
        }
      }

      await assertEvaluationScopeComplete(scoreAgents, scoreMonths);
      await pptx.writeFile({ fileName: `QA_Weekly_Comparison_${comparisonWeek.key}_vs_${selectedWeek.key}.pptx`, compression: true });
      setStatusMessage("ดาวน์โหลด PowerPoint แล้ว");
    } catch (error) {
      console.error("Generate QA PowerPoint failed", error);
      setStatusMessage(error instanceof Error ? `สร้าง PowerPoint ไม่สำเร็จ: ${error.message}` : "สร้าง PowerPoint ไม่สำเร็จ กรุณาลองใหม่");
    } finally { setExporting(false); }
  }, [comparisonAverage, comparisonWeek, currentAverage, currentCases, currentUser.displayName, currentUser.username, grades, incentive, agentCount, overallGrade, reviewCounts, scopeLabel, scoreAgents, scoreMonths, selectedAgent, selectedWeek, topics, weekChange]);

  const controls = (
    <div className="grid gap-4 lg:grid-cols-4">
      <StepSelect step="1" label="สัปดาห์ปัจจุบัน" value={selectedWeekKey} onChange={setSelectedWeekKey}>{weekBuckets.map((week) => <option key={week.key} value={week.key}>{week.label} ({week.cases.length} เคส)</option>)}</StepSelect>
      <StepSelect step="2" label="สัปดาห์เปรียบเทียบ" value={comparisonWeekKey} onChange={setComparisonWeekKey}>{weekBuckets.filter((week) => week.key !== selectedWeekKey).map((week) => <option key={week.key} value={week.key}>{week.label} ({week.cases.length} เคส)</option>)}</StepSelect>
      <StepSelect step="3" label="Team" value={selectedTeam} onChange={setSelectedTeam}><option value="all">All Teams</option>{teamOptions.map((team) => <option key={team} value={team}>{team}</option>)}</StepSelect>
      <StepSelect step="3" label="Agent Scope" value={selectedAgent} onChange={setSelectedAgent}><option value="all">All Agents</option>{agentOptions.map((agent) => <option key={agent} value={agent}>{agent}</option>)}</StepSelect>
    </div>
  );
  const preview = selectedWeek && comparisonWeek ? <WeeklyComparisonPreview selectedWeek={selectedWeek} comparisonWeek={comparisonWeek} scopeLabel={scopeLabel} currentCases={currentCases} currentAverage={currentAverage} comparisonAverage={comparisonAverage} weekChange={weekChange} overallGrade={overallGrade} agentCount={agentCount} incentive={incentive} reviewCounts={reviewCounts} grades={grades} topics={topics} selectedAgent={selectedAgent} /> : null;

  if (reportExportOnly) return (
    <div data-slides-export-only="true" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
      <h2 className="text-xl font-semibold text-slate-900">QA Weekly Comparison</h2>
      <p className="mt-1 text-sm text-slate-500">เลือกสองสัปดาห์และขอบเขตข้อมูล จากนั้นดาวน์โหลด PowerPoint ที่แก้ไขได้</p>
      <div className="mt-5">{controls}</div>
      {evaluationHold ? <div className="mt-4"><EvaluationActivityUnavailable label={evaluationHold.label} /></div> : null}
      <div className="mt-5 overflow-x-auto rounded-2xl border border-violet-100 bg-slate-100 p-2"><div className="h-[450px] w-[800px] overflow-hidden rounded-lg bg-white"><div style={{ transform: "scale(0.5)", transformOrigin: "top left", width: 1600, height: 900 }}>{preview}</div></div></div>
      <div className="mt-4 flex items-center justify-between gap-3"><span role="status" className="text-sm font-medium text-slate-600">{statusMessage}</span><button type="button" onClick={() => void handleExportPptx()} disabled={loading || exporting || !currentCases.length || Boolean(evaluationHold)} className="rounded-xl bg-violet-700 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{exporting ? "กำลังสร้าง PowerPoint..." : "5. Generate PowerPoint (.pptx)"}</button></div>
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#f7f2ff] via-white to-[#fbf7ff]">
      <PageHero eyebrow="Documents" title="QA Weekly Comparison" subtitle="สร้างสไลด์ PowerPoint 16:9 ตามต้นแบบ QA Weekly Comparison" />
      <div className="mx-auto max-w-[1500px] space-y-5 px-5 py-6 lg:px-8">
        <section className="rounded-[28px] border border-violet-100 bg-white p-5 shadow-[0_18px_50px_rgba(88,28,135,0.10)]">
          <div className="mb-5 flex items-start justify-between gap-4"><div><div className="text-[11px] font-black uppercase tracking-[0.2em] text-violet-700">PowerPoint Builder</div><h2 className="mt-1 text-2xl font-black text-slate-950">กำหนดช่วงเปรียบเทียบ</h2><p className="mt-1 text-sm font-medium text-slate-500">โครงสร้างสไลด์ตายตัวตามต้นแบบ ไม่มี Template หรือหัวข้อที่ต้องติ๊กเพิ่ม</p></div><div className="rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-violet-900"><div className="font-bold">ผู้ใช้งาน</div><div>{currentUser.displayName || currentUser.username}</div></div></div>
          {controls}
        </section>
        {errorMessage ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">{errorMessage}</div> : null}
        {evaluationHold ? <div className="mt-4"><EvaluationActivityUnavailable label={evaluationHold.label} /></div> : null}
        <section className="rounded-[28px] border border-violet-100 bg-white p-5 shadow-[0_18px_50px_rgba(88,28,135,0.10)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><div className="text-[11px] font-black uppercase tracking-[0.2em] text-violet-700">4. Preview PowerPoint</div><div className="mt-1 text-sm font-medium text-slate-500">สไลด์หน้าเดียว สัดส่วน 16:9 ตามต้นแบบเดิม</div></div><button type="button" onClick={() => void handleExportPptx()} disabled={loading || exporting || !currentCases.length || Boolean(evaluationHold)} className="rounded-2xl bg-violet-700 px-5 py-3 text-sm font-black text-white shadow-sm transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:bg-slate-300">{exporting ? "กำลังสร้าง PowerPoint..." : "5. Generate PowerPoint (.pptx)"}</button></div>
          <div className="overflow-x-auto rounded-[24px] border border-violet-100 bg-slate-100 p-3"><div className="h-[648px] w-[1152px] overflow-hidden rounded-[8px] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.14)]"><div style={{ transform: "scale(0.72)", transformOrigin: "top left", width: 1600, height: 900 }}>{preview}</div></div></div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><div className="text-sm font-medium text-slate-600">{loading ? "กำลังโหลดข้อมูล..." : currentCases.length ? `${currentCases.length} เคส · ${agentCount} Agents · ${topics.length} Topics` : "ไม่พบเคสในขอบเขตที่เลือก"}</div>{statusMessage ? <div role="status" className={`rounded-xl px-3 py-2 text-sm font-bold ${statusMessage.includes("ไม่สำเร็จ") ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{statusMessage}</div> : null}</div>
        </section>
      </div>
    </div>
  );
}

function StepSelect({ step, label, value, onChange, children }: { step: string; label: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
  return <label className="block rounded-2xl border border-violet-100 bg-violet-50/40 p-3"><span className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.1em] text-slate-600"><span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-violet-700 px-1.5 text-white">{step}</span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="mt-3 h-11 w-full rounded-xl border border-violet-100 bg-white px-3 text-sm font-bold text-slate-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100">{children}</select></label>;
}

type WeeklySlideModel = { selectedWeek: WeekBucket; comparisonWeek: WeekBucket; scopeLabel: string; currentCases: StoredEvaluation[]; currentAverage: number; comparisonAverage: number; weekChange: number | null; overallGrade: string; agentCount: number; incentive: number; reviewCounts: { original: number; revised: number }; grades: Record<string, number>; topics: TopicComparison[]; selectedAgent: string };
type SlideElement = { kind: "rect" | "text" | "logo"; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; radius?: number; value?: string; size?: number; color?: string; bold?: boolean; align?: "left" | "center" | "right" };

// Single presentation layout for both Preview and native editable PPTX.
// Compact actual selected date ranges; preserve both months/years at boundaries.
function compactSlideWeek(week: WeekBucket) {
  const { start, end } = week;
  const thai = (date: Date) => date.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
  if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) return String(start.getDate()) + "–" + thai(end);
  if (start.getFullYear() === end.getFullYear()) return start.toLocaleDateString("th-TH", { day: "numeric", month: "short" }) + " – " + thai(end);
  return thai(start) + " – " + thai(end);
}

function buildWeeklySlide(model: WeeklySlideModel) {
  const { selectedWeek, comparisonWeek, scopeLabel, currentCases, currentAverage, comparisonAverage, weekChange, overallGrade, agentCount, incentive, reviewCounts, grades, topics, selectedAgent } = model;
  const elements: SlideElement[] = [];
  const rect = (x: number,y: number,w: number,h: number,fill: string,stroke = "",radius = 0) => elements.push({kind:"rect",x,y,w,h,fill,stroke,radius});
  const text = (value: string,x: number,y: number,w: number,h: number,size: number,bold = false,color = COLORS.navy,align: "left" | "center" | "right" = "left") => elements.push({kind:"text",value,x,y,w,h,size,bold,color,align});
  const panel = (x: number,y: number,w: number,h: number,fill = COLORS.white) => rect(x,y,w,h,fill,COLORS.border,8);
  const percent = (n: number) => n.toFixed(2)+"%";
  const change = (n: number | null) => n === null ? "ไม่มีข้อมูลเทียบ" : (n >= 0 ? "เพิ่มขึ้น " : "ลดลง ")+percent(Math.abs(n));
  const changeColor = (n: number | null) => n === null ? COLORS.muted : n >= 0 ? COLORS.green : COLORS.red;
  const total = currentCases.length;
  const previousWeekLabel = compactSlideWeek(comparisonWeek);
  const currentWeekLabel = compactSlideWeek(selectedWeek);
  rect(0,0,1280,720,COLORS.white);
  rect(42,24,6,47,COLORS.purple);
  text("QA Weekly Comparison",60,23,760,35,29,true);
  text(scopeLabel+" | "+comparisonWeek.label+" เทียบกับ "+selectedWeek.label,60,59,980,20,13,false,COLORS.muted);
  elements.push({kind:"logo",x:1076,y:22,w:153,h:153*52/225});
  text("QA PERFORMANCE REVIEW",1028,65,198,15,10,true,"7044F0","right");
  const kpis = [
    {label:"TOTAL CASES",value:String(total),note:currentWeekLabel,accent:COLORS.purple,valueColor:COLORS.navy},
    {label:"AVERAGE SCORE",value:percent(currentAverage),note:"KPI TARGET "+KPI_TARGET+"%",accent:COLORS.green,valueColor:currentAverage>=KPI_TARGET?COLORS.green:COLORS.red},
    {label:"OVERALL GRADE",value:overallGrade,note:selectedAgent==="all"?"ALL AGENTS":selectedAgent,accent:COLORS.purple,valueColor:"7044F0"},
    {label:"AGENTS EVALUATED",value:String(agentCount),note:(agentCount? (total/agentCount).toFixed(2):"0")+" CASES / AGENT",accent:COLORS.purple,valueColor:COLORS.navy},
    {label:"TOTAL INCENTIVE",value:"฿"+incentive.toLocaleString("en-US"),note:"THB",accent:COLORS.purple,valueColor:COLORS.navy}
  ];
  const cardW=(1194-4*11)/5;
  kpis.forEach((k,index)=>{
    const x=43+index*(cardW+11);
    panel(x,89,cardW,68);
    rect(x+2,89,cardW-4,3,k.accent);
    text(k.label,x+14,100,cardW-28,14,10,true,COLORS.muted);
    text(k.value,x+14,119,cardW*0.51,26,20,true,k.valueColor);
    text(k.note,x+cardW*(index===0?0.33:0.49),120,cardW*(index===0?0.62:0.47)-5,24,index===0&&k.note.length>24?8:9,false,COLORS.muted,"right");
  });
  panel(43,171,725,104);
  text("WEEK-OVER-WEEK SCORE",60,181,420,20,15,true);
  [{label:previousWeekLabel,value:comparisonAverage,color:COLORS.purpleLight,y:211},{label:currentWeekLabel,value:currentAverage,color:COLORS.purple,y:244}].forEach(row=>{
    text(row.label,60,row.y-7,158,20,row.label.length>24?9:11,false,COLORS.muted);
    rect(225,row.y,275,11,"E6E8F0","",6);
    rect(225,row.y,Math.max(0,Math.min(100,row.value))*275/100,11,row.color,"",6);
    text(percent(row.value),518,row.y-7,73,23,14,true,COLORS.navy,"right");
  });
  rect(609,207,140,47,weekChange===null?"F2F3F6":weekChange>=0?"E6F5EE":"FCEEF0","",8);
  text(change(weekChange),618,212,122,37,13,true,changeColor(weekChange),"center");
  panel(779,171,458,104);
  text("REVIEW STATUS & GRADE MIX",795,181,426,20,15,true);
  text("Original "+reviewCounts.original+" เคส ("+percent(total?100*reviewCounts.original/total:0)+")",795,207,210,22,11,true);
  text("Revised "+reviewCounts.revised+" เคส ("+percent(total?100*reviewCounts.revised/total:0)+")",1005,207,215,22,11,true,COLORS.muted,"right");
  rect(795,232,425,1,COLORS.border);
  text("Grade Mix",795,239,110,22,11,true,COLORS.muted);
  text(["A","B","C","D","F","G"].map(g=>g+" "+(grades[g]||0)).join("    "),904,239,316,22,12,true,COLORS.navy,"right");
  text("TOPIC PERFORMANCE & ERROR ANALYSIS",43,289,780,25,17,true);
  text("QA Error Analysis | "+total+(total===1?" Evaluated Case":" Evaluated Cases"),825,291,412,21,11,false,COLORS.muted,"right");

  Array.from({length:4}).forEach((_,index)=>{
    const topic=topics[index];
    const x=index%2===0?43:648,y=index<2?318:500,w=589,h=173;
    const palette=TOPIC_COLORS[index];
    panel(x,y,w,h,palette.background);
    if(!topic){text("NO TOPIC DATA",x+12,y+65,w-24,40,13,true,COLORS.muted,"center");return;}
    rect(x+13,y+10,32,31,COLORS.white,"",5);
    text(String(index+1).padStart(2,"0"),x+13,y+10,32,31,13,true,palette.accent,"center");
    const match=topic.title.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    const thai=match?match[1]:topic.title;
    const english=match?match[2]:"";
    text(thai,x+54,y+8,w-68,english?22:32,15,true);
    if(english)text(english,x+54,y+29,w-68,14,11,false,COLORS.muted);
    text(previousWeekLabel,x+20,y+49,139,20,previousWeekLabel.length>24?9:11,false,COLORS.muted);
    text(percent(topic.previousPercent),x+162,y+49,62,20,12,true);
    text(currentWeekLabel,x+229,y+49,139,20,currentWeekLabel.length>24?9:11,false,COLORS.muted);
    text(percent(topic.currentPercent),x+371,y+49,65,20,13,true);
    text(change(topic.changePercent),x+439,y+49,136,20,12,true,changeColor(topic.changePercent),"right");
    rect(x+13,y+80,3,17,palette.accent,"",1);
    text("ประเด็นข้อผิดพลาดที่ตรวจพบ (QA Tag)",x+23,y+77,385,21,13,true);
    text("จำนวนเคส",x+409,y+79,75,18,11,false,COLORS.muted,"right");
    text("สัดส่วน (%)",x+489,y+79,86,18,11,false,COLORS.muted,"right");
    rect(x+13,y+101,w-26,1,COLORS.border);
    const tags=topic.tags.slice(0,ERROR_TAG_LIMIT);
    if(!tags.length){text("ไม่พบ QA Tag ข้อผิดพลาด",x+23,y+108,380,22,13,false,COLORS.muted);return;}
    const hasMore=topic.tags.length>ERROR_TAG_LIMIT;
    // Leave normal rows visibly spacious; compact only when more Tags must fit.
    const rowH=tags.length<=2?26:tags.length===3?21:Math.floor((h-108-(hasMore?12:2))/tags.length);
    tags.forEach((tag,j)=>{
      const yy=y+105+j*rowH;
      const font=tags.length<=3?13:Math.min(12,Math.max(8,rowH-1));
      rect(x+16,yy+(rowH-5)/2,5,5,palette.accent,"",2);
      text(tag.name,x+28,yy,377,rowH,font,false);
      text(tag.count+" / "+total,x+409,yy,75,rowH,font,true,COLORS.navy,"right");
      text(percent(tag.percent),x+497,yy,74,rowH,font+0.5,true,palette.accent,"right");
    });
    if(hasMore)text("แสดง "+ERROR_TAG_LIMIT+" อันดับแรก | อีก "+(topic.tags.length-ERROR_TAG_LIMIT)+" ประเภท",x+28,y+h-12,390,11,9,false,COLORS.muted);
  });
  rect(43,689,1194,1,COLORS.border);
  text(errorTagFootnote(total),43,691,1012,20,9,false,COLORS.muted);
  text("Robinhood Quality Assurance",1057,691,180,20,9,true,"7044F0","right");
  return elements;
}

function WeeklyComparisonPreview(model: WeeklySlideModel) {
  const scale=1.25;
  return <div className="relative overflow-hidden bg-white" style={{width:1600,height:900,fontFamily:"Kanit, sans-serif"}}>
    {buildWeeklySlide(model).map((e,index)=>{
      const box: React.CSSProperties={position:"absolute",left:e.x*scale,top:e.y*scale,width:e.w*scale,height:e.h*scale,boxSizing:"border-box"};
      if(e.kind==="logo")return <img key={index} src={QA_REPORT_LOGO} alt="Robinhood" style={{...box,objectFit:"contain"}}/>;
      if(e.kind==="rect")return <div key={index} style={{...box,backgroundColor:"#"+(e.fill||COLORS.white),border:e.stroke?"1px solid #"+e.stroke:undefined,borderRadius:(e.radius||0)*scale}}/>;
      return <div key={index} title={e.value} style={{...box,display:"flex",alignItems:"center",justifyContent:e.align==="right"?"flex-end":e.align==="center"?"center":"flex-start",whiteSpace:"nowrap",overflow:"hidden",fontFamily:"Kanit, sans-serif",fontWeight:e.bold?700:400,fontSize:(e.size||12)*scale,lineHeight:1.15,color:"#"+(e.color||COLORS.navy)}}>{e.value}</div>;
    })}
  </div>;
}
