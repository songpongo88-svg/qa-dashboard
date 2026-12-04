import {randomInt} from "node:crypto";
import {miningSeasonOpen} from "../src/sparksYearEndRules.mjs";

// Rewards are granted on the server, never selected by the browser.
// Distribution: 60% 1–100, 25% 101–300, 10% 301–750,
// 4% 751–1200 and 1% 1201–1500 Sparks. Every amount is possible.
// Boost: multiply the three high tiers (301+) by 1.5; subtract 7.5 percentage points from the first tier.
export function weightedMiningReward(boosted=false) {
  const tier = randomInt(10000);
  if (tier < (boosted?5250:6000)) return randomInt(1, 101);
  if (tier < (boosted?7750:8500)) return randomInt(101, 301);
  if (tier < (boosted?9250:9500)) return randomInt(301, 751);
  if (tier < (boosted?9850:9900)) return randomInt(751, 1201);
  return randomInt(1201, 1501);
}

const localTime = (ms) => {
  const fields = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms)).map(({type,value}) => [type,value]));
  return {day: fields.year + "-" + fields.month + "-" + fields.day,
    hour: Number(fields.hour), minute: Number(fields.minute)};
};
const count = value => Number.isSafeInteger(Number(value)) && Number(value)>=0 ? Number(value) : 0;
const fail = (message,status=409) => {throw Object.assign(new Error(message),{status});};
const RESTART_DAY = "2026-12-01";
const openingHour = local => local.day===RESTART_DAY?15:14;
const isOpen = local => local.day<="2026-12-31" && local.hour>=openingHour(local) && local.hour<16;
const windowLabel = local => openingHour(local)+":00–16:00";
const DAILY_LIMIT = 3;

