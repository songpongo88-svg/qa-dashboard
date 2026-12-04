import { collection, doc, getDoc, getDocs, limit, orderBy, query, runTransaction, serverTimestamp } from "firebase/firestore";
import { firebaseDb } from "./firebaseClient";
import { annualEarnedFromWallet, sparksCalendarYear, spendableSparksFromWallet } from "./qaSparksMemberLevels";
import { invalidateFirestoreReads, sharedFirestoreRead } from "./firestoreReadPolicy";
import {appendKnownItemExpirations} from "./sparksItemHistory.mjs";

const WALLETS = "qa_sparks_wallets";
export const FIRST_LOGIN_REWARDS = [100, 150, 200, 250, 300, 400, 500, 600, 750, 1000] as const;
export const FRUIT_CARDS = [
  { id: "apple", name: "Apple Spark" },
  { id: "banana", name: "Banana Boost" },
  { id: "orange", name: "Orange Glow" },
  { id: "grape", name: "Grape Pop" },
  { id: "strawberry", name: "Strawberry Shine" },
  { id: "watermelon", name: "Watermelon Wave" },
  { id: "pineapple", name: "Pineapple Punch" },
  { id: "mango", name: "Mango Magic" },
  { id: "cherry", name: "Cherry Charm" },
  { id: "peach", name: "Peach Bliss" },
] as const;

export type FirstLoginPrize = { cardId: string; cardName: string; amount: number; claimedAt: string };
export type SparkJourneyPrize = { routeId: string; routeName: string; amount: number; claimedAt: string };
export const SPARK_JOURNEY_ROUTES = [
  { id: "boat", name: "River Voyage", title: "พายเรือ", icon: "🚣", description: "ล่องผ่านสายน้ำ" },
  { id: "bicycle", name: "Cycle Adventure", title: "ปั่นจักรยาน", icon: "🚴", description: "ปั่นชมทิวทัศน์" },
  { id: "dog", name: "Paw Walk", title: "เดินจูงสุนัข", icon: "🐕", description: "เดินกับเพื่อนสี่ขา" },
  { id: "airplane", name: "Sky Journey", title: "เครื่องบิน", icon: "✈️", description: "บินเหนือหมู่เมฆ" },
  { id: "train", name: "Rail Explorer", title: "รถไฟ", icon: "🚂", description: "นั่งรถไฟชมวิว" },
] as const;
export const WELCOME_QUEST_END_DATE = "2026-12-25";
export function isWelcomeQuestOpen(now: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (name: string) => parts.find((entry) => entry.type === name)?.value || "";
  return [part("year"), part("month"), part("day")].join("-") <= WELCOME_QUEST_END_DATE;
}
function validJourneyPrize(value: any): SparkJourneyPrize | null {
  if (!value || typeof value !== "object") return null;
  const amount = Number(value.amount);
  const route = SPARK_JOURNEY_ROUTES.find((option) => option.id === value.routeId);
  if (!route || !Number.isSafeInteger(amount) || amount < 150 || amount > 800) return null;
  return { routeId: route.id, routeName: route.name, amount, claimedAt: String(value.claimedAt || "") };
}
export type SparksHistoryItem = {
  id: string;
  createdAt: string;
  type: "earn" | "spend" | "event";
  title: string;
  detail: string;
  amount: number;
  balanceAfter: number | null;
  source: string;
  rewardId?: string; itemId?: string; quantity?: number; inventoryAfter?: number;
  challengeId?: string; originalWords?: number; remainingWords?: number;
  drawDate?: string; derived?: boolean;
  checkinBaseReward?: number; checkinMemberBonus?: number; checkinComponent?: "base" | "bonus";
};
export type SparksAccount = {
  balance: number;
  totalEarned?: number;
  totalSpent?: number;
  rewardOrders: number;
  typingReliefOwned: number;
  autoPassOwned: number;
  autoPassFreeClaimedAt: string;
  memberYear: number;
  memberYearEarned: number;
  dailyCheckinClaimedDays: number[];
  dailyCheckinPhase2ClaimedDays: number[];
  dailyCheckinDecemberClaimedDays?: number[];
  profileMakeoverClaimedAt: string;
  birthdayMMDD: string;
  birthdayDate: string;
  birthdayClaimed2026At: string;
  firstLogin: FirstLoginPrize | null;
  sparkJourney2026: SparkJourneyPrize | null;
  history: SparksHistoryItem[];
  qaPerformanceRewardData?: Record<string,unknown>;
  historyUnavailable?: boolean;
  recoverySource?: "client"|"server";
};

