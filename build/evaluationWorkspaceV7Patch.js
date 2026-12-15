export function evaluationWorkspaceV7Patch(){
 const replace=(s,a,b)=>{if(!s.includes(a))throw Error("Evaluation V7: missing "+a.slice(0,100));return s.replace(a,b)};
 return {name:"evaluation-workspace-v7",enforce:"pre",transform(code,id){
 if(id.split("?")[0].replaceAll("\\","/").endsWith("/src/App.tsx"))return {code:editCompletionAppV7(code),map:null};
 if(id.split("?")[0].replaceAll("\\","/").endsWith("/src/monthlyResultLockStore.ts")){
   // Record the original quota error before the monthly lock store wraps it.
   let next=replace(code,'import { firebaseDb } from "./firebaseClient";','import { firebaseDb } from "./firebaseClient";\nimport { noteFirestoreReadError } from "./firestoreReadPolicy";');
   next=replace(next,'async function readMonth(monthKey: string) {','async function readMonth(monthKey: string) {');
   next=replace(next,'return getDocsFromServer(query(collection(firebaseDb, SIGNATURE_DOCUMENT_COLLECTION),\n    where(documentId(), ">=", `${monthKey}::`), where(documentId(), "<", `${monthKey}::\\uf8ff`)));','try { return await getDocsFromServer(query(collection(firebaseDb, SIGNATURE_DOCUMENT_COLLECTION),\n    where(documentId(), ">=", `${monthKey}::`), where(documentId(), "<", `${monthKey}::\\uf8ff`))); } catch (error) { noteFirestoreReadError(error); throw error; }');
   return {code:next,map:null};
 }
 if(!id.split("?")[0].replaceAll("\\","/").endsWith("/src/CreateEvaluationMockup.tsx"))return null;
 let s=code;
 s=replace(s,'  const topics = activeRubric.topics;','  const topics = activeRubric.topics;\n  const workspaceGroupsV7 = RUBRIC_GROUP_LABELS.filter(group => topics.some(topic => topic.group === group.key));\n  const activeGroupV7 = workspaceGroupsV7.find(group => expandedGroups[group.key])?.key || workspaceGroupsV7[0]?.key;\n  const activeGroupIndexV7 = workspaceGroupsV7.findIndex(group => group.key === activeGroupV7);\n  const goToGroupV7 = (index: number) => { const next = workspaceGroupsV7[index]; if (next) setExpandedGroups(Object.fromEntries(RUBRIC_GROUP_LABELS.map(group => [group.key, group.key === next.key]))); };');
 s=replace(s,'className="qa-evaluation-form"','className="qa-evaluation-form qa-evaluation-v7"');
 // Preserve existing Case Information fields and move the actual rubric block.
 let a=s.indexOf('title="Case Information"'),b=s.indexOf('title="Evidence Attachment"',a);if(a<0||b<0)throw Error("Evaluation V7 missing case section");
 let p=s.slice(a,b);
 const rubricStart=p.indexOf('                <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-sky-50 px-4 py-3">');
 const rubricEnd=p.indexOf('                {!noCaseForMonth ? (',rubricStart);
 if(rubricStart<0||rubricEnd<0)throw Error("Evaluation V7 missing Rubric Selected block");
 let block=p.slice(rubricStart,rubricEnd).replace('className="rounded-2xl border','className="qev7-rubric-selected rounded-2xl border');
 p=p.slice(0,rubricStart)+p.slice(rubricEnd);
 p=replace(p,'              <div className="space-y-4">','              <div className="space-y-4">\n'+block);
 p=replace(p,'                </>\n              }\n            >',`                  {!noCaseForMonth ? <label className="qev7-critical" title="Critical Error: คะแนนรวมเป็น 0 และ Grade G"><input type="checkbox" aria-label="Critical Error" checked={criticalError} onChange={(event) => setCriticalError(event.target.checked)} /> <span>Critical Error</span></label> : null}
                </>
              }
            >`);
 // Native tooltips remain usable when the containing panel scrolls.
 p=replace(p,'aria-label="No Case"','aria-label="No Case" title="บันทึกผลเดือนที่ไม่มีเคส คะแนน 0 จำนวนเคส 0"');
 p=replace(p,'aria-label="Test Case"','aria-label="Test Case" title="เคสทดลอง ไม่รวมคะแนนและจำนวนเคสจริง"');
 s=s.slice(0,a)+p+s.slice(b);
 a=s.indexOf('title="Evaluation Rubric"');b=s.indexOf('Preview RawData Row',a);if(a<0||b<0)throw Error("Evaluation V7 missing rubric or summary");
 p=s.slice(a,b);
 p=replace(p,'              <div className="space-y-5">\n                {RUBRIC_GROUP_LABELS.map((group, groupIndex) => {',`              <div className="qev7-topics" role="group" aria-label="Evaluation topics">
                {workspaceGroupsV7.map((group, index) => {
                  const groupTopics = topics.filter(topic => topic.group === group.key);
                  const scores = groupTopics.map(scoreOf);
                  const maximum = groupTopics.reduce((sum, topic) => sum + topic.max, 0);
                  const total = scores.reduce<number>((sum, score) => sum + Number(score || 0), 0);
                  const selectedCount = scores.filter(score => score !== null).length;
                  const missingTags = groupTopics.some(topic => requiresEvaluationIssueTag(scoreOf(topic), topic.max, topicState[topic.code]?.issueTags));
                  return <button type="button" key={group.key} className="qev7-topic-tile" aria-pressed={activeGroupV7===group.key} title={group.note} onClick={()=>goToGroupV7(index)}>
                    <span className="qev7-tile-title">{group.title}</span><strong>{selectedCount ? total : "—"}<small>/{maximum}</small></strong>
                    <span className="qev7-tile-status">{missingTags?"Tag required":selectedCount===groupTopics.length?"Scored":selectedCount?"In progress":"Not scored"}</span>
                  </button>;
                })}
              </div>
              <div className="qev7-topic-panels space-y-5">
                {RUBRIC_GROUP_LABELS.map((group, groupIndex) => {`);
 p=replace(p,'                  const open = expandedGroups[group.key];','                  const open = activeGroupV7 === group.key;\n                  if (!groupTopics.length) return null;');
 p=replace(p,'<div key={group.key} className="overflow-hidden rounded-[20px] border border-emerald-200 bg-white shadow-sm">','<div key={group.key} hidden={!open} className="qev7-topic-panel overflow-hidden rounded-[20px] border border-emerald-200 bg-white shadow-sm">');
 const headerStart=p.indexOf('                      <button type="button" onClick={() => setExpandedGroups');
 const headerEnd=p.indexOf('                      </button>',headerStart);
 if(headerStart<0||headerEnd<0)throw Error("Evaluation V7 missing topic header");
 p=p.slice(0,headerStart)+`                      <div className="qev7-topic-head"><div><strong>{group.title}</strong><span>{group.note}</span></div><span>{groupTopics.some(topic=>scoreOf(topic)!==null)?groupScore:"—"}/{groupMax}</span></div>`+p.slice(headerEnd+'                      </button>'.length);
 // Keep the editor mounted for all topics; switching only changes visibility.
 p=replace(p,'                      {open ? (\n                        <div className="bg-[#f8fbf8] p-4">','                      <div className="bg-[#f8fbf8] p-4">');
 p=replace(p,'                          </div>\n                        </div>\n                      ) : null}\n                    </div>\n                  );\n                })}\n              </div>','                          </div>\n                        </div>\n                    </div>\n                  );\n                })}\n              </div>\n              <div className="qev7-topic-navigation"><button type="button" title="ย้อนกลับไปหัวข้อก่อนหน้า" disabled={activeGroupIndexV7<=0} onClick={()=>goToGroupV7(activeGroupIndexV7-1)}>← Previous</button><span>Topic {activeGroupIndexV7+1} / {workspaceGroupsV7.length}</span><button type="button" title="ไปหัวข้อถัดไป" disabled={activeGroupIndexV7>=workspaceGroupsV7.length-1} onClick={()=>goToGroupV7(activeGroupIndexV7+1)}>Next →</button></div>');
 p=replace(p,'<div className={`qa-evaluation-tags mt-4 border-t pt-4 ${issueTagMissing ? "border-rose-300" : "border-slate-100"}`}>','<div hidden={!issueTagRequired} className={`qa-evaluation-tags mt-4 border-t pt-4 ${issueTagMissing ? "border-rose-300" : "border-slate-100"}`}>');
 const critical=/\s*\{!noCaseForMonth \? \(\s*<label className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">[\s\S]*?<\/label>\s*\) : null\}/;
 if(!critical.test(p))throw Error("Evaluation V7 missing original Critical Error");
 p=p.replace(critical,"");
 const bottomSave=/<button\s+type="button"\s+onClick=\{saveDraft\}\s+disabled=\{draftQueueLoading \|\| inlineImageUploads > 0\}[\s\S]*?<\/button>/;
 if(!bottomSave.test(p))throw Error("Evaluation V7 missing lower Save Draft");
 p=p.replace(bottomSave,"");
 s=s.slice(0,a)+p+s.slice(b);
 // The prebuild action bar owns the only Save Draft; retain upload guard.
 s=replace(s,'onClick={saveDraft} disabled={draftQueueLoading}','onClick={saveDraft} disabled={draftQueueLoading || inlineImageUploads > 0}');
 // Styling is scoped; all real data and event handlers remain in place.
 s=replace(s,'<div className="bg-gradient-to-br from-emerald-800 via-emerald-700 to-sky-700 px-6 py-6 text-white">','<div className="qev7-live-score bg-gradient-to-br from-emerald-800 via-emerald-700 to-sky-700 px-6 py-6 text-white">');

 // V7 visual parity: style only, leave handlers and data controls intact.
 s=replace(s,'<div className="min-h-screen bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 text-slate-950"','<div className="qev7-surface min-h-screen bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 text-slate-950"');
 s=replace(s,'<div className="mx-auto max-w-[1760px] space-y-6 px-4 py-6 sm:px-5 lg:px-6 2xl:px-8">','<div className="qev7-workspace mx-auto max-w-[1760px] space-y-6 px-4 py-6 sm:px-5 lg:px-6 2xl:px-8">');
 s=replace(s,'<section className="overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-[0_18px_45px_rgba(15,23,42,0.08)]">','<section className="qev7-card overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-[0_18px_45px_rgba(15,23,42,0.08)]">');
 s=replace(s,'<div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-gradient-to-r from-emerald-800 via-emerald-700 to-sky-700 px-5 py-4 text-white">','<div className="qev7-card-header">');
 s=replace(s,'<div className="text-[10px] font-black uppercase tracking-[0.24em] text-emerald-100">{label}</div>\n          {title ? <div className="mt-1 truncate text-lg font-black">{title}</div> : null}','<div className="qev7-card-title"><span className="qev7-section-no">{label.replace(/^Section\\s+/i,"")}</span>{title ? <span>{title}</span> : null}</div>');
 s=replace(s,'{actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}','{actions ? <div className="qev7-card-actions flex items-center gap-2">{actions}</div> : null}');
 // The rubric intro is already represented by the section heading and topic navigation.
 s=replace(s,'<div className="mb-5 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-sky-50 px-5 py-4">','<div className="qev7-rubric-intro mb-5 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-sky-50 px-5 py-4" hidden>');
 // No Case/Test Case: retain buttons, switch decorative SVG icons to the approved text labels.
 let ca=s.indexOf('title="Case Information"'),cb=s.indexOf('title="Evidence Attachment"',ca);let cs=s.slice(ca,cb);
 for(const label of ["No Case","Test Case"]){const i=cs.indexOf('aria-label="'+label+'"');const j=cs.indexOf('<svg ',i),k=cs.indexOf('</svg>',j);if(i<0||j<0||k<0)throw Error("V7 mode button "+label);cs=cs.slice(0,j)+label+cs.slice(k+6);}
 s=s.slice(0,ca)+cs+s.slice(cb);
 s=replace(s,'<div className="mt-4 flex items-center justify-between rounded-xl border border-white/20 bg-white/10 px-4 py-3">','<div className="qev7-grade">');
 // Compact the original prebuild action bar; keep every action and existing guards.
 s=replace(s,'<div className="overflow-hidden rounded-[24px] border border-emerald-200 bg-white shadow-[0_14px_38px_rgba(15,23,42,0.07)]">','<div className="qev7-top overflow-hidden rounded-[24px] border border-emerald-200 bg-white shadow-[0_14px_38px_rgba(15,23,42,0.07)]">');
 s=replace(s,'<div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50/80 px-5 py-3 lg:flex-row lg:items-center lg:justify-between">','<div className="qev7-actions flex flex-wrap items-center gap-2">');
 s=s.replace(/<div\b[^>]*>\s*Workspace Actions\s*<\/div>/,'');
 // The toolbar keeps the actual selection/formatting logic, including the active editor.
 if (!s.includes('className="qa-evaluation-toolbar')) throw Error("Evaluation V7 missing toolbar");
 s=s.replace('className="qa-evaluation-toolbar','className="qa-evaluation-toolbar qev7-toolbar');

 s=exactV7Shell(s);
 s=removeDuplicateTagWarnings(s);
 s=finalTopicSubmitV7(s);
 s=quotaDraftActionV7(s);
 s=editCompletionFormV7(s);
 s=lockConfirmationV7(s);
 s=tagNavigationGuardV7(s);
 s=replace(s,"className=\"fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 px-4 py-8 backdrop-blur-sm\"","className=\"qev7-submit-preview fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 px-4 py-8 backdrop-blur-sm\"");
 return {code:s,map:null};
 }};
}

function exactV7Shell(s){
 const rep=(a,b)=>{if(!s.includes(a))throw Error("V7 shell missing "+a.slice(0,90));s=s.replace(a,b)};
 rep('  const [stickyNoteOpen, setStickyNoteOpen] = useState(false);','  const [stickyNoteOpen, setStickyNoteOpen] = useState(false);\n  const [qev7LockOpen,setQev7LockOpen] = useState(false);');
 const hero=/<PageHero\s+eyebrow="QA Work"\s+title="New Evaluation"[\s\S]*?\/>/;
 if(!hero.test(s))throw Error("V7 original hero missing");s=s.replace(hero,"");
 const ws=s.indexOf('<div className="qev7-workspace '),top=s.indexOf('<div className="qev7-top ',ws),wsEnd=s.indexOf(">",ws)+1;
 if(ws<0||top<0)throw Error("V7 workspace boundary");
 const lock=s.slice(wsEnd,top).trim();
 if(!lock.includes("inspectEditLocks")||!lock.includes("releaseOwnEditLock"))throw Error("V7 lock controls missing");
 const dialog=lock.replace('{currentUser?.role === "Quality Assurance" ? (','{qev7LockOpen && currentUser?.role === "Quality Assurance" ? (').replace('<section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">','<div className="qev7-lock-overlay" onKeyDown={e=>{if(e.key==="Escape"&&!editLockBusy)setQev7LockOpen(false)}}><section role="dialog" aria-modal="true" aria-label="Edit Lock Recovery" className="qev7-lock-dialog rounded-2xl border border-slate-200 bg-white p-4 text-sm"><div className="qev7-lock-close"><button autoFocus type="button" disabled={editLockBusy} onClick={()=>setQev7LockOpen(false)} title="ปิดหน้าต่าง">Close</button></div>').replace('</section>','</section></div>');
 if(!dialog.includes("qev7-lock-dialog")||!dialog.includes("qev7LockOpen &&"))throw Error("V7 lock dialog failed");
 const actionsStart=s.indexOf('<div className="qev7-actions ',top),end=s.indexOf('{workspaceView === "drafts" ? (',actionsStart);
 if(actionsStart<0||end<0)throw Error("V7 actions boundary");
 let actions=s.slice(actionsStart,end);
 function take(handler){const pos=actions.indexOf(handler);if(pos<0)throw Error("V7 nav missing "+handler);const start=actions.lastIndexOf('<span title',pos),close=actions.indexOf('</button>',pos),finish=actions.indexOf('</span>',close)+7;if(start<0||close<0||finish<7)throw Error("V7 nav wrapper");const markup=actions.slice(start,finish);actions=actions.slice(0,start)+actions.slice(finish);return markup}
 const queue=take('onClick={openDraftQueue}'),history=take('setWorkspaceView("history")'),report=take('setWorkspaceView("report")');
 const nav=[queue,history,report].join("\n").replace(/<svg\b[\s\S]*?<\/svg>/g,"").replace(/>\s*History\s*<\/button>/,'>Evaluation History</button>');
 const header=`<header className="qev7-hero"><div><div className="qev7-brand"><span className="qev7-brand-mark">QA</span><span>Robinhood QA</span></div><div className="qev7-eyebrow">Robinhood QA · QA Work</div><h1>New Evaluation</h1><div className="qev7-small">QA Evaluation Form</div></div><div className="qev7-period"><div className="qev7-eyebrow">QA Rubric Active Period</div><strong>{activeRubric.code}</strong><div className="qev7-small">{rubricPeriod}</div></div></header>
 <nav className="qev7-nav" aria-label="Evaluation workspace">${nav}{!draftOnly && currentUser?.role==="Quality Assurance" ? <button type="button" className="qev7-lock-button" disabled={editLockBusy||submitInProgress} title="ตรวจสอบ Edit Lock ของบัญชีตนเอง" onClick={()=>{setQev7LockOpen(true);void inspectEditLocks()}}>Edit Lock Recovery</button>:null}</nav>
 ${dialog}
 <div className="qev7-top"><div className="qev7-top-main"><div><div className="qev7-title-row"><h2>{noCaseForMonth?"No Case · "+selectedMonthKey:caseId||"New QA Evaluation"}</h2><span className="qev7-status-chip">{evaluationStatusLabel(evaluationStatus,Boolean(activeSubmittedRecordId),Boolean(selectedAgentOption)&&!draftSavedAt)}</span></div><div className="qev7-small">Evaluator: {evaluatorName} · {formatDisplayTimestamp(draftSavedAt,"Not saved")} · {formatDisplayTimestamp(evaluationSubmittedAt,"Not submitted")}</div></div><div className="qev7-top-metrics"><span title="ความคืบหน้าของแบบประเมิน">Completion {completionPct}%</span><span title="คะแนนชั่วคราว">Draft Score {criticalError?0:finalScore}/{activeRubric.totalScore}</span></div></div>
 {activeSubmittedRecordId ? <div className="qev7-edit-notice">กำลังแก้ไขเคส {caseId||"—"} · Save Changes / Cancel Edit</div> : null}
 `;
 s=s.slice(0,wsEnd)+header+actions+s.slice(end);
 rep('<span className="qev7-tile-title">{group.title}</span>','<span className="qev7-tile-title"><span className="qev7-tile-no">{index+1}</span>{group.title.replace(/^\\d+\\.\\s*/,"")}</span>');
 rep('<div className="space-y-4 p-5">\n                <div>','<div className="qev7-score-details space-y-4 p-5">\n                <div>');
 const scoreAnchor='                {noCaseForMonth ? (\n                  <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-xs font-bold leading-5 text-violet-900">';
 rep(scoreAnchor,`                {!noCaseForMonth && <div className="qev7-breakdown">{workspaceGroupsV7.map(group=>{const items=topics.filter(topic=>topic.group===group.key);const selected=items.some(topic=>scoreOf(topic)!==null);const max=items.reduce((sum,topic)=>sum+topic.max,0);const total=items.reduce((sum,topic)=>sum+Number(scoreOf(topic)||0),0);return <div key={group.key}><span>{group.title}</span><strong>{selected?total:"—"}/{max}</strong></div>})}</div>}
${scoreAnchor}`);
 rep('className="qev7-topic-head"','className="qev7-topic-head" hidden');
 return s;
}

function removeDuplicateTagWarnings(s){
 const patterns=[
 /\{missingIssueTagTopics\.length\s*\?\s*<p\b[^>]*>กรุณาเลือก Tag อย่างน้อย 1 รายการใน Topic ที่คะแนนไม่เต็ม: \{missingIssueTagText\} · ยังสามารถบันทึก Draft ได้<\/p>\s*:\s*null\}/g,
 /\{issueTagMissing\s*\?\s*<p\b[^>]*>กรุณาเลือก Tag อย่างน้อย 1 รายการ เนื่องจาก Topic นี้ได้รับคะแนนไม่เต็ม<\/p>\s*:\s*null\}/g
 ];
 for(const pattern of patterns){const hits=s.match(pattern);if(!hits||hits.length!==1)throw Error("V7 duplicate tag warning anchor missing or ambiguous");s=s.replace(pattern,"");}
 return s;
}

function finalTopicSubmitV7(s){
 const rep=(a,b)=>{if(s.split(a).length!==2)throw Error("V7 final submit anchor missing or ambiguous: "+a.slice(0,120));s=s.replace(a,b)};
 rep('  const [submitInProgress, setSubmitInProgress] = useState(false);','  const [submitInProgress, setSubmitInProgress] = useState(false);\n  const submitPreparationRefV7 = useRef(false);\n  const [submitPreparingV7, setSubmitPreparingV7] = useState(false);');
 rep('  async function submitEvaluation() {','  async function submitEvaluation() {\n    if (submitPreparationRefV7.current || submitInProgress || submitPreview) return;\n    submitPreparationRefV7.current = true;\n    setSubmitPreparingV7(true);\n    try { await prepareEvaluationSubmitV7(); }\n    finally { submitPreparationRefV7.current = false; setSubmitPreparingV7(false); }\n  }\n\n  async function prepareEvaluationSubmitV7() {');
 // Extend the existing top-button guard, then use exactly the same guard below.
 const top=/onClick=\{submitEvaluation\}\s+disabled=\{([^}\n]+)\}/g;
 const found=[...s.matchAll(top)];
 if(found.length!==1)throw Error("V7 top submit guard missing or ambiguous");
 const originalGuard=found[0][1];
 if(!originalGuard.includes("missingScoreTopics.length")||!originalGuard.includes("missingIssueTagTopics.length")||!originalGuard.includes("monthlyResult.editable"))throw Error("V7 submission validation anchor changed");
 const guard="draftOnly || ("+originalGuard+") || submitPreparingV7 || submitInProgress || Boolean(submitPreview)";
 s=s.replace(top,()=>`onClick={submitEvaluation} disabled={${guard}}`);
 const next='<button type="button" title="ไปหัวข้อถัดไป" disabled={activeGroupIndexV7>=workspaceGroupsV7.length-1} onClick={()=>goToGroupV7(activeGroupIndexV7+1)}>Next →</button>';
 const finish=`{activeGroupIndexV7===workspaceGroupsV7.length-1 && workspaceGroupsV7.length>0 ? <button type="button" title={missingIssueTagTopics.length ? "กรุณาเลือก Tag ใน Topic: " + missingIssueTagText : missingScoreTopics.length ? "กรุณาเลือกคะแนนให้ครบทุก Topic" : activeSubmittedRecordId ? "บันทึกการแก้ไขลงในเคสเดิม" : "ตรวจสอบและส่งผลประเมิน"} onClick={submitEvaluation} disabled={${guard}}>{submitPreparingV7 || submitInProgress ? "Working…" : activeSubmittedRecordId ? "Save Changes" : "Submit Evaluation"}</button> : ${next}}`;
 rep(next,finish);
 return s;
}

function quotaDraftActionV7(s){
 const rep=(a,b)=>{if(s.split(a).length!==2)throw Error("V7 quota draft anchor missing or ambiguous: "+a.slice(0,120));s=s.replace(a,()=>b)};
 rep('import { readDraftQueue, writeDraftQueue } from "./lib/evaluation/draftPersistence";','import { readDraftQueue, writeDraftQueue } from "./lib/evaluation/draftPersistence";\nimport { hasFirestoreReadBackoff, isFirestoreQuotaError, noteFirestoreReadError } from "./firestoreReadPolicy";');
 rep('  const [submitPreparingV7, setSubmitPreparingV7] = useState(false);',`  const [submitPreparingV7, setSubmitPreparingV7] = useState(false);
  const [quotaDetectedV7, setQuotaDetectedV7] = useState(() => hasFirestoreReadBackoff());
  const quotaDraftOnlyV7 = draftOnly || quotaDetectedV7;
  useEffect(() => {
    // Observe the existing browser-wide quota signal; no extra server reads.
    let previous = hasFirestoreReadBackoff();
    const sync = () => {
      const next = hasFirestoreReadBackoff();
      setQuotaDetectedV7(next);
      if (previous && !next && !draftOnly) window.dispatchEvent(new Event("qa-monthly-result-refresh"));
      previous = next;
    };
    sync();
    const timer = window.setInterval(sync, 2000);
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, [draftOnly]);`);
 rep('    try { await prepareEvaluationSubmitV7(); }','    try {\n      if (draftOnly || hasFirestoreReadBackoff()) { await saveDraft(); }\n      else { await prepareEvaluationSubmitV7(); }\n    }');
 rep('      setDraftMessage(error instanceof Error ? error.message : "Could not validate duplicate Case ID before submit.");','      if (isFirestoreQuotaError(error) || hasFirestoreReadBackoff()) {\n        noteFirestoreReadError(error); setQuotaDetectedV7(true); await saveDraft(); return;\n      }\n      setDraftMessage(error instanceof Error ? error.message : "Could not validate duplicate Case ID before submit.");');
 rep('      const message = error instanceof Error ? error.message : "ยังไม่ได้บันทึกเคส กรุณาตรวจสอบไฟล์เสียง";','      if (isFirestoreQuotaError(error) || hasFirestoreReadBackoff()) {\n        noteFirestoreReadError(error); setQuotaDetectedV7(true); await saveDraft(); return;\n      }\n      const message = error instanceof Error ? error.message : "ยังไม่ได้บันทึกเคส กรุณาตรวจสอบไฟล์เสียง";');
 rep('    if (!submitPreview || submitInProgress) return;','    if (!submitPreview || submitInProgress) return;\n    if (hasFirestoreReadBackoff()) { setQuotaDetectedV7(true); setSubmitPreview(null); await saveDraft(); return; }');
 rep('      if (/quota[ -]?exceeded|resource[ -]?exhausted/i.test(message)) {','      if (isFirestoreQuotaError(error) || (error instanceof MonthlyResultLockCheckError && hasFirestoreReadBackoff())) {\n        noteFirestoreReadError(error); setQuotaDetectedV7(true);');
 rep('          setDraftSavedAt(savedAt);\n          const notice = `Firestore quota exceeded.','          setDraftSavedAt(savedAt);\n          setEvaluationStatus("Draft");\n          setSubmitPreview(null);\n          const notice = `Firestore quota exceeded.');
 // The original header retains its separate Save Draft action. Only its central
 // Submit action is disabled while quota is known to be exhausted.
 const buttons=[...s.matchAll(/onClick=\{submitEvaluation\}\s+disabled=\{([^}\n]+)\}/g)];
 if(buttons.length!==2)throw Error("V7 expected header and final topic submit buttons");
 const guard=buttons[0][1];
 if(guard!==buttons[1][1]||!guard.includes("monthlyResult.editable")||!guard.includes("missingIssueTagTopics.length"))throw Error("V7 central submission guard changed");
 const marker='onClick={submitEvaluation} disabled={'+guard+'}';
 const header=s.indexOf(marker),footer=s.lastIndexOf(marker);
 // Footer is after the header in the generated component.
 const draftGuard='draftQueueLoading || inlineImageUploads > 0 || submitPreparingV7 || submitInProgress || Boolean(submitPreview)';
 s=s.slice(0,footer)+s.slice(footer).replace(marker,'onClick={submitEvaluation} disabled={quotaDraftOnlyV7 ? ('+draftGuard+') : ('+guard+')}');
 s=s.slice(0,header)+s.slice(header).replace(marker,'onClick={submitEvaluation} disabled={quotaDraftOnlyV7 || ('+guard+')}');
 rep('title={missingIssueTagTopics.length ? "กรุณาเลือก Tag ใน Topic: " + missingIssueTagText : missingScoreTopics.length ? "กรุณาเลือกคะแนนให้ครบทุก Topic" : activeSubmittedRecordId ? "บันทึกการแก้ไขลงในเคสเดิม" : "ตรวจสอบและส่งผลประเมิน"}','title={quotaDraftOnlyV7 ? "บันทึก Draft ในเบราว์เซอร์ ยังไม่ส่งผลประเมินเข้าระบบกลาง" : missingIssueTagTopics.length ? "กรุณาเลือก Tag ใน Topic: " + missingIssueTagText : missingScoreTopics.length ? "กรุณาเลือกคะแนนให้ครบทุก Topic" : activeSubmittedRecordId ? "บันทึกการแก้ไขลงในเคสเดิม" : "ตรวจสอบและส่งผลประเมิน"}');
 rep('{submitPreparingV7 || submitInProgress ? "Working…" : activeSubmittedRecordId ? "Save Changes" : "Submit Evaluation"}','{submitPreparingV7 || submitInProgress ? "Working…" : quotaDraftOnlyV7 ? "Save Draft" : activeSubmittedRecordId ? "Save Changes" : "Submit Evaluation"}');
 return s;
}

