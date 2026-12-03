// QA-only original recording manifest. No client-supplied storage URL is accepted.
const s = v => String(v ?? "").trim();
export const qaAudioRole = v => ["quality assurance", "qa"].includes(s(v).toLowerCase().replace(/[-_]+/g," ").replace(/\s+/g," "));
const abort = (message, status=400) => { throw Object.assign(new Error(message),{status}); };
export function decodeFirestore(value) {
  if (!value || typeof value !== "object") return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue?.values || []).map(decodeFirestore);
  if ("mapValue" in value) return Object.fromEntries(Object.entries(value.mapValue?.fields || {}).map(([k,v])=>[k,decodeFirestore(v)]));
  return null;
}
export const decodeDocument = doc => decodeFirestore({mapValue:{fields:doc?.fields || {}}});
function part(value, fallback, max=64) {
  const clean = s(value).normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,"-").replace(/\s+/g,"-").replace(/^[.\s-]+|[.\s-]+$/g,"");
  let result="",bytes=0;
  for(const ch of Array.from(clean || fallback).slice(0,max)){
    const size=Buffer.byteLength(ch,"utf8");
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
function sourceUrl(raw) {
  const value=s(raw);
  if(value.startsWith("/api/google-drive-download?")){
    const u=new URL(value,"https://local.invalid");
    const id=u.searchParams.get("id");
    if(!/^[A-Za-z0-9_-]{1,200}$/.test(id||""))return null;
    // Original bytes, not a converted browser playback object.
    return {url:"/api/google-drive-download?id="+encodeURIComponent(id)+"&inline=1",key:"drive:"+id};
  }
  try {
    const u=new URL(value);
    if(u.protocol!=="https:" || u.username || u.password || u.port)return null;
    if(u.hostname==="firebasestorage.googleapis.com" && /^\/v0\/b\/[^/]+\/o\/[^/]+$/.test(u.pathname) && u.searchParams.get("alt")==="media")
      return {url:u.href,key:u.origin+u.pathname};
    if(u.hostname==="drive.google.com"){
      const id=u.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)(?:\/|$)/)?.[1] || u.searchParams.get("id");
      if(/^[A-Za-z0-9_-]{1,200}$/.test(id||""))return {url:"/api/google-drive-download?id="+encodeURIComponent(id)+"&inline=1",key:"drive:"+id};
    }
  } catch {}
  return null;
}
function extension(call) {
  const allowed=["mp3","wav","wave","m4a","aac","ogg","oga","opus","flac","webm","mp4","amr","aif","aiff","wma","caf","3gp"];
  const ext=s(call.recordingName || call.recording_name).match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  if(allowed.includes(ext)) return ext;
  const mime=s(call.recordingType || call.recording_type).toLowerCase().split(";")[0];
  return ({"audio/mpeg":"mp3","audio/wav":"wav","audio/x-wav":"wav","audio/mp4":"m4a","audio/aac":"aac","audio/ogg":"ogg","audio/opus":"opus","audio/flac":"flac","audio/webm":"webm","audio/amr":"amr","audio/aiff":"aiff","audio/3gpp":"3gp"})[mime] || "bin";
}
export function validateSelections(selections) {
  if(!Array.isArray(selections)||!selections.length||selections.length>50)abort("Select 1–50 cases per request");
  const seen=new Set();
  return selections.map(item=>{
    const evaluationId=s(item?.evaluationId),caseId=s(item?.caseId);
    if(!evaluationId||evaluationId.length>240||/[\\/#?\[\]\u0000-\u001f]/u.test(evaluationId)||!caseId||caseId.length>100||seen.has(evaluationId))abort("Invalid evaluation identity");
    seen.add(evaluationId);
    const callIds=item?.callIds;
    if(!Array.isArray(callIds)||!callIds.length||callIds.length>200||callIds.some(v=>typeof v!=="string"||!v.trim()||v.length>240)||new Set(callIds).size!==callIds.length)abort("Invalid recording selection");
    return {evaluationId,caseId,callIds};
  });
}
export function buildCaseAudioManifest(row, selection) {
  if(!row || row.deleted_at || row.deletedAt || s(row.case_id || row.caseId)!==selection.caseId)abort("Case changed or no longer available",409);
  const callLogs=Array.isArray(row.call_logs)?row.call_logs:Array.isArray(row.callLogs)?row.callLogs:[];
  const date=[row.audit_date || row.auditDate, row.raw_data_preview?.["Case Date"], row.raw_data_preview?.["Audit Date"]].map(datePart).find(v=>v!=="Unknown-Date") || "Unknown-Date";
  const agent=part(row.agent_name || row.target_display_name || row.agentName,"Unknown-Agent",48);
  const caseId=part(selection.caseId,"Unknown-Case",32);
  const intent=intentPart(row.inquiry);
  const month=date==="Unknown-Date"?part(row.evaluation_month_key,"Unknown-Month",16):date.slice(0,7);
  const requested=new Set(selection.callIds), counts={}, seen=new Set(), files=[];
  for(let i=0;i<callLogs.length;i++){
    const call=callLogs[i] || {};
    const id=s(call.id)||"call-"+(i+1);
    const raw=s(call.recordingUrl || call.recording_url);
    if(!raw)continue;
    const kind=["Customer","Merchant","Rider"].find(v=>v.toLowerCase()===s(call.contactType || call.contact_type).toLowerCase())||"Unknown";
    counts[kind]=(counts[kind]||0)+1;
    if(!requested.has(id))continue;
    requested.delete(id);
    const source=sourceUrl(raw);
    if(!source)abort("Unsupported original audio source in "+caseId,422);
    if(seen.has(source.key))continue;
    seen.add(source.key);
    const tail=[agent,kind,String(counts[kind]).padStart(2,"0")].join("_")+"."+extension(call);
    const prefix=caseId+"_"+date+"_";
    let fittedIntent="";
    for(const ch of intent){
      if(Buffer.byteLength(prefix+fittedIntent+ch+"_"+tail,"utf8")>240)break;
      fittedIntent+=ch;
    }
    const filename=prefix+(fittedIntent||"Intent")+"_"+tail;
    files.push({caseId,evaluationId:selection.evaluationId,callId:id,url:source.url,filename,folder:[month,agent,caseId+"_"+intent].join("/")});
  }
  if(requested.size||!files.length)abort("Recording list changed; refresh the case",409);
  return files;
}
export async function getQaAudioManifest({actor,selections,readEvaluation,writeLog}) {
  if(!actor?.audioDownload || !qaAudioRole(actor.role))abort("Quality Assurance role required",403);
  const validated=validateSelections(selections);
  const files=[];
  // Sequential document reads, no collection scan; one authorization per batch.
  for(const selection of validated){
    const row=await readEvaluation(selection.evaluationId);
    files.push(...buildCaseAudioManifest(row,selection));
  }
  if(files.length>500)abort("Too many recordings; choose a smaller view",413);
  await writeLog({event_type:"qa_audio_download_authorized",username:actor.username,role:actor.role,created_at:new Date().toISOString(),case_id:validated.length===1?validated[0].caseId:"",details:{caseIds:validated.map(v=>v.caseId),fileCount:files.length,status:"authorized"}});
  return {files};
}
