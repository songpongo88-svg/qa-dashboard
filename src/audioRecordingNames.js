// Shared original Download Audio naming rules; browser-safe and side-effect free.
const s = v => String(v ?? "").trim();
const utf8Length = value => new TextEncoder().encode(value).length;
function part(value, fallback, max=64) {
  const clean = s(value).normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,"-").replace(/\s+/g,"-").replace(/^[.\s-]+|[.\s-]+$/g,"");
  let result="",bytes=0;
  for(const ch of Array.from(clean || fallback).slice(0,max)){
    const size=utf8Length(ch);
    if(bytes+size>max*2)break;
    result+=ch;bytes+=size;
  }
  return result || fallback;
}
function datePart(value) {
  // Same calendar date for Excel serial dates, without timezone shifting.
  if(typeof value==="number" && Number.isFinite(value) && value>=30000 && value<80000) {
    const date=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);
    return date.toISOString().slice(0,10);
  }
  const raw=s(value); let y,m,d;
  let match=raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T ])/);
  if(match){[,y,m,d]=match;}else{
    match=raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$| )/);
    if(match){[,d,m,y]=match;}else return "Unknown-Date";
  }
  let year=Number(y);if(year>=2400)year-=543;
  const date=new Date(Date.UTC(year,Number(m)-1,Number(d)));
  if(date.getUTCFullYear()!==year || date.getUTCMonth()!==Number(m)-1 || date.getUTCDate()!==Number(d))return "Unknown-Date";
  return [year,String(m).padStart(2,"0"),String(d).padStart(2,"0")].join("-");
}
function intentPart(value) {
  const raw=s(value);
  const lines=raw.split(/[\r\n]+/).map(s).filter(Boolean);
  return part(lines.find(v=>/[\u0e00-\u0e7f]/.test(v)) || lines[0],"Unknown-Intent");
}
function extension(call) {
  const allowed=["mp3","wav","wave","m4a","aac","ogg","oga","opus","flac","webm","mp4","amr","aif","aiff","wma","caf","3gp"];
  const ext=s(call.recordingName || call.recording_name).match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  if(allowed.includes(ext)) return ext;
  const mime=s(call.recordingType || call.recording_type).toLowerCase().split(";")[0];
  return ({"audio/mpeg":"mp3","audio/wav":"wav","audio/x-wav":"wav","audio/mp4":"m4a","audio/aac":"aac","audio/ogg":"ogg","audio/opus":"opus","audio/flac":"flac","audio/webm":"webm","audio/amr":"amr","audio/aiff":"aiff","audio/3gpp":"3gp"})[mime] || "bin";
}

export function recordingKind(call) {
  return ["Customer","Merchant","Rider"].find(v=>v.toLowerCase()===s(call.contactType || call.contact_type).toLowerCase())||"Unknown";
}
export function audioCaseMetadata(row, rawCaseId) {
  const raw = row.raw_data_preview || row.rawDataPreview || {};
  const date=[row.audit_date || row.auditDate, raw["Case Date"], raw["Audit Date"]].map(datePart).find(v=>v!=="Unknown-Date") || "Unknown-Date";
  const agent=part(row.agent_name || row.target_display_name || row.agentName || row.targetDisplayName,"Unknown-Agent",48);
  const caseId=part(rawCaseId,"Unknown-Case",32);
  const intent=intentPart(row.inquiry);
  const month=date==="Unknown-Date"?part(row.evaluation_month_key || row.evaluationMonthKey,"Unknown-Month",16):date.slice(0,7);
  return {date,agent,caseId,intent,month};
}
export function audioFilename(meta, call, sequence) {
  const tail=[meta.agent,recordingKind(call),String(sequence).padStart(2,"0")].join("_")+"."+extension(call);
  const prefix=meta.caseId+"_"+meta.date+"_";
  let fittedIntent="";
  for(const ch of meta.intent){
    if(utf8Length(prefix+fittedIntent+ch+"_"+tail)>240)break;
    fittedIntent+=ch;
  }
  return prefix+(fittedIntent||"Intent")+"_"+tail;
}
export function namedRecordingCalls(row, calls) {
  const meta=audioCaseMetadata(row,row.caseId || row.case_id);
  const counts={};
  return calls.map(call=>{
    if(!s(call.recordingUrl || call.recording_url) && !call.recordingFile && !call.pendingRecording)return call;
    const kind=recordingKind(call);
    counts[kind]=(counts[kind]||0)+1;
    return {...call,recordingName:audioFilename(meta,call,counts[kind])};
  });
}
