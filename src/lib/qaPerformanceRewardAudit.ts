import { canonicalAgentIdentityKey } from "./agentIdentity";
import { scoreToGrade } from "./scoreIncentivePolicy";
import { MONTHLY_KPI_CASE_TARGET, selectMonthlyKpiCases } from "./monthlyKpi";
import { getAppealScoreHold } from "../pendingAppealScore";
import { rewardForMonth, type RewardRow, type MonthlyRewardSnapshot } from "./qaPerformanceRewardPolicy";
import type { CanonicalReportCase } from "../DashboardMockup";
import type { MonthlyResultLock } from "../monthlyResultLockStore";

export type AuditAccount = {username:string; displayName:string; status:string; role:string};
export type AuditResult = RewardRow & {username:string; displayName:string; caseCount:number; requiredCases:number; snapshot:MonthlyRewardSnapshot|null; complete:boolean};
const userKey=(v:unknown)=>String(v||"").trim().toLowerCase();

// Read-only comparison using the same canonical cases and policy as Dashboard.
// Never use an audit row as authorization to credit a wallet.
export function buildRewardAudit(accounts:readonly AuditAccount[],cases:readonly CanonicalReportCase[],
  locks:readonly MonthlyResultLock[],months:readonly string[],now=new Date()):AuditResult[] {
  const results:AuditResult[]=[];
  const names=new Map<string,Set<string>>();
  for(const account of accounts){
    const key=canonicalAgentIdentityKey(account.displayName);
    const matched=names.get(key)||new Set<string>();
    matched.add(userKey(account.username));names.set(key,matched);
  }
  for(const account of accounts){
    const username=userKey(account.username),agent=canonicalAgentIdentityKey(account.displayName);
    if(!username)continue;
    for(const monthKey of months){
      const named=cases.filter(c=>c.monthKey===monthKey && canonicalAgentIdentityKey(c.agent)===agent);
      // Historical rows have no username; allow only a unique canonical name.
      // Explicit target usernames must also match the selected account.
      const ambiguous=!agent||names.get(agent)?.size!==1||named.some(c=>c.targetUsername&&userKey(c.targetUsername)!==username);
      const selected=ambiguous?[]:selectMonthlyKpiCases(named,account.displayName,monthKey);
      const matchedLocks=locks.filter(l=>l.monthKey===monthKey&&canonicalAgentIdentityKey(l.agentName)===agent);
      const lock=matchedLocks.length===1?matchedLocks[0]:null;
      const held=selected.length?getAppealScoreHold(selected):null;
      // Signature Center already treats January–April 2026 as Historical Paid.
      // This is a read-only audit marker, not server authorization for payment.
      const historical=monthKey >= "2026-01" && monthKey <= "2026-04";
      const score=selected.reduce((sum,c)=>sum+c.finalScore,0)/Math.max(1,selected.length);
      const invalidScores=named.some(c=>!c.isTestCase&&(!Number.isFinite(c.finalScore)||c.finalScore<0||c.finalScore>100));
      const snapshot=selected.length?{
        userId:username,monthKey,score,grade:scoreToGrade(score,monthKey),
        caseCount:selected.length,requiredCases:MONTHLY_KPI_CASE_TARGET,
        accountStatus:account.status,finalized:Boolean((historical||lock?.lockedAt&&lock?.revision)&&!held),
        revision:historical?"historical-paid-audit-only":lock?.revision||""
      }:null;
      const complete=!ambiguous&&!invalidScores&&matchedLocks.length<=1;
      const row=rewardForMonth(username,monthKey,now,snapshot,null,complete);
      if(ambiguous)row.reason="Account identity requires verification";
      if(held&&row.status==="On Hold")row.reason=held.label;
      results.push({...row,username,displayName:account.displayName,caseCount:selected.length,requiredCases:MONTHLY_KPI_CASE_TARGET,snapshot,complete});
    }
  }
  return results;
}
