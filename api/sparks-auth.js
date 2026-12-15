import {
  withSparksRequest, getSparksRequestActor, exchangeSparksAuthTokens, clearSparksAuthCookies,
  sparksProfileSyncStatus, sparksOwnerAuthStatus, getVerifiedSparksAccessToken, sparksActiveDirectory,
} from "../server/sparksSupabaseAuth.js";
import { getSparksAccessState, invalidateSparksAccessState } from "../server/sparksAccessControl.js";
import { qaFirestoreQuotaActive } from "../server/quickAccessHandler.js";
import { getQaRecoveryGrant, readQaRecoveryPage } from "../server/qaRecoveryStage.js";

// Maintenance compensation owner RPC accepts only an outage interval; never an
// arbitrary number of Sparks, usernames or a free-form award request.
async function compensationRpc(action,{key="",startAt=null,plannedEndAt=null,autoClose=false}={}){
  const jwt=getVerifiedSparksAccessToken();
  const url=String(process.env.SPARKS_SUPABASE_AUTH_URL||"").replace(/\/$/,"");
  const apiKey=String(process.env.SPARKS_SUPABASE_PUBLISHABLE_KEY||"");
  if(!jwt||!url.startsWith("https://")||!apiKey)
    throw Object.assign(new Error("QA Sparks owner verification unavailable"),{status:503});
  const response=await fetch(url+"/rest/v1/rpc/qa_sparks_maintenance_compensation_v1",{
    method:"POST",cache:"no-store",signal:AbortSignal.timeout(15000),
    headers:{"apikey":apiKey,"Authorization":"Bearer "+jwt,"content-type":"application/json"},
    body:JSON.stringify({p_action:action,p_key:key,p_start_at:startAt,
      p_planned_end_at:plannedEndAt,p_auto_close:autoClose}),
  });
  const payload=await response.json().catch(()=>null);
  if(!response.ok)throw Object.assign(new Error(
    response.status===400?"ช่วงเวลา Maintenance ไม่ถูกต้องหรือยังไม่ลงทะเบียน":
    "ไม่สามารถตรวจสอบระบบชดเชย QA Sparks ได้"),{status:response.status===403?403:503});
  return payload;
}

// Independent transport for the existing Maintenance Control Center.
// Only the verified owner can mutate it. Every write compares the last server revision.
async function emergencyMaintenanceRpc(jwt="", patch=null, expected=null) {
  const url=String(process.env.SPARKS_SUPABASE_AUTH_URL||"").replace(/\/$/,"");
  const key=String(process.env.SPARKS_SUPABASE_PUBLISHABLE_KEY||"");
  if(!url.startsWith("https://")||!key)throw Object.assign(Error("Maintenance storage unavailable"),{status:503});
  const path="/rest/v1/qa_dashboard_emergency_maintenance?id=eq.global&select=enabled,message,updated_at,ends_at,control_state"+(expected?"&updated_at=eq."+encodeURIComponent(expected):"");
  const response=await fetch(url+path,{method:patch?"PATCH":"GET",cache:"no-store",signal:AbortSignal.timeout(10000),headers:{apikey:key,...(jwt?{Authorization:"Bearer "+jwt}:{}),...(patch?{"content-type":"application/json",Prefer:"return=representation"}:{})},...(patch?{body:JSON.stringify(patch)}:{})});
  const rows=await response.json().catch(()=>null);
  if(!response.ok)throw Object.assign(Error("Maintenance storage request failed"),{status:response.status===403?403:503});
  if(!Array.isArray(rows)||rows.length!==1)throw Object.assign(Error("Maintenance state changed; refresh before retrying"),{status:409});
  return rows[0];
}

