import assert from "node:assert/strict";
import {createCrabColorService,crabMonth,scoreCrab,makeCrabChallenge,CRAB_LEVELS,CRAB_SPECIES} from "../server/crabColorService.js";
const RealDate=Date;let now=RealDate.parse("2026-12-01T04:01:00Z");
class Clock extends RealDate{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
globalThis.Date=Clock;
const store=new Map(),path=(...p)=>p.join("/");
const db={path,canReceiveScheduledAward:async()=>true,firestoreRequest:async(endpoint,method,body)=>{
 if(endpoint===":beginTransaction")return{transaction:"t"};
 if(endpoint===":commit"){for(const w of body.writes)if(w.mode==="create"&&store.has(w.key))throw Error("duplicate");
 for(const w of body.writes)store.set(w.key,{...(store.get(w.key)||{}),...w.data});}return{};},
 readDoc:async key=>store.has(key)?{fields:store.get(key)}:null,recordValue:d=>d?.fields||{},
 updateWrite:(key,data)=>({key,data,mode:"update"}),createWrite:(key,data)=>({key,data,mode:"create"}),
 walletDocumentPath:u=>path("qa_sparks_wallets",u),currentMemberYear:()=>2026,annualEarnedFromWallet:w=>w.memberYearEarned||0,spendableBalance:w=>w.balance||0};
const a={username:"a",displayName:"A"},b={username:"b",displayName:"B"},c={username:"c",displayName:"C"},sessionId="session";
for(const u of [a,b,c])store.set(db.walletDocumentPath(u.username),{balance:100,totalEarned:100,memberYearEarned:100});
const svc=createCrabColorService(db),start=(actor,id)=>svc.start({requestId:id,sessionId,gameVersion:6},actor);
try{
 assert.equal(crabMonth(RealDate.parse("2026-12-01T03:59:59Z")).key,"2026-11");
 assert.equal(crabMonth().key,"2026-12");
 assert.equal(scoreCrab(Array(14).fill(0),Array(14).fill(0)).earned,28);
 assert.equal(scoreCrab(Array(16).fill(11),Array(16).fill(11)).earned,32);
 assert.throws(()=>scoreCrab(Array(16).fill(0),Array(16).fill(11),[0,1,2,3,4,5]));
 assert.equal(CRAB_SPECIES.length,12);
 for(const [draw,name] of [[0,"Normal"],[19,"Normal"],[20,"Hard"],[59,"Hard"],[60,"Expert"],[89,"Expert"],[90,"Master"],[99,"Master"]]){
  const c=makeCrabChallenge(draw),l=CRAB_LEVELS.find(v=>v.name===name);
  assert.equal(c.level,name);assert.equal(c.target.length,16);assert.equal(new Set(c.target).size,l.colors);assert.equal(c.palette.length,l.colors);assert(c.target.every(v=>c.palette.includes(v)));
 }
 await assert.rejects(()=>svc.start({requestId:"request-legacy-001",sessionId},a));
 assert.equal(store.get(db.walletDocumentPath("a")).balance,100);
 assert.throws(()=>scoreCrab(Array(14).fill(0),Array(14).fill(9)));
 const x=await start(a,"request-a-001");assert.equal(x.stats.dailyPlayCount,1);assert.equal(x.balance,98);
 assert.equal((await start(a,"request-a-001")).roundId,x.roundId);assert.equal(store.get(db.walletDocumentPath("a")).balance,98);
 await assert.rejects(()=>svc.finish({roundId:x.roundId,answer:x.target,sessionId},a));
 now=x.memoryEndsAt+10000;
 const result=await svc.finish({roundId:x.roundId,answer:x.target,sessionId},a);assert.equal(result.result.earned,32);assert.equal(result.result.elapsedMs,10000);
 const repeat=await svc.finish({roundId:x.roundId,answer:x.target,sessionId},a);assert(repeat.alreadyApplied);assert.equal(store.get(db.walletDocumentPath("a")).balance,130);
 await assert.rejects(()=>svc.finish({roundId:x.roundId,answer:x.target,sessionId},b));
 await assert.rejects(()=>start(a,"request-a-001"));
 const y=await start(a,"request-a-002");assert.equal(y.stats.dailyPlayCount,2);
 now=y.endsAt;const partial=y.target.map((v,i)=>i<5?v:-1);const z=await svc.finish({roundId:y.roundId,answer:partial,sessionId},a);assert.equal(z.result.earned,10);assert.equal(z.leaderboard[0].correct,16);
 await assert.rejects(()=>start(a,"request-a-003"));
 const second=await start(b,"request-b-001");now=second.memoryEndsAt+5000;await svc.finish({roundId:second.roundId,answer:second.target,sessionId},b);assert.equal((await svc.data(a)).leaderboard[0].username,"b");
 const third=await start(c,"request-c-001");now=third.memoryEndsAt+10000;await svc.finish({roundId:third.roundId,answer:third.target.map((v,i)=>i<3?v:-1),sessionId},c);
 now=RealDate.parse("2026-12-02T00:00:00+07:00");assert.equal((await svc.data(a)).stats.dailyPlayCount,0);
 now=RealDate.parse("2027-01-01T04:00:00Z");db.canReceiveScheduledAward=async u=>u!=="c";
 const beforeA=store.get(db.walletDocumentPath("a")).balance,beforeB=store.get(db.walletDocumentPath("b")).balance;
 const settle=await svc.settleMonthly();assert.equal(settle.results[0].status,"awarded");
 assert.equal(store.get(db.walletDocumentPath("a")).balance,beforeA+120);assert.equal(store.get(db.walletDocumentPath("b")).balance,beforeB+150);
 assert.equal((await svc.data(a)).leaderboard.length,0);assert.equal((await svc.data(a)).month.previousChampions.length,2);
 assert.equal((await svc.settleMonthly()).results[0].status,"already-settled");assert.equal(store.get(db.walletDocumentPath("b")).balance,beforeB+150);
 console.log("PASS Crab Color Memory: fee, two paid starts, idempotency, ownership, score, month boundary, rank and inactive payout guard");
}finally{globalThis.Date=RealDate;}
