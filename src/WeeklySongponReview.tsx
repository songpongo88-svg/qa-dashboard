import React, {useEffect,useMemo,useState} from "react";
import * as XLSX from "xlsx";
import {fillSongponWorkbook, type SongponCell} from "./weeklySongponWorkbook";
import {loadCanonicalReportData, type CanonicalReportCase} from "./DashboardMockup";
import {isTestCaseEvaluation} from "./lib/evaluationScope";
import {fetchStoredCoachingRecords, type StoredCoachingRecord} from "./coachingStore";
import {fetchScheduleMonths, type ShiftScheduleMonth} from "./scheduleStore";
import {isWorkingEntry, isScheduleTemplatePerson} from "./ScheduleMockup";
import {getAppealScoreHold} from "./pendingAppealScore";
import {canonicalAgentIdentityKey} from "./lib/agentIdentity";

type Num = number | null;
type Period = {start:string;end:string};
const add = (day:string,n:number) => {const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const bangkokDate=(date:Date)=>{const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);return ["year","month","day"].map(type=>p.find(x=>x.type===type)?.value||"").join("-");};
const today = () => bangkokDate(new Date());
const lastWed = () => {const d=today();return add(d,-((new Date(d+"T12:00:00Z").getUTCDay()+4)%7));};
const iso = (v:unknown):string => {const s=String(v??"").trim();let m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return m[1]+"-"+m[2]+"-"+m[3];m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);if(m)return String(Number(m[3])>2400?Number(m[3])-543:Number(m[3]))+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");return "";};
const inPeriod=(d:string,p:Period)=>!!d&&d>=p.start&&d<=p.end;
const mean=(values:number[]):Num=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
const key=(v:unknown)=>canonicalAgentIdentityKey(v);
const agent=(c:CanonicalReportCase)=>key(c.agent||c.sourceAgentName);
const caseDay=(c:CanonicalReportCase)=>iso(c.caseDate)||iso(c.auditDate)|| (c.auditDateObj instanceof Date&&!isNaN(c.auditDateObj.getTime())?bangkokDate(c.auditDateObj):"");
const coachingDay=(c:StoredCoachingRecord)=>iso(c.actualCoaching?.date)|| (["Coached","Completed","Action Plan Submitted","QA Reviewed","Follow-up Next Month","Closed"].includes(c.status)?iso(c.coachingDate):"");
const unique=(list:string[])=>new Set(list.filter(Boolean)).size;
const format=(n:Num,pct=false)=>n===null?"—":(pct?(n*100).toFixed(2)+"%":Number(n.toFixed(2)).toLocaleString("en-US"));
const metrics=[
["QA score","Quality Assurance","% (type 98.4%)",7,"≥85%",0.85,"ge","Evaluation + Appeal"],
["Evaluated cases","Quality Assurance","count",7,"Monitor",null,"","Evaluation"],
["Agents evaluated","Quality Assurance","count",7,"Monitor",null,"","Evaluation"],
["Pass rate","Quality Assurance","% (type 98.4%)",7,"100%",1,"ge","Evaluation + Appeal"],
["Agents coached","Quality Assurance","count",8,"Monitor",null,"","Coaching"],
["Coaching completion","Quality Assurance","% (type 98.4%)",8,"100%",1,"ge","Coaching · appointments"],
["Repeat errors","Quality Assurance","count",8,"Monitor",null,"","Issue Tags · same agent / tag"],
["Post-coaching QA","Quality Assurance","% (type 98.4%)",8,"≥85%",0.85,"ge","Evaluation + Coaching"],
["Productivity / agent / day","Workforce Management","number",10,"≥60 cases",60,"ge","Oho"],
["Absenteeism","Workforce Management","% (type 98.4%)",10,"≤5%",0.05,"le","Empeo"],
["Occupancy","Workforce Management","% (type 98.4%)",10,"Baseline",null,"","Oho"],
["Utilization","Workforce Management","% (type 98.4%)",10,"Baseline",null,"","Oho + Empeo"],
["Schedule adherence","Workforce Management","% (type 98.4%)",10,"Baseline",null,"","Oho + Empeo"],
["OT hours","Workforce Management","count",10,"Monitor",null,"","Empeo"],
["Scheduled HC (per day)","Workforce Management","count",11,"Monitor",null,"","SCH"],
["Actual HC (per day)","Workforce Management","count",11,"Monitor",null,"","Empeo"],
["Required HC (per day)","Workforce Management","count",11,"Monitor",null,"","Staffing Plan"],
["Incoming cases","Workforce Management","count",11,"Monitor",null,"","Oho"],
["Planned OT hours","Additional KPIs (no slide yet)","number","New","0 hours",0,"le","SCH · Dec 2026 policy"],
["Staffing coverage","Additional KPIs (no slide yet)","% (type 98.4%)","New","≥95%",0.95,"ge","Empeo + Staffing Plan"]
] as const;
const dates=(p:Period)=>{const out:string[]=[];for(let d=p.start;d<=p.end;d=add(d,1))out.push(d);return out;};
const allowedAgent=(c:CanonicalReportCase)=>!!agent(c);
export default function WeeklySongponReview({cases,qaReady,qaLoading,onRefresh,canExport}:{cases:CanonicalReportCase[];qaReady:boolean;qaLoading:boolean;onRefresh:()=>Promise<void>;canExport:boolean}) {
const [range,setRange]=useState<Period>(()=>{const end=lastWed();return {start:add(end,-6),end};});
const {start,end}=range;
const rangeDays=Math.round((Date.parse(end+"T12:00:00Z")-Date.parse(start+"T12:00:00Z"))/86400000)+1;
const isOriginalPeriod=start==="2026-12-03"&&end==="2026-12-09";
const [tab,setTab]=useState("Weekly Overview");
const [coaching,setCoaching]=useState<StoredCoachingRecord[]|null>(null);
const [sch,setSch]=useState<ShiftScheduleMonth[]|null>(null);
const [errors,setErrors]=useState<string[]>([]);
const [busy,setBusy]=useState(false);
const [loaded,setLoaded]=useState("");
const [notice,setNotice]=useState("");
const [attempt,setAttempt]=useState(0);
const [template,setTemplate]=useState<File|null>(null);
useEffect(()=>{let alive=true;setBusy(true);setErrors([]);void Promise.allSettled([fetchStoredCoachingRecords(),fetchScheduleMonths()]).then(([c,s])=>{if(!alive)return;const e:string[]=[];if(c.status==="fulfilled")setCoaching(c.value);else {setCoaching(null);e.push("Coaching: โหลดไม่สำเร็จ");}if(s.status==="fulfilled")setSch(s.value);else {setSch(null);e.push("SCH: โหลดไม่สำเร็จ");}setErrors(e);setLoaded(new Date().toLocaleString("en-GB",{timeZone:"Asia/Bangkok"}));setBusy(false);});return()=>{alive=false;};},[attempt]);
const periods:Period[]=useMemo(()=>[{start:add(start,-rangeDays),end:add(start,-1)},{start,end},{start:end.slice(0,7)+"-01",end}],[start,end,rangeDays]);
const completed=useMemo(()=> (coaching||[]).filter(c=>coachingDay(c)&&["Coached","Completed","Action Plan Submitted","QA Reviewed","Follow-up Next Month","Closed"].includes(c.status)),[coaching]);
const cohort=useMemo(()=>new Set(cases.filter(allowedAgent).map(agent)),[cases]);
const isChatAgent=(e:{agentName:string;nickname:string;section:string})=>!!key(e.agentName)&&!isScheduleTemplatePerson(e.agentName,e.nickname)&&!/senior|sernior|supervisor|team lead|manager/i.test(e.section||"")&&(/chat|non[\s_-]*voice/i.test(e.section||"")||cohort.has(key(e.agentName)));
const scheduleRows=useMemo(()=> (sch||[]).flatMap(m=>m.entries||[]),[sch]);
const dailyHeadcount=(d:string):Num=>{
 if(!sch)return null;
 const month=sch.find(m=>m.monthKey===d.slice(0,7));if(!month)return null;
 const roster=new Set(month.entries.filter(isChatAgent).map(e=>key(e.agentName)));
 if(!roster.size)return null;
 const byAgent=new Map(month.entries.filter(e=>iso(e.date)===d&&isChatAgent(e)).map(e=>[key(e.agentName),e]));
 if([...roster].some(k=>!byAgent.has(k)))return null;
 let count=0;
 for(const e of byAgent.values()){
   const status=String(e.status||"").trim().toUpperCase(),code=String(e.shiftCode||"").trim().toUpperCase();
   if(["OFF","AL","SL","PL","BL","LW","AB"].includes(status)||["OFF","AL","SL","PL","BL","LW","AB"].includes(code))continue;
   if(isWorkingEntry(e))count++;else return null;
 }
 return count;
};
const scheduled=(p:Period):Num=>{const counts=dates(p).map(dailyHeadcount);return counts.some(n=>n===null)?null:mean(counts.filter((n):n is number=>n!==null));};
const plannedOt=(p:Period):Num=>p.start>="2026-12-02"&&p.end<="2026-12-31"&&scheduled(p)!==null?0:null;
const caseRows=(p:Period)=>cases.filter(c=>inPeriod(caseDay(c),p)&&Number.isFinite(c.finalScore)&&allowedAgent(c));
const score=(p:Period):Num=>{if(!qaReady)return null;const r=caseRows(p);return getAppealScoreHold(r)?null:mean(r.map(c=>c.finalScore/100));};
const coachedRows=(p:Period)=>completed.filter(c=>inPeriod(coachingDay(c),p)&&cohort.has(key(c.agent)));
const afterRows=(p:Period)=>caseRows(p).filter(c=>completed.some(x=>key(x.agent)===agent(c)&&coachingDay(x)<caseDay(c)));
const coachingCompletion=(p:Period):Num=>{
 if(!coaching||!qaReady)return null;
 const planned=coaching.filter(c=>cohort.has(key(c.agent))&&c.status!=="No Coaching Required"&&c.status!=="Draft"&&inPeriod(iso(c.appointment?.date)||iso(c.coachingDate),p));
 const required=new Map<string,StoredCoachingRecord>();
 for(const c of planned){const k=key(c.agent)+"|"+c.monthKey;const old=required.get(k);if(!old||c.updatedAt>old.updatedAt)required.set(k,c);}
 if(!required.size)return null;
 return [...required.values()].filter(c=>completed.includes(c)&&coachingDay(c)<=p.end).length/required.size;
};
const repeatErrors=(p:Period):Num=>{
 const r=caseRows(p);if(!qaReady||!r.length||getAppealScoreHold(r))return null;
 const seen=new Set<string>();let repeats=0;
 for(const c of [...r].sort((a,b)=>caseDay(a).localeCompare(caseDay(b))||a.caseId.localeCompare(b.caseId))){
   const tags=new Set<string>();
   for(const original of c.topics||[]){
     const revised=c.revisedTopics?.find(t=>t.code===original.code);
     const t=revised||original;
     if(t.max<=0||t.score>=t.max)continue;
     const effective=t.issueTags??original.issueTags;
     if(!effective?.length)return null;
     for(const tag of effective){const v=String(tag).trim().toLowerCase();if(v)tags.add(v);}
   }
   for(const tag of tags){const k=agent(c)+"|"+tag;if(seen.has(k))repeats++;else seen.add(k);}
 }
 return repeats;
};
const values=(p:Period):Num[]=>{const r=caseRows(p);const after=afterRows(p);const held=!!getAppealScoreHold(r);return [score(p),qaReady?r.length:null,qaReady?unique(r.map(agent)):null,qaReady&&!held&&r.length?r.filter(c=>c.finalScore>=85).length/r.length:null,coaching&&qaReady?unique(coachedRows(p).map(c=>key(c.agent))):null,coachingCompletion(p),repeatErrors(p),qaReady&&coaching&&!getAppealScoreHold(after)?mean(after.map(c=>c.finalScore/100)):null,null,null,null,null,null,null,scheduled(p),null,null,null,plannedOt(p),null];};
const data=periods.map(values);
const status=(i:number,n:Num)=>{const m=metrics[i];return n===null?"No data":m[5]===null?"Monitoring":(m[6]==="le"?n<=m[5]:n>=m[5])?"Achieved":"Not achieved";};
const wow=(i:number):Num=>{const a=data[0][i],b=data[1][i];return a===null||b===null?null:metrics[i][2].startsWith("%")?b-a:a===0?null:b/a-1;};
const trend=Array.from({length:6},(_,i)=>{const e=add(end,-rangeDays*(5-i));const p={start:add(e,1-rangeDays),end:e};return {period:p,value:score(p)};});
const individuals=useMemo(()=>{const p=periods[1], m=new Map<string,{name:string;nickname:string;rows:CanonicalReportCase[]}>();for(const e of scheduleRows.filter(e=>inPeriod(iso(e.date),p)&&isChatAgent(e))){const k=key(e.agentName);if(k&&!m.has(k))m.set(k,{name:e.agentName,nickname:e.nickname||e.agentName,rows:[]});}for(const c of cases.filter(c=>inPeriod(caseDay(c),p)&&allowedAgent(c))){const k=agent(c);if(!m.has(k))m.set(k,{name:c.agent,nickname:c.agent,rows:[]});m.get(k)!.rows.push(c);}return [...m.values()].sort((a,b)=>a.nickname.localeCompare(b.nickname,"th"));},[cases,scheduleRows,cohort,periods]);
const card="rounded-xl border border-slate-200 bg-white p-4";
const periodLabel=(p:Period)=>p.start+" – "+p.end;
const exportXlsx=async()=>{if(!canExport||qaLoading||busy||!qaReady)return;const book=XLSX.utils.book_new();const rows:any[][]=[["ROBINHOOD | WEEKLY DATA INPUT — Songpon"],["Blank = no data; percentages stored as Excel percentages"],["","","","","","",periodLabel(periods[0]),periodLabel(periods[1]),"",periodLabel(periods[2])],["PIC","Section","Metric","Unit","Slide","Target","LW","CW","WoW","MTD","Status"]];metrics.forEach((m,i)=>rows.push(["Songpon",m[1],m[0],m[2],m[3],m[4],data[0][i],data[1][i],wow(i),data[2][i],status(i,data[1][i])]));
rows.push([],[rangeDays===7?"SIX-WEEK TREND":"SIX-PERIOD TREND"],["PIC","Metric","Slide","Unit",...trend.map(t=>periodLabel(t.period))],["Songpon","QA score",7,"% (type 98.4%)",...trend.map(t=>t.value)],[],["CHART BREAKDOWN"],["PIC","Chart / purpose","Item / category","Unit","Slide","CW value"],["Songpon","QA before vs after coaching",null,"% (type 98.4%)",8,null],["Songpon","Repeat errors before / after",null,"count",8,null],["Songpon","Headcount per day","Scheduled HC","count",11,data[1][14]],["Songpon","Headcount per day","Actual HC","count",11,null],["Songpon","Headcount per day","Required HC","count",11,null],[],["INDIVIDUAL AGENT PERFORMANCE | Songpon"],["PIC","Agent","FRT (sec)","AHT (sec)","Cases/day","QA %","Wrong esc. %"]);
const trendExportRow=rows.findIndex(row=>row[0]==="Songpon"&&row[1]==="QA score");const firstIndividual=rows.length;individuals.forEach(a=>rows.push(["Songpon",a.nickname,null,null,null,getAppealScoreHold(a.rows)?null:mean(a.rows.map(c=>c.finalScore/100)),null]));
if(template){try{
const bytes=await template.arrayBuffer();const original=XLSX.read(bytes,{type:"array"});const target=original.Sheets["Weekly Input"];if(!target)throw new Error("ไม่พบ Weekly Input");
const originalRows=XLSX.utils.sheet_to_json<any[]>(target,{header:1,raw:true,defval:null});
if(!isOriginalPeriod)throw new Error("Template นี้ใช้ช่วง 3–9 Dec 2026 เท่านั้น; เลือก Export แยกสำหรับช่วงอื่น");
const text=(v:any)=>String(v??"").trim();
if(text(originalRows[3]?.[0])!=="PIC"||text(originalRows[3]?.[2])!=="Metric"||text(originalRows[2]?.[6])!=="26 Nov - 2 Dec"||text(originalRows[2]?.[7])!=="3-9 Dec"||text(originalRows[2]?.[9])!=="1-9 Dec")throw new Error("รอบหรือรูปแบบ Template ไม่ตรง");
const updates:SongponCell[]=[];
const addCell=(r:number,c:number,v:Num|string,pct=false)=>{if(v!==null)updates.push({address:XLSX.utils.encode_cell({r,c}),value:v,percentage:pct});};
const songpon=(row:any[])=>text(row[0]).toLowerCase()==="songpon";
const findUnique=(label:string,match:(row:any[])=>boolean)=>{const hits=originalRows.flatMap((row,r)=>songpon(row)&&match(row)?[r]:[]);if(hits.length!==1)throw new Error("ไม่พบแถวเดียวที่ตรงกับ Songpon: "+label);return hits[0];};
const permitted=new Set<string>();
const permit=(r:number,cols:number[])=>cols.forEach(c=>permitted.add(XLSX.utils.encode_cell({r,c})));
metrics.forEach((m,i)=>{const r=findUnique(m[0],row=>text(row[1])===m[1]&&text(row[2])===m[0]);permit(r,[6,7,9]);[6,7,9].forEach((c,j)=>addCell(r,c,data[j][i],m[2].startsWith("%")));});
const trendRow=findUnique("Six-week QA score",row=>text(row[1])==="QA score"&&text(row[2])==="7");permit(trendRow,[4,5,6,7,8,9]);trend.forEach((t,j)=>addCell(trendRow,j+4,t.value,true));
findUnique("QA before vs after coaching",row=>text(row[1])==="QA before vs after coaching");findUnique("Repeat errors before / after",row=>text(row[1])==="Repeat errors before / after");
const headRows=originalRows.flatMap((row,r)=>songpon(row)&&text(row[1])==="Headcount per day"?[r]:[]);
if(headRows.length!==3)throw new Error("Headcount breakdown ไม่ตรง");
const headRow=headRows.find(r=>text(originalRows[r][2])==="Scheduled HC"&&!target[XLSX.utils.encode_cell({r,c:5})]?.f)??headRows.find(r=>!text(originalRows[r][2])&&!text(originalRows[r][5])&&!target[XLSX.utils.encode_cell({r,c:5})]?.f);
if(data[1][14]!==null&&headRow!==undefined){permit(headRow,[2,5]);addCell(headRow,2,"Scheduled HC");addCell(headRow,5,data[1][14]);}
const individualHeader=originalRows.findIndex(row=>text(row[0])==="PIC"&&text(row[1])==="Agent"&&text(row[5])==="QA %");
if(individualHeader<0)throw new Error("ไม่พบ Individual Agent Performance");
for(let r=individualHeader+1;r<originalRows.length&&songpon(originalRows[r]);r++){const row=originalRows[r];if(!text(row[1]))continue;const matches=individuals.filter(x=>key(x.nickname)===key(row[1])||key(x.name)===key(row[1]));if(matches.length===1){const n=getAppealScoreHold(matches[0].rows)?null:mean(matches[0].rows.map(c=>c.finalScore/100));permit(r,[5]);addCell(r,5,n,true);}}
const result=await fillSongponWorkbook(bytes,updates,permitted);const url=URL.createObjectURL(result);const link=document.createElement("a");link.href=url;link.download="RBH_OPS_Weekly_Data_Input_"+end+"_Songpon_Updated.xlsx";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice("Export สำเร็จ · อัปเดต "+updates.length+" เซลล์เฉพาะ Songpon โดยคงสูตรและ Sheet อื่นไว้");return;
}catch(err){setNotice("Export ไม่สำเร็จ: "+(err instanceof Error?err.message:String(err)));return;}}
const sheet=XLSX.utils.aoa_to_sheet(rows);const fmt=(r:number,c:number)=>{const x=sheet[XLSX.utils.encode_cell({r,c})];if(x&&typeof x.v==="number")x.z="0.00%";};
metrics.forEach((m,i)=>{if(m[2].startsWith("%"))[6,7,9].forEach(c=>fmt(i+4,c));fmt(i+4,8);});for(let c=4;c<10;c++)fmt(trendExportRow,c);individuals.forEach((a,i)=>fmt(firstIndividual+i,5));sheet["!cols"]=[{wch:16},{wch:32},{wch:32},{wch:20},{wch:13},{wch:18},{wch:23},{wch:23},{wch:16},{wch:23},{wch:18}];XLSX.utils.book_append_sheet(book,sheet,"Weekly Input");XLSX.writeFile(book,"RBH_OPS_Weekly_Data_Input_"+start+"_to_"+end+"_Songpon.xlsx");setNotice("Export Songpon สำเร็จ — เฉพาะข้อมูลที่คำนวณได้");};
return <main className="min-h-screen bg-[#f7f8fc] p-5 text-slate-900" style={{fontFamily:"var(--qa-web-font)"}}><div className="mx-auto max-w-[1500px] space-y-4"><header className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-xs font-medium uppercase tracking-wider text-violet-700">Operations / Weekly Operations Review</div><h1 className="mt-2 text-2xl font-semibold">Weekly Business &amp; Operations Review</h1><p className="text-sm text-slate-500">RBH_OPS Weekly Data Input · PIC: Songpon · Read-only</p></div><div className="flex gap-2"><button type="button" disabled={busy||qaLoading} onClick={()=>{void onRefresh();setAttempt(x=>x+1);}} className="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50">Refresh</button><button type="button" disabled={!canExport||!qaReady||qaLoading||busy} onClick={exportXlsx} className="rounded-lg bg-violet-700 px-4 py-2 text-sm text-white disabled:opacity-50">Export Songpon Excel</button></div></header>
<div className="grid gap-3 lg:grid-cols-3"><div className={card+" lg:col-span-3"}><div className="flex flex-wrap items-end gap-3"><label className="text-xs text-slate-500">Start date<input type="date" value={start} max={today()} onChange={e=>{const v=e.target.value;if(v&&v<=today()){setRange(r=>({start:v,end:v>r.end?v:r.end}));setNotice("");}}} className="mt-1 block w-full rounded-md border p-2 text-sm text-slate-900"/></label><label className="text-xs text-slate-500">End date<input type="date" value={end} max={today()} onChange={e=>{const v=e.target.value;if(v&&v<=today()){setRange(r=>({start:v<r.start?v:r.start,end:v}));setNotice("");}}} className="mt-1 block w-full rounded-md border p-2 text-sm text-slate-900"/></label><div className="pb-2 text-sm font-medium">{rangeDays} day{rangeDays===1?"":"s"}</div><button type="button" onClick={()=>{const e=lastWed();setRange({start:add(e,-6),end:e});setNotice("");}} className="rounded-md border bg-white px-3 py-2 text-sm">Reset to reporting week</button></div><p className="mt-2 text-xs text-slate-500">Select any date range. LW uses the preceding equal-length period; MTD uses the month of the end date.</p></div>{periods.map((p,i)=><div key={i} className={card}><div className="text-xs text-slate-500">{rangeDays===7?["Last Week · LW","Current Week · CW","Month to Date · MTD"][i]:["Previous Period · LW","Selected Period · CW","Month to Date · MTD"][i]}</div><div className="mt-2 text-sm font-semibold">{periodLabel(p)}</div></div>)}</div>
<div className="rounded-xl border border-violet-100 bg-violet-50 p-3 text-xs text-slate-700">ไม่ต้องกรอกตัวเลขเอง · QA ใช้ Case Date และคะแนนหลังอุทธรณ์จาก Report Center · SCH เฉลี่ยจำนวน Chat/Non Voice Agent และ Agent ที่มีประวัติ QA (ไม่รวม Senior/หัวหน้าทีม) ที่มีเวลาทำงานตามตาราง (ไม่ใช่ Actual HC) · Coaching completion = นัด Coaching ที่ครบภายในวันสิ้นสุด / นัดในช่วงที่เลือก · Repeat errors = Tag เดิมของคนเดิมที่เกิดซ้ำในช่วงที่เลือก (หลังอุทธรณ์) · Planned OT = 0 ตามนโยบาย 2–31 ธ.ค. เมื่อ SCH ครบ · ช่อง — คือข้อมูลไม่พอ{end===today()?" · รอบวันนี้ยังไม่สิ้นสุด":""}{loaded?" · โหลดแหล่งข้อมูล "+loaded:""}</div>
{notice&&<div className="rounded-lg bg-white p-3 text-sm">{notice}</div>}{(qaLoading||busy||!qaReady||errors.length>0)&&<div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">{qaLoading||busy?"กำลังโหลดข้อมูล · ":""}{!qaReady&&!qaLoading?"QA: โหลดข้อมูลไม่ได้หรือไม่ครบ · ":""}{errors.join(" · ")}</div>}
<div className="flex flex-wrap gap-2">{["Weekly Overview","Quality Assurance","Workforce Management","Data Sources","Report Center"].map(t=><button key={t} onClick={()=>setTab(t)} type="button" className={"rounded-lg px-4 py-2 text-sm "+(tab===t?"bg-violet-100 text-violet-800":"bg-white text-slate-600")}>{t}</button>)}</div>
{tab==="Weekly Overview"&&<div className="grid gap-3 md:grid-cols-4">{[0,1,4,14].map(i=><div className={card} key={i}><div className="text-xs text-slate-500">{metrics[i][0]}</div><div className="my-2 text-2xl font-semibold">{format(data[1][i],metrics[i][2].startsWith("%"))}</div><div className="text-xs text-slate-500">{metrics[i][7]}</div></div>)}</div>}
{["Weekly Overview","Quality Assurance","Workforce Management"].includes(tab)&&<section className={card}><h2 className="mb-3 text-lg font-semibold">Weekly KPI Summary</h2><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-600"><tr>{["Metric","Target","Data source","LW","CW","WoW","MTD","Status"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{metrics.map((m,i)=>((tab==="Quality Assurance"&&i>=8)||(tab==="Workforce Management"&&i<8))?null:<tr key={m[0]} className="border-b border-slate-100"><td className="p-3">{m[0]}</td><td className="p-3">{m[4]}</td><td className="p-3 text-xs text-slate-500">{m[7]}</td>{[data[0][i],data[1][i],wow(i),data[2][i]].map((n,j)=><td className="p-3 tabular-nums" key={j}>{format(n,j===2||m[2].startsWith("%"))}</td>)}<td className="p-3 text-xs">{status(i,data[1][i])}</td></tr>)}</tbody></table></div></section>}
{(tab==="Weekly Overview"||tab==="Quality Assurance")&&<><section className={card}><h2 className="mb-4 text-lg font-semibold">{rangeDays===7?"Six-week Trend":"Six-period Trend"} · QA score</h2><div className="grid grid-cols-6 gap-2">{trend.map(t=><div key={t.period.end} className="text-center"><div className="text-sm font-medium">{format(t.value,true)}</div><div className="my-2 flex h-28 items-end justify-center rounded-lg bg-slate-50">{t.value!==null&&<div className="w-1/2 rounded-t bg-violet-500" style={{height:Math.max(0,Math.min(100,t.value*100))+"%"}}/>}</div><div className="text-[10px] text-slate-500">{t.period.start.slice(5)} – {t.period.end.slice(5)}</div></div>)}</div></section><section className={card}><h2 className="mb-3 text-lg font-semibold">Individual Agent Performance · CW</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{["Agent","FRT (sec)","AHT (sec)","Cases/day","QA %","Wrong esc. %"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{individuals.map(a=><tr key={a.name} className="border-b border-slate-100"><td className="p-3">{a.nickname}<div className="text-xs text-slate-500">{a.name}</div></td><td className="p-3">—</td><td className="p-3">—</td><td className="p-3">—</td><td className="p-3">{format(getAppealScoreHold(a.rows)?null:mean(a.rows.map(c=>c.finalScore/100)),true)}</td><td className="p-3">—</td></tr>)}</tbody></table></div></section></>}
{(tab==="Workforce Management"||tab==="Weekly Overview")&&<section className={card}><h2 className="mb-3 text-lg font-semibold">Headcount per day · CW</h2><div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{dates(periods[1]).map(d=><div className="rounded-lg bg-slate-50 p-3 text-center" key={d}><div className="text-xs text-slate-500">{d.slice(5)}</div><div className="mt-2 text-lg" title={dailyHeadcount(d)===null?"SCH ไม่มีข้อมูลครบหรือไม่สามารถอ่านกะได้":"จำนวน Agent ตามตาราง SCH"}>{format(dailyHeadcount(d))}</div></div>)}</div></section>}
{tab==="Data Sources"&&<section className={card}><h2 className="mb-3 text-lg font-semibold">Data Sources</h2>{[["Evaluation + Appeal",qaReady?"Loaded":"Unavailable"],["Coaching",coaching?"Loaded":"Unavailable"],["SCH",sch?"Loaded":"Unavailable"],["Oho / Empeo / Staffing Plan","Not connected"],["Coaching completion / repeat errors","Calculated when source data complete"],["Planned OT","0 only for verified SCH · 2–31 Dec 2026 policy"]].map(([name,s])=><div className="flex justify-between border-b p-3 text-sm" key={name}><span>{name}</span><span className="text-slate-500">{s}</span></div>)}</section>}
{tab==="Report Center"&&<section className={card}><h2 className="text-lg font-semibold">Export &amp; Review</h2><p className="my-3 text-sm text-slate-600">ไฟล์แยกเฉพาะ PIC Songpon: 20 KPI, Six-week Trend, Chart Breakdown และ Individual Agent Performance · ไม่แก้ไขข้อมูล PIC อื่น · ช่องข้อมูลภายนอกยังคงว่าง</p><p className="mb-3 text-sm">{data[1].filter(n=>n!==null).length} / 20 KPI มีข้อมูล CW</p><div className="mb-4 rounded-lg border border-slate-200 p-3 text-sm"><div className="mb-2 font-semibold">Missing data · PIC Songpon</div>{metrics.map((m,i)=>data[1][i]===null?<div key={m[0]} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 py-2"><span>{m[0]}</span><span className="text-xs text-slate-500">{m[7]}</span></div>:null)}</div><label className="mb-3 block text-sm">เลือกไฟล์ RBH_OPS Weekly Data Input ต้นฉบับ (ไม่บังคับ)<input type="file" accept=".xlsx" key={template?template.name:"empty"} onChange={e=>setTemplate(e.target.files?.[0]||null)} className="mt-2 block w-full text-sm"/>{template&&<button type="button" className="mt-2 rounded border px-3 py-1" onClick={()=>setTemplate(null)}>Remove template</button>}</label><p className="mb-3 text-xs text-slate-500">{template?(isOriginalPeriod?"ระบบจะเติมเฉพาะ Songpon ในไฟล์ที่เลือก และคงค่าเดิมที่มีอยู่":"ช่วงที่เลือกไม่ตรง Template 3–9 Dec 2026 · นำไฟล์ออกเพื่อ Export ช่วงที่เลือก"):"หากไม่เลือกไฟล์ ระบบจะ Export ไฟล์แยกเฉพาะ Songpon ตามช่วงที่เลือก"}</p><button disabled={!canExport||!qaReady||qaLoading||busy} onClick={exportXlsx} type="button" className="rounded-lg bg-violet-700 px-4 py-2 text-sm text-white disabled:opacity-50">Export Songpon Excel</button></section>}
</div></main>;
}

// Independent workspace: App checks identical full-report permissions for route, nav and render.
export function WeeklySongponWorkspace({canExport}:{canExport:boolean}) {
  const [cases,setCases]=useState<CanonicalReportCase[]>([]);
  const [loading,setLoading]=useState(true);
  const [ready,setReady]=useState(false);
  const refresh=async()=>{setLoading(true);setReady(false);try{const result=await loadCanonicalReportData();const valid=result.cases.filter(item=>!isTestCaseEvaluation(item)&&Number.isFinite(Number(item.finalScore)));setCases(valid);setReady(valid.length>0);}catch(error){console.warn("Weekly Operations: QA source unavailable",error);setCases([]);setReady(false);}finally{setLoading(false);}};
  useEffect(()=>{if(canExport)void refresh();},[canExport]);
  if(!canExport)return null;
  return <WeeklySongponReview cases={cases} qaReady={ready&&!loading} qaLoading={loading} onRefresh={refresh} canExport={canExport}/>;
}
