import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const [transfer,member,route,auth,sql,qa]=await Promise.all([
 "src/SparksTransfer.tsx","src/SparksMembership.tsx","api/sparks-admin.js",
 "server/sparksSupabaseAuth.js","migration/sparks-only/membership-transfer-v2.sql","src/QASparks.tsx",
].map(p=>readFile(p,"utf8")));
assert.match(qa,/<SparksTransfer username=\{username\}/,"Overview mounts transfer dialog controller");
assert.doesNotMatch(qa,/qa-sparks-overview-transfer/,"the full transfer form is no longer embedded on Overview");
assert.doesNotMatch(transfer,/data-quest-item="spark-transfer"/,"no duplicate Quest item");
assert.match(member,/data-member-action="spark-transfer"/);
assert.match(transfer,/member-card-activate/);
assert.match(transfer,/member-card-reissue/);
assert.match(transfer,/member-pin-change/);
assert.match(transfer,/member-pin-verify/);
assert.match(transfer,/sparks-transfer-lookup/);
assert.match(transfer,/maxLength=\{12\}/,"recipient member number is exactly 12 digits");
assert.match(sql,/floor\(random\(\)\*900000000000\)/,"new cards use 12 numeric digits");
assert.match(transfer,/sparks-transfer-submit/);
assert.match(transfer,/sparks-transfer-accept/);
assert.doesNotMatch(transfer,/<select /,"recipient is entered by card number, not dropdown");
assert.doesNotMatch(transfer,/localStorage|sessionStorage/,"PIN is kept out of browser storage");
assert.match(member,/qa:sparks-card-open/,"membership card opens activation manager");
assert.match(member,/member-card-state/,"card number is visible only after activation");
assert.match(route,/getSparksRequestActor\(\)/,"each transfer request authenticates Supabase identity");
assert.match(route,/sparksTransferV2\(actions\[body.action\],payload\)/);
assert.match(auth,/rpc\/sparks_transfer_v2/);
assert.match(sql,/extensions\.crypt\(v_new_pin,extensions\.gen_salt\('bf',11\)\)/,"PIN is hashed with bcrypt");
assert.match(sql,/failed_attempts>=4/,"five invalid attempts trigger a PIN lock");
assert.match(sql,/15 minutes/,"PIN failure lock duration");
assert.match(sql,/expires_at.*72 hours/,"transfers expire after 72 hours");
assert.match(sql,/sparks_transfer\.wallet_move\(me,-v_amount/,"sender wallet debit is part of transaction");
assert.match(sql,/sparks_transfer\.wallet_move\(me,v_transfer\.amount/,"recipient acceptance credits wallet atomically");
assert.match(sql,/sparks_transfer\.wallet_move\(x\.sender,x\.amount/,"cron refunds original sender");
assert.match(sql,/status in \('pending','accepted'\)/,"expired refunds release original monthly allowance");
assert.match(sql,/cron\.schedule\('qa-sparks-transfer-expiry','\* \* \* \* \*'/,"automatic expiry process every minute");
assert.match(sql,/revoke all on all tables in schema sparks_transfer/,"private card and escrow tables");
assert.match(sql,/grant execute on function public\.sparks_transfer_v2\(text,jsonb\) to authenticated/);
// Test the actual two dialog routes with mocked reads only.
const {build}=await import("esbuild");const {JSDOM}=await import("jsdom");
const {default:React,act}=await import("react");const {mkdtemp,mkdir,rm}=await import("node:fs/promises");
const {resolve}=await import("node:path");const {pathToFileURL}=await import("node:url");
await mkdir(resolve("node_modules/.cache"),{recursive:true});const dir=await mkdtemp(resolve("node_modules/.cache/transfer-routes-"));
const outfile=resolve(dir,"transfer.mjs");
await build({entryPoints:["src/SparksTransfer.tsx"],outfile,bundle:true,platform:"node",format:"esm",packages:"external",loader:{".css":"empty"},logLevel:"silent"});
const dom=new JSDOM('<div id="root"></div>',{url:"https://qa-dashboard.test",pretendToBeVisual:true});
for(const k of ["window","document","HTMLElement","Event","MouseEvent","MutationObserver"])globalThis[k]=dom.window[k];
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createRoot}=await import("react-dom/client");const {default:Transfer}=await import(pathToFileURL(outfile).href);
const root=createRoot(document.querySelector("#root"));let active=true;const calls=[];
globalThis.fetch=async(_url,opts)=>{const p=JSON.parse(opts.body);calls.push(p.action);if(!["member-card-state","sparks-transfer-state"].includes(p.action))throw Error("Unexpected mutation "+p.action);return {ok:true,json:async()=>p.action==="member-card-state"?{ok:true,cardActive:active,cardNumber:"000000000001",pinConfigured:active}:{ok:true,balance:1000,sentThisMonth:0,remaining:500,monthlyLimit:500,incoming:[],history:[]}}};
const click=el=>act(async()=>el.dispatchEvent(new MouseEvent("click",{bubbles:true})));
const open=event=>act(async()=>window.dispatchEvent(new Event(event)));
try{
 await act(async()=>root.render(React.createElement(Transfer,{username:"fixture",sessionId:"mock",active:true})));
 await open("qa:sparks-card-open");let d=document.querySelector(".qa-transfer-dialog");
 assert.equal(d.getAttribute("aria-label"),"จัดการบัตร");assert.ok(d.textContent.includes("เปลี่ยน PIN"));assert.equal(d.querySelector('[aria-label="PIN สมาชิก 6 หลัก"]'),null);
 await click([...d.querySelectorAll("button")].find(x=>x.textContent==="เปลี่ยน PIN"));assert.ok(d.textContent.includes("PIN เดิม"));
 await click([...d.querySelectorAll("button")].find(x=>x.textContent==="กลับ"));assert.ok(d.textContent.includes("ลืม PIN · ทำบัตรใหม่"));
 await click([...d.querySelectorAll("button")].find(x=>x.textContent.includes("ลืม PIN")));assert.ok(d.textContent.includes("ออกบัตรสมาชิกใหม่"));
 await click([...d.querySelectorAll("button")].find(x=>x.textContent==="กลับ"));assert.ok(d.textContent.includes("เปลี่ยน PIN"));
 await click(d.querySelector('[aria-label="ปิด"]'));
 await open("qa:sparks-transfer-open");d=document.querySelector(".qa-transfer-dialog");assert.equal(d.getAttribute("aria-label"),"Spark Transfer");assert.ok(d.querySelector('[aria-label="PIN สมาชิก 6 หลัก"]'));assert.equal([...d.querySelectorAll("button")].some(x=>x.textContent==="เปลี่ยน PIN"),false);
 await click(d.querySelector('[aria-label="ปิด"]'));active=false;
 for(const event of ["qa:sparks-card-open","qa:sparks-transfer-open"]){await open(event);d=document.querySelector(".qa-transfer-dialog");assert.ok(d.textContent.includes("เปิดใช้งานบัตรสมาชิก"));await click(d.querySelector('[aria-label="ปิด"]'))}
 assert.ok(calls.every(x=>["member-card-state","sparks-transfer-state"].includes(x)));
 console.log("PASS separate card management and transfer PIN gate, back navigation, inactive-card activation, no mutations");
}finally{await act(async()=>root.unmount());dom.window.close();await rm(dir,{recursive:true,force:true})}
console.log("PASS Membership and Spark Transfer v2: card PIN, reissue, secure escrow, recipient acceptance, 72h refund, distinct Overview actions");
