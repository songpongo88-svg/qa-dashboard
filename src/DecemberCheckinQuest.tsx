import React,{useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
const CHANNEL="qa-december-checkin";
const today=()=>new Date(Date.now()+25200000).toISOString().slice(0,10);
const eligible=()=>today()>="2026-12-01"&&today()<="2026-12-31";
type Props={username:string;sessionId:string;claimedDays:number[];loaded:boolean;autoOpen?:boolean;hideTrigger?:boolean};
export default function DecemberCheckinQuest({username,sessionId,claimedDays,loaded,autoOpen=false,hideTrigger=false}:Props){
 const [open,setOpen]=useState(false),[height,setHeight]=useState(900),[saved,setSaved]=useState<number[]>([]),[busy,setBusy]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null),lock=useRef(false),opened=useRef(false),close=useRef<HTMLButtonElement>(null);
 const days=[...new Set([...claimedDays,...saved])].sort((a,b)=>a-b);
 const post=(type:string,extra:Record<string,unknown>={})=>frame.current?.contentWindow?.postMessage({channel:CHANNEL,type,...extra},"*");
 const sync=()=>post("state",{days,loaded:loaded&&Boolean(username&&sessionId),busy:lock.current});
 useEffect(()=>{if(!autoOpen||!loaded||!username||!sessionId||opened.current||!eligible()||days.includes(Number(today().slice(-2))))return;
  const attempt=()=>{if(opened.current||document.querySelector('[role="dialog"][aria-modal="true"]'))return;opened.current=true;setOpen(true)};attempt();const timer=window.setInterval(attempt,600);return()=>window.clearInterval(timer)},[autoOpen,loaded,username,sessionId,days.join(",")]);
 useEffect(()=>{if(!open)return;const prev=document.body.style.overflow;document.body.style.overflow="hidden";close.current?.focus();const key=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!lock.current)setOpen(false)};window.addEventListener("keydown",key);return()=>{document.body.style.overflow=prev;window.removeEventListener("keydown",key)}},[open]);
 useEffect(()=>{if(!open)return;sync();const handle=async(e:MessageEvent)=>{
 if(e.source!==frame.current?.contentWindow||e.data?.channel!==CHANNEL)return;
 const m=e.data;
 if(m.type==="ready"){sync();return}
 if(m.type==="height"&&Number.isFinite(m.height)){setHeight(Math.max(360,Math.min(3000,m.height)));return}
 if(m.type==="close"&&!lock.current){setOpen(false);return}
 if(m.type==="refresh"){if(!eligible()&&!lock.current)setOpen(false);else sync();return}
 if(m.type!=="claim"||lock.current)return;
 if(!loaded||!username||!sessionId||!eligible()||m.date!==today()||days.includes(Number(today().slice(-2)))){sync();post("result",{message:"ไม่สามารถรับรางวัลวันนี้ได้",amount:0});return}
 lock.current=true;setBusy(true);
 try{const r=await fetch("/api/sparks-admin",{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",body:JSON.stringify({action:"claim-daily-checkin",actorUsername:username,sessionId,questDate:m.date})});const data=await r.json();if(!r.ok)throw Error(String(data.error||"ไม่สามารถรับรางวัลได้"));if(data.questId!=="daily-checkin-dec-2026"||!Array.isArray(data.claimedDays))throw Error("ข้อมูลรางวัลไม่ถูกต้อง");setSaved(data.claimedDays);post("result",{days:data.claimedDays,amount:data.alreadyClaimed?0:Number(data.amount||0),message:data.alreadyClaimed?"ได้รับรางวัลวันนี้แล้ว":"บันทึก Sparks สำเร็จ"});window.dispatchEvent(new Event("qa:sparks-updated"))}
 catch(err){post("result",{amount:0,message:err instanceof Error?err.message:"ไม่สามารถบันทึกรางวัลได้"})}
 finally{lock.current=false;setBusy(false)}
 };window.addEventListener("message",handle);return()=>window.removeEventListener("message",handle)},[open,loaded,username,sessionId,days.join(","),busy]);
 return <>{!hideTrigger&&<button type="button" className="qa-sparks-mini-item qa-sparks-mini-item--daily" data-quest-item="daily-checkin" aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}><span className="qa-sparks-mini-art qa-sparks-mini-art--daily" style={{background:"linear-gradient(145deg,#8d202b,#34151c)",color:"#ffe0a1",fontSize:46}}>✦<span className="qa-sparks-mini-corner">+20</span></span><strong className="qa-sparks-mini-name">December Daily Check-in</strong><span className="qa-sparks-mini-value">+20 · พิเศษ +250</span><span className="qa-sparks-mini-hint">1–31 ธ.ค. 2026</span></button>}
 {open&&typeof document!=="undefined"?createPortal(<div style={{position:"fixed",inset:0,zIndex:10000,background:"#120b08e8",overflow:"auto",padding:"10px 8px 24px"}} role="dialog" aria-modal="true" aria-label="December Daily Check-in"><div style={{maxWidth:1199,margin:"auto",position:"relative"}}><button ref={close} type="button" aria-label="ปิดกิจกรรม" disabled={busy} onClick={()=>setOpen(false)} style={{position:"sticky",top:8,float:"right",zIndex:2,border:"1px solid #ffe6a5",borderRadius:24,background:"#651c1a",color:"#fff2cf",padding:"5px 14px",fontSize:22,cursor:"pointer"}}>×</button><iframe ref={frame} title="December Daily Check-in" sandbox="allow-scripts" src="/december-checkin/index.html" onLoad={sync} style={{display:"block",width:"100%",height,border:0,background:"#110e0b"}}/></div></div>,document.body):null}</>
}
