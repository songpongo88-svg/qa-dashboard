import React,{useCallback,useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import MiningBoostArt from "./MiningBoostArt";
import "./sparksMining.css";
import {miningSeasonOpen} from "./sparksYearEndRules.mjs";
type MineState={day:string;open:boolean;available:boolean;claimedToday:boolean;dailyLimit:number;used:number;remaining:number;amount:number;balance:number;boostOwned:number;boostBoughtToday:number;boostPrice:number};
type MineResult=MineState&{reward:number;alreadyApplied:boolean;boostUsed:boolean};
const points=(n:number)=>new Intl.NumberFormat("th-TH").format(n);
function miningLocal(ms:number){
 const f=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date(ms)).map(p=>[p.type,p.value]));
 return {day:f.year+"-"+f.month+"-"+f.day,hour:Number(f.hour)};
}
export function miningOpeningHour(ms:number){return miningLocal(ms).day==="2026-12-01"?15:14;}
export function miningWindowOpen(ms:number){
 const hour=miningLocal(ms).hour;
 return miningSeasonOpen(ms)&&hour>=miningOpeningHour(ms)&&hour<16;
}
const image="/games/crystal-ice-cavern.webp";
type Choice="all"|"one"|"skip"|null;
export default function SparksMining({username,sessionId,active}:{username:string;sessionId:string;active:boolean}){
 const [time,setTime]=useState(Date.now),[open,setOpen]=useState(false),[state,setState]=useState<MineState|null>(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[choice,setChoice]=useState<Choice>(null),[panel,setPanel]=useState<"choose"|"inventory"|null>(null),[sound,setSound]=useState(true),[reward,setReward]=useState<number|null>(null),[aim,setAim]=useState({x:50,y:70}),[impact,setImpact]=useState(false);
 const lock=useRef(false),pointerStart=useRef<{x:number;y:number}|null>(null),lastDigAt=useRef(0),generation=useRef(0),latest=useRef<MineState|null>(null),icon=useRef<HTMLButtonElement>(null),frame=useRef<HTMLDivElement>(null),audio=useRef<AudioContext|null>(null),img=useRef<HTMLDivElement>(null),soundRef=useRef(true);
 const inside=active&&miningWindowOpen(time);
 const put=(next:MineState)=>{latest.current=next;setState(next)};
 const request=useCallback(async(action:string,fields:Record<string,unknown>={})=>{
 const response=await fetch("/api/sparks-admin",{method:"POST",cache:"no-store",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({action,actorUsername:username,sessionId,...fields})});
 const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(String(data.error||"ไม่สามารถติดต่อเหมืองได้"));return data;
 },[username,sessionId]);
 const refresh=useCallback(async()=>{const next=await request("mining-state") as MineState;put(next);return next;},[request]);
 useEffect(()=>{if(!active)return;const tick=()=>setTime(Date.now());const id=window.setInterval(tick,5000);window.addEventListener("focus",tick);return()=>{clearInterval(id);window.removeEventListener("focus",tick)}},[active]);
 useEffect(()=>{if(!inside){setOpen(false);setPanel(null);setChoice(null);return;}if(username&&sessionId)void refresh().catch(()=>{});},[inside,refresh,username,sessionId]);
 useEffect(()=>{if(!inside)return;const listener=()=>{if(!lock.current)void refresh().catch(()=>{})};window.addEventListener("focus",listener);window.addEventListener("qa:sparks-updated",listener);return()=>{window.removeEventListener("focus",listener);window.removeEventListener("qa:sparks-updated",listener)}},[inside,refresh]);
 const tone=(f:number,d:number,delay=0,type:OscillatorType="sine",vol=.05)=>{
 if(!soundRef.current)return;try{const ctx=audio.current||(audio.current=new AudioContext());void ctx.resume().catch(()=>{});const t=ctx.currentTime+delay,o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(vol,t+.01);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g).connect(ctx.destination);o.start(t);o.stop(t+d+.01)}catch{}
 };
 const hitSound=()=>{tone(180,.12,0,"triangle",.09);tone(1120,.12,.04,"triangle",.035);tone(1780,.18,.07,"sine",.025);if(!soundRef.current)return;try{const ctx=audio.current;if(!ctx)return;const length=Math.floor(ctx.sampleRate*.16),buf=ctx.createBuffer(1,length,ctx.sampleRate),data=buf.getChannelData(0);for(let i=0;i<length;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/length,2);const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();src.buffer=buf;filter.type="bandpass";filter.frequency.value=1400;gain.gain.value=.12;src.connect(filter).connect(gain).connect(ctx.destination);src.start()}catch{}};
 const winSound=(high:boolean)=>{tone(high?880:620,.15);tone(high?1170:810,.2,.12,"triangle");tone(high?1560:980,.28,.24)};
 const showMine=async()=>{setOpen(true);setError("");setReward(null);setChoice(null);setPanel(null);setLoading(true);try{const next=await refresh();if(next.available&&next.boostOwned>0)setPanel("choose")}catch(e){setError(e instanceof Error?e.message:"โหลดข้อมูลไม่สำเร็จ")}finally{setLoading(false)}};
 const close=()=>{if(lock.current)return;generation.current++;setOpen(false);setPanel(null);setChoice(null);setReward(null)};
 useEffect(()=>{if(!open)return;const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!lock.current){if(panel)setPanel(null);else close()}};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey)},[open,panel]);
 const fly=()=>{const from=frame.current?.getBoundingClientRect(),to=icon.current?.getBoundingClientRect();if(!from||!to)return;const node=document.createElement("span");node.className="qa-ice-fly";node.textContent="ϟ";node.style.left=from.left+from.width/2+"px";node.style.top=from.top+from.height/2+"px";document.body.appendChild(node);const anim=node.animate([{opacity:1,transform:"translate(-50%,-50%) scale(1.2)"},{opacity:1,transform:"translate("+ (to.left+to.width/2-from.left-from.width/2)+"px,"+(to.top+to.height/2-from.top-from.height/2)+"px) scale(.28)"}],{duration:800,easing:"cubic-bezier(.2,.6,.2,1)"});anim.onfinish=()=>node.remove();anim.oncancel=()=>node.remove()};
 const dig=async()=>{
 const current=latest.current;if(lock.current||!current?.available||!inside||panel||loading)return;
 if(current.boostOwned>0&&choice===null){setPanel("choose");return}
 lock.current=true;setBusy(true);setError("");setReward(null);setImpact(true);hitSound();
 const boosted=current.boostOwned>0&&(choice==="all"||choice==="one"),token=generation.current;
 try{const result=await request("mining-dig",{useBoost:boosted,day:current.day,round:current.used+1}) as MineResult;
 put(result);if(!result.alreadyApplied){setReward(result.reward);winSound(result.reward>=750);fly();window.dispatchEvent(new Event("qa:sparks-updated"))}
 await new Promise(resolve=>setTimeout(resolve,result.alreadyApplied?0:950));if(token!==generation.current)return;
 const next=await refresh().catch(()=>result);
 if(choice!=="all"||!next.boostOwned)setChoice(null);
 if(next.available&&next.boostOwned>0&&choice!=="all")setPanel("choose");
 }catch(e){setError(e instanceof Error?e.message:"ขุดไม่สำเร็จ");await refresh().catch(()=>{});setChoice(null)}
 finally{lock.current=false;setBusy(false);setImpact(false)}
 };
 const buy=async()=>{if(lock.current||!latest.current||latest.current.boostBoughtToday>=3)return;if(!window.confirm("ซื้อ Mining Lucky Boost 1 ชิ้น ราคา 25 Sparks?"))return;lock.current=true;setBusy(true);setError("");try{await request("mining-boost-buy");const next=await refresh();setChoice(null);if(next.available&&next.boostOwned>0)setPanel("choose");window.dispatchEvent(new Event("qa:sparks-updated"))}catch(e){setError(e instanceof Error?e.message:"ซื้อ Item ไม่สำเร็จ");await refresh().catch(()=>{})}finally{lock.current=false;setBusy(false)}};
 const choose=(v:Choice)=>{setChoice(v);setPanel(null)};
 const digAnywhere=(e:React.MouseEvent<HTMLDivElement>)=>{
 const target=e.target instanceof Element?e.target:null;
 if(!target||target.closest("button,a,input,select,textarea,.qa-ice-panel"))return;
 const start=pointerStart.current;pointerStart.current=null;
 if(e.detail>1||(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>12)||lock.current||panel||loading||!latest.current?.available)return;
 const now=Date.now();if(now-lastDigAt.current<350)return;lastDigAt.current=now;
 const r=e.currentTarget.getBoundingClientRect();setAim({x:(e.clientX-r.left)/r.width*100,y:(e.clientY-r.top)/r.height*100});void dig();
 };
 const move=(e:React.MouseEvent<HTMLDivElement>)=>{const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;setAim({x:x*100,y:y*100});if(img.current&&!busy)img.current.style.transform="translate("+((.5-x)*6)+"px,"+((.5-y)*4)+"px) scale(1.008)"};
 if(!inside)return null;
 return createPortal(<><button type="button" ref={icon} className={"qa-mining-float qa-ice-float"+(open?" qa-ice-float-playing":"")} aria-label="ขุดเหมืองคริสตัล" title={"ขุดเหมือง · "+miningOpeningHour(time)+":00–16:00"} disabled={open} onClick={()=>void showMine()}><span className="qa-ice-item-icon"><MiningBoostArt/></span><span>ขุดเหมือง {state?.remaining??"…"}</span></button>
 {open&&<div className="qa-mining-overlay qa-ice-overlay"><section className="qa-mining-dialog qa-ice-dialog" role="dialog" aria-modal="true" aria-label="Crystal Ice Cavern">
 <header className="qa-ice-top"><strong>ϟ QA Sparks · Crystal Ice Cavern</strong><div><button type="button" onClick={()=>{soundRef.current=!sound;setSound(!sound)}}>เสียง: {sound?"เปิด":"ปิด"}</button><button type="button" onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen();else void frame.current?.requestFullscreen?.().catch(()=>{})}}>เต็มจอ</button><button type="button" disabled={busy} onClick={close}>ปิด ×</button></div></header>
 <div className="qa-ice-frame" ref={frame} onPointerDown={e=>{pointerStart.current={x:e.clientX,y:e.clientY}}} onPointerCancel={()=>{pointerStart.current=null}} onClick={digAnywhere}><div className="qa-ice-scene" onMouseMove={move} onMouseLeave={()=>{if(img.current)img.current.style.transform="none"}}>
 <div className={"qa-ice-bg"+(impact?" qa-ice-hit":"")} ref={img} style={{backgroundImage:"url("+image+")"}}/>
 <div className="qa-ice-aim" style={{left:aim.x+"%",top:aim.y+"%"}} aria-hidden="true">⌖</div>
 {impact&&<div className="qa-ice-debris" style={{left:aim.x+"%",top:aim.y+"%"}} aria-hidden="true"><span className="qa-ice-pick">⛏</span>{Array.from({length:12},(_,i)=><i key={i} style={{"--dx":Math.cos(i*Math.PI/6)*(36+(i%3)*17)+"px","--dy":Math.sin(i*Math.PI/6)*(36+(i%3)*17)+"px","--rotation":i*41+"deg"} as React.CSSProperties}/>)}</div>}
 </div>
 <div className="qa-ice-hud qa-ice-rights"><span>สิทธิ์ขุดวันนี้</span><strong>{loading?"…":state?.remaining??"—"} / {state?.dailyLimit||"—"} ครั้ง</strong><div className="qa-ice-crystals">{Array.from({length:state?.dailyLimit||3},(_,i)=><span key={i} style={{opacity:i<(state?.remaining||0)?1:.25}}>◆</span>)}</div><small>3 สิทธิ์/วัน · {miningOpeningHour(time)}:00–16:00 น. · รอบสุดท้าย 31 ธ.ค. 2026</small></div>
 <div className="qa-ice-hud qa-ice-wallet"><span>ϟ SPARKS WALLET</span><strong>{state?points(state.balance):"—"}</strong><small>ได้รับวันนี้ +{points(state?.amount||0)}</small></div>
 <div className="qa-ice-hud qa-ice-controls"><b>การควบคุม</b><span>คลิกหรือแตะที่ใดก็ได้ในเหมือง</span><span>เลื่อนเมาส์ · ขยับมุมภาพ</span><small>ขุดสำเร็จจึงใช้สิทธิ์ 1 ครั้ง</small></div>
 <button type="button" className="qa-ice-hud qa-ice-inventory" onClick={()=>setPanel("inventory")} disabled={busy||loading}><span className="qa-ice-item-icon"><MiningBoostArt/></span><span>Mining Lucky Boost<strong>+50%</strong><small>มีอยู่ {state?.boostOwned??0} ชิ้น</small><small>กดรูปเพื่อซื้อ / จัดการ</small></span></button>
 <div className="qa-ice-hud qa-ice-corner"><button onClick={()=>{soundRef.current=!sound;setSound(!sound)}}>{sound?"เสียงเปิด":"เสียงปิด"}</button><button onClick={close} disabled={busy}>ปิด</button></div>
 <div className="qa-ice-bottom"><button type="button" className="qa-mining-action" disabled={busy||loading||!state?.available||!!panel} onClick={()=>void dig()}>ขุดเหมือง</button><span role="status">{loading?"กำลังตรวจสอบสิทธิ์…":busy?"กำลังขุด…":state?.claimedToday?"ขุดครบแล้ว · +"+points(state.amount)+" Sparks":choice==="all"?"ใช้ Lucky Boost ต่อเนื่อง":choice==="one"?"ใช้ Lucky Boost 1 ชิ้น":choice==="skip"?"ขุดโดยไม่ใช้ Item":"พร้อมขุด · คลิกที่ใดก็ได้"}</span></div>
 {reward!==null&&<div className="qa-ice-reward" key={(state?.used||0)+":"+reward}>ϟ +{points(reward)} Sparks</div>}
 {error&&<div className="qa-ice-error" role="alert">{error}</div>}
 {panel&&<div className="qa-ice-panel"><section className="qa-ice-card" role="dialog" aria-label="Mining Lucky Boost"><button className="qa-ice-close" onClick={()=>setPanel(null)} disabled={busy}>×</button><h2>Mining Lucky Boost +50%</h2><p>{panel==="choose"?"ต้องการใช้ Item ทั้งหมดที่มีสำหรับการขุดวันนี้ไหม?":"กดรูป Item เพื่อซื้อเพิ่ม"}</p><p>คงเหลือ {state?.boostOwned??0} ชิ้น · ซื้อวันนี้ {state?.boostBoughtToday??0}/3</p><div className="qa-ice-slots">{Array.from({length:Math.max(3,state?.boostOwned||0)},(_,i)=>{const owned=i<(state?.boostOwned||0);return <button type="button" key={i} className={owned?"owned":"empty"} disabled={busy||(!owned&&(state?.boostBoughtToday??3)>=3)||(owned&&panel==="inventory"&&!state?.available)} onClick={()=>owned?choose("one"):void buy()}><MiningBoostArt/><small>{owned?"พร้อมใช้":"ϟ 25 Sparks"}</small></button>})}</div>
 {state?.available&&!!state.boostOwned&&<div className="qa-ice-choices"><button type="button" onClick={()=>choose("all")} disabled={busy}>ใช้ทั้งหมด ({Math.min(state.boostOwned,state.remaining)} ครั้ง)</button><button type="button" onClick={()=>choose("one")} disabled={busy}>ใช้ 1 ชิ้น</button><button type="button" onClick={()=>choose("skip")} disabled={busy}>ไม่ใช้ Item</button></div>}<small>หัก 1 ชิ้นเมื่อขุดสำเร็จเท่านั้น · Item ที่ไม่ได้ใช้จะคืน Sparks หลังปิดเหมือง 31 ธ.ค.</small>{error&&<p role="alert">{error}</p>}</section></div>}
 </div></section></div>}</>,document.body);
}
