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
const mine=createMiningService(db,{clock:()=>now,draw:()=>nextReward,drawLimit:()=>3});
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
const legacy={username:"legacy"};documents.set("qa_sparks_wallets/legacy",{data:{balance:80,miningLastDay:day,miningLastAmount:80},revision:1});
assert.equal((await mine.state(legacy)).remaining,0);
now=Date.parse("2026-11-19T14:00:00+07:00");
assert.equal((await mine.state(actor)).remaining,3);
await assert.rejects(()=>mine.dig(actor,{day,round:1}),/สิทธิ์/);
now=Date.parse("2026-11-19T16:00:00+07:00");await assert.rejects(()=>mine.dig(actor),/14:00–16:00/);
for(let i=0;i<1000;i++){const amount=weightedMiningReward();assert.ok(amount>=1&&amount<=1500);}
console.log("PASS mining 1–3 entitlements, legacy preservation, round idempotency, 3 purchases, daily reset");
