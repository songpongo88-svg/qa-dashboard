import { decodeDocument } from "./qaAudioDownload.js";

const fail = (message, status = 409) => { throw Object.assign(new Error(message), {status}); };
const norm = v => String(v ?? "").trim().replace(/\s+/g," ").toLowerCase();
const strings = v => Array.isArray(v) ? [...new Set(v.filter(x=>typeof x==="string" && x.trim()).map(x=>x.trim()))] : [];
const values = tags => ({arrayValue:{values:tags.map(stringValue=>({stringValue}))}});
export function lockedTagSnapshot(document, catalog, caseId) {
  const row = decodeDocument(document);
  if (!document?.updateTime || !row || row.deleted_at || row.deletedAt || row.is_test_case ||
      row.evaluation_type === "no_case_month" || row.case_id !== caseId || !Array.isArray(row.topics) || !row.topics.length)
    fail("Case unavailable or changed");
  const seen = new Set();
  const topics = row.topics.map(t => {
    const code = String(t.code || "").trim(), score=t.score, max=t.max;
    if (!code || seen.has(code) || typeof score!=="number" || typeof max!=="number" || !Number.isFinite(score) || !Number.isFinite(max) || score<0 || max<=0 || score>max)
      fail("Original topic scores cannot be verified");
    seen.add(code);
    const tags=strings(t.issueTags || t.issue_tags);
    const options=strings(catalog.filter(x=>x?.active!==false && String(x?.topicCode||"")===code).map(x=>x.name));
    return {code,title:String(t.title||code),score,max,comment:String(t.comment||""),tags,options};
  });
  return {revision:document.updateTime,caseId,topics};
}

export function buildLockedTagWrite(document,catalog,caseId,expectedRevision,changes,reason) {
  const snapshot=lockedTagSnapshot(document,catalog,caseId);
  if (snapshot.revision!==expectedRevision) fail("Case changed; reopen before saving");
  if (typeof reason!=="string" || !reason.trim() || reason.length>500) fail("Correction reason is required",400);
  if (!Array.isArray(changes) || !changes.length || changes.length>snapshot.topics.length) fail("Invalid Tag changes",400);
  const selected=new Map();
  for(const item of changes){
    const topic=snapshot.topics.find(t=>t.code===item?.code);
    if (!topic || topic.score>=topic.max || selected.has(topic.code) || !Array.isArray(item.tags) || !item.tags.length || item.tags.length>50 ||
        item.tags.some(x=>typeof x!=="string" || !x.trim() || x.length>500)) fail("Invalid deducted-topic Tags",400);
    const allowed=new Map([...topic.tags,...topic.options].map(x=>[norm(x),x]));
    const tags=item.tags.map(x=>allowed.get(norm(x)));
    if (tags.some(x=>!x) || new Set(tags.map(norm)).size!==tags.length) fail("Choose unique Tags from the existing catalog",400);
    selected.set(topic.code,tags);
  }
  const missing=snapshot.topics.some(t=>t.score<t.max && !(selected.get(t.code)||t.tags).length);
  if(missing) fail("Every deducted topic must have at least one QA Tag",400);
  const auditChanges=snapshot.topics.filter(t=>selected.has(t.code) && JSON.stringify(t.tags)!==JSON.stringify(selected.get(t.code)))
    .map(t=>({code:t.code,score:t.score,max:t.max,before:t.tags,after:selected.get(t.code)}));
  if(!auditChanges.length) fail("No Tag changes",400);
  const fields=document.fields;
  const previous=fields.topics?.arrayValue?.values;
  if (!Array.isArray(previous) || previous.length!==snapshot.topics.length) fail("Original topics unavailable");
  // Copy the raw typed Firestore values, including unknown legacy fields. Only
  // the issue-tag fields and matching preview columns are replaced.
  const topics=previous.map((entry,i)=>{
    const code=snapshot.topics[i].code;
    if(!selected.has(code))return entry;
    const t=entry.mapValue?.fields;
    if(!t)fail("Original topic unavailable");
    const value=values(selected.get(code));
    return {...entry,mapValue:{...entry.mapValue,fields:{...t,issueTags:value,...(t.issue_tags?{issue_tags:value}:{})}}};
  });
  const rawPreview=fields.raw_data_preview?.mapValue?.fields || {};
  const preview={...rawPreview};
  for(const [code,tags] of selected) preview[code+" Tags"]={stringValue:tags.join(" | ")};
  return {fields:{topics:{arrayValue:{values:topics}},raw_data_preview:{mapValue:{fields:preview}}},
    changes:auditChanges,reason:reason.trim(),
    topics:snapshot.topics.map(t=>({...t,tags:selected.get(t.code)||t.tags}))};
}
