// Daily Check-in only: completed continuous 24-hour blocks, Bangkok dates.
export const SPECIAL_CHECKIN_DAY="2026-11-24";
export function checkinCompensationAmount(day) {
  if(day<"2026-11-09"||day>"2026-12-31")return 0;
  if(day>="2026-12-01")return day==="2026-12-25"||day==="2026-12-31"?250:20;
  return day===SPECIAL_CHECKIN_DAY?200:50;
}
export function compensationDays(from,to) {
  const start=Date.parse(from),end=Date.parse(to);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>31*86400000)return [];
  const days=Math.floor((end-start)/86400000);
  const local=new Date(start+7*3600000);
  const first=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate());
  return Array.from({length:days},(_,i)=>new Date(first+i*86400000).toISOString().slice(0,10));
}
export function lostDailyOpportunity(from,to,day){return compensationDays(from,to).includes(day);}
export function lostMiningOpportunity(){return false;}
export function fruitMatchRemainingReward(){return 0;}
export function miningCompensationTier(){return 0;}
export function treasureCompensationTier(){return 0;}
