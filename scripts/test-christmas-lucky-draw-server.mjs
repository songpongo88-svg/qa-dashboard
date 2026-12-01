import assert from "node:assert/strict";
import {createChristmasLuckyDrawService} from "../server/christmasLuckyDrawService.js";
const docs=new Map([["qa_sparks_wallets/a",{balance:120,balanceYear:2026,totalEarned:120,totalSpent:0,memberYear:2026,memberYearEarned:120}],["qa_sparks_wallets/b",{balance:1,balanceYear:2026}],["qa_sparks_wallets/c",{balance:200,balanceYear:2026}],["qa_sparks_wallets/d",{balance:200,balanceYear:2026}]]);let now=Date.parse("2026-11-30T16:59:59Z"),seq=0,commits=0,abortOnce=false;
const txs=new Map(),versions=new Map();
const db={listCollection:async(root)=>({documents:[...docs.keys()].filter(k=>k.startsWith(root+"/")&&!k.slice(root.length+1).includes("/")).map(name=>({name})),truncated:false}),path:(...x)=>x.join("/"),walletDocumentPath:u=>"qa_sparks_wallets/"+u,recordValue:x=>x?.value||{},currentMemberYear:()=>2026,annualEarnedFromWallet:w=>w.memberYearEarned||0,spendableBalance:w=>w.balanceYear===2026?w.balance:0,
 readDoc:async(k,tx)=>{if(tx)txs.get(tx).set(k,versions.get(k)||0);return docs.has(k)?{value:structuredClone(docs.get(k))}:null},
 createWrite:(k,v)=>({k,v,create:true}),updateWrite:(k,v,s)=>({k,v,create:!s}),
 firestoreRequest:async(action,method,b)=>{if(action===":beginTransaction"){const id="tx"+(++seq);txs.set(id,new Map());return {transaction:id}}if(action===":rollback"){txs.delete(b.transaction);return {}}
 if(action===":commit"){const reads=txs.get(b.transaction);if(abortOnce){abortOnce=false;throw Object.assign(Error("conflict"),{firestoreStatus:"ABORTED"})}if([...reads].some(([k,v])=>(versions.get(k)||0)!==v)||b.writes.some(w=>w.create&&docs.has(w.k)))throw Object.assign(Error("conflict"),{firestoreStatus:"ABORTED"});
 for(const w of b.writes){docs.set(w.k,{...docs.get(w.k),...w.v});versions.set(w.k,(versions.get(w.k)||0)+1)}commits++;txs.delete(b.transaction);return {}}throw Error("unexpected "+action)}};
