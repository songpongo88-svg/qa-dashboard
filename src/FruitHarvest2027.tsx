import React,{useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {invalidateSparksAccount} from "./qaSparksStore";

const actions=new Set(["state","start","pick","finish","sell","history","receipt"]);
const localDay=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const enabled=import.meta.env?.VITE_SPARKS_FRUIT_HARVEST_2027_ENABLED==="1"&&import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY!=="1";
export default function FruitHarvest2027({username,sessionId,active}:{username:string;sessionId:string;active:boolean}){
  const [open,setOpen]=useState(false),[day,setDay]=useState(localDay);
  const frame=useRef<HTMLIFrameElement>(null);
  const visible=enabled&&active&&day>="2027-01-01"&&Boolean(username&&sessionId);
  useEffect(()=>{if(!active||!enabled)return;const tick=()=>setDay(localDay());const t=window.setInterval(tick,15000);window.addEventListener("focus",tick);return()=>{clearInterval(t);window.removeEventListener("focus",tick)}},[active]);
  useEffect(()=>{if(!visible)setOpen(false)},[visible]);
  const init=()=>frame.current?.contentWindow?.postMessage({type:"qa-harvest-init",username},window.location.origin);
  useEffect(()=>{
    if(!visible||!open)return;
    let alive=true;const running=new Set<string>();
    const onMessage=async(e:MessageEvent)=>{
      const target=frame.current?.contentWindow;
      if(!alive||!target||e.origin!==window.location.origin||e.source!==target||!e.data)return;
      const m=e.data;
      if(m.type==="qa-harvest-ready"){init();return}
      if(m.type!=="qa-harvest-request"||typeof m.requestId!=="string"||!/^\d{1,12}$/.test(m.requestId)||!actions.has(m.action)||running.has(m.requestId)||running.size>=4)return;
      running.add(m.requestId);
      const f=m.fields||{},fields:Record<string,unknown>={};
      // Forward only explicitly recognized gameplay parameters. The authenticated
      // QA Sparks account is always supplied here, never by the embedded game.
      for(const k of ["day","round","fruitId","x","z","beforeDay","limit"])if(Object.hasOwn(f,k))fields[k]=f[k];
      try{
        const response=await fetch("/api/sparks-admin",{method:"POST",credentials:"same-origin",cache:"no-store",
          headers:{"content-type":"application/json"},body:JSON.stringify({...fields,action:"harvest-2027-"+m.action,actorUsername:username,sessionId})});
        const data=await response.json().catch(()=>({}));
        if(!response.ok)throw Error(String(data.error||"ไม่สามารถติดต่อสวนผลไม้"));
        if(m.action==="sell"&&data.receipt){invalidateSparksAccount(username);window.dispatchEvent(new Event("qa:sparks-updated"))}
        if(alive&&target===frame.current?.contentWindow)target.postMessage({type:"qa-harvest-response",requestId:m.requestId,ok:true,data},window.location.origin);
      }catch(error){if(alive&&target===frame.current?.contentWindow)target.postMessage({type:"qa-harvest-response",requestId:m.requestId,ok:false,error:error instanceof Error?error.message:"ไม่สามารถติดต่อสวนผลไม้"},window.location.origin)}
      finally{running.delete(m.requestId)}
    };
    window.addEventListener("message",onMessage);return()=>{alive=false;window.removeEventListener("message",onMessage)};
  },[visible,open,username,sessionId]);
  if(!visible)return null;
  return <><section aria-label="Fruit Harvest 2027" style={{border:"1px solid #cdbb8d",borderRadius:16,padding:16,margin:"12px 0",background:"linear-gradient(120deg,#fcf7e6,#e4ecd6)",display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><div><strong>Fruit Harvest 2027</strong><div style={{fontSize:13,color:"#587248"}}>สวนผลไม้ · 14:00–16:00 น. · เก็บ 3 รอบก่อนชั่งขาย</div></div><button type="button" onClick={()=>setOpen(true)} style={{background:"#28563a",color:"white",padding:"10px 18px",borderRadius:10,border:0}}>เข้าสวน / ประวัติใบเสร็จ</button></section>
    {open&&createPortal(<div role="dialog" aria-modal="true" aria-label="Fruit Harvest 2027" style={{position:"fixed",inset:0,zIndex:12000,background:"#183124dd",display:"flex",flexDirection:"column",padding:8}}><div style={{display:"flex",alignItems:"center",justifyContent:"space-between",color:"white",padding:"6px 10px"}}><span>QA Sparks · Fruit Harvest 2027</span><button type="button" onClick={()=>setOpen(false)} style={{background:"#fcf8e8",color:"#253d2a",padding:"8px 14px",borderRadius:8,border:0}}>ปิดสวน</button></div><iframe ref={frame} onLoad={init} title="Fruit Harvest 2027" src="/games/fruit-harvest-2027/index.html" sandbox="allow-scripts allow-same-origin allow-downloads allow-modals" style={{width:"100%",flex:1,border:0,borderRadius:12,background:"#f7edd2"}}/></div>,document.body)}</>;
}
