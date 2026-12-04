import { BACKFILL_MONTHS, currentRewardMonths, rewardForMonth, type RewardRow, type RewardReceipt, type MonthlyRewardSnapshot } from "./qaPerformanceRewardPolicy";

// Display projection only. The payout service must independently load a trusted
// finalized result; these client-readable wallet fields never authorize writes.
export function personalRewardRows(wallet:Record<string,unknown>,username:string,now=new Date()):RewardRow[] {
  const userId=username.trim().toLowerCase();
  const current=currentRewardMonths(now);
  const latest=current[current.length-1];
  const months=[...BACKFILL_MONTHS];
  for(let year=2026,month=12;year<2100;){
    const key=String(year)+"-"+String(month).padStart(2,"0");
    if(key>latest)break;
    months.push(key);
    if(++month>12){month=1;year++;}
  }
  const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
  const receipts=object(wallet.qaPerformanceRewardReceipts);
  const plan=object(wallet.qaPerformanceRewardPlan);
  return months.map(month=>{
    const entry=object(plan[month]);
    const snapshot=entry.snapshot&&typeof entry.snapshot==="object"?entry.snapshot as MonthlyRewardSnapshot:null;
    const rawReceipt=receipts[month];
    const receipt=rawReceipt&&typeof rawReceipt==="object"?rawReceipt as RewardReceipt:null;
    return rewardForMonth(userId,month,now,snapshot,receipt,entry.complete===true);
  });
}
