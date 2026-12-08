// Evaluation history: existing committed evaluation document; never synthesise old edits.
const arr=v=>Array.isArray(v)?v:[];
const str=v=>String(v??"");
const timestamp=v=>{
  if(v?.toDate)return v.toDate().toISOString();
  const s=str(v).trim();
  const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if(m){let y=+m[3];if(y>=2400)y-=543;const iso=String(y).padStart(4,"0")+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0")+"T"+(m[4]||"00").padStart(2,"0")+":"+(m[5]||"00")+":"+(m[6]||"00")+"+07:00";return m[4]&&Number.isFinite(Date.parse(iso))?new Date(iso).toISOString():"";}
  // The older QA form stores Thai-local timestamps without an offset.
  const local=s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/);
  if(local){const value=local[1]+"T"+local[2]+"+07:00";return Number.isFinite(Date.parse(value))?new Date(value).toISOString():"";}
  if(!/^\d{4}-\d{2}-\d{2}T/.test(s)||!/(Z|[+-]\d\d:\d\d)$/i.test(s))return "";
  return Number.isFinite(Date.parse(s))?new Date(s).toISOString():"";
};
const compact=v=>{const s=typeof v==="object"&&v!==null?JSON.stringify(v):str(v);return s.length>600?s.slice(0,600)+"… [truncated]":s;};
const stable=v=>v===undefined||v===null?"":Array.isArray(v)?v.map(stable):typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const safeText=v=>str(v).replace(/<[^>]*>/g," ").replace(/https?:\/\/[^\s]+/g,"[link]").trim();
const change=(field,before,after)=>({field,before:compact(before),after:compact(after)});
const actorName=a=>str(a?.displayName||a?.username||"");
function event(id,kind,at,source,actor="",role="",changes=[],note=""){
  return {id,kind,at,source,actor,role,changes,note};
}
function firstText(...values){
  return values.map(v=>str(v).trim()).find(v=>v&&v!=="-"&&v!=="—")||"";
}
function firstTime(...values){return values.map(timestamp).find(Boolean)||"";}
function identityTime(row){
  for(const key of [row.id,row.evaluation_key,row.evaluationKey]){
    const match=str(key).match(/(?:^|[-_|])(\d{13})$/);
    if(match){const date=new Date(Number(match[1]));if(Number.isFinite(date.getTime())&&date.getUTCFullYear()>=2020&&date.getUTCFullYear()<2100)return date.toISOString();}
  }
  return "";
}
export function recordedEvaluation(row){
  const raw=row?.raw_data_preview||row?.rawDataPreview||{};
  const score=row?.final_score??row?.finalScore??raw["Final Score"];
  return { evaluator:firstText(row?.evaluator_name,row?.evaluatorName,raw["Evaluator Name"],row?.evaluator_username,row?.evaluatorUsername),score:score!==undefined&&score!==null&&str(score).trim()!==""&&Number.isFinite(Number(score))?String(Number(score)):"",grade:firstText(row?.grade,raw["Grade"]) };
}
export function historicalCaseEvents(row){
  if(!row)return [];
  const out=[],raw=row.raw_data_preview||row.rawDataPreview||{};
  const created=firstTime(row.created_at,row.createdAt,raw["Created At"],raw["Case Created At"]);
  const started=firstTime(row.evaluation_started_at,row.evaluationStartedAt,raw["Evaluation Started At"]);
  const original=firstTime(raw["Original Audit Timestamp"],row.original_audit_timestamp);
  const idTime=identityTime(row);
  const submit=firstTime(row.submitted_at,row.submittedAt,raw["Evaluation Submitted At"],row.audit_timestamp,row.auditTimestamp);
  const first=original||idTime||submit;
  const explicitUpdate=firstTime(raw["Last Updated"],row.last_updated_at,row.lastUpdatedAt);
  const audit=firstTime(row.audit_timestamp,row.auditTimestamp);
  const updated=firstTime(row.updated_at,row.updatedAt);
  const later=(at,base)=>at&&base&&Date.parse(at)-Date.parse(base)>5000;
  const verifiedEdit=explicitUpdate&&later(explicitUpdate,first)?explicitUpdate:later(audit,first)?audit:"";
  if(created)out.push(event("historical-created","Case Created",created,"Historical","","",[],"วันเวลาสร้างจากเอกสารต้นฉบับ"));
  else if(idTime)out.push(event("historical-prepared","Evaluation Record Prepared",idTime,"Historical","","",[],"เวลาอ้างอิงจากรหัสเอกสารที่ระบบสร้างก่อนยืนยัน Submit"));
  if(started&&(!first||started<=first))out.push(event("historical-started","Evaluation Started",started,"Historical","","",[],"Evaluation Started At"));
  if(submit){
    const note=first&&later(submit,first)?"วันเวลาส่งผลล่าสุดที่เอกสารเก็บไว้":"วันเวลาส่งผลที่เอกสารเก็บไว้";
    out.push(event("historical-submitted","Evaluation Submitted",submit,"Historical","","",[],note));
  }else if(original)out.push(event("historical-submitted","Evaluation Submitted",original,"Historical","","",[],"วันเวลา Original Audit Timestamp"));
  if(verifiedEdit)out.push(event("historical-updated","Evaluation Updated",verifiedEdit,"Historical","","",[],"เวลาแก้ไขตามข้อมูลเดิม"));
  else if(later(updated,submit||first))out.push(event("historical-record-updated","Record Last Updated",updated,"Historical","","",[],"updated_at · เป็นเวลาอัปเดตเอกสาร ไม่ยืนยันว่ามีการแก้ไขคะแนน"));
  const deleted=firstTime(row.deleted_at,row.deletedAt);
  if(deleted)out.push(event("historical-deleted","Case Deleted",deleted,"Historical","","",[],"deleted_at"));
  return out;
}
export function evaluationChanges(old,next){
  const out=[];
  const add=(field,a,b,redact=false)=>{if(!same(a,b))out.push(change(field,redact?safeText(a):a,redact?safeText(b):b));};
  for(const [key,label] of Object.entries({case_id:"Case ID",agent_name:"Agent",audit_date:"Case Date",inquiry:"Intent",case_description:"Case Description",waiting_time:"Waiting Time",service_time:"Service Time",critical_error:"Critical Error",final_score:"QA Score",grade:"Grade",qa_scheme:"Rubric Code",rubric_name:"Rubric",strengths:"Strengths",improvements:"Improvements"}))add(label,old[key],next[key],["inquiry","case_description","strengths","improvements"].includes(key));
  add("Process Reference",old.raw_data_preview?.["Process Reference"],next.raw_data_preview?.["Process Reference"],true);
  if(!same(old.case_url,next.case_url))out.push(change("Case Link",old.case_url?"มีลิงก์":"ไม่มีลิงก์",next.case_url?"เปลี่ยนลิงก์ / มีลิงก์":"ไม่มีลิงก์"));
  const before=new Map(arr(old.topics).map(t=>[str(t.code),t])), after=new Map(arr(next.topics).map(t=>[str(t.code),t]));
  for(const code of new Set([...before.keys(),...after.keys()])){
    const a=before.get(code)||{},b=after.get(code)||{};
    add("Topic "+code+" · Score",a.score,b.score);
    add("Topic "+code+" · Maximum",a.max,b.max);
    add("Topic "+code+" · Comment",a.comment,b.comment,true);
    add("Topic "+code+" · Tags",arr(a.issueTags).slice().sort(),arr(b.issueTags).slice().sort());
    add("Topic "+code+" · Deductions",arr(a.deductions),arr(b.deductions));
  }
  const evidenceA=arr(old.evidence_urls),evidenceB=arr(next.evidence_urls);
  if(!same(evidenceA,evidenceB))out.push(change("Evidence",evidenceA.length+" รายการ",evidenceB.length+" รายการ · เพิ่ม "+evidenceB.filter(x=>!evidenceA.includes(x)).length+" / นำออก "+evidenceA.filter(x=>!evidenceB.includes(x)).length));
  const callsA=new Map(arr(old.call_logs).map((c,i)=>[str(c.id||i),c])),callsB=new Map(arr(next.call_logs).map((c,i)=>[str(c.id||i),c]));
  for(const id of new Set([...callsA.keys(),...callsB.keys()])){
    const a=callsA.get(id),b=callsB.get(id), label="Call "+(b?.contactType||a?.contactType||"")+" ("+id+")";
    if(!a||!b){out.push(change(label,a?"มี Call":"ไม่มี Call",b?"เพิ่ม Call":"ลบ Call"));}
    const av=a?.recordingUrl||a?.recording_url||"",bv=b?.recordingUrl||b?.recording_url||"";
    if(av!==bv)out.push(change(label+" · Voice Recording",av?"มีไฟล์":"ไม่มีไฟล์",bv?(av?"เปลี่ยนไฟล์":"เพิ่มไฟล์"):"นำไฟล์ออก"));
    for(const k of ["direction","contactType","callDate","callTime","duration","note"])add(label+" · "+k,a?.[k],b?.[k],k==="note");
    if(!same(a?.phoneNumber,b?.phoneNumber))out.push(change(label+" · Phone Number",a?.phoneNumber?"มีข้อมูล":"ไม่มีข้อมูล",b?.phoneNumber?"เปลี่ยนข้อมูล / มีข้อมูล":"ไม่มีข้อมูล"));
  }
  return out;
}
export function historyWritePatch(old,next,actor,at,id,kind){
  if(!next.case_id||next.evaluation_type==="no_case_month")return {};
  const changes=old?evaluationChanges(old,next):[];
  const type=kind||(!old?"Case Created":old.deleted_at&&!next.deleted_at?"Case Restored":"Evaluation Updated");
  if(old&&type==="Evaluation Updated"&&!changes.length)return {};
  const existing=Array.isArray(old?.case_history_v1)?old.case_history_v1:historicalCaseEvents(old);
  const entry=event(id,type,at,"Live Record",actorName(actor),str(actor?.role),changes,type==="Case Created"?"บันทึกเคสครั้งแรก · QA Score: "+str(next.final_score):"บันทึกพร้อมธุรกรรมเคส");
  const all=[...existing,entry];
  // Bounded inline history avoids exceeding Firestore's document limit; never erase old records.
  if(new TextEncoder().encode(JSON.stringify(all)).length>120000)return {case_history_capacity_reached:true};
  return {case_history_v1:all,...(!old?{created_at:at}:{})};
}
export function readCaseEvents(row){
  // Stored events are immutable snapshots: do not attach the latest evaluator
  // to a historical action as if they were its original actor.
  if(!Array.isArray(row?.case_history_v1))return historicalCaseEvents(row);
  return row.case_history_v1.map(e=>e.source==="Historical"?{...e,note:({"historical-created":"วันเวลาสร้างจากเอกสารต้นฉบับ","historical-submitted":"วันเวลาจากข้อมูลประเมินเดิม","historical-updated":"เวลาแก้ไขตามข้อมูลเดิม","historical-deleted":"deleted_at"})[e.id]||e.note}:e);
}
export function appealCaseEvents(actions){
  const out=[];
  for(const a of arr(actions)){
    for(const [i,s] of arr(a.submissions).entries()){
      const at=timestamp(s.submittedAt);if(at)out.push(event("appeal-"+a.actionId+"-submit-"+i,"Appeal Submitted",at,"Historical",str(s.submittedBy),"",[],arr(s.topics).map(t=>"Topic "+t.code).join(", ")));
    }
    for(const [i,r] of arr(a.reviews).entries()){
      const at=timestamp(r.reviewedAt);if(!at)continue;
      const changes=[];
      for(const t of arr(r.topics)){
        if(t.revisedScore!==undefined&&t.revisedScore!==null&&str(t.revisedScore)!==""&&!same(t.originalScore??t.score,t.revisedScore))changes.push(change("Topic "+t.code+" · Score",t.originalScore??t.score,t.revisedScore));
        if(Array.isArray(t.revisedIssueTags)&&!same(t.retainedIssueTags??t.issueTags,t.revisedIssueTags))changes.push(change("Topic "+t.code+" · Tags",t.retainedIssueTags??t.issueTags??[],t.revisedIssueTags));
      }
      out.push(event("appeal-"+a.actionId+"-review-"+(r.reviewId||i),"Appeal Reviewed",at,"Historical",str(r.reviewedBy),"",changes,str(r.decision)+" · Final Score "+str(r.finalScore)));
    }
  }
  return out;
}

