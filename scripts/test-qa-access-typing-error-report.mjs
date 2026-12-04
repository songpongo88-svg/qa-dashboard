import assert from "node:assert/strict";
import {buildTypingErrorReport,typingReportDate,typingDifference,buildTypingErrorSummary} from "../src/qaAccessTypingErrorModel.mjs";
const base={id:"h1",username:"Alice",displayName:"Agent A",completedAt:"2026-12-02T18:30:00Z",word:"อนุญาต",caseIds:["AA1","AA2"],mistakeCount:3,result:"Pass",mistakeDetails:[{expected:"อนุญาต",typed:"อนุญาติ"},{expected:"อนุญาต",typed:"อนุญาติ"}]};
const auto={...base,id:"auto",completionMethod:"auto-pass",mistakeCount:100};
const legacy={...base,id:"old",caseIds:[],mistakeDetails:undefined,result:"Fail",mistakeCount:1};
const other={...base,id:"b",username:"Bob",displayName:"Agent B",mistakeCount:0,mistakeDetails:[]};
const roster=[{username:"alice",teamName:"Team A"},{username:"Bob",teamName:"Team B"}];
assert.equal(typingReportDate(base.completedAt),"2026-12-03");
const report=buildTypingErrorReport([base,auto,legacy,other],roster,{start:"2026-12-03",end:"2026-12-03",team:"Team A"});
assert.equal(report.users.length,1);assert.equal(report.attempts,2);assert.equal(report.errors,4);assert.equal(report.captured,2);assert.equal(report.missing,2);assert.equal(report.autoPassExcluded,1);assert.equal(report.unique,1);
assert.equal(report.users[0].rows[0].reference,"AA1, AA2");assert.equal(report.users[0].rows[0].count,2);assert.equal(report.users[0].rows[2].reference,"History: old");assert.equal(report.users[0].pairs[0].count,2);
assert.equal(buildTypingErrorReport([base],roster,{end:"2026-12-02"}).scopedCount,0);
assert.equal(buildTypingErrorReport([auto],roster).users.length,0);
assert.equal(typingDifference("please check now","please chek now")[0].expected,"check");
assert.equal(typingDifference("please check now","please chek now")[0].typed,"chek");
console.log("QA Access typing error model: PASS");

// One target per Agent, irrespective of typo spelling or repeated attempts.
const again={...base,id:"h2",completedAt:"2026-12-04T01:00:00Z",caseIds:["AA2","AA3"],mistakeCount:1,mistakeDetails:[{expected:"อนุญาต",typed:"อนุญา"}]};
const second={...base,id:"h3",word:"ลิงก์",mistakeCount:1,mistakeDetails:undefined,caseIds:[]};
const summary=buildTypingErrorSummary([base,again,legacy,second,auto,other],roster);
assert.equal(summary.users.length,1);
assert.equal(summary.users[0].targets.length,2);
assert.deepEqual(summary.users[0].targets[0],{target:"อนุญาต",dates:["2026-12-03","2026-12-04"],caseIds:["AA1","AA2","AA3"]});
assert.equal(summary.users[0].targets[1].target,"ลิงก์");
assert.equal(summary.users[0].targets[1].caseIds.length,0);
assert.equal(buildTypingErrorSummary([auto,other],roster).users.length,0);
console.log("Compact assigned-word summary: PASS");
