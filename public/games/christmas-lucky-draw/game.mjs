const $=id=>document.getElementById(id),key="qa:sparks:christmas:2026:sound",SYMBOLS=["Gift Box","Christmas Bell","Christmas Tree","Snow Globe","Gingerbread","Reindeer","Stocking","Christmas Ball","Candy Cane","Christmas Wreath","Golden Star","Christmas Candle"];
const art=i=>"./symbol-"+i+".svg";
let state=null,actor=null,selected=null,busy=false,loading=false,muted=false,audio,error="";
try{muted=localStorage.getItem(key)==="1"}catch{}
function sound(kind){if(muted)return;try{audio??=new(window.AudioContext||window.webkitAudioContext)();if(audio.state==="suspended")void audio.resume();const notes={tap:[1046],select:[783,1046],open:[523,659,784,1046],win:[784,988,1175,1568],lose:[659,523],error:[311,247]}[kind]||[880];notes.forEach((f,i)=>{const osc=audio.createOscillator(),g=audio.createGain(),at=audio.currentTime+i*.11;osc.type="sine";osc.frequency.value=f;g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(.08,at+.012);g.gain.exponentialRampToValueAtTime(.0001,at+.25);osc.connect(g).connect(audio.destination);osc.start(at);osc.stop(at+.26)})}catch{}}

