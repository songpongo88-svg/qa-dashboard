import assert from "node:assert/strict";
import {START,END,ROLLOVER,REQUIRED,REQUIRED_TOTAL,phase,profileFor,initialCollection,drawCollection,reserveShare,cancelShare,redeemShare,sellCollection,craftCollection,eligibleCarryover} from "../server/finalCollectionRules.js";
assert.equal(phase(START-1),"hidden");assert.equal(phase(START),"open");assert.equal(phase(END-1),"open");assert.equal(phase(END),"ended");
assert.equal(START,Date.parse("2026-12-03T17:00:00Z"));assert.equal(END,Date.parse("2026-12-30T17:00:00Z"));assert.equal(ROLLOVER,Date.parse("2026-12-31T17:00:00Z"));
const a=profileFor("a"),b=profileFor("b");assert.deepEqual(a,profileFor("a"));assert.notDeepEqual(a,b);for(const w of [a,b]){assert.equal(w.length,49);assert.equal(w.reduce((x,y)=>x+y,0),1000);assert.equal(w[7],3);assert.equal(Math.min(...w),3);assert.equal(w.slice(0,9).reduce((x,y)=>x+y,0),200);assert.deepEqual(w.slice(0,5).sort((a,b)=>a-b),[8,12,18,27,42]);assert.deepEqual([w[5],w[6],w[8]].sort((a,b)=>a-b),[15,30,45])}
let s=initialCollection(),balance=600;
const last=n=>n-1;
assert.throws(()=>drawCollection(s,{username:"a",count:1,balance,now:START-1,random:last}));
assert.throws(()=>drawCollection(s,{username:"a",count:5,balance:4,now:START,random:last}));
for(let i=0;i<120;i++){const x=drawCollection(s,{username:"a",count:5,balance,now:START,random:last});s=x.state;balance=x.balance;assert.equal(x.rewards.length,5)}
assert.equal(balance,0);assert.ok(REQUIRED.every((q,i)=>s.owned[i]>=q));
let t=initialCollection();const before=s.owned[0];s=reserveShare(s,0,START);assert.equal(s.owned[0],before);assert.throws(()=>sellCollection(s,0,before,START));let x=redeemShare(s,t,0,START);assert.equal(x.sender.owned[0],before-1);assert.equal(x.receiver.owned[0],1);s=x.sender;t=x.receiver;
assert.throws(()=>redeemShare(s,t,0,START));s=reserveShare(s,9+39,START);s=cancelShare(s,48,START);assert.equal(s.reserved[48],0);
let sale=initialCollection();sale.owned[10]=5;let result=sellCollection(sale,10,4,START);assert.equal(result.paid,0);assert.equal(result.state.saleUnits,4);result=sellCollection(result.state,10,1,START);assert.equal(result.paid,1);assert.equal(result.state.saleUnits,0);
assert.equal(REQUIRED_TOTAL,21);
let craft=initialCollection();craft.owned.fill(1,0,9);assert.throws(()=>craftCollection(craft,START));REQUIRED.forEach((q,i)=>craft.owned[i]=q);craft=reserveShare(craft,7,START);assert.throws(()=>craftCollection(craft,START));craft=cancelShare(craft,7,START);craft=craftCollection(craft,START);assert.equal(craft.crafted,true);assert.ok(craft.owned.slice(0,9).every(q=>q===0));assert.throws(()=>craftCollection(craft,START));
assert.equal(eligibleCarryover({balance:1250,balanceYear:2026,finalCollection2026Crafted:true},2027),1250);assert.equal(eligibleCarryover({balance:1250,balanceYear:2026},2027),0);assert.equal(eligibleCarryover({balance:1250,balanceYear:2027,finalCollection2026Crafted:true},2027),0);
console.log("PASS Final Collection V10 rules: exact grouped odds, 21-piece guarantee and reserved-stock craft protection");
