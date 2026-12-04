import {createQaPerformanceRewardJob} from "../server/qaPerformanceRewardJob.js";
async function testJob(make){
 const assert=(ok,label)=>{if(!ok)throw Error(label)};
 const due=new Date("2026-12-16T04:00:00Z"),before=new Date(due.getTime()-1);
 const docs=new Map([["wallet/u",{username:"u",balance:100,totalEarned:100,memberYearEarned:100}]]);
 const state={guard:true,complete:true,commits:0,active:true};
 const db={walletDocumentPath:u=>"wallet/"+u,recordValue:d=>d?.data||{},currentMemberYear:()=>2026,annualEarnedFromWallet:w=>w.memberYearEarned||0,spendableBalance:w=>w.balance||0,canReceiveScheduledAward:async()=>state.active,readDoc:async p=>docs.has(p)?{data:JSON.parse(JSON.stringify(docs.get(p)))}:null,updateWrite:(p,v)=>({p,v}),createWrite:(p,v)=>({p,v,create:true}),firestoreRequest:async(a,_m,b)=>{if(a===":beginTransaction")return{transaction:"t"};if(a===":rollback")return{};if(a!==":commit")throw Error("unexpected action");for(const w of b.writes)if(w.create&&docs.has(w.p))throw Error("duplicate");for(const w of b.writes)docs.set(w.p,{...(docs.get(w.p)||{}),...w.v});state.commits++;return{};}};
 const policy={dueAtForMonth:()=>"2026-12-16T11:00:00+07:00",rewardForMonth:(_u,_m,_n,s,_r,ok)=>!ok?{status:"Unavailable"}:{status:"Ready",amount:1000,score:s.score,grade:s.grade}};
 const loadSource=async now=>({counts:{canonicalCases:10},rows:[{username:"u",monthKey:"2026-11",complete:state.complete,status:now<due?"Scheduled":"Ready",snapshot:{userId:"u",monthKey:"2026-11",score:95,grade:"A",revision:"r1",finalized:true}}]});
 const job=make({db,policy,loadSource,verifySourceGuard:async()=>state.guard});
 let r=await job.run({now:before,settle:true});assert(r.planned===1&&r.paid===0&&docs.get("wallet/u").balance===100,"no early payout");
 assert(docs.get("wallet/u").qaPerformanceRewardPlan["2026-11"].snapshot.grade==="A","plan");
 state.guard=false;r=await job.run({now:due,settle:true});assert(r.paid===0&&r.held===1&&docs.get("wallet/u").balance===100,"guard");
 state.guard=true;r=await job.run({now:due,settle:false});assert(r.paid===0&&docs.get("wallet/u").balance===100,"prepare only");
 r=await job.run({now:due,settle:true});assert(r.paid===1&&docs.get("wallet/u").balance===1100,"due settlement");
 r=await job.run({now:due,settle:true});assert(r.alreadyPaid===1&&r.paid===0&&docs.get("wallet/u").balance===1100,"repeat");
 state.active=false;r=await job.run({now:due,settle:true});assert(r.planned===0&&r.paid===0,"suspended");
 return "PASS 7 reward job fixture checks";
}
console.log(await testJob(createQaPerformanceRewardJob));
