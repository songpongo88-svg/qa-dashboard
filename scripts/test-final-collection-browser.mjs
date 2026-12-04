import assert from "node:assert/strict";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
const file=await readFile(new URL("../public/games/final-collection/index.html",import.meta.url),"utf8");
assert.equal(JSON.parse(file.match(/^const ASSETS=(.+);$/m)[1]).length,9);
assert.equal(JSON.parse(file.match(/^const GENERAL_ASSETS=(.+);$/m)[1]).length,40);
assert.doesNotMatch(file,/PROFILE_RATES|function pick\(|Player A|Player B|HTML PROTOTYPE|จำลอง 1 มกราคม/);
function setup(){
 const s={ok:true,phase:"hidden",serverNow:Date.parse("2026-12-03T16:59:59Z"),balance:2500,owned:Array(49).fill(0),reserved:Array(49).fill(0),draws:0,junk:0,crafted:false,carriedAt:"",carriedAmount:null,last:[],saleUnits:0,salePaid:0,shareCodes:[],logs:[]};
 const fixture=window.__fixture={s,code:"A".repeat(32),copied:"",requests:[],loseNext:false};
 Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async v=>{fixture.copied=v}}});
 window.AudioContext=undefined;
 const res=(j,status=200)=>({ok:status===200,status,json:async()=>JSON.parse(JSON.stringify(j))});
 window.fetch=async(url,opt)=>{
  if(url==="/api/sparks-auth")return res({actor:{username:"fixture",displayName:"Test Member"}});
  if(url!=="/api/sparks-admin")throw Error("Unexpected network URL "+url);
  const b=JSON.parse(opt.body);fixture.requests.push(b);
  if(b.actorUsername!=="fixture")throw Error("Wrong actor");
  if(b.action==="final-collection-state")return res(s);
  if(s.phase!=="open")return res({error:"closed"},423);
  if(typeof b.requestId!=="string"||!b.requestId)throw Error("Missing request id");
  if(fixture.loseNext){fixture.loseNext=false;throw Error("Connection lost")}
  switch(b.action){
   case "final-collection-draw":s.balance-=b.count;s.draws+=b.count;s.last=Array(b.count).fill(0);s.owned[0]+=b.count;return res({...s,rewards:s.last,amount:-b.count});
   case "final-collection-share":s.reserved[b.item]++;s.shareCodes.push({code:fixture.code,item:b.item,status:"pending"});return res({...s,code:fixture.code,item:b.item});
   case "final-collection-cancel":s.reserved[0]--;s.shareCodes[0].status="cancelled";return res(s);
   case "final-collection-redeem":s.owned[1]++;return res({...s,item:1,code:b.code});
   case "final-collection-sell":s.owned[b.item]-=b.qty;s.balance+=1;s.saleUnits=1;s.salePaid++;return res({...s,amount:1});
   case "final-collection-fuse":{s.owned[b.a]--;s.owned[b.b]--;const result=fixture.failFusion?-1:9;fixture.failFusion=false;if(result>=0)s.owned[result]++;const fusion={a:b.a,b:b.b,result,at:new Date().toISOString()};s.fusionHistory=[fusion,...(s.fusionHistory||[])];s.fusionSuccess=(s.fusionSuccess||0)+(result>=0?1:0);s.fusionFailed=(s.fusionFailed||0)+(result<0?1:0);return res({...s,fusion,failed:result<0,amount:0})}
   case "final-collection-craft":s.owned=s.owned.map((v,i)=>i<9?v-[2,2,2,2,2,3,3,2,3][i]:v);s.crafted=true;return res(s);
   default:throw Error("Unknown action "+b.action)
  }
 };
}
async function exercise(){
 const f=window.__fixture,s=f.s,$=id=>document.getElementById(id);
 let checks=0;
 const check=(ok,m)=>{if(!ok)throw Error(m);checks++};
 const wait=async(fn,msg)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,25))}throw Error("Timeout "+msg)};
 try{
  await wait(()=>f.requests.some(b=>b.action==="final-collection-state"),"initial request");
  await new Promise(r=>setTimeout(r,30));
  check($("gameRoot").hidden,"hidden before launch");
  check(!$("gate").hidden,"gate visible");
  s.phase="open";s.serverNow=Date.parse("2026-12-03T17:00:00Z");$("gateRetry").click();
  await wait(()=>!$("gameRoot").hidden&&!$("draw5").disabled,"open date");
  check($("balance").textContent.includes("2,500"),"actual wallet balance");
  const verifyArt=(id,i,count,colored)=>{const card=$(id).querySelectorAll(".item")[i],img=card.querySelector("img"),style=getComputedStyle(img);check(card.querySelector(".count").textContent===count,id+" count "+count);check(colored?style.filter==="none"&&style.opacity==="1":style.filter.includes("grayscale")&&Number(style.opacity)<1,id+" art "+count);};
  verifyArt("targets",8,"0/3",false);verifyArt("craftTargets",8,"0/3",false);
  s.owned[8]=1;$("refresh").click();await wait(()=>!$("refresh").disabled,"partial banana leaf");
  verifyArt("targets",8,"1/3",true);verifyArt("craftTargets",8,"1/3",true);
  check($("targets").querySelectorAll(".item")[8].textContent.includes("ขาด 2 ชิ้น"),"partial requirement unchanged");
  s.owned[8]=2;$("refresh").click();await wait(()=>!$("refresh").disabled,"two leaves");
  verifyArt("targets",8,"2/3",true);
  s.owned[8]=3;$("refresh").click();await wait(()=>!$("refresh").disabled,"complete leaves");
  verifyArt("targets",8,"3/3",true);
  s.owned[8]=0;$("refresh").click();await wait(()=>!$("refresh").disabled,"no leaves");
  verifyArt("targets",8,"0/3",false);verifyArt("craftTargets",8,"0/3",false);
  $("draw5").click();await wait(()=>!$("overlay").hidden,"draw result");
  check(s.balance===2495&&s.owned[0]===5,"five cost and items");
  verifyArt("targets",0,"5/2",true);verifyArt("craftTargets",0,"5/2",true);
  check($("progress").textContent==="2/21","surplus does not inflate collection progress");
  check($("modalResults").querySelectorAll(".result").length===5,"five result cards");
  check([...$("modalResults").querySelectorAll("img")].every(img=>img.src.startsWith("data:image/")),"approved image assets");
  $("closeModal").click();document.querySelector('.tabs [data-tab="inventory"]').click();
  await wait(()=>document.querySelector('#inventoryItems [data-share="0"]'),"inventory");
  document.querySelector('#inventoryItems [data-share="0"]').click();
  await wait(()=>f.copied===f.code,"automatic clipboard");
  check(s.reserved[0]===1&&s.owned[0]===5,"reserve without deduction");
  verifyArt("targets",0,"4/2",true);
  check($("targets").querySelectorAll(".item")[0].textContent.includes("สำรอง 1"),"reserved count remains separate");
  document.querySelector('.tabs [data-tab="share"]').click();
  check($("codes").textContent.includes(f.code),"pending code displayed");
  $("refresh").click();await wait(()=>!$("refresh").disabled,"refresh");
  check($("codes").textContent.includes(f.code),"code after refresh");
  document.querySelector("#codes [data-cancel]").click();await wait(()=>s.reserved[0]===0&&!$("refresh").disabled,"cancel");
  $("redeemCode").value=f.code;$("redeem").click();await wait(()=>!$("overlay").hidden,"redeem");
  check(s.owned[1]===1,"redeem item");$("closeModal").click();
  document.querySelector('.tabs [data-tab="inventory"]').click();
  document.querySelector('#inventoryItems [data-sell="0"]').click();
  check($("saleDialog").open,"sale dialog");
  $("saleQty").value="3";$("saleQty").dispatchEvent(new Event("input"));$("saleConfirm").click();
  await wait(()=>!$("saleDialog").open,"sale");
  check(s.owned[0]===2&&s.salePaid===1,"sale refund");
  document.querySelector('.tabs [data-tab="play"]').click();
  f.loseNext=true;$("draw1").click();
  await wait(()=>$("statusLine").textContent.includes("Connection lost"),"network interruption");
  check($("draw1").disabled,"prevents duplicate draw on network error");
  const lost=f.requests.at(-1).requestId;$("refresh").click();await wait(()=>!$("draw1").disabled,"retry");
  check(f.requests.filter(b=>b.requestId===lost).length===2,"same request id reused");
  s.owned[22]=5;s.owned[45]=5;$("refresh").click();await wait(()=>!$("refresh").disabled,"fusion stock");document.querySelector('.tabs [data-tab="craft"]').click();
  check(!document.querySelector('.tabs [data-tab="fusion"]'),"existing crafting tab only");const pick=i=>document.querySelector('#picker [data-fusion-pick="'+i+'"]').click();
  const balance=s.balance;pick(0);pick(22);$("fuse").click();check($("fusionWarning").open,"custom confirmation");$("cancelFusion").click();check(s.owned[22]===5&&!$("fusionWarning").open,"cancel preserves inventory");$("clear").click();
  pick(22);pick(45);$("fuse").click();await wait(()=>$("message").textContent.includes("ผลลัพธ์เข้าคลังแล้ว"),"fusion success");check(s.owned[22]===4&&s.owned[45]===4&&s.owned[9]===1&&s.balance===balance,"automatic inventory credit");
  fixture.failFusion=true;pick(9);pick(45);$("fuse").click();await wait(()=>$("stage").textContent.includes("Fusion Failed"),"fusion shatter");check(s.owned[9]===0&&s.owned[45]===3&&s.balance===balance,"shatter consumes two without reward");check($("historyList").textContent.includes("แตกสลาย"),"failure history");
  for(let i=0;i<9;i++)s.owned[i]=Math.max([2,2,2,2,2,3,3,2,3][i],s.owned[i]);s.owned[7]=1;$("refresh").click();await wait(()=>!$("refresh").disabled,"missing fish");check($("craftBtn").disabled,"cannot craft with one fish");check($("progress").textContent==="20/21","21-piece progress");s.owned[7]=2;$("refresh").click();await wait(()=>!$("refresh").disabled,"load full collection");
  document.querySelector('.tabs [data-tab="craft"]').click();$("craftBtn").click();await wait(()=>!$("overlay").hidden,"craft");
  check(s.crafted&&$("inventoryItems").textContent.includes("Sparks Transfer 2027"),"crafted relic in inventory");
  $("closeModal").click();
  s.phase="ended";s.serverNow=Date.parse("2026-12-30T17:00:00Z");$("refresh").click();await wait(()=>!$("refresh").disabled,"end");
  check($("draw1").disabled&&$("redeem").disabled,"no action after close");
  check($("inventoryItems").textContent.includes("Sparks Transfer 2027"),"keep relic until confirmed");
  s.serverNow=Date.parse("2026-12-31T17:00:00Z");$("refresh").click();await wait(()=>!$("refresh").disabled,"year boundary");
  check($("inventoryItems").textContent.includes("Sparks Transfer 2027"),"pending rollover does not consume relic");
  s.carriedAt="2026-12-31T17:00:05Z";s.carriedAmount=s.balance;$("refresh").click();await wait(()=>!$("refresh").disabled,"confirmed rollover");
  check(!$("inventoryItems").textContent.includes("Sparks Transfer 2027"),"consume only on confirmed receipt");
  check($("carry").textContent===Number(s.balance).toLocaleString("en-US"),"confirmed amount");
  document.body.dataset.result="PASS-"+checks;
 }catch(e){document.body.dataset.result="FAIL";document.body.dataset.failure=String(e.message);}
}
const html=file.replace("<script>","<script>("+setup.toString()+")()</script><script>").replace("</body>","<script>("+exercise.toString()+")()</script></body>");
const server=createServer((req,res)=>{if(req.url!=="/"){res.writeHead(404);res.end();return}res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end(html)});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const dir=await mkdtemp(join(tmpdir(),"final-collection-chrome-"));
try{
 const chrome=process.env.CHROME_BIN||"chromium";
 const args=["--headless","--no-sandbox","--disable-gpu","--disable-background-networking","--disable-component-update","--disable-extensions","--no-first-run","--user-data-dir="+dir,"--dump-dom","--virtual-time-budget=15000","http://127.0.0.1:"+server.address().port+"/"];
 const child=spawn(chrome,args,{stdio:["ignore","pipe","pipe"]});
 let output="",errors="";
 child.stdout.on("data",b=>output+=b);child.stderr.on("data",b=>errors+=b);
 const timer=setTimeout(()=>child.kill("SIGKILL"),60000);
 const code=await new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",resolve)});clearTimeout(timer);
 assert.equal(code,0,errors.slice(-1000));
 const result=output.match(/<body[^>]*data-result="(PASS-\d+)"/);
 assert.ok(result,output.match(/<body[^>]*>/)?.[0]||"Chrome test failed");
 console.log("Final Collection browser regression "+result[1]+" (real browser; simulated API only)");
}finally{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true})}
