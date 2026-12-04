import {createQaPerformanceRewardService} from "../server/qaPerformanceRewardService.js";
async function testSettlement(make){
 const assert=(v,label)=>{if(!v)throw Error(label);};
 const now=new Date("2026-12-16T04:00:00Z");
 function fixture(){
  const docs=new Map([["wallet/u",{username:"u",balance:100,totalEarned:100,memberYearEarned:100}]]);
  const state={active:true,complete:true,grade:"A",reads:0,commits:0,rollbacks:0,conflict:false,change:false};
  const service=make({walletDocumentPath:u=>"wallet/"+u,recordValue:d=>d?.value??{},currentMemberYear:()=>2026,annualEarnedFromWallet:w=>w.memberYearEarned??0,spendableBalance:w=>w.balance??0,canReceiveScheduledAward:async()=>state.active,
   loadVerifiedMonthlyResult:async(u,m)=>({complete:state.complete,snapshot:{userId:u,monthKey:m,revision:state.change&&++state.reads%2===0?"r2":"r1",grade:state.grade,score:95}}),
   readDoc:async p=>docs.has(p)?{value:JSON.parse(JSON.stringify(docs.get(p)))}:null,
   updateWrite:(p,v)=>({p,v}),createWrite:(p,v)=>({p,v,create:true}),
   firestoreRequest:async(a,_m,b)=>{if(a===":beginTransaction")return{transaction:"t"};if(a===":rollback"){state.rollbacks++;return{};}if(a!==":commit")throw Error("unexpected action");if(state.conflict){state.conflict=false;throw Object.assign(Error("retry"),{firestoreStatus:"ABORTED"});}for(const w of b.writes)if(w.create&&docs.has(w.p))throw Object.assign(Error("duplicate"),{firestoreStatus:"ALREADY_EXISTS"});for(const w of b.writes)docs.set(w.p,{...(docs.get(w.p)||{}),...w.v});state.commits++;return{};}
  },{dueAtForMonth:()=>"2026-12-16T11:00:00+07:00",rewardForMonth:(_u,_m,_n,s,_r,ok)=>!ok?{status:"Unavailable"}:s.grade==="D"?{status:"Not Eligible"}:{status:"Ready",grade:s.grade,score:s.score,amount:1000}});
  return {docs,state,run:(t=now)=>service.settleMonth("u","2026-11",t)};
 }
 const hp="wallet/u/history/qa-performance-reward-2026-11";
 let f=fixture(),r=await f.run(new Date(now.getTime()-1));assert(r.status==="Scheduled"&&!f.state.commits,"early");
 r=await f.run();assert(r.status==="Paid"&&f.docs.get("wallet/u").balance===1100&&f.state.commits===1,"atomic");
 assert(f.docs.get(hp).monthKey==="2026-11"&&f.docs.get(hp).balanceAfter===1100,"receipt");
 r=await f.run();assert(r.alreadyApplied&&f.state.commits===1,"duplicate");
 f=fixture();f.state.active=false;assert((await f.run()).status==="Not Eligible"&&!f.state.commits,"suspended");
 f=fixture();f.state.complete=false;assert((await f.run()).status==="Unavailable"&&!f.state.commits,"incomplete");
 f=fixture();f.state.grade="D";assert((await f.run()).status==="Not Eligible"&&!f.state.commits,"grade");
 f=fixture();f.state.conflict=true;assert((await f.run()).status==="Paid"&&f.state.commits===1&&f.state.rollbacks===1,"retry");
 f=fixture();f.state.change=true;assert((await f.run()).status==="On Hold"&&!f.state.commits&&f.state.rollbacks===1,"changed revision");
 f=fixture();f.docs.set(hp,{source:"other",amount:1000});let rejected=false;try{await f.run()}catch{rejected=true;}assert(rejected&&!f.state.commits,"receipt conflict");
 return "PASS: 10 isolated settlement checks";
}
console.log(await testSettlement(createQaPerformanceRewardService));
