// A grant is returned only after server-side Supabase identity and saved
// Firestore scope verification. It is not a browser-stored permission grant.
export type QaRecoveryGrant = {
  username:string;scope:"own"|"all";generation:string;sourceReadAt:string;
  agentName:string;displayName:string;uniqueAgentAliases:string[];
};
const key=(value:unknown)=>String(value??"").trim().toLowerCase();
const nameKey=(value:unknown)=>key(value).replace(/\s+/g," ");
export function parseQaRecoveryGrant(value:any,username:string):QaRecoveryGrant|null{
 if(!value||value.ok!==true||key(value.username)!==key(username)||!["own","all"].includes(value.scope)||typeof value.generation!=="string"||!Number.isFinite(Date.parse(value.sourceReadAt))||Date.parse(value.sourceReadAt)>Date.now()||Date.now()-Date.parse(value.sourceReadAt)>26*3600_000)return null;
 return {username:key(value.username),scope:value.scope,generation:value.generation,sourceReadAt:value.sourceReadAt,agentName:String(value.agentName||""),displayName:String(value.displayName||""),uniqueAgentAliases:Array.isArray(value.uniqueAgentAliases)?value.uniqueAgentAliases.filter((x:unknown)=>typeof x==="string").slice(0,5):[]};
}
export function sameQaRecoveryGrant(a?:QaRecoveryGrant|null,b?:QaRecoveryGrant|null){
 return a===b||Boolean(a&&b&&a.username===b.username&&a.scope===b.scope&&a.generation===b.generation);
}
export function filterQaRecoveryReport<T extends {cases:any[];noCaseEvaluations:any[];appealMergeCount:number}>(report:T,grant:QaRecoveryGrant):T{
 if(grant.scope==="all")return report;
 const aliases=new Set(grant.uniqueAgentAliases.map(nameKey).filter(Boolean));
 const owns=(row:any)=>{
   const stable=key(row.targetUsername);
   if(stable)return stable===grant.username;
   return aliases.has(nameKey(row.agent||row.agentName||row.targetDisplayName));
 };
 const cases=report.cases.filter(owns);
 return {...report,cases,noCaseEvaluations:report.noCaseEvaluations.filter(owns),appealMergeCount:cases.filter(row=>row.hasAppealHistory).length};
}
export async function fetchQaCentralRecovery(grant:QaRecoveryGrant,fetcher=fetch){
 const result:{evaluations:any[];appeals:any[];activity:any[]}={evaluations:[],appeals:[],activity:[]};
 for(const kind of ["evaluations","appeals","activity"] as const){
   let offset:number|null=0;const ids=new Set<string>();
   while(offset!==null){
     const params=new URLSearchParams({action:"qa-recovery-page",generation:grant.generation,kind,offset:String(offset)});
     const response=await fetcher("/api/sparks-auth?"+params,{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(55000)});
     const page=await response.json().catch(()=>null);
     if(!response.ok||page?.ok!==true||page.generation!==grant.generation||page.scope!==grant.scope||page.sourceReadAt!==grant.sourceReadAt||!Array.isArray(page.rows))throw new Error("ข้อมูลสำรองกลางยังไม่พร้อม");
     for(const row of page.rows){
       const id=String(row?.id||"");
       if(!id||ids.has(id))throw new Error("ข้อมูลสำรองกลางไม่ครบ");
       ids.add(id);result[kind].push(row);
       if(result[kind].length>15000)throw new Error("ข้อมูลสำรองกลางเกินขอบเขต");
     }
     if(page.nextOffset===null){offset=null;continue;}
     if(!Number.isSafeInteger(page.nextOffset)||page.nextOffset!==offset+page.rows.length||!page.rows.length)throw new Error("ข้อมูลสำรองกลางไม่ครบ");
     offset=page.nextOffset;
   }
 }
 return result;
}
