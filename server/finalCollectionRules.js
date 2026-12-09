import {createHash, randomInt} from "node:crypto";

// Approved V10: fixed ingredients, different stable per-member probabilities.
// Server-only module; never send weights or pity counters to the browser.
export const START=Date.parse("2026-12-04T00:00:00+07:00");
export const END=Date.parse("2026-12-31T00:00:00+07:00");
export const ROLLOVER=Date.parse("2027-01-01T00:00:00+07:00");
export const EVENT="final-collection-2026";
export const TARGETS=Object.freeze(["มะนาว","หัวหอมใหญ่","พริกชี้ฟ้า","ใบกะเพรา","แตงกวา","ข้าวหลาม","กล้วย","ปลา","ใบตอง"]);
export const GENERAL=Object.freeze(["แอปเปิล","แตงโม","แครอท","มันฝรั่ง","มะเขือเทศ","ไข่ไก่","มะพร้าว","เห็ด","ข้าวโพด","กระเทียม","สับปะรด","มะม่วง","บรอกโคลี","ขนมปัง","ก้อนหิน","สตรอว์เบอร์รี","เชอร์รี","องุ่น","ส้ม","ลูกแพร์","กีวี","พีช","เมลอน","อะโวคาโด","มะเขือม่วง","ผักกาด","ถั่วลันเตา","เกาลัด","ถั่วลิสง","ชีส","โดนัท","คุกกี้","ครัวซองต์","เพรทเซล","ข้าวปั้น","มันหวาน","น้ำผึ้ง","เปลือกหอย","ขนนก","ลูกฟุตบอล"]);
export const ITEMS=Object.freeze([...TARGETS,...GENERAL]);
export const REQUIRED=Object.freeze([2,2,2,2,2,3,3,2,3]);
export const REQUIRED_TOTAL=REQUIRED.reduce((a,b)=>a+b,0);
export const LIMIT=600;
export const FISH=7;
export const phase=(now=Date.now())=>now<START?"hidden":now<END?"open":"ended";
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
const guard=(test,message,status=409)=>{if(!test)throw Object.assign(new Error(message),{status})};
// Integer tenths of a percentage point. Stable within each requirement group.
const twoWeights=[8,12,18,27,42],threeWeights=[15,30,45];
export function profileFor(username){
  guard(typeof username==="string"&&username.length>0,"บัญชีไม่ถูกต้อง",403);
  const h=createHash("sha256").update(EVENT+":"+username).digest();
  const shuffle=(weights,offset)=>{const p=[...weights];for(let i=p.length-1;i>0;i--){const j=h[offset+i]%(i+1);[p[i],p[j]]=[p[j],p[i]]}return p};
  const two=shuffle(twoWeights,0),three=shuffle(threeWeights,8);
  return [...two,three[0],three[1],3,three[2],...GENERAL.map(()=>20)];
}
// A capped lifetime received count, not current stock. Legacy seen booleans
// contribute at most one historical unit; never reset on sale or sharing out.
const receivedCounts=s=>REQUIRED.map((need,i)=>Math.min(need,Math.max(validCount(s.received?.[i])?s.received[i]:0,s.seen?.[i]?1:0,s.owned[i])));
export function initialCollection(){return {owned:ITEMS.map(()=>0),reserved:ITEMS.map(()=>0),draws:0,crafted:false,saleUnits:0,received:TARGETS.map(()=>0),junk:0,salePaid:0,last:[],shareCodes:[],logs:[]};}
function check(s){
  guard(s&&Array.isArray(s.owned)&&s.owned.length===49&&s.owned.every(validCount)&&Array.isArray(s.reserved)&&s.reserved.length===49&&s.reserved.every((n,i)=>validCount(n)&&n<=s.owned[i])&&validCount(s.draws)&&validCount(s.saleUnits)&&s.saleUnits<5&&typeof s.crafted==="boolean","ข้อมูลคลังไม่ถูกต้อง",503);
}
export function available(s,i){return s.owned[i]-s.reserved[i]}
function checkItem(i){guard(Number.isInteger(i)&&i>=0&&i<49,"ไอเทมไม่ถูกต้อง",400)}
function active(now){guard(phase(now)==="open","กิจกรรมยังไม่เปิดหรือสิ้นสุดแล้ว",423)}
export function drawCollection(s,{username,count,balance,now=Date.now(),random=randomInt}){
  active(now);check(s);guard(count===1||count===5,"จำนวนสุ่มไม่ถูกต้อง",400);
  guard(validCount(balance)&&balance>=count,"Sparks ไม่เพียงพอ");
  const next={...s,owned:[...s.owned],reserved:[...s.reserved],received:receivedCounts(s),junk:s.junk||0},rewards=[],base=profileFor(username);
  for(let j=0;j<count;j++){
    const deficits=REQUIRED.map((need,i)=>Math.max(0,need-next.received[i]));
    const missing=deficits.map((q,i)=>q>0?i:-1).filter(i=>i>=0);
    const missingUnits=deficits.reduce((a,b)=>a+b,0);
    const force=!next.crafted&&missingUnits>0&&next.draws<LIMIT&&missingUnits>=LIMIT-next.draws;
    const w=force?base.map((v,i)=>missing.includes(i)?v:0):base;
    const total=w.reduce((a,b)=>a+b,0);
    let r=random(total),item=-1;
    guard(Number.isInteger(r)&&r>=0&&r<total,"ระบบสุ่มไม่ถูกต้อง",503);
    for(let i=0;i<w.length;i++){r-=w[i];if(r<0){item=i;break}}
    next.owned[item]++;next.draws++;if(item<9)next.received[item]=Math.min(REQUIRED[item],next.received[item]+1);else next.junk++;rewards.push(item);
  }
  next.last=rewards;return {state:next,balance:balance-count,rewards,cost:count};
}
export function reserveShare(s,i,now=Date.now()){
  active(now);check(s);checkItem(i);guard(available(s,i)>0,"ไอเทมไม่เพียงพอ");
  const next={...s,reserved:[...s.reserved]};next.reserved[i]++;return next;
}
export function cancelShare(s,i,now=Date.now()){
  active(now);check(s);checkItem(i);guard(s.reserved[i]>0,"ไม่มีไอเทมสำรอง");
  const next={...s,reserved:[...s.reserved]};next.reserved[i]--;return next;
}
// Caller must atomically mark the unique pending code as used, check distinct
// authenticated users, and commit BOTH inventory updates in one transaction.
export function redeemShare(sender,receiver,i,now=Date.now()){
  active(now);check(sender);check(receiver);checkItem(i);guard(sender.reserved[i]>0,"โค้ดไม่พร้อมใช้งาน");
  const from={...sender,owned:[...sender.owned],reserved:[...sender.reserved]},to={...receiver,owned:[...receiver.owned],received:receivedCounts(receiver)};
  from.owned[i]--;from.reserved[i]--;to.owned[i]++;if(i<9)to.received[i]=Math.min(REQUIRED[i],to.received[i]+1);return {sender:from,receiver:to};
}
export function sellCollection(s,i,qty,now=Date.now()){
  active(now);check(s);checkItem(i);guard(Number.isSafeInteger(qty)&&qty>0&&qty<=available(s,i),"จำนวนไม่ถูกต้อง");
  const units=qty*(i<9?2:1);guard(Number.isSafeInteger(units+s.saleUnits),"จำนวนไม่ถูกต้อง");
  const sum=units+s.saleUnits,paid=Math.floor(sum/5),next={...s,owned:[...s.owned],saleUnits:sum%5,salePaid:(s.salePaid||0)+paid};
  next.owned[i]-=qty;return {state:next,paid};
}
export function craftCollection(s,now=Date.now()){
  active(now);check(s);guard(!s.crafted&&REQUIRED.every((need,i)=>available(s,i)>=need),"ยังผสมไม่ได้");
  const next={...s,owned:[...s.owned],crafted:true};for(let i=0;i<9;i++)next.owned[i]-=REQUIRED[i];
  return next;
}
// No mutation on reads. Real wallet integration must atomically consume
// the entitlement on first 2027 mutation, preserve ledger, and never award
// carryover twice. Do not treat this as an independent wallet.
export function eligibleCarryover(wallet,year){
  return year===2027&&Number(wallet.balanceYear||2026)===2026&&wallet.finalCollection2026Crafted===true&&validCount(wallet.balance)?wallet.balance:0;
}

