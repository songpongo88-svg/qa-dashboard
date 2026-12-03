import React, { useRef, useState } from "react";
import JSZip from "jszip";

type User = {username?:string;sessionId?:string;role?:string};
type Call = {id?:string;recordingUrl?:string;contactType?:string;recordingName?:string};
type AudioCase = {audioEvaluationId?:string;caseId:string;caseDate?:string;agent:string;monthKey:string;inquiryTh?:string;callLogs?:readonly Call[]};
type Entry = {caseId:string;evaluationId:string;callId:string;filename:string;folder:string;url:string};
export function qaAudioAllowed(user?:User|null) {
  return ["quality assurance","qa"].includes(String(user?.role||"").trim().toLowerCase().replace(/[-_]+/g," ").replace(/\s+/g," "));
}
function recordings(item:AudioCase, filter="none") {
  const selected = (item.callLogs||[]).map((call,index)=>({...call,id:call.id||"call-"+(index+1)})).filter(call=>String(call.recordingUrl||"").trim() && (filter==="none"||filter==="all"||String(call.contactType||"").toLowerCase()===filter.toLowerCase()));
  return selected.filter((call,index)=>selected.findIndex(v=>v.recordingUrl===call.recordingUrl)===index);
}
function selections(cases:readonly AudioCase[],filter:string, single?:string) {
  return cases.map(item=>({evaluationId:item.audioEvaluationId,caseId:item.caseId,callIds:recordings(item,filter).filter(c=>!single||c.id===single).map(c=>c.id)})).filter(item=>item.callIds.length);
}
function save(blob:Blob,name:string) {
  const url=URL.createObjectURL(blob);const link=document.createElement("a");
  link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function manifest(user:User,rows:ReturnType<typeof selections>):Promise<Entry[]> {
  const response=await fetch("/api/cloud-status",{method:"POST",headers:{"content-type":"application/json","x-qa-quick-access":"1"},cache:"no-store",body:JSON.stringify({action:"qa-audio-download",actorUsername:user.username,sessionId:user.sessionId,selections:rows})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(response.status===401?"Session หมดอายุ กรุณาเข้าสู่ระบบใหม่":response.status===403?"เฉพาะ Role QA เท่านั้น":response.status===503?"ระบบตรวจสอบสิทธิ์/บันทึกประวัติไม่พร้อม กรุณาลองใหม่ภายหลัง":String(data.error||"ตรวจสอบไฟล์เสียงไม่สำเร็จ"));
  if(!Array.isArray(data.files)||!data.files.length)throw new Error("ไม่พบไฟล์เสียงต้นฉบับ");
  return data.files;
}
async function fetchOriginal(entry:Entry) {
  const response=await fetch(entry.url,{cache:"no-store",signal:AbortSignal.timeout(120000)});
  if(!response.ok)throw new Error("โหลดไฟล์เสียงไม่สำเร็จ: "+entry.caseId);
  const type=response.headers.get("content-type")||"";
  if(/text\/html|application\/json|text\/plain/i.test(type))throw new Error("แหล่งไฟล์ไม่ได้ส่งข้อมูลเสียง: "+entry.caseId);
  const blob=await response.blob();
  if(!blob.size)throw new Error("ไฟล์เสียงว่าง: "+entry.caseId);
  return blob;
}
function safePart(value:string){return value.replace(/[<>:"/\\|?*\u0000-\u001f]/g,"-").replace(/\s+/g,"-").slice(0,60);}
function archiveName(cases:readonly AudioCase[],mode:string){
  if(mode==="case")return safePart(cases[0].caseId)+"_"+safePart(cases[0].inquiryTh||"Audio")+"_Audio.zip";
  const months=[...new Set(cases.map(c=>c.monthKey))],agents=[...new Set(cases.map(c=>c.agent))];
  return "QA_Audio_"+safePart(months.length===1?months[0]:"Selected-Periods")+"_"+safePart(agents.length===1?agents[0]:"Selected-Agents")+".zip";
}

export default function QaAudioDownload({user,cases,filter="none",mode="all"}:{user?:User|null;cases:readonly AudioCase[];filter?:string;mode?:"all"|"case"}) {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[progress,setProgress]=useState(""),[error,setError]=useState("");
  const lock=useRef(false);
  if(!qaAudioAllowed(user))return null;
  const rows=selections(cases,filter),count=rows.reduce((n,row)=>n+row.callIds.length,0);
  if(!count)return null;
  async function download(single?:string) {
    if(lock.current||!qaAudioAllowed(user))return;
    const requested=selections(cases,filter,single);
    if(!user?.username||!user.sessionId){setError("กรุณาเข้าสู่ระบบ QA Dashboard ใหม่");return;}
    if(requested.some(row=>!row.evaluationId)){setError("ไม่พบรหัสข้อมูลต้นฉบับ กรุณาอัปเดตเคส");return;}
    lock.current=true;setBusy(true);setError("");setProgress("ตรวจสอบสิทธิ์");
    try {
      const entries:Entry[]=[];
      // Authorize each bounded batch rather than re-reading sessions for each file.
      for(let i=0;i<requested.length;i+=50)entries.push(...await manifest(user,requested.slice(i,i+50)));
      const seen=new Set<string>();
      const files=entries.filter(e=>{const k=e.evaluationId+"|"+e.url;if(seen.has(k))return false;seen.add(k);return true;});
      if(single){
        if(files.length!==1)throw new Error("รายการไฟล์เปลี่ยน กรุณาอัปเดตเคส");
        save(await fetchOriginal(files[0]),files[0].filename);
      }else{
        const zip=new JSZip(),paths=new Set<string>();let total=0;
        for(let i=0;i<files.length;i++){
          const entry=files[i];setProgress((i+1)+"/"+files.length);
          const blob=await fetchOriginal(entry);total+=blob.size;
          if(total>300*1024*1024)throw new Error("ไฟล์รวมเกิน 300 MB กรุณาเลือกช่วงหรือ Agent ให้แคบลง");
          let path=entry.folder+"/"+entry.filename;
          let suffix=2;
          while(paths.has(path)){const dot=entry.filename.lastIndexOf(".");path=entry.folder+"/"+entry.filename.slice(0,dot)+"_"+suffix++ +entry.filename.slice(dot);}
          paths.add(path);zip.file(path,blob);
        }
        setProgress("กำลังสร้าง ZIP");
        save(await zip.generateAsync({type:"blob",compression:"STORE"}),archiveName(cases,mode));
      }
      setOpen(false);
    }catch(cause){setError(cause instanceof Error?cause.message:"ดาวน์โหลดไม่สำเร็จ");}
    finally{setBusy(false);setProgress("");lock.current=false;}
  }
  const stop=(event:React.SyntheticEvent)=>event.stopPropagation();
  return <span className="inline-flex flex-wrap items-center gap-1" data-qa-audio-download={mode} onClick={stop} onKeyDown={stop}>
    <button type="button" disabled={busy} aria-label={mode==="all"?"Download All Audio":"Download Case Audio"} aria-expanded={mode==="case"?open:undefined} title={mode==="all"?"ดาวน์โหลดไฟล์เสียงตามตัวกรองปัจจุบัน":"ดาวน์โหลดไฟล์เสียงรายเคส"} onClick={()=>mode==="all"?void download():setOpen(v=>!v)} className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2 py-1.5 text-[10px] font-bold text-sky-800 hover:bg-sky-50 disabled:opacity-50">
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
      {busy?progress:mode==="all"?"Download All Audio ("+count+")":"Audio ("+count+")"}
    </button>
    {mode==="case"&&open?<span className="flex w-full flex-col gap-1 rounded-lg border border-slate-200 bg-white p-2">
      {recordings(cases[0],filter).map((call,index)=><button key={call.id} disabled={busy} type="button" className="text-left text-[10px] font-semibold text-sky-800 hover:underline" title={call.recordingName||""} onClick={()=>void download(call.id)}>↓ {call.contactType||"Unknown"} · {call.recordingName||"Call "+(index+1)}</button>)}
      <button type="button" disabled={busy} className="rounded border border-sky-200 px-2 py-1 text-[10px] font-bold text-sky-800" onClick={()=>void download()}>Download Case Audio (ZIP)</button>
    </span>:null}
    {error?<span role="alert" className="w-full text-[10px] font-semibold text-rose-700">{error}</span>:null}
  </span>;
}