function editCompletionAppV7(s){
 const rep=(a,b)=>{if(s.split(a).length!==2)throw Error("Edit completion App anchor missing/ambiguous: "+a);s=s.replace(a,b)};
 // Use the latest tab list even if a save finishes after the user switches tabs.
 rep('  const reorderWorkspaceTab = useCallback((',`  const closeCompletedEditTabRefV7 = useRef<(key: WorkspaceTabKey) => void>(() => {});
  useLayoutEffect(() => {
    closeCompletedEditTabRefV7.current = (key) => {
      if (String(key).startsWith("edit:") && openWorkspaceTabs.includes(key)) closeWorkspaceTab(key);
    };
  }, [closeWorkspaceTab, openWorkspaceTabs]);

  const reorderWorkspaceTab = useCallback((`);
 rep('            onSubmitEvaluation={handleEvaluationSubmitted}',`            onEditCompleted={String(activeWorkspaceTab).startsWith("edit:") ? () => closeCompletedEditTabRefV7.current(activeWorkspaceTab) : undefined}
            onSubmitEvaluation={handleEvaluationSubmitted}`);
 return s;
}
function editCompletionFormV7(s){
 const rep=(a,b)=>{if(s.split(a).length!==2)throw Error("Edit completion form anchor missing/ambiguous: "+a);s=s.replace(a,b)};
 rep('  onSubmitEvaluation,\n}: {','  onEditCompleted,\n  onSubmitEvaluation,\n}: {');
 rep('  onSubmitEvaluation?: (payload: EvaluationSubmitPayload) => void | Promise<void>;','  onEditCompleted?: () => void;\n  onSubmitEvaluation?: (payload: EvaluationSubmitPayload) => void | Promise<void>;');
 const cancel=/  async function cancelSubmittedEdit\(\) \{[\s\S]*?\n  \}\n/;
 const hit=s.match(cancel);if(!hit||!hit[0].includes("await cancelEvaluationEdit(")||!hit[0].includes("catch (error)")||!hit[0].includes("return;"))throw Error("Durable Cancel Edit guard missing");
 let cancelBody=hit[0];
 // Confirm on dedicated Edit tab, then preserve the existing durable release.
 if(!cancelBody.includes("window.confirm(")){
  cancelBody=cancelBody.replace('    const editingCaseId = caseId || "current case";','    const editingCaseId = caseId || "current case";\n    if (onEditCompleted && !window.confirm("ยกเลิกการแก้ไขเคส " + editingCaseId + " หรือไม่?\\n\\nข้อมูลที่ยังไม่ได้บันทึกจะถูกยกเลิก")) return;');
 }
 cancelBody=cancelBody.replace('  async function cancelSubmittedEdit() {','  async function cancelSubmittedEdit() {\n    if (submitInProgress || submitPreparingV7 || submitPreview) return;');
 if(cancelBody.includes("onCancelEdit?.();")){
  cancelBody=cancelBody.replace(/onCancelEdit\?\.\(\);/g,'onEditCompleted ? onEditCompleted() : onCancelEdit?.();');
 } else {
  cancelBody=cancelBody.replace(/\n  \}\n$/,'\n    if (onEditCompleted) onEditCompleted();\n  }\n');
 }
 s=s.replace(cancel,()=>cancelBody);
 const start=s.indexOf("  async function confirmSubmitEvaluation() {");const end=s.indexOf("\n  }\n",start)+5;
 if(start<0||end<5)throw Error("Confirm submit boundary missing");
 let p=s.slice(start,end);
 const tryAnchor='    try {\n      if (record.evaluationType === "no_case_month") {';
 if(p.split(tryAnchor).length!==2)throw Error("Save try anchor missing");
 p=p.replace(tryAnchor,'    let editCompletedV7 = false;\n'+tryAnchor);
 const successAnchor='      );\n    } catch (error) {\n      const message = error instanceof Error ? error.message : "Submit failed. Please try again.";';
 if(p.split(successAnchor).length!==2||!p.includes('new CustomEvent("qa-dashboard:data-refresh"'))throw Error("Save success anchor missing");
 p=p.replace(successAnchor,'      );\n      editCompletedV7 = Boolean(activeSubmittedRecordId && onEditCompleted);\n    } catch (error) {\n      const message = error instanceof Error ? error.message : "Submit failed. Please try again.";');
 const finish='    } finally {\n      setSubmitInProgress(false);\n    }\n  }';
 if(p.split(finish).length!==2)throw Error("Save finally anchor missing");
 p=p.replace(finish,'    } finally {\n      setSubmitInProgress(false);\n    }\n    if (editCompletedV7) onEditCompleted?.();\n  }');
 s=s.slice(0,start)+p+s.slice(end);
 return s;
}

