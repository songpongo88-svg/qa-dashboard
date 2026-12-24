import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import handler from "../server/quickAccessHandler.js";
import { readFileSync } from "node:fs";

const key = generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}}).privateKey;
process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email:"qa-session-tests@example.invalid",private_key:key,project_id:"qa-dashboard-b0b5d"
});
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({client_email:"qa-session-fallback@example.invalid",private_key:key,project_id:"qa-dashboard-b0b5d"});
let tokenRequests = 0;
process.env.SPARKS_SUPABASE_BRIDGE_URL="https://bridge.example.com/functions/v1/qa-sparks-runtime";
process.env.SPARKS_SUPABASE_BRIDGE_TOKEN="test-secret-".repeat(8);

const sessions = new Map(), profiles=new Map(), calls=[];
const wrapped = (entry)=>({fields:Object.fromEntries(Object.entries(entry).map(([k,v])=>[k,typeof v==="boolean"?{booleanValue:v}:{stringValue:String(v)}]))});
const expiry=new Date(Date.now()+60*60*1000).toISOString();
const nowRecent = new Date(Date.now()-60*1000).toISOString();
const newSession=(username,role="Quality Assurance")=>{
  const id=username+"-12345678-1234-4123-8123-123456789abc";
  sessions.set(id,{username,role,displayName:"Songpon Phothong",policyVersion:"qa-session-policy-2026-07-15-v1",status:"active",expiresAt:expiry,createdAt:nowRecent,lastActivityAt:nowRecent});
  return id;
};
const adminId=newSession("songpon.qa");
profiles.set("songpon.qa",{username:"songpon.qa",displayName:"Songpon Phothong",role:"Quality Assurance",status:"Active"});
const viewerId=newSession("agent.cc","Admin Live Chat");
profiles.set("agent.cc",{username:"agent.cc",displayName:"Agent User",role:"Admin Live Chat",status:"Active"});
globalThis.fetch=async (input,init={})=>{
  const url=String(input);
  if(url==="https://oauth2.googleapis.com/token"){
    tokenRequests++;
    const assertion=init.body.get("assertion");
    const claims=JSON.parse(Buffer.from(assertion.split(".")[1],"base64url").toString());
    if(claims.iss==="qa-session-tests@example.invalid")return new Response(JSON.stringify({error:"invalid_grant"}),{status:400});
    assert.equal(claims.iss,"qa-session-fallback@example.invalid");
    return new Response(JSON.stringify({access_token:"test-token",expires_in:3600}),{status:200});
  }
  if(url.startsWith("https://firestore.googleapis.com/")){
    const path=decodeURIComponent(url.split("/documents/")[1]||"");
    const [collection,...ids]=path.split("/");
    const id=ids.join("/");
    const record=collection==="qa_user_sessions"?sessions.get(id):collection==="qa_user_profiles"?profiles.get(id):null;
    return new Response(record?JSON.stringify(wrapped(record)):"{}",{status:record?200:404});
  }
  if(url.includes("qa-dashboard-quick-access")){
    calls.push(JSON.parse(init.body||"{}"));
    return new Response(JSON.stringify({links:[{id:"sample",title:"Sample",url:"https://example.com/",category:"work",icon:"auto",sortOrder:0}]}),{status:200});
  }
  throw new Error("Unexpected request: "+url);
};
async function request(username,sessionId,action){
  let status=200,response={};
  const req={method:"POST",headers:{"sec-fetch-site":"same-origin",origin:"https://qa.example.com",host:"qa.example.com"},
    body:{actorUsername:username,sessionId,action,...(action==="create"?{link:{title:"Example",url:"https://example.com/",category:"other",icon:"auto"}}:{})}};
  const res={setHeader(){},status(value){status=value;return this;},json(value){response=value;return this;}};
  await handler(req,res);
  return {status,response};
}
assert.equal((await request("songpon.qa",adminId,"list")).status,200,"periods in session IDs must be accepted");
assert.equal((await request("songpon.qa",adminId,"create")).status,200,"stored QA admin may manage links");
assert.equal((await request("agent.cc",viewerId,"list")).status,200,"other users can read links");
assert.equal((await request("agent.cc",viewerId,"create")).status,403,"non-admin cannot modify links");
assert.equal((await request("songpon.qa","../invalid","list")).status,401,"path injection blocked");
assert.equal((await request("songpon.qa","songpon.qa-missing-session-id","create")).status,401,"missing session fails closed");
assert.equal(calls.filter(c=>c.action==="create").length,1,"only authorized write forwarded to Supabase");
assert.equal(tokenRequests,2,"rejected primary token must use configured fallback once and cache it");
console.log("PASS QA session token recovery: rejected primary, configured fallback, cached token, session validation preserved");
console.log("PASS Quick Access: real-shaped session IDs, stored admin authorization, non-admin denial, unknown session denial, safe Supabase forwarding");

