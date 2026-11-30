import assert from "node:assert/strict";
import {RULES,SYMBOLS,newGame,advance,nextDate,openTicket,bangkokDate} from "../public/games/christmas-lucky-draw/rules.mjs";
const zero=()=>0;
let s=newGame(zero);
assert.equal(s.lucky,0);assert.equal(s.winner,1);
const win=openTicket(s,1,zero);s=win.state;assert.equal(win.result.won,true);assert.equal(s.balance,218);assert.deepEqual(s.history.map(x=>x.amount),[-2,100]);
assert.throws(()=>openTicket(s,1,zero),/เปิดแล้ว/);
for(let n=2;n<=5;n++){const o=openTicket(s,n,zero);assert.equal(o.result.won,false);assert.notEqual(o.result.symbol,s.lucky);s=o.state}
assert.equal(s.balance,210);assert.equal(s.opened.length,5);assert.throws(()=>openTicket(s,6,zero),/ครบ/);
const next=advance(s,nextDate(s.day),()=>99);assert.equal(next.day,"2026-12-02");assert.equal(next.winner,100);assert.equal(next.opened.length,0);assert.equal(next.lucky,s.lucky);assert.equal(next.balance,s.balance);assert.equal(next.history.length,6);
assert.equal(advance(next,next.day),next);assert.throws(()=>advance(next,s.day));
assert.throws(()=>openTicket({...next,balance:1},1),/ไม่เพียงพอ/);
assert.throws(()=>openTicket({...next,day:"2026-12-26"},1),/สิ้นสุด/);
assert.throws(()=>openTicket(next,101));assert.throws(()=>openTicket(next,0));
assert.equal(bangkokDate(new Date("2026-11-30T17:00:00Z")),"2026-12-01");
assert.equal(SYMBOLS.length,12);assert.equal(RULES.size,100);
console.log("PASS Christmas Lucky Draw preview: one winner, 2 cost, 100 award, daily 5, no duplicate, retained history, daily board reset, balance guard, Bangkok boundary and end date");
