import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import handler from "../server/quickAccessHandler.js";
import { decodeDocument } from "../server/qaAudioDownload.js";
import { canOverrideIndividualPermission, individualPermissionValuesForUser, effectiveIndividualPermission, validateIndividualPermissionValues } from "../src/lib/individualPermissions.mjs";

const senior={username:"senior.demo",role:"Senior"};
const userGrant={...senior,permissions:{viewReportCenter:true,viewQaSlides:false,manageRoles:true,downloadCaseAudio:true}};
assert.equal(effectiveIndividualPermission(senior,userGrant,"viewReportCenter",false),true);
assert.equal(effectiveIndividualPermission(senior,userGrant,"viewQaSlides",true),false);
assert.equal(effectiveIndividualPermission(senior,userGrant,"viewSummary",true),true);
assert.equal(effectiveIndividualPermission({...senior,username:"other"},userGrant,"viewQaSlides",true),true);
assert.equal(effectiveIndividualPermission({...senior,role:"Supervisor"},userGrant,"viewQaSlides",true),true);
assert.deepEqual(individualPermissionValuesForUser(senior,userGrant),{viewReportCenter:true,viewQaSlides:false});
assert.equal(canOverrideIndividualPermission("Admin Live Chat","manageSchedule"),false);
assert.equal(canOverrideIndividualPermission("Quality Assurance","manageRoles"),false);
assert.equal(canOverrideIndividualPermission("Senior","viewAllAgents"),false);
assert.equal(canOverrideIndividualPermission("Senior","downloadCaseAudio"),false);
assert.equal(canOverrideIndividualPermission("QA","downloadCaseAudio"),true);
assert.throws(()=>validateIndividualPermissionValues("Senior",{downloadCaseAudio:true}));
assert.throws(()=>validateIndividualPermissionValues("Quality Assurance",{manageRoles:false}));
assert.throws(()=>validateIndividualPermissionValues("Senior",{viewReportCenter:"true"}));
assert.deepEqual(validateIndividualPermissionValues("Senior",{}),{});
console.log("PASS individual permission policy: inheritance, explicit allow/deny, identity/role binding, fixed safety limits");

