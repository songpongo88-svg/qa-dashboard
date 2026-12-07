// Evaluation history: existing committed evaluation document; never synthesise old edits.
const arr=v=>Array.isArray(v)?v:[];
const str=v=>String(v??"");
const timestamp=v=>{
  if(v?.toDate)return v.toDate().toISOString();
  const s=str(v).trim();
  const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if(m){let y=+m[3];if(y>=2400)y-=543;const iso=String(y).padStart(4,"0")+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0")+"T"+(m[4]||"00").padStart(2,"0")+":"+(m[5]||"00")+":"+(m[6]||"00")+"+07:00";return m[4]&&Number.isFinite(Date.parse(iso))?new Date(iso).toISOString():"";}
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
export function historicalCaseEvents(row){
  if(!row)return [];
  const out=[], raw=row.raw_data_preview||{};
  const created=timestamp(row.created_at), started=timestamp(raw["Evaluation Started At"]);
  const explicit=timestamp(raw["Original Audit Timestamp"]||raw["Evaluation Submitted At"]);
  const identity=str(row.id||row.evaluation_key).match(/(?:^|[-_|])(\d{13})$/);
  const first=explicit||(identity&&timestamp(new Date(+identity[1]).toISOString()))||timestamp(row.submitted_at);
  const latest=timestamp(raw["Last Updated"]);
  if(created)out.push(event("historical-created","Case Created",created,"Historical","","",[],"created_at · ไม่ทราบผู้สร้างจากข้อมูลย้อนหลัง"));
  if(started&&(!first||started<=first))out.push(event("historical-started","Evaluation Started",started,"Historical","","",[],"Evaluation Started At"));
  if(first)out.push(event("historical-submitted","Evaluation Submitted",first,"Historical","","",[],"วันเวลาจากข้อมูลเดิม · ไม่ยืนยันคะแนนหรือผู้ส่งครั้งแรก"));
  if(latest&&(!first||latest>first))out.push(event("historical-updated","Evaluation Updated",latest,"Historical","","",[],"Last Updated · ไม่มีข้อมูล Before / After"));
  const deleted=timestamp(row.deleted_at);
  if(deleted)out.push(event("historical-deleted","Case Deleted",deleted,"Historical","","",[],"deleted_at · ไม่ทราบผู้ดำเนินการ"));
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
  return Array.isArray(row?.case_history_v1)?row.case_history_v1:historicalCaseEvents(row);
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
