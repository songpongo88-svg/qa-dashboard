import assert from "node:assert/strict";
import {isSparksBackendRequest,requestSparksSupabase} from "../server/sparksSupabaseBridge.js";
const old={mode:process.env.SPARKS_DATA_BACKEND,url:process.env.SPARKS_SUPABASE_BRIDGE_URL,token:process.env.SPARKS_SUPABASE_BRIDGE_TOKEN};
const originalFetch=globalThis.fetch;
const api="https://firestore.googleapis.com/v1/projects/qa-dashboard-b0b5d/databases/(default)/documents/";
try{
  delete process.env.SPARKS_DATA_BACKEND;
  assert.equal(isSparksBackendRequest(":commit","POST"),false);
  process.env.SPARKS_DATA_BACKEND="supabase";
  assert.equal(isSparksBackendRequest(":commit","POST"),true);
  assert.equal(isSparksBackendRequest(":beginTransaction","POST"),true);
  assert.equal(isSparksBackendRequest("/qa_sparks_wallets/test"),true);
  assert.equal(isSparksBackendRequest(api+"qa_sparks_wallets/test/history?pageSize=200"),true);
  assert.equal(isSparksBackendRequest("/qa_user_sessions/test"),false);
  assert.equal(isSparksBackendRequest("/qa_evaluations/test"),false);
  assert.equal(isSparksBackendRequest("/qa_typing_challenges/songpon"),false,"QA Access Check remains Firebase");
  assert.equal(isSparksBackendRequest("/qa_typing_challenge_history/test"),false,"QA typing history remains Firebase");
  assert.equal(isSparksBackendRequest("/qa_sparks_wallets/test","PATCH"),false);
  process.env.SPARKS_SUPABASE_BRIDGE_URL="https://safe-test.supabase.co/functions/v1/qa-sparks-runtime-preview";
  process.env.SPARKS_SUPABASE_BRIDGE_TOKEN="test-private-server-secret-token-length-over-40";
  const seen=[];
  globalThis.fetch=async (url,opts)=>{
    assert.equal(url,process.env.SPARKS_SUPABASE_BRIDGE_URL);
    assert.equal(opts.headers["x-qa-sparks-server-secret"],process.env.SPARKS_SUPABASE_BRIDGE_TOKEN);
    const payload=JSON.parse(opts.body);
    seen.push(payload);
    if(payload.action==="get"&&payload.path.endsWith("/missing"))
      return new Response(JSON.stringify({error:"NOT_FOUND"}),{status:404});
    if(payload.action==="commit")
      return new Response(JSON.stringify({error:"ABORTED",firestoreStatus:"ABORTED"}),{status:409});
    if(payload.action==="get")return new Response(JSON.stringify({name:api+payload.path,fields:{balance:{integerValue:"42"}},updateTime:"v1"}),{status:200});
    if(payload.action==="list")return new Response(JSON.stringify({documents:[],nextPageToken:""}),{status:200});
    if(payload.action==="begin")return new Response(JSON.stringify({transaction:"t-1"}),{status:200});
    return new Response(JSON.stringify({}),{status:200});
  };
  const doc=await requestSparksSupabase("/qa_sparks_wallets/test","GET");
  assert.equal(doc.fields.balance.integerValue,"42");
  assert.equal(seen.at(-1).path,"qa_sparks_wallets/test");
  await requestSparksSupabase(api+"qa_sparks_wallets/test/history?pageSize=50&mask.fieldPaths=createdAt","GET");
  assert.equal(seen.at(-1).action,"list");
  assert.equal(seen.at(-1).pageSize,50);
  assert.deepEqual(seen.at(-1).mask,["createdAt"]);
  assert.equal(await requestSparksSupabase("/qa_sparks_wallets/missing","GET"),null);
  assert.equal((await requestSparksSupabase(":beginTransaction","POST")).transaction,"t-1");
  await assert.rejects(requestSparksSupabase(":commit","POST",{writes:[]}),e=>e.status===409&&e.firestoreStatus==="ABORTED");
  assert.equal(seen.filter(x=>x.action==="commit").length,1);
  const networkBefore=seen.length;
  const walletWrite={update:{name:"projects/qa-dashboard-b0b5d/databases/(default)/documents/qa_sparks_wallets/songpon",fields:{}}};
  const qaAccessWrite={update:{name:"projects/qa-dashboard-b0b5d/databases/(default)/documents/qa_typing_challenges/songpon",fields:{}}};
  assert.equal(isSparksBackendRequest(":commit","POST",{writes:[qaAccessWrite]}),false,
    "versioned QA-only saga step must reach Firebase instead of the Sparks bridge");
  assert.equal(isSparksBackendRequest(":commit","POST",{writes:[walletWrite]}),true);
  assert.throws(()=>isSparksBackendRequest(":commit","POST",{writes:[walletWrite,qaAccessWrite]}),
    e=>e.code==="CROSS_DATABASE_WRITE_REJECTED");
  await assert.rejects(
    requestSparksSupabase(":commit","POST",{writes:[walletWrite,qaAccessWrite]}),
    e=>e.status===409&&e.code==="CROSS_DATABASE_WRITE_REJECTED",
    "mixed QA/Sparks transaction must fail BEFORE any Supabase transport"
  );
  await assert.rejects(
    requestSparksSupabase(":commit","POST",{writes:[qaAccessWrite]}),
    e=>e.status===409&&e.code==="CROSS_DATABASE_WRITE_REJECTED"
  );
  assert.equal(seen.length,networkBefore,"invalid cross-database transactions must make zero network requests");
  const txn=(await requestSparksSupabase(":beginTransaction","POST")).transaction;
  await requestSparksSupabase("/qa_sparks_wallets/test?transaction="+txn);
  await requestSparksSupabase("/qa_sparks_wallets/missing?transaction="+txn);
  await assert.rejects(requestSparksSupabase(":commit","POST",{transaction:txn,writes:[walletWrite]}),e=>e.firestoreStatus==="ABORTED");
  assert.deepEqual(seen.at(-1).reads,[{path:"qa_sparks_wallets/test",updateTime:"v1"},{path:"qa_sparks_wallets/missing",updateTime:null}],
    "commit validates existing and absent documents from the entire read set");

  console.log("PASS Sparks-only server bridge: QA Access Check isolation, reject mixed commits before network, scoped reads, private transport");
}finally{
  globalThis.fetch=originalFetch;
  for(const [k,v]of Object.entries({SPARKS_DATA_BACKEND:old.mode,SPARKS_SUPABASE_BRIDGE_URL:old.url,SPARKS_SUPABASE_BRIDGE_TOKEN:old.token})){
    if(v===undefined)delete process.env[k];else process.env[k]=v;
  }
}

