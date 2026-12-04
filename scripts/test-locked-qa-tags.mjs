import assert from "node:assert/strict";
import { buildLockedTagWrite, lockedTagSnapshot } from "../server/qaLockedTagCorrection.js";
const s=stringValue=>({stringValue}), n=x=>({integerValue:String(x)}), arr=values=>({arrayValue:{values}}), map=fields=>({mapValue:{fields}});
const doc={updateTime:"revision",fields:{case_id:s("AA1234"),final_score:n(86),topics:arr([map({code:s("4"),title:s("Communication"),max:n(25),score:n(24),comment:s("original"),other:n(99),issueTags:arr([])}),map({code:s("1"),max:n(30),score:n(30),comment:s("full")})]),raw_data_preview:map({"4 Tags":s("-"),"Final Score":n(86)})}};
const catalog=[{topicCode:"4",name:"Spelling",active:true},{topicCode:"1",name:"Wrong topic",active:true}];
assert.equal(lockedTagSnapshot(doc,catalog,"AA1234").topics[0].score,24);
const correction=buildLockedTagWrite(doc,catalog,"AA1234","revision",[{code:"4",tags:["Spelling"]}],"Missing Tag");
assert.deepEqual(Object.keys(correction.fields).sort(),["raw_data_preview","topics"]);
assert.deepEqual(correction.fields.topics.arrayValue.values[0].mapValue.fields.score,n(24));
assert.deepEqual(correction.fields.topics.arrayValue.values[0].mapValue.fields.comment,s("original"));
assert.deepEqual(correction.fields.topics.arrayValue.values[0].mapValue.fields.other,n(99));
assert.deepEqual(correction.fields.topics.arrayValue.values[1],doc.fields.topics.arrayValue.values[1]);
assert.deepEqual(correction.fields.raw_data_preview.mapValue.fields["Final Score"],n(86));
assert.deepEqual(correction.changes[0].after,["Spelling"]);
assert.deepEqual(doc.fields.topics.arrayValue.values[0].mapValue.fields.issueTags,arr([]));
for(const [revision,changes,reason] of [["stale",[{code:"4",tags:["Spelling"]}],"reason"],["revision",[{code:"1",tags:["Wrong topic"]}],"reason"],["revision",[{code:"4",tags:["Wrong topic"]}],"reason"],["revision",[{code:"4",tags:[]}],"reason"],["revision",[{code:"4",tags:["Spelling"]}],""],["revision",[{code:"4",tags:["Spelling","Spelling"]}],"reason"]])
 assert.throws(()=>buildLockedTagWrite(doc,catalog,"AA1234",revision,changes,reason));
console.log("Locked QA tag correction regression checks passed");
