import ButterbearShop,{ButterbearMemberCard,useButterbear,bbDate} from "./ButterbearCard";
import React, { useEffect, useRef, useState } from "react";
import { SPARKS_MEMBER_LEVELS, SPARKS_TOP_LEVEL_POINTS, getSparksMemberLevel, type MemberLevel } from "./qaSparksMemberLevels";
import "./sparksMembership.css";
import ActiveCardBenefits,{Art,type BenefitItem} from "./ActiveCardBenefits";
import SparksBirthdayGift from "./SparksBirthdayGift";
import "./memberOverviewV4.css";

const finishes = ["Silver Minimal", "Emerald Trail", "Sapphire Motion", "Amethyst Facet", "Champagne Art Deco", "Ruby Silk", "Midnight Gold", "Copper Trophy", "Celestial Orbit", "Obsidian Prism"];
const number = (value: number) => value.toLocaleString("en-US");
const birthdayPoints=[50,75,100,150,200,300,400,500,750,1000];
const checkinBonus=[0,5,5,10,10,15,15,20,20,25];
function memberDiscount(level:number){return level>=9?10:level>=7?8:level>=5?5:level>=3?3:0;}
function localBangkokDate(){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const find=(key:string)=>parts.find(part=>part.type===key)?.value||"";
  return find("year")+"-"+find("month")+"-"+find("day");
}


function MembershipSymbol({ level }: { level: number }) {
  const marks = [
    <path d="m12 2 2.7 6.7L22 12l-7.3 3.3L12 22l-2.7-6.7L2 12l7.3-3.3z"/>,
    <><circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6z"/></>,
    <><path d="m3 17 6-6 4 4 8-11M14 4h7v7"/></>,
    <><path d="m6 3-5 7 11 12L23 10l-5-7zM1 10h22M6 3l6 19 6-19"/></>,
    <><circle cx="12" cy="8" r="6"/><path d="m8 13-2 9 6-3 6 3-2-9"/></>,
    <path d="M12 2c1 5-5 6-5 11 0 2 1 3 2 4-4-1-5-4-5-6-3 10 13 17 16 5 1-5-3-7-3-11-1 3-2 4-3 4 0-3-1-5-2-7Z"/>,
    <path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3 1.2-6.9-5-4.9 6.9-1z"/>,
    <><path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v3a4 4 0 0 0 5 4M17 5h4v3a4 4 0 0 1-5 4M12 14v5M8 22v-3h8v3"/></>,
    <><path d="m2 8 5 4 5-8 5 8 5-4-2 12H4zM5 16h14"/></>,
    <path d="M12 12c-2-4-3-6-6-6a6 6 0 0 0 0 12c3 0 4-2 6-6s3-6 6-6a6 6 0 0 1 0 12c-3 0-4-2-6-6Z"/>,
  ];
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{marks[level - 1]}</svg>;
}

