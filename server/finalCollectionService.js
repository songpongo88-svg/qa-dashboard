import {randomBytes} from "node:crypto";
import {EVENT,ITEMS,START,END,phase,initialCollection,drawCollection,reserveShare,cancelShare,redeemShare,sellCollection,craftCollection} from "./finalCollectionRules.js";

const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const guard=(ok,message,status)=>{if(!ok)fail(message,status)};
const num=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const usernameOK=u=>typeof u==="string"&&/^[a-z0-9._-]{1,64}$/.test(u);
const ACTIONS=new Set(["final-collection-state","final-collection-draw","final-collection-share","final-collection-redeem","final-collection-cancel","final-collection-sell","final-collection-craft"]);
export function createFinalCollectionService(db,{clock=Date.now,random,codeGenerator=()=>randomBytes(16).toString("hex").toUpperCase()}={}){
  const {firestoreRequest,readDoc,recordValue,path,updateWrite,createWrite,walletDocumentPath,currentMemberYear,annualEarnedFromWallet,spendableBalance}=db;
  const root="qa_sparks_reward_settings",key=u=>path(root,EVENT+"-player-"+u),codeKey=c=>path(root,EVENT+"-code-"+c);
  const opKey=(u,id)=>path(root,EVENT+"-op-"+u+"-"+id);
  const write=(p,v,d)=>d?updateWrite(p,v,d):createWrite(p,v);
  const publicState=(s,balance,now)=>({ok:true,phase:phase(now),serverNow:now,start:START,end:END,balance,owned:s.owned,reserved:s.reserved,crafted:s.crafted,saleUnits:s.saleUnits,draws:s.draws});
  const getState=d=>d?recordValue(d):initialCollection();
  async function transact(work){
    for(let attempt=0;attempt<4;attempt++){
      const tx=(await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}}))?.transaction;
      guard(tx,"ไม่สามารถเริ่มรายการได้",503);
      let committed=false;
      try{
        const {writes,result}=await work(tx);
        if(writes.length){await firestoreRequest(":commit","POST",{transaction:tx,writes});committed=true}
        return result;
      }catch(e){
        if(["ABORTED","FAILED_PRECONDITION","ALREADY_EXISTS"].includes(e?.firestoreStatus)&&attempt<3)continue;
        throw e;
      }finally{if(!committed)await firestoreRequest(":rollback","POST",{transaction:tx}).catch(()=>{})}
    }
    fail("มีรายการพร้อมกัน กรุณาลองใหม่");
  }
  async function run(body,actor){
    const user=actor?.username,action=body.action;
    guard(usernameOK(user),"บัญชีไม่ถูกต้อง",403);guard(ACTIONS.has(action),"คำสั่งไม่ถูกต้อง",400);
    const readOnly=action==="final-collection-state",now=clock(),status=phase(now);
    if(status==="hidden"){
      if(readOnly)return {ok:true,phase:"hidden",serverNow:now};
      fail("กิจกรรมยังไม่เปิด",423);
    }
    if(status!=="open"&&!readOnly)fail("กิจกรรมสิ้นสุดแล้ว",423);
    const wp=walletDocumentPath(user),sp=key(user);
    if(readOnly){
      const [wd,sd]=await Promise.all([readDoc(wp),readDoc(sp)]);
      return publicState(getState(sd),spendableBalance(recordValue(wd),currentMemberYear()),now);
    }
    const id=String(body.requestId||"");
    guard(/^[a-zA-Z0-9_-]{16,80}$/.test(id),"requestId ไม่ถูกต้อง",400);
    const op=opKey(user,id);
    // Generate once for safe retries. Never use a caller-supplied sharing code.
    const code=action==="final-collection-share"?codeGenerator():String(body.code||"").trim().toUpperCase();
    if(["final-collection-redeem","final-collection-cancel","final-collection-share"].includes(action))guard(/^[0-9A-F]{32}$/.test(code),"โค้ดไม่ถูกต้อง",400);
    return transact(async tx=>{
      const timestamp=clock();
      guard(phase(timestamp)==="open","กิจกรรมยังไม่เปิดหรือสิ้นสุดแล้ว",423);
      const [wd,sd,od]=await Promise.all([readDoc(wp,tx),readDoc(sp,tx),readDoc(op,tx)]);
      const wallet=recordValue(wd),year=currentMemberYear();
      guard(wd&&year===2026,"ไม่พบกระเป๋า Sparks ที่ใช้งานได้",409);
      const balance=spendableBalance(wallet,year),state=getState(sd);
      const fingerprint=JSON.stringify([action,body.item??null,body.qty??null,body.count??null,action==="final-collection-share"?null:code]);
      if(od){
        const prev=recordValue(od);guard(prev.fingerprint===fingerprint,"requestId ถูกใช้กับรายการอื่นแล้ว",409);
        return {writes:[],result:{...publicState(state,balance,timestamp),...prev.receipt,alreadyApplied:true}};
      }
      let next=state,after=balance,updates={},receipt={},extra=[];
      if(action==="final-collection-draw"){
        const x=drawCollection(state,{username:user,count:body.count,balance,now:timestamp,random});
        next=x.state;after=x.balance;receipt={rewards:x.rewards,amount:-x.cost};
        updates={balance:after,balanceYear:year,totalSpent:num(wallet.totalSpent)+x.cost};
      }else if(action==="final-collection-share"){
        const existing=await readDoc(codeKey(code),tx);guard(!existing,"ไม่สามารถสร้างโค้ด กรุณาลองใหม่",409);
        next=reserveShare(state,body.item,timestamp);
        extra.push(createWrite(codeKey(code),{from:user,item:body.item,status:"pending",createdAt:new Date(timestamp).toISOString(),expiresAt:END}));
        receipt={code,item:body.item};
      }else if(action==="final-collection-redeem"||action==="final-collection-cancel"){
        const cp=codeKey(code),cd=await readDoc(cp,tx),c=recordValue(cd);
        guard(cd&&c.status==="pending"&&c.expiresAt===END&&timestamp<END&&usernameOK(c.from),"โค้ดไม่พร้อมใช้งาน");
        if(action==="final-collection-cancel"){
          guard(c.from===user,"ไม่สามารถยกเลิกโค้ดของผู้อื่น",403);
          next=cancelShare(state,c.item,timestamp);
          extra.push(updateWrite(cp,{status:"cancelled",closedAt:new Date(timestamp).toISOString()},cd));
        }else{
          guard(c.from!==user,"ไม่สามารถใช้โค้ดของตนเอง",403);
          const senderKey=key(c.from),senderDoc=await readDoc(senderKey,tx);
          guard(senderDoc,"ไม่พบไอเทมของผู้แชร์");
          const x=redeemShare(getState(senderDoc),state,c.item,timestamp);next=x.receiver;
          extra.push(updateWrite(senderKey,x.sender,senderDoc),updateWrite(cp,{status:"used",to:user,closedAt:new Date(timestamp).toISOString()},cd));
        }
        receipt={item:c.item,code};
      }else if(action==="final-collection-sell"){
        const x=sellCollection(state,body.item,body.qty,timestamp);next=x.state;after=balance+x.paid;receipt={item:body.item,qty:body.qty,amount:x.paid};
        if(x.paid)updates={balance:after,balanceYear:year,totalEarned:num(wallet.totalEarned)+x.paid,memberYear:year,memberYearEarned:annualEarnedFromWallet(wallet,year)+x.paid};
      }else if(action==="final-collection-craft"){
        next=craftCollection(state,timestamp);
        guard(wallet.finalCollection2026Crafted!==true,"ได้รับสิทธิ์แล้ว");
        updates={finalCollection2026Crafted:true,finalCollection2026CraftedAt:new Date(timestamp).toISOString()};
        receipt={crafted:true};
      }
      const last=clock();guard(phase(last)==="open","กิจกรรมสิ้นสุดแล้ว",423);
      const at=new Date(last).toISOString();
      const writes=[write(sp,next,sd),...extra,createWrite(op,{fingerprint,receipt,createdAt:at})];
      if(Object.keys(updates).length)writes.push(updateWrite(wp,{...updates,updatedAt:at},wd));
      // Record every action, including zero-point shares and crafting, once.
      writes.push(createWrite(wp+"/history/"+EVENT+"-"+id,{createdAt:at,source:EVENT,performedBy:user,status:"Completed",type:receipt.amount<0?"spend":receipt.amount>0?"earn":"item",title:"The Final Collection 2026",detail:action,amount:receipt.amount||0,balanceAfter:after,...(Number.isInteger(receipt.item)?{itemName:ITEMS[receipt.item],itemId:receipt.item}:{}),...(receipt.rewards?{items:receipt.rewards.map(i=>ITEMS[i])}:{})}));
      return {writes,result:{...publicState(next,after,last),...receipt,alreadyApplied:false}};
    });
  }
  return {run};
}
