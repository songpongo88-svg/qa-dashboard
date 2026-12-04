import React,{useState} from "react";
import {BACKFILL_MONTHS,currentRewardMonths} from "./lib/qaPerformanceRewardPolicy";
import {buildRewardAudit,type AuditAccount,type AuditResult} from "./lib/qaPerformanceRewardAudit";
import {fetchMonthlyResultLocks,type MonthlyResultLock} from "./monthlyResultLockStore";

export default function QAPerformanceRewardAdminAudit({accounts,enabled}:{accounts:AuditAccount[];enabled:boolean}){
  const [rows,setRows]=useState<AuditResult[]|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [person,setPerson]=useState("");
  const [month,setMonth]=useState("all");
  const [stamp,setStamp]=useState("");
  async function refresh(){
    if(!enabled||busy)return;
    setBusy(true);setRows(null);setError("");setStamp("");
    try{
      const now=new Date();
      const months=[...new Set([...BACKFILL_MONTHS,...currentRewardMonths(now)])];
      const {loadCanonicalReportData}=await import("./DashboardMockup");
      const report=await loadCanonicalReportData(undefined,{requireCompleteAppeals:true});
      const locks:MonthlyResultLock[]=[];
      // Sequential month reads avoid a burst of 11 Firestore requests.
      for(const key of months)locks.push(...await fetchMonthlyResultLocks(key));
      const result=buildRewardAudit(accounts,report.cases,locks,months,now);
      setRows(result);setStamp(now.toISOString());
    }catch(e){setError(e instanceof Error?e.message:"ตรวจสอบข้อมูล QA ไม่สำเร็จ");}
    finally{setBusy(false);}
  }
  const visible=(rows||[]).filter(r=>(!person||r.username===person)&&(month==="all"||r.monthKey===month));
  const eligible=visible.filter(r=>["Scheduled","Ready"].includes(r.status));
  const amount=eligible.reduce((sum,r)=>sum+(r.amount||0),0);
  const n=(v:number)=>v.toLocaleString("en-US");
  return <section className="sa-box" style={{marginTop:16}} aria-label="QA Performance Reward audit">
    <h3>QA Performance Reward · ตรวจสอบก่อนจ่าย</h3>
    <p className="sa-muted">อ่านคะแนนจาก Dashboard รวม Appeal และตรวจสถานะการยืนยันรายเดือน ไม่เพิ่มหรือหัก Sparks จากการตรวจสอบนี้</p>
    <button type="button" className="sa-primary" disabled={!enabled||busy} onClick={()=>void refresh()}>{busy?"กำลังตรวจสอบข้อมูล QA…":"ตรวจสอบยอดรางวัลย้อนหลัง"}</button>
    {error&&<p role="alert">{error} · ยังไม่ยืนยันยอดรางวัล</p>}
    {rows&&<>
      <p className="sa-muted">ตรวจเมื่อ {new Date(stamp).toLocaleString("th-TH",{timeZone:"Asia/Bangkok"})} · เป็นยอดตรวจสอบเบื้องต้น ไม่ใช่ใบเสร็จการจ่าย</p>
      <div style={{display:"flex",gap:12,flexWrap:"wrap",margin:"12px 0"}}>
        <label>User <select value={person} onChange={e=>setPerson(e.target.value)}><option value="">ทั้งหมด</option>{accounts.map(a=><option key={a.username} value={a.username.trim().toLowerCase()}>{a.displayName}</option>)}</select></label>
        <label>เดือน <select value={month} onChange={e=>setMonth(e.target.value)}><option value="all">ทั้งหมด</option>{[...new Set(rows.map(r=>r.monthKey))].map(m=><option key={m}>{m}</option>)}</select></label>
      </div>
      <p><strong>ยอดเข้าเงื่อนไข {n(amount)} Sparks</strong> · {eligible.length} รายการ · รอตรวจสอบ {visible.filter(r=>r.status==="On Hold"||r.status==="Unavailable").length} รายการ</p>
      <div style={{overflowX:"auto"}}><table style={{width:"100%",minWidth:760,textAlign:"left"}}><thead><tr>{["User","เดือน","เคส","QA Score","Grade","Sparks","สถานะ"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
        {visible.map(r=><tr key={r.username+":"+r.monthKey}><td>{r.displayName}</td><td>{r.monthKey}</td><td>{r.caseCount}/{r.requiredCases}</td><td>{r.score===null?"—":r.score.toFixed(2)+"%"}</td><td>{r.grade??"—"}</td><td>{r.amount===null?"—":n(r.amount)}</td><td>{r.status}{r.reason?<small style={{display:"block"}}>{r.reason}</small>:null}</td></tr>)}
      </tbody></table></div>
    </>}
  </section>;
}
