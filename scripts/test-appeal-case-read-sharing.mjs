import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {transform,build} from "esbuild";
import {fileURLToPath} from "node:url";
const src=await readFile(new URL("../src/appealCaseEventsPartition.ts",import.meta.url),"utf8");
const js=await transform(src,{loader:"ts",format:"esm",target:"es2022"});
const {CASE_APPEAL_REQUEST_TYPES,CASE_APPEAL_OVERRIDE_TYPES,partitionCaseAppealEvents}
 =await import("data:text/javascript;base64,"+Buffer.from(js.code).toString("base64"));
assert.equal(CASE_APPEAL_REQUEST_TYPES.length,12);
assert.equal(CASE_APPEAL_OVERRIDE_TYPES.length,2);
assert.equal(new Set([...CASE_APPEAL_REQUEST_TYPES,...CASE_APPEAL_OVERRIDE_TYPES]).size,14);
const rows=[
 {id:"req",event_type:"appeal_request_submitted"},
 {id:"change",event_type:"appeal_case_override_added"},
 {id:"review",event_type:"appeal_request_reviewed"},
 {id:"removed",event_type:"appeal_case_override_removed"},
 {id:"comment",event_type:"appeal_internal_message"},
];
const {appealLogs,overrideLogs}=partitionCaseAppealEvents(rows);
assert.deepEqual(appealLogs.map(x=>x.id),["req","review"]);
assert.deepEqual(overrideLogs.map(x=>x.id),["change","removed"]);
assert.equal(appealLogs[0],rows[0]);
assert.equal(overrideLogs[0],rows[1]);
const dashboard=await readFile(new URL("../src/DashboardMockup.tsx",import.meta.url),"utf8");
const start=dashboard.indexOf("const checkAppealRequest = async () => {");
const end=dashboard.indexOf("const logs = [...appealLogs, ...overrideLogs]",start);
assert.ok(start>0&&end>start,"Selected-case check must still exist");
const block=dashboard.slice(start,end);
assert.equal(block.match(/fetchAppealEvents\(/g)?.length,1,
 "Selected case must perform only one server case query before splitting");
assert.ok(block.includes("forceRefresh: true"),"Never cache stale case authorization history");
assert.ok(block.includes("caseId: caseItem.caseId"),"Case reads must stay scoped");
assert.ok(block.includes("partitionCaseAppealEvents(caseEvents)"),"Projections must remain separate");
console.log("PASS selected case Appeal: one force-refreshed server snapshot, separate request and Late Appeal projections");

 
// Exercise the real appeal store with an isolated, read-only Firestore fixture.
const fixture={rows:[{id:"original-pending",event_type:"appeal_request_submitted",case_id:"AA990001",target_agent:"Fixture Agent",details:{requestId:"req1"}}],sourceUnavailable:false,readUnavailable:false,fromCache:false,reads:0,writes:0};
globalThis.__appealRecoveryFixture=fixture;
const session=new Map();
globalThis.window={sessionStorage:{getItem:key=>session.get(key)??null,setItem:(key,value)=>session.set(key,value),removeItem:key=>session.delete(key)}};
const stubs={
 "firebase/firestore": `
  export const collection=(_db,name)=>({name}),doc=(_db,name,id)=>({name,id}),query=(...args)=>args,limit=n=>n,orderBy=(...args)=>args,where=(...args)=>args;
  export const setDoc=()=>{globalThis.__appealRecoveryFixture.writes++;throw Error("Unexpected write")};
  export const runTransaction=setDoc;
  export async function getDocs(){const f=globalThis.__appealRecoveryFixture;f.reads++;if(f.readUnavailable)throw Error("Appeal unavailable");return {metadata:{fromCache:f.fromCache},docs:f.rows.map(row=>({id:row.id,data:()=>structuredClone(row)}))}}
  export const getDocsFromServer=getDocs;
 `,
 "./firebaseClient":"export const firebaseDb={};",
 "./dashboardRevision":"export const fetchDashboardRevision=async()=>null;",
 "./firestoreReadPolicy":"export const assertFirestoreReadAllowed=()=>{},isFirestoreQuotaError=()=>false,noteFirestoreReadError=()=>{},invalidateFirestoreReads=()=>{},recordFirestoreSnapshotDocs=()=>{};",
 "./lib/agentIdentity":"export const canonicalizeAgentName=value=>String(value||''),canonicalAgentIdentityKey=canonicalizeAgentName;",
 "./appealCaseAvailability":"export async function checkAppealSourceCases(events){if(globalThis.__appealRecoveryFixture.sourceUnavailable)throw Error('Source unavailable');return events.map(event=>({...event,source_case_unavailable:false}))}",
 "./evaluationStore":"export const fetchStoredEvaluationsForCases=async()=>[];",
 "./monthlyResultLockStore":"export const monthlyResultScope=()=>{},prepareMonthlyResultReferences=()=>{},readMonthlyResultReferences=()=>{},touchMonthlyResults=()=>{};export class MonthlyResultLockCheckError extends Error{};"
};
const bundled=await build({stdin:{contents:"export {fetchAppealReviewDisplay,fetchAppealEvents,clearAppealEventReadCache} from './src/appealStore';",resolveDir:fileURLToPath(new URL("../",import.meta.url)),loader:"ts"},bundle:true,write:false,platform:"node",format:"esm",plugins:[{name:"appeal-recovery-fixture",setup(b){b.onResolve({filter:/./},args=>Object.hasOwn(stubs,args.path)?{path:args.path,namespace:"fixture"}:undefined);b.onLoad({filter:/./,namespace:"fixture"},args=>({contents:stubs[args.path],loader:"js"}));}}]});
const store=await import("data:text/javascript;base64,"+Buffer.from(bundled.outputFiles[0].text).toString("base64"));
const kinds=["appeal_request_submitted"],reviewer={username:"fixture-qa",role:"Quality Assurance"};
fixture.sourceUnavailable=true;
const original=await store.fetchAppealReviewDisplay(kinds,reviewer,true);
assert.equal(original.verified,false);
assert.equal(original.events[0].case_id,"AA990001","Source validation failure must not discard successful appeal reads");
await assert.rejects(store.fetchAppealEvents(kinds,{limit:2000,forceRefresh:true}),/Source unavailable/,"Strict workflow reads must still reject");
fixture.sourceUnavailable=false;
const confirmed=await store.fetchAppealReviewDisplay(kinds,reviewer,true);
assert.equal(confirmed.verified,true);
fixture.readUnavailable=true;
const saved=await store.fetchAppealReviewDisplay(kinds,reviewer,true);
assert.equal(saved.verified,false);
assert.deepEqual(saved.events,confirmed.events,"Last verified same-account history survives");
assert.equal((await store.fetchAppealReviewDisplay(kinds,{...reviewer,username:"another-qa"},true)).events,null,"Never reuse another account snapshot");
await assert.rejects(store.fetchAppealReviewDisplay(kinds,{...reviewer,role:"Senior"},true),/QA review access required/);
fixture.readUnavailable=false;fixture.fromCache=true;fixture.rows=[];
const sdkCache=await store.fetchAppealReviewDisplay(kinds,reviewer,true);
assert.equal(sdkCache.verified,false);assert.equal(sdkCache.events[0].case_id,"AA990001");
store.clearAppealEventReadCache();fixture.readUnavailable=true;
assert.equal((await store.fetchAppealReviewDisplay(kinds,reviewer,true)).events,null,"Logout/cache invalidation removes saved history");
assert.equal(fixture.writes,0,"Display recovery never writes an appeal");
delete globalThis.window;delete globalThis.__appealRecoveryFixture;
console.log("PASS pending appeal display fallback, stale state, strict workflow checks and account isolation");
