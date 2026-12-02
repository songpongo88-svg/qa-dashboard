import {randomInt,randomUUID,createHash} from "node:crypto";
// Reuse existing transactional Sparks Supabase bridge collections. All keys use crab- namespace.
const PLAYER="qa_sparks_fruit_players_v1",BOARD="qa_sparks_fruit_boards",RECEIPT="qa_sparks_fruit_rounds";
export const CRAB_RULES=Object.freeze({fee:2,dailyLimit:2,parts:16,colors:12,memoryMs:10000,paintMs:45000,reward:2,graceMs:5000,rankRewards:Object.freeze([150,120,100,80,50])});
const R=CRAB_RULES,REWARDS=R.rankRewards;
export const CRAB_LEVELS=Object.freeze([
 Object.freeze({name:"Normal",colors:6,memoryMs:10000,paintMs:45000,weight:20}),
 Object.freeze({name:"Hard",colors:8,memoryMs:8000,paintMs:40000,weight:40}),
 Object.freeze({name:"Expert",colors:10,memoryMs:6000,paintMs:35000,weight:30}),
 Object.freeze({name:"Master",colors:12,memoryMs:5000,paintMs:30000,weight:10})
]);
export const CRAB_SPECIES=Object.freeze(["mud","blue","fiddler","hermit","spider","king","coconut","christmas","snow","vampire","rainbow","crystal"]);
const oldPalette=[0,1,2,3,4,5];
const config=round=>CRAB_LEVELS.find(l=>l.name===round?.level)||CRAB_LEVELS[0];
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
export function makeCrabChallenge(draw=randomInt(100)){
 if(!Number.isInteger(draw)||draw<0||draw>=100)throw Error("Invalid difficulty draw");
 const level=CRAB_LEVELS.find(l=>(draw-=l.weight)<0);
 const palette=shuffle(Array.from({length:R.colors},(_,i)=>i)).slice(0,level.colors);
 return {species:CRAB_SPECIES[randomInt(CRAB_SPECIES.length)],level:level.name,palette,target:shuffle([...palette,...Array.from({length:R.parts-palette.length},()=>palette[randomInt(palette.length)])])};
}
const partsFor=x=>x?.parts===16?16:14;
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
const num=x=>Number.isSafeInteger(x)&&x>=0?x:0;
const dayFor=(ms=Date.now())=>new Date(ms+7*3600000).toISOString().slice(0,10);
const sessionHash=s=>createHash("sha256").update(String(s)).digest("hex");
const compare=(a,b)=>b.correct*partsFor(a)-a.correct*partsFor(b)||a.elapsedMs-b.elapsedMs||a.achievedAt.localeCompare(b.achievedAt)||a.username.localeCompare(b.username);
const leaders=b=>(Array.isArray(b.rows)?b.rows:[]).filter(x=>x&&typeof x.username==="string"&&Number.isInteger(x.correct)&&x.correct>0&&x.correct<=partsFor(x)&&Number.isInteger(x.elapsedMs)&&typeof x.achievedAt==="string").sort(compare).slice(0,5);
export function crabMonth(ms=Date.now()){
 const d=new Date(ms-4*3600000),y=d.getUTCFullYear(),m=d.getUTCMonth();
 return {key:d.toISOString().slice(0,7),startAt:Date.UTC(y,m,1,4),nextResetAt:new Date(Date.UTC(y,m+1,1,4)).toISOString()};
}
const publicStats=p=>({dailyPlayCount:p.playDay===dayFor()?num(p.dailyPlayCount):0,played:num(p.played),completed:num(p.completed),earned:num(p.earned),best:p.best||null,history:Array.isArray(p.history)?p.history.slice(-10):[]});
export function scoreCrab(target,answer,palette=target?.length===14?oldPalette:Array.from({length:R.colors},(_,i)=>i)){
 const parts=target?.length;
 if(![14,16].includes(parts)||!Array.isArray(target)||target.some(x=>!Number.isInteger(x)||!palette.includes(x)))fail("ข้อมูลโจทย์ไม่ถูกต้อง",503);
 if(!Array.isArray(answer)||answer.length!==parts||answer.some(x=>!Number.isInteger(x)||(x!==-1&&!palette.includes(x))))fail("คำตอบไม่ถูกต้อง",400);
 const correct=answer.filter((x,i)=>x===target[i]).length,blank=answer.filter(x=>x===-1).length;
 return {correct,blank,wrong:parts-correct-blank,earned:correct*R.reward};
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
  const rules=config(round);
  return {ok:true,roundId:round.id,species:round.species,target:round.target,level:rules.name,palette:round.palette||oldPalette,parts:round.target.length,startedAt:round.startedAt,memoryEndsAt:round.startedAt+rules.memoryMs,endsAt:round.startedAt+rules.memoryMs+rules.paintMs,stats:publicStats(p),balance,charged:R.fee};
 }
 async function start(body,actor){
  if(body.gameVersion!==6)fail("เกมอัปเดตแล้ว กรุณารีเฟรชหน้า QA Dashboard ก่อนเริ่มเกม",409);
  if(typeof body.requestId!=="string"||!/^[a-zA-Z0-9_-]{12,100}$/.test(body.requestId))fail("รหัสเริ่มเกมไม่ถูกต้อง",400);
  return transact(async transaction=>{
   const playerKey=pp(actor),walletKey=walletDocumentPath(actor.username),startKey=sp(actor,body.requestId);
   const [pd,wd,sd]=await Promise.all([readDoc(playerKey,transaction),readDoc(walletKey,transaction),readDoc(startKey,transaction)]);
   const p=recordValue(pd),w=recordValue(wd),now=Date.now(),day=dayFor(now),year=currentMemberYear();
   const balance=spendableBalance(w,year),existing=p.activeRound,session=sessionHash(body.sessionId);
   if(sd){
    if(existing&&existing.requestId===body.requestId&&existing.sessionHash===session&&now<existing.startedAt+config(existing).memoryMs)
     return {writes:[],result:{...startResult(existing,p,balance),alreadyApplied:true}};
    fail("รอบนี้ถูกเริ่มไปแล้ว ไม่ได้หักคะแนนซ้ำ กรุณาเริ่มรอบใหม่หลังหมดเวลา");
   }
   if(existing&&now<existing.startedAt+config(existing).memoryMs+config(existing).paintMs+R.graceMs)fail("มีรอบเกมที่ยังไม่จบ กรุณารอให้หมดเวลาก่อนเริ่มใหม่");
   const plays=p.playDay===day?num(p.dailyPlayCount):0;
   if(plays>=R.dailyLimit)fail("ใช้สิทธิ์เล่นครบ 2 ครั้งวันนี้แล้ว");
   if(!wd||balance<R.fee)fail("ต้องมีอย่างน้อย 2 Sparks เพื่อเริ่มเล่น");
   const period=crabMonth(now);
   if(now+R.memoryMs+R.paintMs+R.graceMs>=Date.parse(period.nextResetAt))fail("กำลังปิดรอบประจำเดือน กรุณาเริ่มใหม่หลัง 11:00 น.");
   const round={id:randomUUID(),requestId:body.requestId,username:actor.username,sessionHash:session,startedAt:now,...makeCrabChallenge()};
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
   const age=receivedAt-round.startedAt,rules=config(round),parts=round.target.length;
   if(age<rules.memoryMs||age>rules.memoryMs+rules.paintMs+R.graceMs)fail("หมดเวลาส่งคำตอบหรือยังอยู่ในช่วงจำภาพ");
   const scored=scoreCrab(round.target,body.answer,round.palette||oldPalette),elapsedMs=Math.min(rules.paintMs,age-rules.memoryMs);
   // Network time is measured by server arrival, never by an arbitrary client score or timestamp.
   if(elapsedMs<(parts-scored.blank)*75)fail("ส่งคำตอบเร็วผิดปกติ กรุณาลองใหม่");
   const period=crabMonth(round.startedAt),boardKey=bp(period),[bd,wd,old]=await Promise.all([readDoc(boardKey,transaction),readDoc(walletKey,transaction),readDoc(bp(previous(period)),transaction)]);
   if(!wd)fail("ไม่พบกระเป๋า Sparks",503);
   const b=recordValue(bd),w=recordValue(wd),now=new Date().toISOString(),year=currentMemberYear(),balance=spendableBalance(w,year)+scored.earned;
   const result={roundId:round.id,species:round.species,level:rules.name,parts,target:round.target,answer:body.answer,...scored,elapsedMs,balanceAfter:balance,createdAt:now};
   const candidate={username:actor.username,displayName:String(actor.displayName||actor.username).slice(0,120),correct:scored.correct,parts,level:rules.name,elapsedMs,achievedAt:new Date(receivedAt).toISOString()};
   let rows=leaders(b),prior=rows.find(x=>x.username===actor.username);
   const improve=scored.correct>0&&(!prior||compare(candidate,prior)<0)&&!b.settledAt&&Date.now()<Date.parse(period.nextResetAt);
   if(improve)rows=leaders({rows:[...rows.filter(x=>x.username!==actor.username),candidate]});
   const next={activeRound:null,completed:num(p.completed)+1,earned:num(p.earned)+scored.earned,best:!p.best||compare(candidate,p.best)<0?candidate:p.best,history:[...(Array.isArray(p.history)?p.history:[]),{roundId:round.id,species:round.species,parts,level:rules.name,correct:scored.correct,elapsedMs,earned:scored.earned,createdAt:now}].slice(-10),updatedAt:now};
   const writes=[updateWrite(playerKey,next,pd),createWrite(receiptKey,{...result,username:actor.username,sessionHash:session})];
   if(improve&&rows.some(x=>x.username===actor.username))writes.push(updateWrite(boardKey,{monthKey:period.key,rows,updatedAt:now},bd));
   if(scored.earned>0){
    writes.push(updateWrite(walletKey,{username:actor.username,balance,balanceYear:year,totalEarned:Math.max(num(w.totalEarned),num(w.firstLogin?.amount))+scored.earned,memberYear:year,memberYearEarned:annualEarnedFromWallet(w,year)+scored.earned,updatedAt:now},wd));
    writes.push(createWrite(history(actor,"crab-reward-"+round.id),{createdAt:now,type:"earn",source:"mini-game-crab-color",title:"Poonoi Color Memory Reward",amount:scored.earned,detail:"ระบายถูก "+scored.correct+" / "+parts+" จุด",balanceAfter:balance,performedBy:actor.username,status:"Completed",roundId:round.id}));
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
