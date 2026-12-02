import React,{useEffect,useRef,useState} from "react";
import {announcementDismissed,dismissAnnouncement,finalCollectionAnnouncementActive,FINAL_COLLECTION_JOIN_EVENT,rememberFinalCollectionJoin} from "./finalCollectionAnnouncement.mjs";
import "./FinalCollectionAnnouncement.css";

const enabled=()=>import.meta.env?.VITE_SPARKS_FINAL_COLLECTION_2026_ENABLED==="1"&&import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY!=="1";
function storage(kind:"localStorage"|"sessionStorage"){try{return window[kind]}catch{return undefined}}
function useEventActive(){
 const [active,setActive]=useState(()=>enabled()&&finalCollectionAnnouncementActive());
 useEffect(()=>{
  if(!enabled())return;
  const tick=()=>setActive(finalCollectionAnnouncementActive());
  tick();const id=window.setInterval(tick,30_000);window.addEventListener("focus",tick);
  return()=>{window.clearInterval(id);window.removeEventListener("focus",tick)};
 },[]);
 return active;
}
export function startFinalCollectionFromAnnouncement(username:string,sessionId:string,onNavigate:()=>void){
 if(!enabled()||!finalCollectionAnnouncementActive()||!rememberFinalCollectionJoin(username,sessionId,storage("sessionStorage")))return;
 onNavigate();
 window.dispatchEvent(new Event(FINAL_COLLECTION_JOIN_EVENT));
}
function Poster({onJoin}:{onJoin:()=>void}){
 return <div className="fc-announce-content">
  <div className="fc-announce-eyebrow">QA SPARKS · YEAR-END SPECIAL</div>
  <div className="fc-announce-hero">
   <div><h2 id="fc-announce-title">THE FINAL<br/>COLLECTION <span>2026</span></h2>
    <p>ภารกิจสะสมไอเทมส่งท้ายปี</p>
    <div className="fc-announce-date">15 – 30 ธันวาคม 2026</div></div>
   <img src="/games/final-collection/relic.svg" alt="Sparks Transfer 2027"/>
  </div>
  <div className="fc-announce-reward"><span>SPARKS TRANSFER 2027</span><strong>ยกยอด Sparks คงเหลือ 100%</strong><small>สะสมครบ ผสมสำเร็จ เก็บคะแนนไว้ใช้ปีหน้า</small></div>
  <h3>เงื่อนไขการเล่น</h3>
  <ol className="fc-announce-rules">
   <li>เปิดตะกร้า 1 Spark ต่อไอเทม หรือ 5 Sparks ต่อ 5 ไอเทม สุ่มได้ไม่จำกัดตามยอดคงเหลือ</li>
   <li>สะสมไอเทมเป้าหมาย 9 ชนิด อย่างละ 1 ชิ้น จากทั้งหมด 49 ชนิด</li>
   <li>แชร์ไอเทมผ่านโค้ดใช้ครั้งเดียว หรือขายคืน: ไอเทมทั่วไป 0.2 เครดิต และไอเทมเป้าหมาย 0.4 เครดิต (ครบ 1 เครดิตรับ 1 Spark)</li>
   <li>ผสมครบใน Crafting Center รับ Sparks Transfer 2027 เข้าคลัง 1 ชิ้นต่อบัญชี ขายหรือแชร์ไอเทมพิเศษไม่ได้</li>
   <li>ผู้ที่ผสมสำเร็จจะได้รับสิทธิ์โอนยอด Sparks คงเหลือ ณ สิ้นปีไปปี 2027 อัตโนมัติ คะแนนระดับสมาชิกเริ่มสะสมใหม่ตามเดิม</li>
  </ol>
  <p className="fc-announce-deadline">หมดเขต 30 ธันวาคม 2026 เวลา 23:59 น. (เวลาไทย)</p>
  <button type="button" className="fc-announce-join" data-final-collection-announcement-join="true" onClick={onJoin}>เข้าร่วมกิจกรรม <span aria-hidden="true">→</span></button>
  <small className="fc-announce-footnote">ระบบตรวจสอบสิทธิ์ QA Sparks ก่อนเข้าเล่น · ยังไม่หักคะแนนจนกว่าจะกดสุ่ม</small>
 </div>;
}
export function FinalCollectionAnnouncementSlot({username,sessionId,blocked,onJoin,children}:{username:string;sessionId:string;blocked:boolean;onJoin:()=>void;children:React.ReactNode}){
 const active=useEventActive();
 const identity=username.trim().toLowerCase()+":"+sessionId;
 const [dismissed,setDismissed]=useState("");
 const dialog=useRef<HTMLDialogElement>(null);
 const shown=active&&!blocked&&Boolean(username&&sessionId)&&dismissed!==identity&&!announcementDismissed(username,sessionId,storage("localStorage"));
 const close=()=>{dismissAnnouncement(username,sessionId,storage("localStorage"));setDismissed(identity)};
 useEffect(()=>{
  if(!shown)return;
  const node=dialog.current;if(!node)return;
  if(typeof node.showModal==="function")node.showModal();else node.setAttribute("open","");
  return()=>{if(node.open&&typeof node.close==="function")node.close()};
 },[shown]);
 if(!shown)return <>{children}</>;
 return <dialog ref={dialog} className="fc-announce-modal" aria-labelledby="fc-announce-title" data-final-collection-announcement-popup="true" onCancel={e=>{e.preventDefault();close()}}>
  <button type="button" className="fc-announce-close" aria-label="ปิดประกาศ" onClick={close}>×</button>
  <Poster onJoin={()=>{close();onJoin()}}/>
  <button type="button" className="fc-announce-later" onClick={close}>อ่านภายหลัง · เปิดจากประกาศของฉันได้</button>
 </dialog>;
}
export function FinalCollectionAnnouncementInbox({onJoin}:{onJoin:()=>void}){
 const active=useEventActive();
 const [expanded,setExpanded]=useState(false);
 if(!active)return null;
 return <article className="fc-announce-inbox" data-final-collection-announcement-inbox="true">
  {expanded?<Poster onJoin={onJoin}/>:<>
   <div className="fc-announce-inbox-head"><img src="/games/final-collection/relic.svg" alt=""/><div><strong>The Final Collection 2026</strong><small>15–30 ธันวาคม · โอนคะแนนข้ามปี</small></div></div>
   <button type="button" className="fc-announce-join" onClick={()=>setExpanded(true)}>อ่านเงื่อนไขกิจกรรม</button>
   <button type="button" className="fc-announce-later" onClick={onJoin}>เข้าร่วมกิจกรรม</button>
  </>}
 </article>;
}
