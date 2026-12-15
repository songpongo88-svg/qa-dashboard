// Resumable initial copy only. These rows must never authorize application access
// or be treated as a consistent point-in-time snapshot before reconciliation.
const ROOT="projects/qa-dashboard-b0b5d/databases/(default)/documents";
const RUN_QUERY="https://firestore.googleapis.com/v1/"+ROOT+":runQuery";
const EDGE="https://vyhleszztvchevncgkhd.supabase.co/functions/v1/qa-postgres-migration-stage";
const SOURCES={profiles:"qa_user_profiles",role_permissions:"qa_role_permissions",individual_permissions:"qa_user_permission_overrides",evaluations:"qa_evaluations",appeals:"qa_appeal_events",activity:"qa_evaluation_progress"};
// Never copy passwords, session tokens, or activity edit credentials.
const MASKS={
 profiles:["username","displayName","agentName","role","status","teamName","teamLead","updatedAt","display_name","agent_name","team_name","team_lead","updated_at"],
 role_permissions:["roleName","role_name","permissions","updatedAt","updated_at"],
 individual_permissions:["username","role","permissions","updatedAt"],
 activity:["username","displayName","evaluatorUsername","editorUsername","evaluatorName","mode","monthKey","evaluationId","caseId","workflowEdit","isTestCase","completedCount","targetCount","statusText","startedAt","updatedAt","expiresAt"]
};
const failure=code=>Object.assign(new Error(code),{code});
export function makeMigrationQuery(claim){
 const collection=SOURCES[claim.kind];
 if(!collection||claim.collection!==collection||claim.limit!==25)throw failure("QA_MIGRATION_INVALID_CLAIM");
 const configured=String(process.env.VITE_FIREBASE_QA_EVALUATION_COLLECTION||process.env.VITE_QA_EVALUATION_TABLE||"qa_evaluations");
 if(claim.kind==="evaluations"&&configured!==collection)throw failure("QA_MIGRATION_SOURCE_MISMATCH");
 const prefix=ROOT+"/"+collection+"/";
 const q={from:[{collectionId:collection}],orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],limit:25};
 if(MASKS[claim.kind])q.select={fields:MASKS[claim.kind].map(fieldPath=>({fieldPath}))};
 if(claim.cursor!==null&&claim.cursor!==undefined){
  if(typeof claim.cursor!=="string"||!claim.cursor.startsWith(prefix)||!claim.cursor.slice(prefix.length)||claim.cursor.slice(prefix.length).includes("/"))throw failure("QA_MIGRATION_INVALID_CURSOR");
  q.startAt={values:[{referenceValue:claim.cursor}],before:false};
 }
 return {structuredQuery:q};
}
export async function readMigrationPage(claim,token,fetcher=fetch){
 const body=makeMigrationQuery(claim);
 const r=await fetcher(RUN_QUERY,{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},cache:"no-store",signal:AbortSignal.timeout(20000),body:JSON.stringify(body)});
 if(r.status===429)throw failure("QA_MIGRATION_FIRESTORE_QUOTA");
 const data=await r.json().catch(()=>null);
 if(data?.error?.status==="RESOURCE_EXHAUSTED"||data?.error?.code===429)throw failure("QA_MIGRATION_FIRESTORE_QUOTA");
 if(!r.ok||!Array.isArray(data)||!data.length||!data.some(x=>x?.readTime))throw failure("QA_MIGRATION_SOURCE_UNAVAILABLE");
 const rows=[],seen=new Set(),prefix=ROOT+"/"+claim.collection+"/";
 for(const item of data){
  if(item?.error)throw failure(item.error.status==="RESOURCE_EXHAUSTED"?"QA_MIGRATION_FIRESTORE_QUOTA":"QA_MIGRATION_SOURCE_UNAVAILABLE");
  if(!item?.document)continue;
  const d=item.document;
  if(typeof d.name!=="string"||!d.name.startsWith(prefix)||!d.name.slice(prefix.length)||d.name.slice(prefix.length).includes("/")||seen.has(d.name)||!Number.isFinite(Date.parse(d.updateTime)))throw failure("QA_MIGRATION_INVALID_DOCUMENT");
  if(d.fields!==undefined&&(!d.fields||typeof d.fields!=="object"||Array.isArray(d.fields)))throw failure("QA_MIGRATION_INVALID_DOCUMENT");
  const fields=d.fields||{};
  // Enforce the credential exclusion again, even if the provider returns unexpected fields.
  const safeFields=MASKS[claim.kind]?Object.fromEntries(Object.entries(fields).filter(([key])=>MASKS[claim.kind].includes(key))):fields;
  seen.add(d.name);rows.push({name:d.name,updateTime:d.updateTime,createTime:d.createTime,fields:safeFields});
 }
 if(rows.length>25)throw failure("QA_MIGRATION_INVALID_PAGE");
 let size=1000;const chunk=[];
 for(const row of rows){const bytes=Buffer.byteLength(JSON.stringify(row))+1;if(size+bytes>3_500_000){if(!chunk.length)throw failure("QA_MIGRATION_DOCUMENT_TOO_LARGE");break;}chunk.push(row);size+=bytes;}
 return {rows:chunk,action:chunk.length<rows.length?"commit-partial":"commit"};
}
export async function migrationRequest(body,fetcher=fetch){
 const token=String(process.env.QA_RECOVERY_SYNC_TOKEN||"");
 if(!/^[a-f0-9]{64}$/.test(token))throw failure("QA_MIGRATION_TRANSPORT_UNCONFIGURED");
 const r=await fetcher(EDGE,{method:"POST",cache:"no-store",signal:AbortSignal.timeout(35000),headers:{"content-type":"application/json","x-qa-recovery-token":token},body:JSON.stringify(body)});
 const j=await r.json().catch(()=>null);
 if(!r.ok||j?.ok!==true)throw failure("QA_MIGRATION_TRANSPORT_UNAVAILABLE");
 return j;
}
export async function runPostgresMigration({request=migrationRequest,readPage=readMigrationPage,getToken=async()=>(await import("./quickAccessHandler.js")).getGoogleToken(),now=Date.now,maxPages=20}={}){
 const deadline=now()+220000;let token,rows=0,pages=0;
 while(pages<Math.min(maxPages,20)&&now()+60000<deadline){
  const claim=await request({action:"claim"});
  if(claim.status!=="claimed")return {ok:true,status:claim.status,rows,pages};
  pages++;
  try{
   token??=await getToken();
   const page=await readPage(claim,token);
   const committed=await request({action:page.action,lease:claim.lease,rows:page.rows});
   if(committed.status!=="committed"||committed.rows!==page.rows.length)throw failure("QA_MIGRATION_COMMIT_UNVERIFIED");
   rows+=committed.rows;
  }catch(error){
   if(error?.code==="QA_MIGRATION_FIRESTORE_QUOTA"){
    await request({action:"quota",lease:claim.lease});
    return {ok:true,status:"firestore_quota_paused",rows,pages};
   }
   throw error;
  }
 }
 return {ok:true,status:"batch_complete",rows,pages};
}
