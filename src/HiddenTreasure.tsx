import React,{useEffect,useRef,useState} from "react";
import "./hiddenTreasure.css";
import {treasureSeasonOpen} from "./sparksYearEndRules.mjs";

type TreasureFound={offerId:string;day:string};
const claimedUsersToday=new Set<string>();
function bangkokDay(){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const part=(type:string)=>parts.find(p=>p.type===type)?.value||"";
 return part("year")+"-"+part("month")+"-"+part("day");
}

function treasureAudio(ctx:AudioContext, kind:"lock"|"reward"){
 if(ctx.state!=="running")return;
 const t=ctx.currentTime;
 const tone=(f:number,offset:number,duration:number,volume:number,end=f,type:OscillatorType="sine")=>{
  const o=ctx.createOscillator(),g=ctx.createGain(),start=t+offset;
  o.type=type;o.frequency.setValueAtTime(f,start);o.frequency.exponentialRampToValueAtTime(end,start+duration);
  g.gain.setValueAtTime(.0001,start);g.gain.exponentialRampToValueAtTime(volume,start+.015);
  g.gain.exponentialRampToValueAtTime(.0001,start+duration);o.connect(g).connect(ctx.destination);o.start(start);o.stop(start+duration+.02);
 };
 const noise=(offset:number,duration:number,f:number,volume:number)=>{
  const b=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*duration),ctx.sampleRate),a=b.getChannelData(0);
  for(let i=0;i<a.length;i++)a[i]=(Math.random()*2-1)*Math.pow(1-i/a.length,1.7);
  const s=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),g=ctx.createGain();
  s.buffer=b;filter.type="bandpass";filter.frequency.value=f;filter.Q.value=1.5;g.gain.value=volume;
  s.connect(filter).connect(g).connect(ctx.destination);s.start(t+offset);
 };
 if(kind==="lock"){noise(0,.09,2700,.19);tone(190,0,.15,.10,55,"triangle");noise(.16,.1,1800,.14);}
 else{noise(0,.48,480,.15);tone(112,0,.42,.08,60,"triangle");
  [523,659,784,1047,1319].forEach((f,i)=>{tone(f,.20+i*.09,.45,.065);tone(f*2.01,.20+i*.09,.24,.018);});
  for(let i=0;i<6;i++)tone(1300+i*170,.48+i*.08,.18,.022,850);
 }
}

type TreasureReward={amount:number;alreadyClaimed?:boolean;claimed?:boolean;day?:string};

/** Hidden Treasure only starts on a visible, permission-scoped Case Detail.
 * Discovery is cosmetic until a server-authorized, fixed-day wallet transaction.
 */