export const EMPTY_SPARKS_ACCOUNT: SparksAccount = {
  balance: 0, rewardOrders: 0, typingReliefOwned: 0, autoPassOwned: 0, autoPassFreeClaimedAt: "", memberYear: sparksCalendarYear(), memberYearEarned: 0, dailyCheckinClaimedDays: [], dailyCheckinPhase2ClaimedDays: [], dailyCheckinDecemberClaimedDays: [], profileMakeoverClaimedAt: "", birthdayMMDD: "", birthdayDate: "", birthdayClaimed2026At: "", firstLogin: null, sparkJourney2026: null, history: [],
};

export function sparksAccountKey(username: string): string {
  const normalized = String(username || "").trim().toLowerCase();
  if (!normalized) throw new Error("กรุณาเข้าสู่ระบบก่อนใช้งาน Sparks");
  return encodeURIComponent(normalized);
}
function walletRef(username: string) {
  return doc(firebaseDb, WALLETS, sparksAccountKey(username));
}
function validPrize(value: any): FirstLoginPrize | null {
  if (!value || typeof value !== "object") return null;
  const amount = Number(value.amount);
  if (!FIRST_LOGIN_REWARDS.some((n) => n === amount)) return null;
  return {
    cardId: String(value.cardId || ""),
    cardName: String(value.cardName || ""),
    amount,
    claimedAt: String(value.claimedAt || ""),
  };
}
function safeBalance(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.max(0, Math.trunc(amount)) : 0;
}
export function randomPrizeValues(): number[] {
  const numbers: number[] = [...FIRST_LOGIN_REWARDS];
  for (let i = numbers.length - 1; i > 0; i--) {
    const buffer = new Uint32Array(1);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(buffer);
    } else {
      buffer[0] = Math.floor(Math.random() * 4294967296);
    }
    const j = buffer[0] % (i + 1);
    [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
  }
  return numbers;
}
export function invalidateSparksAccount(username: string): void {
  invalidateFirestoreReads("sparks:" + sparksAccountKey(username) + ":");
}

// A reward can be used before the Sparks page has ever been opened.
// Keep every mutation's existing event contract and invalidate display caches.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("qa:sparks-updated", () => invalidateFirestoreReads("sparks:"));
}

