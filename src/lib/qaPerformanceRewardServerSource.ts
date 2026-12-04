import {loadCanonicalReportData} from "../DashboardMockup";
import {decodeStoredEvaluationDocument} from "../evaluationStore";
import {decodeAppealEventDocument} from "../appealStore";
import {canonicalizeAgentName,canonicalAgentIdentityKey} from "./agentIdentity";
import {buildRewardAudit,type AuditAccount} from "./qaPerformanceRewardAudit";
import {withEvaluationActivity,normalizeEvaluationActivity} from "../evaluationActivity";
import { BACKFILL_MONTHS,currentRewardMonths } from "./qaPerformanceRewardPolicy";
export {dueAtForMonth,rewardForMonth} from "./qaPerformanceRewardPolicy";
import {createHash} from "node:crypto";
import type {MonthlyResultLock} from "../monthlyResultLockStore";

type SourceDocument={id:string;data:Record<string,unknown>};
type SourceReader={
  list:(collection:string)=>Promise<{documents:SourceDocument[];truncated:boolean}>;
  staticFile:(path:string)=>Promise<Response>;
};
const normalized=(v:unknown)=>String(v||"").trim().toLowerCase();
function fullName(row:Record<string,unknown>){return canonicalizeAgentName(row.agentName||row.agent_name||row.displayName||row.display_name);}
function validMonth(key:string){return /^20\d{2}-(0[1-9]|1[0-2])$/.test(key)&&key>="2026-01";}
export async function loadServerRewardAudit(reader:SourceReader,now=new Date(),months=[...new Set([...BACKFILL_MONTHS,...currentRewardMonths(now)])]){
  if(!months.length||months.some(m=>!validMonth(m)))throw Error("Invalid reward audit months");
  async function complete(collection:string){
    const page=await reader.list(collection);
    if(!page||page.truncated||!Array.isArray(page.documents))throw Error("Incomplete QA reward source: "+collection);
    const ids=new Set(page.documents.map(d=>d.id));
    if(ids.size!==page.documents.length)throw Error("Duplicate source documents: "+collection);
    return page.documents;
  }
  const [evaluations,appeals,profiles,signatureRows,progress]=await Promise.all([
    complete("qa_evaluations"),complete("qa_appeal_events"),complete("qa_user_profiles"),
    complete("qa_signature_documents"),complete("qa_evaluation_progress"),
  ]);
  // An empty evaluation collection cannot certify a historical payout.
  if(!evaluations.length||!profiles.length)throw Error("QA evaluation or account source unavailable");
  const accounts:AuditAccount[]=profiles.map(({data})=>({
    username:normalized(data.username),displayName:fullName(data),
    status:String(data.status||""),role:String(data.role||"")
  })).filter(a=>a.username&&a.displayName);
  if(new Set(accounts.map(a=>a.username)).size!==accounts.length)throw Error("Duplicate account identifiers");
  const decodedEvaluations=evaluations.map(d=>decodeStoredEvaluationDocument(d.id,d.data));
  const invalid=decodedEvaluations.filter(v=>!v).length;
  if(invalid)throw Error("Unrecognized QA evaluation documents: "+invalid);
  const report=await loadCanonicalReportData(undefined,{
    requireCompleteAppeals:true,
    sources:{
      evaluations:async()=>decodedEvaluations.filter((v):v is NonNullable<typeof v>=>v!==null),
      appeals:async eventTypes=>appeals.map(d=>decodeAppealEventDocument(d.id,d.data)).filter(e=>eventTypes.includes(e.event_type)),
      staticFile:reader.staticFile
    }
  });
  const locks:MonthlyResultLock[]=signatureRows.flatMap(({id,data})=>{
    const docId=String(data.docId||data.doc_id||id),i=docId.indexOf("::");
    const monthKey=docId.slice(0,i),agentName=canonicalizeAgentName(docId.slice(i+2));
    if(i<0||!validMonth(monthKey)||!agentName)return [];
    return [{monthKey,agentName,lockedAt:String(data.resultLockedAt||data.result_locked_at||data.confirmedAt||data.confirmed_at||""),revision:String(data.resultRevision||"")}];
  });
  const active=progress.map(d=>normalizeEvaluationActivity(d.data,d.id)).filter((x):x is NonNullable<typeof x>=>x!==null);
  const cases=withEvaluationActivity(report.cases,{ready:true,error:false,records:active,now:now.getTime()});
  const rows=buildRewardAudit(accounts,cases,locks,months,now).map(row=>{
    if(!row.snapshot)return row;
    const digest=createHash("sha256").update(JSON.stringify(cases.filter(c=>c.monthKey===row.monthKey&&canonicalAgentIdentityKey(c.agent)===canonicalAgentIdentityKey(row.displayName)).map(c=>[c.caseId,c.finalScore,c.grade,c.lastUpdatedAt||"",c.pendingAppealCaseCount||0]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))))).digest("hex");
    const historical=row.monthKey<="2026-04";
    const matched=signatureRows.filter(d=>{const id=String(d.data.docId||d.data.doc_id||d.id);const i=id.indexOf("::");return i>0&&id.slice(0,i)===row.monthKey&&canonicalAgentIdentityKey(id.slice(i+2))===canonicalAgentIdentityKey(row.displayName);});
    const doc=matched.length===1?matched[0]:null;
    const guard=historical?{historical:true}:doc?{historical:false,id:doc.id,revision:String(doc.data.resultRevision||""),lockedAt:String(doc.data.resultLockedAt||doc.data.result_locked_at||doc.data.confirmedAt||doc.data.confirmed_at||"")}:null;
    return {...row,guard,snapshot:{...row.snapshot,revision:row.snapshot.revision+":"+digest}};
  });
  return {rows,counts:{evaluations:evaluations.length,appeals:appeals.length,profiles:profiles.length,signatures:signatureRows.length,canonicalCases:report.cases.length},sourceReadAt:now.toISOString()};
}
