import {randomInt,randomUUID} from "node:crypto";

const ROUND = "qa_sparks_angel_rounds/current";
const ARCHIVES = "qa_sparks_angel_rounds";
const LAUNCH = Date.parse("2026-12-06T00:00:00+07:00");
const COST = 5, COOLDOWN = 5 * 60_000, DAILY_LIMIT = 5;
const FINAL_FIVE = 5, RULES_VERSION = "final-five-v1";
const remainingNumbers = round => {
  const opened=new Set((round.picks||[]).map(p=>p.number));
  return Array.from({length:101},(_,n)=>n).filter(n=>!opened.has(n));
};
// Bangkok calendar days, independent of the server timezone.
const bangkokDay = ms => new Date(ms + 7 * 3600_000).toISOString().slice(0,10);
const picksOnDay = (round,username,day) => (round.picks||[]).filter(p=>p.username===username && Number.isFinite(Date.parse(p.at)) && bangkokDay(Date.parse(p.at))===day).length;
const number = x => Number.isSafeInteger(x) && x >= 0 ? x : 0;
const reject = (message,status=400) => {throw Object.assign(new Error(message),{status});};
const validRequest = x => /^[a-zA-Z0-9_-]{16,100}$/.test(String(x||""));
const isValidNumber = x => typeof x === "number" && Number.isInteger(x) && x>=0 && x<=100;
const cleanUser = s => String(s||"").trim().toLowerCase();
const fmt = n => Math.max(0,Math.floor(Number(n)||0));
const publicState = (round,actor,wallet,admin=false,dailyPlayed=0,now=Date.now()) => {
  const remaining=remainingNumbers(round).length;
  const daily={dailyLimit:DAILY_LIMIT,dailyPlayed,dailyRemaining:Math.max(0,DAILY_LIMIT-dailyPlayed),dailyDate:bangkokDay(now),
    rulesVersion:RULES_VERSION,remainingNumbers:remaining,finalFive:remaining<=FINAL_FIVE};
  if (!round.roundId) return {status:"not-configured",startsAt:new Date(LAUNCH).toISOString(),picks:[],jackpot:0,cooldownUntil:0,...daily};
  const status=round.status==="open" && now<Date.parse(round.startsAt)?"scheduled":round.status;
  const result = {...daily,status,roundId:round.roundId,startsAt:round.startsAt,
    jackpot:number(round.jackpot),picks:(round.picks||[]).map(p=>({number:p.number,bonus:p.bonus,at:p.at})),
    cooldownUntil:Number(wallet.angelLastOpenedAt||0)+COOLDOWN,
    winner:round.status==="finished"?round.winner:null,
    payoutStatus:round.payoutStatus||"",endedAt:round.endedAt||"",
    ownWon:round.winner===actor.username,
    ownLastPlay:(round.picks||[]).filter(p=>p.username===actor.username).slice(-1)[0]||null};
  if(admin){result.angelNumber=round.angelNumber;result.initialAngelNumber=round.initialAngelNumber??round.angelNumber;}
  return result;
};
export function createAngelNumberService(db) {
  const {firestoreRequest,readDoc,recordValue,path,updateWrite,createWrite,walletDocumentPath,
    currentMemberYear,annualEarnedFromWallet,spendableBalance,sparksAngelDirectory}=db;
  const walletHistory=(name,id)=>path("qa_sparks_wallets",encodeURIComponent(name),"history",id);
  async function transact(work){
    for(let attempt=0;attempt<5;attempt++){
      const start=await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}});
      if(!start?.transaction)reject("ไม่สามารถเริ่มธุรกรรม Sparks ได้",503);
      let committed=false;
      try {
        const {writes,result}=await work(start.transaction);
        if(writes.length){await firestoreRequest(":commit","POST",{transaction:start.transaction,writes});committed=true;}
        return result;
      }catch(error){
        if(["ABORTED","FAILED_PRECONDITION"].includes(error?.firestoreStatus)&&attempt<4)continue;
        throw error;
      }finally{
        if(!committed)await firestoreRequest(":rollback","POST",{transaction:start.transaction}).catch(()=>{});
      }
    }
    reject("มีผู้เล่นเปิดหมายเลขพร้อมกัน กรุณาลองใหม่",409);
  }
  // Existing plays before rollout are counted from current and archived rounds.
  // The wallet counter is then maintained atomically with each successful pick.
  async function playedToday(round,wallet,actor,now,transaction=""){
    const day=bangkokDay(now),username=actor.username;
    const current=picksOnDay(round,username,day);
    if(wallet.angelDailyDate===day && Number.isSafeInteger(wallet.angelDailyPlayed) && wallet.angelDailyPlayed>=0)
      return Math.max(current,wallet.angelDailyPlayed);
    const last=Number(wallet.angelLastOpenedAt||0);
    if(!last||bangkokDay(last)!==day||current>=DAILY_LIMIT)return current;
    let total=current,pageToken="";
    do{
      const suffix="?pageSize=200"+(pageToken?"&pageToken="+encodeURIComponent(pageToken):"")+
        (transaction?"&transaction="+encodeURIComponent(transaction):"");
      const page=await firestoreRequest("/"+ARCHIVES+suffix);
      for(const doc of page?.documents||[]){
        const archived=recordValue(doc);
        if(!archived.roundId||archived.roundId===round.roundId||String(doc.name||"").endsWith("/current"))continue;
        total+=picksOnDay(archived,username,day);
      }
      pageToken=page?.nextPageToken||"";
    }while(pageToken);
    return total;
  }
  async function state(actor,admin=false){
    const [snapshot,walletSnap]=await Promise.all([readDoc(ROUND),readDoc(walletDocumentPath(actor.username))]);
    const round=recordValue(snapshot),wallet=recordValue(walletSnap),now=Date.now();
    const dailyPlayed=await playedToday(round,wallet,actor,now);
    return publicState(round,actor,wallet,admin,dailyPlayed,now);
  }
  async function create(body,admin){
    if(!isValidNumber(body.angelNumber))reject("กรุณากำหนดเลขนางฟ้า 0–100");
    return transact(async transaction=>{
      const snap=await readDoc(ROUND,transaction),prev=recordValue(snap),now=Date.now();
      if(prev.roundId&&(prev.status==="open"||prev.status==="finished"&&prev.payoutStatus!=="paid"))
        reject("รอบเดิมยังเปิดอยู่หรือยังจัดสรร Jackpot ไม่เสร็จ",409);
      const roundId=randomUUID(),startsAt=new Date(Math.max(now,LAUNCH)).toISOString();
      const round={roundId,startsAt,angelNumber:body.angelNumber,initialAngelNumber:body.angelNumber,rulesVersion:RULES_VERSION,status:"open",picks:[],jackpot:0,
        createdAt:new Date(now).toISOString(),createdBy:admin.username,payoutStatus:"",winner:"",endedAt:""};
      const writes=[updateWrite(ROUND,round,snap)];
      if(prev.roundId)writes.push(createWrite(path(ARCHIVES,"archive-"+prev.roundId),{...prev,archivedAt:new Date(now).toISOString()}));
      return {writes,result:{ok:true,...publicState(round,admin,{},true)}};
    });
  }
  async function open(body,actor){
    if(actor.username==="songpon")reject("ผู้ดูแลที่กำหนดเลขนางฟ้าไม่สามารถร่วมเล่นรอบนี้ได้",403);
    if(!isValidNumber(body.number)||!validRequest(body.requestId))reject("ข้อมูลหมายเลขหรือรหัสรายการไม่ถูกต้อง");
    if(Date.now()<LAUNCH)reject("เลขนางฟ้าเริ่มกิจกรรมวันที่ 6 ธันวาคม 2569",409);
    return transact(async transaction=>{
      const [roundDoc,walletDoc]=await Promise.all([readDoc(ROUND,transaction),readDoc(walletDocumentPath(actor.username),transaction)]);
      const round=recordValue(roundDoc),wallet=recordValue(walletDoc),now=Date.now();
      const dailyPlayed=await playedToday(round,wallet,actor,now,transaction);
      const previous=(round.picks||[]).find(p=>p.requestId===body.requestId&&p.username===actor.username);
      if(previous)return {writes:[],result:{ok:true,alreadyApplied:true,hit:previous.hit,bonus:previous.bonus,
        jackpot:number(round.jackpot),balance:spendableBalance(wallet),state:publicState(round,actor,wallet,false,dailyPlayed,now)}};
      if(round.status!=="open"||!round.roundId)reject("รอบกิจกรรมยังไม่เปิดหรือสิ้นสุดแล้ว",409);
      // Old clients must reload and show the updated rules before spending.
      if(body.rulesVersion!==RULES_VERSION)reject("กติกาเลขนางฟ้าเปลี่ยนแล้ว กรุณารีเฟรชหน้าเกมก่อนเปิดเลข",409);
      if(now<Date.parse(round.startsAt))reject("รอบนี้ยังไม่ถึงเวลาเริ่ม",409);
      if((round.picks||[]).some(p=>p.number===body.number))reject("หมายเลขนี้ถูกเปิดไปแล้ว กรุณาเลือกเลขอื่น",409);
      if(dailyPlayed>=DAILY_LIMIT)reject("คุณใช้สิทธิ์เปิดเลขนางฟ้าครบ 5 ครั้งแล้ววันนี้ กลับมาเล่นใหม่วันพรุ่งนี้",429);
      if(now < Number(wallet.angelLastOpenedAt||0)+COOLDOWN)reject("กรุณารอให้ครบ Cooldown 5 นาทีก่อนเปิดเลขอีกครั้ง",429);
      const year=currentMemberYear(),balance=spendableBalance(wallet,year);
      if(balance<COST)reject("Sparks ของคุณไม่เพียงพอสำหรับเปิดหมายเลข",409);
      // The seed is mobile until only five unopened numbers remain.
      // On an early match, uniformly move it to another unopened number.
      // During the final five the seed is fixed; the last remaining pick must win.
      const remaining=remainingNumbers(round);
      if(!remaining.includes(round.angelNumber))reject("ข้อมูลเลขนางฟ้าไม่ถูกต้อง กรุณาติดต่อผู้ดูแล",409);
      const hit=remaining.length<=FINAL_FIVE && body.number===round.angelNumber;
      const move=remaining.length>FINAL_FIVE && body.number===round.angelNumber;
      const candidates=move?remaining.filter(n=>n!==body.number):[];
      const nextAngelNumber=move?candidates[randomInt(candidates.length)]:round.angelNumber;
      const bonus=hit?0:randomInt(5,51);
      const nextBalance=balance+(hit?-COST:bonus);
      const nowIso=new Date(now).toISOString(),picks=[...(round.picks||[]),{
        number:body.number,username:actor.username,requestId:body.requestId,
        at:nowIso,bonus,hit}];
      const nextRound={picks,jackpot:number(round.jackpot)+bonus,
        angelNumber:nextAngelNumber,initialAngelNumber:round.initialAngelNumber??round.angelNumber,rulesVersion:RULES_VERSION,
        ...(hit?{status:"finished",winner:actor.username,winnerName:actor.displayName,
          endedAt:nowIso,payoutStatus:"pending"}:{}),updatedAt:nowIso};
      const lifetime=Math.max(number(wallet.totalEarned),number(wallet.firstLogin?.amount));
      const updates={username:actor.username,balance:nextBalance,balanceYear:year,
        totalSpent:number(wallet.totalSpent)+COST,
        totalEarned:lifetime+(hit?0:COST+bonus),
        memberYear:year,memberYearEarned:annualEarnedFromWallet(wallet,year)+bonus,
        angelLastOpenedAt:now,angelDailyDate:bangkokDay(now),angelDailyPlayed:dailyPlayed+1,updatedAt:nowIso};
      const itemBase="angel-"+round.roundId+"-"+body.number;
      const writes=[updateWrite(ROUND,nextRound,roundDoc),updateWrite(walletDocumentPath(actor.username),updates,walletDoc),
        createWrite(walletHistory(actor.username,itemBase+"-fee"),{createdAt:nowIso,type:"spend",
          source:"mini-game-angel-number",title:"Angel Number · ค่าเปิดเลข "+body.number,
          detail:"ค่าเปิดหมายเลข 5 Sparks",amount:-COST,balanceAfter:balance-COST,
          roundId:round.roundId,requestId:body.requestId,performedBy:actor.username,status:"Completed"})];
      if(!hit){
        const receipt={type:"earn",source:"mini-game-angel-number",roundId:round.roundId,
          requestId:body.requestId,performedBy:actor.username,status:"Completed"};
        // One atomic commit: fee, fee refund, bonus, wallet and round.
        writes.push(createWrite(walletHistory(actor.username,itemBase+"-refund"),{
          ...receipt,createdAt:new Date(now+1).toISOString(),
          title:"Angel Number · คืนค่าเปิดเลข "+body.number,
          detail:"คืนค่าเปิด 5 Sparks",amount:COST,balanceAfter:balance}));
        writes.push(createWrite(walletHistory(actor.username,itemBase+"-bonus"),{
          ...receipt,createdAt:new Date(now+2).toISOString(),
          title:"Angel Number · โบนัสสุ่ม",
          detail:"โบนัสสุ่ม "+bonus+" Sparks",amount:bonus,balanceAfter:nextBalance}));
      }
      const full={...round,...nextRound};
      return {writes,result:{ok:true,hit,bonus,refund:hit?0:COST,jackpot:full.jackpot,
        balance:nextBalance,state:publicState(full,actor,{...wallet,...updates},false,dailyPlayed+1,now)}};
    });
  }
  async function friends(actor){
    const round=recordValue(await readDoc(ROUND));
    if(round.status!=="finished"||round.payoutStatus!=="pending"||round.winner!==actor.username)
      reject("เฉพาะผู้ชนะที่ยังไม่ได้รับรางวัลเท่านั้น",403);
    const users=(await sparksAngelDirectory())
      .filter(user=>user.username!==actor.username && user.username!=="songpon")
      .sort((a,b)=>a.displayName.localeCompare(b.displayName,"th"));
    return {ok:true,users};
  }
  async function claim(body,actor){
    const shares=Array.isArray(body.shares)?body.shares:[];
    if(shares.length>10)reject("แบ่งรางวัลได้สูงสุด 10 คน");
    const usernames=new Set(),selected=[];
    let pctTotal=0;
    for(const row of shares){
      const username=cleanUser(row.username),percent=row.percent;
      if(!/^[a-z0-9._-]{1,90}$/.test(username)||username===actor.username||usernames.has(username)
        ||!Number.isInteger(percent)||percent<1||percent>100)reject("ข้อมูลการแบ่งรางวัลไม่ถูกต้อง");
      usernames.add(username);pctTotal+=percent;selected.push({username,percent});
    }
    if(pctTotal>100)reject("เปอร์เซ็นต์ที่แบ่งรวมกันต้องไม่เกิน 100%");
    if(selected.length){
      const allowed=new Set((await sparksAngelDirectory()).map(user=>user.username));
      for(const r of selected)if(!allowed.has(r.username))reject("ผู้รับรางวัลไม่ได้อยู่ในรายชื่อบัญชี Active",403);
    }
    return transact(async transaction=>{
      const roundDoc=await readDoc(ROUND,transaction),round=recordValue(roundDoc);
      if(round.winner!==actor.username)reject("คุณไม่ใช่ผู้ชนะรอบนี้",403);
      if(round.payoutStatus==="paid")return {writes:[],result:{ok:true,alreadyApplied:true,distributed:round.distributed||[]}};
      if(round.status!=="finished"||round.payoutStatus!=="pending")reject("รอบนี้ไม่พร้อมจ่ายรางวัล",409);
      const jackpot=number(round.jackpot),year=currentMemberYear(),now=new Date().toISOString();
      const distribution=selected.map(row=>({username:row.username,percent:row.percent,
        amount:Math.floor(jackpot*row.percent/100)}));
      const toFriends=distribution.reduce((s,x)=>s+x.amount,0);
      distribution.unshift({username:actor.username,percent:100-pctTotal,amount:jackpot-toFriends});
      const rows=await Promise.all(distribution.map(row=>readDoc(walletDocumentPath(row.username),transaction)));
      const writes=[updateWrite(ROUND,{payoutStatus:"paid",distributed:distribution,paidAt:now},roundDoc)];
      distribution.forEach((r,index)=>{
        const snap=rows[index],wallet=recordValue(snap),previous=spendableBalance(wallet,year),next=previous+r.amount;
        if(r.amount>0){
          writes.push(updateWrite(walletDocumentPath(r.username),{
            username:r.username,balance:next,balanceYear:year,totalEarned:Math.max(number(wallet.totalEarned),number(wallet.firstLogin?.amount))+r.amount,
            memberYear:year,memberYearEarned:annualEarnedFromWallet(wallet,year)+r.amount,updatedAt:now},snap));
          writes.push(createWrite(walletHistory(r.username,"angel-jackpot-"+round.roundId+"-"+r.username),{
            createdAt:now,type:"earn",source:"mini-game-angel-jackpot",
            title:"Angel Number · Jackpot",detail:"รางวัลจากเลขนางฟ้า · รอบ "+round.roundId,
            amount:r.amount,balanceAfter:next,roundId:round.roundId,performedBy:actor.username,
            status:"Completed"}));
        }
      });
      return {writes,result:{ok:true,distributed:distribution,jackpot}};
    });
  }
  return {state,create,open,friends,claim};
}