const invalidMaintenance = (message,status=400)=>{throw Object.assign(Error(message),{status});};
const limitedText=(value,max)=>String(value||"").trim().slice(0,max);
function effectiveMaintenance(row,now){
  const old=row.control_state;
  if(!old){
    const enabled=row.enabled===true && (!row.ends_at || Date.parse(row.ends_at)>now);
    return {enabled,status:enabled?"active":"open",message:row.message||"",title:"ระบบอยู่ระหว่างการปรับปรุง",reasonId:"",reasonName:"",severity:"planned",scheduledStartAt:enabled?row.updated_at:"",scheduledEndAt:row.ends_at||"",autoOpenEnabled:Boolean(row.ends_at),updatedAt:row.updated_at,updatedBy:"songpon"};
  }
  let next={...old};
  if(next.status==="scheduled"&&Date.parse(next.scheduledStartAt)<=now)next={...next,status:"active",enabled:true};
  if(next.enabled&&next.autoOpenEnabled&&Date.parse(next.scheduledEndAt)<=now)next={...next,status:"completed",enabled:false};
  return next;
}
// Pure validation of the same Start, Schedule, Restore and Cancel operations
// used by the existing Firestore-backed panel.
export function nextMaintenanceBackupState(row,operation,input,now=Date.now()){
  const previous=effectiveMaintenance(row,now), stamp=new Date(now).toISOString();
  if(operation==="save"){
    if(previous.status==="active"||previous.status==="scheduled")invalidMaintenance("Maintenance already active or scheduled",409);
    const title=limitedText(input?.title,200),message=limitedText(input?.message,500),reasonId=limitedText(input?.reasonId,120),reasonName=limitedText(input?.reasonName,200);
    if(!title||!message||!reasonId)invalidMaintenance("Maintenance reason, title and message are required");
    if(!["active","scheduled"].includes(input?.status))invalidMaintenance("Invalid maintenance status");
    const scheduled=input.status==="scheduled",start=scheduled?Date.parse(input.scheduledStartAt):now;
    if(!Number.isFinite(start)||(scheduled&&start<=now))invalidMaintenance("Invalid maintenance start time");
    const autoOpenEnabled=input.autoOpenEnabled===true,end=autoOpenEnabled?Date.parse(input.scheduledEndAt):null;
    if(autoOpenEnabled&&(!Number.isFinite(end)||end<=start))invalidMaintenance("Invalid restore time");
    return {enabled:!scheduled,status:scheduled?"scheduled":"active",message,title,reasonId,reasonName,severity:["planned","important","emergency"].includes(input.severity)?input.severity:"planned",scheduledStartAt:new Date(start).toISOString(),scheduledEndAt:autoOpenEnabled?new Date(end).toISOString():"",autoOpenEnabled,updatedAt:stamp,updatedBy:"songpon"};
  }
  if(operation==="cancel"){
    if(previous.status!=="scheduled"||input?.scheduledStartAt!==previous.scheduledStartAt)invalidMaintenance("Schedule changed or has already started",409);
    return {...previous,enabled:false,status:"open",scheduledStartAt:"",scheduledEndAt:"",autoOpenEnabled:false,lastCancelledStartAt:previous.scheduledStartAt,lastCancelledAt:stamp,updatedAt:stamp,updatedBy:"songpon"};
  }
  if(operation==="restore"){
    if(previous.status!=="active"||input?.scheduledStartAt!==previous.scheduledStartAt)invalidMaintenance("Maintenance changed or is no longer active",409);
    return {...previous,enabled:false,status:"completed",updatedAt:stamp,updatedBy:"songpon"};
  }
  invalidMaintenance("Invalid maintenance operation");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const site = String(req.headers?.["sec-fetch-site"] || "");
  if (site && site !== "same-origin" && site !== "none") {
    return res.status(403).json({ error: "Cross-origin Sparks authentication is not permitted" });
  }
  try {
    if (req.method === "GET") {
      const action = String(req.query?.action || "");
      if (action === "qa-emergency-maintenance") return res.status(200).json(await emergencyMaintenanceRpc());
      if (action === "qa-personal-recovery") {
        // Independent verified identity, not a substitute for QA role overrides.
        // Only the account's own already-cached results are available in this mode.
        const result = await withSparksRequest(req,res,async()=>{
          const actor = await getSparksRequestActor();
          if (actor.status !== "Active" || !actor.username || actor.username === "songpon")
            throw Object.assign(new Error("Active personal recovery account required"),{status:403});
          if (!await qaFirestoreQuotaActive()) return {ok:true,recovery:false,actor};
          const centralRecovery=await getQaRecoveryGrant(actor);
          return {ok:true,recovery:true,actor,centralRecovery,verifiedAt:Date.now()};
        });
        return res.status(200).json(result);
      }
      if (action === "qa-recovery-page") {
        const generation=String(req.query?.generation||""),kind=String(req.query?.kind||""),offset=Number(req.query?.offset||0);
        if(!/^[a-f0-9-]{36}$/i.test(generation)||!["evaluations","appeals","activity"].includes(kind)||!Number.isSafeInteger(offset)||offset<0||offset>100000)return res.status(400).json({error:"Invalid recovery page"});
        const result=await withSparksRequest(req,res,async()=>{
          const actor=await getSparksRequestActor();
          if(actor.status!=="Active"||!actor.username)throw Object.assign(new Error("Active QA account required"),{status:403});
          return readQaRecoveryPage(actor,generation,kind,offset);
        });
        return res.status(200).json(result);
      }
      if (action === "qa-owner-recovery") {
        // Explicit owner-only emergency policy. This grants neither ordinary
        // Dashboard sessions nor writes nor any role or individual override.
        const result=await withSparksRequest(req,res,async()=>{
          const actor=await getSparksRequestActor();
          if(actor.username!=="songpon"||actor.role!=="Quality Assurance"||actor.status!=="Active")
            throw Object.assign(new Error("Owner recovery only"),{status:403});
          if(!await qaFirestoreQuotaActive())
            return {ok:true,recovery:false};
          const directory=await sparksActiveDirectory();
          return {ok:true,recovery:true,actor,directory,verifiedAt:Date.now()};
        });
        return res.status(200).json(result);
      }
      if (action === "access") return res.status(200).json(await getSparksAccessState());
      if (action === "maintenance-compensation") {
        const incidents=await withSparksRequest(req,res,async()=>{
          const actor=await getSparksRequestActor();
          if(actor.username!=="songpon"||actor.role!=="Quality Assurance")
            throw Object.assign(new Error("Owner only"),{status:403});
          return compensationRpc("list");
        });
        return res.status(200).json({ok:true,incidents});
      }
      if (action === "sync-status") {
        const status = await withSparksRequest(req,res,()=>sparksProfileSyncStatus());
        return res.status(200).json({ok:true,status});
      }
      if (action === "auth-status") {
        const users = await withSparksRequest(req, res, () => sparksOwnerAuthStatus());
        return res.status(200).json({
          ok: true, users, checkedAt: new Date().toISOString(),
          sparksProvider: "supabase", qaDashboardProvider: "firebase",
        });
      }
      if (action) return res.status(400).json({error:"Unsupported action"});
      const actor = await withSparksRequest(req, res, () => getSparksRequestActor());
      return res.status(200).json({ ok: true, actor });
    }
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      if(body.action==="qa-emergency-maintenance"){
        const origin=String(req.headers?.origin||"");
        if(!origin||origin!=="https://"+String(req.headers?.host||""))return res.status(403).json({error:"Same-origin owner request required"});
        if(!["save","restore","cancel"].includes(body.operation)||typeof body.expected!=="string"||!Number.isFinite(Date.parse(body.expected)))return res.status(400).json({error:"Invalid maintenance state"});
        return withSparksRequest(req,res,async()=>{
          const actor=await getSparksRequestActor();
          if(actor.username!=="songpon"||actor.role!=="Quality Assurance"||actor.status!=="Active")return res.status(403).json({error:"Owner only"});
          const jwt=getVerifiedSparksAccessToken();
          const previous=await emergencyMaintenanceRpc(jwt);
          if(Date.parse(previous.updated_at)!==Date.parse(body.expected))return res.status(409).json({error:"Maintenance state changed; refresh before retrying"});
          const next=nextMaintenanceBackupState(previous,body.operation,body.state);
          const updated=await emergencyMaintenanceRpc(jwt,{enabled:next.enabled,message:next.message,updated_at:next.updatedAt,ends_at:next.enabled&&next.autoOpenEnabled?next.scheduledEndAt:null,control_state:next},previous.updated_at);
          return res.status(200).json(updated);
        });
      }
      if (body.action === "maintenance-compensation") {
        const origin=String(req.headers?.origin||"");
        const host=String(req.headers?.host||"");
        if(origin&&(!host||origin!=="https://"+host))
          return res.status(403).json({error:"Same-origin owner request required"});
        if(!["schedule","close","cancel"].includes(body.operation))
          return res.status(400).json({error:"Invalid maintenance compensation operation"});
        const key=String(body.key||"");
        if(!/^dashboard-[0-9TZ:.-]{15,45}$/.test(key))
          return res.status(400).json({error:"Invalid maintenance incident key"});
        const startAt=body.operation==="schedule"?new Date(String(body.startAt||"")):null;
        const endAt=body.plannedEndAt?new Date(String(body.plannedEndAt)):null;
        if((startAt&&!Number.isFinite(startAt.getTime()))||
            (endAt&&!Number.isFinite(endAt.getTime())))
          return res.status(400).json({error:"Invalid maintenance time"});
        return withSparksRequest(req,res,async()=>{
          const actor=await getSparksRequestActor();
          if(actor.username!=="songpon"||actor.role!=="Quality Assurance")
            return res.status(403).json({error:"เฉพาะเจ้าของ QA Sparks เท่านั้น"});
          const incident=await compensationRpc(body.operation,{
            key,startAt:startAt?startAt.toISOString():null,
            plannedEndAt:endAt?endAt.toISOString():null,autoClose:body.autoClose===true,
          });
          return res.status(200).json({ok:true,incident});
        });
      }
      if (body.action === "access-set") {
        const origin = String(req.headers?.origin || "");
        const host = String(req.headers?.host || "");
        if (origin && (!host || origin !== "https://" + host))
          return res.status(403).json({error:"Same-origin owner request required"});
        if (typeof body.enabled !== "boolean")
          return res.status(400).json({error:"Invalid Sparks enabled status"});
        return withSparksRequest(req,res,async()=>{
          const actor=await getSparksRequestActor();
          if(actor.username!=="songpon"||actor.role!=="Quality Assurance")
            return res.status(403).json({error:"เฉพาะเจ้าของ QA Sparks เท่านั้น"});
          const jwt=getVerifiedSparksAccessToken();
          const url=String(process.env.SPARKS_SUPABASE_AUTH_URL||"").replace(/\/$/,"");
          const key=String(process.env.SPARKS_SUPABASE_PUBLISHABLE_KEY||"");
          if(!jwt||!url.startsWith("https://")||!key)
            return res.status(503).json({error:"Sparks access control unavailable"});
          const result=await fetch(url+"/rest/v1/rpc/qa_sparks_set_access_enabled_v1",{
            method:"POST",headers:{apikey:key,Authorization:"Bearer "+jwt,"content-type":"application/json"},
            body:JSON.stringify({p_enabled:body.enabled}),cache:"no-store",signal:AbortSignal.timeout(10000)
          });
          if(!result.ok)return res.status(result.status===403?403:503).json({error:"ไม่สามารถเปลี่ยนสถานะ QA Sparks ได้"});
          const response=await result.json();
          if(response?.enabled!==body.enabled)throw Error("Unexpected Sparks access response");
          invalidateSparksAccessState();
          return res.status(200).json({enabled:response.enabled,updatedAt:response.updatedAt||""});
        });
      }
      if (body.action !== "exchange") return res.status(400).json({ error: "Invalid Sparks authentication request" });
      const actor = await exchangeSparksAuthTokens(res, body);
      return res.status(200).json({ ok: true, actor });
    }
    if (req.method === "DELETE") {
      clearSparksAuthCookies(res);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    const status = Number(error?.status) || 503;
    return res.status(status).json({
      ok: false,
      code: String(error?.code || "SPARKS_AUTH_UNAVAILABLE"),
      error: status >= 500 ? "Sparks authentication is temporarily unavailable" : String(error.message || "Sign-in failed"),
    });
  }
}
