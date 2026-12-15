// Server-only staging transport. Never exposes staged QA records.
const HASH = "47618b66b55a8e76f87895dee80fbed231c10516d64afa77d55138355b9ed647";
const out=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff"}});
async function authorized(req:Request){
 const token=req.headers.get("x-qa-recovery-token")||"";
 if(!/^[a-f0-9]{64}$/.test(token))return false;
 const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)));
 const actual=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
 let diff=0;for(let i=0;i<HASH.length;i++)diff|=actual.charCodeAt(i)^HASH.charCodeAt(i);return diff===0;
}
Deno.serve(async(req:Request)=>{
 try{
  if(req.method!=="POST"||!await authorized(req))return out({ok:false,error:"unauthorized"},401);
  const raw=await req.text();if(raw.length>4_000_000)return out({ok:false,error:"page-too-large"},413);
  const b=JSON.parse(raw);
  if(!["claim","commit","commit-partial","quota"].includes(b.action))return out({ok:false,error:"invalid-action"},400);
  if(b.action!=="claim"&&!/^[a-f0-9-]{36}$/i.test(b.lease||""))return out({ok:false,error:"invalid-lease"},400);
  if(b.action.startsWith("commit")&&(!Array.isArray(b.rows)||b.rows.length>25))return out({ok:false,error:"invalid-page"},400);
  const root=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!root||!key)return out({ok:false,error:"unavailable"},503);
  const r=await fetch(root+"/rest/v1/rpc/qa_pg_migration_step_v1",{method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({p_action:b.action,p_lease:b.lease||null,p_rows:b.action.startsWith("commit")?b.rows:[]}),signal:AbortSignal.timeout(20000)});
  if(!r.ok)return out({ok:false,error:"checkpoint-unavailable"},503);
  return out(await r.json());
 }catch{return out({ok:false,error:"migration-stage-unavailable"},503);}
});