async function request(action,extra={}){
 if(!actor){const a=await fetch("/api/sparks-auth",{credentials:"same-origin",cache:"no-store"}),j=await a.json().catch(()=>({}));if(!a.ok||!j.actor?.username)throw Error("กรุณาเข้าสู่ระบบ QA Sparks ก่อนเล่น");actor=j.actor;}
 const r=await fetch("/api/sparks-admin",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({action,actorUsername:actor.username,...extra})}),j=await r.json().catch(()=>({}));
 if(!r.ok){if(r.status===401||r.status===403){actor=null;state=null;}throw Error(j.error||"ระบบยังไม่พร้อม กรุณาลองใหม่")}
 return j;
}
function render(){
 const s=state,opened=s?.opened||[],remaining=s?.remaining??0;
 $("balance").textContent=s?Number(s.balance).toLocaleString():"—";$("remaining").textContent=s?remaining+"/5":"—";$("day").textContent=s?.day||"—";
 $("symbol").src=Number.isInteger(s?.lucky)?art(s.lucky):"./gift.svg";$("symbol").alt=Number.isInteger(s?.lucky)?SYMBOLS[s.lucky]:"";$("symbolName").textContent=Number.isInteger(s?.lucky)?SYMBOLS[s.lucky]:"รอเปิดกิจกรรม";
 $("sound").textContent="เสียง: "+(muted?"ปิด":"เปิด");$("sound").setAttribute("aria-pressed",String(!muted));
 const blocked=!s||s.phase!=="open"||remaining<=0||Boolean(error)||busy||loading,b=$("board");b.replaceChildren();
 for(let n=1;n<=100;n++){const x=opened.find(x=>x.ticket===n),button=document.createElement("button"),img=document.createElement("img"),label=document.createElement("span");button.type="button";button.className="ticket"+(x?" revealed":"")+(x?.won?" winner":"");button.disabled=Boolean(x)||blocked;button.setAttribute("aria-label","ฉลาก "+n+(x?" เปิดแล้ว "+SYMBOLS[x.symbol]:""));img.alt="";img.src=x?art(x.symbol):"./gift.svg";label.textContent=String(n).padStart(2,"0");button.append(img,label);button.addEventListener("click",()=>select(n));b.append(button)}
 $("status").textContent=error||(loading?"กำลังตรวจสอบสิทธิ์…":!s?"กรุณาโหลดข้อมูล":s.phase==="upcoming"?"เริ่มกิจกรรม 1 ธันวาคม 2026 เวลา 00:00 น.":s.phase==="ended"?"กิจกรรมสิ้นสุดแล้ว":remaining<=0?"ใช้สิทธิ์ครบแล้ว · พบกันใหม่วันพรุ่งนี้":opened.some(x=>x.won)?"พบรูปนำโชคแล้วในวันนี้":"เลือกฉลากที่ต้องการเปิด");
 $("refresh").hidden=!error;$("refresh").disabled=loading||busy;
 $("history").replaceChildren();if(!s?.history?.length)$("history").textContent="ยังไม่มีรายการวันนี้";for(const h of [...(s?.history||[])].reverse()){const row=document.createElement("div");row.className="historyRow";const l=document.createElement("span"),v=document.createElement("b");l.textContent=h.day+" · ฉลาก "+String(h.ticket).padStart(2,"0")+(h.amount>0?" · รางวัล":" · ค่าเปิด");v.className=h.amount>0?"plus":"minus";v.textContent=(h.amount>0?"+":"")+h.amount+" Sparks";row.append(l,v);$("history").append(row)}
}
async function refresh(){if(busy||loading||$("dialog").open)return;loading=true;error="";render();try{state=await request("christmas-draw-state")}catch(e){error=e.message;state=null}finally{loading=false;render()}}
function select(n){if(busy||loading||error||!state||state.phase!=="open"||state.remaining<=0||state.opened.some(x=>x.ticket===n))return;selected={ticket:n,day:state.day};sound("select");$("stage").className="stage";$("art").src="./gift.svg";$("ticketLabel").textContent="MYSTERY TICKET · "+String(n).padStart(2,"0");$("dialogTitle").textContent="ฉลากหมายเลข "+String(n).padStart(2,"0");$("dialogText").textContent="ใช้ 2 Sparks เพื่อเปิดฉลาก";$("open").hidden=false;$("open").disabled=false;$("done").hidden=true;$("cancel").disabled=false;$("dialog").showModal();$("open").focus()}
function close(){if(busy)return;$("dialog").close();selected=null;sound("tap");void refresh()}
$("open").addEventListener("click",async()=>{if(busy||!selected)return;busy=true;$("open").disabled=true;$("cancel").disabled=true;$("dialogTitle").textContent="กำลังเปิดฉลาก…";$("dialogText").textContent="กำลังตรวจสอบรายการ";$("stage").className="stage revealing";sound("open");
 try{const outcome=await request("christmas-draw-open",selected),r=outcome.result;await new Promise(resolve=>setTimeout(resolve,matchMedia("(prefers-reduced-motion: reduce)").matches?50:1400));state=outcome;$("art").src=art(r.symbol);$("art").alt=SYMBOLS[r.symbol];$("stage").className=r.won?"stage won":"stage";$("dialogTitle").textContent=r.won?"ได้รับ 100 Sparks!":"ยังไม่พบรูปนำโชค";$("dialogText").textContent=SYMBOLS[r.symbol]+(r.won?" · รางวัลถูกเพิ่มในกระเป๋าแล้ว":" · ค่าเปิด 2 Sparks");$("open").hidden=true;$("done").hidden=false;sound(r.won?"win":"lose");$("done").focus()}
 catch(e){error=e.message;$("stage").className="stage";$("dialogTitle").textContent="ยังยืนยันรายการไม่ได้";$("dialogText").textContent=e.message+" · ปิดแล้วโหลดข้อมูลใหม่เพื่อตรวจผลก่อนเปิดฉลากอีกครั้ง";$("open").hidden=true;$("done").hidden=false;sound("error")}
 finally{busy=false;$("cancel").disabled=false;render()}
});
$("dialog").addEventListener("cancel",e=>{e.preventDefault();close()});$("cancel").onclick=close;$("done").onclick=close;$("refresh").onclick=refresh;
$("sound").onclick=()=>{muted=!muted;try{localStorage.setItem(key,muted?"1":"0")}catch{};render();sound("tap")};
$("back").onclick=()=>{if(busy)return;sound("tap");let target="/?sparks=1";try{const ref=new URL(document.referrer);if(ref.origin===location.origin&&!ref.pathname.startsWith("/games/"))target=ref.href}catch{};location.assign(target)};
let lastDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
window.addEventListener("focus",()=>void refresh());document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void refresh()});
setInterval(()=>{const d=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());if(d!==lastDay){lastDay=d;if(!busy&&$("dialog").open)close();else void refresh()}},1000);
render();void refresh();
