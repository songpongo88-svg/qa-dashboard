import React, { useState } from "react";
type Topic={code:string;title:string;score:number;max:number;comment:string;tags:string[];options:string[]};
type Snapshot={caseId:string;revision:string;topics:Topic[]};
type Actor={username:string;sessionId?:string};
export default function LockedQaTags({actor,evaluationId,caseId,onSaved}:{actor:Actor;evaluationId:string;caseId:string;onSaved:(topics:Topic[])=>void}){
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [draft,setDraft]=useState<Record<string,string[]>>({});
  const [reason,setReason]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [open,setOpen]=useState(false);
  async function request(action:string,payload:Record<string,unknown>={}):Promise<Snapshot>{
    if(!actor?.username||!actor.sessionId)throw Error("กรุณาเข้าสู่ระบบใหม่");
    const response=await fetch("/api/cloud-status",{method:"POST",headers:{"Content-Type":"application/json","x-qa-quick-access":"1"},credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(45000),body:JSON.stringify({action,actorUsername:actor.username,sessionId:actor.sessionId,evaluationId,caseId,...payload})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(result.error||"ไม่สามารถตรวจสอบหรือบันทึก Tag ได้");
    if(result.caseId!==caseId||!result.revision||!Array.isArray(result.topics))throw Error("ข้อมูลจากระบบไม่สมบูรณ์");
    return result;
  }
  async function load(){
    setBusy(true);setMessage("");setOpen(true);setSnapshot(null);setReason("");
    try{const data=await request("qa-locked-tags-read");setSnapshot(data);setDraft(Object.fromEntries(data.topics.map(t=>[t.code,t.tags])));}
    catch(e){setMessage(e instanceof Error?e.message:"ไม่สามารถโหลด Tag ได้");}
    finally{setBusy(false);}
  }
  const changed=snapshot?.topics.filter(t=>t.score<t.max&&JSON.stringify(t.tags)!==JSON.stringify(draft[t.code]||[])).map(t=>({code:t.code,tags:draft[t.code]||[]}))||[];
  const missing=snapshot?.topics.some(t=>t.score<t.max&&!(draft[t.code]||[]).length);
  async function save(){
    if(!snapshot||missing||!changed.length||!reason.trim())return;
    setBusy(true);setMessage("");
    try{
      const data=await request("qa-locked-tags-save",{expectedRevision:snapshot.revision,changes:changed,reason:reason.trim()});
      setSnapshot(data);setDraft(Object.fromEntries(data.topics.map(t=>[t.code,t.tags])));setReason("");setMessage("บันทึก QA Tag สำเร็จ");onSaved(data.topics);
    }catch(e){setMessage(e instanceof Error?e.message:"บันทึกไม่สำเร็จ");}
    finally{setBusy(false);}
  }
  return <div className="grid gap-2">
    <button type="button" disabled={busy} onClick={()=>open?setOpen(false):void load()} className="w-full rounded-xl border border-teal-600 bg-teal-50 px-4 py-3 text-sm font-bold text-teal-800 disabled:opacity-50">{open?"Close QA Tags":"Edit QA Tags"}</button>
    {open&&<section className="grid gap-3 rounded-xl border border-teal-200 bg-white p-3 text-sm" aria-label="Edit QA Tags only">
      <div className="font-bold text-teal-800">{caseId} · QA Tags Only</div>
      <p className="text-xs text-slate-600">ผลประเมินถูกล็อกแล้ว แก้ไขได้เฉพาะ QA Tag ของ Topic ที่ถูกหักคะแนน ไม่เปลี่ยนคะแนน Comment หรือการลงนาม</p>
      {busy&&<p role="status">กำลังตรวจสอบ / บันทึก...</p>}
      {message&&<p role="status" className="break-words text-xs font-semibold">{message}</p>}
      {snapshot&&<>{snapshot.topics.filter(t=>t.score<t.max).map(t=><fieldset key={t.code} disabled={busy} className="grid gap-2 rounded-lg border p-2">
        <legend className="font-bold text-xs">Topic {t.code} · {t.score}/{t.max}</legend>
        <div className="text-xs font-semibold">{t.title}</div>
        <details className="text-xs"><summary>Evaluation Comment</summary><p className="whitespace-pre-wrap break-words">{t.comment}</p></details>
        {[...new Set([...t.options,...t.tags])].map(tag=><label key={tag} className="flex items-start gap-2 text-xs"><input type="checkbox" checked={(draft[t.code]||[]).includes(tag)} onChange={e=>setDraft(old=>({...old,[t.code]:e.target.checked?[...(old[t.code]||[]),tag]:(old[t.code]||[]).filter(x=>x!==tag)}))}/><span>{tag}</span></label>)}
        {!(draft[t.code]||[]).length&&<p className="text-xs text-red-700">ต้องเลือก QA Tag อย่างน้อย 1 รายการ</p>}
      </fieldset>)}
      <label className="grid gap-1 text-xs font-bold">เหตุผลการแก้ไข<textarea maxLength={500} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)} className="rounded-lg border p-2 font-normal" placeholder="ระบุเหตุผลสำหรับ Audit Log"/></label>
      <button type="button" disabled={busy||Boolean(missing)||!changed.length||!reason.trim()} onClick={()=>void save()} className="rounded-lg bg-teal-700 px-3 py-2 font-bold text-white disabled:opacity-40">Save QA Tags</button>
      </>}
      {!snapshot&&!busy&&<button type="button" onClick={()=>void load()} className="rounded-lg border p-2">Retry</button>}
    </section>}
  </div>;
}
