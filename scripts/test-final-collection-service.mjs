import assert from "node:assert/strict";
import {createFinalCollectionService} from "../server/finalCollectionService.js";
import {START,END,EVENT,REQUIRED,initialCollection,drawCollection,profileFor,eligibleCarryover} from "../server/finalCollectionRules.js";
const docs=new Map(),versions=new Map(),txs=new Map();
let seq=0,codeSeq=0,commits=0,now=START-1,abort=false,roll=0,rollCalls=0;
const wp=u=>"qa_sparks_wallets/"+u;
for(const u of ["a","b","c"])docs.set(wp(u),{balance:700,balanceYear:2026,totalSpent:0});
const db={path:(...x)=>x.join("/"),walletDocumentPath:wp,currentMemberYear:()=>2026,annualEarnedFromWallet:w=>w.memberYearEarned||0,spendableBalance:w=>w?.balance||0,recordValue:d=>d?.value||{},
readDoc:async(p,t)=>{if(t)txs.get(t).set(p,versions.get(p)||0);return docs.has(p)?{value:structuredClone(docs.get(p))}:null},
createWrite:(p,v)=>({p,v,create:true}),updateWrite:(p,v,d)=>({p,v,create:!d}),
firestoreRequest:async(a,m,b)=>{
 if(a===":beginTransaction"){let t="t"+ ++seq;txs.set(t,new Map());return {transaction:t}}
 if(a===":rollback"){txs.delete(b.transaction);return {}}
 if(a===":commit"){const t=txs.get(b.transaction);
 if(abort){abort=false;throw Object.assign(Error("forced abort"),{firestoreStatus:"ABORTED"})}
 if([...t].some(([p,v])=>(versions.get(p)||0)!==v)||b.writes.some(w=>w.create&&docs.has(w.p)))throw Object.assign(Error("race"),{firestoreStatus:"ABORTED"});
 for(const {p,v} of b.writes){docs.set(p,{...docs.get(p),...v});versions.set(p,(versions.get(p)||0)+1)}
 txs.delete(b.transaction);commits++;return {}}
 throw Error(a)
}};
const service=createFinalCollectionService(db,{clock:()=>now,random:n=>{if(n===1000000000){rollCalls++;return roll}return 0},codeGenerator:()=>String(++codeSeq).padStart(32,"0")});
let req=0;const run=(u,a,body={},id)=>service.run({action:"final-collection-"+a,requestId:id||("request-"+String(++req).padStart(12,"0")),...body},{username:u});
assert.equal((await run("a","state")).phase,"hidden");await assert.rejects(()=>run("a","draw",{count:1}));assert.equal(commits,0);
now=START;
let result=await Promise.all([run("a","draw",{count:5},"duplicate-00000001"),run("a","draw",{count:5},"duplicate-00000001")]);
assert.equal(docs.get(wp("a")).balance,695);assert.equal(result.filter(x=>x.alreadyApplied).length,1);assert.equal(result[0].owned[0],5);
assert.equal(result[0].last.length,5);assert.equal("seen" in result[0],false);assert.equal("received" in result[0],false);assert.deepEqual(result[0].required,REQUIRED);assert.equal("weights" in result[0],false);
await assert.rejects(()=>run("a","draw",{count:1},"duplicate-00000001"));
let code=(await run("a","share",{item:0})).code;
let sender=await run("a","state");assert.equal(sender.owned[0],5);assert.equal(sender.reserved[0],1);assert.equal(sender.shareCodes.find(c=>c.code===code).status,"pending");
assert.equal((await run("b","state")).shareCodes.length,0);
await assert.rejects(()=>run("a","redeem",{code}));await assert.rejects(()=>run("a","sell",{item:0,qty:5}));
let race=await Promise.allSettled([run("b","redeem",{code}),run("c","redeem",{code})]);
assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
sender=await run("a","state");assert.equal(sender.owned[0],4);assert.equal(sender.shareCodes.find(c=>c.code===code).status,"used");assert.ok(sender.logs.some(l=>l.text.includes("สำเร็จ")));
assert.ok(docs.has(wp("a")+"/history/"+EVENT+"-share-"+code));
assert.equal((await run("b","state")).owned[0]+(await run("c","state")).owned[0],1);
code=(await run("a","share",{item:0})).code;await run("a","cancel",{code});await assert.rejects(()=>run("b","redeem",{code}));assert.equal((await run("a","state")).shareCodes.find(c=>c.code===code).status,"cancelled");
let before=docs.get(wp("a")).balance;abort=true;await run("a","sell",{item:0,qty:3});
assert.equal(docs.get(wp("a")).balance,before+1);assert.equal((await run("a","state")).saleUnits,1);assert.equal((await run("a","state")).salePaid,1);assert.equal(docs.get(wp("a")).totalSpent,5);assert.equal(docs.get(wp("a")).memberYearEarned,undefined);
const key="qa_sparks_reward_settings/"+EVENT+"-player-c",cs=initialCollection();REQUIRED.forEach((q,i)=>cs.owned[i]=q);docs.set(key,cs);
let crafted=await run("c","craft");assert.equal(crafted.crafted,true);assert.ok(crafted.owned.slice(0,9).every(x=>x===0));assert.equal(docs.get(wp("c")).finalCollection2026Crafted,true);await assert.rejects(()=>run("c","craft"));
assert.equal(eligibleCarryover(docs.get(wp("c")),2027),700);assert.equal(eligibleCarryover(docs.get(wp("a")),2027),0);
// Fusion shares the authoritative collection, no balance or transfer-entitlement mutation.
const fk="qa_sparks_reward_settings/"+EVENT+"-player-a",fusionStock=initialCollection();fusionStock.owned[22]=8;fusionStock.owned[45]=8;fusionStock.owned[0]=2;docs.set(fk,fusionStock);const fb=docs.get(wp("a")).balance;
let ff=await run("a","fuse",{a:22,b:45},"fusion-failed-0001");assert.equal(ff.failed,true);assert.equal(ff.owned[22],7);assert.equal(ff.owned[45],7);assert.equal(ff.balance,fb);assert.equal(ff.fusionFailed,1);
let replay=await run("a","fuse",{a:22,b:45},"fusion-failed-0001");assert.equal(replay.alreadyApplied,true);assert.equal(replay.owned[22],7);assert.deepEqual(replay.fusion,ff.fusion);
await assert.rejects(()=>run("a","fuse",{a:22,b:22},"fusion-failed-0001"));await assert.rejects(()=>run("a","fuse",{a:0,b:22}));assert.equal((await run("a","state")).owned[0],2);
roll=150000000;let calls=rollCalls;abort=true;ff=await run("a","fuse",{a:0,b:22,confirmRisk:true});assert.equal(rollCalls,calls+1);assert.equal(ff.failed,false);assert.ok(ff.fusion.result>=0&&ff.fusion.result<9);assert.equal(ff.fusionSuccess,1);assert.equal(ff.balance,fb);
roll=999999999;let concurrent=await Promise.all([run("a","fuse",{a:22,b:45},"fusion-duplicate01"),run("a","fuse",{a:22,b:45},"fusion-duplicate01")]);assert.equal(concurrent.filter(x=>x.alreadyApplied).length,1);assert.equal((await run("a","state")).fusionSuccess,2);assert.equal((await run("a","state")).fusionHistory.length,3);assert.equal(docs.get(wp("a")).balance,fb);
let reservedState=docs.get(fk);reservedState.reserved[45]=reservedState.owned[45];docs.set(fk,reservedState);await assert.rejects(()=>run("a","fuse",{a:22,b:45}));assert.equal((await run("a","state")).fusionHistory.length,3);assert.ok(docs.has(wp("a")+"/history/"+EVENT+"-fusion-failed-0001"));
now=END;await assert.rejects(()=>run("a","fuse",{a:22,b:22}));await assert.rejects(()=>run("a","draw",{count:1}));await assert.rejects(()=>run("a","share",{item:0}));assert.equal((await run("a","state")).phase,"ended");
// Anti-farming: once a target has been obtained, selling/sharing does not restore its guarantee.
let farm=initialCollection();farm.draws=599;farm.received=[...REQUIRED];let x=drawCollection(farm,{username:"farm",count:1,balance:1,now:START,random:n=>n-1});assert.ok(x.rewards[0]>=9);
for(let k=0;k<1000;k++){
 let s=initialCollection(),balance=600,u="test"+k,w=profileFor(u);
 assert.equal(w.reduce((a,b)=>a+b,0),1000);assert.equal(w[7],3);
 while(REQUIRED.some((q,i)=>s.owned[i]<q)&&s.draws<600){let x=drawCollection(s,{username:u,count:1,balance,now:START});s=x.state;balance=x.balance}
 assert.ok(REQUIRED.every((q,i)=>s.owned[i]>=q));
}
console.log("PASS Final Collection V10 service: 1000 random profiles, concurrency, persistent share codes, refund, craft, time gates, anti-farming; mock DB only");
