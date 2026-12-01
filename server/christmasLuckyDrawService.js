import {randomInt} from "node:crypto";
const START="2026-12-01",END="2026-12-25",COST=2,PRIZE=100,LIMIT=5,SIZE=100,SYMBOLS=12,NEW_RULES="2026-12-02",DAILY_PRIZES=20;
const num=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const dayAt=ms=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(ms));
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const active=day=>day>=START&&day<=END;
const prizeLimit=day=>day>=NEW_RULES?DAILY_PRIZES:1;
export function createChristmasLuckyDrawService(db,{clock=Date.now,random=randomInt}={}){
 const {firestoreRequest,readDoc,recordValue,path,updateWrite,createWrite,walletDocumentPath,currentMemberYear,annualEarnedFromWallet,spendableBalance,listCollection}=db;
 const root="qa_sparks_reward_settings",eventKey=path(root,"christmas-lucky-draw-2026"),boardKey=day=>path(root,"christmas-lucky-draw-2026-shared-"+day);
 const legacyPrefix="christmas-lucky-draw-2026-board-";
 const publicResult=x=>({ticket:x.ticket,symbol:x.symbol,won:x.won===true,createdAt:x.createdAt,username:x.username,displayName:x.displayName||x.username});
 const validResult=x=>x&&Number.isInteger(x.ticket)&&x.ticket>=1&&x.ticket<=SIZE&&Number.isInteger(x.symbol)&&x.symbol>=0&&x.symbol<SYMBOLS&&typeof x.username==="string"&&/^[a-z0-9._-]{1,64}$/.test(x.username);
 const displayName=actor=>String(actor.displayName||actor.username).trim().slice(0,100)||actor.username;
 // Preserve earlier personal-board draws without charging or awarding again.
 async function importLegacy(day,tx){
   if(!listCollection)fail("ไม่สามารถตรวจสอบฉลากเดิมได้",503);
   const listing=await listCollection(root);
   if(listing.truncated)fail("ไม่สามารถตรวจสอบฉลากเดิมได้ครบถ้วน",503);
   const results=[];
   for(const doc of listing.documents||[]){
     const id=String(doc.name||"").split("/").pop();
     if(!id.startsWith(legacyPrefix)||!id.endsWith("-"+day))continue;
     const username=id.slice(legacyPrefix.length,-day.length-1);
     const old=recordValue(await readDoc(path(root,id),tx));
     if(old.day!==day||old.username!==username||!Array.isArray(old.opened)||old.opened.length>LIMIT)fail("ข้อมูลฉลากเดิมไม่ถูกต้อง",503);
     for(const x of old.opened){const entry=publicResult({...x,username,displayName:username});if(!validResult(entry))fail("ข้อมูลฉลากเดิมไม่ถูกต้อง",503);results.push(entry)}
   }
   return results.sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt))||a.username.localeCompare(b.username)||a.ticket-b.ticket);
 }
 const view=(day,wallet,config={},board={},username="")=>{
   const opened=Array.isArray(board.opened)?board.opened.map(publicResult):[],mine=opened.filter(x=>x.username===username),balance=spendableBalance(wallet,currentMemberYear());
   const found=opened.filter(x=>x.won).length,totalPrizes=prizeLimit(day);
   return {ok:true,day,phase:day<START?"upcoming":day>END?"ended":day>=NEW_RULES&&found>=totalPrizes?"sold-out":"open",balance,lucky:Number.isInteger(board.lucky)?board.lucky:day<NEW_RULES&&Number.isInteger(config.lucky)?config.lucky:null,totalPrizes,found,prizesRemaining:Math.max(0,totalPrizes-found),opened,remaining:Math.max(0,LIMIT-mine.length),openedCount:new Set(opened.map(x=>x.ticket)).size,cost:COST,prize:PRIZE,max:LIMIT,size:SIZE,history:mine.flatMap(x=>[{day,ticket:x.ticket,amount:-COST,createdAt:x.createdAt},...(x.won?[{day,ticket:x.ticket,amount:PRIZE,createdAt:x.createdAt}]:[])])};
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
     return view(initialDay,wallet,{}, {},actor.username);
   }
   if(opening&&requestDay!==initialDay)fail("ขึ้นวันใหม่แล้ว กรุณาโหลดแผงฉลากใหม่");
   return transact(async tx=>{
     const day=dayAt(clock());
     if(day!==initialDay||!active(day))fail("ขึ้นวันใหม่แล้ว กรุณาโหลดแผงฉลากใหม่");
     const wp=walletDocumentPath(actor.username),bp=boardKey(day);
     const [wd,cd,bd]=await Promise.all([readDoc(wp,tx),readDoc(eventKey,tx),readDoc(bp,tx)]);
     const modern=day>=NEW_RULES;
     const priorDate=new Date(Date.parse(day+"T00:00:00Z")-86400000).toISOString().slice(0,10);
     const prior=modern&&!bd?recordValue(await readDoc(boardKey(priorDate),tx)):{};
     const wallet=recordValue(wd),now=new Date(clock()).toISOString(),writes=[];
     if(dayAt(Date.parse(now))!==day)fail("ขึ้นวันใหม่แล้ว กรุณาโหลดแผงฉลากใหม่");
     const config=cd?recordValue(cd):{event:"christmas-lucky-draw-2026",lucky:random(SYMBOLS),createdAt:now};
     if(!Number.isInteger(config.lucky)||config.lucky<0||config.lucky>=SYMBOLS)fail("ข้อมูลรูปนำโชคไม่ถูกต้อง",503);
     if(!cd)writes.push(createWrite(eventKey,config));
     let board=bd?recordValue(bd):null;
     if(!board){
       const opened=await importLegacy(day,tx),used=new Set(opened.map(x=>x.ticket)),available=Array.from({length:SIZE},(_,i)=>i+1).filter(n=>!used.has(n));
       const previousWin=opened.find(x=>x.won);
       if(modern){
         const previousLucky=Number.isInteger(prior.lucky)?prior.lucky:config.lucky;
         const lucky=(previousLucky+1+random(SYMBOLS-1))%SYMBOLS;
         const winners=opened.filter(x=>x.won).map(x=>x.ticket);
         if(opened.some(x=>x.won)||available.length<DAILY_PRIZES)fail("ข้อมูลฉลากเดิมไม่ตรงกับกติกาใหม่",503);
         for(let i=0;i<DAILY_PRIZES;i++){const index=random(available.length);winners.push(available.splice(index,1)[0]);}
         board={event:"christmas-lucky-draw-2026",shared:true,day,lucky,winners,opened,createdAt:now};
       }else board={event:"christmas-lucky-draw-2026",shared:true,day,winner:previousWin?previousWin.ticket:available.length?available[random(available.length)]:0,opened,createdAt:now};
     }
     if(board.shared!==true||board.day!==day||(modern?(!Number.isInteger(board.lucky)||board.lucky<0||board.lucky>=SYMBOLS||!Array.isArray(board.winners)||board.winners.length!==DAILY_PRIZES||new Set(board.winners).size!==DAILY_PRIZES||board.winners.some(n=>!Number.isInteger(n)||n<1||n>SIZE)):(!Number.isInteger(board.winner)||board.winner<0||board.winner>SIZE))||!Array.isArray(board.opened)||board.opened.some(x=>!validResult(x)))fail("ข้อมูลแผงฉลากไม่ถูกต้อง",503);
     if(!opening){if(!bd)writes.push(createWrite(bp,board));return {writes,result:view(day,wallet,config,board,actor.username)}}
     const duplicate=board.opened.find(x=>x.ticket===ticket&&x.username===actor.username);
     if(duplicate){if(!bd)writes.push(createWrite(bp,board));return {writes,result:{...view(day,wallet,config,board,actor.username),result:publicResult(duplicate),alreadyApplied:true}}}
     if(modern&&board.opened.filter(x=>x.won).length>=DAILY_PRIZES)fail("รางวัลประจำวันถูกค้นพบครบแล้ว พบกันใหม่วันพรุ่งนี้");
     if(board.opened.some(x=>x.ticket===ticket))fail("ฉลากนี้ถูกผู้เล่นคนอื่นเปิดแล้ว กรุณาเลือกหมายเลขอื่น");
     if(board.opened.filter(x=>x.username===actor.username).length>=LIMIT)fail("ใช้สิทธิ์ครบ 5 ครั้งในวันนี้แล้ว");
     const year=currentMemberYear(),balance=spendableBalance(wallet,year);
     if(year!==2026||!wd||balance<COST)fail("Sparks ไม่เพียงพอ");
     const lucky=modern?board.lucky:config.lucky;
     const won=modern?board.winners.includes(ticket):ticket===board.winner&&!board.opened.some(x=>x.won),symbol=won?lucky:(lucky+1+random(SYMBOLS-1))%SYMBOLS;
     const result={ticket,symbol,won,createdAt:now,username:actor.username,displayName:displayName(actor)};
     const opened=[...board.opened,result],nextBoard={...board,opened,updatedAt:now},afterCost=balance-COST,after=afterCost+(won?PRIZE:0);
     const updates={balance:after,balanceYear:year,totalSpent:num(wallet.totalSpent)+COST,updatedAt:now};
     if(won)Object.assign(updates,{totalEarned:Math.max(num(wallet.totalEarned),num(wallet.firstLogin?.amount))+PRIZE,memberYear:year,memberYearEarned:annualEarnedFromWallet(wallet,year)+PRIZE});
     const ledger=(suffix,data)=>createWrite(wp+"/history/christmas-draw-"+day+"-"+ticket+"-"+suffix,{createdAt:now,source:"christmas-lucky-draw",performedBy:actor.username,status:"Completed",ticket,eventDay:day,...data});
     writes.push(updateWrite(wp,updates,wd),bd?updateWrite(bp,{opened,updatedAt:now},bd):createWrite(bp,nextBoard),
       ledger("entry",{type:"spend",title:"Christmas Lucky Draw",amount:-COST,detail:"เปิดฉลากหมายเลข "+ticket,balanceAfter:afterCost}));
     if(won)writes.push(ledger("reward",{type:"earn",title:"Christmas Lucky Draw Reward",amount:PRIZE,detail:"พบรูปนำโชคประจำกิจกรรม · ฉลาก "+ticket,balanceAfter:after}));
     return {writes,result:{...view(day,{...wallet,...updates},config,nextBoard,actor.username),result,alreadyApplied:false}};
   });
 }
 return {run};
}