export async function getSparksAccount(username: string, options: { historyLimit?: number; forceRefresh?: boolean; sessionId?: string } = {}): Promise<SparksAccount> {
  if (!String(username || "").trim()) return { ...EMPTY_SPARKS_ACCOUNT, history: [] };
  // Protect production browser wallet reads. npm's isolated regression fixtures
  // do not provide a browser origin, so they exercise their existing read logic.
  const isNpmFixture = typeof process !== "undefined"
    && /^test:/.test(String(process.env?.npm_lifecycle_event || ""));
  if (!isNpmFixture) {
    const gateResponse = await fetch("/api/sparks-auth?action=access",{cache:"no-store",credentials:"same-origin"});
    const gate = await gateResponse.json().catch(()=>null);
    if (!gateResponse.ok || gate?.enabled!==true)
      throw Object.assign(new Error("QA Sparks ปิดปรับปรุงชั่วคราว"),{code:"SPARKS_ACCESS_PAUSED"});
  }
  // Cloud mode is an explicit PREVIEW flag. Production continues to use Firebase
  // until all game/reward write flows, typing gates, and source parity are checked.
  if (import.meta.env?.VITE_SPARKS_DATA_BACKEND === "supabase") {
    if (!options.sessionId) throw new Error("กรุณา Login ใหม่เพื่อยืนยันสิทธิ์ QA Sparks");
    const historyLimit = Math.max(0, Math.min(100, Math.floor(options.historyLimit ?? 100)));
    // Same-tab read grant is issued only by the server after a real QA session
    // verification. It cannot be used for games, redemptions or Sparks writes.
    const grantStorageKey = "qa:sparks:verified-read-grant:v1";
    let storedGrant = "";
    try {
      const saved = JSON.parse(sessionStorage.getItem(grantStorageKey) || "null");
      if (saved?.username === username.trim().toLowerCase()
          && saved?.sessionId === options.sessionId) storedGrant = String(saved.grant || "");
    } catch { /* Storage may be unavailable; ordinary verification still works. */ }
    const response = await fetch("/api/sparks-admin", {
      method:"POST",cache:"no-store",headers:{"content-type":"application/json"},
      body:JSON.stringify({action:"sparks-cloud-wallet",actorUsername:username,sessionId:options.sessionId,historyLimit,
        ...(storedGrant ? {readGrant:storedGrant} : {})}),
    });
    const snapshot = await response.json().catch(()=>({}));
    if (!response.ok || !snapshot.ok || !snapshot.wallet) {
      if (response.status === 403) try { sessionStorage.removeItem(grantStorageKey); } catch {}
      const message = String(snapshot.error || "โหลดบัญชี QA Sparks จาก Supabase ไม่สำเร็จ");
      const code = snapshot.code === "FIRESTORE_RESOURCE_EXHAUSTED" ? "firebase-auth-quota"
        : response.status === 429 ? "resource-exhausted"
        : response.status === 403 ? "permission-denied"
        : response.status >= 500 ? "unavailable" : "unknown";
      throw Object.assign(new Error(message), { code });
    }
    if (typeof snapshot.readGrant === "string" && snapshot.readGrant.length > 30) {
      try {
        sessionStorage.setItem(grantStorageKey, JSON.stringify({
          username: username.trim().toLowerCase(), sessionId: options.sessionId,
          grant: snapshot.readGrant,
        }));
      } catch { /* An unavailable session storage must not prevent reading. */ }
    }
    const data = snapshot.wallet as Record<string,any>;
    const rows = Array.isArray(snapshot.history) ? snapshot.history : [];
    const year = sparksCalendarYear();
    return {
      memberYear:year,historyUnavailable:false,recoverySource:"server",
      qaPerformanceRewardData:{qaPerformanceRewardReceipts:data.qaPerformanceRewardReceipts,qaPerformanceRewardPlan:data.qaPerformanceRewardPlan},
      memberYearEarned:annualEarnedFromWallet(data,year),
      profileMakeoverClaimedAt:String(data.profileMakeoverClaimedAt||""),
      birthdayMMDD:String(data.birthdayMMDD||""),
      birthdayDate:String(data.birthdayDate||""),
      birthdayClaimed2026At:String(data.birthdayClaimed2026At||""),
      dailyCheckinClaimedDays:Array.isArray(data.dailyCheckin202611Days)
        ?[...new Set(data.dailyCheckin202611Days.map(Number)
          .filter((day:number)=>Number.isInteger(day)&&day>=9&&day<=22))]
          .sort((a:number,b:number)=>a-b) as number[] :[],
      dailyCheckinDecemberClaimedDays: Array.isArray(data.dailyCheckin202612Days) ? [...new Set(data.dailyCheckin202612Days.map(Number).filter((day:number)=>Number.isInteger(day)&&day>=1&&day<=31))].sort((a:number,b:number)=>a-b) as number[] : [],
      dailyCheckinPhase2ClaimedDays: Array.isArray(data.dailyCheckin202611Phase2Days)
        ? [...new Set(data.dailyCheckin202611Phase2Days.map(Number)
          .filter((day:number)=>Number.isInteger(day)&&day>=23&&day<=30))]
          .sort((a:number,b:number)=>a-b) as number[] : [],
      balance:spendableSparksFromWallet(data,year),
      totalEarned:safeBalance(data.totalEarned)||safeBalance(data.firstLogin?.amount),
      totalSpent:safeBalance(data.totalSpent),
      rewardOrders:safeBalance(data.rewardOrders),
      typingReliefOwned:safeBalance(data.typingReliefOwned),
      autoPassOwned:safeBalance(data.autoPassOwned),
      autoPassFreeClaimedAt:String(data.autoPassFreeClaimedAt||""),
      firstLogin:validPrize(data.firstLogin),
      sparkJourney2026:validJourneyPrize(data.sparkJourney2026),
      history:appendKnownItemExpirations(rows.map((row:any)=>{
        const voided=Boolean(row.voidedAt);
        const amount=voided?0:Number(row.amount)||0;
        return {id:String(row.id||""),createdAt:String(row.createdAt||""),
          type:amount<0?"spend" as const:amount>0?"earn" as const:"event" as const,
          title:voided?"รายการทดลองถูกยกเลิก":String(row.title||""),
          detail:voided?"ผู้ดูแลแก้ไขรายการทดลองแล้ว · ไม่นับยอด Sparks หรือ Member Level":String(row.detail||""),
          source:String(row.source||""),amount,
          rewardId:String(row.rewardId||""),itemId:String(row.itemId||""),
          quantity:row.quantity,inventoryAfter:row.inventoryAfter,challengeId:row.challengeId,
          originalWords:row.originalWords,remainingWords:row.remainingWords,drawDate:row.drawDate,
          checkinBaseReward:row.checkinBaseReward,checkinMemberBonus:row.checkinMemberBonus,
          balanceAfter:row.balanceAfter===null||row.balanceAfter===undefined?null:safeBalance(row.balanceAfter)};
      }),data),
    };
  }
  const ref = walletRef(username);
  const key = "sparks:" + sparksAccountKey(username) + ":";
  const historyLimit = Math.max(0, Math.min(100, Math.floor(options.historyLimit ?? 100)));
  // Read the wallet and history independently. History failure must never hide a valid balance.
  const [walletResult, historyResult] = await Promise.allSettled([
    sharedFirestoreRead(key+"wallet",60_000,()=>getDoc(ref),options.forceRefresh),
    historyLimit?sharedFirestoreRead(key+"history:"+historyLimit,60_000,
      ()=>getDocs(query(collection(ref,"history"),orderBy("createdAt","desc"),limit(historyLimit))),options.forceRefresh)
      :Promise.resolve({docs:[]} as {docs:Array<{id:string;data:()=>any}>}),
  ]);
  let data:Record<string,any>={};
  let recoverySource:"client"|"server"="client";
  if(walletResult.status==="fulfilled"){
    data=walletResult.value.exists()?walletResult.value.data():{};
  }else{
    // A permission/network failure in the browser may be recoverable via the existing
    // authenticated QA session. Do not add reads during a known Firestore quota incident.
    const failure=walletResult.reason as {code?:string;message?:string};
    const failureText=String(failure?.code||"")+" "+String(failure?.message||"");
    if(!options.sessionId||/resource[-_ ]exhausted|quota[-_ ]exceeded/i.test(failureText))throw walletResult.reason;
    const response=await fetch("/api/sparks-admin",{method:"POST",cache:"no-store",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({action:"sparks-wallet-recovery",actorUsername:username,sessionId:options.sessionId})});
    const fallback=await response.json().catch(()=>({}));
    if(!response.ok||fallback.ok!==true||!fallback.wallet){
      const error=new Error(String(fallback.error||"อ่านกระเป๋า Sparks ไม่สำเร็จ กรุณาลองใหม่"));
      Object.assign(error,{code:response.status===429?"resource-exhausted":response.status===403?"permission-denied":"unavailable"});
      throw error;
    }
    data=fallback.wallet;
    recoverySource="server";
  }
  const historyUnavailable=historyLimit>0&&historyResult.status==="rejected";
  const records=historyResult.status==="fulfilled"?historyResult.value:{docs:[]};
  const memberYear = sparksCalendarYear();
  return {
    memberYear,
    historyUnavailable,
    recoverySource,
    qaPerformanceRewardData:{qaPerformanceRewardReceipts:data.qaPerformanceRewardReceipts,qaPerformanceRewardPlan:data.qaPerformanceRewardPlan},
    memberYearEarned: annualEarnedFromWallet(data, memberYear),
    profileMakeoverClaimedAt: String(data.profileMakeoverClaimedAt || ""),
    birthdayMMDD: String(data.birthdayMMDD || ""),
    birthdayDate: String(data.birthdayDate || ""),
    birthdayClaimed2026At: String(data.birthdayClaimed2026At || ""),
    dailyCheckinClaimedDays: Array.isArray(data.dailyCheckin202611Days)
      ? [...new Set(data.dailyCheckin202611Days.map(Number).filter((day: number) => Number.isInteger(day) && day >= 9 && day <= 22))].sort((a: number, b: number) => a - b) as number[]
      : [],
    dailyCheckinDecemberClaimedDays: Array.isArray(data.dailyCheckin202612Days) ? [...new Set(data.dailyCheckin202612Days.map(Number).filter((day:number)=>Number.isInteger(day)&&day>=1&&day<=31))].sort((a:number,b:number)=>a-b) as number[] : [],
      dailyCheckinPhase2ClaimedDays: Array.isArray(data.dailyCheckin202611Phase2Days)
      ? [...new Set(data.dailyCheckin202611Phase2Days.map(Number).filter((day: number) => Number.isInteger(day) && day >= 23 && day <= 30))].sort((a: number, b: number) => a - b) as number[]
      : [],
    balance: spendableSparksFromWallet(data,memberYear),
    totalEarned: safeBalance(data.totalEarned) || safeBalance(data.firstLogin?.amount),
    totalSpent: safeBalance(data.totalSpent),
    rewardOrders: safeBalance(data.rewardOrders),
    typingReliefOwned: safeBalance(data.typingReliefOwned),
    autoPassOwned: safeBalance(data.autoPassOwned),
    autoPassFreeClaimedAt: String(data.autoPassFreeClaimedAt||""),
    firstLogin: validPrize(data.firstLogin),
    sparkJourney2026: validJourneyPrize(data.sparkJourney2026),
    history: appendKnownItemExpirations(records.docs.map((row) => {
      const value = row.data();
      // Keep original audit entries in Firestore, but do not present voided
      // TEST adjustments as earned/spent Sparks in a member's history.
      const voided = Boolean(value.voidedAt);
      const amount = voided ? 0 : Number(value.amount) || 0;
      return {
        id: row.id,
        createdAt: String(value.createdAt || ""),
        type: amount < 0 ? "spend" as const : amount > 0 ? "earn" as const : "event" as const,
        title: voided ? "รายการทดลองถูกยกเลิก" : String(value.title || ""),
        detail: voided ? "ผู้ดูแลแก้ไขรายการทดลองแล้ว · ไม่นับยอด Sparks หรือ Member Level" : String(value.detail || ""),
        source: String(value.source || ""),
        rewardId:String(value.rewardId||""),itemId:String(value.itemId||""),
        quantity:value.quantity,inventoryAfter:value.inventoryAfter,challengeId:value.challengeId,
        originalWords:value.originalWords,remainingWords:value.remainingWords,drawDate:value.drawDate,
        checkinBaseReward:value.checkinBaseReward,checkinMemberBonus:value.checkinMemberBonus,
        amount,
        balanceAfter:value.balanceAfter===null||value.balanceAfter===undefined?null:safeBalance(value.balanceAfter),
      };
    }),data),
  };
}
/**
 * Single atomic wallet + immutable first-login history write. A concurrent tab/device
 * sees the existing grant; it cannot obtain a second bonus by resubmitting.
 */
