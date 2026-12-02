import {createHash, randomInt} from "node:crypto";

// Approved V9: fixed ingredients, different stable per-member probabilities.
// Server-only module; never send weights or pity counters to the browser.
export const START=Date.parse("2026-12-15T00:00:00+07:00");
export const END=Date.parse("2026-12-31T00:00:00+07:00");
export const ROLLOVER=Date.parse("2027-01-01T00:00:00+07:00");
export const EVENT="final-collection-2026";
export const TARGETS=Object.freeze(["มะนาว","หัวหอมใหญ่","พริกชี้ฟ้า","ใบกะเพรา","แตงกวา","ข้าวหลาม","กล้วย","ปลา","ใบตอง"]);
export const GENERAL=Object.freeze(["แอปเปิล","แตงโม","แครอท","มันฝรั่ง","มะเขือเทศ","ไข่ไก่","มะพร้าว","เห็ด","ข้าวโพด","กระเทียม","สับปะรด","มะม่วง","บรอกโคลี","ขนมปัง","ก้อนหิน","สตรอว์เบอร์รี","เชอร์รี","องุ่น","ส้ม","ลูกแพร์","กีวี","พีช","เมลอน","อะโวคาโด","มะเขือม่วง","ผักกาด","ถั่วลันเตา","เกาลัด","ถั่วลิสง","ชีส","โดนัท","คุกกี้","ครัวซองต์","เพรทเซล","ข้าวปั้น","มันหวาน","น้ำผึ้ง","เปลือกหอย","ขนนก","ลูกฟุตบอล"]);
export const ITEMS=Object.freeze([...TARGETS,...GENERAL]);
export const LIMIT=600;
export const FISH=7;
export const phase=(now=Date.now())=>now<START?"hidden":now<END?"open":"ended";
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
const guard=(test,message,status=409)=>{if(!test)throw Object.assign(new Error(message),{status})};
const weights=[48,7,32,43,10,18,26,15]; // integer tenths of a percentage point
export function profileFor(username){
  guard(typeof username==="string"&&username.length>0,"บัญชีไม่ถูกต้อง",403);
  // Stable permutation, fixed throughout the event. Fish stays at 0.1%.
  const h=createHash("sha256").update(EVENT+":"+username).digest();
  const p=[...weights];
  for(let i=p.length-1;i>0;i--){const j=h[i]%(i+1);[p[i],p[j]]=[p[j],p[i]]}
  p.splice(FISH,0,1);
  return [...p,...GENERAL.map(()=>20)];
}
export function initialCollection(){return {owned:ITEMS.map(()=>0),reserved:ITEMS.map(()=>0),draws:0,crafted:false,saleUnits:0,seen:TARGETS.map(()=>false),junk:0,salePaid:0,last:[],shareCodes:[],logs:[]};}
function check(s){
  guard(s&&Array.isArray(s.owned)&&s.owned.length===49&&s.owned.every(validCount)&&Array.isArray(s.reserved)&&s.reserved.length===49&&s.reserved.every((n,i)=>validCount(n)&&n<=s.owned[i])&&validCount(s.draws)&&validCount(s.saleUnits)&&s.saleUnits<5&&typeof s.crafted==="boolean","ข้อมูลคลังไม่ถูกต้อง",503);
}
export function available(s,i){return s.owned[i]-s.reserved[i]}
function checkItem(i){guard(Number.isInteger(i)&&i>=0&&i<49,"ไอเทมไม่ถูกต้อง",400)}
function active(now){guard(phase(now)==="open","กิจกรรมยังไม่เปิดหรือสิ้นสุดแล้ว",423)}
export function drawCollection(s,{username,count,balance,now=Date.now(),random=randomInt}){
  active(now);check(s);guard(count===1||count===5,"จำนวนสุ่มไม่ถูกต้อง",400);
  guard(validCount(balance)&&balance>=count,"Sparks ไม่เพียงพอ");
  const next={...s,owned:[...s.owned],reserved:[...s.reserved],seen:TARGETS.map((_,i)=>Boolean(s.seen?.[i]||s.owned[i])),junk:s.junk||0},rewards=[],base=profileFor(username);
  for(let j=0;j<count;j++){
    const missing=TARGETS.map((_,i)=>!next.seen[i]?i:-1).filter(i=>i>=0);
    const force=!next.crafted&&missing.length>0&&next.draws<LIMIT&&missing.length>=LIMIT-next.draws;
    const w=force?base.map((v,i)=>missing.includes(i)?v:0):base;
    const total=w.reduce((a,b)=>a+b,0);
    let r=random(total),item=-1;
    guard(Number.isInteger(r)&&r>=0&&r<total,"ระบบสุ่มไม่ถูกต้อง",503);
    for(let i=0;i<w.length;i++){r-=w[i];if(r<0){item=i;break}}
    next.owned[item]++;next.draws++;if(item<9)next.seen[item]=true;else next.junk++;rewards.push(item);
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
  const from={...sender,owned:[...sender.owned],reserved:[...sender.reserved]},to={...receiver,owned:[...receiver.owned],seen:TARGETS.map((_,j)=>Boolean(receiver.seen?.[j]||receiver.owned[j]))};
  from.owned[i]--;from.reserved[i]--;to.owned[i]++;if(i<9)to.seen[i]=true;return {sender:from,receiver:to};
}
export function sellCollection(s,i,qty,now=Date.now()){
  active(now);check(s);checkItem(i);guard(Number.isSafeInteger(qty)&&qty>0&&qty<=available(s,i),"จำนวนไม่ถูกต้อง");
  const units=qty*(i<9?2:1);guard(Number.isSafeInteger(units+s.saleUnits),"จำนวนไม่ถูกต้อง");
  const sum=units+s.saleUnits,paid=Math.floor(sum/5),next={...s,owned:[...s.owned],saleUnits:sum%5,salePaid:(s.salePaid||0)+paid};
  next.owned[i]-=qty;return {state:next,paid};
}
export function craftCollection(s,now=Date.now()){
  active(now);check(s);guard(!s.crafted&&TARGETS.every((_,i)=>available(s,i)>0),"ยังผสมไม่ได้");
  const next={...s,owned:[...s.owned],crafted:true};for(let i=0;i<9;i++)next.owned[i]--;
  return next;
}
// No mutation on reads. Real wallet integration must atomically consume
// the entitlement on first 2027 mutation, preserve ledger, and never award
// carryover twice. Do not treat this as an independent wallet.
export function eligibleCarryover(wallet,year){
  return year===2027&&Number(wallet.balanceYear||2026)===2026&&wallet.finalCollection2026Crafted===true&&validCount(wallet.balance)?wallet.balance:0;
}
