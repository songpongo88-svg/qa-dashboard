import { namedRecordingCalls } from "../src/audioRecordingNames.js";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { buildCaseAudioManifest, getQaAudioManifest, validateSelections } from "../server/qaAudioDownload.js";
import handler from "../server/quickAccessHandler.js";

const selection={evaluationId:"fixture",caseId:"AA339912",callIds:["c1","c2","r1"]};
const row={case_id:"AA339912",audit_date:"2026-11-13",agent_name:"Sompartana Narkpan",inquiry:"ร้านค้าเข้าสู่ระบบไม่ได้\nMerchant Login Issue",call_logs:[
  {id:"c1",contactType:"Customer",recordingName:"one.wav",recordingUrl:"/api/google-drive-download?id=voice_1&inline=1"},
  {id:"manual",contactType:"Customer"},
  {id:"c2",contactType:"Customer",recordingName:"two.mp3",recordingUrl:"/api/google-drive-download?id=voice_2"},
  {id:"r1",contactType:"Rider",recordingName:"three.m4a",recordingUrl:"https://firebasestorage.googleapis.com/v0/b/fixture/o/three?alt=media&token=fixture"}
]};
const files=buildCaseAudioManifest(row,selection);
assert.deepEqual(files.map(x=>x.filename),[
  "AA339912_2026-11-13_ร้านค้าเข้าสู่ระบบไม่ได้_Sompartana-Narkpan_Customer_01.wav",
  "AA339912_2026-11-13_ร้านค้าเข้าสู่ระบบไม่ได้_Sompartana-Narkpan_Customer_02.mp3",
  "AA339912_2026-11-13_ร้านค้าเข้าสู่ระบบไม่ได้_Sompartana-Narkpan_Rider_01.m4a"]);
const visibleNames=namedRecordingCalls({...row,caseId:selection.caseId},row.call_logs || row.callLogs);
for(const f of files) assert.equal(visibleNames.find(c=>c.id===f.callId)?.recordingName,f.filename,"legacy display and Download Audio agree");

assert.equal(buildCaseAudioManifest(row,{...selection,callIds:["c2"]})[0].filename,files[1].filename);
assert.equal(files[0].folder,"2026-11/Sompartana-Narkpan/AA339912_ร้านค้าเข้าสู่ระบบไม่ได้");
assert.equal(files[0].url,"/api/google-drive-download?id=voice_1&inline=1");
assert.throws(()=>validateSelections([{...selection,evaluationId:"../secret"}]));
assert.throws(()=>buildCaseAudioManifest({...row,deleted_at:"today"},selection));
assert.throws(()=>buildCaseAudioManifest({...row,call_logs:[{id:"c1",recordingUrl:"https://untrusted.example/audio.mp3"}]},{...selection,callIds:["c1"]}));
assert.throws(()=>buildCaseAudioManifest(row,{...selection,caseId:"wrong"}));
assert.throws(()=>buildCaseAudioManifest(row,{...selection,callIds:["missing"]}));
assert.equal(buildCaseAudioManifest({...row,call_logs:[...row.call_logs,{...row.call_logs[0],id:"dup"}]},{...selection,callIds:[...selection.callIds,"dup"]}).length,3);
await assert.rejects(getQaAudioManifest({actor:{role:"Senior",audioDownload:true},selections:[selection],readEvaluation:()=>assert.fail("no unauthorized reads"),writeLog:()=>assert.fail("no unauthorized log")}),{status:403});
console.log("PASS filenames, stable sequence, original formats, deduplication, source allowlist and denied roles");

