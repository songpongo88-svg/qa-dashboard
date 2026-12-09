import {randomBytes,randomInt} from "node:crypto";
import {EVENT,ITEMS,REQUIRED,REQUIRED_TOTAL,START,END,phase,initialCollection,drawCollection,reserveShare,cancelShare,redeemShare,sellCollection,craftCollection,fuseCollection} from "./finalCollectionRules.js";

const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const guard=(ok,message,status)=>{if(!ok)fail(message,status)};
const num=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const usernameOK=u=>typeof u==="string"&&/^[a-z0-9._-]{1,64}$/.test(u);
const ACTIONS=new Set(["final-collection-state","final-collection-draw","final-collection-share","final-collection-redeem","final-collection-cancel","final-collection-sell","final-collection-craft","final-collection-fuse"]);
export function createFinalCollectionService(db,{clock=Date.now,random,codeGenerator=()=>randomBytes(16).toString("hex").toUpperCase()}={}){
  const {firestoreRequest,readDoc,recordValue,path,updateWrite,createWrite,walletDocumentPath,currentMemberYear,annualEarnedFromWallet,spendableBalance}=db;
  const root="qa_sparks_reward_settings",key=u=>path(root,EVENT+"-player-"+u),codeKey=c=>path(root,EVENT+"-code-"+c);
  const opKey=(u,id)=>path(root,EVENT+"-op-"+u+"-"+id);
  const write=(p,v,d)=>d?updateWrite(p,v,d):createWrite(p,v);
  const publicState=(s,balance,now,wallet={})=>({ok:true,phase:phase(now),serverNow:now,start:START,end:END,required:REQUIRED,requiredTotal:REQUIRED_TOTAL,balance,owned:s.owned,reserved:now>=END?s.reserved.map(()=>0):s.reserved,crafted:s.crafted,carriedAt:String(wallet.finalCollection2026CarriedAt||""),carriedAmount:wallet.finalCollection2026CarriedAt?num(wallet.finalCollection2026CarriedAmount):null,saleUnits:now>=END?0:s.saleUnits,draws:s.draws,junk:s.junk||0,salePaid:s.salePaid||0,last:s.last||[],shareCodes:(s.shareCodes||[]).map(c=>({...c,status:now>=END&&c.status==="pending"?"expired":c.status})),logs:s.logs||[],fusionHistory:s.fusionHistory||[],fusionSuccess:num(s.fusionSuccess),fusionFailed:num(s.fusionFailed)});
  const log=(s,text,at)=>({...s,logs:[{text,at},...(s.logs||[])].slice(0,50)});
  const retain=codes=>[...codes.filter(c=>c.status==="pending"),...codes.filter(c=>c.status!=="pending").slice(-50)];
  const closeCode=(s,code,status)=>({...s,shareCodes:retain((s.shareCodes||[]).map(c=>c.code===code?{...c,status}:c))});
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
      const wallet=recordValue(wd);
      return publicState(getState(sd),spendableBalance(wallet,currentMemberYear()),now,wallet);
    }
    const id=String(body.requestId||"");
    guard(/^[a-zA-Z0-9_-]{16,80}$/.test(id),"requestId ไม่ถูกต้อง",400);
    const op=opKey(user,id);
    // Generate once for safe retries. Never use a caller-supplied sharing code.
    const code=action==="final-collection-share"?codeGenerator():String(body.code||"").trim().toUpperCase();
    if(["final-collection-redeem","final-collection-cancel","final-collection-share"].includes(action))guard(/^[0-9A-F]{32}$/.test(code),"โค้ดไม่ถูกต้อง",400);
    let fusionRoll;
    const stableFusionRandom=n=>{if(fusionRoll===undefined)fusionRoll=(random||randomInt)(n);return fusionRoll};
    return transact(async tx=>{
      const timestamp=clock();
      guard(phase(timestamp)==="open","กิจกรรมยังไม่เปิดหรือสิ้นสุดแล้ว",423);
      const [wd,sd,od]=await Promise.all([readDoc(wp,tx),readDoc(sp,tx),readDoc(op,tx)]);
      const wallet=recordValue(wd),year=currentMemberYear();
      guard(wd&&year===2026,"ไม่พบกระเป๋า Sparks ที่ใช้งานได้",409);
      const balance=spendableBalance(wallet,year),state=getState(sd);
      const fingerprint=JSON.stringify([action,body.item??null,body.qty??null,body.count??null,action==="final-collection-share"?null:code,...(action==="final-collection-fuse"?[body.a??null,body.b??null,body.confirmRisk===true]:[])]);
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
        guard((state.shareCodes||[]).filter(c=>c.status==="pending").length<100,"มีโค้ดที่รอรับจำนวนมาก กรุณายกเลิกหรือให้เพื่อนรับก่อน");
        next=reserveShare(state,body.item,timestamp);
        next={...next,shareCodes:retain([...(state.shareCodes||[]),{code,item:body.item,status:"pending"}])};
        next=log(next,"สร้างโค้ด "+ITEMS[body.item]+" ×1",new Date(timestamp).toISOString());
        extra.push(createWrite(codeKey(code),{from:user,item:body.item,status:"pending",createdAt:new Date(timestamp).toISOString(),expiresAt:END}));
        receipt={code,item:body.item};
      }else if(action==="final-collection-redeem"||action==="final-collection-cancel"){
        const cp=codeKey(code),cd=await readDoc(cp,tx),c=recordValue(cd);
        guard(cd&&c.status==="pending"&&c.expiresAt===END&&timestamp<END&&usernameOK(c.from),"โค้ดไม่พร้อมใช้งาน");
        if(action==="final-collection-cancel"){
          guard(c.from===user,"ไม่สามารถยกเลิกโค้ดของผู้อื่น",403);
          next=closeCode(cancelShare(state,c.item,timestamp),code,"cancelled");
          next=log(next,"ยกเลิกโค้ด "+ITEMS[c.item],new Date(timestamp).toISOString());
          extra.push(updateWrite(cp,{status:"cancelled",closedAt:new Date(timestamp).toISOString()},cd));
        }else{
          guard(c.from!==user,"ไม่สามารถใช้โค้ดของตนเอง",403);
          const senderKey=key(c.from),senderDoc=await readDoc(senderKey,tx);
          guard(senderDoc,"ไม่พบไอเทมของผู้แชร์");
          const x=redeemShare(getState(senderDoc),state,c.item,timestamp);
          const at=new Date(timestamp).toISOString();
          next=log(x.receiver,"รับ "+ITEMS[c.item]+" ×1 จากสมาชิก",at);
          const sender=log(closeCode(x.sender,code,"used"),"แชร์ "+ITEMS[c.item]+" ×1 สำเร็จ",at);
          extra.push(updateWrite(senderKey,sender,senderDoc),updateWrite(cp,{status:"used",to:user,closedAt:at},cd),
            createWrite(walletDocumentPath(c.from)+"/history/"+EVENT+"-share-"+code,{createdAt:at,source:EVENT,performedBy:user,status:"Completed",type:"event",title:"Final Collection · แชร์ไอเทม",detail:"แชร์ "+ITEMS[c.item]+" ×1 สำเร็จ",amount:0,itemName:ITEMS[c.item],itemId:String(c.item)}));
        }
        receipt={item:c.item,code};
      }else if(action==="final-collection-sell"){
        const x=sellCollection(state,body.item,body.qty,timestamp);next=x.state;after=balance+x.paid;receipt={item:body.item,qty:body.qty,amount:x.paid};
        next=log(next,"ขาย "+ITEMS[body.item]+" ×"+body.qty+" · รับ "+x.paid+" Sparks",new Date(timestamp).toISOString());
        if(x.paid)updates={balance:after,balanceYear:year,finalCollectionSaleRefunded:num(wallet.finalCollectionSaleRefunded)+x.paid};
      }else if(action==="final-collection-fuse"){
        const x=fuseCollection(state,{a:body.a,b:body.b,confirmRisk:body.confirmRisk,now:timestamp,random:stableFusionRandom});
        const at=new Date(timestamp).toISOString(),entry={a:body.a,b:body.b,result:x.result,at};
        next={...x.state,fusionHistory:[entry,...(state.fusionHistory||[])].slice(0,50),fusionSuccess:num(state.fusionSuccess)+(x.failed?0:1),fusionFailed:num(state.fusionFailed)+(x.failed?1:0)};
        next=log(next,"ผสม "+ITEMS[body.a]+" + "+ITEMS[body.b]+" · "+(x.failed?"แตกสลาย":ITEMS[x.result]+" ×1"),at);
        receipt={fusion:entry,failed:x.failed,amount:0};
      }else if(action==="final-collection-craft"){
        next=log(craftCollection(state,timestamp),"สร้าง Sparks Transfer 2027 ×1",new Date(timestamp).toISOString());
        guard(wallet.finalCollection2026Crafted!==true,"ได้รับสิทธิ์แล้ว");
        updates={finalCollection2026Crafted:true,finalCollection2026CraftedAt:new Date(timestamp).toISOString()};
        receipt={crafted:true};
      }
      const last=clock();guard(phase(last)==="open","กิจกรรมสิ้นสุดแล้ว",423);
      const at=new Date(last).toISOString();
      const writes=[write(sp,next,sd),...extra,createWrite(op,{fingerprint,receipt,createdAt:at})];
      if(Object.keys(updates).length)writes.push(updateWrite(wp,{...updates,updatedAt:at},wd));
      // Record every action, including zero-point shares and crafting, once.
      writes.push(createWrite(wp+"/history/"+EVENT+"-"+id,{createdAt:at,source:EVENT,performedBy:user,status:"Completed",type:receipt.amount<0?"spend":"event",title:"The Final Collection 2026",detail:receipt.fusion?"Smart Item Fusion · "+ITEMS[receipt.fusion.a]+" + "+ITEMS[receipt.fusion.b]+" → "+(receipt.failed?"แตกสลาย":ITEMS[receipt.fusion.result]):action,amount:receipt.amount||0,...(receipt.fusion?{fusion:receipt.fusion,failed:receipt.failed}:{}),balanceAfter:after,...(Number.isInteger(receipt.item)?{itemName:ITEMS[receipt.item],itemId:String(receipt.item)}:{}),...(receipt.rewards?{items:receipt.rewards.map(i=>ITEMS[i])}:{})}));
      return {writes,result:{...publicState(next,after,last),...receipt,alreadyApplied:false}};
    });
  }
  return {run};
}
