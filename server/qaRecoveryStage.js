import { randomUUID } from "node:crypto";
import { getGoogleToken, qaFirestoreQuotaActive } from "./quickAccessHandler.js";
import { decodeDocument } from "./qaAudioDownload.js";

const ROOT="https://firestore.googleapis.com/v1/projects/qa-dashboard-b0b5d/databases/(default)/documents/";
const EDGE="https://vyhleszztvchevncgkhd.supabase.co/functions/v1/qa-dashboard-recovery-stage";
const SOURCES={
  profiles:"qa_user_profiles",role_permissions:"qa_role_permissions",
  individual_permissions:"qa_user_permission_overrides",evaluations:"qa_evaluations",
  appeals:"qa_appeal_events",activity:"qa_evaluation_progress"
};
const PROFILE_FIELDS=["username","displayName","agentName","role","status","teamName","teamLead","updatedAt","display_name","agent_name","team_name","team_lead","updated_at"];
const MASKS={profiles:PROFILE_FIELDS,role_permissions:["roleName","role_name","permissions","updatedAt","updated_at"],individual_permissions:["username","role","permissions","updatedAt"],
  evaluations:["id","evaluation_key","evaluation_type","evaluation_month_key","case_id","agent_name","target_username","target_display_name","target_email","target_role","audit_date","audit_timestamp","waiting_time","service_time","case_url","inquiry","case_description","process_reference","evidence_urls","call_logs","critical_error","final_score","grade","qa_scheme","rubric_name","rubric_period","completed_topics","total_topics","strengths","improvements","topics","raw_data_preview","evaluator_username","evaluator_name","submitted_at","created_at","updated_at","deleted_at","deletion_source","is_test_case","test_case","isTestCase","testCase"],
  appeals:["id","created_at","createdAt","event_type","eventType","username","display_name","displayName","role","agent_name","agentName","tab","case_id","caseId","target_agent","targetAgent","details"],
  activity:["username","displayName","evaluatorUsername","editorUsername","evaluatorName","mode","monthKey","evaluationId","caseId","workflowEdit","isTestCase","editToken","completedCount","targetCount","statusText","startedAt","updatedAt","expiresAt"]};
