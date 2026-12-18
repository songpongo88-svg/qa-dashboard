import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { getCompleteSparksProfiles,runSparksProfileReconciliation } from "../server/sparksProfileReconcile.js";
import cron from "../api/cron/sparks-profile-reconcile.js";
import { validateRoster } from "../supabase/functions/qa-sparks-profile-reconcile/rosterValidation.mjs";
const previous=globalThis.fetch;
const envNames=["SPARKS_PROFILE_SYNC_ENABLED","SPARKS_SUPABASE_BRIDGE_TOKEN",
  "SPARKS_SUPABASE_BRIDGE_URL","FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON","CRON_SECRET"];
const originals=Object.fromEntries(envNames.map(key=>[key,process.env[key]]));
const privateKey=generateKeyPairSync("rsa",{modulusLength:2048,
  publicKeyEncoding:{type:"spki",format:"pem"},
  privateKeyEncoding:{type:"pkcs8",format:"pem"}}).privateKey;
const account=JSON.stringify({client_email:"qa-profile-test@example.test",private_key:privateKey,project_id:"qa-dashboard-b0b5d"});
const p="projects/qa-dashboard-b0b5d/databases/(default)/documents/qa_user_profiles/";
const doc=(n, status="Active")=>({name:p+"User"+n,updateTime:"2026-11-10T08:00:00Z",fields:{
  username:{stringValue:"User"+n},
  displayName:{stringValue:"Agent "+n},
  email:{stringValue:"test"+n+"@example.test"},
  role:{stringValue:"Admin Live Chat"},
  status:{stringValue:status},
  suspendEffectiveDate:{stringValue:status==="Suspended"?"2026-11-09":""},
  suspendEndDate:{stringValue:""},
  suspendAutoReactivate:{booleanValue:false},
  password:{stringValue:"DO_NOT_EXPORT"},
}});
const res=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{"content-type":"application/json"}});
const all=Array.from({length:30},(_,i)=>doc(i,i===15?"Suspended":"Active"));
async function testPreferenceDocuments(){
  const identityFields=["username","displayName","email","role","status",
    "suspendEffectiveDate","suspendEndDate","suspendAutoReactivate"];
  const markers=["specialThemeUsageUpdatedAt","themeUpdatedAtServer",
    "characterCollectionUpdatedAt","lineDrawingCollectionUpdatedAt"];
  const employees=Array.from({length:33},(_,i)=>doc(i));
  const stamp=employees[0].updateTime;
  const preference=(i,fields={[markers[i%markers.length]]:{timestampValue:stamp}})=>({
    name:p+"user"+i,updateTime:stamp,fields,
  });
  const read=documents=>getCompleteSparksProfiles({serviceAccount:account,fetcher:async url=>{
    if(String(url)==="https://oauth2.googleapis.com/token")return res({access_token:"test-only"});
    assert.ok(String(url).startsWith("https://firestore.googleapis.com/v1/"));
    const mask=new URL(url).searchParams.getAll("mask.fieldPaths");
    for(const key of [...identityFields,...markers])assert.ok(mask.includes(key));
    assert.ok(!mask.some(key=>["password","token","specialThemeUsageSources","specialThemeQuest2026"].includes(key)));
    return res({documents});
  }});

  // 33 real employees and 9 separate theme documents with case-colliding paths.
  const preferences=Array.from({length:9},(_,i)=>preference(i));
  const source=await read([...employees,...preferences]);
  assert.equal(source.length,42);
  const paths=preferences.map(d=>d.name.slice(d.name.indexOf("qa_user_profiles/")));
  for(const path of paths){
    const row=source.find(x=>x.document_path===path);
    assert.equal(row.metadataOnly,true);
    assert.equal(row.profile.role,"Unverified");
    assert.equal(row.original_firestore_update_time,stamp);
  }
  const result=validateRoster(source);
  assert.equal(result.profiles.length,42);
  assert.deepEqual(new Set(result.blockedPaths),new Set(paths));
  for(const {document_path,profile} of result.profiles){
    if(paths.includes(document_path)){
      assert.equal(profile.username,null);
      assert.equal(profile.metadataOnly,true);
      assert.equal(profile.sourceUsername,document_path.split("/")[1]);
      assert.equal(profile.email,"");
      assert.equal(profile.role,"Unverified");
      assert.equal(profile.status,"Suspended");
      assert.equal(profile.suspendAutoReactivate,false);
    }else{
      assert.equal(profile.status,"Active");
      assert.equal(profile.role,"Admin Live Chat");
      assert.equal(profile.username,document_path.split("/")[1]);
    }
  }

  // A preference marker never overrides a real or malformed identity field.
  const ambiguous=identityFields.map((field,i)=>preference(i,{
    ...preferences[i].fields,[field]:employees[i].fields[field],
  }));
  ambiguous.push(preference(8,{}),preference(9,{themeUpdatedAtServer:{timestampValue:"invalid"}}),
    preference(10,{themeUpdatedAtServer:{stringValue:stamp}}));
  const missingName=preference(50,{...preferences[0].fields,role:{stringValue:"Agent"},
    status:{stringValue:"Active"},suspendAutoReactivate:{booleanValue:true}});
  const mixed=await read([...employees,...ambiguous,missingName]);
  assert.ok(mixed.every(row=>!row.metadataOnly));
  const blocked=validateRoster(mixed);
  assert.deepEqual(new Set(blocked.blockedPaths),new Set(["qa_user_profiles/user50",
    ...ambiguous.flatMap((_,i)=>["qa_user_profiles/User"+i,"qa_user_profiles/user"+i])]));
  const incomplete=blocked.profiles.find(row=>row.document_path==="qa_user_profiles/user50").profile;
  assert.equal(incomplete.role,"Unverified");
  assert.equal(incomplete.status,"Suspended");
  assert.equal(incomplete.suspendAutoReactivate,false);

  const identities=source.filter(x=>!x.metadataOnly),extras=source.filter(x=>x.metadataOnly);
  assert.throws(()=>validateRoster([...source,{...extras[0],document_path:"qa_user_profiles/forged",
    profile:identities[0].profile}]),"cannot label a populated profile as preference-only");
  assert.throws(()=>validateRoster([...source,extras[0]]),/invalid source path/);
  await assert.rejects(read([...employees,...preferences,preferences[0]]),e=>e.code==="DUPLICATE_FIREBASE_PROFILE");
  assert.throws(()=>validateRoster([...identities.slice(0,24),...extras]),/count/i);
  await assert.rejects(read([...employees.slice(0,24),...preferences]),e=>e.code==="FIREBASE_SOURCE_INCOMPLETE");
  assert.equal(validateRoster(await read([...employees.slice(0,25),...preferences])).profiles.length,34);
  console.log("PASS Sparks preference documents: 33 identities + 9 blocked, ambiguous and forged markers, identity count and path guards");
}

