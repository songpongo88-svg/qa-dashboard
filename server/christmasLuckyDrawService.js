import {randomInt} from "node:crypto";
const START="2026-12-01",END="2026-12-25",COST=2,PRIZE=100,LIMIT=5,SIZE=100,SYMBOLS=12;
const num=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const dayAt=ms=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(ms));
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const active=day=>day>=START&&day<=END;
export function createChristmasLuckyDrawService(db,{clock=Date.now,random=randomInt}={}){
 const {firestoreRequest,readDoc,recordValue,path,updateWrite,createWrite,walletDocumentPath,currentMemberYear,annualEarnedFromWallet,spendableBalance}=db;
 const root="qa_sparks_reward_settings",eventKey=path(root,"christmas-lucky-draw-2026"),boardKey=(actor,day)=>path(root,"christmas-lucky-draw-2026-board-"+actor.username+"-"+day);
 const view=(day,wallet,config={},board={})=>{
   const opened=Array.isArray(board.opened)?board.opened.map(x=>({ticket:x.ticket,symbol:x.symbol,won:x.won===true,createdAt:x.createdAt})):[],balance=spendableBalance(wallet,currentMemberYear());
   return {ok:true,day,phase:day<START?"upcoming":day>END?"ended":"open",balance,lucky:Number.isInteger(config.lucky)?config.lucky:null,opened,remaining:LIMIT-opened.length,cost:COST,prize:PRIZE,max:LIMIT,size:SIZE,history:opened.flatMap(x=>[{day,ticket:x.ticket,amount:-COST,createdAt:x.createdAt},...(x.won?[{day,ticket:x.ticket,amount:PRIZE,createdAt:x.createdAt}]:[])])};
 };
 async function transact(work){
   for(let attempt=0;attempt<4;attempt++){
     const begin=await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}}),tx=begin?.transaction;
     if(!tx)fail("ไม่สามารถเริ่มรายการ กรุณาลองใหม่",503);
     let committed=false;
     try{const {writes,result}=await work(tx);if(writes.length){await firestoreRequest(":commit","POST",{transaction:tx,writes});committed=true}return result;}
     catch(e){if(["ABORTED","FAILED_PRECONDITION"].includes(e?.firestoreStatus)&&attempt<3)continue;throw e}
     finally{if(!committed)await firestoreRequest(":rollback","POST",{transaction:tx}).catch(()=>{})}
   }
   fail("มีรายการพร้อมกัน กรุณาลองใหม่",409);
 }
 async function run(body,actor){
   if(!/^[a-z0-9._-]{1,64}$/.test(actor.username))fail("บัญชีไม่ถูกต้อง",403);
   const opening=body.action==="christmas-draw-open",requestDay=String(body.day||""),ticket=body.ticket;
   if(opening&&(!Number.isInteger(ticket)||ticket<1||ticket>SIZE))fail("หมายเลขฉลากไม่ถูกต้อง",400);
   const initialDay=dayAt(clock());
   if(!active(initialDay)){
     if(opening)fail("กิจกรรมยังไม่เปิดหรือสิ้นสุดแล้ว");
     const wallet=recordValue(await readDoc(walletDocumentPath(actor.username)));
     return view(initialDay,wallet);
   }
   if(opening&&requestDay!==initialDay)fail("ขึ้นวันใหม่แล้ว กรุณาโหลดแผงฉลากใหม่");
   return transact(async tx=>{
     const day=dayAt(clock());
     if(day!==initialDay||!active(day))fail("ขึ้นวันใหม่แล้ว กรุณาโหลดแผงฉลากใหม่");
     const wp=walletDocumentPath(actor.username),bp=boardKey(actor,day);
     const [wd,cd,bd]=await Promise.all([readDoc(wp,tx),readDoc(eventKey,tx),readDoc(bp,tx)]);
     const wallet=recordValue(wd),now=new Date(clock()).toISOString(),writes=[];
     if(dayAt(Date.parse(now))!==day)fail("ขึ้นวันใหม่แล้ว กรุณาโหลดแผงฉลากใหม่");
     const config=cd?recordValue(cd):{event:"christmas-lucky-draw-2026",lucky:random(SYMBOLS),createdAt:now};
     if(!Number.isInteger(config.lucky)||config.lucky<0||config.lucky>=SYMBOLS)fail("ข้อมูลรูปนำโชคไม่ถูกต้อง",503);
     if(!cd)writes.push(createWrite(eventKey,config));
     const board=bd?recordValue(bd):{event:"christmas-lucky-draw-2026",username:actor.username,day,winner:1+random(SIZE),opened:[],createdAt:now};
     if(board.username!==actor.username||board.day!==day||!Number.isInteger(board.winner)||board.winner<1||board.winner>SIZE||!Array.isArray(board.opened)||board.opened.length>LIMIT)fail("ข้อมูลแผงฉลากไม่ถูกต้อง",503);
     if(!opening){if(!bd)writes.push(createWrite(bp,board));return {writes,result:view(day,wallet,config,board)}}
     const duplicate=board.opened.find(x=>x.ticket===ticket);
     if(duplicate)return {writes:[],result:{...view(day,wallet,config,board),result:{ticket:duplicate.ticket,symbol:duplicate.symbol,won:duplicate.won,createdAt:duplicate.createdAt},alreadyApplied:true}};
     if(board.opened.length>=LIMIT)fail("ใช้สิทธิ์ครบ 5 ครั้งในวันนี้แล้ว");
     const year=currentMemberYear(),balance=spendableBalance(wallet,year);
     if(year!==2026||!wd||balance<COST)fail("Sparks ไม่เพียงพอ");
     const won=ticket===board.winner,symbol=won?config.lucky:(config.lucky+1+random(SYMBOLS-1))%SYMBOLS;
     const result={ticket,symbol,won,createdAt:now};
     const opened=[...board.opened,result],nextBoard={...board,opened,updatedAt:now},afterCost=balance-COST,after=afterCost+(won?PRIZE:0);
     const updates={balance:after,balanceYear:year,totalSpent:num(wallet.totalSpent)+COST,updatedAt:now};
     if(won)Object.assign(updates,{totalEarned:Math.max(num(wallet.totalEarned),num(wallet.firstLogin?.amount))+PRIZE,memberYear:year,memberYearEarned:annualEarnedFromWallet(wallet,year)+PRIZE});
     const ledger=(suffix,data)=>createWrite(wp+"/history/christmas-draw-"+day+"-"+ticket+"-"+suffix,{createdAt:now,source:"christmas-lucky-draw",performedBy:actor.username,status:"Completed",ticket,eventDay:day,...data});
     writes.push(updateWrite(wp,updates,wd),bd?updateWrite(bp,{opened,updatedAt:now},bd):createWrite(bp,nextBoard),
       ledger("entry",{type:"spend",title:"Christmas Lucky Draw",amount:-COST,detail:"เปิดฉลากหมายเลข "+ticket,balanceAfter:afterCost}));
     if(won)writes.push(ledger("reward",{type:"earn",title:"Christmas Lucky Draw Reward",amount:PRIZE,detail:"พบรูปนำโชคประจำกิจกรรม · ฉลาก "+ticket,balanceAfter:after}));
     return {writes,result:{...view(day,{...wallet,...updates},config,nextBoard),result,alreadyApplied:false}};
   });
 }
 return {run};
}
