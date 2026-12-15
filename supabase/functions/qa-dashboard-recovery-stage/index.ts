const HASH = "47618b66b55a8e76f87895dee80fbed231c10516d64afa77d55138355b9ed647";
const kinds = new Set(["evaluations","appeals","profiles","role_permissions","individual_permissions","activity"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const normalize = (v:unknown) => String(v??"").trim().toLowerCase();
const roleKey = (v:unknown) => {
  const r = normalize(v).replace(/[-_]+/g," ").replace(/\s+/g," ");
  return r==="qa"?"quality assurance":(["agent","admin","damin"].includes(r)?"admin live chat":r==="head of operation and customer fulfillment"?"department head":r);
};
const response = (body:unknown,status=200) => new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff"}});
function bad(status:number):never {throw Object.assign(new Error("recovery unavailable"),{status});}
async function authorized(req:Request) {
  const token=req.headers.get("x-qa-recovery-token")||"";
  if(!/^[a-f0-9]{64}$/.test(token))return false;
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)));
  const actual=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  let diff=0;for(let i=0;i<HASH.length;i++)diff|=actual.charCodeAt(i)^HASH.charCodeAt(i);
  return diff===0;
}
async function db(path:string,method="GET",body?:unknown) {
  const root=Deno.env.get("SUPABASE_URL"), key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!root||!key)bad(503);
  const r=await fetch(root+"/rest/v1/"+path,{method,headers:{apikey:key!,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"return=minimal"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
  if(!r.ok)bad(503);
  const t=await r.text();return t?JSON.parse(t):null;
}
const filters=(table:string,params:Record<string,string>)=>table+"?"+new URLSearchParams(params).toString();
const batchTable="qa_recovery_batches_v1", docTable="qa_recovery_documents_v1";
async function latest() {
  const rows=await db(filters(batchTable,{select:"generation,source_read_at,published_at,counts",published_at:"not.is.null",order:"source_read_at.desc",limit:"1"}));
  return rows?.[0]||null;
}
async function one(generation:string,kind:string,scope:string) {
  const rows=await db(filters(docTable,{select:"payload",generation:"eq."+generation,kind:"eq."+kind,scope_key:"eq."+scope,limit:"2"}));
  if(!Array.isArray(rows)||rows.length!==1)return null;return rows[0].payload;
}
async function verifiedScope(actor:any, batch:any) {
  if(!batch||!batch.published_at||!Number.isFinite(Date.parse(batch.source_read_at))||Date.now()-Date.parse(batch.source_read_at)>26*3600_000)bad(503);
  const username=normalize(actor?.username);
  if(actor?.status!=="Active"||! /^[a-z0-9._-]{2,64}$/.test(username))bad(403);
  const profile=await one(batch.generation,"profiles",username);
  const role=roleKey(actor.role);
  if(!profile||normalize(profile.status)!=="active"||normalize(profile.username)!==username||roleKey(profile.role)!==role)bad(403);
  // The normal Dashboard uses roleHasAllAgentScope for these two selectors,
  // not the unrelated viewAgentsInOverview toggle. Preserve only the known
  // production role scopes after independent identity and profile verification.
  const all=["senior","supervisor","quality assurance","sky cc","department head","virtual rider"].includes(role);
  return {username,scope:all?"all":"own",agentName:String(profile.agentName||profile.displayName||""),displayName:String(profile.displayName||actor.displayName||username),uniqueAgentAliases:Array.isArray(profile.uniqueAgentAliases)?profile.uniqueAgentAliases.filter((v:unknown)=>typeof v==="string"&&v.length<=200).slice(0,5):[]};
}
Deno.serve(async (req:Request)=>{
  try {
    if(req.method!=="POST"||!await authorized(req))return response({error:"unauthorized"},401);
    const len=Number(req.headers.get("content-length")||0);if(len>5_000_000)bad(413);
    const raw=await req.text();if(raw.length>5_000_000)bad(413);
    const b=JSON.parse(raw);
    if(b.action==="status")return response({ok:true,batch:await latest()});
    if(b.action==="grant"||b.action==="page"){
      const batch=await latest();const grant=await verifiedScope(b.actor,batch);
      if(b.action==="grant")return response({ok:true,...grant,generation:batch.generation,sourceReadAt:batch.source_read_at});
      if(b.generation!==batch.generation||!["evaluations","appeals","activity"].includes(b.kind)||!Number.isSafeInteger(b.offset)||b.offset<0||b.offset>100000)bad(400);
      const pageSize=50;
      const params:Record<string,string>={select:"payload",generation:"eq."+batch.generation,kind:"eq."+b.kind,order:"document_id.asc",offset:String(b.offset),limit:String(pageSize)};
      if(grant.scope==="own")params.scope_key="eq."+grant.username;
      const rows=await db(filters(docTable,params));
      if(!Array.isArray(rows))bad(503);
      const out=[];let size=0;
      for(const row of rows){const bytes=new TextEncoder().encode(JSON.stringify(row.payload)).length;
        if(size+bytes>2_800_000){if(!out.length)bad(413);break;}
        out.push(row.payload);size+=bytes;
      }
      return response({ok:true,generation:batch.generation,scope:grant.scope,sourceReadAt:batch.source_read_at,rows:out,nextOffset:out.length<rows.length||rows.length===pageSize?b.offset+out.length:null});
    }
    if(!uuid.test(String(b.generation||"")))bad(400);
    if(b.action==="start"){
      const stamp=Date.parse(b.sourceReadAt);
      if(!Number.isFinite(stamp)||stamp>Date.now()||Date.now()-stamp>3600_000)bad(400);
      await db(batchTable,"POST",{generation:b.generation,source_read_at:b.sourceReadAt});
    }else if(b.action==="append"){
      if(!kinds.has(b.kind)||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>100)bad(400);
      const rows=b.rows.map((row:any)=>{
        if(typeof row.documentId!=="string"||!row.documentId||row.documentId.length>1500||!row.payload||typeof row.payload!=="object"||Array.isArray(row.payload))bad(400);
        return {generation:b.generation,kind:b.kind,document_id:row.documentId,scope_key:typeof row.scopeKey==="string"?row.scopeKey:null,payload:row.payload};
      });
      await db(docTable,"POST",rows);
    }else if(b.action==="publish"){
      if(!b.counts||typeof b.counts!=="object")bad(400);
      await db("rpc/qa_recovery_publish_v1","POST",{p_generation:b.generation,p_counts:b.counts});
    }else bad(400);
    return response({ok:true});
  }catch(e){const status=Number((e as {status?:number})?.status)||503;return response({error:"qa-recovery-unavailable"},status);}
});