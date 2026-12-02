import React,{useLayoutEffect,useRef,useState} from "react";
import crabMarkup from "./crabColorMemoryMarkup.js";
type Props={username:string;sessionId:string};
export default function CrabColorMemoryGame({username,sessionId}:Props){
 const frame=useRef<HTMLIFrameElement>(null),[height,setHeight]=useState(1050);
 useLayoutEffect(()=>{
  let active=true;
  const listener=async(event:MessageEvent)=>{
   const win=frame.current?.contentWindow;if(!win||event.source!==win||event.origin!=="null")return;
   const m=event.data;
   if(m?.type==="crab-size"){if(Number.isFinite(m.height))setHeight(Math.max(520,Math.min(4000,Math.ceil(m.height))));return;}
   if(m?.type!=="crab-request"||!Number.isSafeInteger(m.id)||!["crab-data","crab-start","crab-finish"].includes(m.action))return;
   const id=m.id;
   const send=(payload:object)=>{if(active&&frame.current?.contentWindow===win)win.postMessage({type:"crab-response",id,...payload},"*");};
   try{
    const extra=m.action==="crab-start"?{requestId:m.payload?.requestId,gameVersion:m.payload?.gameVersion}:m.action==="crab-finish"?{roundId:m.payload?.roundId,answer:m.payload?.answer}:{};
    const response=await fetch("/api/sparks-admin",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({...extra,action:m.action,actorUsername:username,sessionId})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok){send({ok:false,error:data.error||"เชื่อมต่อเกมไม่สำเร็จ",status:response.status});return;}
    if(m.action!=="crab-data")window.dispatchEvent(new Event("qa:sparks-updated"));
    send({ok:true,data});
   }catch(e){send({ok:false,error:e instanceof Error?e.message:"เชื่อมต่อไม่สำเร็จ",status:0});}
  };
  window.addEventListener("message",listener);
  return()=>{active=false;window.removeEventListener("message",listener);};
 },[username,sessionId]);
 return <iframe ref={frame} srcDoc={crabMarkup} sandbox="allow-scripts" allow="autoplay" title="ปูน้อยระบายสี (Poonoi Color Memory)" data-crab-color-game="true" style={{width:"100%",height,border:0,borderRadius:20,display:"block",background:"#100d24"}}/>;
}
