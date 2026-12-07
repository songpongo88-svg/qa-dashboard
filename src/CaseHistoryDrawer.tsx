import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fetchCaseHistory } from "./evaluationStore";
import { appealCaseEvents, type CaseHistoryEvent } from "./caseHistoryModel.js";
type Item={caseId:string; agent:string; audioEvaluationId?:string; appealActionHistory?:unknown[]};
const when=(value:string)=>new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(new Date(value));
const category=(kind:string)=>kind.startsWith("Appeal")?"Appeal":kind.includes("Deleted")||kind.includes("Restored")?"Case Status":"Evaluation";
export default function CaseHistoryDrawer({caseItem,onClose}:{caseItem:Item;onClose:()=>void}){
  const [events,setEvents]=useState<CaseHistoryEvent[]>([]);
  const [recorded,setRecorded]=useState<{evaluator:string;score:string;grade:string}|null>(null);
  const [loading,setLoading]=useState(true),[error,setError]=useState(""),[capacity,setCapacity]=useState(false);
  const [search,setSearch]=useState(""),[filter,setFilter]=useState("All"),[source,setSource]=useState("All"),[sort,setSort]=useState("new"),[retry,setRetry]=useState(0);
  const closeRef=useRef<HTMLButtonElement>(null);
  useEffect(()=>{closeRef.current?.focus();const listener=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose()};window.addEventListener("keydown",listener);return()=>window.removeEventListener("keydown",listener)},[]);
  useEffect(()=>{
    let active=true;setLoading(true);setError("");setEvents([]);setRecorded(null);setCapacity(false);
    if(!caseItem.audioEvaluationId){setLoading(false);setError("เคส RawData ไม่มีรหัสเอกสารประเมินต้นฉบับ จึงไม่สามารถยืนยันวันเวลาสร้างหรือแก้ไขได้");return;}
    fetchCaseHistory(caseItem.audioEvaluationId,caseItem.caseId).then(r=>{if(active){setEvents(r.events);setRecorded(r.recorded);setCapacity(r.capacityReached)}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"โหลดประวัติไม่สำเร็จ")}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[caseItem.audioEvaluationId,caseItem.caseId,retry]);
  const all=useMemo(()=>[...events,...appealCaseEvents(caseItem.appealActionHistory)].filter(e=>Number.isFinite(Date.parse(e.at))),[events,caseItem.appealActionHistory]);
  const visible=all.filter(e=>(filter==="All"||category(e.kind)===filter)&&(source==="All"||e.source===source)&&JSON.stringify(e).toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>(sort==="new"?-1:1)*(Date.parse(a.at)-Date.parse(b.at)));
  const historical=all.filter(e=>e.source==="Historical").length;
  return createPortal(<div className="fixed inset-0 z-[120] flex justify-end bg-slate-900/20" style={{fontFamily:"var(--qa-web-font)"}} onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
    <aside role="dialog" aria-modal="true" aria-label="Case History" className="flex h-full w-full max-w-[520px] flex-col bg-white text-slate-800 shadow-2xl">
      <header className="border-b border-slate-100 px-5 py-5">
        <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-violet-100 text-violet-700"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 12a9 9 0 1 1 3 7M3 4v8h8M12 7v5l4 2"/></svg></div><div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold">Case History</h2><p className="mt-1 text-xs text-slate-500">{caseItem.caseId} · {caseItem.agent}</p></div><button ref={closeRef} aria-label="Close history" className="h-9 w-9 rounded-lg bg-slate-100 text-xl" onClick={onClose}>×</button></div>
        <p className="mt-3 text-xs text-slate-500">Audit Trail · Asia/Bangkok (UTC+7) · Read only</p>
        {recorded ? <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"><div><div className="text-slate-500">ผู้ประเมินตามข้อมูลที่บันทึกไว้</div><div className="mt-1 break-words font-bold text-slate-900">{recorded.evaluator||"ไม่ได้บันทึกชื่อ"}</div></div>{recorded.score!==""?<div className="text-right"><div className="text-slate-500">คะแนนที่บันทึกไว้</div><div className="mt-1 font-bold">{recorded.score}/100 {recorded.grade?"· "+recorded.grade:""}</div></div>:null}</div>:null}
      </header>
      <div className="grid grid-cols-3 gap-2 px-5 pt-4">{[["Total Events",all.length],["Historical",historical],["Live Records",all.length-historical]].map(([label,n])=><div key={label} className="rounded-xl border border-slate-200 p-3"><b className="block text-2xl font-extrabold">{n}</b><span className="text-[11px] text-slate-500">{label}</span></div>)}</div>
      <div className="space-y-2 px-5 py-4"><input aria-label="Search history" value={search} onChange={e=>setSearch(e.target.value)} placeholder="ค้นหาเหตุการณ์ ผู้ดำเนินการ หรือข้อมูลที่แก้ไข" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"/>
        <div className="grid grid-cols-2 gap-2"><select aria-label="Event type" value={filter} onChange={e=>setFilter(e.target.value)} className="rounded-lg border border-slate-200 p-2 text-xs">{["All","Evaluation","Appeal","Case Status"].map(x=><option key={x}>{x}</option>)}</select><select aria-label="Source" value={source} onChange={e=>setSource(e.target.value)} className="rounded-lg border border-slate-200 p-2 text-xs">{["All","Historical","Live Record"].map(x=><option key={x}>{x}</option>)}</select></div>
        <div className="flex items-center justify-between text-xs text-slate-500"><span>{visible.length} / {all.length} Events</span><div className="flex items-center gap-3"><button className="font-bold text-violet-700" onClick={()=>setRetry(x=>x+1)}>Refresh</button><select aria-label="Sort history" value={sort} onChange={e=>setSort(e.target.value)}><option value="new">ล่าสุดก่อน</option><option value="old">เก่าสุดก่อน</option></select></div></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5" aria-live="polite">
        {loading?<div className="rounded-xl border p-4 text-sm">กำลังโหลดประวัติจากข้อมูลต้นฉบับ...</div>:null}
        {error?<div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{error} · ประวัติอาจไม่ครบ</div>:null}
        {capacity?<div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">ถึงขีดจำกัดประวัติในเอกสารแล้ว · ประวัติหลังจากนั้นอาจไม่ครบ</div>:null}
        {!loading&&!visible.length?<p className="rounded-xl border border-dashed p-5 text-center text-sm text-slate-500">ไม่พบเหตุการณ์ตามตัวกรอง</p>:null}
        <div className="space-y-3">{visible.map(e=><article key={e.id} className="relative ml-3 border-l border-violet-200 pl-5"><span className="absolute -left-2 top-4 h-4 w-4 rounded-full border-4 border-white bg-violet-500"/><div className="rounded-2xl border border-slate-200 p-4 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-extrabold">{e.kind}</h3><span className={"rounded-md px-2 py-1 text-[10px] font-bold "+(e.source==="Live Record"?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-600")}>{e.source}</span></div><p className="mt-2 text-xs text-slate-500">{when(e.at)} น.</p>{e.actor?<p className="mt-2 text-xs">ผู้ดำเนินการ: {e.actor}{e.role?" · "+e.role:""}</p>:e.source==="Historical"&&!e.kind.startsWith("Appeal")&&recorded?.evaluator?<p className="mt-2 text-xs">ผู้ประเมินตามเอกสาร: <strong>{recorded.evaluator}</strong></p>:<p className="mt-2 text-xs text-slate-500">ไม่ได้บันทึกผู้ดำเนินการของเหตุการณ์นี้</p>}<p className="mt-2 text-xs leading-5 text-slate-600">{e.note}</p>{e.changes.length?<details className="mt-3 rounded-xl bg-slate-50 p-3"><summary className="cursor-pointer text-xs font-bold text-violet-700">Before / After · {e.changes.length} รายการ</summary>{e.changes.map((c,i)=><div key={i} className="mt-2 border-t border-slate-200 pt-2 text-xs"><b>{c.field}</b><div className="mt-1 grid grid-cols-2 gap-2"><div className="break-all rounded-lg bg-rose-50 p-2 text-rose-800"><span className="block font-bold">Before</span>{c.before||"—"}</div><div className="break-all rounded-lg bg-emerald-50 p-2 text-emerald-800"><span className="block font-bold">After</span>{c.after||"—"}</div></div></div>)}</details>:null}<details className="mt-2 text-[11px] text-slate-500"><summary className="cursor-pointer">แหล่งข้อมูล</summary>{e.kind.startsWith("Appeal")?"Appeal Action History":"Evaluation document · "+e.source}</details></div></article>)}</div>
      </div>
      <footer className="border-t border-slate-200 px-5 py-3 text-[11px] leading-5 text-slate-500">Historical: ผู้ประเมินและคะแนนในเอกสารเป็นข้อมูลที่บันทึกไว้ล่าสุด ไม่ใช่การยืนยันผู้สร้างหรือคะแนนครั้งแรก · แสดงเฉพาะเหตุการณ์ที่ตรวจสอบได้</footer>
    </aside>
  </div>,document.body);
}
