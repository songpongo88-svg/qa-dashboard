export function evaluationWorkspaceV7Patch(){
 const replace=(s,a,b)=>{if(!s.includes(a))throw Error("Evaluation V7: missing "+a.slice(0,100));return s.replace(a,b)};
 return {name:"evaluation-workspace-v7",enforce:"pre",transform(code,id){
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
 return {code:s,map:null};
 }};
}
