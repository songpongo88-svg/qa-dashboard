import { audioCaseMetadata, audioFilename, recordingKind } from "../src/audioRecordingNames.js";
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
  const meta=audioCaseMetadata(row,selection.caseId);
  const {month,agent,caseId,intent}=meta;
  const requested=new Set(selection.callIds), counts={}, seen=new Set(), files=[];
  for(let i=0;i<callLogs.length;i++){
    const call=callLogs[i] || {};
    const id=s(call.id)||"call-"+(i+1);
    const raw=s(call.recordingUrl || call.recording_url);
    if(!raw)continue;
    const kind=recordingKind(call);
    counts[kind]=(counts[kind]||0)+1;
    if(!requested.has(id))continue;
    requested.delete(id);
    const source=sourceUrl(raw);
    if(!source)abort("Unsupported original audio source in "+caseId,422);
    if(seen.has(source.key))continue;
    seen.add(source.key);
    const filename=audioFilename(meta,call,counts[kind]);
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
