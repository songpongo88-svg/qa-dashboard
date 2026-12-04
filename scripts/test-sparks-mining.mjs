import assert from "node:assert/strict";
import {createMiningService,weightedMiningReward} from "../server/sparksMiningService.js";

let now=Date.parse("2026-11-18T13:59:59+07:00");
let nextReward=1500;
const documents=new Map();
const actor={username:"miner-one",displayName:"Miner One"};
const db={
  firestoreRequest:async(endpoint,method,body)=>{
    if(endpoint===":beginTransaction")return {transaction:"test-tx"};
    if(endpoint===":rollback")return {};
    if(endpoint===":commit"){
      // All writes must validate before anything is committed.
      for(const write of body.writes){
        const old=documents.get(write.path);
        if(write.mode==="create" && old)throw Object.assign(Error("conflict"),{firestoreStatus:"FAILED_PRECONDITION"});
        if(write.mode==="update" && (old?.revision||0)!==write.revision)
          throw Object.assign(Error("conflict"),{firestoreStatus:"ABORTED"});
      }
      for(const write of body.writes){
        documents.set(write.path,{data:write.data,revision:(documents.get(write.path)?.revision||0)+1});
      }
      return {};
    }
    throw Error("Unexpected call "+endpoint);
  },
  readDoc:async(path)=>{const item=documents.get(path);return item?{...item}:null;},
  recordValue:doc=>doc?.data||{},
  path:(...parts)=>parts.join("/"),
  updateWrite:(path,updates,snap)=>({mode:"update",path,revision:snap?.revision||0,
    data:{...(snap?.data||{}),...updates}}),
  createWrite:(path,data)=>({mode:"create",path,data}),
  walletDocumentPath:user=>"qa_sparks_wallets/"+encodeURIComponent(user),
  currentMemberYear:()=>new Date(now+7*3600000).getUTCFullYear(),
  annualEarnedFromWallet:(wallet)=>wallet.memberYearEarned||0,
  spendableBalance:wallet=>wallet.balance||0,
};
const mine=createMiningService(db,{clock:()=>now,draw:()=>nextReward});
await assert.rejects(()=>mine.dig(actor),/14:00–16:00/);
now=Date.parse("2026-11-18T14:00:00+07:00");
const day="2026-11-18";
assert.equal((await mine.state(actor,{allocate:false})).dailyLimit,0);
assert.equal(documents.size,0,"read-only state must not allocate or write");
assert.equal((await mine.state(actor)).dailyLimit,3);
assert.equal((await mine.state(actor)).remaining,3);
const first=await mine.dig(actor,{day,round:1});
assert.equal(first.reward,1500);assert.equal(first.balance,1500);
assert.equal(first.remaining,2);
const duplicate=await mine.dig(actor,{day,round:1});
assert.equal(duplicate.alreadyApplied,true);assert.equal(duplicate.balance,1500);
await assert.rejects(()=>mine.dig(actor,{day,round:3}),/สิทธิ์/);
assert.equal((await mine.dig(actor,{day,round:2})).remaining,1);
assert.equal((await mine.dig(actor,{day,round:3})).balance,4500);
await assert.rejects(()=>mine.dig(actor,{day,round:4}),/สิทธิ์/);
assert.equal((await mine.state(actor)).claimedToday,true);
const booster={username:"boost-buyer"};
documents.set("qa_sparks_wallets/boost-buyer",{data:{balance:100},revision:1});
for(let i=0;i<3;i++)await mine.buyBoost(booster);
await assert.rejects(()=>mine.buyBoost(booster),/ครบ 3 ครั้ง/);
assert.equal((await mine.state(booster)).boostOwned,3);
const boosted=await mine.dig(booster,{day,round:1,useBoost:true});
assert.equal(boosted.boostOwned,2);assert.equal(boosted.balance,1525);
await mine.dig(booster,{day,round:1,useBoost:true});
assert.equal((await mine.state(booster)).boostOwned,2);
// Existing users granted one or two attempts must retain completed rounds and receive only the shortfall.
for(const oldLimit of [1,2]){
  const user={username:"old-limit-"+oldLimit},key="qa_sparks_wallets/"+user.username;
  const alreadyEarned=80*oldLimit;
  documents.set(key,{data:{balance:alreadyEarned,miningDailyDay:day,miningDailyLimit:oldLimit,miningDailyUsed:oldLimit,miningDailyTotal:alreadyEarned,miningLastDay:day,miningLastAmount:80,miningBoostOwned:2},revision:1});
  for(let i=1;i<=oldLimit;i++)documents.set(key+"/history/mining-"+day+(i===1?"":"-"+i),{data:{amount:80},revision:1});
  const before=await mine.state(user,{allocate:false});
  assert.equal(before.dailyLimit,3);assert.equal(before.remaining,3-oldLimit);
  assert.equal(documents.get(key).data.miningDailyLimit,oldLimit,"read-only must not persist entitlement");
  const upgraded=await mine.state(user);
  assert.equal(upgraded.dailyLimit,3);assert.equal(upgraded.remaining,3-oldLimit);assert.equal(upgraded.balance,alreadyEarned);assert.equal(upgraded.amount,alreadyEarned);assert.equal(upgraded.boostOwned,2);
  assert.equal(documents.get(key).data.miningDailyLimit,3);
  const replay=await mine.dig(user,{day,round:oldLimit});assert.equal(replay.alreadyApplied,true);assert.equal(replay.balance,alreadyEarned);
  for(let i=oldLimit+1;i<=3;i++)await mine.dig(user,{day,round:i});
  assert.equal((await mine.state(user)).remaining,0);
  assert.equal((await mine.state(user)).balance,alreadyEarned+1500*(3-oldLimit));
}
const legacy={username:"legacy"};documents.set("qa_sparks_wallets/legacy",{data:{balance:80,miningLastDay:day,miningLastAmount:80},revision:1});
assert.equal((await mine.state(legacy)).remaining,2);
assert.equal((await mine.dig(legacy,{day,round:2})).remaining,1);
const historyOnly={username:"history-only"};
documents.set("qa_sparks_wallets/history-only",{data:{balance:100},revision:1});
documents.set("qa_sparks_wallets/history-only/history/mining-"+day,{data:{amount:40},revision:1});
documents.set("qa_sparks_wallets/history-only/history/mining-"+day+"-2",{data:{amount:60},revision:1});
const recovered=await mine.state(historyOnly);assert.equal(recovered.used,2);assert.equal(recovered.remaining,1);assert.equal(recovered.amount,100);
assert.equal((await mine.dig(historyOnly,{day,round:3})).balance,1600);
now=Date.parse("2026-11-19T14:00:00+07:00");
assert.equal((await mine.state(actor)).remaining,3);
await assert.rejects(()=>mine.dig(actor,{day,round:1}),/สิทธิ์/);
now=Date.parse("2026-11-19T16:00:00+07:00");await assert.rejects(()=>mine.dig(actor),/14:00–16:00/);
// December 1 reset: original ledger survives, restart uses independent IDs.
const restartDay="2026-12-01",resetUser={username:"restart-user"},resetKey="qa_sparks_wallets/restart-user";
documents.set(resetKey,{data:{balance:100,miningDailyDay:restartDay,miningDailyLimit:3,miningDailyUsed:0,miningDailyTotal:0,miningResetDay:restartDay,miningBoostOwned:2},revision:1});
documents.set(resetKey+"/history/mining-"+restartDay,{data:{amount:80},revision:1});
documents.set(resetKey+"/history/mining-reset-reversal-"+restartDay,{data:{amount:-80},revision:1});
now=Date.parse("2026-12-01T14:59:59+07:00");
assert.equal((await mine.state(resetUser)).open,false);
assert.equal((await mine.state(resetUser)).opensAt,"15:00");
await assert.rejects(()=>mine.dig(resetUser,{day:restartDay,round:1}),/15:00–16:00/);
now=Date.parse("2026-12-01T15:00:00+07:00");
assert.equal((await mine.state(resetUser)).remaining,3);
const restartFirst=await mine.dig(resetUser,{day:restartDay,round:1,useBoost:true});
assert.equal(restartFirst.balance,1600);assert.equal(restartFirst.remaining,2);assert.equal(restartFirst.boostOwned,1);
assert.equal((await mine.dig(resetUser,{day:restartDay,round:1,useBoost:true})).alreadyApplied,true);
assert.equal(documents.get(resetKey+"/history/mining-"+restartDay).data.amount,80);
assert.equal(documents.get(resetKey+"/history/mining-reset-reversal-"+restartDay).data.amount,-80);
assert.equal(documents.get(resetKey+"/history/mining-"+restartDay+"-restart").data.amount,1500);
await mine.dig(resetUser,{day:restartDay,round:2});await mine.dig(resetUser,{day:restartDay,round:3});
await assert.rejects(()=>mine.dig(resetUser,{day:restartDay,round:4}),/สิทธิ์/);
now=Date.parse("2026-12-01T16:00:00+07:00");assert.equal((await mine.state(resetUser)).open,false);
now=Date.parse("2026-12-02T14:00:00+07:00");assert.equal((await mine.state(resetUser)).remaining,3);
assert.equal((await mine.state(resetUser)).opensAt,"14:00");
console.log("PASS December 1 restart schedule, old receipts retained, three new rounds and normal schedule next day");
for(let i=0;i<1000;i++){const amount=weightedMiningReward();assert.ok(amount>=1&&amount<=1500);}
console.log("PASS mining fixed three daily entitlements, existing-day upgrade, legacy preservation, round idempotency, 3 purchases, daily reset");

 // Exercise the actual click handler from the component with synthetic browser inputs.
 const {readFileSync}=await import("node:fs");
 const ui=readFileSync(new URL("../src/SparksMining.tsx",import.meta.url),"utf8");
 const body=ui.slice(ui.indexOf("const digAnywhere="),ui.indexOf(" const move=",ui.indexOf("const digAnywhere="))).replace("(e:React.MouseEvent<HTMLDivElement>)","(e)").trim();
 class FakeElement{constructor(control=false){this.control=control}closest(){return this.control?this:null}}
 const pointerStart={current:null},lastDigAt={current:0},lock={current:false},latest={current:{available:true}};
 let panel=null,loading=false,calls=0,aim=null,at=1000;
 const dig=()=>{calls++},setAim=v=>{aim=v};
 const handler=new Function("Element","pointerStart","lastDigAt","lock","latest","panelRef","loadingRef","Date","dig","setAim",body.replace("||panel||loading||","||panelRef.current||loadingRef.current||")+"return digAnywhere;");
 const panelRef={current:null},loadingRef={current:false},click=handler(FakeElement,pointerStart,lastDigAt,lock,latest,panelRef,loadingRef,{now:()=>at},dig,setAim);
 const event=(x=5,y=95,detail=1,control=false)=>({target:new FakeElement(control),clientX:x,clientY:y,detail,currentTarget:{getBoundingClientRect:()=>({left:0,top:0,width:100,height:100})}});
 click(event());assert.equal(calls,1);assert.deepEqual(aim,{x:5,y:95});
 at+=1000;click(event(95,5,2));assert.equal(calls,1,"double click second event must not dig");
 click(event(95,5,1,true));assert.equal(calls,1,"controls must not dig");
 pointerStart.current={x:1,y:1};click(event(95,5));assert.equal(calls,1,"drag must not dig");
 lock.current=true;click(event());assert.equal(calls,1);lock.current=false;
 panelRef.current="choose";click(event());assert.equal(calls,1);panelRef.current=null;
 latest.current.available=false;click(event());assert.equal(calls,1);latest.current.available=true;
 click(event(95,5));assert.equal(calls,2);assert.deepEqual(aim,{x:95,y:5});click(event());assert.equal(calls,2,"rapid repeat blocked");
 assert.match(ui,/className="qa-ice-frame"[^>]*onPointerDown=/);
 assert.match(ui,/onClick=\{digAnywhere\}/);
 assert.doesNotMatch(ui,/onDoubleClick=/);
 console.log("PASS mining single click anywhere, drag/control exclusions and duplicate prevention");

// Final day: preserve the normal 14–16 window and reject any later direct mutation.
now=Date.parse("2026-12-31T15:59:59+07:00");assert.equal((await mine.state(actor)).open,true);
now=Date.parse("2026-12-31T16:00:00+07:00");assert.equal((await mine.state(actor)).open,false);await assert.rejects(()=>mine.buyBoost(actor),/สิ้นสุด/);await assert.rejects(()=>mine.dig(actor),/สิ้นสุด/);
now=Date.parse("2027-01-01T14:00:00+07:00");assert.equal((await mine.state(actor)).open,false);await assert.rejects(()=>mine.buyBoost(actor),/สิ้นสุด/);
console.log("PASS Mining final day close and boost purchase gate");
