import assert from "node:assert/strict";
import {build} from "esbuild";
import {mkdtemp,rm} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const temp=await mkdtemp(resolve(".qa-performance-reward-test-"));
try {
  const outfile=resolve(temp,"policy.mjs");
  await build({entryPoints:["src/lib/qaPerformanceRewardPolicy.ts"],bundle:true,platform:"node",format:"esm",outfile});
  const p=await import(pathToFileURL(outfile).href);
  const before=new Date("2026-12-16T03:59:59.999Z"), due=new Date("2026-12-16T04:00:00Z");
  const snapshot=(monthKey,grade="A",changes={})=>({userId:"agent-1",monthKey,grade,score:95,caseCount:10,requiredCases:10,finalized:true,revision:"locked-revision",accountStatus:"Active",...changes});
  const row=(month,grade="A",changes={},now=before,receipt=null,complete=true)=>p.rewardForMonth("agent-1",month,now,snapshot(month,grade,changes),receipt,complete);
  assert.equal(p.BACKFILL_MONTHS.length,11);
  for(const month of p.BACKFILL_MONTHS) {
    assert.equal(p.dueAtForMonth(month),p.FIRST_PAYMENT_AT);
    assert.equal(row(month,"A").amount,1000);
    assert.equal(row(month,"B").amount,month<="2026-02"?500:700);
    assert.equal(row(month,"C").amount,month<="2026-03"?300:500);
    for(const g of ["D","F","G"]) assert.equal(row(month,g).status,"Not Eligible");
    assert.equal(row(month).status,"Scheduled");
    assert.equal(row(month,"A",{},due).status,"Ready");
  }
  assert.equal(p.BACKFILL_MONTHS.reduce((n,m)=>n+row(m,"A").amount,0),11000);
  assert.equal(p.BACKFILL_MONTHS.reduce((n,m)=>n+row(m,"B").amount,0),7300);
  assert.equal(p.BACKFILL_MONTHS.reduce((n,m)=>n+row(m,"C").amount,0),4900);
  assert.equal(p.dueAtForMonth("2026-12"),"2027-01-16T11:00:00+07:00");
  assert.equal(p.dueAtForMonth("2027-01"),"2027-02-16T11:00:00+07:00");
  assert.deepEqual(p.currentRewardMonths(new Date("2026-12-31T16:59:59Z")),p.BACKFILL_MONTHS);
  assert.deepEqual(p.currentRewardMonths(new Date("2026-12-31T17:00:00Z")),["2026-12"]);
  assert.deepEqual(p.currentRewardMonths(new Date("2027-01-31T17:00:00Z")),["2027-01"]);
  assert.equal(row("2026-11","A",{caseCount:9},due).status,"On Hold");
  assert.equal(row("2026-11","A",{finalized:false},due).status,"On Hold");
  assert.equal(row("2026-11","A",{revision:""},due).status,"On Hold");
  assert.equal(row("2026-11","A",{accountStatus:"Suspended"},due).status,"Not Eligible");
  assert.equal(row("2026-11","A",{userId:"other"},due).status,"Unavailable");
  assert.equal(row("2026-11","A",{},due,null,false).status,"Unavailable");
  assert.equal(p.rewardForMonth("agent-1","2026-11",due,null,null,true).status,"No Evaluation");
  const receipt={userId:"agent-1",monthKey:"2026-11",grade:"A",score:95,amount:1000,paidAt:due.toISOString(),revision:"locked-revision"};
  assert.equal(row("2026-11","D",{},due,receipt).status,"Paid");
  assert.equal(row("2026-11","D",{},due,receipt).netPaid,1000);
  assert.equal(row("2026-11","D",{},due,{...receipt,reversedAmount:1000}).status,"Reversed");
  assert.equal(row("2026-11","D",{},due,{...receipt,reversedAmount:300}).netPaid,700);
  assert.equal(row("2026-11","A",{},due,{...receipt,userId:"other"}).status,"Unavailable");
  assert.equal(row("2026-11","A",{},due,{...receipt,reversedAmount:-1}).status,"Unavailable");
  assert.notEqual(p.rewardKey("agent-1","2026-11"),p.rewardKey("agent-1","2026-10"));
  assert.notEqual(p.rewardKey("agent-1","2026-11"),p.rewardKey("agent-2","2026-11"));
  assert.throws(()=>p.dueAtForMonth("2026-13"));
  console.log("PASS QA performance reward policies, historical totals, Bangkok boundaries and receipt states");
} finally { await rm(temp,{recursive:true,force:true}); }
