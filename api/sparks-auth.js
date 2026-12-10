import {
  withSparksRequest, getSparksRequestActor, exchangeSparksAuthTokens, clearSparksAuthCookies,
  sparksProfileSyncStatus, sparksOwnerAuthStatus, getVerifiedSparksAccessToken, sparksActiveDirectory,
} from "../server/sparksSupabaseAuth.js";
import { getSparksAccessState, invalidateSparksAccessState } from "../server/sparksAccessControl.js";
import { qaFirestoreQuotaActive } from "../server/quickAccessHandler.js";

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

// Independent QA Dashboard emergency gate. The table has owner-only UPDATE RLS.
async function emergencyMaintenanceRpc(jwt="", patch=null, expected=null) {
  const url=String(process.env.SPARKS_SUPABASE_AUTH_URL||"").replace(/\/$/,"");
  const key=String(process.env.SPARKS_SUPABASE_PUBLISHABLE_KEY||"");
  if(!url.startsWith("https://")||!key)throw Object.assign(Error("Emergency maintenance unavailable"),{status:503});
  const path="/rest/v1/qa_dashboard_emergency_maintenance?id=eq.global&select=enabled,message,updated_at,ends_at"+(expected?"&updated_at=eq."+encodeURIComponent(expected):"");
  const response=await fetch(url+path,{method:patch?"PATCH":"GET",cache:"no-store",signal:AbortSignal.timeout(10000),headers:{apikey:key,...(jwt?{Authorization:"Bearer "+jwt}:{}),...(patch?{"content-type":"application/json",Prefer:"return=representation"}:{})},...(patch?{body:JSON.stringify(patch)}:{})});
  const rows=await response.json().catch(()=>null);
  if(!response.ok)throw Object.assign(Error("Emergency maintenance request failed"),{status:response.status===403?403:503});
  if(!Array.isArray(rows)||rows.length!==1)throw Object.assign(Error("Maintenance state changed; refresh before retrying"),{status:409});
  return rows[0];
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
          return {ok:true,recovery:true,actor,verifiedAt:Date.now()};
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
        if(typeof body.enabled!=="boolean"||typeof body.expected!=="string"||!Number.isFinite(Date.parse(body.expected)))return res.status(400).json({error:"Invalid maintenance state"});
        return withSparksRequest(req,res,async()=>{
          const actor=await getSparksRequestActor();
          if(actor.username!=="songpon"||actor.role!=="Quality Assurance"||actor.status!=="Active")return res.status(403).json({error:"Owner only"});
          const now=Date.now();
          const message=String(body.message||"").trim().slice(0,500);
          if(body.enabled&&!message)return res.status(400).json({error:"Maintenance message required"});
          const updated=await emergencyMaintenanceRpc(getVerifiedSparksAccessToken(),{enabled:body.enabled,message:body.enabled?message:"",updated_at:new Date(now).toISOString(),ends_at:body.enabled?new Date(now+24*60*60_000).toISOString():null},body.expected);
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
