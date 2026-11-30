import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { FRUIT_MATCH, FRUIT_WEEKLY, MATCH_MONTHLY, MATCH_THEMES, matchThemeAt, matchRankingPeriod, matchMonthPeriod, fruitWeekPeriod, compareFruitRecords, replayFruitRound } from "../src/fruitMatchRules.js";

const COLLECTION = "qa_sparks_fruit_players_v1";
const BOARD_COLLECTION = "qa_sparks_fruit_boards";
const RECEIPTS = "qa_sparks_fruit_rounds";
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const reject = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const sessionHash = session => createHash("sha256").update(String(session)).digest("hex");
function signingKey() {
  const secret = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!secret) reject("ระบบยังไม่พร้อมเริ่มเกม กรุณาลองใหม่ภายหลัง", 503);
  return createHash("sha256").update("qa-fruit-round-v1|" + secret).digest();
}
function ticket(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return encoded + "." + createHmac("sha256", signingKey()).update(encoded).digest("base64url");
}
function readTicket(value, actor, session) {
  if (typeof value !== "string" || value.length > 2500) reject("ไม่พบรอบเกมที่ถูกต้อง");
  const parts = value.split(".");
  if (parts.length !== 2) reject("รอบเกมไม่ถูกต้อง");
  const actual = Buffer.from(parts[1], "base64url");
  const expected = createHmac("sha256", signingKey()).update(parts[0]).digest();
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) reject("รอบเกมไม่ถูกต้อง", 403);
  let data;
  try { data = JSON.parse(Buffer.from(parts[0], "base64url").toString()); } catch { reject("รอบเกมไม่ถูกต้อง"); }
  if (data.version !== FRUIT_MATCH.version || data.username !== actor.username || data.sessionHash !== sessionHash(session)
      || !/^[a-f0-9-]{36}$/.test(data.id) || !Number.isSafeInteger(data.startedAt)) reject("รอบเกมไม่ตรงกับบัญชีที่เข้าสู่ระบบ", 403);
  return data;
}
const today = () => new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
// Preserve legacy counters, but never treat a stale day flag as earned plays.
const dayFor = value => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
function verifiedRewards(stats,date=today()) {
  const history=Array.isArray(stats.history)?stats.history:[];
  const actual=history.filter(row=>row?.won&&number(row.earned)>0&&row.createdAt&&dayFor(row.createdAt)===date).length;
  const recorded=stats.rewardDay===date?number(stats.dailyRewardCount):0;
  // The original service caps this at 2/day, so all today's awards must remain within the last ten receipts.
  return recorded>actual?actual:recorded;
}
function effectivePlays(stats,date=today()) {
  if(stats.playDay!==date)return verifiedRewards(stats,date);
  // In monthly rounds, each paid start counts even if the player abandons it.
  // Keep the pre-cutover recovery behavior untouched.
  if(matchRankingPeriod().kind==="monthly")return Math.max(number(stats.dailyPlayCount),verifiedRewards(stats,date));
  const completedToday=(Array.isArray(stats.history)?stats.history:[])
    .filter(row=>row?.createdAt&&dayFor(row.createdAt)===date).length;
  const active=stats.activeRound&&dayFor(stats.activeRound.startedAt)===date?1:0;
  return Math.min(number(stats.dailyPlayCount),completedToday+active);
}
// One-off, time-bounded recovery for incomplete starts during the 20 Nov matching-game maintenance.
const maintenanceStart=Date.parse("2026-11-20T15:00:00Z");
const maintenanceEnd=Date.parse("2026-11-21T00:00:00Z");
function recoverableRound(stats) {
  const round=stats.activeRound;
  return round && Number.isSafeInteger(round.startedAt)
    && round.startedAt>=maintenanceStart && round.startedAt<maintenanceEnd
    && Date.now()>=round.startedAt+FRUIT_MATCH.durationMs+5000
    && /^[a-f0-9-]{36}$/.test(String(round.id||"")) ? round : null;
}
const themes=Object.keys(MATCH_THEMES);
const validTheme=value=>themes.includes(value)?value:matchThemeAt();
const themeStats=(stats,theme)=> {
  if(stats.byTheme?.[theme])return stats.byTheme[theme];
  if(theme!=="fruit")return {};
  return {played:stats.played,wins:stats.wins,completed:stats.completed,best:stats.best||null,
    history:Array.isArray(stats.history)?stats.history.filter(row=>!row.theme||row.theme==="fruit").slice(-10):[],
    totalSparks:stats.totalSparks};
};
function publicStats(stats,theme=matchThemeAt()) {
  const t=themeStats(stats,theme);
  return {
    played: number(t.played), wins: number(t.wins), completed: number(t.completed),
    best: t.best || null, history: Array.isArray(t.history) ? t.history.slice(-10) : [],
    dailyRewardCount: verifiedRewards(stats),
    dailyPlayCount: effectivePlays(stats),
    playDay: today(), totalSparks: number(t.totalSparks), rewardDay: today(), recoveryAvailable:Boolean(recoverableRound(stats)),
  };
}
function rows(board) {
  return (Array.isArray(board.rows) ? board.rows : []).filter(row => row && typeof row.username === "string"
    && Number.isSafeInteger(row.elapsedMs) && Number.isSafeInteger(row.moves)).sort(compareFruitRecords).slice(0,100);
}

