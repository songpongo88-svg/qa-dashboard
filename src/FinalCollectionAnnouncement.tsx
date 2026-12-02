import React,{useEffect,useRef,useState} from "react";
import {announcementDismissed,dismissAnnouncement,finalCollectionAnnouncementActive,FINAL_COLLECTION_JOIN_EVENT,rememberFinalCollectionJoin} from "./finalCollectionAnnouncement.mjs";
import "./FinalCollectionAnnouncement.css";
import {ART} from "./finalCollectionAnnouncementArt.mjs";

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
function Poster({onJoin,onClose}:{onJoin:()=>void;onClose:()=>void}){
 return <><aside className="fc-premium-art"><div className="fc-premium-kicker">QA SPARKS / YEAR-END EVENT</div><div className="fc-premium-seal">LIMITED EDITION</div><h2 className="fc-premium-hero-title">THE FINAL<br/>COLLECTION</h2><div className="fc-premium-year">2026</div><div className="fc-premium-artifact"><div className="fc-premium-glow"></div><img src={ART[0]} alt="Sparks Transfer 2027"/><span className="fc-premium-spark fc-premium-a">✦</span><span className="fc-premium-spark fc-premium-b">✧</span><span className="fc-premium-spark fc-premium-c">✦</span></div><div className="fc-premium-item-label">SPARKS TRANSFER 2027</div><div className="fc-premium-big-reward">100%</div><div className="fc-premium-reward-copy">โอน Sparks คงเหลือข้ามปี</div><div className="fc-premium-reward-detail">สิทธิ์พิเศษสำหรับผู้ที่ผสมไอเทมสำเร็จ<br/>ภายในระยะเวลากิจกรรม</div><div className="fc-premium-date">15 – 30 ธันวาคม 2026 · เวลาไทย</div></aside><div className="fc-premium-detail"><div className="fc-premium-top"><div className="fc-premium-overline">THE LAST QUEST OF THE YEAR</div><h2 id="fc-announce-title">ภารกิจสุดท้าย ก่อนเริ่มปีใหม่</h2><p className="fc-premium-intro">เปลี่ยนการสะสมไอเทมให้เป็นสิทธิ์รักษา Sparks ของคุณไว้ใช้ต่อในปี 2027</p></div><div className="fc-premium-summary"><div className="fc-premium-stat"><b>1 Spark</b><small>ต่อการสุ่ม 1 ชิ้น</small></div><div className="fc-premium-stat"><b>49</b><small>ไอเทมทั้งหมด</small></div><div className="fc-premium-stat"><b>9 / 9</b><small>สะสมให้ครบ</small></div></div><div className="fc-premium-section-title"><h2>ไอเทมเป้าหมายของคุณ</h2><span>อย่างละ 1 ชิ้น</span></div><div className="fc-premium-collection"><div className="fc-premium-item"><img src={ART[1]} alt=""/><span>มะนาว</span></div><div className="fc-premium-item"><img src={ART[2]} alt=""/><span>หัวหอมใหญ่</span></div><div className="fc-premium-item"><img src={ART[3]} alt=""/><span>พริกชี้ฟ้า</span></div><div className="fc-premium-item"><img src={ART[4]} alt=""/><span>ใบกะเพรา</span></div><div className="fc-premium-item"><img src={ART[5]} alt=""/><span>แตงกวา</span></div><div className="fc-premium-item"><img src={ART[6]} alt=""/><span>ข้าวหลาม</span></div><div className="fc-premium-item"><img src={ART[7]} alt=""/><span>กล้วย</span></div><div className="fc-premium-item"><img src={ART[8]} alt=""/><span>ปลา</span></div><div className="fc-premium-item"><img src={ART[9]} alt=""/><span>ใบตอง</span></div></div><div className="fc-premium-section-title"><h2>วิธีเข้าร่วมกิจกรรม</h2></div><ol className="fc-premium-steps"><li><span className="fc-premium-num">01</span><div><strong>เปิดตะกร้าและสะสม</strong><p>สุ่ม 1 หรือ 5 ชิ้น ใช้ 1 หรือ 5 Sparks ตามลำดับ เล่นได้ไม่จำกัดตามยอดคงเหลือ</p></div></li><li><span className="fc-premium-num">02</span><div><strong>แชร์หรือขายไอเทมในคลัง</strong><p>แชร์ผ่านโค้ดใช้ครั้งเดียว หรือขายไอเทมทั่วไป 0.2 เครดิต / เป้าหมาย 0.4 เครดิต สะสมครบ 1 เครดิต รับ 1 Spark</p></div></li><li><span className="fc-premium-num">03</span><div><strong>ผสมไอเทมใน Crafting Center</strong><p>ใช้ไอเทมเป้าหมายครบ 9 ชนิด รับ Sparks Transfer 2027 หนึ่งชิ้นต่อบัญชี ขายหรือแชร์ไม่ได้</p></div></li><li><span className="fc-premium-num">04</span><div><strong>รักษาคะแนนของคุณไว้สำหรับปีหน้า</strong><p>ระบบยกยอดคงเหลือ ณ สิ้นปีให้อัตโนมัติ 100% โดยระดับสมาชิกเริ่มสะสมใหม่ตามปกติ</p></div></li></ol><div className="fc-premium-note">หมดเขต 30 ธ.ค. 2026 เวลา 23:59 น. · โค้ดที่ยังไม่ได้ใช้และเศษเครดิตหมดอายุเมื่อจบกิจกรรม</div><button className="fc-premium-cta" type="button" data-final-collection-announcement-join="true" onClick={onJoin}>เข้าร่วมกิจกรรม <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button><button className="fc-premium-later" type="button" onClick={onClose}>อ่านภายหลัง</button><p className="fc-premium-footer">เปิดจากประกาศของฉันได้ · ยังไม่หัก Sparks จนกว่าจะกดสุ่ม</p></div></>;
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
 return <dialog ref={dialog} className="fc-premium-dialog" aria-labelledby="fc-announce-title" data-final-collection-announcement-popup="true" onCancel={e=>{e.preventDefault();close()}}>
  <button type="button" className="fc-premium-close" aria-label="ปิดประกาศ" onClick={close}>×</button>
  <Poster onJoin={()=>{close();onJoin()}} onClose={close}/>
 </dialog>;
}
export function FinalCollectionAnnouncementInbox({onJoin}:{onJoin:()=>void}){
 const active=useEventActive();
 const [expanded,setExpanded]=useState(false);
 if(!active)return null;
 return <article className="fc-announce-inbox" data-final-collection-announcement-inbox="true">
  {expanded?<div className="fc-premium-dialog fc-premium-inbox-detail"><Poster onJoin={onJoin} onClose={()=>setExpanded(false)}/></div>:<>
   <div className="fc-announce-inbox-head"><img src="/games/final-collection/relic.svg" alt=""/><div><strong>The Final Collection 2026</strong><small>15–30 ธันวาคม · โอนคะแนนข้ามปี</small></div></div>
   <button type="button" className="fc-announce-join" onClick={()=>setExpanded(true)}>อ่านเงื่อนไขกิจกรรม</button>
   <button type="button" className="fc-announce-later" onClick={onJoin}>เข้าร่วมกิจกรรม</button>
  </>}
 </article>;
}