export async function claimFirstLoginSparks(
  username: string,
  selectedCard: { id: string; name: string },
  amount: number,
  sessionId = "",
): Promise<FirstLoginPrize> {
  if (!isWelcomeQuestOpen()) throw new Error("กิจกรรมเลือกผลไม้สิ้นสุดวันที่ 25 ธันวาคม 2026 แล้ว");
  const card = FRUIT_CARDS.find((candidate) => candidate.id === selectedCard.id && candidate.name === selectedCard.name);
  if (!card || !FIRST_LOGIN_REWARDS.some((value) => value === amount)) {
    throw new Error("ข้อมูลการ์ดหรือจำนวน Sparks ไม่ถูกต้อง");
  }
  if(import.meta.env?.VITE_SPARKS_DATA_BACKEND === "supabase"){
    if(!sessionId)throw new Error("กรุณาเข้าสู่ระบบใหม่เพื่อรับ Sparks");
    const response=await fetch("/api/sparks-admin",{
      method:"POST",cache:"no-store",headers:{"content-type":"application/json"},
      body:JSON.stringify({action:"sparks-cloud-first-login",actorUsername:username,sessionId,
        cardId:card.id,cardName:card.name,amount}),
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok||!result.prize)
      throw new Error(String(result.error||"รับรางวัล Sparks ไม่สำเร็จ กรุณาตรวจสอบอีกครั้ง"));
    invalidateSparksAccount(username);
    if(typeof window!=="undefined")window.dispatchEvent(new Event("qa:sparks-updated"));
    return result.prize as FirstLoginPrize;
  }
  const ref = walletRef(username);
  const historyRef = doc(ref, "history", "first-login-welcome-v1");
  const result = await runTransaction(firebaseDb, async (tx) => {
    const [wallet, existingEntry] = await Promise.all([tx.get(ref), tx.get(historyRef)]);
    const data = wallet.exists() ? wallet.data() : {};
    const alreadyClaimed = validPrize(data.firstLogin);
    if (alreadyClaimed) return alreadyClaimed;
    if (existingEntry.exists()) {
      const stored = existingEntry.data();
      return {
        cardId: String(stored.cardId || ""),
        cardName: String(stored.cardName || ""),
        amount: Number(stored.amount) || 0,
        claimedAt: String(stored.createdAt || ""),
      };
    }
    const now = new Date().toISOString();
    const memberYear = sparksCalendarYear();
    const current = spendableSparksFromWallet(data, memberYear);
    const earnedThisYear = annualEarnedFromWallet(data, memberYear);
    const previousEarned = Math.max(safeBalance(data.totalEarned), safeBalance(data.firstLogin?.amount));
    const prize: FirstLoginPrize = { cardId: card.id, cardName: card.name, amount, claimedAt: now };
    tx.set(ref, {
      username: String(username).trim(),
      balance: current + amount,
      balanceYear: memberYear,
      totalEarned: previousEarned + amount,
      memberYear,
      memberYearEarned: earnedThisYear + amount,
      rewardOrders: safeBalance(data.rewardOrders),
      firstLogin: prize,
      updatedAt: now,
      updatedAtServer: serverTimestamp(),
    }, { merge: true });
    tx.set(historyRef, {
      createdAt: now,
      serverCreatedAt: serverTimestamp(),
      type: "earn",
      source: "first-login",
      title: "First Login Reward",
      detail: card.name,
      cardId: card.id,
      cardName: card.name,
      amount,
      balanceAfter: current + amount,
    });
    return prize;
  });
  invalidateSparksAccount(username);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("qa:sparks-updated"));
  return result;
}


/** Award is randomized and committed on the server, never in browser state. */
export async function claimSparkJourneySparks(
  username: string, routeId: string, sessionId = "",
): Promise<SparkJourneyPrize> {
  const route = SPARK_JOURNEY_ROUTES.find((entry) => entry.id === routeId);
  if (!route || !isWelcomeQuestOpen()) throw new Error("เส้นทางไม่ถูกต้องหรือกิจกรรมสิ้นสุดแล้ว");
  const response = await fetch("/api/sparks-admin", {
    method: "POST", cache: "no-store", credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "spark-journey-claim", actorUsername: username, sessionId, routeId }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok || !data.prize) throw new Error(String(data.error || "ไม่สามารถบันทึก Sparks ได้ กรุณาลองใหม่"));
  const prize = validJourneyPrize(data.prize);
  if (!prize) throw new Error("รูปแบบผลรางวัลที่ได้รับไม่ถูกต้อง กรุณาติดต่อผู้ดูแล");
  invalidateSparksAccount(username);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("qa:sparks-updated"));
  return prize;
}