// Prevent a cached default-link ID from being submitted as if it were a
// server-generated PostgreSQL UUID.
const quickUi = readFileSync(new URL("../src/QuickAccessMenu.tsx",import.meta.url),"utf8");
assert.match(quickUi,/matches\.length === 1 \? matches\[0\]\.id : previous/);
assert.match(quickUi,/editingId\?\.startsWith\("initial-"\)/);
assert.match(quickUi,/ตรวจสอบการเชื่อมต่อใหม่/);
assert.match(quickUi,/if \(ready\) setError\(" "\);|if \(ready\) setError\(" "\)/.source?new RegExp("if \\(ready\\) setError"):/if \(ready\) setError/);
console.log("PASS Quick Access UI: stale initial IDs reconcile against Supabase, session errors remain visible, retry is available");

const uiSource = readFileSync(new URL("../src/QuickAccessMenu.tsx",import.meta.url),"utf8");
const appSource = readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
assert.match(uiSource,/class QuickAccessSessionError extends Error/);
assert.match(uiSource,/sessionErrorCode && <button type="button" onClick={onReauthenticate}>ออกจากระบบและ Login ใหม่/);
assert.match(appSource,/onReauthenticate=\{\(\) => \{/);
for(const file of ["oho-chat.svg","sharepoint.svg","google-sheets.svg"])
  assert.ok(readFileSync(new URL("../public/quick-access/"+file,import.meta.url),"utf8").includes("<svg"),"Bundled brand icon "+file);
console.log("PASS Quick Access recovery: secure re-login CTA and local brand images");

// A legacy session must be replaced only after validating the real password.
// The editor remains present and is not silently allowed to write with an
// unverified Session ID.
const renewalApp=readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
assert.match(renewalApp,/const renewQuickAccessSession = async/);
assert.match(renewalApp,/createStoredUserSession\(verified\)/);
assert.match(renewalApp,/String\(profile.password\) !== typedPassword/);
assert.match(renewalApp,/onRenewSession=\{renewQuickAccessSession\}/);
assert.match(quickUi,/class QuickAccessSessionError extends Error/);
assert.match(quickUi,/const renewCurrentSession = async/);
assert.match(quickUi,/disabled=\{!ready \|\| saving\} onClick=\{\(\) => edit\(link\)\}/);
assert.match(quickUi,/disabled=\{!ready \|\| saving\} onClick=\{\(\) => edit\(\)\}/);
console.log("PASS Quick Access: password-gated session renewal, no phantom edit buttons");

// Regression: a valid existing Admin session with a prior policy label may
// edit. A stale, revoked or expired one must not.
const legacySession = sessions.get(adminId);
legacySession.policyVersion = "qa-session-policy-previous";
assert.equal((await request("songpon.qa",adminId,"create")).status,200,"valid existing Admin session may save");
legacySession.lastActivityAt = new Date(Date.now()-3*60*60*1000).toISOString();
assert.equal((await request("songpon.qa",adminId,"create")).status,401,"stale session must fail");
legacySession.lastActivityAt = nowRecent;
legacySession.status = "revoked";
assert.equal((await request("songpon.qa",adminId,"create")).status,401,"revoked session must fail");
legacySession.status = "active";
legacySession.expiresAt = new Date(Date.now()-1000).toISOString();
assert.equal((await request("songpon.qa",adminId,"create")).status,401,"expired session must fail");
assert.match(quickUi,/mode === "grid" \|\| mode === "group" \|\| ready/,"one status panel shared by grid and group management");
console.log("PASS Quick Access legacy active-session compatibility, denial cases and single status alert");


// Exercise independent recovery authentication using real handler logic and fake providers.
process.env.SPARKS_SUPABASE_AUTH_URL="https://auth.example.invalid";
process.env.SPARKS_SUPABASE_PUBLISHABLE_KEY="test-publishable-key";
const {default: recoveryHandler}=await import("../api/sparks-auth.js");
const beforeRecoveryFetch=globalThis.fetch;
let recoveryIdentity="songpon", quotaStatus=429, authStatus=200;
let directoryReads=0, firestoreProbes=0;
const recoveryJson=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});
globalThis.fetch=async(input,init={})=>{
  const url=String(input);
  if(url.endsWith("/auth/v1/user")) return recoveryJson({id:"mock-user",email:"owner@example.invalid",email_confirmed_at:"2026-12-01"},authStatus);
  if(url.endsWith("/rest/v1/rpc/sparks_verified_identity_v1"))
    return recoveryJson(recoveryIdentity?[{username:recoveryIdentity,display_name:"Test User",role:"Quality Assurance",status:"Active"}]:[]);
  if(url.endsWith("/rest/v1/rpc/sparks_admin_directory_v1")) {
    directoryReads++; return recoveryJson([{username:"agent.demo",display_name:"Agent Demo",role:"Admin Live Chat"}]);
  }
  if(url==="https://oauth2.googleapis.com/token") return recoveryJson({access_token:"mock-token",expires_in:3600});
  if(url.startsWith("https://firestore.googleapis.com/")) {
    firestoreProbes++;return recoveryJson({},quotaStatus);
  }
  throw new Error("Unexpected recovery request");
};
async function recover(cookie=true,site="same-origin",action="qa-owner-recovery"){
  let status=200,result={};
  await recoveryHandler({method:"GET",query:{action},headers:{"sec-fetch-site":site,...(cookie?{cookie:"__Host-qa_sparks_access="+"mock-access-token-".repeat(3)}:{})}},
    {setHeader(){},status(n){status=n;return this;},json(data){result=data;return this;}});
  return {status,result};
}
try {
  assert.equal((await recover(false)).status,401,"no local identity grants access");
  assert.equal((await recover(true,"cross-site")).status,403);
  recoveryIdentity="another.qa";
  assert.equal((await recover()).status,403,"another QA account cannot use owner recovery");
  assert.equal(firestoreProbes,0,"unauthorized callers must not probe Firestore");
  recoveryIdentity="songpon";
  quotaStatus=200;
  assert.deepEqual((await recover()).result,{ok:true,recovery:false});
  assert.equal(directoryReads,0);
  quotaStatus=403;
  assert.equal((await recover()).status,503,"permission errors are not quota recovery");
  quotaStatus=429;
  const granted=await recover();
  assert.equal(granted.status,200);
  assert.equal(granted.result.recovery,true);
  assert.equal(granted.result.actor.username,"songpon");
  assert.equal(granted.result.directory.length,1);
  recoveryIdentity="";
  assert.equal((await recover()).status,403,"unverified or inactive roster cannot reopen recovery");
  assert.equal(directoryReads,1);
  recoveryIdentity="agent.demo";
  quotaStatus=429;
  const personal=await recover(true,"same-origin","qa-personal-recovery");
  assert.equal(personal.status,200);
  assert.equal(personal.result.actor.username,"agent.demo");
  assert.equal(personal.result.recovery,true);
  assert.equal(personal.result.directory,undefined,"personal mode must never receive owner directory");
  assert.equal(directoryReads,1);
  quotaStatus=200;
  const healthyPersonal=(await recover(true,"same-origin","qa-personal-recovery")).result;
  assert.equal(healthyPersonal.recovery,false);
  assert.equal(healthyPersonal.actor.username,"agent.demo");
  quotaStatus=403;
  assert.equal((await recover(true,"same-origin","qa-personal-recovery")).status,503);
  recoveryIdentity="";quotaStatus=429;
  assert.equal((await recover(true,"same-origin","qa-personal-recovery")).status,403);
  assert.equal((await recover(false,"same-origin","qa-personal-recovery")).status,401);
  recoveryIdentity="songpon";
  assert.equal((await recover(true,"same-origin","qa-personal-recovery")).status,403);
}finally{globalThis.fetch=beforeRecoveryFetch;}
const recoveryUi=readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
const mainUi=readFileSync(new URL("../src/main.tsx",import.meta.url),"utf8");
assert.doesNotMatch(mainUi,/QaOwnerRecoveryWorkspace/);
assert.match(recoveryUi,/result\.actor\?\.username !== "songpon"/);
assert.match(recoveryUi,/result\.recovery !== true/);
assert.match(recoveryUi,/draftOnly:true/);
assert.match(recoveryUi,/recoveryOnly=\{offlineQa \|\| individualPermissionQuota\}/);
assert.match(recoveryUi,/if \(sessionValidationPending \|\| offlineQa\) return/);
assert.match(recoveryUi,/qa-global-sidebar-v39/);
assert.match(recoveryUi,/data-login-flow-v4/);
assert.match(recoveryUi,/currentUser\?\.draftOnly && !\["dashboard","create-evaluation","summary","qa-sparks","user-guide"\]\.includes\(tab\)/);
assert.match(recoveryUi,/if \(user\.draftOnly\) return \["createEvaluation"/);
assert.match(recoveryUi,/if \(typedPassword\) await signInSparksWithQaPassword/);
assert.match(recoveryUi,/ownerRecoveryGrantRef\.current = Date\.now\(\)\+recoveryIdentityLeaseMs/);
assert.match(recoveryUi,/const recoveryIdentityLeaseMs = 15 \* 60_000/);
assert.match(recoveryUi,/if\(denied\)\{handleLogout\(\);setLoginError/);
assert.doesNotMatch(recoveryUi,/window\.location\.replace\("\/\?qa-recovery/);
const readStoredUserBody=recoveryUi.slice(recoveryUi.indexOf("function readStoredUser("),recoveryUi.indexOf("function readPasswordOverrides("));
assert.doesNotMatch(readStoredUserBody,/draftOnly/,"untrusted browser storage cannot grant recovery");
const recoveryDashboard=readFileSync(new URL("../src/DashboardMockup.tsx",import.meta.url),"utf8");
assert.match(recoveryDashboard,/if \(recoveryOnly\) \{/);
assert.match(recoveryDashboard,/const recovered = ownRecoveryResult\(cached \|\|/);
assert.match(recoveryDashboard,/targetUsername \|\| ""\)\.trim\(\)\.toLowerCase\(\) === username/);
assert.match(recoveryDashboard,/noCaseEvaluations:result\.noCaseEvaluations\.filter\(owns\)/);
assert.match(recoveryUi,/if \(user\.personalRecovery\) return key === "viewQaSparks"/);
assert.match(recoveryUi,/draftOnly:true,personalRecovery:true/);
assert.match(recoveryUi,/clearCurrentUserStorage\(\);clearRecoveryRestoreHint\(\)/);
assert.match(recoveryUi,/currentUser\?\.personalRecovery && !\["dashboard","qa-sparks","user-guide"\]/);
const recoveryEvaluation=readFileSync(new URL("../src/CreateEvaluationMockup.tsx",import.meta.url),"utf8");
assert.match(recoveryEvaluation,/async function submitEvaluation\(\) \{\s*if \(draftOnly\)/);
assert.match(recoveryEvaluation,/async function confirmSubmitEvaluation\(\) \{\s*if \(draftOnly\)/);
assert.match(recoveryEvaluation,/await persistDrafts\(nextDrafts\)/);
console.log("PASS verified owner recovery: real quota only, no non-owner access, preserved Dashboard cache and local Draft actions, no live Submit");


// Execute the actual early login branch, before any Firebase profile/session
// calls. Known quota must pass the typed password to the independent provider
// exactly once and must not loop back through Firebase on auth failure.
const loginStart=recoveryUi.indexOf("const handleLoginAsync = async () => {");
const loginEnd=recoveryUi.indexOf("// Direct Firebase profile login first.",loginStart);
assert.ok(loginStart>=0&&loginEnd>loginStart);
const earlyLoginBody=recoveryUi.slice(loginStart+"const handleLoginAsync = async () => {".length,loginEnd);
const earlyLogin=new Function("username","password","recoveryAutoAttemptRef","ownerQuotaLoginRef","firestoreReadWaitMs","enterOwnerRecovery","ownerRecoveryFailureRef","setLoginError","return (async()=>{"+earlyLoginBody+"return 'firebase';})();");
async function exerciseQuotaLogin({user="Songpon",known=true,backoff=0,success=false,healthy=false}={}){
  const flag={current:known},failure={current:""},attempts=[],errors=[];
  const attemptGeneration={current:0};
  const outcome=await earlyLogin(user,"test-only-password",attemptGeneration,flag,()=>backoff,async(u,p)=>{
    attempts.push([u,p]);if(healthy)flag.current=false;else if(!success)failure.current="mock verification error";return success;
  },failure,e=>errors.push(e));
  assert.equal(attemptGeneration.current,1,"manual login invalidates an earlier automatic recovery");
  return {outcome,attempts,errors};
}
assert.deepEqual(await exerciseQuotaLogin({success:true}),{outcome:undefined,attempts:[["songpon","test-only-password"]],errors:[]});
assert.deepEqual(await exerciseQuotaLogin(),{outcome:undefined,attempts:[["songpon","test-only-password"]],errors:["mock verification error"]});
assert.deepEqual(await exerciseQuotaLogin({healthy:true}),{outcome:"firebase",attempts:[["songpon","test-only-password"]],errors:[]});
assert.deepEqual(await exerciseQuotaLogin({known:false,backoff:100,success:true}),{outcome:undefined,attempts:[["songpon","test-only-password"]],errors:[]});
assert.deepEqual(await exerciseQuotaLogin({user:"other.qa"}),{outcome:"firebase",attempts:[],errors:[]});
assert.deepEqual(await exerciseQuotaLogin({known:false}),{outcome:"firebase",attempts:[],errors:[]});
console.log("PASS quota password login: direct independent verification, explicit error, healthy Firebase fallback, other roles unchanged");

assert.match(recoveryUi,/const visibleItems = group\.items;/);
assert.doesNotMatch(recoveryUi,/offlineQa \? group\.items\.map/);
assert.match(recoveryUi,/verifiedSparksActor=\{offlineQa \? recoverySparksActor : null\}/);
assert.match(recoveryUi,/repository=\{offlineQa \? bundledGuideRepository : undefined\}/);
assert.match(recoveryUi,/const permission=await fetchIndividualPermissions\(stored\)/);
assert.match(recoveryUi,/const validation=await validateStoredUserSession\(stored\.sessionId,stored\.username\)/);
assert.match(recoveryUi,/if\(!validation\.valid\)throw Error/);
assert.match(recoveryUi,/freshAccessRequiredRef\.current=true/);
console.log("PASS quota availability is distinct from role denial; independent Sparks and local manual; current session verification required before restoring permissions");

const recoveryCheckStart=recoveryUi.indexOf("let alive=true, checking=false, lastCheckAt=0;");
const recoveryCheckEnd=recoveryUi.indexOf("const resumeCentralWorkspace",recoveryCheckStart);
assert.ok(recoveryCheckStart>=0&&recoveryCheckEnd>recoveryCheckStart);
const recoveryCheck=recoveryUi.slice(recoveryCheckStart,recoveryCheckEnd);
assert.match(recoveryCheck,/if\(denied\)\{handleLogout\(\)/);
assert.match(recoveryCheck,/beginQuotaReauthentication\(name\)/);
assert.match(recoveryCheck,/const isCurrent=\(\)=>recoveryAutoAttemptRef\.current===request/);
assert.match(recoveryCheck,/window\.addEventListener\("focus",onReturn\)/);
assert.match(recoveryCheck,/window\.addEventListener\("qa-dashboard:quota-recovery-check",onReturn\)/);
assert.match(recoveryCheck,/if\(result\.recovery===false\)\{noteFirestoreDisplayReadSuccess\(\);setRecoveryCentralReady\(true\)/);
assert.match(recoveryCheck,/document\.addEventListener\("visibilitychange",onReturn\)/);
assert.doesNotMatch(recoveryCheck,/Date\.now\(\)>=ownerRecoveryGrantRef\.current\)handleLogout/);
assert.match(recoveryUi,/\(legacyRecovery \|\| recoveryRestoreHintIsRecent\(\)\) && recoveryRestoreHintIsRecent\(\) && await enterOwnerRecovery\("songpon",undefined,\(\)=>!cancelled\)/);
assert.match(recoveryUi,/Date\.now\(\)-last<INACTIVITY_LIMIT_MS/);
assert.match(recoveryUi,/const clearLocalSession = \(message = ""\) => \{\s*clearRecoveryRestoreHint\(\)/);
assert.doesNotMatch(recoveryUi,/กำลังตรวจสอบ Session สำรอง|if \(offlineQa && recoveryVerificationPaused\)/);
console.log("PASS recovery session: no destructive logout on transient expiry, foreground verification, independently verified reload hint and normal inactivity policy");

// Evidence services are independent of Firestore; central submission stays blocked.
const quotaEvidencePaste = recoveryEvaluation.slice(recoveryEvaluation.indexOf("async function pasteAssessmentImage("), recoveryEvaluation.indexOf("async function submitEvaluation("));
assert.match(quotaEvidencePaste,/if \(!draftOnly\) \{/);
assert.match(quotaEvidencePaste,/await uploadAppealImage\(/);
assert.doesNotMatch(quotaEvidencePaste,/if \(draftOnly\) throw/);
const quotaEvidencePdf = recoveryEvaluation.slice(recoveryEvaluation.indexOf("async function createAndUploadEvidencePdfV2("), recoveryEvaluation.indexOf("async function moveEvidenceSourceFile("));
assert.match(quotaEvidencePdf,/await uploadEvidenceFileToDrive\(/);
assert.doesNotMatch(quotaEvidencePdf,/if \(draftOnly\)/);
assert.match(recoveryEvaluation,/if \(draftOnly\) throw new Error\("Firestore unavailable: use existing independent Drive fallback"\)/);
console.log("PASS independent evidence upload remains available in verified quota Draft workspace");

const {qaSessionPredatesReset,QA_SESSION_RESET_BEFORE_MS}=await import("../src/lib/qaSessionReset.mjs");
assert.equal(qaSessionPredatesReset(new Date(QA_SESSION_RESET_BEFORE_MS).toISOString()),true);
assert.equal(qaSessionPredatesReset(new Date(QA_SESSION_RESET_BEFORE_MS+1000).toISOString()),false);
assert.equal(qaSessionPredatesReset(""),true);
console.log("PASS personal recovery authentication, stable-username scope and owner-requested one-time QA session reset");

const heartbeatStart=recoveryCheck.indexOf('fetch("/api/sparks-auth",{');
const renewalStart=recoveryCheck.indexOf("ownerRecoveryGrantRef.current=Date.now()+recoveryIdentityLeaseMs",heartbeatStart);
const quotaProbeStart=recoveryCheck.indexOf("await (currentUser?.personalRecovery ? verifyPersonalRecovery() : verifyOwnerRecovery())",renewalStart);
assert.ok(heartbeatStart>=0&&renewalStart>heartbeatStart&&quotaProbeStart>renewalStart,"verified identity must renew before Firestore quota probe");
assert.match(recoveryCheck,/if\(Date\.now\(\)-lastQuotaProbeAt<5\*60_000\)return/);
assert.match(recoveryUi,/if \(verifiedOwnerRecovery\) return "";/);
assert.match(recoveryUi,/const navigationAllowed = \(item:SidebarNavItem\) => item.allowed \|\| \(verifiedOwnerRecovery/);
assert.match(recoveryUi,/verifiedOwnerRecovery && activeTab === "appeal-requests"/);
assert.match(recoveryUi,/recoveryReadOnly allowReview=\{false\}/);
assert.match(recoveryUi,/verifiedOwnerRecovery && activeTab === "report-center"/);
assert.match(recoveryUi,/analyticsContent=\{analyticsAllowed \? \(\s*<SummaryMockup/);
assert.doesNotMatch(recoveryUi,/!verifiedOwnerRecovery \? <SummaryMockup/);
assert.match(recoveryUi,/data-qa-recovery-workspace=\{activeTab\}/);
assert.match(recoveryUi,/activeTab === "user-roles" && \(\(verifiedOwnerRecovery && userAdminSection==="maintenance"\) \|\| \(backupMaintenanceIncident/);
const systemSetup=readFileSync(new URL("../src/UserRoleAdminMockup.tsx",import.meta.url),"utf8");
const maintenancePanel=systemSetup.slice(systemSetup.indexOf("export function MaintenancePanel("),systemSetup.indexOf("function MaintenanceHelp("));
assert.match(maintenancePanel,/recoveryReadOnly \? \[Promise\.resolve\(readCachedMaintenanceControlState\(\)\)/);
for(const action of ["commitMaintenance","cancelMaintenanceSchedule","turnOffMaintenance"]){
  const index=maintenancePanel.indexOf("const "+action+" = async () => {");
  assert.ok(index>=0);
  assert.match(maintenancePanel.slice(index,index+170),/if \(recoveryReadOnly && !usingBackup\) return/);
}
assert.match(maintenancePanel,/readOnly=\{recoveryReadOnly&&!usingBackup\}/);
console.log("PASS recovery identity independent of quota and original owner System Setup without unverified maintenance writes");


// All-role recovery must return through the original central permissions pipeline.
const centralResumeStart=recoveryUi.indexOf("const resumeCentralWorkspace = async");
const centralResumeEnd=recoveryUi.indexOf("const handleLogin =",centralResumeStart);
const centralResume=recoveryUi.slice(centralResumeStart,centralResumeEnd);
assert.match(centralResume,/if \(!manual && \(activeTab === "create-evaluation" \|\| openWorkspaceTabs\.includes\("create-evaluation"\)\)\) return/);
assert.match(centralResume,/if\(!stillCurrent\(\)\)return/);
assert.match(centralResume,/if\(!validation\.valid\)throw Error/);
assert.match(centralResume,/freshAccessRequiredRef\.current=true/);
assert.match(centralResume,/saveCurrentUserStorage\(restored\)/);
assert.match(centralResume,/setCurrentUser\(restored\)/);
assert.match(centralResume,/void resumeCentralWorkspace\(\)/);
assert.doesNotMatch(centralResume.slice(0,centralResume.indexOf("const beginQuotaReauthentication")),/setRolePermissions\(|createStoredUserSession\(/);
const quotaReauth=centralResume.slice(centralResume.indexOf("const beginQuotaReauthentication"));
assert.match(quotaReauth,/setLoginStep\("password"\)/);
assert.match(quotaReauth,/ownerQuotaLoginRef\.current=true/);
assert.doesNotMatch(quotaReauth,/clearCurrentUserStorage\(|revokeAllStoredUserSessions\(|clearLocalSession\(|handleLogout\(/);
assert.match(recoveryUi,/onReauthenticate=\{\(\) => beginQuotaReauthentication\(currentUser\?\.username\)\}/);
console.log("PASS all-role automatic central resume, valid existing session required, preserve evaluation workspace, non-destructive password reauthentication");


// Emergency maintenance is independent of Firestore, but never a bypass of owner identity.
const emergencyApi=readFileSync(new URL("../api/sparks-auth.js",import.meta.url),"utf8");
assert.match(emergencyApi,/body\.action==="qa-emergency-maintenance"/);
assert.match(emergencyApi,/actor\.username!=="songpon"\|\|actor\.role!=="Quality Assurance"\|\|actor\.status!=="Active"/);
assert.match(emergencyApi,/const jwt\s*=\s*getVerifiedSparksAccessToken\(\);\s*const previous\s*=\s*await emergencyMaintenanceRpc\(jwt\);/);
assert.match(emergencyApi,/const updated\s*=\s*await emergencyMaintenanceRpc\(jwt,\{/);
assert.match(emergencyApi,/control_state:next/);
assert.match(emergencyApi,/Date\.parse\(previous\.updated_at\)!==Date\.parse\(body\.expected\)/);
assert.match(recoveryUi,/maintenanceBlocked = Boolean\(currentUser\) && \(emergencyActive/);
assert.doesNotMatch(recoveryUi,/Start Emergency Maintenance \(24h\)|Emergency Maintenance · Supabase/);
assert.match(recoveryUi,/backupControl=\{emergencyMaintenance\} onBackupSave=\{changeEmergencyMaintenance\}/);
for(const operation of ["save","restore","cancel"])assert.ok(maintenancePanel.includes('onBackupSave!("'+operation+'"'));
assert.match(recoveryDashboard,/readPersonalDashboardRecovery<CaseItem,StoredEvaluation>/);
assert.match(recoveryDashboard,/readCachedEvaluationsForDisplay\(\)\.filter\(record=>Boolean\(ownUsername\)&&String\(record\.targetUsername/);
console.log("PASS emergency owner controls and stable-username cache fallback");

// Regression: refresh prefers a real central session and a paused recovery always offers a non-destructive sign-in.
assert.match(recoveryUi,/const hasCentralCandidate = Boolean\(storedUser\?\.sessionId && storedUser\.sessionPolicyVersion === SESSION_POLICY_VERSION\)/);
assert.match(recoveryUi,/if \(!hasCentralCandidate && personalCandidate && await enterPersonalRecovery\(personalCandidate,undefined,\(\)=>!cancelled\)\)/);
assert.match(recoveryCheck,/signal:AbortSignal\.timeout\(55_000\)/);
assert.match(recoveryCheck,/enterOwnerRecovery\(name,undefined,isCurrent\)/);
assert.match(recoveryCheck,/enterPersonalRecovery\(name,undefined,isCurrent\)/);
assert.doesNotMatch(recoveryUi,/กำลังตรวจสอบ Session สำรอง/);
assert.match(recoveryUi,/if \(!currentUser\) \{\s*return \(\s*<>\s*<ForgotPasswordModal/);
assert.match(recoveryUi,/\+\+recoveryAutoAttemptRef\.current;\s*setPassword\(value\)/);
assert.match(recoveryUi,/if \(!isCurrent\(\)\) return false/);
console.log("PASS no recovery interstitial; expired verification uses original login and one guarded server-cookie recovery; manual input cancels stale recovery");

// Exercise real state transitions without writing any production data.
const {nextMaintenanceBackupState}=await import("../api/sparks-auth.js");
const instant=Date.parse("2026-12-10T06:00:00Z");
const inactive={enabled:false,message:"",updated_at:new Date(instant-1000).toISOString(),ends_at:null,control_state:null};
const form={title:"Maintenance",message:"Work in progress",reasonId:"qa-data-update",reasonName:"QA update",severity:"important",status:"scheduled",scheduledStartAt:new Date(instant+60000).toISOString(),scheduledEndAt:new Date(instant+120000).toISOString(),autoOpenEnabled:true};
const scheduledBackup=nextMaintenanceBackupState(inactive,"save",form,instant);
assert.equal(scheduledBackup.status,"scheduled");
assert.equal(scheduledBackup.enabled,false);
const scheduledRow={...inactive,control_state:scheduledBackup};
assert.equal(nextMaintenanceBackupState(scheduledRow,"cancel",scheduledBackup,instant+1000).status,"open");
assert.throws(()=>nextMaintenanceBackupState(scheduledRow,"cancel",scheduledBackup,instant+65000),/already started/);
assert.throws(()=>nextMaintenanceBackupState(scheduledRow,"restore",scheduledBackup,instant),/no longer active/);
assert.equal(nextMaintenanceBackupState(scheduledRow,"restore",scheduledBackup,instant+65000).status,"completed");
assert.throws(()=>nextMaintenanceBackupState(scheduledRow,"save",form,instant),/already active or scheduled/);
assert.throws(()=>nextMaintenanceBackupState(inactive,"save",{...form,scheduledEndAt:form.scheduledStartAt},instant),/Invalid restore time/);
const manual=nextMaintenanceBackupState(inactive,"save",{...form,status:"active",autoOpenEnabled:false},instant);
assert.equal(manual.enabled,true);assert.equal(manual.scheduledEndAt,"");
assert.equal(nextMaintenanceBackupState({...inactive,control_state:manual},"restore",manual,instant+1000).enabled,false);
console.log("PASS original maintenance start, schedule, cancel, restore, duration and revision checks; no duplicate UI");

// Execute the actual lease-expiry callback, including automatic server-cookie recovery.
const expiryStart=recoveryCheck.indexOf("const checkExpiry=()=>{");
const expiryEnd=recoveryCheck.indexOf("const onReturn=",expiryStart);
const expiryBody=recoveryCheck.slice(expiryStart,expiryEnd);
const runExpiry=new Function("alive","offlineQaRef","document","ownerRecoveryGrantRef","currentUser","beginQuotaReauthentication","recoveryAutoAttemptRef","enterOwnerRecovery","enterPersonalRecovery","setLoginError",expiryBody+"return checkExpiry();");
async function exerciseExpiry({expired=true,success=true,manual=false,username="songpon"}={}){
  const offline={current:true},generation={current:0},events=[];
  const recover=async(name,password,isCurrent)=>{events.push("verify:"+name);assert.equal(password,undefined);if(manual)generation.current++;await Promise.resolve();return isCurrent()&&success;};
  const reauth=name=>{events.push("login:"+name);offline.current=false;generation.current++;};
  runExpiry(true,offline,{visibilityState:"visible"},{current:Date.now()+(expired?-1000:100000)},{username},reauth,generation,recover,recover,message=>events.push("error:"+message));
  await Promise.resolve();await Promise.resolve();await Promise.resolve();return events;
}
assert.deepEqual(await exerciseExpiry({expired:false}),[]);
assert.deepEqual(await exerciseExpiry(),["login:songpon","verify:songpon"]);
assert.deepEqual(await exerciseExpiry({success:false,username:"agent.demo"}),["login:agent.demo","verify:agent.demo","error:กรุณายืนยันด้วยรหัสผ่าน QA เดิม"]);
assert.deepEqual(await exerciseExpiry({manual:true}),["login:songpon","verify:songpon"]);
console.log("PASS executed expiry flow: valid lease untouched, expired cookie verified once, unsuccessful retry uses normal login, stale retry cancelled");

// Read-only Dashboard projection must preserve known locks and never replace the live state for normal views.
assert.match(recoveryDashboard,/const readOnlyRecovery = recoveryOnly \|\| readOnlyRecoveryState/);
assert.match(recoveryDashboard,/\{ \.\.\.liveEvaluationActivity, ready: true, error: false \}/);
assert.match(recoveryDashboard,/const displayActivity = props\.readOnly \? \{ \.\.\.activity, ready: true, error: false \} : activity/);
assert.match(recoveryDashboard,/if \(!currentUser\?\.draftOnly && sourceCases\.length\)/);
assert.match(recoveryUi,/if \(individual\.quota && actor && [^\n]+\) \{\s*beginQuotaReauthentication\(actor\.username\)/);
console.log("PASS verified Role quota Dashboard keeps mounted cache and existing scope; unknown activity does not hide read-only scores");

const recoveryAppealUi=readFileSync(new URL("../src/AppealRequestsMockup.tsx",import.meta.url),"utf8");
assert.match(recoveryAppealUi,/const allowReview = !recoveryReadOnly && reviewPermission/);
assert.match(recoveryAppealUi,/const canDiscuss = !recoveryReadOnly/);
assert.match(recoveryAppealUi,/fetchAppealReviewDisplay\(eventTypes,currentUser,false,true\)/);
console.log("PASS Owner recovery navigation across tabs; cached Appeal Review and report actions remain read-only");