function MemberCard({ tier, year, displayName, cardNumber = "", birthdayDate = "", showcase = false, onCopyNumber }: { tier: MemberLevel; year: number; displayName?: string; cardNumber?: string; birthdayDate?: string; showcase?: boolean; onCopyNumber?: () => void }) {
  const formattedDOB = !showcase && /^\d{4}-\d{2}-\d{2}$/.test(birthdayDate)
    ? birthdayDate.slice(8,10)+"/"+birthdayDate.slice(5,7)+"/"+birthdayDate.slice(0,4) : "";
  return <div className="qa-card-wrap">
    <div className="qa-member-card" data-tier={tier.level} data-card-finish="metal-foil" aria-label={showcase ? `ตัวอย่างประเภทบัตร LV.${tier.level} ${tier.name}` : `บัตรสมาชิก LV.${tier.level} ${tier.name} ของ ${displayName} ปี ${year}`}>
      <div className="qa-mcard-art" aria-hidden="true"><b className="qa-shape qa-art-a"/><b className="qa-shape qa-art-b"/><b className="qa-shape qa-art-c"/><b className="qa-shape qa-art-d"/></div>
      <div className="qa-mcard-emblem"><MembershipSymbol level={tier.level}/></div>
      <div className="qa-mcard-mast">
        <div className="qa-mcard-brand">
          <span className="qa-orbit-crest" data-member-emblem="orbit-crest" aria-hidden="true"><b className="qa-orbit-path-back"/><b className="qa-orbit-rim"><b className="qa-orbit-core"><b className="qa-orbit-mono">QA</b></b></b><b className="qa-orbit-path"/><b className="qa-orbit-glint"/></span>
          <div><div className="qa-wordmark">QA SPARKS</div><div className="qa-wordmark-sub">ANNUAL MEMBER</div></div>
        </div>
        <span className="qa-level-mark">LV.{tier.level}</span>
      </div>
      <div className="qa-mcard-main"><h3>{tier.name}</h3><p>{finishes[tier.level - 1]}</p>
        {!showcase && /^\d{12}$/.test(cardNumber) ? <div className="qa-mcard-cardid"><span>MEMBER CARD NO.</span><strong role={onCopyNumber?"button":undefined} tabIndex={onCopyNumber?0:undefined} aria-label={onCopyNumber?"คัดลอกหมายเลขบัตร":undefined} title={onCopyNumber?"คลิกเพื่อคัดลอกหมายเลขบัตร":undefined} onClick={onCopyNumber} onKeyDown={onCopyNumber?event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();onCopyNumber();}}:undefined}>{cardNumber}</strong></div> : null}
      </div>
      {formattedDOB ? <div className="qa-mcard-birthday-plate">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h3m4 0h3m-10 4h3"/></svg>
        <div><span>DATE OF BIRTH</span><strong>{formattedDOB}</strong></div>
      </div> : null}
      {showcase ? <div className="qa-mcard-bottom qa-mcard-showcase-bottom"><div className="qa-holder"><span>CARD TYPE</span><strong>{tier.name}</strong></div><div className="qa-year"><span>MEMBERSHIP TIER</span>LV.{tier.level}</div></div> : <div className="qa-mcard-bottom"><div className="qa-holder"><span>MEMBER NAME</span><strong>{displayName}</strong></div><div className="qa-year"><span>MEMBER YEAR</span>{year}</div></div>}
    </div>
  </div>;
}

export function SparksWalletSummary({ balance, rewardOrders, compact = false }: { balance: number; rewardOrders: number; compact?: boolean }) {
  return <div className={"qa-member-wallet" + (compact ? " qa-member-wallet--compact" : "")} aria-label="ยอด Sparks และรายการแลกรางวัล">
    <div className="qa-wallet-balance" data-sparks-metric="Current Sparks">
      <p className="qa-wallet-label"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m12 2 2.7 6.7L22 12l-7.3 3.3L12 22l-2.7-6.7L2 12l7.3-3.3z"/></svg>Sparks พร้อมแลกรางวัล</p>
      <p className="qa-wallet-total" data-sparks-metric="Available to Redeem"><strong>{number(balance)}</strong><span>Sparks</span></p>
      {!compact ? <p className="qa-wallet-caption">ยอดคงเหลือปัจจุบันของคุณ</p> : null}
    </div>
    <div className="qa-wallet-orders" data-sparks-metric="Reward Orders"><p className="qa-wallet-label">รายการแลกรางวัล</p><p className="qa-order-total"><strong>{number(rewardOrders)}</strong><span>รายการ</span></p></div>
  </div>;
}