export function createFruitMatchService(db) {
  const { firestoreRequest, readDoc, recordValue, path, updateWrite, createWrite, walletDocumentPath,
    currentMemberYear, annualEarnedFromWallet, spendableBalance } = db;
  const playerPath = actor => path(COLLECTION, actor.username);
  const boardPath=(p,theme="fruit")=>path(BOARD_COLLECTION,(p.index<0?FRUIT_MATCH.version:FRUIT_MATCH.version+(p.kind==="monthly"?"-month-":"-week-")+p.key)+(theme==="fruit"?"":"-"+theme));
  const previousPeriod=p=>p.kind==="monthly"?matchRankingPeriod(Date.parse(p.startAt)-1):p.index>0?matchRankingPeriod(FRUIT_WEEKLY.firstResetAt+(p.index-1)*FRUIT_WEEKLY.weekMs):null;
  const meta=(p,prev,theme)=>({theme,kind:p.kind,activeTheme:matchThemeAt(),weekKey:p.key,startAt:p.startAt,nextResetAt:p.nextResetAt,
    previousChampion:prev?.weeklyChampion||null,previousPending:Boolean(prev?.rows?.length&&!prev?.settledAt),
    championSparks:FRUIT_WEEKLY.championSparks});
  async function transact(work) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const begin = await firestoreRequest(":beginTransaction", "POST", { options: {readWrite:{}} });
      if (!begin?.transaction) reject("ไม่สามารถบันทึกเกมได้ กรุณาลองอีกครั้ง", 503);
      let committed = false;
      try {
        const { writes, result } = await work(begin.transaction);
        if (writes.length) { await firestoreRequest(":commit", "POST", {transaction:begin.transaction,writes}); committed = true; }
        return result;
      } catch (error) {
        if (["ABORTED","FAILED_PRECONDITION"].includes(error?.firestoreStatus) && attempt < 3) continue;
        throw error;
      } finally {
        if (!committed) await firestoreRequest(":rollback", "POST", {transaction:begin.transaction}).catch(() => {});
      }
    }
    reject("มีการบันทึกพร้อมกัน กรุณาลองใหม่", 409);
  }
  async function data(actor,requestedTheme) {
    const theme=validTheme(requestedTheme),period=matchRankingPeriod(),previous=previousPeriod(period);
    const [statsDoc,boardDoc,lastDoc]=await Promise.all([readDoc(playerPath(actor)),readDoc(boardPath(period,theme)),
      previous?readDoc(boardPath(previous,theme)):Promise.resolve(null)]);
    return {theme,stats:publicStats(recordValue(statsDoc),theme),leaderboard:rows(recordValue(boardDoc)),
      week:meta(period,recordValue(lastDoc),theme)};
  }
  async function start(body, actor) {
    if (!/^[a-zA-Z0-9_-]{12,100}$/.test(String(body.requestId || ""))) reject("รหัสเริ่มเกมไม่ถูกต้อง");
    return transact(async transaction => {
      const docPath = playerPath(actor), walletKey=walletDocumentPath(actor.username);
      const [snap,walletDoc]=await Promise.all([readDoc(docPath,transaction),readDoc(walletKey,transaction)]);
      const stats=recordValue(snap),wallet=recordValue(walletDoc);
      const now = Date.now(), previous = stats.activeRound;
      let round;
      if (previous?.requestId === body.requestId && previous.sessionHash === sessionHash(body.sessionId)
          && now >= previous.startedAt && now - previous.startedAt < FRUIT_MATCH.durationMs) round = previous;
      if (round) return {writes:[],result:{token:ticket(round),deck:round.deck,theme:round.theme||"fruit",numbers:round.numbers||[],stats:publicStats(stats,round.theme||"fruit")}};
      if (recoverableRound(stats)) reject("พบรอบเกมค้างระหว่างปรับปรุงระบบ กรุณากดคืน 1 Spark และสิทธิ์เล่นก่อนเริ่มใหม่",409);
      if (previous && now - previous.startedAt < 1000) reject("กรุณารอสักครู่ก่อนเริ่มรอบใหม่", 429);
      const date=today();
      const dailyPlayCount=effectivePlays(stats,date);
      if (dailyPlayCount>=FRUIT_MATCH.dailyPlayLimit) reject("ครบสิทธิ์เล่นเกมจับคู่ 2 ครั้งวันนี้แล้ว กรุณาเล่นอีกครั้งวันถัดไป",409);
      const year=currentMemberYear(),balance=spendableBalance(wallet,year);
      if (!walletDoc || balance<FRUIT_MATCH.entryFee) reject("Sparks ไม่เพียงพอ ต้องมีอย่างน้อย 1 Spark เพื่อเริ่มเล่น",409);
      const period=matchRankingPeriod(now);
      if((period.kind==="monthly"||Date.parse(period.nextResetAt)===MATCH_MONTHLY.firstResetAt)&&now+FRUIT_MATCH.durationMs+5000>=Date.parse(period.nextResetAt)) reject("กำลังปิดรอบการแข่งขัน กรุณาเริ่มเกมหลัง 11:00 น.",409);
      const theme=matchThemeAt(now);
      const numbers=[];
      if(theme==="number"){const pool=Array.from({length:90},(_,i)=>i+10);
        for(let i=pool.length-1;i>0;i--){const j=randomInt(i+1);[pool[i],pool[j]]=[pool[j],pool[i]];}
        numbers.push(...pool.slice(0,FRUIT_MATCH.pairs));}
      const deck = Array.from({length:FRUIT_MATCH.pairs*2},(_,index)=>index % FRUIT_MATCH.pairs);
      for (let i=deck.length-1;i>0;i--) { const j=randomInt(i+1); [deck[i],deck[j]]=[deck[j],deck[i]]; }
      round = {version:FRUIT_MATCH.version,id:randomUUID(),username:actor.username,sessionHash:sessionHash(body.sessionId),
        requestId:body.requestId,startedAt:now,deck,theme,numbers};
      const previousTheme=themeStats(stats,theme);
      const byTheme={fruit:themeStats(stats,"fruit"),...(stats.byTheme||{}),
        [theme]:{...previousTheme,played:number(previousTheme.played)+1}};
      const updates = {username:actor.username,displayName:actor.displayName.slice(0,120),played:number(stats.played)+1,byTheme,
        activeRound:round,playDay:date,dailyPlayCount:dailyPlayCount+1,updatedAt:new Date(now).toISOString()};
      const nextBalance=balance-FRUIT_MATCH.entryFee;
      const writes=[
        updateWrite(docPath,updates,snap),
        updateWrite(walletKey,{username:actor.username,balance:nextBalance,balanceYear:year,updatedAt:new Date(now).toISOString()},walletDoc),
        createWrite(path("qa_sparks_wallets",encodeURIComponent(actor.username),"history","fruit-match-entry-"+round.id),{
          createdAt:new Date(now).toISOString(),type:"spend",source:"mini-game-fruit-match",title:period.kind==="monthly"?"Monthly Matching Entry":"Weekly Matching Entry",
          amount:-FRUIT_MATCH.entryFee,detail:"ค่าเข้าเล่น "+theme+" 1 Spark",balanceAfter:nextBalance,
          performedBy:actor.username,status:"Completed",roundId:round.id,
        }),
      ];
      return {writes,result:{token:ticket(round),deck,theme,numbers,stats:publicStats({...stats,...updates},theme)}};
    });
  }
  async function finish(body, actor) {
    const round = readTicket(body.token,actor,body.sessionId);
    const replay = replayFruitRound(round.deck,body.trace);
    const receiptPath = path(RECEIPTS,round.id), docPath = playerPath(actor);
    return transact(async transaction => {
      const theme=validTheme(round.theme||"fruit"),period=matchRankingPeriod(round.startedAt),previous=previousPeriod(period);
      const [receiptDoc,statsDoc,boardDoc,walletDoc,lastDoc]=await Promise.all([
        readDoc(receiptPath,transaction),readDoc(docPath,transaction),readDoc(boardPath(period,theme),transaction),
        readDoc(walletDocumentPath(actor.username),transaction),
        previous?readDoc(boardPath(previous,theme),transaction):Promise.resolve(null),
      ]);
      const stats=recordValue(statsDoc),board=recordValue(boardDoc),wallet=recordValue(walletDoc);
      const week=meta(period,recordValue(lastDoc),theme);
      if(receiptDoc)return {writes:[],result:{alreadyApplied:true,result:recordValue(receiptDoc),stats:publicStats(stats,theme),leaderboard:rows(board),week}};
      const age = Date.now()-round.startedAt;
      if (age < 0 || (replay.won && (age > FRUIT_MATCH.durationMs+5000 || replay.elapsedMs > age+250))
          || (!replay.won && age > 86400000)) reject("รอบเกมหมดอายุหรือเวลาการเล่นไม่ถูกต้อง กรุณาเริ่มรอบใหม่");
      if (!replay.won && age < FRUIT_MATCH.durationMs-1500) reject("รอบนี้ยังไม่หมดเวลา");
      if (stats.activeRound?.id !== round.id) reject("บัญชีนี้เริ่มรอบใหม่แล้ว กรุณาเล่นในรอบล่าสุด",409);
      const date=today(), year=currentMemberYear(), annual=annualEarnedFromWallet(wallet,year);
      const claimed=verifiedRewards(stats,date);
      const earned=replay.won && claimed<FRUIT_MATCH.dailyRewardLimit ? FRUIT_MATCH.reward:0;
      const now=new Date().toISOString();
      const reason=earned?"earned":!replay.won?"timeout":"daily-limit";
      const result={roundId:round.id,theme,...replay,earned,reason,createdAt:now,balanceAfter:spendableBalance(wallet,year)+earned};
      const candidate={username:actor.username,displayName:actor.displayName.slice(0,120),elapsedMs:replay.elapsedMs,moves:replay.moves,achievedAt:now};
      const previousTheme=themeStats(stats,theme);
      const improvedTheme=replay.won && (!previousTheme.best || compareFruitRecords(candidate,previousTheme.best)<0);
      const improved=replay.won && (!stats.best || compareFruitRecords(candidate,stats.best)<0);
      let leaderboard=rows(board);
      const existing=leaderboard.find(row=>row.username===actor.username);
      const improvedThisWeek=replay.won && (!existing || compareFruitRecords(candidate,existing)<0);
      const nextByTheme={...previousTheme,completed:number(previousTheme.completed)+1,
        wins:number(previousTheme.wins)+(replay.won?1:0),totalSparks:number(previousTheme.totalSparks)+earned,
        best:improvedTheme?candidate:previousTheme.best||null,
        history:[...(Array.isArray(previousTheme.history)?previousTheme.history:[]),result].slice(-10)};
      const nextStats={username:actor.username,displayName:candidate.displayName,completed:number(stats.completed)+1,
        byTheme:{...(stats.byTheme||{}),[theme]:nextByTheme},
        wins:number(stats.wins)+(replay.won?1:0),totalSparks:number(stats.totalSparks)+earned,
        best:improved?candidate:stats.best||null,history:[...(Array.isArray(stats.history)?stats.history:[]),result].slice(-10),
        activeRound:null,rewardDay:date,dailyRewardCount:claimed+(earned?1:0),updatedAt:now};
      const writes=[updateWrite(docPath,nextStats,statsDoc),createWrite(receiptPath,result)];
      if (improvedThisWeek && !board.settledAt && (period.kind!=="monthly" && Date.parse(period.nextResetAt)!==MATCH_MONTHLY.firstResetAt || Date.now()<Date.parse(period.nextResetAt))) {
        leaderboard=[...leaderboard.filter(row=>row.username!==actor.username),candidate].sort(compareFruitRecords).slice(0,100);
        writes.push(updateWrite(boardPath(period,theme),{
          version:FRUIT_MATCH.version,periodKind:period.kind,weekKey:period.key,weekStartAt:period.startAt,rows:leaderboard,updatedAt:now,
        },boardDoc));
      }
      if (earned) {
        const balance=spendableBalance(wallet,year)+earned;
        const lifetime=Math.max(number(wallet.totalEarned),number(wallet.firstLogin?.amount));
        writes.push(updateWrite(walletDocumentPath(actor.username),{username:actor.username,balance,balanceYear:year,totalEarned:lifetime+earned,
          memberYear:year,memberYearEarned:annual+earned,updatedAt:now},walletDoc));
        writes.push(createWrite(path("qa_sparks_wallets",encodeURIComponent(actor.username),"history","fruit-match-"+round.id),{
          createdAt:now,type:"earn",source:"mini-game-fruit-match",title:MATCH_THEMES[theme].title+" Reward",amount:earned,
          detail:"จับคู่ครบ 12 คู่ · "+(replay.elapsedMs/1000).toFixed(2)+" วินาที",balanceAfter:balance,
          performedBy:actor.username,status:"Completed",roundId:round.id,
        }));
      }
      return {writes,result:{alreadyApplied:false,result,stats:publicStats({...stats,...nextStats},theme),leaderboard,week}};
    });
  }
  async function recover(actor) {
    return transact(async transaction => {
      const docPath=playerPath(actor),walletKey=walletDocumentPath(actor.username);
      const statsDoc=await readDoc(docPath,transaction),stats=recordValue(statsDoc);
      const round=recoverableRound(stats);
      if(!round)reject("ไม่พบรอบค้างที่เข้าเงื่อนไขคืนคะแนน",409);
      const entryKey=path("qa_sparks_wallets",encodeURIComponent(actor.username),"history","fruit-match-entry-"+round.id);
      const refundKey=path("qa_sparks_wallets",encodeURIComponent(actor.username),"history","fruit-match-refund-"+round.id);
      const resultKey=path(RECEIPTS,round.id);
      const [walletDoc,entryDoc,refundDoc,completedDoc]=await Promise.all([
        readDoc(walletKey,transaction),readDoc(entryKey,transaction),readDoc(refundKey,transaction),readDoc(resultKey,transaction),
      ]);
      if(refundDoc)reject("รายการนี้คืนคะแนนแล้ว กรุณาโหลดข้อมูลใหม่",409);
      if(!entryDoc||completedDoc||!walletDoc)reject("ไม่สามารถยืนยันรายการหักค่าเล่นที่ยังไม่จบได้",409);
      const entry=recordValue(entryDoc);
      if(Number(entry.amount)!==-FRUIT_MATCH.entryFee || entry.roundId!==round.id)
        reject("หลักฐานค่าเข้าเล่นไม่ตรงกับรอบที่ค้าง",409);
      const wallet=recordValue(walletDoc),year=currentMemberYear();
      if(dayFor(round.startedAt)!==today()||year!==2026)
        reject("การคืนรอบเก่าต้องให้เจ้าหน้าที่ตรวจสอบก่อน",409);
      const now=new Date().toISOString(),balance=spendableBalance(wallet,year)+FRUIT_MATCH.entryFee;
      const writes=[
        updateWrite(docPath,{activeRound:null,dailyPlayCount:Math.max(0,number(stats.dailyPlayCount)-1),
          updatedAt:now},statsDoc),
        updateWrite(walletKey,{username:actor.username,balance,balanceYear:year,updatedAt:now},walletDoc),
        createWrite(refundKey,{createdAt:now,type:"refund",source:"mini-game-maintenance-recovery",
          title:"Matching Game Maintenance Refund",amount:FRUIT_MATCH.entryFee,
          detail:"คืนค่าเข้าและสิทธิ์รอบค้างที่ไม่มีผลการเล่นระหว่างปรับปรุงระบบ",
          balanceAfter:balance,performedBy:actor.username,status:"Completed",roundId:round.id}),
      ];
      return {writes,result:{refunded:FRUIT_MATCH.entryFee,roundId:round.id}};
    });
  }
  // Atomic payout; legacy weekly ledger IDs remain unchanged.
  async function settleOne(period,theme="fruit") {
    if(period.index<0||Date.now()<Date.parse(period.nextResetAt))return {weekKey:period.key,status:"not-due"};
    return transact(async transaction=>{
      const key=boardPath(period,theme),boardDoc=await readDoc(key,transaction),board=recordValue(boardDoc);
      if(!boardDoc)return {writes:[],result:{weekKey:period.key,status:"no-players"}};
      if(board.settledAt)return {writes:[],result:{weekKey:period.key,status:"already-settled"}};
      const champion=rows(board)[0]||null,now=new Date().toISOString();
      if(!champion)return {writes:[updateWrite(key,{settledAt:now,weeklyChampion:null},boardDoc)],
        result:{weekKey:period.key,status:"no-players"}};
      if(typeof db.canReceiveScheduledAward!=="function")reject("Scheduled award eligibility unavailable",503);
      if(!await db.canReceiveScheduledAward(champion.username))return {writes:[updateWrite(key,{settledAt:now,weeklyChampion:null,skippedChampion:{username:champion.username,reason:"inactive-account"}},boardDoc)],result:{weekKey:period.key,status:"skipped-inactive"}};
      const walletKey=walletDocumentPath(champion.username),playerKey=playerPath(champion);
      const [walletDoc,playerDoc]=await Promise.all([readDoc(walletKey,transaction),readDoc(playerKey,transaction)]);
      if(!walletDoc)reject("ไม่พบกระเป๋า Sparks ของแชมป์ประจำสัปดาห์",503);
      const wallet=recordValue(walletDoc),stats=recordValue(playerDoc),year=currentMemberYear(),
        award=period.kind==="monthly"?MATCH_MONTHLY.championSparks:FRUIT_WEEKLY.championSparks,balance=spendableBalance(wallet,year)+award,
        annual=annualEarnedFromWallet(wallet,year),
        lifetime=Math.max(number(wallet.totalEarned),number(wallet.firstLogin?.amount));
      const winner={...champion,weekKey:period.key,amount:award,awardedAt:now};
      const writes=[
        updateWrite(key,{settledAt:now,weeklyChampion:winner},boardDoc),
        updateWrite(walletKey,{username:champion.username,balance,balanceYear:year,
          totalEarned:lifetime+award,memberYear:year,memberYearEarned:annual+award,updatedAt:now},walletDoc),
        updateWrite(playerKey,{totalSparks:number(stats.totalSparks)+award,
          byTheme:{...(stats.byTheme||{}),[theme]:{...themeStats(stats,theme),
            totalSparks:number(themeStats(stats,theme).totalSparks)+award}},updatedAt:now},playerDoc),
        createWrite(path("qa_sparks_wallets",encodeURIComponent(champion.username),"history",
          "fruit-match-"+(period.kind==="monthly"?"monthly":"weekly")+"-"+period.key+(theme==="fruit"?"":"-"+theme)),{createdAt:now,type:"earn",source:"mini-game-fruit-match-"+(period.kind==="monthly"?"monthly":"weekly"),
          title:MATCH_THEMES[theme].title+(period.kind==="monthly"?" Monthly Champion":" Weekly Champion"),amount:award,
          detail:"อันดับ 1 "+MATCH_THEMES[theme].title+(period.kind==="monthly"?" เดือน ":" สัปดาห์ ")+period.key+" ถึง "+period.nextResetAt,
          balanceAfter:balance,performedBy:"system",status:"Completed",weekKey:period.key}),
      ];
      return {writes,result:{weekKey:period.key,status:"awarded",champion:winner}};
    });
  }
  async function settleWeekly() {
    const now=Date.now(),current=fruitWeekPeriod(now),results=[];
    const lastLegacy=fruitWeekPeriod(MATCH_MONTHLY.firstResetAt-1).index;
    for(let i=Math.max(0,current.index-8);i<=Math.min(current.index,lastLegacy);i++){
      const period=matchRankingPeriod(FRUIT_WEEKLY.firstResetAt+i*FRUIT_WEEKLY.weekMs);
      if(now<Date.parse(period.nextResetAt))continue;
      for(const theme of themes)results.push({...await settleOne(period,theme),theme});
    }
    if(now>=MATCH_MONTHLY.firstResetAt){
      const active=matchMonthPeriod(now);
      // Retry recent completed months with the original deterministic ledger key.
      for(let i=Math.max(0,active.index-8);i<active.index;i++){
        const period=matchMonthPeriod(Date.UTC(2026,11+i,1,4));
        results.push({...await settleOne(period,period.theme),theme:period.theme});
      }
    }
    return {status:results.length?"checked":"not-due",results};
  }
  return {data,start,finish,recover,settleWeekly};
}