// Smart Item Fusion: approved thematic weights; never return them to a client.
export function fusionWeights(a,b){
 const groups=[[0,6,9,10,15,19,20,24,25,26,27,28,29,30,31,32],[1,2,3,4,8,11,12,13,16,18,21,33,34,35,44],[5,17,22,36,37,39,40,41,42,43],[7,14,38],[45],[23,46,47,48]];
 const targets=[[0,6],[1,2,3,4,8],[5,6,8],[7,5],[6,5],[7,8]];
 const links=[[4,2],[0,2],[1,3,4],[2,5],[0,2],[3,1]];
 const g=x=>groups.findIndex(y=>y.includes(x)),ga=g(a),gb=g(b);
 const examples={"27,29":[9,19,31,28,0],"13,18":[11,16,12,1,2],"21,34":[35,33,11,3,4],"17,43":[22,42,41,5],"15,20":[19,31,32,6],"14,46":[47,23,38,7],"5,6":[43,15,22,8],"22,45":[39,40,41,42,6,5]};
 const key=[a,b].sort((x,y)=>x-y).join(","),ex=examples[key]||[],pool=new Set([...targets[ga],...targets[gb],...ex.filter(x=>x<9)].filter(x=>x!==a&&x!==b));
 if(!pool.size)for(const x of [0,6,5,8])if(x!==a&&x!==b)pool.add(x);
 const w=Array(49).fill(0);let n=0;
 for(let i=9;i<49;i++){if(i===a||i===b)continue;const gi=g(i);w[i]=ex.includes(i)?10:gi===ga||gi===gb?5:links[ga].includes(gi)||links[gb].includes(gi)?1:0.06;n+=w[i];}
 // Preview tuning: 90% ordinary, 10% target, rare fish max 0.3%, even for pairs related only to fish.
 const regular=[...pool].filter(x=>x!==7);const fish=pool.has(7)?0.003:0;
 if(!regular.length)for(const x of [5,8,6,0])if(x!==a&&x!==b){regular.push(x);break;}
 for(let i=9;i<49;i++)w[i]=w[i]/n*0.9;
 let t=regular.reduce((s,x)=>s+(ex.includes(x)?2:1),0);for(const i of regular)w[i]=(0.1-fish)*(ex.includes(i)?2:1)/t;w[7]=fish;return w;
}
export function fusionRisk(s,a,b){
 check(s);checkItem(a);checkItem(b);
 guard(available(s,a)>=(a===b?2:1)&&available(s,b)>=1,"ไอเทมพร้อมใช้ไม่เพียงพอ");
 return !s.crafted&&[...new Set([a,b])].some(i=>i<9&&available(s,i)-(a===i?1:0)-(b===i?1:0)<REQUIRED[i]);
}
export function fuseCollection(s,{a,b,confirmRisk=false,now=Date.now(),random=randomInt}){
 active(now);const risk=fusionRisk(s,a,b);guard(!risk||confirmRisk===true,"กรุณายืนยันการใช้ไอเทมเป้าหมายก่อนผสม",409);
 const roll=random(1000000000);guard(Number.isInteger(roll)&&roll>=0&&roll<1000000000,"ระบบสุ่มไม่ถูกต้อง",503);
 let result=-1;
 if(roll>=150000000){const w=fusionWeights(a,b).map((v,i)=>i<9?v:v*75/90);let r=roll/1000000000-.15;for(let i=0;i<w.length;i++){r-=w[i];if(r<0&&w[i]>0){result=i;break}}if(result<0)result=w.findLastIndex(v=>v>0);guard(result>=0,"ระบบสุ่มไม่ถูกต้อง",503)}
 const next={...s,owned:[...s.owned],received:receivedCounts(s)};next.owned[a]--;next.owned[b]--;
 if(result>=0){guard(validCount(next.owned[result]+1),"ข้อมูลคลังไม่ถูกต้อง",503);next.owned[result]++;if(result<9)next.received[result]=Math.min(REQUIRED[result],next.received[result]+1)}
 return {state:next,result,failed:result<0};
}
