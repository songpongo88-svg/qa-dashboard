import assert from "node:assert/strict";
import {build} from "esbuild";
import {mkdtemp,rm} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const temp=await mkdtemp(resolve(".qa-reward-audit-test-"));
try{
 const outfile=resolve(temp,"audit.mjs");
 await build({entryPoints:["src/lib/qaPerformanceRewardAudit.ts"],bundle:true,platform:"node",format:"esm",outfile});
 const {buildRewardAudit}=await import(pathToFileURL(outfile).href);
 const now=new Date("2026-12-15T04:00:00Z"),month="2026-11";
 const a={username:"agent1",displayName:"Agent One",role:"Agent",status:"Active"};
 const cases=Array.from({length:10},(_,i)=>({caseId:"AA"+(1000+i),agent:a.displayName,monthKey:month,finalScore:95,targetUsername:"agent1"}));
 const locks=[{agentName:a.displayName,monthKey:month,lockedAt:"2026-12-14T00:00:00Z",revision:"revision-1"}];
 const row=(ac=[a],cs=cases,ls=locks)=>buildRewardAudit(ac,cs,ls,[month],now)[0];
 assert.equal(row().status,"Scheduled");
 assert.equal(row().amount,1000);
 assert.equal(row().caseCount,10);
 assert.equal(row([a],cases.slice(0,9)).status,"On Hold");
 assert.equal(row([a],cases,[]).status,"On Hold");
 assert.equal(row([{...a,status:"Suspended"}]).status,"Not Eligible");
 assert.equal(row([a,{...a,username:"agent2"}]).status,"Unavailable");
 assert.equal(row([a],[{...cases[0],targetUsername:"agent2"},...cases.slice(1)]).status,"Unavailable");
 assert.equal(row([a],[...cases,{...cases[0],caseId:"AA9999",isTestCase:true,finalScore:0}]).caseCount,10);
 assert.equal(row([a],[...cases,{...cases[0]}]).caseCount,10);
 assert.equal(row([a],cases.map(c=>({...c,appealScoreUnverified:true}))).status,"On Hold");
 assert.equal(row([a],cases.map(c=>({...c,finalScore:88}))).amount,700);
 console.log("PASS QA reward audit: identity, cases, finalization, suspension, appeal and grade");
}finally{await rm(temp,{recursive:true,force:true});}
