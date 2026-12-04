import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {createQaPerformanceRewardJob} from "./qaPerformanceRewardJob.js";

const FILES=new Set(["/QA_RawData_March-May2026.xlsx","/QA_RawData_January-February2026.xlsx","/Appleal ROWDATA.xlsx","/Appeal ROWDATA.xlsx","/Appeal_ROWDATA.xlsx"]);
const COLLECTIONS=new Set(["qa_evaluations","qa_appeal_events","qa_user_profiles","qa_signature_documents","qa_evaluation_progress"]);
export async function createQaPerformanceRewardRuntime(db){
  // This generated bundle uses the very same report parser and grade policy as the UI.
  const canonical=await import("./generated/qa-performance-reward-source.mjs");
  const reader={
    list:async collection=>{
      if(!COLLECTIONS.has(collection))throw Error("Unexpected reward source collection");
      // Never read account passwords, emails or session credentials for a reward audit.
      const mask=collection==="qa_user_profiles"?["username","agentName","agent_name","displayName","display_name","status","role","suspendEffectiveDate","suspendEndDate","suspendAutoReactivate"]:collection==="qa_signature_documents"?["docId","doc_id","resultRevision","resultLockedAt","result_locked_at","confirmedAt","confirmed_at"]:[];
      const page=await db.listCollection(collection,mask);
      return {truncated:page.truncated,documents:page.documents.map(doc=>({id:decodeURIComponent(String(doc.name||"").split("/").pop()),data:db.recordValue(doc)}))};
    },
    staticFile:async path=>{
      if(!FILES.has(path))throw Error("Unexpected reward source file");
      try{
        const file=await readFile(resolve(process.cwd(),"public",path.slice(1)));
        return new Response(file,{status:200,headers:{"content-type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}});
      }catch(e){if(e?.code==="ENOENT")return new Response("",{status:404});throw e;}
    }
  };
  const monthsFor=now=>{
    const latest=new Date(now.getTime()+7*3600000).toISOString().slice(0,7);
    const out=[];
    for(let y=2026,m=1;y<2100;){const month=y+"-"+String(m).padStart(2,"0");if(month>=latest)break;out.push(month);if(++m===13){m=1;y++;}}
    return out;
  };
  const loadSource=now=>canonical.loadServerRewardAudit(reader,now,monthsFor(now));
  const verifySourceGuard=async row=>{
    if(!row.guard||!row.snapshot?.finalized)return false;
    if(row.guard.historical===true)return row.monthKey>="2026-01"&&row.monthKey<="2026-04";
    const lock=await db.readDoc(db.path("qa_signature_documents",row.guard.id));
    const data=db.recordValue(lock);
    return Boolean(lock&&row.guard.revision&&String(data.resultRevision||"")===row.guard.revision&&String(data.resultLockedAt||data.result_locked_at||data.confirmedAt||data.confirmed_at||"")===row.guard.lockedAt);
  };
  const job=createQaPerformanceRewardJob({db,policy:canonical,loadSource,verifySourceGuard});
  return {audit:()=>loadSource(new Date()),run:job.run};
}
