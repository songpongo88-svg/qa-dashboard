import assert from "node:assert/strict";
import { createFruitHarvest2027Service } from "../server/fruitHarvest2027Service.js";

const actor={username:"agent-a"},other={username:"agent-b"};
let now=Date.parse("2027-01-01T14:00:00+07:00"),day="2027-01-01",seq=0;
const wp=a=>"qa_sparks_wallets/"+a,ledger=(a,d)=>wp(a)+"/history/fruit-harvest-"+d;
const docs=new Map([[wp(actor.username),{data:{username:actor.username,balance:100,balanceYear:2027,memberYear:2027,memberYearEarned:7,totalEarned:1000},updateTime:"0"}],
 [wp(other.username),{data:{username:other.username,balance:200,balanceYear:2027,memberYear:2027,memberYearEarned:0,totalEarned:200},updateTime:"0"}]]);
const txs=new Map();let rejectCommit=false,lostResponse=false,failOnce=false;
const err=msg=>Object.assign(new Error(msg),{firestoreStatus:"ABORTED"});
const db={
  firestoreRequest:async(endpoint,method,body)=>{
    if(endpoint===":beginTransaction"){const transaction=String(++seq);txs.set(transaction,new Map());return {transaction}}
    if(endpoint===":rollback"){txs.delete(body.transaction);return {}}
    if(endpoint===":commit"){
      const reads=txs.get(body.transaction);assert.ok(reads);
      for(const [p,v] of reads)if((docs.get(p)?.updateTime??null)!==v)throw err("read conflict");
      if(failOnce){failOnce=false;throw err("simulated transient conflict")}
      if(rejectCommit)throw Error("simulated storage failure");
      for(const w of body.writes){const cur=docs.get(w.p);
        if(w.create?!!cur:(cur?.updateTime??null)!==w.version)throw err("write conflict");
      }
      for(const w of body.writes){const data=w.create?w.data:{...(docs.get(w.p)?.data||{}),...w.data};docs.set(w.p,{data:structuredClone(data),updateTime:String(++seq)})}
      txs.delete(body.transaction);
      if(lostResponse){lostResponse=false;throw Error("simulated response lost")}
      return {};
    }
    throw Error("unexpected endpoint");
  },
  readDoc:async(p,tx)=>{const cur=docs.get(p);if(tx)txs.get(tx).set(p,cur?.updateTime??null);return cur?structuredClone(cur):null},
  recordValue:d=>d?.data||{},path:(...p)=>p.join("/"),
  updateWrite:(p,data,s)=>({p,data,version:s?.updateTime??null}),createWrite:(p,data)=>({p,data,create:true}),
  walletDocumentPath:wp,currentMemberYear:()=>2027,annualEarnedFromWallet:w=>w.memberYearEarned||0,spendableBalance:w=>w.balance||0,
};
const svc=createFruitHarvest2027Service(db,{clock:()=>now,rng:(a,b)=>a});
const body=(round,extra={})=>({day,round,...extra});
now-=24*3600000;
assert.equal((await svc.state(actor)).open,false);
await assert.rejects(svc.start(actor,{day:"2026-12-31",round:1}),/วันที่เล่น/);
now+=24*3600000;
await assert.rejects(svc.sell(actor,{day}),/ครบ 3 รอบ/);
failOnce=true;
let s=await svc.start(actor,body(1));assert.equal(s.phase,"playing");const rate=s.prices.mango;
s=await svc.start(actor,body(1));assert.equal(s.prices.mango,rate);
now+=2000;
s=await svc.pick(actor,body(1,{fruitId:"tree0-0-0",x:-2,z:3.5,quality:"rotten",weight:999999,rate:999999,amount:999999}));
assert.equal(s.basket.length,1);assert.equal(s.basket[0].weight,220);assert.equal(s.basket[0].quality,"good");
assert.equal((await svc.pick(actor,body(1,{fruitId:"tree0-0-0",x:-2,z:3.5}))).basket.length,1);
assert.equal((await svc.state(other)).basket.length,0);
await svc.finish(actor,body(1));await assert.rejects(svc.start(actor,body(1)),/เปลี่ยนแปลง/);
now+=1000;s=await svc.start(actor,body(2));assert.notEqual(s.prices.mango,rate);
now+=1000;await svc.pick(actor,body(2,{fruitId:"tree0-0-1",x:-2,z:3.5}));await svc.finish(actor,body(2));
now+=1000;await svc.start(actor,body(3));now+=1000;
await svc.pick(actor,body(3,{fruitId:"tree0-0-2",x:-2,z:3.5}));
now+=31000;s=await svc.state(actor);assert.equal(s.phase,"ready");
assert.equal(s.completed,3);
const before=structuredClone(docs.get(wp(actor.username)));
rejectCommit=true;await assert.rejects(svc.sell(actor,{day,net:1500,username:other.username}),/storage failure/);
assert.deepEqual(docs.get(wp(actor.username)),before);assert.equal(docs.has(ledger(actor.username,day)),false);
rejectCommit=false;lostResponse=true;await assert.rejects(svc.sell(actor,{day}),/response lost/);
const row=docs.get(ledger(actor.username,day)).data;
assert.equal(row.amount,13);assert.equal(row.harvestReceipt.tax,0);assert.equal(row.harvestReceipt.groups.length,3);
assert.equal(docs.get(wp(actor.username)).data.balance,113);assert.equal(docs.get(wp(actor.username)).data.memberYearEarned,20);
assert.equal(docs.get(wp(actor.username)).data.totalEarned,1013);
const retry=await Promise.all([svc.sell(actor,{day}),svc.sell(actor,{day})]);
assert.ok(retry.every(r=>r.alreadyApplied&&r.receipt.net===13));
assert.equal(docs.get(wp(actor.username)).data.balance,113);
assert.equal((await svc.receipt(actor,{day})).receipt.user,actor.username);
await assert.rejects(svc.receipt(other,{day,user:actor.username}),/ไม่พบใบเสร็จ/);
assert.equal((await svc.history(actor)).receipts.length,1);
assert.equal((await svc.history(other,{targetUsername:actor.username})).receipts.length,0);
now+=24*3600000;
assert.equal((await svc.state(actor)).phase,"idle");assert.equal((await svc.history(actor)).receipts.length,1);
assert.equal((await svc.sell(actor,{day})).receipt.net,13);assert.equal(docs.get(wp(actor.username)).data.balance,113);
console.log("PASS authenticated actor isolation, resume, stale/duplicate round and pick, server-owned payout, atomic failure, lost-response replay, ledger, annual points, receipt history and next day");
