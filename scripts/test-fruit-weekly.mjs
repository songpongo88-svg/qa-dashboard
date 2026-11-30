import assert from "node:assert/strict";
import {FRUIT_WEEKLY,fruitWeekPeriod,FRUIT_MATCH_FRUITS,matchRankingPeriod,matchThemeAt,MATCH_MONTHLY} from "../src/fruitMatchRules.js";
const first=Date.parse("2026-11-23T04:00:00Z"),week=604800000;
assert.equal(FRUIT_WEEKLY.firstResetAt,first);
assert.equal(FRUIT_WEEKLY.championSparks,100);
assert.equal(fruitWeekPeriod(first-1).key,"legacy");
assert.equal(fruitWeekPeriod(first).key,"2026-11-23");
assert.equal(fruitWeekPeriod(first+week-1).key,"2026-11-23");
assert.equal(fruitWeekPeriod(first+week).key,"2026-11-30");
assert.equal(fruitWeekPeriod(first+6*week).key,"2027-01-04");
assert.equal(new Set(FRUIT_MATCH_FRUITS.map(f=>f.image)).size,12);
assert(FRUIT_MATCH_FRUITS.every(f=>f.image.endsWith(".svg")));
console.log("PASS weekly boundaries, 100 Spark prize and 12 unique fruit assets");

const cut=MATCH_MONTHLY.firstResetAt;
assert.equal(matchRankingPeriod(cut-1).key,"2026-11-30");
assert.equal(matchRankingPeriod(cut-1).nextResetAt,new Date(cut).toISOString());
assert.equal(matchThemeAt(cut-1),"fruit");
assert.equal(matchThemeAt(cut),"cat");
assert.equal(matchRankingPeriod(cut).key,"2026-12");
assert.equal(matchRankingPeriod(Date.parse("2026-12-07T04:00:00Z")).key,"2026-12");
assert.equal(matchThemeAt(Date.parse("2027-01-01T03:59:59Z")),"cat");
assert.equal(matchThemeAt(Date.parse("2027-01-01T04:00:00Z")),"fruit");
assert.equal(matchThemeAt(Date.parse("2027-02-01T04:00:00Z")),"number");
assert.equal(matchThemeAt(Date.parse("2027-03-01T04:00:00Z")),"color");
assert.equal(matchThemeAt(Date.parse("2027-04-01T04:00:00Z")),"cat");
console.log("PASS monthly rollover and November preservation");

const {createFruitMatchService}=await import("../server/fruitMatchService.js");
const NativeDate=Date;
let clock=NativeDate.parse("2026-12-01T04:00:00Z");
class TestDate extends NativeDate {constructor(...a){super(...(a.length?a:[clock]));}static now(){return clock;}}
const docs=new Map(),writes=[];
const boardBase="qa_sparks_fruit_boards/fruit-match-12-v1";
const legacyKey=boardBase+"-week-2026-11-30";
const monthlyKey=boardBase+"-month-2026-12-cat";
const player="qa_sparks_fruit_players_v1/agent",wallet="qa_sparks_wallets/agent";
const row={username:"agent",displayName:"Agent",elapsedMs:3000,moves:12,achievedAt:"2026-11-30T05:00:00Z"};
docs.set(legacyKey,{rows:[row]});docs.set(wallet,{balance:50,totalEarned:50,memberYearEarned:50});
docs.set(player,{username:"agent",totalSparks:0});
const db={
  path:(...parts)=>parts.join("/"),readDoc:async key=>docs.get(key)||null,recordValue:d=>d||{},
  walletDocumentPath:u=>"qa_sparks_wallets/"+u,currentMemberYear:()=>2026,
  annualEarnedFromWallet:w=>w.memberYearEarned||0,spendableBalance:w=>w.balance||0,
  canReceiveScheduledAward:async()=>true,
  updateWrite:(key,value)=>({key,value}),createWrite:(key,value)=>({key,value,create:true}),
  firestoreRequest:async(action,method,payload)=>{
    if(action===":beginTransaction")return {transaction:"test"};
    if(action===":commit")for(const w of payload.writes){
      if(w.create&&docs.has(w.key))throw Error("duplicate ledger");
      docs.set(w.key,{...docs.get(w.key),...w.value});writes.push(w);
    }
    return {};
  }
};
globalThis.Date=TestDate;
try{
  const svc=createFruitMatchService(db);
  await svc.settleWeekly();
  assert.equal(docs.get(wallet).balance,150,"November final weekly champion paid once");
  assert.equal(docs.get(legacyKey).weeklyChampion.amount,100);
  const afterLegacy=writes.length;
  await svc.settleWeekly();assert.equal(writes.length,afterLegacy);
  let active=await svc.data({username:"agent"});assert.equal(active.theme,"cat");assert.equal(active.week.weekKey,"2026-12");assert.deepEqual(active.leaderboard,[]);
  docs.set(monthlyKey,{rows:[{...row,achievedAt:"2026-12-02T05:00:00Z"}]});
  clock=NativeDate.parse("2026-12-07T04:00:00Z");
  active=await svc.data({username:"agent"});assert.equal(active.leaderboard.length,1);assert.equal(active.week.weekKey,"2026-12");
  await svc.settleWeekly();assert.equal(docs.get(wallet).balance,150,"Monday must not pay December champion");
  docs.set(player,{...docs.get(player),playDay:"2026-12-07",dailyPlayCount:2,activeRound:{startedAt:clock}});
  active=await svc.data({username:"agent"});assert.equal(active.stats.dailyPlayCount,2,"abandoned paid starts still count");
  clock=NativeDate.parse("2027-01-01T04:00:00Z");
  await svc.settleWeekly();assert.equal(docs.get(wallet).balance,250,"December champion paid at next month");
  assert.equal(docs.get(monthlyKey).weeklyChampion.amount,100);
  assert(docs.has("qa_sparks_wallets/agent/history/fruit-match-monthly-2026-12-cat"));
  const afterMonthly=writes.length;await svc.settleWeekly();assert.equal(writes.length,afterMonthly);
  active=await svc.data({username:"agent"});assert.equal(active.theme,"fruit");assert.equal(active.week.weekKey,"2027-01");assert.deepEqual(active.leaderboard,[]);
  assert.equal(docs.get(legacyKey).rows.length,1,"legacy leaderboard preserved");
  console.log("PASS mocked settlement: November payout, monthly rollover, daily paid starts, no Monday payout, no duplicate rewards");
}finally{globalThis.Date=NativeDate;}
