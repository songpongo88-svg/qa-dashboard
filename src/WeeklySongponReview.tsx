import React, {useEffect,useMemo,useState} from "react";
import * as XLSX from "xlsx";
import type {CanonicalReportCase} from "./DashboardMockup";
import {fetchStoredCoachingRecords, type StoredCoachingRecord} from "./coachingStore";
import {fetchScheduleMonths, type ShiftScheduleMonth} from "./scheduleStore";
import {isCoachingAccepted} from "./monthlyCoachingModel";
import {getAppealScoreHold} from "./pendingAppealScore";
import {canonicalAgentIdentityKey} from "./lib/agentIdentity";

type Num = number | null;
type Period = {start:string;end:string};
const add = (day:string,n:number) => {const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const lastWed = () => {const d=today();return add(d,-((new Date(d+"T12:00:00Z").getUTCDay()+4)%7));};
const iso = (v:unknown):string => {const s=String(v??"").trim();let m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return m[1]+"-"+m[2]+"-"+m[3];m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);if(m)return String(Number(m[3])>2400?Number(m[3])-543:Number(m[3]))+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");return "";};
const inPeriod=(d:string,p:Period)=>!!d&&d>=p.start&&d<=p.end;
const mean=(values:number[]):Num=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
const key=(v:unknown)=>canonicalAgentIdentityKey(v);
const agent=(c:CanonicalReportCase)=>key(c.agent||c.sourceAgentName);
const caseDay=(c:CanonicalReportCase)=>iso(c.caseDate)||iso(c.auditDate)|| (c.auditDateObj instanceof Date&&!isNaN(c.auditDateObj.getTime())?new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(c.auditDateObj):"");
const coachingDay=(c:StoredCoachingRecord)=>iso(c.actualCoaching?.date)|| (["Coached","Completed"].includes(c.status)?iso(c.coachingDate):"");
const unique=(list:string[])=>new Set(list.filter(Boolean)).size;
const format=(n:Num,pct=false)=>n===null?"—":(pct?(n*100).toFixed(2)+"%":Number(n.toFixed(2)).toLocaleString("en-US"));
const metrics=[
["QA score","Quality Assurance","% (type 98.4%)",7,"≥85%",0.85,"ge","Evaluation + Appeal"],
["Evaluated cases","Quality Assurance","count",7,"Monitor",null,"","Evaluation"],
["Agents evaluated","Quality Assurance","count",7,"Monitor",null,"","Evaluation"],
["Pass rate","Quality Assurance","% (type 98.4%)",7,"100%",1,"ge","Evaluation + Appeal"],
["Agents coached","Quality Assurance","count",8,"Monitor",null,"","Coaching"],
["Coaching completion","Quality Assurance","% (type 98.4%)",8,"100%",1,"ge","Coaching · definition pending"],
["Repeat errors","Quality Assurance","count",8,"Monitor",null,"","Issue Tags · definition pending"],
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
["Planned OT hours","Additional KPIs (no slide yet)","number","New","0 hours",0,"le","Staffing Plan"],
["Staffing coverage","Additional KPIs (no slide yet)","% (type 98.4%)","New","≥95%",0.95,"ge","Empeo + Staffing Plan"]
] as const;
const dates=(p:Period)=>{const out:string[]=[];for(let d=p.start;d<=p.end;d=add(d,1))out.push(d);return out;};
const allowedAgent=(c:CanonicalReportCase)=>!!agent(c);
export default function WeeklySongponReview({cases,qaReady,qaLoading,onRefresh,onBack,canExport}:{cases:CanonicalReportCase[];qaReady:boolean;qaLoading:boolean;onRefresh:()=>Promise<void>;onBack:()=>void;canExport:boolean}) {
const [end,setEnd]=useState(lastWed);
const [tab,setTab]=useState("Weekly Overview");
const [coaching,setCoaching]=useState<StoredCoachingRecord[]|null>(null);
const [sch,setSch]=useState<ShiftScheduleMonth[]|null>(null);
const [errors,setErrors]=useState<string[]>([]);
const [busy,setBusy]=useState(false);
const [loaded,setLoaded]=useState("");
const [notice,setNotice]=useState("");
const [attempt,setAttempt]=useState(0);
useEffect(()=>{let alive=true;setBusy(true);setErrors([]);void Promise.allSettled([fetchStoredCoachingRecords(),fetchScheduleMonths()]).then(([c,s])=>{if(!alive)return;const e:string[]=[];if(c.status==="fulfilled")setCoaching(c.value);else e.push("Coaching: โหลดไม่สำเร็จ");if(s.status==="fulfilled")setSch(s.value);else e.push("SCH: โหลดไม่สำเร็จ");setErrors(e);setLoaded(new Date().toLocaleString("en-GB",{timeZone:"Asia/Bangkok"}));setBusy(false);});return()=>{alive=false;};},[attempt]);
const periods:Period[]=useMemo(()=>[{start:add(end,-13),end:add(end,-7)},{start:add(end,-6),end},{start:end.slice(0,7)+"-01",end}],[end]);
const completed=useMemo(()=> (coaching||[]).filter(c=>coachingDay(c)&&["Coached","Completed","Action Plan Submitted","QA Reviewed","Follow-up Next Month","Closed"].includes(c.status)),[coaching]);
const cohort=useMemo(()=>new Set(cases.filter(allowedAgent).map(agent)),[cases]);
const scheduleRows=useMemo(()=> (sch||[]).flatMap(m=>m.entries||[]),[sch]);
const scheduled=(p:Period):Num=>{if(!sch||!qaReady)return null;const ds=dates(p);if(!ds.every(d=>scheduleRows.some(e=>iso(e.date)===d)))return null;return mean(ds.map(d=>unique(scheduleRows.filter(e=>iso(e.date)===d&&cohort.has(key(e.agentName))&&!!e.shiftStart&&!!e.shiftEnd&&!["OFF","AL","SL","PL","BL","LW","AB"].includes(String(e.status||"").toUpperCase())).map(e=>key(e.agentName)))));};
const caseRows=(p:Period)=>cases.filter(c=>inPeriod(caseDay(c),p)&&Number.isFinite(c.finalScore)&&allowedAgent(c));
const score=(p:Period):Num=>{if(!qaReady)return null;const r=caseRows(p);return getAppealScoreHold(r)?null:mean(r.map(c=>c.finalScore/100));};
const coachedRows=(p:Period)=>completed.filter(c=>inPeriod(coachingDay(c),p)&&cohort.has(key(c.agent)));
const afterRows=(p:Period)=>caseRows(p).filter(c=>completed.some(x=>key(x.agent)===agent(c)&&coachingDay(x)<caseDay(c)));
const values=(p:Period):Num[]=>{const r=caseRows(p);const after=afterRows(p);const held=!!getAppealScoreHold(r);return [score(p),qaReady?r.length:null,qaReady?unique(r.map(agent)):null,qaReady&&!held&&r.length?r.filter(c=>c.finalScore>=85).length/r.length:null,coaching&&qaReady?unique(coachedRows(p).map(c=>key(c.agent))):null,null,null,qaReady&&coaching&&!getAppealScoreHold(after)?mean(after.map(c=>c.finalScore/100)):null,null,null,null,null,null,null,scheduled(p),null,null,null,null,null];};
const data=periods.map(values);
const status=(i:number,n:Num)=>{const m=metrics[i];return n===null?"No data":m[5]===null?"Monitoring":(m[6]==="le"?n<=m[5]:n>=m[5])?"Achieved":"Not achieved";};
const wow=(i:number):Num=>{const a=data[0][i],b=data[1][i];return a===null||b===null?null:metrics[i][2].startsWith("%")?b-a:a===0?null:b/a-1;};
const trend=Array.from({length:6},(_,i)=>{const e=add(end,-7*(5-i));return {period:{start:add(e,-6),end:e},value:score({start:add(e,-6),end:e})};});
const individuals=useMemo(()=>{const p=periods[1], m=new Map<string,{name:string;nickname:string;rows:CanonicalReportCase[]}>();for(const e of scheduleRows.filter(e=>inPeriod(iso(e.date),p)&&cohort.has(key(e.agentName)))){const k=key(e.agentName);if(k&&!m.has(k))m.set(k,{name:e.agentName,nickname:e.nickname||e.agentName,rows:[]});}for(const c of cases.filter(c=>inPeriod(caseDay(c),p)&&allowedAgent(c))){const k=agent(c);if(!m.has(k))m.set(k,{name:c.agent,nickname:c.agent,rows:[]});m.get(k)!.rows.push(c);}return [...m.values()].sort((a,b)=>a.nickname.localeCompare(b.nickname,"th"));},[cases,scheduleRows,cohort,periods]);
const card="rounded-xl border border-slate-200 bg-white p-4";
const periodLabel=(p:Period)=>p.start+" – "+p.end;
const exportXlsx=()=>{if(!canExport||qaLoading||busy||!qaReady)return;const book=XLSX.utils.book_new();const rows:any[][]=[["ROBINHOOD | WEEKLY DATA INPUT — Songpon"],["Blank = no data; percentages stored as Excel percentages"],["","","","","","",periodLabel(periods[0]),periodLabel(periods[1]),"",periodLabel(periods[2])],["PIC","Section","Metric","Unit","Slide","Target","LW","CW","WoW","MTD","Status"]];metrics.forEach((m,i)=>rows.push(["Songpon",m[1],m[0],m[2],m[3],m[4],data[0][i],data[1][i],wow(i),data[2][i],status(i,data[1][i])]));
rows.push([],["SIX-WEEK TREND"],["PIC","Metric","Slide","Unit","CW-5","CW-4","CW-3","CW-2","LW","CW"],["Songpon","QA score",7,"% (type 98.4%)",...trend.map(t=>t.value)],[],["CHART BREAKDOWN"],["PIC","Chart / purpose","Item / category","Unit","Slide","CW value"],["Songpon","QA before vs after coaching",null,"% (type 98.4%)",8,null],["Songpon","Repeat errors before / after",null,"count",8,null],["Songpon","Headcount per day","Scheduled HC","count",11,data[1][14]],["Songpon","Headcount per day","Actual HC","count",11,null],["Songpon","Headcount per day","Required HC","count",11,null],[],["INDIVIDUAL AGENT PERFORMANCE | Songpon"],["PIC","Agent","FRT (sec)","AHT (sec)","Cases/day","QA %","Wrong esc. %"]);
const firstIndividual=rows.length;individuals.forEach(a=>rows.push(["Songpon",a.nickname,null,null,null,getAppealScoreHold(a.rows)?null:mean(a.rows.map(c=>c.finalScore/100)),null]));
const sheet=XLSX.utils.aoa_to_sheet(rows);const fmt=(r:number,c:number)=>{const x=sheet[XLSX.utils.encode_cell({r,c})];if(x&&typeof x.v==="number")x.z="0.00%";};
metrics.forEach((m,i)=>{if(m[2].startsWith("%"))[6,7,9].forEach(c=>fmt(i+4,c));fmt(i+4,8);});for(let c=4;c<10;c++)fmt(27,c);individuals.forEach((a,i)=>fmt(firstIndividual+i,5));sheet["!cols"]=[{wch:16},{wch:32},{wch:32},{wch:20},{wch:13},{wch:18},{wch:23},{wch:23},{wch:16},{wch:23},{wch:18}];XLSX.utils.book_append_sheet(book,sheet,"Weekly Input");XLSX.writeFile(book,"RBH_OPS_Weekly_Data_Input_"+end+"_Songpon.xlsx");setNotice("Export Songpon สำเร็จ — เฉพาะข้อมูลที่คำนวณได้");};
return <main className="min-h-screen bg-[#f7f8fc] p-5 text-slate-900" style={{fontFamily:"var(--qa-web-font)"}}><div className="mx-auto max-w-[1500px] space-y-4"><header className="flex flex-wrap items-start justify-between gap-3"><div><button type="button" onClick={onBack} className="text-xs text-violet-700">← Report Center</button><h1 className="mt-2 text-2xl font-semibold">Weekly Business &amp; Operations Review</h1><p className="text-sm text-slate-500">RBH_OPS Weekly Data Input · PIC: Songpon · Read-only</p></div><div className="flex gap-2"><button type="button" disabled={busy||qaLoading} onClick={()=>{void onRefresh();setAttempt(x=>x+1);}} className="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50">Refresh</button><button type="button" disabled={!canExport||!qaReady||qaLoading||busy} onClick={exportXlsx} className="rounded-lg bg-violet-700 px-4 py-2 text-sm text-white disabled:opacity-50">Export Songpon Excel</button></div></header>
<div className="grid gap-3 md:grid-cols-4"><div className={card}><label className="text-xs text-slate-500">Reporting week ends (Wed)<input type="date" value={end} max={today()} onChange={e=>{if(e.target.value&&e.target.value<=today()&&new Date(e.target.value+"T12:00:00Z").getUTCDay()===3)setEnd(e.target.value);else setNotice("กรุณาเลือกวันพุธที่ไม่เกินวันนี้");}} className="mt-2 block w-full rounded-md border p-2 text-sm"/></label></div>{periods.map((p,i)=><div key={i} className={card}><div className="text-xs text-slate-500">{["Last Week · LW","Current Week · CW","Month to Date · MTD"][i]}</div><div className="mt-2 text-sm font-semibold">{periodLabel(p)}</div></div>)}</div>
<div className="rounded-xl border border-violet-100 bg-violet-50 p-3 text-xs text-slate-700">ไม่ต้องกรอกตัวเลขเอง · QA ใช้ Case Date และคะแนนหลังอุทธรณ์จาก Report Center · SCH เฉลี่ยจำนวน Agent ที่มีประวัติ QA และมีเวลาทำงานตามตาราง (ไม่ใช่ Actual HC) · ช่อง — คือไม่มีข้อมูลหรือยังไม่ยืนยันสูตร{end===today()?" · รอบวันนี้ยังไม่สิ้นสุด":""}{loaded?" · โหลดแหล่งข้อมูล "+loaded:""}</div>
{notice&&<div className="rounded-lg bg-white p-3 text-sm">{notice}</div>}{(qaLoading||busy||!qaReady||errors.length>0)&&<div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">{qaLoading||busy?"กำลังโหลดข้อมูล · ":""}{!qaReady&&!qaLoading?"QA: โหลดข้อมูลไม่ได้หรือไม่ครบ · ":""}{errors.join(" · ")}</div>}
<div className="flex flex-wrap gap-2">{["Weekly Overview","Quality Assurance","Workforce Management","Data Sources","Report Center"].map(t=><button key={t} onClick={()=>setTab(t)} type="button" className={"rounded-lg px-4 py-2 text-sm "+(tab===t?"bg-violet-100 text-violet-800":"bg-white text-slate-600")}>{t}</button>)}</div>
{tab==="Weekly Overview"&&<div className="grid gap-3 md:grid-cols-4">{[0,1,4,14].map(i=><div className={card} key={i}><div className="text-xs text-slate-500">{metrics[i][0]}</div><div className="my-2 text-2xl font-semibold">{format(data[1][i],metrics[i][2].startsWith("%"))}</div><div className="text-xs text-slate-500">{metrics[i][7]}</div></div>)}</div>}
{["Weekly Overview","Quality Assurance","Workforce Management"].includes(tab)&&<section className={card}><h2 className="mb-3 text-lg font-semibold">Weekly KPI Summary</h2><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-600"><tr>{["Metric","Target","Data source","LW","CW","WoW","MTD","Status"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{metrics.map((m,i)=>((tab==="Quality Assurance"&&i>=8)||(tab==="Workforce Management"&&i<8))?null:<tr key={m[0]} className="border-b border-slate-100"><td className="p-3">{m[0]}</td><td className="p-3">{m[4]}</td><td className="p-3 text-xs text-slate-500">{m[7]}</td>{[data[0][i],data[1][i],wow(i),data[2][i]].map((n,j)=><td className="p-3 tabular-nums" key={j}>{format(n,j===2||m[2].startsWith("%"))}</td>)}<td className="p-3 text-xs">{status(i,data[1][i])}</td></tr>)}</tbody></table></div></section>}
{(tab==="Weekly Overview"||tab==="Quality Assurance")&&<><section className={card}><h2 className="mb-4 text-lg font-semibold">Six-week Trend · QA score</h2><div className="grid grid-cols-6 gap-2">{trend.map(t=><div key={t.period.end} className="text-center"><div className="text-sm font-medium">{format(t.value,true)}</div><div className="my-2 flex h-28 items-end justify-center rounded-lg bg-slate-50">{t.value!==null&&<div className="w-1/2 rounded-t bg-violet-500" style={{height:Math.max(0,Math.min(100,t.value*100))+"%"}}/>}</div><div className="text-[10px] text-slate-500">{t.period.start.slice(5)} – {t.period.end.slice(5)}</div></div>)}</div></section><section className={card}><h2 className="mb-3 text-lg font-semibold">Individual Agent Performance · CW</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{["Agent","FRT (sec)","AHT (sec)","Cases/day","QA %","Wrong esc. %"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{individuals.map(a=><tr key={a.name} className="border-b border-slate-100"><td className="p-3">{a.nickname}<div className="text-xs text-slate-500">{a.name}</div></td><td className="p-3">—</td><td className="p-3">—</td><td className="p-3">—</td><td className="p-3">{format(getAppealScoreHold(a.rows)?null:mean(a.rows.map(c=>c.finalScore/100)),true)}</td><td className="p-3">—</td></tr>)}</tbody></table></div></section></>}
{(tab==="Workforce Management"||tab==="Weekly Overview")&&<section className={card}><h2 className="mb-3 text-lg font-semibold">Headcount per day · CW</h2><div className="grid grid-cols-7 gap-2">{dates(periods[1]).map(d=><div className="rounded-lg bg-slate-50 p-3 text-center" key={d}><div className="text-xs text-slate-500">{d.slice(5)}</div><div className="mt-2 text-lg">{format(scheduled({start:d,end:d}))}</div></div>)}</div></section>}
{tab==="Data Sources"&&<section className={card}><h2 className="mb-3 text-lg font-semibold">Data Sources</h2>{[["Evaluation + Appeal",qaReady?"Loaded":"Unavailable"],["Coaching",coaching?"Loaded":"Unavailable"],["SCH",sch?"Loaded":"Unavailable"],["Oho / Empeo / Staffing Plan","Not connected"],["Coaching completion / repeat errors","Definition pending"]].map(([name,s])=><div className="flex justify-between border-b p-3 text-sm" key={name}><span>{name}</span><span className="text-slate-500">{s}</span></div>)}</section>}
{tab==="Report Center"&&<section className={card}><h2 className="text-lg font-semibold">Export &amp; Review</h2><p className="my-3 text-sm text-slate-600">ไฟล์แยกเฉพาะ PIC Songpon: 20 KPI, Six-week Trend, Chart Breakdown และ Individual Agent Performance · ไม่แก้ไขไฟล์รวมของ PIC อื่น · ช่องข้อมูลภายนอกยังคงว่าง</p><p className="mb-3 text-sm">{data[1].filter(n=>n!==null).length} / 20 KPI มีข้อมูล CW</p><button disabled={!canExport||!qaReady||qaLoading||busy} onClick={exportXlsx} type="button" className="rounded-lg bg-violet-700 px-4 py-2 text-sm text-white disabled:opacity-50">Export Songpon Excel</button></section>}
</div></main>;
}