const key = generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}}).privateKey;
process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:"fixture@example.invalid",private_key:key,project_id:"qa-dashboard-b0b5d"});
const profiles=new Map(),sessions=new Map(),records=new Map(),audits=[];
let failRead=false,failCommit=false,commitRequests=0,counter=0;
const past=new Date(Date.now()-60000).toISOString(),future=new Date(Date.now()+60*60000).toISOString();
function account(username,role,status="Active"){
  const sessionId=username.toLowerCase()+"-12345678-1234-4123-8123-123456789abc";
  const profile={username,role,status,displayName:username};
  profiles.set(username,profile);
  sessions.set(sessionId,{username,role,status:"active",createdAt:past,lastActivityAt:past,expiresAt:future,policyVersion:"qa-session-policy-2026-07-15-v1"});
  return {username,role,sessionId,profile};
}
const admin=account("Songpon","Quality Assurance"),qa=account("qa.member","Quality Assurance"),target=account("senior.demo","Senior"),agent=account("agent.demo","Admin Live Chat");
const wrap=v=>Array.isArray(v)?{arrayValue:{values:v.map(wrap)}}:v&&typeof v==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,wrap(x)]))}}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{integerValue:String(v)}:{stringValue:String(v)};
const doc=(v,revision)=>({fields:wrap(v).mapValue.fields,...(revision?{updateTime:revision}:{})});
const resp=(v,status=200)=>new Response(JSON.stringify(v),{status});
const original=globalThis.fetch;
globalThis.fetch=async(input,init={})=>{
  const url=String(input);
  if(url==="https://oauth2.googleapis.com/token")return resp({access_token:"fixture",expires_in:3600});
  if(url.endsWith("/documents:commit")){
    commitRequests++;
    if(failCommit)return resp({},429);
    const writes=JSON.parse(init.body).writes;
    assert.equal(writes.length,2,"setting and audit committed together");
    const [setting,audit]=writes,accountId=setting.update.name.split("/").pop(),old=records.get(accountId);
    assert.match(setting.update.name,/qa_user_permission_overrides\//);
    assert.match(audit.update.name,/qa_access_logs\/user-permission-/);
    if(setting.currentDocument.exists===false&&old||setting.currentDocument.updateTime&&setting.currentDocument.updateTime!==old?.revision)return resp({},409);
    const revision=new Date(Date.now()+ ++counter*1000).toISOString();
    records.set(accountId,{record:decodeDocument(setting.update),revision});
    audits.push(decodeDocument(audit.update));
    return resp({writeResults:[{updateTime:revision},{updateTime:revision}]});
  }
  const path=decodeURIComponent(url.split("/documents/")[1]||"");
  if(path.startsWith("qa_user_permission_overrides/")){
    if(failRead)return resp({},429);
    const row=records.get(path.split("/").pop());return row?resp(doc(row.record,row.revision)):resp({},404);
  }
  const id=path.split("/").slice(1).join("/");
  const row=path.startsWith("qa_user_sessions/")?sessions.get(id):path.startsWith("qa_user_profiles/")?profiles.get(id):null;
  return row?resp(doc(row)):resp({},404);
};
async function request(actor,action,extra={},headers={}){
  let status=200,data;
  await handler({method:"POST",headers:{"sec-fetch-site":"same-origin",origin:"https://qa.example.com",host:"qa.example.com",...headers},body:{action,actorUsername:actor.username,sessionId:actor.sessionId,...extra}},{setHeader(){},status(v){status=v;return this},json(v){data=v;return this}});
  return {status,data};
}
const read=(actor,targetUsername)=>request(actor,"qa-user-permissions-read",{targetUsername});
const save=(actor,targetUsername,expectedRole,expectedRevision,permissions)=>request(actor,"qa-user-permissions-save",{targetUsername,expectedRole,expectedRevision,permissions});
try{
  assert.equal((await read(agent,agent.username)).status,200);
  assert.deepEqual((await read(agent,agent.username)).data.permissions,{});
  assert.equal((await read(agent,target.username)).status,403);
  assert.equal((await read(qa,target.username)).status,403,"ordinary QA is not the system owner");
  assert.equal((await save(qa,target.username,"Senior",null,{viewQaSlides:true})).status,403);
  assert.equal((await save(agent,agent.username,"Admin Live Chat",null,{manageRoles:true})).status,403);
  assert.equal((await read(admin,target.username)).status,200);
  assert.equal((await save(admin,target.username,"Senior",null,{downloadCaseAudio:true})).status,400);
  assert.equal((await save(admin,target.username,"Senior",null,{manageRoles:true})).status,400);
  assert.equal((await save(admin,target.username,"Senior",null,{viewQaSlides:"true"})).status,400);
  assert.equal(commitRequests,0);
  const created=await save(admin,target.username,"Senior",null,{viewReportCenter:true,viewQaSlides:false});
  assert.equal(created.status,200);
  assert.deepEqual(created.data.permissions,{viewReportCenter:true,viewQaSlides:false});
  assert.equal(audits.length,1);
  assert.equal(audits[0].event_type,"user_permissions_saved");
  assert.equal(audits[0].target_username,target.username);
  assert.equal(audits[0].username,"songpon");
  assert.equal(audits[0].details.changes.length,2);
  assert.deepEqual((await read(target,target.username)).data.permissions,created.data.permissions);
  assert.deepEqual((await read(agent,agent.username)).data.permissions,{});
  assert.equal((await save(admin,target.username,"Senior",null,{viewSchedule:false})).status,409);
  assert.equal(audits.length,1);
  const revision=created.data.revision;
  failCommit=true;
  assert.equal((await save(admin,target.username,"Senior",revision,{})).status,503);
  assert.deepEqual((await read(target,target.username)).data.permissions,created.data.permissions);
  failCommit=false;
  const reset=await save(admin,target.username,"Senior",revision,{});
  assert.equal(reset.status,200);assert.deepEqual(reset.data.permissions,{});
  assert.equal(audits.length,2);
  const updated=await save(admin,target.username,"Senior",reset.data.revision,{viewReportCenter:false});
  assert.equal(updated.status,200);
  target.profile.role="Supervisor";
  assert.equal((await read(target,target.username)).status,403,"old session role cannot use the changed role");
  const changedRole=await read(admin,target.username);assert.equal(changedRole.status,200);assert.equal(changedRole.data.staleRole,true);assert.deepEqual(changedRole.data.permissions,{});
  assert.equal((await save(admin,target.username,"Senior",updated.data.revision,{viewSchedule:false})).status,409);
  target.profile.role="Senior";target.profile.status="Suspended";
  assert.equal((await read(target,target.username)).status,403);
  assert.equal((await save(admin,target.username,"Senior",updated.data.revision,{})).status,403);
  target.profile.status="Active";
  failRead=true;assert.equal((await read(target,target.username)).status,503);failRead=false;
  assert.equal((await request(admin,"qa-user-permissions-save",{targetUsername:target.username,expectedRole:"Senior",expectedRevision:updated.data.revision,permissions:{}},{"sec-fetch-site":"cross-site"})).status,403);
  sessions.get(admin.sessionId).status="revoked";
  assert.equal((await save(admin,target.username,"Senior",updated.data.revision,{})).status,401);
  console.log("PASS individual API: owner authorization, no spoofed grants, role/status binding, atomic audit, isolation, revision conflict, reset and fail-closed reads");
}finally{globalThis.fetch=original;}

 
// Quota recovery must distinguish temporary capacity failures from revoked or
// denied sessions. The browser never treats an error as an empty permission map.
const { readFileSync } = await import("node:fs");
const ts = (await import("typescript")).default;
const clientSource = readFileSync(new URL("../src/individualPermissionStore.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(clientSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const client = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
const originalFetch = globalThis.fetch;
try {
  const actor = {username:"agent.demo",sessionId:"agent.demo-12345678-1234-4123-8123-123456789abc"};
  globalThis.fetch = async () => resp({error:"QUICK_ACCESS_UNAVAILABLE",code:"FIRESTORE_HTTP_429"},503);
  await assert.rejects(() => client.fetchIndividualPermissions(actor), error => error.code === "resource-exhausted" && error.status === 429);
  globalThis.fetch = async () => resp({error:"DENIED"},403);
  await assert.rejects(() => client.fetchIndividualPermissions(actor), error => !error.code && /ไม่มีสิทธิ์/.test(error.message));
  globalThis.fetch = async () => resp({error:"EXPIRED"},401);
  await assert.rejects(() => client.fetchIndividualPermissions(actor), error => !error.code && /หมดอายุ/.test(error.message));
  globalThis.fetch = async () => resp({username:actor.username,role:"Admin Live Chat",permissions:{viewSummary:false},revision:null,profileAvailable:true,status:"Active"});
  assert.deepEqual((await client.fetchIndividualPermissions(actor)).permissions,{viewSummary:false});
} finally { globalThis.fetch = originalFetch; }
const app = readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
const recovery = app.slice(app.indexOf("function QaAccessRecoveryScreen"),app.indexOf("export default function App()"));
assert.match(recovery,/data-qa-access-recovery="true"/);
assert.match(recovery,/300_000/);
assert.match(recovery,/60_000/);
assert.match(recovery,/document\.visibilityState === "visible"/);
assert.match(recovery,/href="\/\?sparks=1"/);
assert.doesNotMatch(recovery,/DashboardMockup|CreateEvaluationMockup|localStorage|rolePermissions/);
const load = app.slice(app.indexOf("const loadRoleOverrides = async"), app.indexOf("syncRouteFromLocation({ replace: true });", app.indexOf("const loadRoleOverrides = async")));
assert.ok(load.indexOf("if (individual.error)") < load.indexOf("fetchStoredUserProfiles({ requireFresh })"),"quota failure cannot trigger a full role/profile read");
assert.match(load,/if \(requireFresh \|\| isFirestoreQuotaError\(error\)\) throw error/);
assert.match(load,/const nextRole = individual\.snapshot\?\.role/);
assert.match(app,/if \(sessionRestoreQuota\) \{/);
assert.match(app,/if \(individualPermissionError\) \{/);
const roleStore = readFileSync(new URL("../src/userRoleStore.ts",import.meta.url),"utf8");
assert.equal((roleStore.match(/if \(options.requireFresh\) throw error/g)||[]).length,2);
console.log("PASS quota recovery: distinct 429, no default authorization on error, limited shell, rate-limited retries, fresh central role checks");

// Retain verified in-memory permissions only for the exact active session on quota.
assert.match(load,/individual\.quota && retainVerifiedAccess\(\)/);
assert.match(load,/quota && retainVerifiedAccess\(\)/);
assert.match(load,/verified\.identity !== identity/);
assert.match(load,/Date\.now\(\) - verified\.verifiedAt >= INACTIVITY_LIMIT_MS/);
assert.match(load,/individual\.snapshot\.status === "Active"/);
assert.match(app,/if \(verifiedAccessRef\.current\?\.identity !== permissionActorRef\.current\) verifiedAccessRef\.current = null/);
assert.match(app,/if \(Date\.now\(\) - lastCheck < 60_000 \|\| firestoreReadWaitMs\(\) > 0\) return/);
console.log("PASS retained access remains session-scoped, quota-only and time-bounded");
