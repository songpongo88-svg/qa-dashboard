import { randomInt } from "node:crypto";

// Server-only preparation for the approved Fruit Harvest V13. Never accept a
// client-supplied weight, quality, market rate, total or wallet balance.
export const LAUNCH_DAY = "2027-01-01";
export const ROUND_LIMIT = 3;
export const ROUND_CAPACITY = 8;
export const ROUND_MS = 30000;
export const NET_CAP = 1500;
export const CATALOG = Object.freeze(Object.fromEntries([
  ["mango","มะม่วง",20,65,220,420],["banana","กล้วย",15,40,90,180],
  ["orange","ส้ม",25,60,100,230],["guava","ฝรั่ง",15,30,150,330],
  ["dragon","แก้วมังกร",25,55,230,450],["papaya","มะละกอ",10,30,450,1100],
  ["pineapple","สับปะรด",10,25,500,1300],["rose","ชมพู่",30,70,60,140],
  ["mangosteen","มังคุด",25,80,70,150],["rambutan","เงาะ",12,35,25,60],
  ["longan","ลำไย",20,50,8,18],["durian","ทุเรียน",70,150,1400,2800],
  ["apple","แอปเปิล",35,80,120,240],
].map(([id,name,lo,hi,gmin,gmax])=>[id,Object.freeze({id,name,lo,hi,gmin,gmax})])));

// Coordinates in centimeters, derived from the deterministic V13 orchard
// geometry, not arbitrary client IDs. One row per tree, triples per fruit.
const TREE_DATA = [
["mango",[-222,177,350,-149,198,434,-210,179,527,-325,195,506,-346,191,376,-191,198,358,-135,197,470,-240,200,550,-361,198,484,-317,221,350]],
["banana",[223,242,475,207,242,498,181,242,489,181,242,461,207,242,452,223,219,475,207,219,498,181,219,489,181,219,461,207,219,452,223,196,475,207,196,498,181,196,489,181,196,461,207,196,452]],
["orange",[-241,188,872,-161,195,978,-224,190,1100,-357,206,1057,-376,198,918,-202,215,882,-176,222,1011,-265,224,1097,-385,231,1029,-339,207,899]],
["guava",[296,196,952,365,202,1049,313,192,1163,179,211,1131,166,207,990,325,236,971,373,217,1083,275,234,1166,174,215,1091,206,228,975]],
["dragon",[-164,145,1530,-294,140,1578,-237,146,1466,-203,115,1581,-309,130,1518,-176,146,1488,-262,110,1603,-278,118,1460]],
["papaya",[264,265,1600,226,253,1615,244,241,1578,255,229,1618,220,217,1596,261,205,1588,236,193,1621]],
["pineapple",[-172,46,2075,-262,46,2113,-215,46,2011,-176,46,2132,-299,46,2061,-146,46,2027,-245,46,2168,-269,46,1983]],
["rose",[244,209,2053,322,197,2138,266,198,2259,138,193,2214,130,206,2088,288,236,2042,329,236,2175,225,222,2247,117,228,2184,158,222,2067]],
["mangosteen",[-227,217,2528,-131,212,2612,-206,208,2733,-342,193,2696,-344,200,2561,-199,222,2541,-156,224,2646,-246,215,2730,-342,240,2655,-326,220,2527]],
["rambutan",[282,220,2567,378,209,2682,296,207,2804,172,206,2755,158,203,2632,305,248,2608,348,230,2717,255,227,2782,149,237,2729,180,241,2602,345,268,2617,336,273,2748,223,268,2785,150,272,2693,217,270,2597,358,294,2654,320,287,2782,188,274,2780]],
["longan",[-244,208,3069,-171,211,3159,-234,203,3252,-354,197,3236,-346,204,3117,-206,236,3069,-156,220,3196,-263,213,3285,-362,223,3201,-327,217,3093,-188,239,3102,-186,255,3221,-295,236,3256,-380,247,3169,-303,254,3072,-151,272,3124,-210,280,3243,-330,283,3252]],
["durian",[294,192,3139,372,188,3228,310,177,3339,193,190,3298,180,170,3179]],
["apple",[-210,196,3606,-128,190,3703,-199,207,3804,-322,210,3781,-323,200,3655,-185,224,3632,-117,228,3743,-231,224,3817,-330,233,3746,-306,210,3623]],
["mango",[263,198,3677,350,213,3773,272,215,3869,166,219,3838,150,195,3726,301,239,3681,356,229,3813,241,231,3877,147,235,3814,166,225,3692]],
];
export const FRUIT_POSITIONS = Object.freeze(Object.fromEntries(TREE_DATA.flatMap(([kind,coords],tree)=>
  Array.from({length:coords.length/3},(_,i)=>[
    "tree"+Math.floor(tree/2)+"-"+(tree%2)+"-"+i,
    Object.freeze({kind,x:coords[3*i]/100,y:coords[3*i+1]/100,z:coords[3*i+2]/100})
  ]))));