function lockConfirmationV7(s){
 const rep=(a,b)=>{if(s.split(a).length!==2)throw Error("Lock confirmation anchor missing or ambiguous: "+a.slice(0,100));s=s.replace(a,b)};
 rep('  const [editLockBusy, setEditLockBusy] = useState(false);',`  const [editLockBusy, setEditLockBusy] = useState(false);
  const [pendingLockReleaseV7, setPendingLockReleaseV7] = useState<EvaluationActivity | null>(null);
  const lockConfirmationBusyRefV7 = useRef(false);`);
 const start=s.indexOf("  async function releaseOwnEditLock(row: EvaluationActivity) {"),end=s.indexOf("\n  }\n",start)+5;
 if(start<0||end<5)throw Error("Lock release function missing");
 let body=s.slice(start,end);
 const confirmLine=body.split("\n").filter(l=>l.includes("if (!window.confirm("));
 if(confirmLine.length!==1||!body.includes("await cancelEvaluationEdit(row.evaluationId, row.editToken, currentUser.username)")||!body.includes("row.evaluationId === activeSubmittedRecordId"))throw Error("Original lock release guards changed");
 body=body.replace(confirmLine[0]+"\n","");
 const helper=`
  async function confirmLockReleaseV7() {
    const pending = pendingLockReleaseV7;
    if (!pending || editLockBusy || lockConfirmationBusyRefV7.current) return;
    const row = editLockRows.find(item => item.id === pending.id && item.editToken === pending.editToken);
    if (!row) {
      setPendingLockReleaseV7(null);
      setEditLockMessage("รายการ Edit Lock มีการเปลี่ยนแปลง กรุณาตรวจสอบอีกครั้ง");
      return;
    }
    lockConfirmationBusyRefV7.current = true;
    try { await releaseOwnEditLock(row); }
    finally { lockConfirmationBusyRefV7.current = false; setPendingLockReleaseV7(null); }
  }
`;
 s=s.slice(0,start)+body+"\n"+helper+s.slice(end);
 rep('onClick={() => void releaseOwnEditLock(row)}','onClick={() => setPendingLockReleaseV7(row)}');
 rep('onKeyDown={e=>{if(e.key==="Escape"&&!editLockBusy)setQev7LockOpen(false)}}','onKeyDown={e=>{if(e.key==="Escape"&&!editLockBusy&&!lockConfirmationBusyRefV7.current){e.stopPropagation();if(pendingLockReleaseV7)setPendingLockReleaseV7(null);else setQev7LockOpen(false)}}}');
 rep('aria-label="Edit Lock Recovery" className="qev7-lock-dialog','aria-label={pendingLockReleaseV7 ? "Confirm Release Lock" : "Edit Lock Recovery"} className="qev7-lock-dialog');
 const sectionStart=s.indexOf('<section role="dialog" aria-modal="true" aria-label={pendingLockReleaseV7');
 const contentStart=s.indexOf(">",sectionStart)+1,sectionEnd=s.indexOf("</section></div>",contentStart);
 if(sectionStart<0||contentStart<1||sectionEnd<0)throw Error("Lock dialog boundary missing");
 const original=s.slice(contentStart,sectionEnd);
 if(!original.includes('setPendingLockReleaseV7(row)')||!original.includes('inspectEditLocks()'))throw Error("Original dialog controls missing");
 const confirm=`{pendingLockReleaseV7 ? (
 <div className="qev7-release-confirm">
  <div className="qev7-release-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1.2M12 15v2"/></svg></div>
  <h2>Release Edit Lock?</h2>
  <p>ยืนยันว่าไม่ได้แก้ไขเคสนี้อยู่ในหน้าหรืออุปกรณ์อื่น</p>
  <div className="qev7-release-case"><span>Case ID</span><strong>{pendingLockReleaseV7.caseId || pendingLockReleaseV7.evaluationId}</strong>{pendingLockReleaseV7.displayName && <small>{pendingLockReleaseV7.displayName}</small>}</div>
  <div className="qev7-release-note">คะแนนที่บันทึกแล้วจะไม่เปลี่ยนแปลง แต่ Draft แก้ไขเดิมอาจไม่สามารถ Submit ต่อได้</div>
  <div className="qev7-release-actions"><button autoFocus type="button" className="qev7-release-cancel" disabled={editLockBusy} onClick={()=>{if(!lockConfirmationBusyRefV7.current)setPendingLockReleaseV7(null)}}>Cancel</button><button type="button" className="qev7-release-submit" disabled={editLockBusy || submitInProgress || submitPreparingV7 || Boolean(submitPreview)} onClick={()=>void confirmLockReleaseV7()}>{editLockBusy ? "Releasing…" : "Release Lock"}</button></div>
 </div>
 ) : <>${original}</>}`;
 return s.slice(0,contentStart)+confirm+s.slice(sectionEnd);
}


