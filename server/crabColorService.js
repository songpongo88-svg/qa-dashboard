import {randomInt,randomUUID,createHash} from "node:crypto";
// Reuse existing transactional Sparks Supabase bridge collections. All keys use crab- namespace.
const PLAYER="qa_sparks_fruit_players_v1",BOARD="qa_sparks_fruit_boards",RECEIPT="qa_sparks_fruit_rounds";
export const CRAB_RULES=Object.freeze({fee:2,dailyLimit:2,parts:14,colors:6,memoryMs:10000,paintMs:45000,reward:2,graceMs:5000,rankRewards:Object.freeze([150,120,100,80,50])});
const R=CRAB_RULES,REWARDS=R.rankRewards;
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
const num=x=>Number.isSafeInteger(x)&&x>=0?x:0;
const dayFor=(ms=Date.now())=>new Date(ms+7*3600000).toISOString().slice(0,10);
const sessionHash=s=>createHash("sha256").update(String(s)).digest("hex");
const compare=(a,b)=>b.correct-a.correct||a.elapsedMs-b.elapsedMs||a.achievedAt.localeCompare(b.achievedAt)||a.username.localeCompare(b.username);
const leaders=b=>(Array.isArray(b.rows)?b.rows:[]).filter(x=>x&&typeof x.username==="string"&&Number.isInteger(x.correct)&&x.correct>0&&x.correct<=14&&Number.isInteger(x.elapsedMs)&&typeof x.achievedAt==="string").sort(compare).slice(0,5);
export function crabMonth(ms=Date.now()){
 const d=new Date(ms-4*3600000),y=d.getUTCFullYear(),m=d.getUTCMonth();
 return {key:d.toISOString().slice(0,7),startAt:Date.UTC(y,m,1,4),nextResetAt:new Date(Date.UTC(y,m+1,1,4)).toISOString()};
}
const publicStats=p=>({dailyPlayCount:p.playDay===dayFor()?num(p.dailyPlayCount):0,played:num(p.played),completed:num(p.completed),earned:num(p.earned),best:p.best||null,history:Array.isArray(p.history)?p.history.slice(-10):[]});
export function scoreCrab(target,answer){
 if(!Array.isArray(answer)||answer.length!==R.parts||answer.some(x=>!Number.isInteger(x)||x< -1||x>=R.colors))fail("คำตอบไม่ถูกต้อง",400);
 if(!Array.isArray(target)||target.length!==R.parts||target.some(x=>!Number.isInteger(x)||x<0||x>=R.colors))fail("ข้อมูลโจทย์ไม่ถูกต้อง",503);
 const correct=answer.filter((x,i)=>x===target[i]).length,blank=answer.filter(x=>x===-1).length;
 return {correct,blank,wrong:R.parts-correct-blank,earned:correct*R.reward};
}
export function createCrabColorService(db){
 const {firestoreRequest,readDoc,recordValue,path,updateWrite,createWrite,walletDocumentPath,currentMemberYear,annualEarnedFromWallet,spendableBalance}=db;
 const pp=a=>path(PLAYER,"crab-"+encodeURIComponent(a.username));
 const bp=p=>path(BOARD,"crab-month-"+p.key);
 const rp=id=>path(RECEIPT,"crab-result-"+id);
 const sp=(a,id)=>path(RECEIPT,"crab-start-"+createHash("sha256").update(JSON.stringify([a.username,id])).digest("hex"));
 const history=(a,id)=>path("qa_sparks_wallets",encodeURIComponent(a.username),"history",id);
 const previous=p=>crabMonth(p.startAt-1);
 const monthMeta=(p,old)=>({key:p.key,nextResetAt:p.nextResetAt,previousChampions:old.champions||[],previousPending:Boolean(old.rows?.length&&!old.settledAt),rankRewards:REWARDS});
 async function transact(work){
  for(let retry=0;retry<5;retry++){
   const begin=await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}}),transaction=begin?.transaction;
   if(!transaction)fail("ระบบ Sparks ไม่พร้อมทำธุรกรรม",503);
   let committed=false;
   try{
    const {writes,result}=await work(transaction);
    if(writes.length){await firestoreRequest(":commit","POST",{transaction,writes});committed=true;}
    return result;
   }catch(e){if(["ABORTED","FAILED_PRECONDITION"].includes(e?.firestoreStatus)&&retry<4)continue;throw e;}
   finally{if(!committed)await firestoreRequest(":rollback","POST",{transaction}).catch(()=>{});}
  }
  fail("มีรายการพร้อมกัน กรุณาลองใหม่",409);
 }

 async function data(actor){
  const period=crabMonth();
  const [p,b,old]=await Promise.all([readDoc(pp(actor)),readDoc(bp(period)),readDoc(bp(previous(period)))]);
  return {ok:true,stats:publicStats(recordValue(p)),leaderboard:leaders(recordValue(b)),month:monthMeta(period,recordValue(old))};
 }
 function startResult(round,p,balance){
  return {ok:true,roundId:round.id,species:round.species,target:round.target,startedAt:round.startedAt,memoryEndsAt:round.startedAt+R.memoryMs,endsAt:round.startedAt+R.memoryMs+R.paintMs,stats:publicStats(p),balance,charged:R.fee};
 }
 async function start(body,actor){
  if(typeof body.requestId!=="string"||!/^[a-zA-Z0-9_-]{12,100}$/.test(body.requestId))fail("รหัสเริ่มเกมไม่ถูกต้อง",400);
  return transact(async transaction=>{
   const playerKey=pp(actor),walletKey=walletDocumentPath(actor.username),startKey=sp(actor,body.requestId);
   const [pd,wd,sd]=await Promise.all([readDoc(playerKey,transaction),readDoc(walletKey,transaction),readDoc(startKey,transaction)]);
   const p=recordValue(pd),w=recordValue(wd),now=Date.now(),day=dayFor(now),year=currentMemberYear();
   const balance=spendableBalance(w,year),existing=p.activeRound,session=sessionHash(body.sessionId);
   if(sd){
    if(existing&&existing.requestId===body.requestId&&existing.sessionHash===session&&now<existing.startedAt+R.memoryMs)
     return {writes:[],result:{...startResult(existing,p,balance),alreadyApplied:true}};
    fail("รอบนี้ถูกเริ่มไปแล้ว ไม่ได้หักคะแนนซ้ำ กรุณาเริ่มรอบใหม่หลังหมดเวลา");
   }
   if(existing&&now<existing.startedAt+R.memoryMs+R.paintMs+R.graceMs)fail("มีรอบเกมที่ยังไม่จบ กรุณารอให้หมดเวลาก่อนเริ่มใหม่");
   const plays=p.playDay===day?num(p.dailyPlayCount):0;
   if(plays>=R.dailyLimit)fail("ใช้สิทธิ์เล่นครบ 2 ครั้งวันนี้แล้ว");
   if(!wd||balance<R.fee)fail("ต้องมีอย่างน้อย 2 Sparks เพื่อเริ่มเล่น");
   const period=crabMonth(now);
   if(now+R.memoryMs+R.paintMs+R.graceMs>=Date.parse(period.nextResetAt))fail("กำลังปิดรอบประจำเดือน กรุณาเริ่มใหม่หลัง 11:00 น.");
   const kinds=["mud","blue","fiddler","hermit"],round={id:randomUUID(),requestId:body.requestId,username:actor.username,sessionHash:session,startedAt:now,species:kinds[randomInt(kinds.length)],target:Array.from({length:R.parts},()=>randomInt(R.colors))};
   const at=new Date(now).toISOString(),next={username:actor.username,displayName:String(actor.displayName||actor.username).slice(0,120),activeRound:round,playDay:day,dailyPlayCount:plays+1,played:num(p.played)+1,updatedAt:at};
   return {writes:[updateWrite(playerKey,next,pd),updateWrite(walletKey,{username:actor.username,balance:balance-R.fee,balanceYear:year,totalSpent:num(w.totalSpent)+R.fee,updatedAt:at},wd),
    createWrite(startKey,{username:actor.username,roundId:round.id,createdAt:at}),
    createWrite(history(actor,"crab-entry-"+round.id),{createdAt:at,type:"spend",source:"mini-game-crab-color",title:"Poonoi Color Memory Entry",detail:"ค่าเข้าเกมปูน้อยระบายสี 2 Sparks",amount:-R.fee,balanceAfter:balance-R.fee,performedBy:actor.username,status:"Completed",roundId:round.id})],result:startResult(round,{...p,...next},balance-R.fee)};
  });
 }
 async function finish(body,actor,receivedAt=Date.now()){
  if(typeof body.roundId!=="string"||!/^[a-f0-9-]{36}$/.test(body.roundId))fail("รอบเกมไม่ถูกต้อง",400);
  return transact(async transaction=>{
   const playerKey=pp(actor),walletKey=walletDocumentPath(actor.username),receiptKey=rp(body.roundId);
   const [pd,rd]=await Promise.all([readDoc(playerKey,transaction),readDoc(receiptKey,transaction)]);
   const p=recordValue(pd),round=p.activeRound,receipt=recordValue(rd),session=sessionHash(body.sessionId);
   if(rd){
    if(receipt.username!==actor.username||receipt.sessionHash!==session)fail("รอบเกมไม่ตรงกับบัญชี",403);
    const {sessionHash:_,username:__,...result}=receipt,period=crabMonth();
    const [b,old]=await Promise.all([readDoc(bp(period),transaction),readDoc(bp(previous(period)),transaction)]);
    return {writes:[],result:{ok:true,alreadyApplied:true,result,stats:publicStats(p),leaderboard:leaders(recordValue(b)),month:monthMeta(period,recordValue(old))}};
   }
   if(!round||round.id!==body.roundId||round.username!==actor.username||round.sessionHash!==session)fail("รอบเกมไม่ตรงกับบัญชีหรือหมดอายุ",403);
   const age=receivedAt-round.startedAt;
   if(age<R.memoryMs||age>R.memoryMs+R.paintMs+R.graceMs)fail("หมดเวลาส่งคำตอบหรือยังอยู่ในช่วงจำภาพ");
   const scored=scoreCrab(round.target,body.answer),elapsedMs=Math.min(R.paintMs,age-R.memoryMs);
   // Network time is measured by server arrival, never by an arbitrary client score or timestamp.
   if(elapsedMs<(R.parts-scored.blank)*75)fail("ส่งคำตอบเร็วผิดปกติ กรุณาลองใหม่");
   const period=crabMonth(round.startedAt),boardKey=bp(period),[bd,wd,old]=await Promise.all([readDoc(boardKey,transaction),readDoc(walletKey,transaction),readDoc(bp(previous(period)),transaction)]);
   if(!wd)fail("ไม่พบกระเป๋า Sparks",503);
   const b=recordValue(bd),w=recordValue(wd),now=new Date().toISOString(),year=currentMemberYear(),balance=spendableBalance(w,year)+scored.earned;
   const result={roundId:round.id,species:round.species,target:round.target,answer:body.answer,...scored,elapsedMs,balanceAfter:balance,createdAt:now};
   const candidate={username:actor.username,displayName:String(actor.displayName||actor.username).slice(0,120),correct:scored.correct,elapsedMs,achievedAt:new Date(receivedAt).toISOString()};
   let rows=leaders(b),prior=rows.find(x=>x.username===actor.username);
   const improve=scored.correct>0&&(!prior||compare(candidate,prior)<0)&&!b.settledAt&&Date.now()<Date.parse(period.nextResetAt);
   if(improve)rows=leaders({rows:[...rows.filter(x=>x.username!==actor.username),candidate]});
   const next={activeRound:null,completed:num(p.completed)+1,earned:num(p.earned)+scored.earned,best:!p.best||compare(candidate,p.best)<0?candidate:p.best,history:[...(Array.isArray(p.history)?p.history:[]),{roundId:round.id,species:round.species,correct:scored.correct,elapsedMs,earned:scored.earned,createdAt:now}].slice(-10),updatedAt:now};
   const writes=[updateWrite(playerKey,next,pd),createWrite(receiptKey,{...result,username:actor.username,sessionHash:session})];
   if(improve&&rows.some(x=>x.username===actor.username))writes.push(updateWrite(boardKey,{monthKey:period.key,rows,updatedAt:now},bd));
   if(scored.earned>0){
    writes.push(updateWrite(walletKey,{username:actor.username,balance,balanceYear:year,totalEarned:Math.max(num(w.totalEarned),num(w.firstLogin?.amount))+scored.earned,memberYear:year,memberYearEarned:annualEarnedFromWallet(w,year)+scored.earned,updatedAt:now},wd));
    writes.push(createWrite(history(actor,"crab-reward-"+round.id),{createdAt:now,type:"earn",source:"mini-game-crab-color",title:"Poonoi Color Memory Reward",amount:scored.earned,detail:"ระบายถูก "+scored.correct+" / 14 จุด",balanceAfter:balance,performedBy:actor.username,status:"Completed",roundId:round.id}));
   }
   return {writes,result:{ok:true,result,stats:publicStats({...p,...next}),leaderboard:rows,month:monthMeta(period,recordValue(old))}};
  });
 }
 async function settleMonth(period){
  if(Date.now()<Date.parse(period.nextResetAt))return {monthKey:period.key,status:"not-due"};
  return transact(async transaction=>{
   const key=bp(period),bd=await readDoc(key,transaction),b=recordValue(bd);
   if(!bd)return {writes:[],result:{monthKey:period.key,status:"empty"}};
   if(b.settledAt)return {writes:[],result:{monthKey:period.key,status:"already-settled"}};
   const winners=leaders(b),now=new Date().toISOString(),year=currentMemberYear();
   if(typeof db.canReceiveScheduledAward!=="function")fail("Scheduled award eligibility unavailable",503);
   const checked=await Promise.all(winners.map(async(player,i)=>({player,rank:i+1,eligible:await db.canReceiveScheduledAward(player.username)})));
   const docs=await Promise.all(checked.filter(e=>e.eligible).map(async e=>({...e,walletDoc:await readDoc(walletDocumentPath(e.player.username),transaction),playerDoc:await readDoc(pp(e.player),transaction)})));
   const writes=[],champions=[];
   for(const {player,rank,walletDoc,playerDoc} of docs){
    if(!walletDoc)fail("ไม่พบกระเป๋าของผู้ได้รับรางวัลปูน้อย",503);
    const w=recordValue(walletDoc),p=recordValue(playerDoc),amount=REWARDS[rank-1],balance=spendableBalance(w,year)+amount;
    champions.push({...player,rank,amount,monthKey:period.key,awardedAt:now});
    writes.push(updateWrite(walletDocumentPath(player.username),{username:player.username,balance,balanceYear:year,totalEarned:Math.max(num(w.totalEarned),num(w.firstLogin?.amount))+amount,memberYear:year,memberYearEarned:annualEarnedFromWallet(w,year)+amount,updatedAt:now},walletDoc),
     updateWrite(pp(player),{totalMonthlyAwards:num(p.totalMonthlyAwards)+amount,updatedAt:now},playerDoc),
     createWrite(history(player,"crab-monthly-"+period.key),{createdAt:now,type:"earn",source:"mini-game-crab-color-monthly",title:"Poonoi Color Memory Monthly Top 5",amount,detail:"อันดับ "+rank+" ประจำเดือน "+period.key,balanceAfter:balance,performedBy:"system",status:"Completed",monthKey:period.key,rank}));
   }
   writes.push(updateWrite(key,{settledAt:now,champions,skippedInactive:checked.filter(e=>!e.eligible).map(e=>({username:e.player.username,rank:e.rank}))},bd));
   return {writes,result:{monthKey:period.key,status:champions.length?"awarded":"empty",champions}};
  });
 }
 async function settleMonthly(){
  const active=crabMonth(),results=[];
  let p=previous(active);
  for(let i=0;i<8;i++){if(p.startAt<Date.UTC(2026,10,1,4))break;results.push(await settleMonth(p));p=previous(p);}
  return {status:"checked",results};
 }
 return {data,start,finish,settleMonthly};
}
