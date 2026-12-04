// Internal settlement service. No browser or cron entrypoint is enabled until the canonical QA source is verified.
export function createQaPerformanceRewardService(db, policy) {
  const {firestoreRequest,readDoc,recordValue,updateWrite,createWrite,walletDocumentPath,currentMemberYear,annualEarnedFromWallet,spendableBalance,canReceiveScheduledAward,loadVerifiedMonthlyResult}=db;
  const ledgerPath=(username,month)=>walletDocumentPath(username)+"/history/qa-performance-reward-"+month;
  const safeInt=(value)=>Number.isSafeInteger(value)&&value>=0?value:0;
  function validIdentity(username,month) {
    if(typeof username!=="string"||!username.trim()||!/^(20\d{2})-(0[1-9]|1[0-2])$/.test(month)||month<"2026-01")throw new Error("Invalid reward identity");
  }
  async function settleMonth(username,month,now=new Date()) {
    validIdentity(username,month);
    if(!Number.isFinite(now.getTime())||now.getTime()<Date.parse(policy.dueAtForMonth(month)))return {status:"Scheduled",amount:0};
    // Only the injected authoritative server loader can provide a payable snapshot.
    // Neither client-supplied scores nor unverified/partial reads are accepted.
    if(typeof loadVerifiedMonthlyResult!=="function")throw new Error("Verified QA result source unavailable");
    const wp=walletDocumentPath(username),hp=ledgerPath(username,month);
    for(let attempt=0;attempt<4;attempt++){
      const existing=await readDoc(hp);
      if(existing){
        const h=recordValue(existing);
        if(h.source!=="qa-performance-reward"||h.userId!==username||h.monthKey!==month||!Number.isSafeInteger(h.amount)||h.amount<=0)throw new Error("Reward ledger identity conflict");
        return {status:"Paid",amount:h.amount,alreadyApplied:true};
      }
      if(!await canReceiveScheduledAward(username))return {status:"Not Eligible",amount:0};
      const source=await loadVerifiedMonthlyResult(username,month);
      const row=policy.rewardForMonth(username,month,now,source?.snapshot??null,null,source?.complete===true);
      if(row.status!=="Ready")return {status:row.status,amount:0,reason:row.reason};
      if(!Number.isSafeInteger(row.amount)||row.amount<=0)throw new Error("Invalid reward amount");
      const started=await firestoreRequest(":beginTransaction","POST",{options:{readWrite:{}}});
      const transaction=started?.transaction;
      if(!transaction)throw new Error("Unable to begin reward transaction");
      let committed=false;
      try {
        const [wd,hd]=await Promise.all([readDoc(wp,transaction),readDoc(hp,transaction)]);
        if(hd){const h=recordValue(hd);if(h.source!=="qa-performance-reward"||h.userId!==username||h.monthKey!==month||!Number.isSafeInteger(h.amount)||h.amount<=0)throw new Error("Reward ledger identity conflict");return {status:"Paid",amount:h.amount,alreadyApplied:true};}
        // Recheck status and finalized revision immediately before commit.
        if(!await canReceiveScheduledAward(username))return {status:"Not Eligible",amount:0};
        const fresh=await loadVerifiedMonthlyResult(username,month);
        const checked=policy.rewardForMonth(username,month,now,fresh?.snapshot??null,null,fresh?.complete===true);
        if(checked.status!=="Ready"||checked.amount!==row.amount||fresh.snapshot.revision!==source.snapshot.revision||checked.score!==row.score||checked.grade!==row.grade)return {status:"On Hold",amount:0,reason:"QA result changed before payment"};
        const wallet=recordValue(wd);
        if(wallet.username&&String(wallet.username).trim().toLowerCase()!==username)throw new Error("Wallet identity conflict");
        const year=currentMemberYear(),amount=row.amount,paidAt=new Date().toISOString();
        const balance=spendableBalance(wallet,year)+amount;
        const lifetime=Math.max(safeInt(wallet.totalEarned),safeInt(wallet.firstLogin?.amount));
        const annual=annualEarnedFromWallet(wallet,year);
        const oldReceipts=wallet.qaPerformanceRewardReceipts;
        if(oldReceipts!==undefined&&(!oldReceipts||typeof oldReceipts!=="object"||Array.isArray(oldReceipts)))throw new Error("Reward receipt index invalid");
        if(oldReceipts?.[month])throw new Error("Reward receipt index exists without ledger");
        const receiptIndex={...(oldReceipts||{}),[month]:{userId:username,monthKey:month,grade:row.grade,score:row.score,amount,paidAt,revision:source.snapshot.revision}};
        await firestoreRequest(":commit","POST",{transaction,writes:[
          updateWrite(wp,{username,balance,balanceYear:year,totalEarned:lifetime+amount,memberYear:year,memberYearEarned:annual+amount,rewardOrders:safeInt(wallet.rewardOrders),qaPerformanceRewardReceipts:receiptIndex,updatedAt:paidAt},wd),
          createWrite(hp,{createdAt:paidAt,paidAt,type:"earn",source:"qa-performance-reward",title:"QA Performance Reward",detail:month+" · Grade "+row.grade,userId:username,monthKey:month,grade:row.grade,score:row.score,amount,balanceAfter:balance,revision:source.snapshot.revision,performedBy:"system",status:"Completed"})
        ]});
        committed=true;
        return {status:"Paid",amount,alreadyApplied:false,balance};
      } catch(e) {
        if(!["ABORTED","FAILED_PRECONDITION","ALREADY_EXISTS"].includes(e?.firestoreStatus)||attempt===3)throw e;
      } finally {
        if(!committed)await firestoreRequest(":rollback","POST",{transaction}).catch(()=>{});
      }
    }
    throw new Error("QA reward transaction contention");
  }
  return {settleMonth};
}