const svc=createChristmasLuckyDrawService(db,{clock:()=>now,random:()=>0});const a={username:"a",displayName:"Player A"},b={username:"b"},c={username:"c",displayName:"Player C"},d={username:"d",displayName:"Player D"},state=u=>svc.run({action:"christmas-draw-state"},u),open=(u,ticket,day="2026-12-01")=>svc.run({action:"christmas-draw-open",day,ticket},u);
assert.equal((await state(a)).phase,"upcoming");assert.equal(commits,0);await assert.rejects(open(a,1));now+=1000;
const initial=await state(a);assert.equal(initial.lucky,0);assert.equal(initial.remaining,5);assert.equal("winner" in initial,false);assert.equal(JSON.stringify(initial).includes('"winner"'),false);
const first=await Promise.all([open(a,1),open(a,1)]);assert.equal(first.filter(x=>x.alreadyApplied).length,1);assert.equal(docs.get("qa_sparks_wallets/a").balance,218);assert.equal(first[0].result.won,true);assert.equal(docs.get("qa_sparks_wallets/a").memberYearEarned,220);
abortOnce=true;await open(a,2);for(let i=3;i<=5;i++){const r=await open(a,i);assert.equal(r.result.won,false);assert.notEqual(r.result.symbol,0)}
assert.equal((await state(a)).remaining,0);await assert.rejects(open(a,6));assert.equal(docs.get("qa_sparks_wallets/a").balance,210);assert.equal(docs.get("qa_sparks_wallets/a").totalSpent,10);assert.equal([...docs.keys()].filter(k=>k.includes("/history/")).length,6);
const other=await state(b);assert.equal(other.lucky,initial.lucky);assert.equal(other.remaining,5);assert.equal(other.openedCount,5);assert.equal(other.history.length,0);assert.equal(other.opened[0].displayName,"Player A");assert.equal(other.opened[0].won,true);
await assert.rejects(open(b,1),/คนอื่น/);await assert.rejects(open(b,6),/ไม่เพียงพอ/);assert.equal(docs.get("qa_sparks_wallets/b").balance,1);
const racing=await Promise.allSettled([open(c,6),open(d,6)]);assert.equal(racing.filter(x=>x.status==="fulfilled").length,1);assert.equal(racing.filter(x=>x.status==="rejected").length,1);assert.match(racing.find(x=>x.status==="rejected").reason.message,/คนอื่น/);
assert.equal(docs.get("qa_sparks_wallets/c").balance+docs.get("qa_sparks_wallets/d").balance,398);const shared=await state(a);assert.equal(shared.openedCount,6);assert.equal(shared.opened.length,6);assert.equal(shared.history.length,6);assert.equal(shared.opened.filter(x=>x.won).length,1);
now=Date.parse("2026-12-01T17:00:00Z");await assert.rejects(open(a,6));
const day2=await state(a);assert.equal(day2.remaining,5);assert.notEqual(day2.lucky,initial.lucky);assert.equal(day2.balance,210);assert.equal(day2.openedCount,0);assert.equal(day2.totalPrizes,20);assert.equal(day2.found,0);assert.equal(day2.prizesRemaining,20);assert.equal("winners" in day2,false);assert.equal((await state(c)).lucky,day2.lucky);
const board2=docs.get("qa_sparks_reward_settings/christmas-lucky-draw-2026-shared-2026-12-02");
assert.equal(board2.winners.length,20);assert.equal(new Set(board2.winners).size,20);
const loser=await open(a,100,"2026-12-02");assert.equal(loser.result.won,false);assert.equal(loser.found,0);assert.equal(loser.prizesRemaining,20);
for(let i=1;i<=4;i++){const x=await open(a,i,"2026-12-02");assert.equal(x.result.won,true);assert.equal(x.result.symbol,day2.lucky);}
assert.equal((await state(a)).remaining,0);await assert.rejects(open(a,5,"2026-12-02"),/ครบ 5/);
assert.equal(docs.get("qa_sparks_wallets/a").balance,600);
for(let i=5;i<=9;i++)await open(c,i,"2026-12-02");
for(let i=10;i<=14;i++)await open(d,i,"2026-12-02");
for(const username of ["e","f","g"])docs.set("qa_sparks_wallets/"+username,{balance:200,balanceYear:2026,totalEarned:200,memberYear:2026,memberYearEarned:200});
const e={username:"e"},f={username:"f"},g={username:"g"};
for(let i=15;i<=19;i++)await open(e,i,"2026-12-02");
assert.equal((await state(f)).prizesRemaining,1);
const last=await Promise.all([open(f,20,"2026-12-02"),open(f,20,"2026-12-02")]);assert.equal(last.filter(x=>x.alreadyApplied).length,1);
assert.equal(last[0].phase,"sold-out");assert.equal(last[0].found,20);assert.equal(last[0].prizesRemaining,0);
const balanceBefore=docs.get("qa_sparks_wallets/g").balance;
await assert.rejects(open(g,99,"2026-12-02"),/ค้นพบครบแล้ว/);
assert.equal(docs.get("qa_sparks_wallets/g").balance,balanceBefore);assert.equal((await state(g)).phase,"sold-out");
assert.equal([...docs.keys()].filter(k=>k.includes("/history/christmas-draw-2026-12-02-")&&k.endsWith("-reward")).length,20);
now=Date.parse("2026-12-02T17:00:00Z");const day3=await state(a);assert.equal(day3.phase,"open");assert.equal(day3.remaining,5);assert.equal(day3.found,0);assert.equal(day3.prizesRemaining,20);assert.notEqual(day3.lucky,day2.lucky);assert.equal(day3.balance,600);
now=Date.parse("2026-12-25T17:00:00Z");assert.equal((await state(a)).phase,"ended");await assert.rejects(open(a,1,"2026-12-26"));
console.log("PASS Christmas Lucky Draw server: Bangkok dates, no winner leak, concurrent replay, atomic ledger, shared board, cross-account collision, 20 unique prizes, multiple wins per user, sold-out closure without charge, old-day preservation, daily symbol rotation, daily limit, balance, retries, reset, event ends");