const APPEAL_TYPES=new Set(["appeal_request_submitted","appeal_request_reviewed","appeal_request_reset","appeal_additional_round_opened","appeal_additional_round_cancelled","appeal_additional_round_expired","appeal_additional_evidence_submitted","appeal_additional_access_requested","appeal_additional_access_decided","appeal_submission_edit_started","appeal_submission_draft_saved","appeal_submission_resubmitted"]);
const norm=v=>String(v??"").trim().toLowerCase();
const nameKey=v=>norm(v).replace(/\s+/g," ");
export function roleScopeKey(v){
 const r=norm(v).replace(/[-_]+/g," ").replace(/\s+/g," ");
 return r==="qa"?"quality assurance":(["agent","admin","damin"].includes(r)?"admin live chat":r==="head of operation and customer fulfillment"?"department head":r);
}
const fail=code=>{throw Object.assign(new Error(code),{code,status:503});};
export async function qaRecoveryRequest(body,fetcher=fetch){
 const token=String(process.env.QA_RECOVERY_SYNC_TOKEN||"");
 if(!/^[a-f0-9]{64}$/.test(token))fail("QA_RECOVERY_TRANSPORT_UNCONFIGURED");
 const r=await fetcher(EDGE,{method:"POST",cache:"no-store",signal:AbortSignal.timeout(body.action==="grant"?8000:35000),headers:{"content-type":"application/json","x-qa-recovery-token":token},body:JSON.stringify(body)});
 const j=await r.json().catch(()=>null);
 if(!r.ok||j?.ok!==true)fail("QA_RECOVERY_TRANSPORT_"+r.status);
 return j;
}
export async function readRecoveryCollection(kind,token,readTime,deadline,fetcher=fetch){
 const collection=SOURCES[kind];
 if(!collection)fail("QA_RECOVERY_UNKNOWN_SOURCE");
 const configured=String(process.env.VITE_FIREBASE_QA_EVALUATION_COLLECTION||process.env.VITE_QA_EVALUATION_TABLE||"qa_evaluations");
 if(kind==="evaluations"&&configured!==collection)fail("QA_RECOVERY_SOURCE_CONFIGURATION_MISMATCH");
 const rows=[],ids=new Set(),tokens=new Set();let pageToken="";
 do{
   if(Date.now()>=deadline)fail("QA_RECOVERY_DEADLINE");
   const params=new URLSearchParams({pageSize:"100",readTime});
   for(const field of MASKS[kind])params.append("mask.fieldPaths",field);
   if(pageToken)params.set("pageToken",pageToken);
   const r=await fetcher(ROOT+collection+"?"+params,{headers:{authorization:"Bearer "+token},cache:"no-store",signal:AbortSignal.timeout(20000)});
   if(!r.ok)fail(r.status===429?"QA_RECOVERY_FIRESTORE_QUOTA":"QA_RECOVERY_SOURCE_HTTP_"+r.status);
   const j=await r.json();if(j.documents!==undefined&&!Array.isArray(j.documents))fail("QA_RECOVERY_INVALID_SOURCE");
   for(const doc of j.documents||[]){
     const prefix="/documents/"+collection+"/";
     const n=String(doc.name||""), at=n.indexOf(prefix), documentId=at<0?"":n.slice(at+prefix.length);
     if(!documentId||documentId.includes("/")||ids.has(documentId)||!doc.fields)fail("QA_RECOVERY_INCOMPLETE_SOURCE");
     ids.add(documentId);
     rows.push({documentId,payload:decodeDocument(doc)});
     if(rows.length>15000)fail("QA_RECOVERY_SOURCE_LIMIT");
   }
   pageToken=String(j.nextPageToken||"");
   if(pageToken&&tokens.has(pageToken))fail("QA_RECOVERY_REPEATED_CURSOR");
   if(pageToken)tokens.add(pageToken);
 }while(pageToken);
 return rows;
}
export function prepareRecoveryRows(source){
 const profiles=new Map(),aliases=new Map();
 const result={profiles:[],role_permissions:[],individual_permissions:[],evaluations:[],appeals:[],activity:[]};
 for(const row of source.profiles){
   const p=row.payload, username=norm(p.username);
   if(!username||profiles.has(username))fail("QA_RECOVERY_PROFILE_IDENTITY_CONFLICT");
   const profile={username,displayName:String(p.displayName||p.display_name||p.agentName||p.agent_name||p.username),agentName:String(p.agentName||p.agent_name||p.displayName||p.display_name||p.username),role:String(p.role||""),status:String(p.status||""),teamName:String(p.teamName||p.team_name||""),teamLead:String(p.teamLead||p.team_lead||""),updatedAt:String(p.updatedAt||p.updated_at||"")};
   profiles.set(username,profile);
   for(const n of new Set([nameKey(profile.displayName),nameKey(profile.agentName)].filter(Boolean))){
     const owners=aliases.get(n)||new Set();owners.add(username);aliases.set(n,owners);
   }
   result.profiles.push({documentId:row.documentId,scopeKey:username,payload:profile});
 }
 for(const row of result.profiles)row.payload.uniqueAgentAliases=[...new Set([row.payload.displayName,row.payload.agentName])].filter(n=>aliases.get(nameKey(n))?.size===1);
 const matchName=n=>{const ids=aliases.get(nameKey(n));return ids?.size===1?[...ids][0]:null;};
 const subject=(explicit,names)=>{const key=norm(explicit),matches=new Set(names.map(matchName).filter(Boolean));if(key)return profiles.has(key)&&(!matches.size||(matches.size===1&&matches.has(key)))?key:null;return matches.size===1?[...matches][0]:null;};
 const roles=new Set();
 for(const row of source.role_permissions){
   const p=row.payload,scopeKey=roleScopeKey(p.roleName||p.role_name||row.documentId);
   if(!scopeKey||roles.has(scopeKey))fail("QA_RECOVERY_ROLE_IDENTITY_CONFLICT");roles.add(scopeKey);
   result.role_permissions.push({documentId:row.documentId,scopeKey,payload:{roleName:String(p.roleName||p.role_name||row.documentId),permissions:p.permissions&&typeof p.permissions==="object"?p.permissions:{},updatedAt:String(p.updatedAt||p.updated_at||"")}});
 }
 for(const row of source.individual_permissions){
   const p=row.payload;result.individual_permissions.push({documentId:row.documentId,scopeKey:norm(p.username)||null,payload:{username:String(p.username||""),role:String(p.role||""),permissions:p.permissions&&typeof p.permissions==="object"?p.permissions:{},updatedAt:String(p.updatedAt||"")}});
 }
 for(const row of source.evaluations){
   const p={...row.payload,id:row.documentId};
   const scopeKey=subject(p.target_username,[p.target_display_name,p.agent_name]);
   if(scopeKey&&!norm(p.target_username))p.target_username=scopeKey;
   result.evaluations.push({documentId:row.documentId,scopeKey,payload:p});
 }
 for(const row of source.appeals){
   const p=row.payload, event_type=String(p.event_type||p.eventType||"");
   if(!APPEAL_TYPES.has(event_type))continue;
   const details=p.details&&typeof p.details==="object"?p.details:{};
   const scopeKey=subject(details.targetUsername||details.adminUsername,[p.target_agent,p.targetAgent,details.agent]);
   result.appeals.push({documentId:row.documentId,scopeKey,payload:{id:row.documentId,created_at:String(p.created_at||p.createdAt||""),event_type,username:String(p.username||""),display_name:String(p.display_name||p.displayName||""),role:String(p.role||""),agent_name:String(p.agent_name||p.agentName||""),tab:String(p.tab||details.tab||""),case_id:String(p.case_id||p.caseId||details.caseId||""),target_agent:String(p.target_agent||p.targetAgent||details.agent||""),details}});
 }
 for(const row of source.activity){const p={...row.payload,id:row.documentId};delete p.editToken;result.activity.push({documentId:row.documentId,scopeKey:subject(p.username,[p.displayName]),payload:p});}
 if(!result.evaluations.length||!result.profiles.length||!result.role_permissions.length)fail("QA_RECOVERY_REQUIRED_SOURCE_EMPTY");
 return result;
}
export async function captureQaRecovery(){
 const deadline=Date.now()+240000;
 const latest=await qaRecoveryRequest({action:"status"});
 if(latest.batch&&Date.now()-Date.parse(latest.batch.source_read_at)<6*3600_000)return {ok:true,skipped:"recent-complete-generation",generation:latest.batch.generation};
 if(await qaFirestoreQuotaActive())return {ok:false,skipped:"firestore-quota",previousGeneration:latest.batch?.generation||null};
 const token=await getGoogleToken();
 const sourceReadAt=new Date(Date.now()-10000).toISOString();
 const source={};
 for(const kind of Object.keys(SOURCES))source[kind]=await readRecoveryCollection(kind,token,sourceReadAt,deadline);
 const rows=prepareRecoveryRows(source),generation=randomUUID(),counts={};
 await qaRecoveryRequest({action:"start",generation,sourceReadAt});
 for(const [kind,documents] of Object.entries(rows)){
   counts[kind]=documents.length;let chunk=[],size=0;
   const append=async()=>{if(!chunk.length)return;if(Date.now()>=deadline)fail("QA_RECOVERY_DEADLINE");await qaRecoveryRequest({action:"append",generation,kind,rows:chunk});chunk=[];size=0;};
   for(const doc of documents){
     const bytes=Buffer.byteLength(JSON.stringify(doc));if(bytes>3_000_000)fail("QA_RECOVERY_DOCUMENT_LIMIT");
     if(chunk.length>=75||size+bytes>3_000_000)await append();
     chunk.push(doc);size+=bytes;
   }await append();
 }
 await qaRecoveryRequest({action:"publish",generation,counts});
 return {ok:true,generation,sourceReadAt,counts,unmappedEvaluations:rows.evaluations.filter(row=>!row.scopeKey).length,unmappedAppeals:rows.appeals.filter(row=>!row.scopeKey).length};
}
// Reader remains explicitly gated until the first complete live source capture
// is checked for source/report parity. Never use the old public evaluation table.
export async function getQaRecoveryGrant(actor){
 if(process.env.QA_RECOVERY_READ_ENABLED!=="true")return null;
 try{return await qaRecoveryRequest({action:"grant",actor});}catch{return null;}
}
export async function readQaRecoveryPage(actor,generation,kind,offset){
 if(process.env.QA_RECOVERY_READ_ENABLED!=="true")fail("QA_RECOVERY_READ_NOT_RELEASED");
 return qaRecoveryRequest({action:"page",actor,generation,kind,offset});
}