let firestoreCalls=0,posted=0,seenPost=null,mode="normal";
const reports=[];
globalThis.fetch=async(url,options={})=>{
  if(String(url)==="https://oauth2.googleapis.com/token")return res({access_token:"fake-only-test-token"});
  if(String(url).startsWith("https://firestore.googleapis.com/v1/")){
    firestoreCalls++;
    assert.ok(String(url).includes("/qa_user_profiles"),"must only read employee profiles");
    assert.ok(!String(url).includes("qa_evaluations"),"must not read QA scores");
    if(mode==="quota")return res({error:"RESOURCE_EXHAUSTED"},429);
    if(mode==="empty")return res({documents:all.slice(0,4)});
    if(mode==="invalidIdentity")return res({documents:all.map((d,i)=>i===3?{...d,fields:{...d.fields,role:{stringValue:""}}}:i===4?{...d,fields:{...d.fields,status:{stringValue:"unknown"},suspendAutoReactivate:{booleanValue:true}}}:d)});
    if(mode==="duplicates")return res({documents:[...all.slice(0,29),{...all[29],name:all[0].name}]});
    if(mode==="ambiguousIdentity")return res({documents:all.map((d,i)=>i===3?{...d,fields:{...d.fields,username:{stringValue:"user4"}}}:i===5?{...d,fields:{...d.fields,email:{stringValue:"TEST6@example.test"}}}:i===7?{...d,fields:{...d.fields,email:{stringValue:"not-an-email"}}}:d)});
    if(mode==="tooManyAmbiguous")return res({documents:all.map((d,i)=>i<8?{...d,fields:{...d.fields,username:{stringValue:"ambiguous"}}}:d)});
    if(mode==="themeAlias")return res({documents:[...all,{name:p+"user0",updateTime:"2026-11-11T08:00:00Z",fields:{themeId:{stringValue:"christmas"}}}]});
    if(mode==="suspendedAlias")return res({documents:[...all,{name:p+"user0",updateTime:"2026-11-11T08:00:00Z",fields:{themeId:{stringValue:"christmas"},status:{stringValue:"Suspended"}}}]});
    if(mode==="paginated"){
      const token=new URL(String(url)).searchParams.get("pageToken");
      return res(token ? {documents:all.slice(16)} : {documents:all.slice(0,16),nextPageToken:"next"});
    }
    return res({documents:all});
  }
  assert.ok(String(url).endsWith("/functions/v1/qa-sparks-profile-reconcile"),"profile sync must use isolated function");
  assert.equal(options.headers["x-qa-sparks-server-secret"],process.env.SPARKS_SUPABASE_BRIDGE_TOKEN);
  seenPost=JSON.parse(options.body);
  assert.match(String(seenPost.runId||""),/^[0-9a-f-]{36}$/);
  if(seenPost.action==="report"){
    if(mode==="statusUnavailable")return res({error:"status unavailable"},503);
    reports.push({event:seenPost.event,runId:seenPost.runId,errorCode:seenPost.errorCode});
    return res({ok:true,recorded:true});
  }
  assert.equal(seenPost.action,"reconcile");
  posted++;
  const expectedCount=30;
  assert.equal(seenPost.profiles.length,expectedCount);
  const reconciled=validateRoster(seenPost.profiles);
  assert.equal(reconciled.profiles.find(x=>x.profile.username==="User15").profile.status,"Suspended");
  const blocked=mode==="ambiguousIdentity"?5:mode==="tooManyAmbiguous"?8:0;
  assert.equal(reconciled.blockedPaths.length,blocked);
  assert.ok(reconciled.profiles.filter(x=>reconciled.blockedPaths.includes(x.document_path)).every(x=>x.profile.status==="Suspended"&&x.profile.role==="Unverified"&&!x.profile.suspendAutoReactivate));
  assert.ok(seenPost.profiles.every(x=>!("password" in x.profile)&&!("token" in x.profile)),
    "password or JWT must never be exported");
  return res({ok:true,sourceCount:expectedCount,reviewedCount:expectedCount-blocked-1,blockedCount:blocked+1});
};
try{
  const base={SPARKS_PROFILE_SYNC_ENABLED:"1",
    SPARKS_SUPABASE_BRIDGE_TOKEN:"a-private-test-only-server-secret-longer-than-forty-characters",
    SPARKS_SUPABASE_BRIDGE_URL:"https://example.supabase.co/functions/v1/qa-sparks-runtime",
    FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON:account,
    CRON_SECRET:"a-strong-local-cron-secret-for-tests"};
  Object.assign(process.env,base);
  const got=await getCompleteSparksProfiles({serviceAccount:account});
  assert.equal(got.length,30);
  assert.equal(got[15].profile.status,"Suspended");
  assert.equal(firestoreCalls,1,"complete collection should require one Firestore collection query");
  mode="paginated";
  assert.equal((await getCompleteSparksProfiles({serviceAccount:account})).length,30);
  mode="invalidIdentity";
  const quarantined=await getCompleteSparksProfiles({serviceAccount:account});
  assert.equal(quarantined.length,30);
  for(const i of [3,4]){
    assert.equal(quarantined[i].profile.role,"Unverified");
    assert.equal(quarantined[i].profile.status,"Suspended");
    assert.equal(quarantined[i].profile.suspendAutoReactivate,false);
    assert.equal(quarantined[i].document_path,"qa_user_profiles/User"+i);
  }
  assert.equal(quarantined[0].profile.status,"Active");
  mode="ambiguousIdentity";
  const complete=await getCompleteSparksProfiles({serviceAccount:account});
  assert.equal(complete.length,30);
  const unique=validateRoster(complete);
  assert.deepEqual(unique.blockedPaths,[3,4,5,6,7].map(i=>"qa_user_profiles/User"+i));
  assert.equal(unique.profiles[0].profile.status,"Active");
  mode="tooManyAmbiguous";
  const many=validateRoster(await getCompleteSparksProfiles({serviceAccount:account}));
  assert.equal(many.profiles.length,30);
  assert.equal(many.blockedPaths.length,8);
  assert.equal(many.profiles[8].profile.status,"Active");
  assert.throws(()=>validateRoster(complete.slice(0,24)),/invalid source count/);
  assert.throws(()=>validateRoster([...complete.slice(0,29),complete[0]]),/invalid source path/);
  await testPreferenceDocuments();
  mode="themeAlias";
  const themeSource=await getCompleteSparksProfiles({serviceAccount:account});
  assert.equal(themeSource.length,31);
  assert.equal(themeSource.at(-1).metadataOnly,true);
  const themeResult=validateRoster(themeSource);
  assert.equal(themeResult.profiles[0].profile.status,"Active");
  assert.deepEqual(themeResult.blockedPaths,["qa_user_profiles/user0"]);
  assert.equal(themeResult.profiles.at(-1).profile.username,null);
  assert.equal(themeResult.profiles.at(-1).profile.sourceUsername,"user0");
  assert.throws(()=>validateRoster([...themeSource.slice(0,-1),{...themeSource.at(-1),profile:{...themeSource.at(-1).profile,email:"other@example.test"}}]),/invalid metadata-only row/);
  mode="suspendedAlias";
  const suspendedSource=await getCompleteSparksProfiles({serviceAccount:account});
  assert.notEqual(suspendedSource.at(-1).metadataOnly,true);
  const suspendedResult=validateRoster(suspendedSource);
  assert.deepEqual(suspendedResult.blockedPaths,["qa_user_profiles/User0","qa_user_profiles/user0"]);
  assert.equal(suspendedResult.profiles[0].profile.status,"Suspended");
  mode="normal";
  const success=await runSparksProfileReconciliation();
  assert.equal(success.sourceCount,30);
  assert.equal(posted,1);
  assert.equal(reports.filter(x=>x.event==="start").length,1);
  mode="empty";
  await assert.rejects(runSparksProfileReconciliation(),e=>e.code==="FIREBASE_SOURCE_INCOMPLETE");
  assert.equal(posted,1,"partial source must not be posted");
  mode="duplicates";
  await assert.rejects(runSparksProfileReconciliation(),e=>e.code==="DUPLICATE_FIREBASE_PROFILE");
  assert.equal(posted,1);
  mode="quota";
  await assert.rejects(runSparksProfileReconciliation(),e=>e.code==="FIREBASE_QUOTA_EXCEEDED");
  assert.equal(posted,1,"quota outage must not overwrite last reconciled roster");
  assert.equal(reports.filter(x=>x.event==="start").length,4);
  const failed=reports.filter(x=>x.event==="failed");
  assert.deepEqual(failed.map(x=>x.errorCode),[
    "FIREBASE_SOURCE_INCOMPLETE","DUPLICATE_FIREBASE_PROFILE","FIREBASE_QUOTA_EXCEEDED",
  ]);
  for(const attempt of failed){
    assert.ok(reports.some(x=>x.runId===attempt.runId&&x.event==="start"),
      "a failure receipt must have a matching started run");
  }
  mode="statusUnavailable";
  const readsBefore=firestoreCalls;
  await assert.rejects(runSparksProfileReconciliation(),e=>e.code==="SUPABASE_PROFILE_SYNC_STATUS_UNAVAILABLE");
  assert.equal(firestoreCalls,readsBefore,"failed status logging must not consume Firebase quota");
  mode="ambiguousIdentity";
  const partialIdentities=await runSparksProfileReconciliation();
  assert.equal(partialIdentities.sourceCount,30);
  assert.equal(partialIdentities.blockedCount,6);
  assert.equal(posted,2);
  mode="tooManyAmbiguous";
  const manyIdentities=await runSparksProfileReconciliation();
  assert.equal(manyIdentities.sourceCount,30);
  assert.equal(manyIdentities.blockedCount,9);
  assert.equal(posted,3);
  mode="normal";
  process.env.SPARKS_PROFILE_SYNC_ENABLED="0";
  const noOp=await runSparksProfileReconciliation();
  assert.equal(noOp.skipped,true);
  assert.equal(posted,3);
  const fake=(headers,method="GET")=>{
    let code=0,data={};
    const resObj={setHeader(){},status(s){code=s;return this},json(x){data=x;return x}};
    return Promise.resolve(cron({method,headers},resObj)).then(()=>({code,data}));
  };
  assert.equal((await fake({})).code,401);
  assert.equal((await fake({authorization:"Bearer "+process.env.CRON_SECRET},"POST")).code,405);
  const authorized=await fake({authorization:"Bearer "+process.env.CRON_SECRET});
  assert.equal(authorized.code,200);
  assert.equal(authorized.data.code,"PROFILE_SYNC_DISABLED");
  console.log("PASS Sparks profile reconcile: complete source, private success/failure receipts, zero Firebase reads when receipt unavailable, quota/partial/duplicate fail closed, cron auth");
}finally{
  globalThis.fetch=previous;
  for(const [key,value] of Object.entries(originals))if(value===undefined)delete process.env[key];else process.env[key]=value;
}

const {readFileSync}=await import("node:fs");
const ui=readFileSync(new URL("../src/SparksQaCredentialMigration.tsx",import.meta.url),"utf8");
const parent=readFileSync(new URL("../src/QASparks.tsx",import.meta.url),"utf8");
const server=readFileSync(new URL("../api/sparks-admin.js",import.meta.url),"utf8");
assert.match(parent,/SparksQaCredentialMigration actorUsername=\{username\} sessionId=\{adminSessionId\} syncSessionId=\{sparksSessionId\}/);
assert.match(ui,/sessionId:action==="sync-qa-sparks-profile-status"\?\(syncSessionId\|\|sessionId\):sessionId/);
const sync=server.slice(server.indexOf('if (body.action === "sync-qa-sparks-profile-status")'),server.indexOf('if (body.action === "qa-password-migrate-server")'));
assert.match(sync,/await authorizeAdmin\(body,\{qaSessionOnly:body.sessionId!=="supabase-email-auth"\}\)/);
assert.match(sync,/await runSparksProfileReconciliation\(\)/);
console.log("PASS status sync uses the verified Sparks session, credential migration retains QA session, owner authorization unchanged");