export function createMiningService(db,{clock=()=>Date.now(),draw=weightedMiningReward}={}) {
  const {firestoreRequest,readDoc,recordValue,path,updateWrite,createWrite,walletDocumentPath,
    currentMemberYear,annualEarnedFromWallet,spendableBalance}=db;
  const boostOwned = wallet => count(wallet.miningBoostOwned);
  // Purchased units are fungible. Keep tracked IDs to make future refunds exact.
  // Pre-existing balances have no per-purchase IDs; consume those legacy units first.
  const tracked = wallet => Array.isArray(wallet.miningBoostAvailablePurchaseIds)
    ? wallet.miningBoostAvailablePurchaseIds.filter(id=>typeof id==="string"&&/^mining-boost-buy-\d{4}-\d{2}-\d{2}-[123]$/.test(id)): [];
  const purchaseCount = (wallet,day) => wallet.miningBoostBoughtDay===day?count(wallet.miningBoostBoughtCount):0;
  const historyPath = (username,day,round=1) =>
    path("qa_sparks_wallets",encodeURIComponent(username),"history","mining-"+day+(day===RESTART_DAY?"-restart":"")+(round===1?"":"-"+round));
  const daily=(wallet,day)=>{
    if(wallet.miningDailyDay===day && [1,2,3].includes(wallet.miningDailyLimit)){
      const limit=DAILY_LIMIT,used=Math.min(limit,count(wallet.miningDailyUsed));
      return {limit,used,total:count(wallet.miningDailyTotal)};
    }
    // Preserve the already-used round, then allow only the remaining two rounds.
    if(wallet.miningLastDay===day)return {limit:DAILY_LIMIT,used:1,total:count(wallet.miningLastAmount)};
    return {limit:0,used:0,total:0};
  };
  const view=(wallet,local)=>{
    const d=daily(wallet,local.day),remaining=Math.max(0,d.limit-d.used);
    return {ok:true,day:local.day,open:isOpen(local),claimedToday:d.limit>0&&remaining===0,
      dailyLimit:d.limit,used:d.used,remaining,amount:d.total,available:isOpen(local)&&remaining>0,
      opensAt:openingHour(local)+":00",closesAt:"16:00",timeZone:"Asia/Bangkok",minReward:1,maxReward:1500,
      boostOwned:boostOwned(wallet),boostBoughtToday:purchaseCount(wallet,local.day),boostPrice:25,seasonClosed:local.day>"2026-12-31"||(local.day==="2026-12-31"&&local.hour>=16),
      balance:spendableBalance(wallet,currentMemberYear())};
  };

  async function state(actor,{allocate=true}={}) {
    const local=localTime(clock()),walletPath=walletDocumentPath(actor.username);
    const initial=recordValue(await readDoc(walletPath));
    if(!allocate||!isOpen(local)||(initial.miningDailyDay===local.day&&initial.miningDailyLimit===DAILY_LIMIT))return view(initial,local);
    for(let attempt=0;attempt<5;attempt++){
      const transaction=(await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}}))?.transaction;
      if(!transaction)fail("ไม่สามารถตรวจสอบสิทธิ์ขุดได้",503);
      let committed=false;
      try{
        const current=localTime(clock()),doc=await readDoc(walletPath,transaction),wallet=recordValue(doc);
        if(!isOpen(current)||(wallet.miningDailyDay===current.day&&wallet.miningDailyLimit===DAILY_LIMIT))return view(wallet,current);
        // Upgrade the day's old entitlement without erasing used rounds or rewards.
        // If no current-day allocation exists, reconcile the legacy round ledger first.
        let d=daily(wallet,current.day);
        if(wallet.miningDailyDay!==current.day||![1,2,3].includes(wallet.miningDailyLimit)){
          const histories=await Promise.all([1,2,3].map(round=>readDoc(historyPath(actor.username,current.day,round),transaction)));
          const used=histories.reduce((last,doc,index)=>doc?index+1:last,0);
          const total=histories.reduce((sum,doc)=>sum+count(recordValue(doc).amount),0);
          d={limit:DAILY_LIMIT,used:Math.max(d.used,used),total:Math.max(d.total,total)};
        }
        d={...d,limit:DAILY_LIMIT};
        const fields={username:actor.username,miningDailyDay:current.day,miningDailyLimit:d.limit,miningDailyUsed:d.used,miningDailyTotal:d.total};
        await firestoreRequest(":commit","POST",{transaction,writes:[updateWrite(walletPath,fields,doc)]});
        committed=true;return view({...wallet,...fields},current);
      }catch(error){if(["ABORTED","FAILED_PRECONDITION"].includes(error?.firestoreStatus)&&attempt<4)continue;throw error;}
      finally{if(!committed)await firestoreRequest(":rollback","POST",{transaction}).catch(()=>{});}
    }
    fail("ไม่สามารถตรวจสอบสิทธิ์ขุดได้ กรุณาลองใหม่");
  }

  async function buyBoost(actor) {
    if(!miningSeasonOpen(clock()))fail("สิ้นสุดการจำหน่าย Mining Lucky Boost แล้ว",423);
    for(let attempt=0;attempt<5;attempt++){
      const begun=await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}});
      const transaction=begun?.transaction;
      if(!transaction)fail("ไม่สามารถเริ่มรายการซื้อ Item ได้",503);
      let committed=false;
      try{
        const now=clock(),local=localTime(now),walletPath=walletDocumentPath(actor.username);
        if(!miningSeasonOpen(now))fail("สิ้นสุดการจำหน่าย Mining Lucky Boost แล้ว",423);
        const walletDoc=await readDoc(walletPath,transaction),wallet=recordValue(walletDoc);
        const bought=purchaseCount(wallet,local.day);
        if(bought>=3)fail("วันนี้ซื้อ Mining Lucky Boost ครบ 3 ครั้งแล้ว");
        const year=currentMemberYear(),balance=spendableBalance(wallet,year);
        if(balance<25)fail("Sparks ไม่เพียงพอสำหรับซื้อ Item");
        const owned=boostOwned(wallet),after=balance-25,iso=new Date(now).toISOString();
        const purchaseId="mining-boost-buy-"+local.day+"-"+(bought+1);
        const itemPath=path("qa_sparks_wallets",encodeURIComponent(actor.username),"history",purchaseId);
        await firestoreRequest(":commit","POST",{transaction,writes:[
          updateWrite(walletPath,{username:actor.username,balance:after,balanceYear:year,
            totalSpent:count(wallet.totalSpent)+25,rewardOrders:count(wallet.rewardOrders)+1,
            miningBoostOwned:owned+1,miningBoostAvailablePurchaseIds:[...tracked(wallet),purchaseId],miningBoostBoughtDay:local.day,
            miningBoostBoughtCount:bought+1,updatedAt:iso},walletDoc),
          createWrite(itemPath,{createdAt:iso,type:"spend",source:"mining-boost-purchase",
            rewardId:"mining-lucky-boost",title:"Mining Lucky Boost +50% · ซื้อ Item",
            amount:-25,balanceAfter:after,quantity:1,inventoryAfter:owned+1,
            performedBy:actor.username,status:"Completed"}),
        ]});
        committed=true;
        return {ok:true,owned:owned+1,boughtToday:bought+1,balance:after};
      }catch(error){
        if(["ABORTED","FAILED_PRECONDITION"].includes(error?.firestoreStatus)&&attempt<4)continue;
        throw error;
      }finally{if(!committed)await firestoreRequest(":rollback","POST",{transaction}).catch(()=>{});}
    }
    fail("มีรายการซื้อเกิดขึ้นพร้อมกัน กรุณาลองใหม่");
  }

  async function dig(actor,{useBoost=false,day,round}={}) {
    if(!miningSeasonOpen(clock()))fail("กิจกรรมเหมืองคริสตัลสิ้นสุดแล้ว",423);
    const opening=localTime(clock());
    if(!isOpen(opening))fail("เหมืองเปิดให้ขุดเวลา "+windowLabel(opening)+" น. ตามเวลาไทยเท่านั้น");
    for(let attempt=0;attempt<5;attempt++){
      const started=await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}});
      const transaction=started?.transaction;
      if(!transaction)fail("ไม่สามารถเริ่มธุรกรรมขุดเหมืองได้",503);
      let committed=false;
      try {
        const now=clock(),local=localTime(now);
        if(!miningSeasonOpen(now))fail("กิจกรรมเหมืองคริสตัลสิ้นสุดแล้ว",423);
        if(!isOpen(local))fail("หมดเวลาขุดเหมืองวันนี้แล้ว");
        const walletPath=walletDocumentPath(actor.username);
        if(day!==local.day||!Number.isSafeInteger(round)||round<1||round>DAILY_LIMIT)fail("กรุณาโหลดสิทธิ์ขุดล่าสุดก่อนเริ่มขุด");
        const entryPath=historyPath(actor.username,local.day,round);
        const [walletDoc,historyDoc]=await Promise.all([readDoc(walletPath,transaction),readDoc(entryPath,transaction)]);
        const wallet=recordValue(walletDoc),history=recordValue(historyDoc),d=daily(wallet,local.day);
        if(historyDoc&&round<=d.used)return {...view(wallet,local),alreadyApplied:true,reward:count(history.amount),boostUsed:false};
        if(!d.limit||round!==d.used+1||round>d.limit||historyDoc)fail("สิทธิ์ขุดเปลี่ยนแปลง กรุณาโหลดข้อมูลล่าสุด");
        const boosted=useBoost===true;
        if(boosted && boostOwned(wallet)<1)fail('ไม่มี Mining Lucky Boost พร้อมใช้งาน');
        const queue=tracked(wallet);
        const legacyOwned=boostOwned(wallet)-queue.length;
        const usedPurchaseId=boosted&&legacyOwned<=0?queue[0]||"": "";
        const amount=draw(boosted);
        if(!Number.isSafeInteger(amount)||amount<1||amount>1500)
          fail("Mining reward generator rejected invalid amount",500);
        const year=currentMemberYear();
        const balance=spendableBalance(wallet,year);
        const totalEarned=Math.max(count(wallet.totalEarned),count(wallet.firstLogin?.amount));
        const earned=annualEarnedFromWallet(wallet,year);
        if(![balance+amount,totalEarned+amount,earned+amount].every(Number.isSafeInteger))
          fail("ยอด Sparks เกินขอบเขตที่รองรับ",409);
        const iso=new Date(now).toISOString();
        const writes=[
          updateWrite(walletPath,{
            username:actor.username,balance:balance+amount,balanceYear:year,
            totalEarned:totalEarned+amount,memberYear:year,
            memberYearEarned:earned+amount,
            miningLastDay:local.day,miningLastAmount:amount,miningDailyDay:local.day,miningDailyLimit:d.limit,miningDailyUsed:round,miningDailyTotal:d.total+amount,
            ...(boosted?{
              miningBoostOwned:boostOwned(wallet)-1,
              miningBoostAvailablePurchaseIds:usedPurchaseId?queue.slice(1):queue,
            }:{}),updatedAt:iso,
          },walletDoc),
          createWrite(entryPath,{
            createdAt:iso,type:"earn",source:"mini-game-mining",
            title:"Sparks Mining · ขุดเหมืองแร่",
            detail:"ขุดเหมืองประจำวันที่ "+local.day+(local.day===RESTART_DAY?" (รอบใหม่ 15:00)":"")+" รับ "+amount+" Sparks",
            day:local.day,round,amount,boostUsed:boosted,boostPurchaseId:usedPurchaseId,boostRate:boosted?40:0,
            ...(boosted?{rewardId:"mining-lucky-boost",inventoryAfter:boostOwned(wallet)-1}:{}),balanceAfter:balance+amount,
            performedBy:actor.username,status:"Completed",
          }),
        ];
        await firestoreRequest(":commit","POST",{transaction,writes});
        committed=true;
        return {...view({...wallet,balance:balance+amount,balanceYear:year,miningDailyDay:local.day,miningDailyLimit:d.limit,miningDailyUsed:round,miningDailyTotal:d.total+amount,miningBoostOwned:boostOwned(wallet)-(boosted?1:0)},local),alreadyApplied:false,reward:amount,boostUsed:boosted,balance:balance+amount};
      }catch(error){
        if(["ABORTED","FAILED_PRECONDITION"].includes(error?.firestoreStatus)&&attempt<4)
          continue;
        throw error;
      }finally {
        if(!committed)await firestoreRequest(":rollback","POST",{transaction}).catch(()=>{});
      }
    }
    fail("มีรายการขุดเหมืองเกิดขึ้นพร้อมกัน กรุณาลองอีกครั้ง");
  }
  return {state,dig,buyBoost};
}
