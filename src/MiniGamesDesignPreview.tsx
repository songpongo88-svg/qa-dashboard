import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import SparksMiniGamesGallery,{type SparksGameChoice} from "./SparksMiniGamesGallery";
import "./miniGamesDesignPreview.css";
const gameNames={fruit:"Fruit Match",fifteen:"15-Puzzle",angel:"Angel Number",snakes:"Snake & Ladder"};
function Preview(){
 const [selected,setSelected]=useState<SparksGameChoice|null>(null);
 return <main className="mg-design">
 <header className="mg-top"><strong><span aria-hidden="true">ϟ</span> QA Sparks</strong><nav aria-label="ตัวอย่างเมนู">{["Overview","Quest Center","Mini Games","Reward Center","My Items","History","Sparks Admin"].map(label=><span key={label} className={label==="Mini Games"?"mg-current":""}>{label}</span>)}</nav></header>
 <div className="mg-container"><p className="mg-preview-note">UI PREVIEW · เวอร์ชันทดสอบดีไซน์ · ไม่เชื่อมต่อบัญชีหรือคะแนนจริง</p><SparksMiniGamesGallery onSelect={setSelected}/><footer>QA Sparks · Cinematic Mini Games · Design only</footer></div>
 {selected&&<div className="mg-overlay" onClick={()=>setSelected(null)}><section role="dialog" aria-modal="true" aria-label={gameNames[selected]} className="mg-dialog" onClick={e=>e.stopPropagation()}><span>GAME SELECTED</span><h2>{gameNames[selected]}</h2><p>ปุ่มเลือกเกมทำงานแล้ว หน้านี้ใช้ตรวจดีไซน์เท่านั้น ไม่เปิดรอบเกมและไม่หัก Sparks</p><button autoFocus onClick={()=>setSelected(null)}>กลับไปหน้า Mini Games</button></section></div>}
 </main>;
}
createRoot(document.getElementById("root")!).render(<Preview/>);