export default function MemberJourney({ earned, year, displayName, balance, rewardOrders, username, sessionId, birthdayDate = "", birthdayMMDD = "", birthdayClaimed2026At = "" }: { earned: number; year: number; displayName: string; balance: number; rewardOrders: number; username?: string; sessionId?: string; birthdayDate?: string; birthdayMMDD?: string; birthdayClaimed2026At?: string }) {
  const member = getSparksMemberLevel(earned);
  const butterbear=useButterbear(username,sessionId);
  const bbActive=Boolean(butterbear.state?.active);
  const cardReady=butterbear.ready;
  const [guideOpen, setGuideOpen] = useState(false);
  const [benefitsOpen,setBenefitsOpen]=useState(false);
  const [initialPerk,setInitialPerk]=useState<BenefitItem["id"]>("checkin");
  const benefitTrigger=useRef<HTMLButtonElement>(null);
  const [collectionTab,setCollectionTab]=useState<"default"|"special">("default");
  const [cardNumber, setCardNumber] = useState("");
  const [storedDOB, setStoredDOB] = useState(birthdayDate);
  useEffect(()=>setStoredDOB(birthdayDate),[birthdayDate]);
  useEffect(()=>{
    const listener=(event:Event)=>{
      const detail=(event as CustomEvent<{username:string;birthdayDate:string}>).detail;
      if(detail?.username?.toLowerCase()===username?.toLowerCase() && detail.birthdayDate)
        setStoredDOB(detail.birthdayDate);
    };
    window.addEventListener("qa:sparks-birthday-updated",listener);
    return()=>window.removeEventListener("qa:sparks-birthday-updated",listener);
  },[username]);
  const [copyMessage,setCopyMessage]=useState("");
  async function copyCardNumber(){
    if(!/^\d{12}$/.test(cardNumber))return;
    try{
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(cardNumber);
      else {const input=document.createElement("textarea");input.value=cardNumber;input.style.position="fixed";input.style.opacity="0";document.body.appendChild(input);try{input.select();if(!document.execCommand("copy"))throw Error("copy failed");}finally{input.remove();}}
      setCopyMessage("คัดลอกหมายเลขบัตรสำเร็จ");
    }catch{setCopyMessage("ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาเลือกหมายเลขบัตรเพื่อคัดลอก");}
  }
  useEffect(()=>setCopyMessage(""),[cardNumber]);
  const [selectedCollectionTier,setSelectedCollectionTier]=useState<MemberLevel|null>(null);
  const [giftClaimed,setGiftClaimed]=useState(Boolean(birthdayClaimed2026At));
  const [giftBusy,setGiftBusy]=useState(false);
  const [giftMessage,setGiftMessage]=useState("");
  useEffect(()=>setGiftClaimed(year===2026?Boolean(birthdayClaimed2026At||butterbear.state?.birthdayClaimedAt):Boolean(butterbear.state?.birthdayClaimedAt)),[year,birthdayClaimed2026At,butterbear.state?.birthdayClaimedAt]);
  const localDate=localBangkokDate();
  const observedBirthday=storedDOB.slice(5)==="02-29"?"02-28":storedDOB.slice(5);
  const eligibleBirthdayGift=Boolean(storedDOB)&&(localDate.startsWith("2026-")||bbActive)&&observedBirthday<=localDate.slice(5);
  const level=member.current.level;
  const bonus=checkinBonus[level-1]+(bbActive?20:0);
  const discount=memberDiscount(level)+(bbActive?5:0);
  async function claimBirthday(){
    if(!cardReady||giftBusy||giftClaimed||!eligibleBirthdayGift||!username||!sessionId)return;
    setGiftBusy(true);setGiftMessage("");
    try{
      const response=await fetch("/api/sparks-admin",{method:"POST",credentials:"same-origin",cache:"no-store",
        headers:{"content-type":"application/json"},body:JSON.stringify({
          action:"claim-member-birthday",actorUsername:username,sessionId
        })});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||result.ok===false)throw new Error(String(result.error||"ไม่สามารถรับของขวัญได้"));
      setGiftClaimed(true);
      setGiftMessage(result.alreadyClaimed?"รับของขวัญไปแล้ว":"รับของขวัญวันเกิดสำเร็จ เพิ่ม "+Number(result.amount||0).toLocaleString("en-US")+" Sparks");
      window.dispatchEvent(new Event("qa:sparks-updated"));
    }catch(error){setGiftMessage(error instanceof Error?error.message:"ไม่สามารถรับของขวัญได้");}
    finally{setGiftBusy(false);}
  }

  const [cardActive, setCardActive] = useState(false);
  const [cardMetaReady,setCardMetaReady]=useState(!username||!sessionId);
  useEffect(() => {
    if(!username||!sessionId)return;
    let alive=true,sequence=0;
    setCardMetaReady(false);
    const load=()=>{const seq=++sequence;void fetch("/api/sparks-admin",{method:"POST",credentials:"same-origin",cache:"no-store",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({action:"member-card-state",actorUsername:username,sessionId})})
      .then(async response=>response.ok?response.json():null)
      .then(data=>{if(alive&&seq===sequence&&data&&typeof data.cardActive==="boolean"){setCardActive(data.cardActive);
        setCardNumber(data.cardActive?String(data.cardNumber||""):"");setCardMetaReady(true);}})
      .catch(()=>{});};
    load();window.addEventListener("qa:sparks-card-updated",load);
    return()=>{alive=false;window.removeEventListener("qa:sparks-card-updated",load);};
  },[username,sessionId]);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const activeName=bbActive?"Butterbear – Golden Bakery Edition":member.current.name+" · LV."+level;
  const giftStatus=!storedDOB?"กรุณาบันทึกวันเกิดเพื่อเปิดรับสิทธิ์":giftClaimed?"รับของขวัญวันเกิดปีนี้แล้ว":eligibleBirthdayGift?"มีสิทธิ์กดรับของขวัญวันเกิดปีนี้":(localDate.startsWith("2026-")||bbActive)?"ยังไม่ถึงวันเกิดของคุณในปีนี้":"พ้นระยะเวลารับของขวัญปี 2569";
  const perkItems:BenefitItem[]=[
    {id:"checkin",title:"Daily Check-in",value:bonus>0?"+"+bonus+" Sparks / วัน":"สิทธิ์พื้นฐาน",description:"รับโบนัส Sparks เพิ่มเมื่อทำกิจกรรม Check-in ประจำวัน",conditions:["รับได้วันละ 1 ครั้ง เมื่อมีกิจกรรม Daily Check-in","รางวัลเพิ่มเติมตามระดับสมาชิกและบัตรที่กำลังใช้งาน"],actionLabel:"ไปที่ Check-in",onAction:()=>{setBenefitsOpen(false);window.setTimeout(()=>{const card=document.querySelector<HTMLButtonElement>('[data-quest-item="daily-checkin"]');card?.click();},0)},disabled:localDate>"2026-12-31"||localDate<"2026-11-09"},
    {id:"birthday",title:"Birthday Gift",value:number(birthdayPoints[level-1]+(bbActive?500:0))+" Sparks",description:giftStatus,conditions:["รับได้ปีละ 1 ครั้ง","คำนวณรางวัลตามระดับและประเภทบัตรในวันที่รับ"],status:giftClaimed?"รับแล้ว":undefined,actionLabel:giftBusy?"กำลังยืนยันสิทธิ์...":"รับของขวัญวันเกิด",onAction:storedDOB?()=>void claimBirthday():undefined,disabled:!eligibleBirthdayGift||giftClaimed||giftBusy||!username||!sessionId,message:giftMessage,extra:!storedDOB&&username&&sessionId?<SparksBirthdayGift username={username} sessionId={sessionId} earned={earned} birthdayDate={storedDOB} birthdayMMDD={birthdayMMDD} birthdayClaimed2026At={birthdayClaimed2026At}/>:undefined},
    ...(bbActive?[{id:"monthly" as const,title:"Monthly Gift",value:"300 Sparks / เดือน",description:"ของขวัญประจำเดือนสำหรับบัตรพิเศษ",conditions:["รับได้เดือนละ 1 ครั้ง","ต้องมีบัตร Butterbear ที่ยังใช้งานอยู่"],status:butterbear.state?.monthlyClaimed?"รับแล้ว":undefined,actionLabel:butterbear.state?.monthlyClaimed?"รับของขวัญเดือนนี้แล้ว":"รับของขวัญประจำเดือน",onAction:()=>void butterbear.run("butterbear-monthly"),disabled:butterbear.busy||butterbear.state?.monthlyClaimed,message:butterbear.message}]:[]),
    {id:"discount",title:"Item Discount",value:discount>0?"ส่วนลด "+discount+"%":"ยังไม่ปลดล็อก",description:discount>0?"ระบบส่วนลดรอเปิดใช้งาน":"เริ่มปลดล็อกระดับ 3 · ระบบส่วนลดรอเปิดใช้งาน",conditions:["สิทธิ์ตามระดับและประเภทบัตร","ยังไม่สามารถใช้ส่วนลดได้"],status:"รอเปิดใช้งาน"},
    {id:"vip",title:"VIP Member",value:level>=6?"สิทธิ์พิเศษระดับ VIP":"ยังไม่ปลดล็อก",description:"Item VIP · ตราโปรไฟล์ · Monthly Surprise",conditions:["สิทธิ์ VIP อยู่ระหว่างเตรียมเปิดใช้งาน"],status:"รอเปิดใช้งาน"},
    ...(bbActive?[{id:"validity" as const,title:"Card Validity",value:bbDate(butterbear.state?.expiresAt||""),description:"อายุบัตร 1 ปีนับจากวันที่ออกบัตร",conditions:["วันที่ออกบัตร "+bbDate(butterbear.state?.purchasedAt||""),"วันหมดอายุ "+bbDate(butterbear.state?.expiresAt||"")]}]:[]),
  ];
  const progress = member.next ? (member.annualEarned - member.current.min) / (member.next.min - member.current.min) * 100 : 100;

  useEffect(() => {
    if (guideOpen) {
      closeButton.current?.focus({ preventScroll: true });
      wasOpen.current = true;
    } else if (wasOpen.current) {
      openButton.current?.focus();
      wasOpen.current = false;
    }
  }, [guideOpen]);

  return <section className="qa-sparks-membership" data-member-tier={member.current.level} style={{ "--member-accent": member.current.color } as React.CSSProperties} aria-label="ระดับสมาชิก QA Sparks" onKeyDown={event => {
    if (event.key === "Escape" && guideOpen) { event.preventDefault(); event.stopPropagation(); if(selectedCollectionTier)setSelectedCollectionTier(null); else setGuideOpen(false); }
  }}>
    {guideOpen ? <div className="qa-guide" id="qa-sparks-member-guide">
      <header className="qa-gallery-top"><div><p className="qa-member-collection">MEMBERSHIP COLLECTION · {year}</p><h2>ระดับสมาชิก QA Sparks</h2><p>แคตตาล็อกประเภทบัตร 10 ระดับ · ดูเกณฑ์สะสมและสิทธิพิเศษของแต่ละระดับ (ไม่ใช่บัตรส่วนตัว)</p></div><button ref={closeButton} type="button" className="qa-action" onClick={() => setGuideOpen(false)}>← กลับหน้าสมาชิก</button></header>
      <div className="bb-collection-tabs" role="tablist"><button type="button" role="tab" aria-selected={collectionTab==="default"} onClick={()=>setCollectionTab("default")}>Default Cards (10)</button><button type="button" role="tab" aria-selected={collectionTab==="special"} onClick={()=>setCollectionTab("special")}>Special Cards (1)</button></div>
      {collectionTab==="special"?<ButterbearShop username={username||""} sessionId={sessionId} balance={balance} tier={member.current} year={year}/>:<div className="qa-gallery-grid">
        {SPARKS_MEMBER_LEVELS.map(tier => <article key={tier.level} className="qa-gallery-entry" data-member-state={tier.level === member.current.level ? "current" : tier.level < member.current.level ? "attained" : "upcoming"}>
          <button type="button" className="qa-gallery-card-button" onClick={()=>setSelectedCollectionTier(tier)}
            aria-haspopup="dialog" aria-label={`ดูสิทธิพิเศษบัตร ${tier.name} ระดับ ${tier.level}`}>
            <MemberCard tier={tier} year={year} showcase/>
          </button>
          <div className="qa-gallery-meta"><div><h3>LV.{tier.level} {tier.name}</h3><p>สะสมตั้งแต่ {number(tier.min)} Sparks / ปี</p><p className="qa-gallery-tap-hint">กดบัตรเพื่อดูสิทธิพิเศษ ↗</p></div><span className={"qa-tier-state" + (tier.level === member.current.level ? " qa-tier-state-current" : "")}>{tier.level === member.current.level ? "ระดับปัจจุบัน" : tier.level < member.current.level ? "ผ่านแล้ว" : "ยังไม่ถึงระดับ"}</span></div>
        </article>)}
      </div>}
      <p className="qa-guide-note">ภาพบัตรด้านบนเป็นตัวอย่างประเภทบัตร ไม่แสดงข้อมูลส่วนตัว · ส่วนลด Item และสิทธิ์ VIP ยังรอเปิดใช้งาน · การแลกของรางวัลไม่ทำให้ระดับลดลง และเริ่มนับคะแนนสะสมใหม่วันที่ 1 มกราคม</p>
      <div className="qa-gallery-bottom"><button type="button" className="qa-action" onClick={() => setGuideOpen(false)}>← กลับหน้าสมาชิก</button></div>
    </div> : <div className="qa-v4-panel" data-member-wallet="integrated">
      <div className="qa-v4-heading"><div><p className="qa-v4-overline">ANNUAL MEMBERSHIP · {year}</p><h2>บัตรสมาชิกของคุณ</h2></div><button ref={openButton} type="button" className="qa-v4-pill" onClick={()=>setGuideOpen(true)}><svg className="qa-v4-line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7l5 4 4-7 4 7 5-4-3 13H6z"/></svg>ดูระดับสมาชิกทั้งหมด <span aria-hidden="true">›</span></button></div>
      <div className="qa-v4-hero"><div className="qa-v4-cardbox"><div className="qa-current-card">{!cardReady?<div className="qa-card-loading qa-v4-card-skeleton" role="status" aria-busy={!butterbear.error}><span>{butterbear.error?"ยังยืนยันประเภทบัตรไม่ได้":"กำลังตรวจสอบบัตรสมาชิก"}</span>{butterbear.error?<button type="button" className="qa-action" onClick={butterbear.reload}>ลองใหม่</button>:null}</div>:bbActive?<ButterbearMemberCard tier={member.current} year={year} displayName={displayName} cardNumber={cardNumber} birthdayDate={storedDOB} expiresAt={butterbear.state?.expiresAt||""} onCopy={()=>void copyCardNumber()}/>:<MemberCard tier={member.current} year={year} displayName={displayName} cardNumber={cardNumber} birthdayDate={storedDOB} onCopyNumber={()=>void copyCardNumber()}/> }</div>
      <div className="qa-v4-card-caption" role="status">{cardReady&&cardMetaReady?(copyMessage||(cardActive?"คลิกหมายเลขบัตรเพื่อคัดลอก":"เปิดใช้งานบัตรเพื่อรับหมายเลขบัตร")):""}</div>
      {cardReady&&bbActive?<div className="qa-v4-card-caption">SC-001 · วันที่ออกบัตร {bbDate(butterbear.state?.purchasedAt||"")} · วันหมดอายุ {bbDate(butterbear.state?.expiresAt||"")}</div>:null}</div>
      <div className="qa-v4-wallet"><div className="qa-v4-wallet-top"><div data-sparks-metric="Current Sparks"><div className="qa-v4-wallet-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M14 2 3 14h9l-2 8 11-13h-9z"/></svg>Sparks พร้อมแลกรางวัล</div><div className="qa-v4-balance" data-sparks-metric="Available to Redeem"><b>{number(balance)}</b><span> Sparks</span></div></div><svg className="qa-v4-bolt" viewBox="0 0 144 144" aria-label="สัญลักษณ์ Sparks รูปสายฟ้า" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="qa-hd-bolt-face" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#fffde1"/><stop offset="28%" stopColor="#ffed85"/><stop offset="63%" stopColor="#ffd23c"/><stop offset="100%" stopColor="#f4a715"/></linearGradient><linearGradient id="qa-hd-bolt-edge" x1="0%" y1="0%" x2="100%" y2="100%"><stop stopColor="#ffd66c"/><stop offset="1" stopColor="#9a5107"/></linearGradient><linearGradient id="qa-hd-bolt-shine" x1="0%" y1="0%" x2="0%" y2="100%"><stop stopColor="#ffffff" stopOpacity=".88"/><stop offset="1" stopColor="#fff0a2" stopOpacity=".08"/></linearGradient></defs><g strokeLinejoin="round"><path d="M80 8 23 79H59L47 134 123 54H85L101 8Z" transform="translate(5 5)" fill="url(#qa-hd-bolt-edge)" stroke="#bb761a" strokeWidth="1.6"/><path d="M80 8 23 79H59L47 134 123 54H85L101 8Z" fill="url(#qa-hd-bolt-face)" stroke="#ffeeb0" strokeWidth="3.5"/><path d="M82 15 36 72H67L58 111 110 61H76L91 15Z" fill="url(#qa-hd-bolt-shine)" opacity=".8"/><path d="M80 8 23 79H59" fill="none" stroke="#fffbe4" strokeWidth="2.3" strokeLinecap="round"/></g><path d="M13 12 15 23 26 25 15 27 13 38 11 27 0 25 11 23Z M130 94 132 103 141 105 132 107 130 116 128 107 119 105 128 103Z" fill="#ffd561" stroke="#fff4b6" strokeWidth="1.2"/></svg><div className="qa-v4-orders" data-sparks-metric="Reward Orders"><div className="qa-v4-wallet-label"><svg className="qa-v4-line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16v15H4zM7 3v6m10-6v6M4 11h16M8 15h3m2 0h3"/></svg>รายการแลกรางวัล</div><div className="qa-v4-balance"><b>{number(rewardOrders)}</b><span> รายการ</span></div></div></div>
      <div className="qa-v4-annual"><div className="qa-v4-annual-head"><div><div className="qa-v4-annual-label"><svg className="qa-v4-line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12h4v9H3zM10 7h4v14h-4zM17 2h4v19h-4z"/></svg>คะแนนสะสมประจำปี {year}</div><div className="qa-v4-annual-number"><b>{number(member.annualEarned)}</b><span> Sparks · สะสมไม่จำกัด</span></div></div><div className="qa-v4-level-pill"><Art id="vip"/>LV.{member.current.level} {member.current.name}</div></div><div className="qa-v4-trackline"><div className="qa-v4-track qa-track" role="progressbar" aria-label="ความคืบหน้าระดับสมาชิก" aria-valuemin={member.current.min} aria-valuemax={member.next?.min||SPARKS_TOP_LEVEL_POINTS} aria-valuenow={Math.min(member.annualEarned,member.next?.min||SPARKS_TOP_LEVEL_POINTS)}><div className="qa-v4-fill qa-track-fill" style={{width:progress+"%"}}/></div><span className="qa-v4-track-label">{member.next?"LV."+member.next.level:"ระดับสูงสุด"}</span></div>{member.next?<p className="qa-next-copy">อีก {number(member.nextRequired)} Sparks ถึง {member.next.name}</p>:null}</div></div></div>
      {cardReady?<><div className="qa-v4-actions"><div className="qa-v4-active-card"><span>บัตรที่ใช้งาน :</span><strong>{activeName}</strong></div><button ref={benefitTrigger} className="qa-v4-pill qa-v4-gold qa-benefits-open" type="button" aria-haspopup="dialog" aria-expanded={benefitsOpen} onClick={()=>{setInitialPerk("checkin");setBenefitsOpen(true)}}><Art id="birthday"/>สิทธิ์พิเศษของบัตร <span>›</span></button><div className="qa-v4-card-actions"><button className="qa-v4-pill" disabled={!cardMetaReady} type="button" onClick={()=>window.dispatchEvent(new Event("qa:sparks-card-open"))}><svg className="qa-v4-line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 3 7v5c0 5 4 8 9 10 5-2 9-5 9-10V7zM8 12l3 3 5-5"/></svg>{cardActive?"จัดการบัตร":"เปิดใช้งานบัตร"}</button><button className="qa-v4-pill" data-member-action="spark-transfer" disabled={!cardMetaReady} type="button" onClick={()=>window.dispatchEvent(new Event("qa:sparks-transfer-open"))}><svg className="qa-v4-line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7h17m-5-4 5 4-5 4M21 17H4m5-4-5 4 5 4"/></svg>โอน Sparks</button></div></div><div className="qa-v4-items" style={{"--n":perkItems.length} as React.CSSProperties} aria-label="สิทธิ์พิเศษของบัตร">{perkItems.map(item=><button key={item.id} type="button" data-perk-shortcut={item.id} className="qa-v4-item" aria-haspopup="dialog" onClick={()=>{setInitialPerk(item.id);setBenefitsOpen(true)}}><Art id={item.id}/><strong>{item.title}</strong><span className="qa-v4-value">{item.value}</span></button>)}</div></>:null}
      <details className="qa-v4-rules"><summary>เงื่อนไขคะแนนและระดับสมาชิก</summary><p>สะสม Sparks ได้ไม่จำกัด · LV.10 เริ่มที่ {number(SPARKS_TOP_LEVEL_POINTS)} คะแนนสะสมประจำปี · ยอด Sparks ที่ยังไม่ได้ใช้หมดอายุวันที่ 31 ธันวาคม เวลา 23:59 น. (เวลาไทย) · เริ่มนับคะแนนสะสมและระดับสมาชิกใหม่วันที่ 1 มกราคม</p></details></div>}
    {benefitsOpen&&!guideOpen&&cardReady?<ActiveCardBenefits initialItem={initialPerk} title="สิทธิ์พิเศษของบัตร" cardName={activeName} subtitle={"สิทธิประโยชน์เฉพาะสมาชิก QA Sparks "+member.current.name} special={bbActive} accent={member.current.color} items={perkItems} onClose={()=>setBenefitsOpen(false)} returnFocus={benefitTrigger.current} busy={giftBusy||butterbear.busy}/>:null}
    {guideOpen&&selectedCollectionTier?<ActiveCardBenefits catalog title={"LV."+selectedCollectionTier.level+" "+selectedCollectionTier.name} cardName="MEMBERSHIP COLLECTION" subtitle={"สะสมตั้งแต่ "+number(selectedCollectionTier.min)+" Sparks / ปี"} accent={selectedCollectionTier.color} items={[
      {id:"checkin",title:"Daily Check-in",value:checkinBonus[selectedCollectionTier.level-1]>0?"+"+checkinBonus[selectedCollectionTier.level-1]+" Sparks / วัน":"สิทธิ์พื้นฐาน",description:"โบนัสประจำวันตามระดับ เมื่อมีกิจกรรม Daily Check-in"},
      {id:"birthday",title:"Birthday Gift",value:number(birthdayPoints[selectedCollectionTier.level-1])+" Sparks",description:"ของขวัญวันเกิดปีละครั้ง ตามระดับสมาชิกในวันที่กดรับ"},
      {id:"discount",title:"Item Discount",value:memberDiscount(selectedCollectionTier.level)>0?memberDiscount(selectedCollectionTier.level)+"%":"ยังไม่ปลดล็อก",description:"ระบบส่วนลดรอเปิดใช้งาน",status:"รอเปิดใช้งาน"},
      {id:"vip",title:"VIP Member",value:selectedCollectionTier.level>=6?"VIP Member":"ยังไม่ปลดล็อก",description:"สิทธิ์พิเศษ VIP อยู่ระหว่างเตรียมเปิดใช้งาน",status:"รอเปิดใช้งาน"}
    ]} onClose={()=>setSelectedCollectionTier(null)}/>:null}
  </section>;
}
