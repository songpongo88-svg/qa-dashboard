import { randomInt } from "node:crypto";
import { LAUNCH_DAY, ROUND_LIMIT, CATALOG, localTime, harvestWindowOpen, newHarvestDay, completeExpiredRound, startRound, finishRound, pickFruit, calculateSale } from "./fruitHarvest2027Rules.js";

const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const count=v=>Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):0;
const validDay=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d>=LAUNCH_DAY;
const retryable=e=>["ABORTED","FAILED_PRECONDITION","ALREADY_EXISTS"].includes(e?.firestoreStatus);
const stateKey="fruitHarvest2027";
const indexKey="fruitHarvestReceiptDays";
const days=w=>Array.isArray(w[indexKey])?[...new Set(w[indexKey].filter(validDay))].sort().reverse():[];
const idFor=day=>"fruit-harvest-"+day;
const receiptId=day=>"FH-"+day.replace(/-/g,"");
const compact=f=>({id:f.id,weight:f.weight,quality:f.quality,rate:f.rate,harvestRound:f.round,picked:true});
// Wallet state and ledger use the existing private Sparks document transport.
// No browser-owned identity, storage, amount or receipt is accepted.
export function createFruitHarvest2027Service(db,{clock=()=>Date.now(),rng=randomInt}={}){
  const {firestoreRequest,readDoc,recordValue,path,updateWrite,createWrite,walletDocumentPath,currentMemberYear,annualEarnedFromWallet,spendableBalance}=db;
  const ledgerPath=(actor,day)=>path("qa_sparks_wallets",encodeURIComponent(actor.username),"history",idFor(day));
  const daily=(wallet,now)=>{
    const day=localTime(now).day;
    return wallet[stateKey]?.day===day?completeExpiredRound(wallet[stateKey],now):newHarvestDay(now);
  };
  const view=(wallet,s,now)=>({ok:true,day:s.day,open:harvestWindowOpen(now),launchDay:LAUNCH_DAY,
    opensAt:"14:00",closesAt:"16:00",serverNow:now,completed:s.completed,round:s.round,
    phase:s.phase,deadline:s.deadline,prices:s.prices,previousPrices:s.previousPrices,
    basket:s.basket.map(compact),roundStartCount:s.roundStartCount,x:s.x,z:s.z,
    balance:spendableBalance(wallet,currentMemberYear()),saleId:s.saleId||null,
    available:harvestWindowOpen(now)&&s.completed<ROUND_LIMIT&&s.phase!=="sold"});
  function checkedReceipt(doc,actor,day){
    const row=recordValue(doc),r=row.harvestReceipt;
    if(!doc||row.source!=="mini-game-fruit-harvest"||!r||r.user!==actor.username||
        r.day!==day||r.id!==receiptId(day)||row.amount!==r.net||row.status!=="Completed")
      fail("ไม่พบใบเสร็จที่ยืนยันได้",404);
    return r;
  }
  async function state(actor){
    const now=clock(),wallet=recordValue(await readDoc(walletDocumentPath(actor.username)));
    const s=daily(wallet,now),v=view(wallet,s,now);
    if(s.phase==="sold")v.receipt=checkedReceipt(await readDoc(ledgerPath(actor,s.day)),actor,s.day);
    return v;
  }
  async function history(actor,{beforeDay,limit=10}={}){
    if(beforeDay!==undefined&&!validDay(beforeDay))fail("วันที่ค้นหาไม่ถูกต้อง",400);
    if(!Number.isSafeInteger(limit)||limit<1||limit>20)fail("จำนวนรายการไม่ถูกต้อง",400);
    const w=recordValue(await readDoc(walletDocumentPath(actor.username)));
    const eligible=days(w).filter(d=>!beforeDay||d<beforeDay),page=eligible.slice(0,limit);
    const receipts=await Promise.all(page.map(async d=>checkedReceipt(await readDoc(ledgerPath(actor,d)),actor,d)));
    return {ok:true,receipts,nextBeforeDay:eligible.length>limit?page.at(-1):null};
  }
  async function receipt(actor,{day}={}){
    if(!validDay(day))fail("วันที่ใบเสร็จไม่ถูกต้อง",400);
    return {ok:true,receipt:checkedReceipt(await readDoc(ledgerPath(actor,day)),actor,day)};
  }
  async function mutate(actor,action,body={}){
    const {day,round}=body;
    if(!validDay(day))fail("วันที่เล่นไม่ถูกต้อง",400);
    if(action!=="sell"&&(!Number.isSafeInteger(round)||round<1||round>ROUND_LIMIT))
      fail("รอบการเล่นไม่ถูกต้อง",400);
    // An immutable receipt is returned even if the sale was committed just before
    // a lost HTTP response or the day rolled over; never pay that day twice.
    if(action==="sell"){
      const prior=await readDoc(ledgerPath(actor,day));
      if(prior){
        const r=checkedReceipt(prior,actor,day);
        return {...await state(actor),receipt:r,alreadyApplied:true};
      }
    }
    for(let attempt=0;attempt<5;attempt++){
      const tx=(await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}}))?.transaction;
      if(!tx)fail("ไม่สามารถเริ่มธุรกรรมสวนผลไม้",503);
      let committed=false;
      try{
        const now=clock(),local=localTime(now),wp=walletDocumentPath(actor.username);
        if(local.day!==day)fail("กรุณาโหลดข้อมูลของวันนี้ใหม่");
        if(local.day<LAUNCH_DAY)fail("สวนเปิดวันที่ 1 มกราคม 2027",423);
        const walletDoc=await readDoc(wp,tx),wallet=recordValue(walletDoc),old=daily(wallet,now);
        if(!walletDoc)fail("กรุณาเปิดกระเป๋า QA Sparks ก่อนเล่น",409);
        let next=old,paid=null,updates={};
        if(action==="start"){
          // The intended round prevents stale requests from starting the next round.
          if(old.phase==="playing"&&round===old.round)return view(wallet,old,now);
          if(round!==old.completed+1)fail("รอบการเล่นเปลี่ยนแปลง");
          next=startRound(old,now,rng);
        }else if(action==="pick"){
          const prior=old.basket.find(f=>f.id===body.fruitId&&f.round===round);
          if(prior)return {...view(wallet,old,now),alreadyApplied:true};
          if(round!==old.round)fail("รอบการเล่นเปลี่ยนแปลง");
          // Only the allowed ID and position are forwarded, never extra client data.
          next=pickFruit(old,{fruitId:body.fruitId,x:body.x,z:body.z},now,rng);
        }else if(action==="finish"){
          if(round<=old.completed)return view(wallet,old,now);
          if(old.phase!=="playing"||old.round!==round)fail("รอบการเล่นเปลี่ยนแปลง");
          next=finishRound(old,now);
        }else if(action==="sell"){
          const entry=await readDoc(ledgerPath(actor,day),tx);
          if(entry)return {...view(wallet,old,now),receipt:checkedReceipt(entry,actor,day),alreadyApplied:true};
          if(old.phase!=="ready"||old.completed!==ROUND_LIMIT)fail("ต้องเก็บผลไม้ให้ครบ 3 รอบก่อนขาย");
          const result=calculateSale(old),year=currentMemberYear(),balance=spendableBalance(wallet,year);
          const totalEarned=Math.max(count(wallet.totalEarned),count(wallet.firstLogin?.amount));
          const annual=annualEarnedFromWallet(wallet,year),amount=result.net;
          if(![balance+amount,totalEarned+amount,annual+amount].every(Number.isSafeInteger))fail("ยอด Sparks เกินขอบเขต");
          const iso=new Date(now).toISOString();
          paid={...result,good:result.good.map(compact),bruised:result.bruised.map(compact),rotten:result.rotten.map(compact),
            id:receiptId(day),day,date:iso,createdAt:iso,user:actor.username,round:ROUND_LIMIT,balance:balance+amount};
          next={...old,phase:"sold",saleId:paid.id};
          updates={balance:balance+amount,balanceYear:year,totalEarned:totalEarned+amount,memberYear:year,memberYearEarned:annual+amount,
            [indexKey]:[...new Set([...days(wallet),day])].sort().reverse()};
        }else fail("ไม่รองรับรายการนี้",400);
        // Expired rounds are advanced in memory for read-only state; on the next
        // real mutation the full updated daily state is persisted atomically.
        const patch={username:actor.username,[stateKey]:next,...updates,updatedAt:new Date(now).toISOString()};
        const writes=[updateWrite(wp,patch,walletDoc)];
        if(paid)writes.push(createWrite(ledgerPath(actor,day),{
          createdAt:paid.createdAt,day,type:paid.net?"earn":"event",source:"mini-game-fruit-harvest",
          title:"Fruit Harvest · ขายผลไม้",detail:"ขายผลไม้ครบ 3 รอบ · "+day,
          amount:paid.net,balanceAfter:paid.balance,performedBy:actor.username,status:"Completed",harvestReceipt:paid}));
        await firestoreRequest(":commit","POST",{transaction:tx,writes});
        committed=true;
        const v=view({...wallet,...patch},next,now);
        return paid?{...v,receipt:paid,alreadyApplied:false}:v;
      }catch(e){if(retryable(e)&&attempt<4)continue;throw e}
      finally{if(!committed)await firestoreRequest(":rollback","POST",{transaction:tx}).catch(()=>{})}
    }
    fail("มีการเปลี่ยนแปลงพร้อมกัน กรุณาลองใหม่");
  }
  return {state,history,receipt,start:(a,b)=>mutate(a,"start",b),pick:(a,b)=>mutate(a,"pick",b),
    finish:(a,b)=>mutate(a,"finish",b),sell:(a,b)=>mutate(a,"sell",b)};
}
