import React from "react";
import { ANGEL_PROPS } from "./angelNumberCatalog";
import "./sparksMiniGamesGallery.css";
export type SparksGameChoice="snakes"|"fruit"|"angel"|"fifteen";
type Game="fruit"|"fifteen"|"angel";
function AngelArt({number,large=false}:{number:number;large?:boolean}){
  const wing=number%4===0?"#fef8ff":number%4===1?"#f9edff":number%4===2?"#fff9e5":"#e3f8ff";
  return <div className={"cg-angel"+(large?" cg-angel--large":"")} aria-hidden="true">
    <svg viewBox="0 0 110 98" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="55" cy="12" rx="27" ry="7" fill="none" stroke="#ffc64e" strokeWidth="4"/>
      <path d="M37 49C15 24 1 40 17 61Q3 75 39 74M73 49C95 24 109 40 93 61Q107 75 71 74" fill={wing} stroke="#d8bdf4" strokeWidth="2"/>
      <path d="M35 80Q55 52 75 80L80 94H30Z" fill={number%2?"#ffd2e9":"#d5c1fc"} stroke="#bb9bde" strokeWidth="2"/>
      <circle cx="55" cy="47" r="24" fill="#ffdfc3" stroke="#eebd9e" strokeWidth="1.5"/>
      <path d="M31 46C29 15 80 11 79 45L71 31Q56 25 43 34Z" fill="#7b4a44"/>
      <circle cx="45" cy="50" r="2.7" fill="#553d42"/><circle cx="65" cy="50" r="2.7" fill="#553d42"/>
      <ellipse cx="37" cy="57" rx="5" ry="3" fill="#ff9bb5" opacity=".65"/>
      <ellipse cx="73" cy="57" rx="5" ry="3" fill="#ff9bb5" opacity=".65"/>
      <path d="M51 61Q55 66 60 61" stroke="#bd6c77" strokeWidth="2" strokeLinecap="round" fill="none"/>
      <path d="M40 76Q26 69 24 59M70 76Q84 69 86 59" stroke="#ffdfc3" strokeWidth="8" strokeLinecap="round"/>
    </svg>
    <span className="cg-angel-prop">{ANGEL_PROPS[number]||"✨"}</span>
  </div>;
}

