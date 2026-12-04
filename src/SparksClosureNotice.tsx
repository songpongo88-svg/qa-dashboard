import React,{useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {closureNoticePhase} from "./sparksYearEndRules.mjs";
import "./SparkQuestAnnouncement.css";

export function SparksClosureNotice({active,username}:{active:boolean;username:string}){
  const [phase,setPhase]=useState(()=>closureNoticePhase());
  const key="qa-sparks-closure-2026:"+username.trim().toLowerCase()+":"+phase;
  const [ack,setAck]=useState("");
  useEffect(()=>{if(!active)return;const tick=()=>setPhase(closureNoticePhase());tick();const id=window.setInterval(tick,1000);window.addEventListener("focus",tick);return()=>{window.clearInterval(id);window.removeEventListener("focus",tick)};},[active]);
  useEffect(()=>{if(!active||!phase||!username)return;try{if(localStorage.getItem(key)==="1")setAck(key);}catch{}},[key,active,phase,username]);
  if(!active||!username||!phase||ack===key||typeof document==="undefined")return null;
  try{if(localStorage.getItem(key)==="1")return null;}catch{}
  const close=()=>{setAck(key);try{localStorage.setItem(key,"1")}catch{}};
  // Essential entitlement notice deliberately independent of Announcement Shield.
  return createPortal(<div className="spark-promo-modal-backdrop" data-sparks-closure-notice={phase}>
    <section className="spark-promo-modal" role="dialog" aria-modal="true" aria-label="ประกาศสำคัญ ปิดเหมืองและหีบสมบัติ">
      <div style={{padding:"26px",background:"linear-gradient(155deg,#fffdf7,#f5ebff)",borderRadius:22,color:"#34204f"}}>
        <div style={{fontSize:12,fontWeight:800,letterSpacing:1,color:"#8051a7"}}>QA SPARKS · IMPORTANT NOTICE</div>
        <h2 style={{margin:"10px 0"}}>{phase==="final-day"?"วันนี้วันสุดท้าย!":"แจ้งปิดกิจกรรมสิ้นปี 2026"}</h2>
        <p>ขอแจ้งกำหนดสิ้นสุดกิจกรรม Mining Game และ Hidden Chest วันที่ 31 ธันวาคม 2026</p>
        <div style={{display:"grid",gap:10,margin:"16px 0"}}>
          <div style={{background:"#fff",padding:14,borderRadius:12,border:"1px solid #dac8e8"}}><b>Mining Game · เหมืองคริสตัล</b><p>ขุดรอบสุดท้าย 14:00–16:00 น. และหยุดขาย Mining Lucky Boost เวลา 16:00 น.</p></div>
          <div style={{background:"#fff",padding:14,borderRadius:12,border:"1px solid #dac8e8"}}><b>Hidden Chest · หีบสมบัติ</b><p>เปิดหีบได้ถึง 31 ธันวาคม เวลา 23:59 น.</p></div>
        </div>
        <p>Mining Lucky Boost ที่ซื้อแล้วแต่ยังไม่ได้ใช้ จะคืน Sparks ตามราคาที่ซื้อจริงก่อนสิ้นปี โดยไม่เพิ่มคะแนนสะสม Member Level</p>
        <p>ประวัติการเล่นและประวัติการได้รับรางวัลยังคงอยู่ตามเดิม</p>
        <button type="button" className="spark-promo-join" onClick={close}>รับทราบ</button>
      </div>
    </section>
  </div>,document.body);
}