// Presentation only: never mutate or rewrite the immutable audit snapshots.
export function summarizeHistoryChange(c){
 const field=String(c.field||""), before=String(c.before??""), after=String(c.after??"");
 const updated=(label=field)=>({label,kind:"updated"});
 const result=(label=field)=>({label,kind:"values",before,after});
 if(/^(Intent|Customer Inquiry|Case Description|Investigation Findings|Strengths|Improvements|Assessment Reason|Process Note)$/i.test(field)||/ · (Comment|Assessment Reason|note|Deductions)$/i.test(field))return updated(field.replace(/ · Comment$/i," · Assessment Reason"));
 if(/ · Tags$/i.test(field)||/^Issue Tags$/i.test(field)){
  try {
   const a=JSON.parse(before),b=JSON.parse(after);
   if(![a,b].every(v=>Array.isArray(v)&&v.every(x=>typeof x==="string"&&x.length<=120&&!/[\r\n]/.test(x))))return updated();
   return {label:field,kind:"list",added:[...new Set(b)].filter(x=>!a.includes(x)),removed:[...new Set(a)].filter(x=>!b.includes(x))};
  }catch{return updated();}
 }
 if(field==="Evidence"||field==="Evidence Attachment"){
  const a=before.match(/^(\d+) รายการ$/),b=after.match(/^(\d+) รายการ · เพิ่ม (\d+) \/ นำออก (\d+)$/);
  return a&&b?{label:"Evidence Attachment",kind:"counts",before:a[1],after:b[1],addedCount:Number(b[2]),removedCount:Number(b[3])}:updated("Evidence Attachment");
 }
 if(field==="Process Reference"){
  // Old audit snapshots are plain text and may be truncated. Never invent a slide diff.
  if([before,after].some(x=>x.includes("[truncated]")))return updated();
  const parse=x=>{
   if(!x.trim()||x.trim()==="-"||x.trim()==="—")return [];
   const rows=x.trim().split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
   return rows.every(v=>/^Slide\s+\d+(?:\s*[—–:-]\s*[^\r\n]+)?$/i.test(v)&&v.length<=120)?rows:null;
  };
  const a=parse(before),b=parse(after);
  return a&&b?{label:field,kind:"list",added:[...new Set(b)].filter(x=>!a.includes(x)),removed:[...new Set(a)].filter(x=>!b.includes(x))}:updated();
 }
 if(/^(QA Score|Grade|Agent|Case ID|Case Date|Waiting Time|Service Time|Critical Error|Rubric Code|Rubric|Case Link)$/i.test(field)||/ · (Score|Maximum|Voice Recording|direction|contactType|callDate|callTime|duration|Phone Number)$/i.test(field)||/^Call .+ \([^)]+\)$/.test(field)){
  if([before,after].some(v=>v.length>120||/[\r\n]|\[truncated\]|https?:\/\//i.test(v)))return updated();
  const out=result();
  if(/^(QA Score)$| · Score$/i.test(field)&&before.trim()!==""&&after.trim()!==""&&Number.isFinite(Number(before))&&Number.isFinite(Number(after)))out.delta=Number(after)-Number(before);
  return out;
 }
 return updated();
}
