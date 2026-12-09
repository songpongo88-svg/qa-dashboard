import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
import markup from "../src/crabColorMemoryMarkup.js";
const timer=()=>new Promise(resolve=>setTimeout(resolve,0));
let now=0,serverNow=Date.parse("2026-12-01T04:01:00Z"),starts=0,finishCalls=0,snapshot=null,hold=null;
const intervals=new Map();let timerId=0;
const stats={dailyPlayCount:0,played:0,completed:0,earned:0,history:[],best:null};
const board={month:{key:"2026-12",nextResetAt:"2027-01-01T04:00:00Z",rankRewards:[150,120,100,80,50]},leaderboard:[],stats};
const dom=new JSDOM(markup,{url:"https://qa-dashboard.test/",runScripts:"dangerously",pretendToBeVisual:true,beforeParse(w){
 Object.defineProperty(w.performance,"now",{value:()=>now});
 w.ResizeObserver=class{observe(){} disconnect(){}};
 w.setInterval=fn=>{const id=++timerId;intervals.set(id,fn);return id};
 w.clearInterval=id=>intervals.delete(id);
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute("open","")};
 w.HTMLDialogElement.prototype.close=function(){this.removeAttribute("open")};
 w.postMessage=m=>{
  if(m.type!=="crab-request")return;
  const reply=data=>queueMicrotask(()=>w.dispatchEvent(new w.MessageEvent("message",{source:w,data:{type:"crab-response",id:m.id,ok:true,data}})));
  if(m.action==="crab-data")reply(board);
  if(m.action==="crab-start"){starts++;stats.dailyPlayCount++;stats.played++;reply({...board,roundId:"r"+starts,species:"mud",level:"Normal",palette:[0,1,2,3,4,5],target:Array(16).fill(0),memoryEndsAt:serverNow+10000,endsAt:serverNow+55000,serverNow});}
  if(m.action==="crab-finish"){finishCalls++;snapshot=m.payload.answer.slice();const correct=snapshot.filter(x=>x===0).length,blank=snapshot.filter(x=>x===-1).length;
   hold=()=>{stats.completed++;stats.earned+=correct*2;reply({...board,result:{target:Array(16).fill(0),answer:snapshot,correct,wrong:16-correct-blank,blank,earned:correct*2,elapsedMs:Math.min(45000,now-10000)}})};
  }
 };
}});
const doc=dom.window.document,$=id=>doc.getElementById(id),advance=ms=>{now+=ms;for(const cb of [...intervals.values()])cb()};
try{
 await timer();assert.equal($("start").disabled,false);
 assert.equal(doc.querySelector(".crab-title-en").textContent,"(Poonoi Color Memory)");
 assert(doc.title.includes("ปูน้อยระบายสี (Poonoi Color Memory)"));
 $("start").click();await timer();assert.equal(starts,1);assert($("speciesLabel").textContent.startsWith("ปูน้อย"));assert.equal(doc.querySelectorAll("[data-part]").length,0);
 advance(10000);assert.equal(doc.querySelectorAll("[data-part]").length,16);assert.equal($("board").querySelectorAll("rect").length,0,"no part-label rectangles");assert.equal($("board").querySelectorAll(".unpainted").length,16);assert.equal($("galleryGrid").querySelectorAll(".crab-tile").length,12);assert.equal($("board").textContent.includes("ขาซ้าย"),false);doc.querySelector('[data-color="0"]').click();assert(doc.querySelector('[data-part="14"]'));assert(doc.querySelector('[data-part="15"]'));
 for(let i=0;i<16;i++)doc.querySelector(`[data-part="${i}"]`).dispatchEvent(new dom.window.MouseEvent("click",{bubbles:true}));
 assert($("confirmDialog").open,"automatically confirm all sixteen parts");assert.equal($("board").querySelectorAll(".unpainted").length,0);
 advance(1000);assert.equal($("confirmTime").textContent,"00:44");
 $("editAnswer").click();assert.equal($("confirmDialog").open,false);
 doc.querySelector('[data-color="1"]').click();doc.querySelector('[data-part="0"]').dispatchEvent(new dom.window.MouseEvent("click",{bubbles:true}));
 $("submit").click();assert($("confirmDialog").open);$("confirmSubmit").click();await timer();
 assert.equal(finishCalls,1);assert.equal(snapshot[0],1);assert.equal($("result").classList.contains("show"),false,"no reward displayed before backend confirms");
 hold();await timer();assert.equal($("points").textContent,"+30 Sparks");assert($("result").classList.contains("show"));
 assert.equal($("answer").querySelectorAll("[data-correct-part]").length,15,"one green circle for each correct point");
 assert.equal($("answer").querySelector('[data-correct-part="0"]'),null,"wrong paint has no check");assert($("answer").querySelector('[data-result-part="0"][data-result-state="wrong"]'));assert($("answer").querySelector('[data-correct-part="14"]'));assert($("answer").querySelector('[data-correct-part="15"]'));
 assert.equal($("original").querySelectorAll("[data-correct-part]").length,0,"original remains clean");
 $("start").click();await timer();advance(10000);doc.querySelector('[data-color="0"]').click();doc.querySelector('[data-part="0"]').dispatchEvent(new dom.window.MouseEvent("click",{bubbles:true}));
 advance(45000);await timer();assert.equal(finishCalls,2,"timeout automatically submits partial answer");assert.equal(snapshot.filter(x=>x>=0).length,1);
 hold();await timer();assert.equal($("points").textContent,"+2 Sparks");assert.equal($("answer").querySelectorAll("[data-correct-part]").length,1,"unpainted points never receive a check");assert.equal($("answer").querySelectorAll('[data-result-state="blank"]').length,15);assert.equal($("start").disabled,true,"daily two starts limit");
 assert.equal($("music").getAttribute("aria-pressed"),"true");$("music").click();assert.equal($("music").getAttribute("aria-pressed"),"false");
 console.log("PASS Crab V3 UI: server-controlled start, memory, 16 paintable parts, confirmation/edit, pending reward, timeout partial submission and daily limit");
}finally{dom.window.close();}
