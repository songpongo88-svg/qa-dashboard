import assert from "node:assert/strict";
import {createChristmasLuckyDrawService} from "../server/christmasLuckyDrawService.js";
const docs=new Map([["qa_sparks_wallets/a",{balance:120,balanceYear:2026,totalEarned:120,totalSpent:0,memberYear:2026,memberYearEarned:120}],["qa_sparks_wallets/b",{balance:1,balanceYear:2026}]]);let now=Date.parse("2026-11-30T16:59:59Z"),seq=0,commits=0,abortOnce=false;
const txs=new Map(),versions=new Map();
const db={path:(...x)=>x.join("/"),walletDocumentPath:u=>"qa_sparks_wallets/"+u,recordValue:x=>x?.value||{},currentMemberYear:()=>2026,annualEarnedFromWallet:w=>w.memberYearEarned||0,spendableBalance:w=>w.balanceYear===2026?w.balance:0,
 readDoc:async(k,tx)=>{if(tx)txs.get(tx).set(k,versions.get(k)||0);return docs.has(k)?{value:structuredClone(docs.get(k))}:null},
 createWrite:(k,v)=>({k,v,create:true}),updateWrite:(k,v,s)=>({k,v,create:!s}),
 firestoreRequest:async(action,method,b)=>{if(action===":beginTransaction"){const id="tx"+(++seq);txs.set(id,new Map());return {transaction:id}}if(action===":rollback"){txs.delete(b.transaction);return {}}
 if(action===":commit"){const reads=txs.get(b.transaction);if(abortOnce){abortOnce=false;throw Object.assign(Error("conflict"),{firestoreStatus:"ABORTED"})}if([...reads].some(([k,v])=>(versions.get(k)||0)!==v)||b.writes.some(w=>w.create&&docs.has(w.k)))throw Object.assign(Error("conflict"),{firestoreStatus:"ABORTED"});
 for(const w of b.writes){docs.set(w.k,{...docs.get(w.k),...w.v});versions.set(w.k,(versions.get(w.k)||0)+1)}commits++;txs.delete(b.transaction);return {}}throw Error("unexpected "+action)}};
const svc=createChristmasLuckyDrawService(db,{clock:()=>now,random:()=>0});const a={username:"a"},b={username:"b"},state=u=>svc.run({action:"christmas-draw-state"},u),open=(u,ticket,day="2026-12-01")=>svc.run({action:"christmas-draw-open",day,ticket},u);
assert.equal((await state(a)).phase,"upcoming");assert.equal(commits,0);await assert.rejects(open(a,1));now+=1000;
const initial=await state(a);assert.equal(initial.lucky,0);assert.equal(initial.remaining,5);assert.equal("winner" in initial,false);assert.equal(JSON.stringify(initial).includes('"winner"'),false);
const first=await Promise.all([open(a,1),open(a,1)]);assert.equal(first.filter(x=>x.alreadyApplied).length,1);assert.equal(docs.get("qa_sparks_wallets/a").balance,218);assert.equal(first[0].result.won,true);assert.equal(docs.get("qa_sparks_wallets/a").memberYearEarned,220);
abortOnce=true;await open(a,2);for(let i=3;i<=5;i++){const r=await open(a,i);assert.equal(r.result.won,false);assert.notEqual(r.result.symbol,0)}
assert.equal((await state(a)).remaining,0);await assert.rejects(open(a,6));assert.equal(docs.get("qa_sparks_wallets/a").balance,210);assert.equal(docs.get("qa_sparks_wallets/a").totalSpent,10);assert.equal([...docs.keys()].filter(k=>k.includes("/history/")).length,6);
const other=await state(b);assert.equal(other.lucky,initial.lucky);await assert.rejects(open(b,1),/ไม่เพียงพอ/);assert.equal(docs.get("qa_sparks_wallets/b").balance,1);
now=Date.parse("2026-12-01T17:00:00Z");await assert.rejects(open(a,6));const day2=await state(a);assert.equal(day2.remaining,5);assert.equal(day2.lucky,initial.lucky);assert.equal(day2.balance,210);
now=Date.parse("2026-12-25T17:00:00Z");assert.equal((await state(a)).phase,"ended");await assert.rejects(open(a,1,"2026-12-26"));
console.log("PASS Christmas Lucky Draw server: Bangkok dates, no winner leak, concurrent replay, atomic ledger, one prize, daily limit, balance, retries, reset, event ends");
