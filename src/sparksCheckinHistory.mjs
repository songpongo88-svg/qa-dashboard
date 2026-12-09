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

// Angel Number legacy combined receipts: presentation only, never credit again.
export function splitAngelHistory(history){
 const result=[];
 for(const item of history){
  const detail=String(item.detail||"").match(/^คืนค่าเปิด 5 Sparks \+ โบนัสสุ่ม (\d+) Sparks$/);
  const bonus=detail?Number(detail[1]):0;
  if(item.voided||item.source!=="mini-game-angel-number"||item.type!=="earn"||item.title!=="Angel Number · คืนค่าเล่นและรับโบนัส"||!/^(angel-.+-\d+-reward)$/.test(String(item.id||""))||!Number.isSafeInteger(bonus)||bonus<5||bonus>50||item.amount!==5+bonus){result.push(item);continue;}
  const balance=Number.isSafeInteger(item.balanceAfter)&&item.balanceAfter>=5+bonus?item.balanceAfter:null;
  // Input is newest first. These are virtual display rows, not extra payments.
  result.push({...item,id:item.id+"::bonus",title:"Angel Number · โบนัสสุ่ม",detail:"โบนัสสุ่ม "+bonus+" Sparks",amount:bonus,balanceAfter:balance,derived:true});
  result.push({...item,id:item.id+"::refund",title:"Angel Number · คืนค่าเปิดเลข",detail:"คืนค่าเปิด 5 Sparks",amount:5,balanceAfter:balance===null?null:balance-bonus,derived:true});
 }
 return result;
}