const key=generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}}).privateKey;
process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:"audio-test@example.invalid",private_key:key,project_id:"qa-dashboard-b0b5d"});
const username="audio.qa",sessionId=username+"-12345678-1234-4123-8123-123456789abc";
const now=Date.now(),past=new Date(now-60000).toISOString(),future=new Date(now+60*60000).toISOString();
const session={username,role:"Quality Assurance",status:"active",policyVersion:"qa-session-policy-2026-07-15-v1",createdAt:past,lastActivityAt:past,expiresAt:future};
const profile={username,role:"Quality Assurance",status:"Active",displayName:"QA Fixture"};
let control=null,sourceReads=0,logWrites=0,lastLog,failLog=false,roleSettings=null,permissionUnavailable=false,individualSettings=null,individualUnavailable=false;
const wrap=v=>Array.isArray(v)?{arrayValue:{values:v.map(wrap)}}:v&&typeof v==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,wrap(x)]))}}:typeof v==="number"?{integerValue:String(v)}:typeof v==="boolean"?{booleanValue:v}:{stringValue:String(v)};
const doc=v=>({fields:wrap(v).mapValue.fields});
const savedFetch=globalThis.fetch;
globalThis.fetch=async(input,init={})=>{
  const url=String(input);
  if(url==="https://oauth2.googleapis.com/token")return new Response(JSON.stringify({access_token:"fixture",expires_in:3600}));
  const path=decodeURIComponent(url.split("/documents/")[1]||"");
  if(path==="qa_role_permissions/Quality Assurance"){return new Response(JSON.stringify(roleSettings?doc(roleSettings):{}),{status:permissionUnavailable?429:roleSettings?200:404});}
  if(path==="qa_user_permission_overrides/"+username){return new Response(JSON.stringify(individualSettings?{...doc(individualSettings),updateTime:"2026-12-03T09:00:00Z"}:{}),{status:individualUnavailable?429:individualSettings?200:404});}
  if(path==="qa_access_logs"){logWrites++;lastLog=JSON.parse(init.body);return new Response("{}",{status:failLog?429:200});}
  if(path==="qa_evaluations/fixture"){sourceReads++;return new Response(JSON.stringify(doc(row)));}
  const data=path==="qa_user_sessions/"+sessionId?session:path==="qa_user_profiles/"+username?profile:path==="qa_user_session_controls/"+username?control:null;
  return new Response(JSON.stringify(data?doc(data):{}),{status:data?200:404});
};
async function request(extra={},headers={}){
  let status=200,data;
  await handler({method:"POST",headers:{"sec-fetch-site":"same-origin",origin:"https://qa.example.com",host:"qa.example.com",...headers},body:{action:"qa-audio-download",actorUsername:username,sessionId,selections:[selection],...extra}},
    {setHeader(){},status(v){status=v;return this},json(v){data=v;return this}});
  return {status,data};
}
try{
  const ok=await request();
  assert.equal(ok.status,200);assert.equal(ok.data.files.length,3);assert.equal(sourceReads,1);assert.equal(logWrites,1);
  assert.equal(lastLog.fields.event_type.stringValue,"qa_audio_download_authorized");
  assert.equal(lastLog.fields.details.mapValue.fields.fileCount.integerValue,"3");
  assert.ok(!JSON.stringify(lastLog).includes("voice_1"));
  for(const role of ["Senior","Agent","Team Lead","Admin Live Chat"]){
    profile.role=role;assert.equal((await request({role:"QA"})).status,403);
  }
  profile.role="Quality Assurance";session.role="Agent";assert.equal((await request()).status,403);session.role="Quality Assurance";
  profile.status="Suspended";assert.equal((await request()).status,403);profile.status="Active";
  session.status="revoked";assert.equal((await request()).status,401);session.status="active";
  control={revokedBefore:new Date(now).toISOString()};assert.equal((await request()).status,401);control=null;
  assert.equal((await request({},{"sec-fetch-site":"cross-site"})).status,403);
  assert.equal((await request({sessionId:"wrong"})).status,401);
  assert.equal(sourceReads,1);assert.equal(logWrites,1);
  roleSettings={permissions:{downloadCaseAudio:false}};
  assert.equal((await request({downloadCaseAudio:true})).status,403,"saved role setting disables audio even with a claimed client grant");
  assert.equal(sourceReads,1);assert.equal(logWrites,1);
  permissionUnavailable=true;
  assert.equal((await request()).status,503,"permission source outage must fail closed");
  permissionUnavailable=false;roleSettings={permissions:{downloadCaseAudio:true}};
  assert.equal((await request()).status,200,"saved role setting re-enables QA audio");
  assert.equal(sourceReads,2);assert.equal(logWrites,2);
  individualSettings={username,role:"Quality Assurance",permissions:{downloadCaseAudio:false}};
  assert.equal((await request()).status,403,"individual Deny takes precedence over QA role Allow");
  roleSettings={permissions:{downloadCaseAudio:false}};
  individualSettings.permissions.downloadCaseAudio=true;
  assert.equal((await request()).status,200,"individual Allow restores audio for an eligible QA account");
  profile.role="Senior";session.role="Senior";assert.equal((await request()).status,403,"user override never changes QA-only eligibility");profile.role="Quality Assurance";session.role="Quality Assurance";
  individualUnavailable=true;assert.equal((await request()).status,503,"individual permission outage fails closed");
  individualUnavailable=false;individualSettings=null;roleSettings={permissions:{downloadCaseAudio:true}};
  failLog=true;assert.equal((await request()).status,503);
  console.log("PASS actual handler: QA-only, revoked/suspended sessions denied, cross-origin rejected, server log and fail-closed quota");
}finally{globalThis.fetch=savedFetch;}
