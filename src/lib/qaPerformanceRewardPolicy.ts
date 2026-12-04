import { getIncentiveByGrade, type Grade } from "./scoreIncentivePolicy";

export const BACKFILL_MONTHS = Array.from({length:11},(_,i)=>"2026-"+String(i+1).padStart(2,"0"));
export const FIRST_PAYMENT_AT = "2026-12-16T11:00:00+07:00";
export const REWARD_SOURCE = "qa-performance-reward";
export type MonthlyRewardSnapshot = {
  userId:string; monthKey:string; grade:Grade; score:number; caseCount:number;
  requiredCases:number; finalized:boolean; revision:string; accountStatus:string;
};
export type RewardReceipt = { userId:string; monthKey:string; grade:Grade; score:number;
  amount:number; paidAt:string; reversedAmount?:number; revision:string };
export type RewardStatus = "Scheduled"|"Ready"|"Paid"|"On Hold"|"Not Eligible"|"No Evaluation"|"Reversed"|"Unavailable";
export type RewardRow = { monthKey:string; score:number|null; grade:Grade|null; amount:number|null;
  status:RewardStatus; dueAt:string; paidAt:string|null; netPaid:number; reason:string };

function validMonth(month:string) {
  return /^20\d{2}-(0[1-9]|1[0-2])$/.test(month) && month >= "2026-01";
}
export function dueAtForMonth(month:string) {
  if(!validMonth(month)) throw new Error("Invalid QA reward month");
  if(month <= "2026-11") return FIRST_PAYMENT_AT;
  const [y,m]=month.split("-").map(Number);
  const next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7);
  return next+"-16T11:00:00+07:00";
}
export function rewardKey(userId:string,month:string) {
  if(!userId.trim()||!validMonth(month)) throw new Error("Invalid QA reward identity");
  return REWARD_SOURCE+":"+encodeURIComponent(userId)+":"+month;
}
export function currentRewardMonths(now:Date) {
  const local = new Date(now.getTime()+7*3600000).toISOString().slice(0,7);
  if(local <= "2026-12") return [...BACKFILL_MONTHS];
  const [y,m]=local.split("-").map(Number);
  return [new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7)];
}
export function rewardForMonth(userId:string,monthKey:string,now:Date,
  snapshot:MonthlyRewardSnapshot|null,receipt:RewardReceipt|null,sourceComplete:boolean):RewardRow {
  const dueAt=dueAtForMonth(monthKey);
  const base={monthKey,score:null,grade:null,amount:null,dueAt,paidAt:null,netPaid:0};
  if(receipt) {
    if(receipt.userId!==userId||receipt.monthKey!==monthKey||!Number.isSafeInteger(receipt.amount)||receipt.amount<=0||
      !["A","B","C"].includes(receipt.grade)||!Number.isFinite(receipt.score)||receipt.score<0||receipt.score>100||
      typeof receipt.paidAt!=="string"||!Number.isFinite(Date.parse(receipt.paidAt))||typeof receipt.revision!=="string"||!receipt.revision.trim()||
      !Number.isSafeInteger(receipt.reversedAmount??0)||(receipt.reversedAmount??0)<0||(receipt.reversedAmount??0)>receipt.amount)
      return {...base,status:"Unavailable",reason:"Receipt identity or amount mismatch"};
    const reversed=receipt.reversedAmount??0;
    return {...base,score:receipt.score,grade:receipt.grade,amount:receipt.amount,paidAt:receipt.paidAt,
      netPaid:receipt.amount-reversed,status:reversed===receipt.amount?"Reversed":"Paid",
      reason:reversed?"Reward adjustment recorded":""};
  }
  if(!sourceComplete) return {...base,status:"Unavailable",reason:"QA source not verified"};
  if(!snapshot) return {...base,status:"No Evaluation",reason:"No monthly QA result"};
  if(snapshot.userId!==userId||snapshot.monthKey!==monthKey||!Number.isFinite(snapshot.score)||snapshot.score<0||snapshot.score>100||
    !["A","B","C","D","F","G"].includes(snapshot.grade)||!Number.isSafeInteger(snapshot.caseCount)||snapshot.caseCount<0||
    !Number.isSafeInteger(snapshot.requiredCases)||snapshot.requiredCases<=0||typeof snapshot.accountStatus!=="string"||typeof snapshot.revision!=="string")
    return {...base,status:"Unavailable",reason:"QA result identity or data mismatch"};
  const amount=getIncentiveByGrade(snapshot.grade,monthKey).cash;
  const row={...base,score:snapshot.score,grade:snapshot.grade,amount};
  if(snapshot.accountStatus.trim().toLowerCase()!=="active")return {...row,amount:0,status:"Not Eligible",reason:"Account not active"};
  if(snapshot.caseCount<snapshot.requiredCases)return {...row,status:"On Hold",reason:"Evaluation incomplete"};
  if(snapshot.finalized!==true||!snapshot.revision.trim())return {...row,status:"On Hold",reason:"Awaiting final QA result"};
  if(amount===0)return {...row,status:"Not Eligible",reason:"Grade not eligible"};
  return {...row,status:now.getTime()<Date.parse(dueAt)?"Scheduled":"Ready",reason:""};
}