const fail = (message,status=409)=>{throw Object.assign(new Error(message),{status})};
export function localTime(ms) {
  const f=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",
    year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
  }).formatToParts(new Date(ms)).map(({type,value})=>[type,value]));
  return {day:f.year+"-"+f.month+"-"+f.day,hour:Number(f.hour),minute:Number(f.minute)};
}
export function harvestWindowOpen(ms) {
  const t=localTime(ms);return t.day>=LAUNCH_DAY&&t.hour>=14&&t.hour<16;
}
export function newHarvestDay(ms) {
  return {day:localTime(ms).day,completed:0,round:0,startedAt:0,deadline:0,phase:"idle",
    prices:{},previousPrices:{},basket:[],roundStartCount:0,x:0,z:0,lastMoveAt:0};
}
const sameDay=(s,ms)=>s.day===localTime(ms).day;
const assertDay=(s,ms)=>{if(!sameDay(s,ms))fail("กรุณาโหลดข้อมูลของวันนี้ใหม่")};
export function completeExpiredRound(s,ms) {
  assertDay(s,ms);
  if(s.phase==="playing"&&ms>=s.deadline)return finishRound(s,ms);
  return s;
}
export function startRound(s,ms,rng=randomInt) {
  assertDay(s,ms);
  s=completeExpiredRound(s,ms);
  if(!harvestWindowOpen(ms))fail("สวนเปิด 14:00–16:00 น. ตั้งแต่ 1 มกราคม 2027",423);
  if(s.phase==="playing")return s; // repeated request never rerolls prices
  if(!["idle","between"].includes(s.phase)||s.completed>=ROUND_LIMIT)fail("ใช้สิทธิ์ครบแล้ว");
  const prices=Object.fromEntries(Object.values(CATALOG).map(t=>{
    let n=rng(t.lo,t.hi+1);if(n===s.previousPrices[t.id])n=n===t.hi?n-1:n+1;return [t.id,n];
  }));
  return {...s,round:s.completed+1,phase:"playing",startedAt:ms,deadline:ms+ROUND_MS,
    prices,previousPrices:prices,roundStartCount:s.basket.length,lastMoveAt:ms};
}
export function finishRound(s,ms) {
  assertDay(s,ms);
  if(s.phase!=="playing")return s;
  const completed=s.round;
  return {...s,completed,phase:completed===ROUND_LIMIT?"ready":"between"};
}
// Coarse server-side plausibility check (not a complete anti-cheat system).
// Client must still render and enforce collisions, camera visibility and ray picking.
export function pickFruit(s,{fruitId,x,z},ms,rng=randomInt) {
  assertDay(s,ms);
  if(s.phase!=="playing"||ms>=s.deadline)fail("หมดเวลาเก็บผลไม้");
  if(!Object.hasOwn(FRUIT_POSITIONS,fruitId))fail("ไม่พบผลไม้",400);
  const p=FRUIT_POSITIONS[fruitId];
  if(s.basket.some(f=>f.id===fruitId))return s; // exact replay, no extra fruit
  if(s.basket.length-s.roundStartCount>=ROUND_CAPACITY)fail("ตะกร้ารอบนี้เต็มแล้ว");
  if(!Number.isFinite(x)||!Number.isFinite(z)||x < -8||x>8||z < -2||z>45)fail("ตำแหน่งไม่ถูกต้อง",400);
  if(ms<s.lastMoveAt||Math.hypot(x-s.x,z-s.z)>3.5*(ms-s.lastMoveAt)/1000+0.25)fail("เคลื่อนที่เร็วเกินกำหนด");
  if(Math.hypot(x-p.x,1.62-p.y,z-p.z)>2.77)fail("ต้องเดินเข้าใกล้ผลไม้ก่อน");
  const t=CATALOG[p.kind],qualityRoll=rng(0,100),quality=qualityRoll<70?"good":qualityRoll<90?"bruised":"rotten";
  const fruit={id:fruitId,kind:t.id,round:s.round,quality,weight:rng(t.gmin,t.gmax+1),rate:s.prices[t.id]};
  let next={...s,x,z,lastMoveAt:ms,basket:[...s.basket,fruit]};
  if(next.basket.length-next.roundStartCount===ROUND_CAPACITY)next=finishRound(next,ms);
  return next;
}
export function calculateSale(s) {
  if(s.completed!==ROUND_LIMIT||!["ready","sold"].includes(s.phase))fail("ต้องเก็บผลไม้ให้ครบ 3 รอบ");
  const groups=new Map(),good=[],bruised=[],rotten=[],seen=new Set(),roundCounts=[0,0,0];
  for(const f of s.basket){
    const p=FRUIT_POSITIONS[f.id],t=p&&CATALOG[p.kind];
    if(!t||f.kind!==p.kind||seen.has(f.id)||!Number.isInteger(f.round)||f.round<1||f.round>3||
      ++roundCounts[f.round-1]>ROUND_CAPACITY||!Number.isInteger(f.weight)||f.weight<t.gmin||f.weight>t.gmax||
      !Number.isInteger(f.rate)||f.rate<t.lo||f.rate>t.hi||!["good","bruised","rotten"].includes(f.quality))
      fail("ข้อมูลผลไม้ไม่ถูกต้อง",500);
    seen.add(f.id);
    if(f.quality==="bruised"){bruised.push(f);continue}
    if(f.quality==="rotten"){rotten.push(f);continue}
    good.push(f);
    const key=f.round+"|"+f.kind+"|"+f.rate;
    if(!groups.has(key))groups.set(key,{round:f.round,name:t.name,g:0,rate:f.rate});
    groups.get(key).g+=f.weight;
  }
  const rows=[...groups.values()].sort((a,b)=>a.round-b.round),sum=a=>a.reduce((n,f)=>n+f.weight,0);
  const gross=Math.floor(rows.reduce((n,g)=>n+g.g*g.rate,0)/1000),tax=Math.floor(gross*7/100);
  const net=Math.min(NET_CAP,gross-tax);
  return {groups:rows,good,bruised,rotten,grams:sum(good),total:sum(s.basket),
    reject:sum(bruised)+sum(rotten),gross,tax,net,cap:gross-tax-net};
}