import {createAngelNumberService} from "../server/angelNumberService.js";
import {splitAngelHistory} from "../src/sparksCheckinHistory.mjs";
{
 const docs=new Map([["qa_sparks_angel_rounds/current",{roundId:"fixture",startsAt:"2026-12-06T00:00:00+07:00",status:"open",angelNumber:100,picks:[],jackpot:0}],["wallet/test",{balance:3690,totalEarned:3690,totalSpent:0}]]);
 const commits=[];
 const db={firestoreRequest:async (endpoint,method,body)=>{if(endpoint===":beginTransaction")return {transaction:"test"};if(endpoint===":commit"){commits.push(body.writes);for(const w of body.writes){if(w.create&&docs.has(w.path))throw Error("duplicate ledger");docs.set(w.path,{...docs.get(w.path),...w.value});}}return {};},
 readDoc:async path=>docs.get(path)||{},recordValue:x=>x,path:(...parts)=>parts.join("/"),
 updateWrite:(path,value)=>({path,value}),createWrite:(path,value)=>({path,value,create:true}),walletDocumentPath:u=>"wallet/"+u,currentMemberYear:()=>2026,annualEarnedFromWallet:w=>w.memberYearEarned||0,spendableBalance:w=>w.balance||0};
 const game=createAngelNumberService(db),actor={username:"test",displayName:"Test"},request={number:2,requestId:"fixture-request-0001",rulesVersion:"final-five-v1"};
 await assert.rejects(game.open({number:2,requestId:"fixture-request-old"},actor),e=>e.status===409);
 assert.equal(commits.length,0);
 const result=await game.open(request,actor);
 const receipts=commits[0].filter(w=>w.create).map(w=>w.value);
 assert.deepEqual(receipts.map(r=>r.amount),[-5,5,result.bonus]);
 assert.deepEqual(receipts.map(r=>r.balanceAfter),[3685,3690,3690+result.bonus]);
 assert.equal(result.balance,3690+result.bonus);
 assert.equal(docs.get("wallet/test").memberYearEarned,result.bonus);
 assert.equal(docs.get("qa_sparks_angel_rounds/current").jackpot,result.bonus);
 assert.ok((await game.open(request,actor)).alreadyApplied);
 assert.equal(commits.length,1);
 docs.set("wallet/test",{...docs.get("wallet/test"),angelLastOpenedAt:0});
 // An existing round with six unopened numbers must relocate the secret, not pay a jackpot.
 const roundPath="qa_sparks_angel_rounds/current";
 const before=docs.get(roundPath),unopened=[0,1,3,4,5,100];
 docs.set(roundPath,{...before,picks:[...before.picks,...Array.from({length:101},(_,number)=>number)
   .filter(n=>n!==2&&!unopened.includes(n)).map(number=>({number,username:"other",at:new Date().toISOString()}))]});
 const early=await game.open({number:100,requestId:"fixture-request-0002",rulesVersion:"final-five-v1"},actor);
 assert.equal(early.hit,false);
 assert.equal(early.refund,5);
 assert.equal(early.state.remainingNumbers,5);
 assert.equal(early.state.dailyPlayed,2);
 const locked=docs.get(roundPath).angelNumber;
 assert.ok(unopened.includes(locked)&&locked!==100);
 assert.equal(docs.get(roundPath).initialAngelNumber,100);
 assert.equal(early.state.angelNumber,undefined);
 assert.equal(early.state.initialAngelNumber,undefined);
 const miss=unopened.find(n=>n!==100&&n!==locked);
 docs.set("wallet/test",{...docs.get("wallet/test"),angelLastOpenedAt:0});
 const missed=await game.open({number:miss,requestId:"fixture-request-0003",rulesVersion:"final-five-v1"},actor);
 assert.equal(missed.hit,false);
 assert.equal(docs.get(roundPath).angelNumber,locked);
 docs.set("wallet/test",{...docs.get("wallet/test"),angelLastOpenedAt:0,angelDailyPlayed:5});
 await assert.rejects(game.open({number:locked,requestId:"fixture-request-limit",rulesVersion:"final-five-v1"},actor),e=>e.status===429);
 assert.equal(commits.length,3);
 docs.set("wallet/test",{...docs.get("wallet/test"),angelDailyPlayed:3});
 const hit=await game.open({number:locked,requestId:"fixture-request-0004",rulesVersion:"final-five-v1"},actor);
 assert.equal(hit.hit,true);
 assert.deepEqual(commits[3].filter(w=>w.create).map(w=>w.value.amount),[-5]);
 const legacy={"id":"angel-test-2-reward","source":"mini-game-angel-number","type":"earn","title":"Angel Number · คืนค่าเล่นและรับโบนัส","detail":"คืนค่าเปิด 5 Sparks + โบนัสสุ่ม 40 Sparks","amount":45,"balanceAfter":3730};
 const projected=splitAngelHistory([legacy]);
 assert.deepEqual(projected.map(x=>[x.amount,x.balanceAfter]),[[40,3730],[5,3690]]);
 assert.equal(splitAngelHistory(projected).length,2);
 assert.equal(splitAngelHistory([{...legacy,amount:46}]).length,1);
 assert.equal(legacy.amount,45);
 console.log("PASS Angel Number atomic refund/bonus, final-five move and lock, daily limit, hit, replay and legacy projection");
}
