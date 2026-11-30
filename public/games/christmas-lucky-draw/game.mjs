import {RULES,SYMBOLS,newGame,advance,nextDate,openTicket} from "./rules.mjs";
const $=id=>document.getElementById(id),key="qa:sparks:christmas-demo:2026:v1";
const rand=n=>{const a=new Uint32Array(1);const max=Math.floor(4294967296/n)*n;do{crypto.getRandomValues(a)}while(a[0]>=max);return a[0]%n};
const art=i=>"./symbol-"+i+".svg";
let state,selected=null,busy=false,muted=false,audio;
try{state=JSON.parse(localStorage.getItem(key));muted=localStorage.getItem(key+":mute")==="1"}catch{}
if(!state||state.version!==1||!Array.isArray(state.opened)||!Array.isArray(state.history))state=newGame(rand);
const persist=()=>{try{localStorage.setItem(key,JSON.stringify(state))}catch{}};
function sound(kind){if(muted)return;try{audio??=new(window.AudioContext||window.webkitAudioContext)();if(audio.state==="suspended")void audio.resume();const notes={tap:[1046],select:[783,1046],open:[523,659,784,1046],win:[784,988,1175,1568],lose:[659,523],error:[311,247]}[kind]||[880];notes.forEach((f,i)=>{const osc=audio.createOscillator(),g=audio.createGain(),at=audio.currentTime+i*.11;osc.type="sine";osc.frequency.value=f;g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(.08,at+.012);g.gain.exponentialRampToValueAtTime(.0001,at+.25);osc.connect(g).connect(audio.destination);osc.start(at);osc.stop(at+.26)})}catch{}}
function render(){
 $("balance").textContent=state.balance.toLocaleString();$("remaining").textContent=(RULES.max-state.opened.length)+"/5";$("day").textContent=state.day;
 $("symbol").src=art(state.lucky);$("symbol").alt=SYMBOLS[state.lucky];$("symbolName").textContent=SYMBOLS[state.lucky];
 $("sound").textContent="เสียง: "+(muted?"ปิด":"เปิด");$("sound").setAttribute("aria-pressed",String(!muted));
 const ended=state.day>RULES.end,used=state.opened.length>=RULES.max;
 const b=$("board");b.replaceChildren();for(let n=1;n<=RULES.size;n++){const x=state.opened.find(x=>x.ticket===n),button=document.createElement("button"),img=document.createElement("img"),label=document.createElement("span");button.type="button";button.className="ticket"+(x?" revealed":"")+(x?.won?" winner":"");button.disabled=Boolean(x)||ended||used||busy;button.setAttribute("aria-label","ฉลาก "+n+(x?" เปิดแล้ว "+SYMBOLS[x.symbol]:""));img.alt="";img.src=x?art(x.symbol):"./gift.svg";label.textContent=String(n).padStart(2,"0");button.append(img,label);button.addEventListener("click",()=>select(n));b.append(button)}
 $("status").textContent=ended?"กิจกรรมสิ้นสุดแล้ว":used?"ใช้สิทธิ์ครบแล้ว · จำลองวันถัดไปเพื่อทดสอบต่อ":state.opened.some(x=>x.won)?"พบรูปนำโชคแล้วในวันนี้": "เลือกฉลากที่ต้องการเปิด";
 $("next").disabled=busy||ended;$("reset").disabled=busy;
 $("history").replaceChildren();if(!state.history.length)$("history").textContent="ยังไม่มีรายการ";for(const h of [...state.history].reverse().slice(0,40)){const row=document.createElement("div");row.className="historyRow";const l=document.createElement("span"),v=document.createElement("b");l.textContent=h.day+" · ฉลาก "+String(h.ticket).padStart(2,"0")+(h.amount>0?" · รางวัล":" · ค่าเปิด");v.className=h.amount>0?"plus":"minus";v.textContent=(h.amount>0?"+":"")+h.amount+" Sparks";row.append(l,v);$("history").append(row)}
 persist();
}
function select(n){if(busy||state.opened.some(x=>x.ticket===n))return;selected=n;sound("select");$("stage").className="stage";$("art").src="./gift.svg";$("ticketLabel").textContent="MYSTERY TICKET · "+String(n).padStart(2,"0");$("dialogTitle").textContent="ฉลากหมายเลข "+String(n).padStart(2,"0");$("dialogText").textContent="ใช้ 2 Sparks ทดลองเพื่อเปิดฉลาก";$("open").hidden=false;$("open").disabled=false;$("done").hidden=true;$("cancel").disabled=false;$("dialog").showModal();$("open").focus()}
function close(){if(busy)return;$("dialog").close();selected=null;sound("tap")}
$("open").addEventListener("click",()=>{if(busy||selected===null)return;let outcome;try{outcome=openTicket(state,selected,rand)}catch(e){$("dialogText").textContent=e.message;sound("error");return}busy=true;state=outcome.state;persist();render();$("open").disabled=true;$("cancel").disabled=true;$("dialogTitle").textContent="กำลังเปิดฉลาก…";$("dialogText").textContent="รอเฉลยรูปภาพ";$("stage").className="stage revealing";sound("open");const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;setTimeout(()=>{const r=outcome.result;busy=false;$("art").src=art(r.symbol);$("art").alt=SYMBOLS[r.symbol];$("stage").className=r.won?"stage won":"stage";$("dialogTitle").textContent=r.won?"ได้รับ 100 Sparks!":"ยังไม่พบรูปนำโชค";$("dialogText").textContent=SYMBOLS[r.symbol]+(r.won?" · รางวัลถูกเพิ่มในยอดทดลองแล้ว":" · หักค่าเปิด 2 Sparks ทดลอง");$("open").hidden=true;$("done").hidden=false;$("cancel").disabled=false;sound(r.won?"win":"lose");render();$("done").focus()},reduced?50:1400)});
$("dialog").addEventListener("cancel",e=>{e.preventDefault();close()});$("cancel").onclick=close;$("done").onclick=close;
$("sound").onclick=()=>{muted=!muted;try{localStorage.setItem(key+":mute",muted?"1":"0")}catch{};render();sound("tap")};
$("next").onclick=()=>{if(busy)return;state=advance(state,nextDate(state.day),rand);sound("tap");render()};
$("reset").onclick=()=>{if(busy)return;if(!confirm("ล้างเฉพาะข้อมูลทดลองทั้งหมดและเริ่มใหม่?"))return;state=newGame(rand);sound("tap");render()};
$("back").onclick=()=>{sound("tap");if(document.referrer&&new URL(document.referrer).origin===location.origin)history.back();else location.href="/?sparks=1"};
window.addEventListener("storage",e=>{if(e.key!==key||busy)return;try{const next=JSON.parse(e.newValue);if(next?.version===1){state=next;render()}}catch{}});
render();
