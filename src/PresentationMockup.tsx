import { useEvaluationActivity, EvaluationActivityUnavailable } from "./EvaluationActivityContext";
import { evaluationScopeHold, withEvaluationActivity } from "./evaluationActivity";
import { assertEvaluationScopeComplete } from "./evaluationEditingStore";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getStoredEvaluationMonthKey, type StoredEvaluation } from "./evaluationStore";
import { loadCanonicalReportData, type CanonicalReportCase } from "./DashboardMockup";
import { buildDashboardWeeklyPeriodGroups, summarizeDashboardSlideCases, buildDashboardSlideTopics, getDashboardSlideIncentive, getDashboardSlideMonthLabel, mergeDashboardSlideTopics, getDashboardSlideAgents, getDashboardSlideAccount, getDashboardSlideTeam } from "./SummaryMockup";
import { fetchStoredUserProfiles, type StoredUserProfile } from "./userRoleStore";
import { canonicalAgentIdentityKey } from "./lib/agentIdentity";
import { getCaseDetailTopicTitle } from "./lib/rubricVersions";
import { isTestCaseEvaluation } from "./lib/evaluationScope";
import { getAppealScoreHold } from "./pendingAppealScore";
import PageHero from "./PageHero";

type CurrentUser = { username: string; displayName: string; role: string; agentName: string; teamName?: string; team?: string };
type PresentationMockupProps = { currentUser: CurrentUser; userDirectory?: StoredUserProfile[]; roleScopedAgentNames?: string[]; dataRefreshKey?: number; canViewAllAgents?: boolean; canViewAllTeams?: boolean; canViewOwnTeam?: boolean; canExport?: boolean };
type TimeView = "weekly" | "monthly" | "yearly";
type SlideCase = CanonicalReportCase & { yearKey: string };
type PeriodBucket = { key: string; label: string; shortLabel: string; fileKey: string; cases: SlideCase[]; months: string[] };
type TagRate = { name: string; count: number; percent: number };
type TopicComparison = { id: string; code: string; title: string; previousPercent: number | null; currentPercent: number; changePercent: number | null; tags: TagRate[] };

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
const TAG_FONT_SIZE = 12;
const TOPIC_BASE_HEIGHT = 66;
const errorTagFootnote = (total: number, compare: boolean) => `สัดส่วนข้อผิดพลาด (%) = จำนวนเคสที่พบ QA Tag แต่ละประเภท ÷ เคสที่ประเมินทั้งหมด (${total} เคส) × 100 | 1 เคสพบได้หลายประเภท${compare ? " | % การเปลี่ยนแปลงเทียบช่วงที่เลือก" : ""}`;
const KPI_TARGET = 85;
const clean = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
const normalizeText = (value: unknown) => clean(value).toLowerCase();
const reportTitle = (mode: TimeView, compare: boolean) => "QA " + mode[0].toUpperCase() + mode.slice(1) + (compare ? " Comparison" : " Performance");
const canonicalRows = (rows: CanonicalReportCase[]): SlideCase[] => rows.filter(item => !isTestCaseEvaluation(item) && Number.isFinite(item.finalScore)).map(item => ({ ...item, yearKey: item.monthKey.slice(0,4) }));
const effectiveTopics = (item: SlideCase) => item.reviewStatus === "Revised" ? mergeDashboardSlideTopics(item.topics, item.revisedTopics) : item.topics;
const monthKeys = (cases: SlideCase[], noCases: StoredEvaluation[]) => [...new Set([...cases.map(item=>item.monthKey),...noCases.map(getStoredEvaluationMonthKey)].filter(key=>/^\d{4}-\d{2}$/.test(key)))].sort().reverse();
const periodMatches = (item: SlideCase, mode: TimeView, key: string) => mode==="weekly" ? key.startsWith("all-weeks:") ? item.monthKey===key.slice(10) : item.weekLabel===key : mode==="monthly" ? item.monthKey===key : item.yearKey===key;
function weekDateRange(key: string) {
  const parts=[...key.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)];
  if(parts.length!==2)return null;
  const dates=parts.map(m=>new Date(Number(m[3]),Number(m[2])-1,Number(m[1])));
  return {start:dates[0],end:dates[1]};
}
function compactWeekDates(start: Date,end: Date) {
  const thai=(date: Date)=>date.toLocaleDateString("th-TH",{day:"numeric",month:"short",year:"numeric"});
  if(start.getFullYear()===end.getFullYear()&&start.getMonth()===end.getMonth())return String(start.getDate())+"–"+thai(end);
  if(start.getFullYear()===end.getFullYear())return start.toLocaleDateString("th-TH",{day:"numeric",month:"short"})+" – "+thai(end);
  return thai(start)+" – "+thai(end);
}
function selectedPeriod(cases: SlideCase[], mode: TimeView, key: string): PeriodBucket | undefined {
  if(!key)return undefined;
  const actual=cases.filter(item=>periodMatches(item,mode,key));
  const range=mode==="weekly"?weekDateRange(key):null;
  const label=mode==="monthly"?getDashboardSlideMonthLabel(key,cases):mode==="weekly"&&key.startsWith("all-weeks:")?"All Weeks ("+getDashboardSlideMonthLabel(key.slice(10),cases)+")":key;
  const shortLabel=range?compactWeekDates(range.start,range.end):label;
  const fileKey=range?range.start.getFullYear()+"-"+String(range.start.getMonth()+1).padStart(2,"0")+"-"+String(range.start.getDate()).padStart(2,"0"):key.replace(/[^a-zA-Z0-9-]+/g,"_");
  const months=mode==="yearly"?Array.from({length:12},(_,i)=>key+"-"+String(i+1).padStart(2,"0")):mode==="monthly"?[key]:key.startsWith("all-weeks:")?[key.slice(10)]:[...new Set([...actual.map(item=>item.monthKey),...(range?[range.start,range.end].map(d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")):[])])];
  return {key,label,shortLabel,fileKey,cases:actual,months};
}
function buildTagRates(cases: SlideCase[], code: string) {
  const counts=new Map<string,{name:string;count:number}>();
  cases.forEach(item=>{
    const topic=effectiveTopics(item).find(t=>t.code===code);
    const seen=new Set<string>();
    (topic?.issueTags||[]).map(clean).filter(Boolean).forEach(name=>{
      const key=normalizeText(name);if(seen.has(key))return;seen.add(key);
      const row=counts.get(key)||{name,count:0};row.count++;counts.set(key,row);
    });
  });
  return [...counts.values()].map(({name,count})=>({name,count,percent:cases.length?100*count/cases.length:0})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"th"));
}
function buildTopicComparisons(current: SlideCase[], previous: SlideCase[]) {
  const activeCodes=new Set(current.flatMap(item=>effectiveTopics(item).map(t=>t.code)));
  const priorCodes=new Set(previous.flatMap(item=>effectiveTopics(item).map(t=>t.code)));
  const old=new Map(buildDashboardSlideTopics(previous).filter(t=>priorCodes.has(t.code)).map(t=>[t.code,t]));
  const latestMonth=current.map(t=>t.monthKey).sort().at(-1)||"";
  return buildDashboardSlideTopics(current).filter(t=>activeCodes.has(t.code)).map(t=>{
    const prior=old.get(t.code), previousPercent=prior?.pct??null;
    return {id:t.code,code:t.code,title:getCaseDetailTopicTitle(t.code,t.label,latestMonth),currentPercent:t.pct,previousPercent,changePercent:previousPercent!==null&&previousPercent>0?(t.pct-previousPercent)/previousPercent*100:null,tags:buildTagRates(current,t.code)} satisfies TopicComparison;
  }).slice(0,4);
}
function gradeMix(cases: SlideCase[]) {
  const counts: Record<string,number>={A:0,B:0,C:0,D:0,F:0,G:0};
  cases.forEach(item=>{const grade=String(item.grade||"").toUpperCase();if(grade in counts)counts[grade]++;});
  return counts;
}
function slideSnapshot(cases: SlideCase[]) {
  return JSON.stringify(cases.map(item=>JSON.stringify([item.monthKey,canonicalAgentIdentityKey(item.agent),item.caseId,item.finalScore,item.grade,item.reviewStatus,effectiveTopics(item).map(t=>[t.code,t.score,t.max,t.issueTags||[]])])).sort());
}
// Report-only horizontal Robinhood mark, from the existing approved November report.
const QA_REPORT_LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOEAAAA0CAMAAABLnq/UAAAAkFBMVEX///////7+/////v7+/v/+/v7+/f7//fv9/f39+/v6+vv59/f38fDv7+/t6O3p49zi1+DczrrytXy7uLrfloiSjpCMc4OsSZ1eWVpLRUY+NjzrIobQHYa7HYepHIeuGoaSIoeSHIeYGoZ6JIiCHYdiJogwJy0lHR8hGRsfGBkfFxofFxkfFhkeFhgdFRcbExVDpMPeAAAG1UlEQVR42u2ZC5OaOhTHVYwLJITQmBCwbm3X5VEKfP9vd/8BUXz1YudOO9vr2RnkcXj8cp7JzmZPecpTnvKUpzzlKU95yl8mi/nCeWGd0BfHWSz+OkLKok8niULvwxHMO0PNnNVqBQvZ3ZH55l44wvu0thK+zD+YFy4J5UJI+/GR4Gw1gj/nGyg/hS/OBwJcekLG8Xa7/Wxls9msORnY6SVdGDFKKQs/jKsuHJ/L+PXLl+2IEIxsBVedz9mV/ejBPz33YwA6VMTx6+sV4WYjYKP5lYeGzjEAFx/EPeOv3759u0W4WXvOhQUjOioUi8dyjcv5H3Br8O2+frWAtwjhqWd4Ib1+gs8PEpDLS8SePt5CVZoqduPm6djsMfXurXK3/3qHcB1BwujAFjL28jK/YbQoGcTIi7hkBmflAC6yqs7l+TAIe1842QmUfQt/xG1EvN+fE/Z8a8Goh7oIeellfs8hiSyag9S5Ds6uBVnTtGrAliAsLwijtmm+i8kOp/G8REwH9OXb24nwaELgOdNTCJF5VVVt2zbVyUSk/wlSnDsSBqZuEn5JWFXFA4R11TxASAHYE44TzZo5zszxKGMBtz2oN4WwSIxJiqpqDIzoBkII7h8JAxuMxIa8UsJ3qX2oj5OBPxBSaLB+IFwWBHQYBT8IrFL3GhuCwUOEhMdv14Rr7jmEConqfxAphefMFz8nzGUQiAQ4mSBUmjRLEwVrdYRgTxMtCRFaaxNxbYyWChFqkHY6QqWh0QUxCZSxlzssL4KWwaB01rBPMXjFZEISxO/vV4TCW9nivxt818rrNpbMc35OGGH0dQE3FVTldVkUdWs4sYRlC4gfbSa9KIMvS4FtnbcNrFErzxKWNTY1NGZEmAaB2SKeycyTGfabNgW6q/K2hl5bTiZccN0BnhHGwhb/A17H99olIKCvUfwXPyekprOhypvcaJPV8FhLCBsVJa6kIspwAEIbsCVcGuPBLSGOShvKhlFT4wgotaZEQrHGX5NGszCthwdNJWQAPJqwJ9xK2ufWI98JEBKL1fx+HGqlTFGVjYGvZpIyKhKknY4wlRLOBUc+EZa5VvZcIzsbZkqllkTgUWWepuDIosCUGLAksw9lqi6r0shObRohVe+XhLFA733Dfj1fl2P56m4u7aXOpMxzFajECJmVqs80nivzH4g2cSREfnXtbT1hIV1PV5bQtGUm/UDl0BBZCRgfI1XlAratM078yZnGl+8XhDFmC/JQHC8cdHvqA8SNKjIihDEQhVmk4GaGm0YfqgURKeymT4SlIjN7WysP1YKo0npj0nbJOEiqVuN6LpFuVItfm8QS+kC1EO9jwl0cC+aL+3yfB9lE9DZhmWVwsNowHKVCt2WTBqb9BcLadiw8PRBCzf81Qi6VfuszDcqB4NRl1kEHvnP/HAHaVvwy4fSZRkWm6Aq+zHKJ5qXQYVL0Xqp9rwtV9a+E1ktzxUKdl2Xnpan0ZYrQFBpxmEfudC+dLVF3A8zoOYovsQXwzIDfrvzz1I3T24QRsd/fahYmlfalUQECsss0JTJrdplp7hBiaKo8y8qyTAUyTVnncA1UVCqRestUm7x8qKc5RmVXIUC3fxtkv9u9fhnjDbON9epOxUeXjY9Nha9QFwghcNK+WqDYIQ+i2+FRhux4RticCAtL6Omy7qpFoSiJstoeVbYRZaaxcV411cOEC2d1sN/+7X2QA+buy/aCb7PhzjUhavp31EOJ5rRRhGcobCjRLVw2QHUvUpxu8ZnEVvyyr/gK6oWt/xKbIpwRjV+MTKBzW/EzhV6RiKS/MyIzEvVPyVD0p09F7Nd5fQMzxjsS7q0ht2d8Ngyv0xaaMYUMFKhuB2WgUL5IS01RlCBCafRhIekVAw41Ffa3aRGikCofw6SUVnyGlk8ZrSK/n/kMdw77KoK2nDQ/nC+WhKzs6kVnvzO+ow1BuNttR3ybDbs1BaO0b8997PjETiGQMxBJGHofMvNw3j0oAsa32/6IulbDXvOspkUZLh8f7Y73rfrqvsGWw7qMQ3y0/2iudye+N21HU2m042eEu9cRIp8yq7IBlBW5+t0LFnMXEwaJaQ22duKws6Wwyy/AU6gYzI6iTxkH+pgQnjoAimlLa35XLehvX9Ke+1KPnHDg279r9KPLMyO43ELuD4RgPACSifNiT+UPLTX8d8v27GSeA+AuViJYzs5bartIahmPhB3iWkyf+HMpyB9aOSS+kKpLL/hu286w1fJONFG5240QI++RFfw/xNenGeLb9QC0M5xfeOf1MtWBD0PBP96/mqalDEu3Rt+6+lv/K0pcd7Vazv5ymc9nT3nKU57yf5Z/AHBOS7fLrlpPAAAAAElFTkSuQmCC";

export default function PresentationMockup({currentUser,userDirectory,roleScopedAgentNames=[],dataRefreshKey=0,canViewAllAgents=false,canViewAllTeams=false,canViewOwnTeam=false,canExport=false}:PresentationMockupProps) {
  const evaluationActivity=useEvaluationActivity();
  const [source,setSource]=useState<SlideCase[]>([]);
  const [noCases,setNoCases]=useState<StoredEvaluation[]>([]);
  const [fallbackProfiles,setProfiles]=useState<StoredUserProfile[]>([]);
  const profiles=userDirectory ?? fallbackProfiles;
  const [loading,setLoading]=useState(true);
  const [exporting,setExporting]=useState(false);
  const [errorMessage,setErrorMessage]=useState("");
  const [statusMessage,setStatusMessage]=useState("");
  const [mode,setMode]=useState<TimeView>("weekly");
  const [compare,setCompare]=useState(true);
  const [periodKey,setPeriodKey]=useState("");
  const [compareKey,setCompareKey]=useState("");
  const [selectedTeam,setSelectedTeam]=useState("all");
  const [selectedAgent,setSelectedAgent]=useState("all");
  useEffect(()=>{
    let alive=true;setLoading(true);setErrorMessage("");
    Promise.all([loadCanonicalReportData(),userDirectory === undefined ? fetchStoredUserProfiles() : Promise.resolve([] as StoredUserProfile[])]).then(([result,accounts])=>{
      if(alive){setSource(canonicalRows(result.cases));setNoCases(result.noCaseEvaluations);setProfiles(accounts);}
    }).catch(error=>{if(alive){setSource([]);setNoCases([]);setErrorMessage(error instanceof Error?error.message:"โหลดข้อมูล QA ไม่สำเร็จ");}}).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[dataRefreshKey]);
  const ownAgent=currentUser.agentName||currentUser.displayName||currentUser.username;
  const allowedKeys=new Set(roleScopedAgentNames.map(canonicalAgentIdentityKey).filter(Boolean));
  const currentTeam=getDashboardSlideTeam(getDashboardSlideAccount(ownAgent,profiles,currentUser.username))||currentUser.teamName||currentUser.team||"";
  const teamOf=(item:SlideCase)=>getDashboardSlideTeam(getDashboardSlideAccount(item.agent,profiles,item.targetUsername));
  const allowedAgent=(name:string,team:string)=>{
    if(allowedKeys.size)return allowedKeys.has(canonicalAgentIdentityKey(name));
    if(canViewAllAgents||canViewAllTeams)return true;
    if(canViewOwnTeam&&currentTeam)return normalizeText(team)===normalizeText(currentTeam);
    return canonicalAgentIdentityKey(name)===canonicalAgentIdentityKey(ownAgent);
  };
  const authorized=withEvaluationActivity(source,evaluationActivity).filter(item=>allowedAgent(item.agent,teamOf(item)));
  const authorizedNoCases=noCases.filter(item=>{const name=item.agentName||item.targetDisplayName||"";return allowedAgent(name,getDashboardSlideTeam(getDashboardSlideAccount(name,profiles,item.targetUsername)));});
  const groups=buildDashboardWeeklyPeriodGroups(authorized,authorizedNoCases);
  const months=monthKeys(authorized,authorizedNoCases);
  const years=[...new Set(months.map(key=>key.slice(0,4)))];
  const options=mode==="weekly"?[...new Set(groups.flatMap(group=>[...group.periods,"all-weeks:"+group.monthKey]))]:mode==="monthly"?months:years;
  const activeKey=options.includes(periodKey)?periodKey:options[0]||"";
  const alternateOptions=options.filter(key=>key!==activeKey);
  const activeCompare=alternateOptions.includes(compareKey)?compareKey:(alternateOptions.find(key=>mode!=="weekly"||!key.startsWith("all-weeks:"))||alternateOptions[0]||"");
  const isCompare=compare&&Boolean(activeCompare);
  const teams=[...new Set(authorized.map(teamOf).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"th"));
  const team=teams.includes(selectedTeam)?selectedTeam:"all";
  const teamCases=authorized.filter(item=>team==="all"||normalizeText(teamOf(item))===normalizeText(team));
  const agents=getDashboardSlideAgents(teamCases.map(item=>item.agent)).sort((a,b)=>a.localeCompare(b,"th"));
  const agent=agents.includes(selectedAgent)?selectedAgent:"all";
  const scoped=teamCases.filter(item=>agent==="all"||canonicalAgentIdentityKey(item.agent)===canonicalAgentIdentityKey(agent));
  const main=selectedPeriod(scoped,mode,activeKey);
  const comparison=isCompare?selectedPeriod(scoped,mode,activeCompare):undefined;
  const currentCases=main?.cases||[],comparisonCases=comparison?.cases||[];
  const currentSummary=summarizeDashboardSlideCases(currentCases),comparisonSummary=summarizeDashboardSlideCases(comparisonCases);
  const currentAverage=currentSummary.avgScore,comparisonAverage=comparisonSummary.avgScore;
  const weekChange=isCompare&&comparisonCases.length&&comparisonAverage>0?(currentAverage-comparisonAverage)/comparisonAverage*100:null;
  const overallGrade=currentSummary.grade,agentCount=getDashboardSlideAgents(currentCases.map(item=>item.agent)).length;
  const incentive=getDashboardSlideIncentive(currentCases);
  const reviewCounts={original:currentCases.length-currentSummary.revisedCount,revised:currentSummary.revisedCount};
  const grades=gradeMix(currentCases),topics=buildTopicComparisons(currentCases,comparisonCases);
  const scoreAgents=getDashboardSlideAgents(agent==="all"?scoped.map(item=>item.agent):[agent]);
  const scoreMonths=[...new Set([...(main?.months||[]),...(comparison?.months||[])])];
  const evaluationHold=evaluationScopeHold(evaluationActivity,scoreAgents,scoreMonths)||getAppealScoreHold([...currentCases,...comparisonCases]);
  const scopeLabel=agent!=="all"?agent:team!=="all"?team:"All Teams / All Agents";
  const title=reportTitle(mode,isCompare);
  const model:WeeklySlideModel|undefined=main?{mode,compare:isCompare,selectedWeek:main,comparisonWeek:comparison,scopeLabel,currentCases,currentAverage,comparisonAverage,weekChange,overallGrade,agentCount,incentive,reviewCounts,grades,topics,selectedAgent:agent}:undefined;
  const ready=Boolean(model&&currentCases.length&&(!isCompare||comparisonCases.length)&&!loading&&!evaluationHold&&!errorMessage);
  const freshScope=(rows:SlideCase[])=>rows.filter(item=>allowedAgent(item.agent,teamOf(item))&&(team==="all"||normalizeText(teamOf(item))===normalizeText(team))&&(agent==="all"||canonicalAgentIdentityKey(item.agent)===canonicalAgentIdentityKey(agent)));
  const handleExportPptx = async () => {
    if (!ready || !model || !main || !canExport || exporting) return;
    try {
      setExporting(true);
      setStatusMessage("กำลังสร้าง PowerPoint...");
      await assertEvaluationScopeComplete(scoreAgents, scoreMonths);
      const fresh=withEvaluationActivity(canonicalRows((await loadCanonicalReportData()).cases),evaluationActivity);
      const freshScoped=freshScope(fresh);
      const freshMain=selectedPeriod(freshScoped,mode,activeKey)?.cases||[];
      const freshCompare=isCompare?selectedPeriod(freshScoped,mode,activeCompare)?.cases||[]:[];
      if(slideSnapshot(freshMain)!==slideSnapshot(currentCases)||slideSnapshot(freshCompare)!==slideSnapshot(comparisonCases))throw new Error("ข้อมูลเปลี่ยนจาก Preview กรุณารีเฟรช QA Slides แล้วลองใหม่");
      const pending=getAppealScoreHold([...freshMain,...freshCompare]);if(pending)throw new Error(pending.label);
      const { default: PptxGenJS } = await import("pptxgenjs");
      const pptx = new PptxGenJS();
      pptx.layout = "LAYOUT_WIDE";
      pptx.author = currentUser.displayName || currentUser.username || "QA Dashboard";
      pptx.company = "Robinhood";
      pptx.subject = title;
      pptx.title = title+" "+(comparison?comparison.label+" vs ":"")+main.label;
      pptx.theme = { headFontFace: "Kanit", bodyFontFace: "Kanit" };

      // One shared native, editable 16:9 layout for Preview and PPTX.
      const elements = buildWeeklySlide(model);
      {
        const slide = pptx.addSlide();
        slide.background = { color: COLORS.white };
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
      }

      await assertEvaluationScopeComplete(scoreAgents, scoreMonths);
      await pptx.writeFile({ fileName: title.replace(/ /g,"_")+"_"+(comparison?comparison.fileKey+"_vs_":"")+main.fileKey+".pptx", compression:true });
      setStatusMessage("ดาวน์โหลด PowerPoint แล้ว");
    } catch (error) {
      console.error("Generate QA PowerPoint failed", error);
      setStatusMessage(error instanceof Error ? `สร้าง PowerPoint ไม่สำเร็จ: ${error.message}` : "สร้าง PowerPoint ไม่สำเร็จ กรุณาลองใหม่");
    } finally { setExporting(false); }
  };
  const inputClass="h-12 w-full rounded-xl border border-violet-200 bg-slate-50 px-4 text-sm font-bold text-slate-950 outline-none focus:border-violet-500 focus:bg-white focus:ring-4 focus:ring-violet-100";
  const periodOptions=(exclude="")=>mode==="weekly"?groups.map((group,index)=><React.Fragment key={group.monthKey}><optgroup label={group.monthLabel}>{("all-weeks:"+group.monthKey)!==exclude?<option value={"all-weeks:"+group.monthKey}>All Weeks ({group.monthLabel})</option>:null}{group.periods.filter(key=>key!==exclude).map(key=><option key={key} value={key}>{key}</option>)}</optgroup>{index<groups.length-1?<option disabled value={"__separator_"+group.monthKey}>----------------------------</option>:null}</React.Fragment>):options.filter(key=>key!==exclude).map(key=><option key={key} value={key}>{mode==="monthly"?getDashboardSlideMonthLabel(key,authorized):key}</option>);
  const controls=<div className="space-y-4">
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[260px_minmax(210px,1fr)_minmax(210px,1fr)_minmax(230px,1fr)]">
      <div><div className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">Time View</div><div className="grid h-12 grid-cols-3 gap-1 rounded-xl border border-violet-200 bg-violet-100 p-1">{(["weekly","monthly","yearly"] as const).map(value=><button key={value} type="button" onClick={()=>{setMode(value);setPeriodKey("");setCompareKey("");setStatusMessage("");}} className={`rounded-lg px-2 text-[10px] font-bold capitalize transition ${mode===value?"bg-violet-700 text-white shadow-sm":"text-violet-700 hover:bg-white/80"}`}>{value}</button>)}</div></div>
      <label className="block"><div className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">Period</div><select value={activeKey} onChange={e=>{setPeriodKey(e.target.value);setStatusMessage("");}} className={inputClass} disabled={loading||!options.length}>{periodOptions()}</select></label>
      <label className="block"><div className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">Team</div><select value={team} onChange={e=>{setSelectedTeam(e.target.value);setSelectedAgent("all");}} className={inputClass}><option value="all">All Teams</option>{teams.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
      <label className="block"><div className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">Agent</div><select value={agent} onChange={e=>setSelectedAgent(e.target.value)} className={inputClass}><option value="all">All Agents</option>{agents.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
    </div>
    <div className="flex flex-wrap items-end gap-3"><label className="flex h-12 items-center gap-2 rounded-xl border border-violet-200 px-4 text-sm font-bold"><input type="checkbox" checked={isCompare} disabled={!alternateOptions.length} onChange={e=>setCompare(e.target.checked)}/>Compare Periods</label>{isCompare?<label className="min-w-[260px] flex-1"><div className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">Compare Period</div><select className={inputClass} value={activeCompare} onChange={e=>{setCompareKey(e.target.value);setStatusMessage("");}}>{periodOptions(activeKey)}</select></label>:null}</div>
    {isCompare&&!comparisonCases.length&&!loading?<p className="text-sm text-amber-700">ไม่พบเคสในช่วงเปรียบเทียบ กรุณาเลือกช่วงอื่นหรือปิด Compare</p>:null}
  </div>;
  const preview=ready&&model?<WeeklyComparisonPreview elements={buildWeeklySlide(model)}/>:null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#f7f2ff] via-white to-[#fbf7ff]">
      <PageHero eyebrow="Documents" title={title} subtitle="สร้างสไลด์ PowerPoint 16:9 · Weekly / Monthly / Yearly" />
      <div className="mx-auto max-w-[1500px] space-y-5 px-5 py-6 lg:px-8">
        <section className="rounded-[28px] border border-violet-100 bg-white p-5 shadow-[0_18px_50px_rgba(88,28,135,0.10)]">
          <div className="mb-5 flex items-start justify-between gap-4"><div><div className="text-[11px] font-black uppercase tracking-[0.2em] text-violet-700">PowerPoint Builder</div><h2 className="mt-1 text-2xl font-black text-slate-950">กำหนดช่วงรายงาน</h2><p className="mt-1 text-sm font-medium text-slate-500">รูปแบบตามต้นแบบ HTML · 1 สไลด์ 16:9 · ปรับพื้นที่ Topic ตามจำนวน QA Tag อัตโนมัติ</p></div><div className="rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-violet-900"><div className="font-bold">ผู้ใช้งาน</div><div>{currentUser.displayName || currentUser.username}</div></div></div>
          {controls}
        </section>
        {errorMessage ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">{errorMessage}</div> : null}
        {evaluationHold ? <div className="mt-4"><EvaluationActivityUnavailable label={evaluationHold.label} /></div> : null}
        <section className="rounded-[28px] border border-violet-100 bg-white p-5 shadow-[0_18px_50px_rgba(88,28,135,0.10)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><div className="text-[11px] font-black uppercase tracking-[0.2em] text-violet-700">4. Preview PowerPoint</div><div className="mt-1 text-sm font-medium text-slate-500">สัดส่วน 16:9 · 1 สไลด์ · แสดง QA Tag ครบทุกประเภท</div></div><button type="button" onClick={() => void handleExportPptx()} disabled={!ready || !canExport || exporting} className="rounded-2xl bg-violet-700 px-5 py-3 text-sm font-black text-white shadow-sm transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:bg-slate-300">{exporting ? "กำลังสร้าง PowerPoint..." : "5. Generate PowerPoint (.pptx)"}</button></div>
          <div className="overflow-x-auto rounded-[24px] border border-violet-100 bg-slate-100 p-3"><div className="h-[648px] w-[1152px] overflow-hidden rounded-[8px] bg-white shadow-[0_18px_50px_rgba(15,23,42,0.14)]"><div style={{ transform: "scale(0.72)", transformOrigin: "top left", width: 1600, height: 900 }}>{preview || <div className="flex h-full items-center justify-center text-xl text-slate-500">{loading?"กำลังโหลดข้อมูล...":evaluationHold?evaluationHold.label:"เลือกช่วงเวลาที่มีข้อมูลเพื่อดู Preview"}</div>}</div></div></div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><div className="text-sm font-medium text-slate-600">{loading ? "กำลังโหลดข้อมูล..." : currentCases.length ? `${currentCases.length} เคส · ${agentCount} Agents · ${topics.length} Topics` : "ไม่พบเคสในขอบเขตที่เลือก"}</div>{!canExport?<span className="text-sm text-amber-700">บัญชีนี้ไม่มีสิทธิ์ Export รายงาน</span>:null}{statusMessage ? <div role="status" className={`rounded-xl px-3 py-2 text-sm font-bold ${statusMessage.includes("ไม่สำเร็จ") ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{statusMessage}</div> : null}</div>
        </section>
      </div>
    </div>
  );
}

type WeeklySlideModel = { mode: TimeView; compare: boolean; selectedWeek: PeriodBucket; comparisonWeek?: PeriodBucket; scopeLabel: string; currentCases: SlideCase[]; currentAverage: number; comparisonAverage: number; weekChange: number | null; overallGrade: string; agentCount: number; incentive: number; reviewCounts: { original: number; revised: number }; grades: Record<string, number>; topics: TopicComparison[]; selectedAgent: string };
type SlideElement = { kind: "rect" | "text" | "logo"; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; radius?: number; value?: string; size?: number; color?: string; bold?: boolean; align?: "left" | "center" | "right" };

// Allocate the entire available body to the two aligned Topic pairs.
// Every tag stays on the single slide; only row spacing/type size scales with density.
function balancedTopicRows(counts: number[], budget: number) {
  const demand=[Math.max(1,counts[0],counts[1]),Math.max(1,counts[2],counts[3])];
  const available=budget-2*TOPIC_BASE_HEIGHT;
  const pitch=Math.min(24,available/(demand[0]+demand[1]));
  const heights=demand.map(n=>TOPIC_BASE_HEIGHT+n*pitch);
  const spare=budget-heights[0]-heights[1];
  heights[0]+=spare/2;heights[1]+=spare/2;
  return {heights,pitch};
}

// Conservative width estimate used by both renderers, including Thai vowel/tone marks.
// Keep the full text, reducing its size rather than truncating labels.
function fittedSlideSize(value: string, width: number, preferred: number) {
  const units=Array.from(value.normalize("NFC")).reduce((n,ch)=>n+(/\p{Mark}/u.test(ch)?0:/\s/u.test(ch)?0.34:/[\u0E00-\u0E7F]/u.test(ch)?0.85:/[A-Z0-9]/.test(ch)?0.72:0.64),0);
  return Math.min(preferred,(width-4)/Math.max(1,units));
}

export function buildWeeklySlide(model: WeeklySlideModel): SlideElement[] {
  const { mode, compare, selectedWeek, comparisonWeek, scopeLabel, currentCases, currentAverage, comparisonAverage, weekChange, overallGrade, agentCount, incentive, reviewCounts, grades, topics, selectedAgent } = model;
  const elements: SlideElement[] = [];
  const rect = (x: number,y: number,w: number,h: number,fill: string,stroke = "",radius = 0) => elements.push({kind:"rect",x,y,w,h,fill,stroke,radius});
  const text = (value: string,x: number,y: number,w: number,h: number,size: number,bold = false,color = COLORS.navy,align: "left" | "center" | "right" = "left") => elements.push({kind:"text",value,x,y,w,h,size,bold,color,align});
  const panel = (x: number,y: number,w: number,h: number,fill = COLORS.white) => rect(x,y,w,h,fill,COLORS.border,8);
  const percent = (n: number) => n.toFixed(2)+"%";
  const change = (n: number | null) => n === null ? "ไม่มีข้อมูลเทียบ" : (n >= 0 ? "เพิ่มขึ้น " : "ลดลง ")+percent(Math.abs(n));
  const changeColor = (n: number | null) => n === null ? COLORS.muted : n >= 0 ? COLORS.green : COLORS.red;
  const total = currentCases.length;
  const previousWeekLabel = comparisonWeek?.shortLabel || "";
  const currentWeekLabel = selectedWeek.shortLabel;
  rect(0,0,1280,720,COLORS.white);
  rect(42,24,6,47,COLORS.purple);
  text(reportTitle(mode,compare),60,23,760,35,29,true);
  text(scopeLabel+" | "+(compare&&comparisonWeek?comparisonWeek.label+" เทียบกับ ":"")+selectedWeek.label,60,59,980,20,13,false,COLORS.muted);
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
    panel(x,89,cardW,58);
    rect(x+2,89,cardW-4,3,k.accent);
    text(k.label,x+12,96,cardW-24,13,10,true,COLORS.muted);
    text(k.value,x+12,112,cardW*0.49,26,fittedSlideSize(k.value,cardW*0.49,21),true,k.valueColor);
    const noteWidth=cardW*0.43;
    text(k.note,x+cardW-noteWidth-10,113,noteWidth,24,fittedSlideSize(k.note,noteWidth,9),false,COLORS.muted,"right");
  });
  panel(43,155,725,77);
  const summaryTitle=compare?mode==="weekly"?"WEEK-OVER-WEEK SCORE":mode==="monthly"?"MONTH-OVER-MONTH SCORE":"YEAR-OVER-YEAR SCORE":"PERIOD PERFORMANCE SCORE";
  text(summaryTitle,58,162,425,17,14,true);
  if(compare)text(change(weekChange),490,162,257,17,12,true,changeColor(weekChange),"right");
  (compare?[{label:previousWeekLabel,value:comparisonAverage,color:COLORS.purpleLight,y:190},{label:currentWeekLabel,value:currentAverage,color:COLORS.purple,y:212}]:[{label:currentWeekLabel,value:currentAverage,color:COLORS.purple,y:202}]).forEach(row=>{
    text(row.label,58,row.y-5,160,18,fittedSlideSize(row.label,160,11),false,COLORS.muted);
    rect(225,row.y,400,9,"E6E8F0","",5);
    rect(225,row.y,Math.max(0,Math.min(100,row.value))*400/100,9,row.color,"",5);
    text(percent(row.value),640,row.y-5,108,19,14,true,COLORS.navy,"right");
  });
  panel(779,155,458,77);
  text("REVIEW STATUS & GRADE MIX",795,162,426,18,14,true);
  text("Original "+reviewCounts.original+" เคส ("+percent(total?100*reviewCounts.original/total:0)+")",795,183,210,20,11,true);
  text("Revised "+reviewCounts.revised+" เคส ("+percent(total?100*reviewCounts.revised/total:0)+")",1005,183,215,20,11,true,COLORS.muted,"right");
  rect(795,204,425,1,COLORS.border);
  text("Grade Mix",795,208,110,17,11,true,COLORS.muted);
  text(["A","B","C","D","F","G"].map(g=>g+" "+(grades[g]||0)).join("    "),904,208,316,17,12,true,COLORS.navy,"right");
  text("TOPIC PERFORMANCE & ERROR ANALYSIS",43,240,780,22,16,true);
  text("QA Error Analysis | "+total+(total===1?" Evaluated Case":" Evaluated Cases"),825,242,412,19,11,false,COLORS.muted,"right");

  const counts=Array.from({length:4},(_,i)=>topics[i]?.tags.length||0);
  const top=267,bottom=680,gap=10;
  const plan=balancedTopicRows(counts,bottom-top-gap);
  Array.from({length:4}).forEach((_,index)=>{
    const topic=topics[index];
    const row=index<2?0:1;
    const x=index%2===0?43:648,y=row===0?top:top+plan.heights[0]+gap,w=589,h=plan.heights[row];
    const palette=TOPIC_COLORS[index];
    panel(x,y,w,h,palette.background);
    if(!topic){text("NO TOPIC DATA",x+12,y+30,w-24,25,13,true,COLORS.muted,"center");return;}
    rect(x+12,y+9,30,30,COLORS.white,"",5);
    text(String(index+1).padStart(2,"0"),x+12,y+9,30,30,13,true,palette.accent,"center");
    const match=topic.title.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    const thai=match?match[1]:topic.title;
    const english=match?match[2]:"";
    const titleWidth=compare?300:408;
    text(thai,x+50,y+7,titleWidth,english?20:32,fittedSlideSize(thai,titleWidth,15),true);
    if(english)text(english,x+50,y+26,titleWidth,14,fittedSlideSize(english,titleWidth,10.5),false,COLORS.muted);
    if(compare){
      text(previousWeekLabel,x+354,y+8,64,13,fittedSlideSize(previousWeekLabel,64,9),false,COLORS.muted,"center");
      text(topic.previousPercent===null?"–":percent(topic.previousPercent),x+354,y+22,64,17,12,true,COLORS.muted,"center");
      text(currentWeekLabel,x+424,y+8,70,13,fittedSlideSize(currentWeekLabel,70,9),false,COLORS.muted,"center");
      text(percent(topic.currentPercent),x+424,y+21,70,20,16,true,palette.accent,"center");
      const delta=change(topic.changePercent);
      text(delta,x+498,y+12,78,26,fittedSlideSize(delta,78,11),true,changeColor(topic.changePercent),"right");
    }else{
      text(currentWeekLabel,x+464,y+8,111,13,fittedSlideSize(currentWeekLabel,111,10),false,COLORS.muted,"right");
      text(percent(topic.currentPercent),x+464,y+21,111,22,17,true,palette.accent,"right");
    }
    rect(x+13,y+47,3,15,palette.accent,"",1);
    text("ประเด็นข้อผิดพลาดที่ตรวจพบ (QA Tag)",x+22,y+43,385,20,12,true);
    const caseCountHeader = "จำนวนเคส ("+total.toLocaleString("en-US")+")";
    text(caseCountHeader,x+399,y+44,85,18,fittedSlideSize(caseCountHeader,85,10.5),false,COLORS.muted,"right");
    text("สัดส่วน (%)",x+489,y+44,86,18,10.5,false,COLORS.muted,"right");
    rect(x+13,y+64,w-26,1,COLORS.border);
    const tags=topic.tags;
    const pitch=Math.min(24,(h-TOPIC_BASE_HEIGHT)/Math.max(1,tags.length));
    const rowSize=Math.min(TAG_FONT_SIZE,pitch*0.74);
    if(!tags.length){
      text("ไม่พบ QA Tag ข้อผิดพลาด",x+23,y+66,380,pitch,rowSize,false,COLORS.muted);
      return;
    }
    tags.forEach((tag,j)=>{
      const yy=y+TOPIC_BASE_HEIGHT+j*pitch;
      const dot=Math.min(5,pitch*0.35);
      rect(x+16,yy+(pitch-dot)/2,dot,dot,palette.accent,"",2);
      text(tag.name,x+28,yy,377,pitch,fittedSlideSize(tag.name,377,rowSize),false);
      const count=tag.count.toLocaleString("en-US");
      text(count,x+409,yy,75,pitch,fittedSlideSize(count,75,rowSize),true,COLORS.navy,"right");
      text(percent(tag.percent),x+497,yy,74,pitch,rowSize,true,palette.accent,"right");
    });
  });
  rect(43,689,1194,1,COLORS.border);
  text(errorTagFootnote(total,compare),43,691,1012,20,9,false,COLORS.muted);
  text("Robinhood Quality Assurance",1057,691,180,20,9,true,"7044F0","right");
  return elements;
}

function WeeklyComparisonPreview({elements}:{elements: SlideElement[]}) {
  const scale=1.25;
  return <div className="relative overflow-hidden bg-white" style={{width:1600,height:900,fontFamily:"Kanit, sans-serif"}}>
    {elements.map((e,index)=>{
      const box: React.CSSProperties={position:"absolute",left:e.x*scale,top:e.y*scale,width:e.w*scale,height:e.h*scale,boxSizing:"border-box"};
      if(e.kind==="logo")return <img key={index} src={QA_REPORT_LOGO} alt="Robinhood" style={{...box,objectFit:"contain"}}/>;
      if(e.kind==="rect")return <div key={index} style={{...box,backgroundColor:"#"+(e.fill||COLORS.white),border:e.stroke?"1px solid #"+e.stroke:undefined,borderRadius:(e.radius||0)*scale}}/>;
      return <div key={index} title={e.value} style={{...box,display:"flex",alignItems:"center",justifyContent:e.align==="right"?"flex-end":e.align==="center"?"center":"flex-start",whiteSpace:"nowrap",overflow:"hidden",fontFamily:"Kanit, sans-serif",fontWeight:e.bold?700:400,fontSize:(e.size||12)*scale,lineHeight:1.15,color:"#"+(e.color||COLORS.navy)}}>{e.value}</div>;
    })}
  </div>;
}