export default function HiddenTreasure({username,sessionId,caseId,active}:{
 username:string;sessionId:string;caseId:string;active:boolean;
}){
 const [found,setFound]=useState<TreasureFound|null>(null);
 const [result,setResult]=useState<TreasureReward|null>(null);
 const [opening,setOpening]=useState(false);
 const [error,setError]=useState("");
 const [closed,setClosed]=useState(false);
 const [seasonOpen,setSeasonOpen]=useState(()=>treasureSeasonOpen());
 useEffect(()=>{const tick=()=>setSeasonOpen(treasureSeasonOpen());const id=window.setInterval(tick,1000);window.addEventListener("focus",tick);return()=>{window.clearInterval(id);window.removeEventListener("focus",tick)};},[]);
 const requestId=useRef(0);
 const openingRef=useRef(false);
 const [sound,setSound]=useState(true);
 const soundRef=useRef(true);
 const audioRef=useRef<AudioContext|null>(null);
 useEffect(()=>()=>{const audio=audioRef.current;audioRef.current=null;if(audio)void audio.close().catch(()=>{});},[]);
 const play=(kind:"lock"|"reward")=>{
   if(!soundRef.current)return;
   try{
     const Audio=window.AudioContext||(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
     if(!Audio)return;
     const ctx=audioRef.current||(audioRef.current=new Audio());
     if(ctx.state==="suspended")void ctx.resume().then(()=>{if(soundRef.current&&audioRef.current===ctx)treasureAudio(ctx,kind);}).catch(()=>{});
     else treasureAudio(ctx,kind);
   }catch{/* Audio is optional and never blocks a reward. */}
 };
 const toggleSound=()=>{
   const enabled=!soundRef.current;soundRef.current=enabled;setSound(enabled);
   const ctx=audioRef.current;
   if(!enabled&&ctx?.state==="running")void ctx.suspend().catch(()=>{});
   if(enabled)play("lock");
 };
 const call=async(action:string,extra:Record<string,unknown>={})=>{
   const response=await fetch("/api/sparks-admin",{method:"POST",cache:"no-store",
     headers:{"content-type":"application/json"},
     body:JSON.stringify({action,actorUsername:username,sessionId,...extra})});
   const value=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(String(value.error||"ไม่สามารถตรวจสอบขุมทรัพย์ได้"));
   return value;
 };
 useEffect(()=>{
   const id=++requestId.current;
   setFound(null);setResult(null);setError("");setClosed(false);setOpening(false);openingRef.current=false;
   const claimKey=username.toLowerCase()+":"+bangkokDay();
   if(!seasonOpen||!active||!username||!sessionId||!/^[-_a-zA-Z0-9]{3,70}$/.test(caseId)||claimedUsersToday.has(claimKey))return;
   let cancelled=false,visibleSeconds=0,checking=false;
   void (async()=>{
     try{
       const started=await call("treasure-start",{caseId});
       if(cancelled||id!==requestId.current)return;
       if(started.claimed||started.reason==="already-claimed"){claimedUsersToday.add(claimKey);return;}
       if(started.pendingOfferId){setFound({offerId:String(started.pendingOfferId),day:String(started.day||"")});return;}
       if(!started.eligible)return;
       const timer=window.setInterval(()=>{
         if(cancelled||id!==requestId.current){window.clearInterval(timer);return;}
         if(document.visibilityState==="visible"&&!document.hidden)visibleSeconds++;
         if(visibleSeconds<10||checking)return;
         checking=true;
         window.clearInterval(timer);
         void call("treasure-find",{visitId:started.visitId}).then(d=>{
           if(cancelled||id!==requestId.current)return;
           if(d.claimed||d.reason==="already-claimed"){claimedUsersToday.add(claimKey);return;}
           if(!d.found||!d.offerId)return;
           setFound({offerId:String(d.offerId),day:String(d.day||"")});
         }).catch(()=>{/* Discovery fails closed without affecting any other QA page. */});
       },1000);
       // Limit a visit to 15 minutes even if the tab stays in the background.
       window.setTimeout(()=>window.clearInterval(timer),14*60*1000);
     }catch{/* Optional feature never blocks viewing a QA case. */}
   })();
   return()=>{cancelled=true;};
 },[active,caseId,username,sessionId,seasonOpen]);
 const open=async()=>{
   if(!treasureSeasonOpen()||!found||openingRef.current||result)return;
   const request=requestId.current,offer=found.offerId;
   if(!offer)return;
   openingRef.current=true;setOpening(true);setError("");play("lock");
   try{
     const awarded=await call("treasure-open",{offerId:offer});
     const reward={amount:Number(awarded.amount||0),claimed:!!awarded.claimed,
       alreadyClaimed:!!awarded.alreadyClaimed,day:awarded.day};
     if(reward.claimed||reward.alreadyClaimed)claimedUsersToday.add(username.toLowerCase()+":"+bangkokDay());
     if(reward.claimed)window.dispatchEvent(new Event("qa:sparks-updated"));
     if(request!==requestId.current)return;
     setResult(reward);
     if(reward.claimed&&!reward.alreadyClaimed)play("reward");
   }catch(e){if(request===requestId.current)setError(e instanceof Error?e.message:"เปิดหีบไม่สำเร็จ");}
   finally{if(request===requestId.current){openingRef.current=false;setOpening(false);}}
 };
 if(!seasonOpen||!found||closed)return null;
 const won=!!result?.claimed&&!result?.alreadyClaimed;
 return <div className="qa-hidden-treasure" data-qa-hidden-treasure="true">
   <section className="qa-hidden-treasure-card" role="dialog" aria-modal="false" aria-label="ขุมทรัพย์ลับ QA Sparks">
     <header className="qa-treasure-heading"><div><span className="qa-treasure-brand">ϟ QA SPARKS</span><h3>{result?"ผลการเปิดขุมทรัพย์":"คุณพบขุมทรัพย์ลับ!"}</h3><p>Hidden Chest · รางวัลประจำวัน</p></div>
     <button type="button" className="qa-hidden-treasure-close" disabled={opening} aria-label="ปิดขุมทรัพย์" onClick={()=>setClosed(true)}>×</button></header>
     <div className="qa-treasure-layout">
       <button type="button" className={"qa-treasure-scene"+(opening?" is-opening":"")+(won?" is-open":"")} aria-label="เปิดหีบสมบัติ" disabled={opening||!!result} onClick={()=>void open()}>
         <img className="qa-treasure-chest-closed" src="/qa-hidden-chest/closed.png" alt="หีบไม้ขอบทอง ตรา Sparks"/>
         <img className="qa-treasure-chest-open" src="/qa-hidden-chest/open.png" alt="หีบเปิดพร้อมแสงทอง"/>
         <span className="qa-treasure-flash" aria-hidden="true"/>
         {Array.from({length:14},(_,i)=><span className="qa-treasure-particle" key={i} aria-hidden="true" style={{left:(10+(i*37)%80)+"%",top:(12+(i*29)%75)+"%",animationDelay:(i*.31)+"s"}}/>)}
         {won&&Array.from({length:8},(_,i)=><span className="qa-treasure-token" key={i} aria-hidden="true" style={{animationDelay:(i*.075)+"s"}}>ϟ</span>)}
       </button>
       <div className={"qa-treasure-reward"+(won?" is-won":"")} aria-live="polite">
         <div className="qa-treasure-ribbon">{won?"Reward Unlocked!":result?"รางวัลวันนี้":"Mystery Reward"}</div>
         <img src="/qa-hidden-chest/coins.png" alt="" className="qa-treasure-coins"/>
         {result?.alreadyClaimed?<p>ระบบบันทึกรางวัลวันนี้ไว้แล้ว</p>:won?<><p className="qa-hidden-treasure-win">+{result!.amount.toLocaleString("th-TH")} Sparks</p><p>เพิ่มคะแนนเข้าบัญชีแล้ว</p></>:result?<p>ไม่สามารถยืนยันรางวัลได้</p>:<><strong className="qa-treasure-unknown">? Sparks</strong><p>เปิดหีบเพื่อค้นพบรางวัลของคุณ</p></>}
       </div>
     </div>
     {error?<p role="alert" className="qa-hidden-treasure-error">{error}</p>:null}
     <div className="qa-treasure-controls">
       {!result?<button type="button" className="qa-hidden-treasure-open" disabled={opening} onClick={()=>void open()}>{opening?"กำลังเปิดหีบ...":"เปิดหีบสมบัติ"}</button>:<button type="button" className="qa-hidden-treasure-open" onClick={()=>setClosed(true)}>รับทราบ</button>}
       <button className="qa-treasure-sound" type="button" aria-pressed={sound} onClick={toggleSound}>{sound?"เสียง: เปิด":"เสียง: ปิด"}</button>
     </div>
     <small>ค้นหาได้จนกว่าจะพบ · เมื่อรับแล้วจะไม่พบหีบอีกจนถึงวันถัดไป · สิ้นสุด 31 ธ.ค. 2026 เวลา 23:59 น.</small>
   </section>
 </div>;
}