function Bolt(){return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="cg-bolt"><path d="M13.5 1 3 14h8l-1 9L21 9h-8z"/></svg>}
function Robot(){return <svg className="cg-robot" viewBox="0 0 270 185" aria-hidden="true"><defs><linearGradient id="cg-robot-shell" x1="0" y1="0" x2=".8" y2="1"><stop stopColor="#fff"/><stop offset=".42" stopColor="#d6ddff"/><stop offset="1" stopColor="#7759ce"/></linearGradient><linearGradient id="cg-robot-glass" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#17264f"/><stop offset="1" stopColor="#090a25"/></linearGradient><linearGradient id="cg-pad" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#94f7ff"/><stop offset=".45" stopColor="#827aff"/><stop offset="1" stopColor="#3920b8"/></linearGradient></defs><g transform="rotate(-9 110 90)"><path d="M73 122Q48 150 83 178H158Q190 149 161 119" fill="url(#cg-robot-shell)" stroke="#d1b8ff" strokeWidth="3"/><rect x="35" y="36" width="147" height="105" rx="46" fill="url(#cg-robot-shell)" stroke="#e4e3ff" strokeWidth="3"/><ellipse cx="111" cy="38" rx="34" ry="14" fill="#a49bf7"/><ellipse cx="111" cy="35" rx="24" ry="8" fill="#6b66d6"/><rect x="50" y="49" width="118" height="77" rx="35" fill="url(#cg-robot-glass)" stroke="#998af3" strokeWidth="4"/><path d="M69 68Q105 48 150 67" stroke="#fff" opacity=".2" strokeWidth="5" fill="none" strokeLinecap="round"/><g stroke="#60eaff" strokeWidth="7" strokeLinecap="round" fill="none"><path d="m76 85 7 6 7-6"/><path d="m132 85 7 6 7-6"/></g><path d="M99 104q12 13 24 0" fill="none" stroke="#d7b7ff" strokeWidth="4" strokeLinecap="round"/><rect x="24" y="66" width="27" height="49" rx="13" fill="url(#cg-robot-shell)" stroke="#dfc8ff" strokeWidth="2"/><ellipse cx="34" cy="91" rx="10" ry="15" fill="#7568e0"/><ellipse cx="34" cy="91" rx="5" ry="9" fill="#9cfaff"/><rect x="174" y="66" width="21" height="47" rx="10" fill="url(#cg-robot-shell)"/></g><g transform="rotate(13 170 136)"><path d="M119 115Q105 114 98 139L90 163Q92 179 106 173L137 150H187L214 172Q231 177 232 161L222 132Q218 115 205 115Z" fill="url(#cg-pad)" stroke="#bafaff" strokeWidth="3"/><path d="M122 128v19m-9-9h18" stroke="#baffff" strokeWidth="7" strokeLinecap="round"/><g fill="#eff5ff"><circle cx="202" cy="129" r="4"/><circle cx="212" cy="139" r="4"/><circle cx="192" cy="139" r="4"/><circle cx="202" cy="149" r="4"/></g><rect x="151" y="124" width="28" height="8" rx="4" fill="#c4ebff" opacity=".75"/></g><g fill="url(#cg-robot-shell)" stroke="#dcd1ff" strokeWidth="2"><ellipse cx="100" cy="139" rx="15" ry="12" transform="rotate(25 100 139)"/><ellipse cx="230" cy="140" rx="15" ry="12" transform="rotate(-25 230 140)"/></g></svg>}
function Gamepad(){return <svg className="cg-gamepad" viewBox="0 0 230 160" aria-hidden="true"><defs><linearGradient id="cg-pad2" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#68ecff"/><stop offset=".4" stopColor="#5439d6"/><stop offset="1" stopColor="#182152"/></linearGradient></defs><g transform="rotate(-17 115 80)"><path d="M59 29Q35 29 26 57L10 110Q7 132 29 133Q42 133 76 101H153Q185 134 198 133Q220 132 219 110L204 57Q195 29 173 29Z" fill="url(#cg-pad2)" stroke="#89eaff" strokeWidth="4"/><path d="M58 48v36m-18-18h36" stroke="#a2f5ff" strokeWidth="10" strokeLinecap="round"/><g fill="#90d9ff" stroke="#c7f5ff" strokeWidth="2"><circle cx="175" cy="48" r="7"/><circle cx="191" cy="64" r="7"/><circle cx="159" cy="64" r="7"/><circle cx="175" cy="80" r="7"/></g><path d="M105 51h20" stroke="#d8caff" strokeWidth="5" strokeLinecap="round"/><circle cx="91" cy="88" r="12" fill="#28236e" stroke="#6d8ffb" strokeWidth="3"/><circle cx="142" cy="88" r="12" fill="#28236e" stroke="#6d8ffb" strokeWidth="3"/></g></svg>}
const fruits=["apple",null,null,"apple",null,"banana",null,"orange",null,null,null,null,"watermelon",null,"strawberry",null,null,"strawberry",null,null,"orange",null,"banana",null];
const fruitAsset=(name:string)=>"/games/fruit-match/cute/"+name+".svg";
function FruitPreview(){return <><div className="cg-demo-stats"><span>เวลา <b>01:46</b></span><span>คู่ <b>2 / 12</b></span><span>เปิด <b>6</b></span></div><div className="cg-fruit-board">{fruits.map((name,i)=><span key={i} className={name?"cg-fruit-face":"cg-fruit-back"}>{name?<img src={fruitAsset(name)} alt="" draggable={false}/>:<span>✦</span>}</span>)}</div><img className="cg-fruit-mascot cg-fruit-left" src={fruitAsset("strawberry")} alt=""/><img className="cg-fruit-mascot cg-fruit-right" src={fruitAsset("orange")} alt=""/><span className="cg-leaf cg-leaf-left"/><span className="cg-leaf cg-leaf-right"/></>}
function PuzzlePreview(){return <><div className="cg-demo-stats"><span>เวลา <b>00:42</b></span><span>เลื่อน <b>18</b></span><span><b>กำลังเล่น</b></span></div><div className="cg-puzzle-board">{[1,2,3,4,5,10,7,8,9,6,11,12,13,14,0,15].map((n,i)=><span key={i} className={n?"cg-puzzle-tile cg-pattern-"+n%8+(n>=13?" cg-puzzle-gold":""):"cg-puzzle-blank"}>{n?<><i>{"◇✦⬡◈☷✧⬢❖"[n%8]}</i><b>{n}</b></>:"✧"}</span>)}</div><span className="cg-puzzle-deco cg-puzzle-left">✦</span><span className="cg-puzzle-deco cg-puzzle-right">✧</span></>}
function AngelPreview(){return <><div className="cg-demo-stats"><span>เลือกเลขของคุณ</span><span><b>0–100</b></span></div><div className="cg-angel-board">{Array.from({length:12},(_,n)=><span key={n} className={"cg-angel-tile cg-angel-v"+n%6}><b>{n}</b><AngelArt number={n}/></span>)}</div><span className="cg-halo"/><span className="cg-wing cg-wing-left"/><span className="cg-wing cg-wing-right"/><span className="cg-cloud cg-cloud-left"/><span className="cg-cloud cg-cloud-right"/></>}
const data:{id:Game;category:string;name:string;description:string;stats:[string,string][]}[]=[
{id:"fruit",category:"MEMORY CHALLENGE",name:"Fruit Match",description:"เปิดการ์ดจับคู่ให้ครบ 12 คู่ ภายในเวลาที่กำหนด",stats:[["เวลาเล่น","2:30 นาที"],["รางวัล / รอบ","20 Sparks"],["สิทธิ์ต่อวัน","2 ครั้ง"]]},
{id:"fifteen",category:"LOGIC CHALLENGE",name:"15-Puzzle",description:"เลื่อนตัวเลข 1–15 ให้เรียงลำดับบนกระดาน 4×4",stats:[["กระดาน","4 × 4"],["ค่าเข้า","1 Spark"],["เวลาเล่น","2:30 นาที"]]},
{id:"angel",category:"LUCKY CHALLENGE",name:"Angel Number",description:"เลือกเลขปลอดภัย 0–100 ลุ้นโบนัส Sparks และ Jackpot",stats:[["ค่าเข้า","5 Sparks"],["โบนัสสุ่ม","5–50 Sparks"],["เริ่มกิจกรรม","6 ธ.ค. 2569"]]}];
export default function SparksMiniGamesGallery({onSelect,adminAngel=false}:{onSelect:(game:SparksGameChoice)=>void;privateSnakes?:boolean;adminAngel?:boolean}){
 const before=Date.now()<Date.parse("2026-12-06T00:00:00+07:00");
 return <section className="qa-games-gallery cg-lobby" aria-label="เลือกมินิเกมจากภาพ">
 <div className="cg-hero"><div className="cg-orbit"/><Robot/><Gamepad/><div className="cg-stars" aria-hidden="true">✦　　✧　　　　✦　　　　　✧</div><div className="cg-hero-text"><span>QA SPARKS <Bolt/></span><h2>MINI GAMES</h2><p>โซนเกมสุดสนุก · สะสม Sparks · ลุ้นรางวัล</p></div></div>
 <div className="qa-games-gallery-heading cg-heading"><div><span>GAME ZONE</span><h2>เลือกเกมที่ต้องการเล่น</h2><p>ท้าทายตัวเองและทำสถิติใหม่</p></div><div className="qa-games-gallery-count cg-count">3 เกม · MINI GAMES</div></div>
 <div className="qa-games-gallery-grid cg-grid">{data.map(g=><button type="button" key={g.id} data-sparks-game-card={g.id} className={"qa-games-gallery-card cg-card cg-"+g.id} onClick={()=>onSelect(g.id)}>
 <span className="cg-status">{g.id==="fruit"?"พร้อมเล่น":g.id==="fifteen"?"ทดลองเล่น":before?"เปิด 6 ธ.ค. 2569":"เข้าสู่กิจกรรม"}</span>
 <span className="qa-games-gallery-art cg-scene" aria-hidden="true"><span className="cg-scene-shine"/><span className="cg-preview-label">GAME PREVIEW</span><span className="cg-stage">{g.id==="fruit"?<FruitPreview/>:g.id==="fifteen"?<PuzzlePreview/>:<AngelPreview/>}</span></span>
 <span className="qa-games-gallery-details cg-info"><span className="cg-category"><span>✦</span> {g.category}</span><strong className="cg-name">{g.name}</strong><span className="cg-description">{g.description}</span>
 <span className="cg-stats">{g.stats.map(([label,value])=><span key={label}><small>{label}</small><b>{value.includes("Spark")&&<Bolt/>}{value}</b></span>)}</span>
 <span className="qa-games-gallery-play cg-cta"><span>{g.id==="fruit"?"▶ เล่นเกมเลย":g.id==="fifteen"?"▶ ทดลองเล่น":before?(adminAngel?"ตั้งค่ากิจกรรม":"ดูรายละเอียดกิจกรรม"):"เข้าสู่เกม"}</span><span aria-hidden="true">»</span></span></span>
 </button>)}</div>
 {adminAngel?<p className="cg-admin-note">Admin: เข้า Angel Number เพื่อกำหนดเลขลับ 0–100 และเปิดรอบ</p>:null}
 </section>;
}
