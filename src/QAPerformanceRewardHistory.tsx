import React,{useMemo,useState} from "react";
import {currentRewardMonths,type RewardRow} from "./lib/qaPerformanceRewardPolicy";

const labels:Record<RewardRow["status"],string>={Scheduled:"รอจ่าย",Ready:"ถึงกำหนดจ่าย",Paid:"จ่ายแล้ว","On Hold":"รอยืนยันผล", "Not Eligible":"ไม่ได้รับสิทธิ์","No Evaluation":"ไม่มีผลประเมิน",Reversed:"ปรับคืนแล้ว",Unavailable:"ตรวจสอบข้อมูลไม่ได้"};
const monthLabel=(key:string)=>new Intl.DateTimeFormat("th-TH",{month:"short",year:"numeric",calendar:"gregory",timeZone:"UTC"}).format(new Date(key+"-01T00:00:00Z"));
const dateLabel=(date:string)=>new Intl.DateTimeFormat("th-TH",{day:"numeric",month:"short",year:"numeric",calendar:"gregory",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Bangkok"}).format(new Date(date));
const num=(n:number)=>n.toLocaleString("en-US");
type Props={rows:readonly RewardRow[];now?:Date;loading?:boolean;error?:string};
export default function QAPerformanceRewardHistory({rows,now=new Date(),loading=false,error=""}:Props){
  const [history,setHistory]=useState(false);
  const currentMonths=currentRewardMonths(now);
  const visible=useMemo(()=>rows.filter(r=>history||currentMonths.includes(r.monthKey)).slice().sort((a,b)=>a.monthKey.localeCompare(b.monthKey)),[rows,history,currentMonths.join(",")]);
  const scheduled=visible.filter(r=>r.status==="Scheduled"||r.status==="Ready").reduce((n,r)=>n+(r.amount??0),0);
  const paid=visible.reduce((n,r)=>n+r.netPaid,0);
  const adjustment=visible.reduce((n,r)=>n+(r.paidAt?Math.max(0,(r.amount??0)-r.netPaid):0),0);
  return <section className="qa-performance-reward" aria-label="QA Performance Reward" style={{border:"1px solid #d9dce5",borderRadius:16,padding:18,margin:"16px 0",background:"var(--qa-card-bg, transparent)"}}>
    <header style={{display:"flex",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:12}}>
      <div><h3 style={{margin:0}}>QA Performance Reward</h3><small>{history?"ประวัติรางวัลทั้งหมด":currentMonths.length>1?"รอบจ่ายย้อนหลัง มกราคม–พฤศจิกายน 2026":monthLabel(currentMonths[0])}</small></div>
      <button type="button" onClick={()=>setHistory(v=>!v)}>{history?"รอบปัจจุบัน":"Reward History"}</button>
    </header>
    {loading?<p role="status">กำลังตรวจสอบผล QA และประวัติรางวัล</p>:error?<p role="alert">{error}</p>:<>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(115px,1fr))",gap:12,margin:"16px 0"}}>
        {[["รอจ่าย",scheduled],["ได้รับสุทธิ",paid],["ปรับคืน",adjustment]].map(([label,value])=><div key={label} style={{border:"1px solid #d9dce5",borderRadius:12,padding:12}}><small>{label}</small><strong style={{display:"block",fontSize:22}}>{num(Number(value))}</strong><small>Sparks</small></div>)}
      </div>
      {!visible.length?<p>ยังไม่มีข้อมูลรางวัลที่ยืนยันจากระบบ</p>:<div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",textAlign:"left",minWidth:680}}><thead><tr>{["เดือน QA","คะแนน","เกรด","Sparks","กำหนดจ่าย","สถานะ","จ่ายจริง"].map(t=><th key={t} style={{padding:"8px"}}>{t}</th>)}</tr></thead><tbody>
        {visible.map(r=><tr key={r.monthKey} style={{borderTop:"1px solid #d9dce5"}}><td style={{padding:"8px"}}>{monthLabel(r.monthKey)}</td><td>{r.score===null?"—":r.score.toFixed(2)+"%"}</td><td>{r.grade??"—"}</td><td>{r.amount===null?"—":num(r.amount)}</td><td>{dateLabel(r.dueAt)}</td><td><strong>{labels[r.status]}</strong>{r.reason&&<small style={{display:"block"}}>{r.reason}</small>}</td><td>{r.paidAt?dateLabel(r.paidAt):"—"}</td></tr>)}
      </tbody></table></div>}
      <p style={{fontSize:12}}>จ่ายทุกวันที่ 16 เวลา 11:00 น. (เวลาไทย) เฉพาะผลประเมิน Final ที่เข้าเงื่อนไข ไม่รวม RBH Promo Code</p>
    </>}
  </section>;
}
