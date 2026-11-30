// Presentation only: no ledger writes or additional credits.
export function splitCheckinHistory(history){
 const result=[];
 for(const item of history){
  // Preserve the original receipt; only split the presentation when the components are known.
  if(item.source!=="quest-daily-checkin"||item.type!=="earn"||!Number.isSafeInteger(item.amount)||item.amount<=0){result.push(item);continue;}
  let base=item.checkinBaseReward,bonus=item.checkinMemberBonus;
  if(base==null&&bonus==null){
   const m=String(item.id||"").match(/^quest-daily-checkin-(2026)(11|12)(\d{2})$/);
   if(!m){result.push(item);continue;}
   const day=Number(m[3]),month=m[2],title=String(item.title||"");
   if(month==="12"&&day>=1&&day<=31&&title===(day===25||day===31?"December Special Check-in Reward":"December Daily Check-in Reward"))base=day===25||day===31?250:20;
   else if(month==="11"&&day>=9&&day<=30&&(
    day===24?title==="Loy Krathong Special Reward":
    day<=22?title==="Daily Check-in Reward":title==="Daily Check-in Phase 2 Reward"))base=day===24?200:50;
   else {result.push(item);continue;}
   // Legacy campaign rewards were fixed; the difference is the combined level/card bonus.
   bonus=item.amount-base;
   if(![0,5,10,15,20,25,30,35,40,45].includes(bonus)){result.push(item);continue;}
  }
  if(!Number.isSafeInteger(base)||!Number.isSafeInteger(bonus)||base<=0||bonus<=0||base+bonus!==item.amount){result.push(item);continue;}
  const balance=Number.isSafeInteger(item.balanceAfter)&&item.balanceAfter>=bonus?item.balanceAfter:null;
  const detail=String(item.detail||"");
  result.push({...item,amount:base,balanceAfter:balance===null?null:balance-bonus,checkinComponent:"base",detail:detail+(detail?" · ":"")+"รางวัลกิจกรรม (แยกแสดงจากรายการเช็กอินเดียวกัน)"});
  result.push({...item,id:item.id+"::membership-bonus",source:"membership-card-checkin-bonus",title:"Membership Card Bonus",detail:"โบนัส Daily Check-in ตามระดับและประเภทบัตร ณ เวลารับรางวัล · แยกแสดงจากรายการเช็กอินเดียวกัน",amount:bonus,balanceAfter:balance,checkinComponent:"bonus"});
 }
 return result;
}