// Validate deducted topics before advancing; reuse the submission tag rule.
function tagNavigationGuardV7(s){
 const rep=(a,b)=>{if(s.split(a).length!==2)throw Error("V7 tag navigation anchor missing or ambiguous: "+a.slice(0,100));s=s.replace(a,b)};
 rep("  const [qev7LockOpen,setQev7LockOpen] = useState(false);","  const [qev7LockOpen,setQev7LockOpen] = useState(false);\n  const [qev7TagWarning, setQev7TagWarning] = useState<string | null>(null);\n  const [qev7TagHighlight, setQev7TagHighlight] = useState<string | null>(null);");
 rep("  const goToGroupV7 = (index: number) => { const next = workspaceGroupsV7[index]; if (next) setExpandedGroups(Object.fromEntries(RUBRIC_GROUP_LABELS.map(group => [group.key, group.key === next.key]))); };","  const showGroupV7 = (key: string) => setExpandedGroups(Object.fromEntries(RUBRIC_GROUP_LABELS.map(group => [group.key, group.key === key])));\n  const goToGroupV7 = (index: number) => {\n    const next = workspaceGroupsV7[index];\n    if (!next || index === activeGroupIndexV7) return;\n    if (!noCaseForMonth && index > activeGroupIndexV7) {\n      const requiresTag = (topic: RubricTopic) => requiresEvaluationIssueTag(scoreOf(topic), topic.max, topicState[topic.code]?.issueTags);\n      const missing = topics.find(topic => topic.group === activeGroupV7 && requiresTag(topic))\n        || topics.find(topic => workspaceGroupsV7.slice(0, index).some(group => group.key === topic.group) && requiresTag(topic));\n      if (missing) {\n        showGroupV7(missing.group);\n        setQev7TagHighlight(missing.code);\n        setQev7TagWarning(missing.code);\n        return;\n      }\n    }\n    setQev7TagHighlight(null);\n    showGroupV7(next.key);\n  };\n  const closeQev7TagWarning = () => {\n    const code = qev7TagWarning;\n    setQev7TagWarning(null);\n    if (!code) return;\n    requestAnimationFrame(() => {\n      const section = document.getElementById(\"qev7-issue-tags-\" + code);\n      section?.scrollIntoView({behavior:\"smooth\",block:\"center\"});\n      (section?.querySelector<HTMLButtonElement>(\".qa-evaluation-tag\") || section?.querySelector<HTMLButtonElement>(\"button\"))?.focus({preventScroll:true});\n    });\n  };");
 rep("<div hidden={!issueTagRequired} className={`qa-evaluation-tags mt-4 border-t pt-4 ${issueTagMissing ? \"border-rose-300\" : \"border-slate-100\"}`}>","<div id={\"qev7-issue-tags-\" + topic.code} hidden={!issueTagRequired} style={qev7TagHighlight === topic.code && issueTagMissing ? {outline:\"2px solid #dc2626\",outlineOffset:6,borderRadius:8,scrollMarginTop:100} : undefined} className={`qa-evaluation-tags mt-4 border-t pt-4 ${issueTagMissing ? \"border-rose-300\" : \"border-slate-100\"}`}>");
 rep("<header className=\"qev7-hero\">","{qev7TagWarning !== null ? (\n    <div style={{position:\"fixed\",inset:0,zIndex:10000,background:\"rgba(15,23,42,.5)\",display:\"flex\",alignItems:\"center\",justifyContent:\"center\",padding:16}} onKeyDown={event=>{if(event.key===\"Escape\"){event.preventDefault();closeQev7TagWarning();}else if(event.key===\"Tab\"){const buttons=Array.from(event.currentTarget.querySelectorAll(\"button\"));if(buttons.length && (event.shiftKey ? document.activeElement===buttons[0] : document.activeElement===buttons[buttons.length-1])){event.preventDefault();(event.shiftKey?buttons[buttons.length-1]:buttons[0]).focus();}}}}>\n      <section role=\"alertdialog\" aria-modal=\"true\" aria-labelledby=\"qev7-tag-warning-title\" aria-describedby=\"qev7-tag-warning-description\" style={{position:\"relative\",width:\"100%\",maxWidth:420,borderRadius:20,background:\"#fff\",color:\"#0f172a\",padding:\"30px 26px 24px\",boxShadow:\"0 24px 64px rgba(15,23,42,.25)\",textAlign:\"center\",fontFamily:\"inherit\"}}>\n        <button type=\"button\" aria-label=\"ปิดหน้าต่าง\" onClick={closeQev7TagWarning} style={{position:\"absolute\",right:12,top:10,border:0,background:\"transparent\",color:\"#64748b\",fontSize:24,cursor:\"pointer\",padding:\"2px 8px\"}}>×</button>\n        <div aria-hidden=\"true\" style={{display:\"grid\",placeItems:\"center\",margin:\"0 auto 16px\",width:56,height:56,borderRadius:\"50%\",background:\"#fff3df\",color:\"#b7791f\"}}>\n          <svg width=\"29\" height=\"29\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" strokeWidth=\"1.8\" strokeLinecap=\"round\" strokeLinejoin=\"round\"><path d=\"M10.3 3.9 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z\"/><path d=\"M12 8v4m0 4h.01\"/></svg>\n        </div>\n        <h2 id=\"qev7-tag-warning-title\" style={{fontWeight:700,fontSize:22,margin:\"0 0 8px\"}}>กรุณาเลือก Tag</h2>\n        <p id=\"qev7-tag-warning-description\" style={{fontSize:14,lineHeight:1.7,color:\"#475569\",margin:\"0 0 20px\"}}>หัวข้อ {qev7TagWarning} มีการหักคะแนน กรุณาเลือก Tag ประเด็นที่พบอย่างน้อย 1 รายการ ก่อนดำเนินการต่อ</p>\n        <button autoFocus type=\"button\" onClick={closeQev7TagWarning} style={{width:\"100%\",border:0,borderRadius:10,padding:\"12px 16px\",background:\"#2563eb\",color:\"#fff\",fontWeight:600,fontSize:14,cursor:\"pointer\"}}>กลับไปเลือก Tag</button>\n      </section>\n    </div>\n  ) : null}\n  <header className=\"qev7-hero\">");
 return s;
}
