import {createQaPerformanceRewardService} from "./qaPerformanceRewardService.js";

// Complete server snapshot only; never accept payout amounts, grades or identities from HTTP bodies.
export function createQaPerformanceRewardJob({db,policy,loadSource,verifySourceGuard}){
  const {firestoreRequest,readDoc,recordValue,updateWrite,walletDocumentPath,canReceiveScheduledAward}=db;
  const retryable=e=>["ABORTED","FAILED_PRECONDITION","ALREADY_EXISTS"].includes(e?.firestoreStatus);
  async function writePlan(username,entries){
    for(let attempt=0;attempt<4;attempt++){
      const transaction=(await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}}))?.transaction;
      if(!transaction)throw Error("Unable to start QA reward plan transaction");
      let committed=false;
      try{
        const wp=walletDocumentPath(username),doc=await readDoc(wp,transaction),wallet=recordValue(doc);
        if(wallet.username&&String(wallet.username).trim().toLowerCase()!==username)throw Error("Wallet identity conflict");
        const old=wallet.qaPerformanceRewardPlan||{};
        if(typeof old!=="object"||Array.isArray(old))throw Error("Invalid reward plan index");
        const plan={...old};
        for(const row of entries)plan[row.monthKey]={snapshot:row.snapshot,complete:row.complete};
        if(JSON.stringify(plan)===JSON.stringify(old))return;
        await firestoreRequest(":commit","POST",{transaction,writes:[updateWrite(wp,{username,qaPerformanceRewardPlan:plan},doc)]});
        committed=true;return;
      }catch(e){if(!retryable(e)||attempt===3)throw e;}
      finally{if(!committed)await firestoreRequest(":rollback","POST",{transaction}).catch(()=>{});}
    }
  }
  async function run({now=new Date(),settle=false}={}){
    const source=await loadSource(now);
    if(!Array.isArray(source?.rows)||!source.rows.length||!source?.counts?.canonicalCases)throw Error("Complete QA reward source unavailable");
    const users=new Map(),index=new Map();
    for(const row of source.rows){
      if(!row.username||typeof row.complete!=="boolean")throw Error("Invalid reward source row");
      const key=row.username+"|"+row.monthKey;
      if(index.has(key))throw Error("Duplicate reward source row");
      index.set(key,row);
      const entries=users.get(row.username)||[];entries.push(row);users.set(row.username,entries);
    }
    const service=createQaPerformanceRewardService({...db,loadVerifiedMonthlyResult:async(username,month)=>{
      const row=index.get(username+"|"+month);
      if(!row||!row.complete||!row.snapshot||typeof verifySourceGuard!=="function"||!await verifySourceGuard(row))return {snapshot:null,complete:false};
      return {snapshot:row.snapshot,complete:true};
    }},policy);
    const result={ok:true,sourceCounts:source.counts,users:users.size,planned:0,paid:0,alreadyPaid:0,held:0,failed:0};
    // Bounded sequential work avoids amplifying Firestore quota / wallet contention.
    for(const [username,rows] of users){
      if(!await canReceiveScheduledAward(username))continue;
      try{
        await writePlan(username,rows);result.planned++;
        if(settle)for(const row of rows){
          if(now.getTime()<Date.parse(policy.dueAtForMonth(row.monthKey)))continue;
          if(row.status!=="Ready"){if(row.status==="On Hold"||row.status==="Unavailable")result.held++;continue;}
          const paid=await service.settleMonth(username,row.monthKey,now);
          if(paid.status==="Paid"){if(paid.alreadyApplied)result.alreadyPaid++;else result.paid++;}
          else result.held++;
        }
      }catch(e){result.failed++;result.ok=false;if(e?.status===429||e?.code==="FIRESTORE_RESOURCE_EXHAUSTED")throw e;}
    }
    return result;
  }
  return {run};
}
