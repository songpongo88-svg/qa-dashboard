import assert from "node:assert/strict";
import { historicalCaseEvents, evaluationChanges, historyWritePatch, readCaseEvents, appealCaseEvents, recordedEvaluation, summarizeHistoryChange } from "../src/caseHistoryModel.js";
const old={case_id:"AA100001",id:"web-eval-AA100001-1794555000000",submitted_at:"2026-11-13T03:00:00Z",final_score:80,topics:[{code:"2",score:20,max:25,issueTags:["Accuracy"]}],call_logs:[{id:"c1",recordingUrl:"https://old.test/a.wav"}]};
const next={...old,final_score:85,topics:[{code:"2",score:25,max:25,issueTags:[]}],call_logs:[{id:"c1",recordingUrl:"https://new.test/b.wav"}]};
assert.ok(historicalCaseEvents(old).every(e=>e.source==="Historical"&&!e.changes.length));
assert.equal(historicalCaseEvents({case_id:"raw",audit_date:"2026-01-01"}).length,0);
assert.deepEqual(historyWritePatch(old,{...old,updated_at:"2026-12-07T04:00:00Z"},{},"2026-12-07T04:00:00Z","noop"),{});
const p=historyWritePatch(old,next,{username:"qa"},"2026-12-07T04:00:00Z","update");
assert.equal(p.case_history_v1.at(-1).actor,"qa");
assert.ok(p.case_history_v1.at(-1).changes.some(c=>c.field==="Topic 2 · Tags"));
assert.ok(p.case_history_v1.at(-1).changes.some(c=>c.field==="QA Score"&&c.before==="80"&&c.after==="85"));
assert.ok(!JSON.stringify(p).includes("https://"));
assert.equal(readCaseEvents({...next,...p}).filter(e=>e.source==="Live Record").length,1);
const del=historyWritePatch({...next,...p},{...next,deleted_at:"2026-12-07T05:00:00Z"},{},"2026-12-07T05:00:00Z","delete","Case Deleted");
assert.equal(del.case_history_v1.at(-1).kind,"Case Deleted");
assert.equal(del.case_history_v1.length,p.case_history_v1.length+1);
assert.equal(appealCaseEvents([{actionId:"a",submissions:[{submittedAt:"2026-12-01T03:00:00Z",submittedBy:"agent",topics:[{code:"2"}]}],reviews:[{reviewId:"r",reviewedAt:"2026-12-02T03:00:00Z",reviewedBy:"qa",finalScore:85,topics:[{code:"2",score:20,revisedScore:25}]}]}]).length,2);
console.log("PASS Case History: evidence-based legacy projection, no-op save, score/tag/audio changes, delete preservation and appeal events");

const legacy={id:"AA334087-1794384161000",case_id:"AA334087",evaluator_name:"QA Fixture",final_score:85,grade:"B",audit_timestamp:"11/11/2026 15:02:41",submitted_at:"2026-11-11T08:02:42Z",raw_data_preview:{"Evaluation Started At":"11/11/2026 14:50:00"}};
assert.deepEqual(recordedEvaluation(legacy),{evaluator:"QA Fixture",score:"85",grade:"B"});
assert.equal(recordedEvaluation({evaluator_name:"-",raw_data_preview:{"Evaluator Name":"Historical QA"}}).evaluator,"Historical QA");
assert.equal(recordedEvaluation({final_score:0}).score,"0");
assert.ok(historicalCaseEvents(legacy).some(e=>e.kind==="Evaluation Submitted"));
assert.ok(historicalCaseEvents(legacy).some(e=>e.kind==="Evaluation Record Prepared"));
assert.ok(historicalCaseEvents(legacy).every(e=>!e.actor));
assert.equal(historicalCaseEvents({...legacy,created_at:"2026-11-11T08:02:40Z"}).filter(e=>e.kind==="Case Created").length,1);
assert.equal(historicalCaseEvents({case_id:"AA1",submitted_at:"2026-11-11 15:02:41",updated_at:"2026-11-12 15:02:41"}).find(e=>e.kind==="Record Last Updated").at,"2026-11-12T08:02:41.000Z");
assert.equal(historicalCaseEvents({case_id:"AA1",submitted_at:"2026-11-11T08:02:41Z",updated_at:"2026-11-11T08:02:42Z"}).length,1);
console.log("PASS historical evaluator and score metadata, original timestamps and no false actor attribution");

// Presentation fixtures: preserve the original audit data, never render full text.
for (const [input,expected] of [[{"field":"Case Description","before":"long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long long ","after":"secret"},{"kind":"updated","label":"Case Description"}],[{"field":"Investigation Findings","before":"a","after":"b"},{"kind":"updated","label":"Investigation Findings"}],[{"field":"Topic 4 · Comment","before":"old","after":"new"},{"kind":"updated","label":"Topic 4 · Assessment Reason"}],[{"field":"QA Score","before":"99","after":"98"},{"kind":"values","delta":-1,"before":"99","after":"98"}],[{"field":"QA Score","before":"0","after":"85"},{"kind":"values","delta":85,"before":"0"}],[{"field":"Topic 2 · Tags","before":"[\"Accuracy\",\"Spelling\"]","after":"[\"Accuracy\",\"Process\"]"},{"kind":"list","added":["Process"],"removed":["Spelling"]}],[{"field":"Evidence","before":"3 รายการ","after":"4 รายการ · เพิ่ม 2 / นำออก 1"},{"kind":"counts","addedCount":2,"removedCount":1}],[{"field":"Process Reference","before":"Slide 1\nSlide 2","after":"Slide 2\nSlide 3"},{"kind":"list","added":["Slide 3"],"removed":["Slide 1"]}],[{"field":"Process Reference","before":"Slide 1… [truncated]","after":"Slide 2"},{"kind":"updated"}],[{"field":"Other text","before":"old","after":"new"},{"kind":"updated"}]]) {
 const got=summarizeHistoryChange(input);
 for(const [key,value] of Object.entries(expected)) assert.deepEqual(got[key],value);
 if(got.kind==='updated') assert.ok(!('before' in got)&&!('after' in got));
}
console.log('PASS compact Case History presentation');
