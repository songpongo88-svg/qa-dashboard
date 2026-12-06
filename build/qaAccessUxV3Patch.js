export function qaAccessUxV3Patch(){
 function replace(s,a,b){if(!s.includes(a))throw Error("QA Access V3 missing anchor: "+a.slice(0,120));return s.replace(a,b)}
 function segment(s,a,b,replacement){let i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<0)throw Error("QA Access V3 segment missing: "+a.slice(0,100));return s.slice(0,i)+replacement+s.slice(j)}
 return {name:"qa-access-ux-v3",enforce:"pre",transform(code,id){
 const path=id.split("?")[0].replaceAll("\\","/");let s=code;
 if(path.endsWith("/src/QaTypingChallengeWorkspace.tsx")){
 s='import { AccessAgentCombo, AccessHelp, AccessDialog } from "./QaAccessUxControls";\nimport "./qaAccessUxV3.css";\n'+s;
 s=replace(s,'  const [typingReportBusy,setTypingReportBusy]=useState(false);','  const [typingReportBusy,setTypingReportBusy]=useState(false);\n  const [reportOpen,setReportOpen]=useState(false);');
 s=replace(s,'    if (!selectedUsername && agents.length) setSelectedUsername(agents[0].username);\n','');
 s=replace(s,'      setSelectedUsername(agents[0]?.username || "");','      setSelectedUsername("");');
 s=replace(s,'className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-violet-50/60 p-4 text-slate-950 sm:p-6" style={{ fontFamily: "\'Kanit\', sans-serif" }}','className="qa-access-ux min-h-screen bg-gradient-to-br from-slate-50 via-white to-violet-50/60 p-4 text-slate-950 sm:p-6"');
 s=replace(s,'<div className="flex gap-2">\n            {canManage ? (','<div className="qaac-tabs flex gap-2">\n            {canManage ? (');
 for(const [tab,tip] of [["overview","ดูรายการค้างและแก้จำนวนคำหรือรอบ"],["setup","เลือก Agent และส่งโจทย์"],["history","ดูประวัติและส่งออกรายงาน"]])s=s.replaceAll('onClick={() => setView("'+tab+'")}', 'title="'+tip+'" onClick={() => setView("'+tab+'")}');
 s=replace(s,'            onOpenSetup={(username) => {','            onNewCheck={()=>{setSelectedUsername("");setView("setup")}}\n            onOpenSetup={(username) => {');
 s=replace(s,'<div className="grid gap-5 p-5 xl:grid-cols-[360px_minmax(0,1fr)] sm:p-6">','<div className="qaac-setup grid gap-4 p-5 xl:grid-cols-[310px_minmax(0,1fr)] sm:p-6">');
 s=segment(s,'              <div className="text-[10px] font-black uppercase tracking-[0.18em] text-violet-600">Target Agent</div>','              {selectedAgent ? (',`              <div className="qaac-heading"><h2>Target Agent</h2><AccessHelp text="รายการจะผูกกับ Username ของ Agent โดยตรง"/></div>
              <div className="mt-4"><div className="qaac-label">Agent</div><AccessAgentCombo agents={agents} value={selectedUsername} onSelect={setSelectedUsername}/></div>

`);
 s=s.replace(/              <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs leading-5 text-emerald-800">[\s\S]*?<\/div>\n            <\/aside>/,'            </aside>');
 s=replace(s,'<div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">','<div className="qaac-heading mb-4 flex flex-wrap items-center justify-between gap-3">');
 s=replace(s,'<div className="text-[10px] font-black uppercase tracking-[0.18em] text-violet-600">Challenge Setup</div>\n                  <h2 className="mt-1 text-xl font-black text-slate-950">กำหนดคำและเกณฑ์การผ่าน</h2>','<h2>Challenge Setup <AccessHelp text="กำหนดโจทย์ ผูก Case ID ข้อ 4 และส่งต่อท้าย Queue"/></h2>');
 s=replace(s,'ดู History\n','View History\n');
 s=replace(s,'<div className="text-[10px] font-black uppercase tracking-[0.18em] text-violet-600">{canManage ? "History" : "My History"}</div>','');
 s=replace(s,'<h2 className="mt-1 text-xl font-black text-slate-950">ประวัติ QA Access Check</h2>','<h2 className="qaac-history-title">QA Access Check History <AccessHelp text="ผลสรุป Case ID ข้อ 4 และรายละเอียดคำที่พิมพ์ผิด"/></h2>');
 s=s.replace(/<p className="mt-1 text-xs font-semibold text-slate-500">แสดงผลสรุป Case ID ข้อ 4 และเฉพาะคำที่พิมพ์ผิดของแต่ละครั้ง<\/p>/,'');
 s=replace(s,'onClick={() => downloadHistoryPdf(visibleHistory, historyScopeLabel)}','title="ส่งออก History PDF ตาม Agent และ Result ที่เลือก" onClick={() => downloadHistoryPdf(visibleHistory, historyScopeLabel)}');
 s=replace(s,'Generate PDF\n','Export History PDF\n');
 s=replace(s,'onClick={() => void generateCompleteTypingReport()}','title="กำหนดช่วงวันที่และทีมสำหรับรายงานคำผิดจาก History ครบทุกหน้า" onClick={() => setReportOpen(true)}');
 s=replace(s,'{typingReportBusy?"กำลังตรวจสอบ History...":"Gen Typing Error PDF"}','{typingReportBusy?"Checking History…":"Typing Error PDF"}');
 s=replace(s,'<div className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center text-xs font-black text-slate-600">{visibleHistory.length} record(s)</div>','<div className="flex items-center gap-2"><button type="button" className="qaac-btn" title="ล้างตัวกรอง History" onClick={()=>{setHistoryAgentFilter("all");setHistoryResultFilter("All")}}>Reset</button><span className="qaac-count">{visibleHistory.length} records</span></div>');
 s=replace(s,'<div className="mt-4 rounded-2xl border border-violet-100 bg-violet-50/40 p-3">\n                <div className="text-xs font-black text-violet-800">Typing Error PDF · Report Filters</div>','{reportOpen && <AccessDialog title="Typing Error PDF" onClose={()=>setReportOpen(false)} busy={typingReportBusy} confirmLabel="Generate PDF" disabled={Boolean(typingReportStart&&typingReportEnd&&typingReportStart>typingReportEnd)||!currentUsername} onConfirm={()=>{setReportOpen(false);void generateCompleteTypingReport()}}>\n                <div className="qaac-label">Report Filters <AccessHelp text="โหลด History ครบทุกหน้า รวมทุก Result ไม่รวม Auto-Pass และไม่สร้าง PDF หากยืนยันจำนวนไม่ได้"/></div>');
 s=s.replace(/<p className="mt-1 text-\[11px\] font-semibold text-slate-500">รายงาน Typing Error PDF[^<]*<\/p>/,'');
 s=replace(s,'              </div>\n              {typingReportError ?','              </AccessDialog>}\n              {typingReportError ?');
 s=replace(s,'["Date / Time", "Agent", "Case ID", "ข้อ", "Word", "Target", "Typed", "Correct", "Wrong", "ผิดคำไหน", "Allowed", "Time Limit", "Time Used", "Result"]','["Date / Time", "Agent", "Case ID", "Topic", "Word", "Target", "Typed", "Correct", "Wrong", "Mistake Details", "Allowed", "Time Limit", "Time Used", "Result"]');
 s=replace(s,'<div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200">','<div className="qaac-history-table mt-4 overflow-x-auto rounded-xl border border-slate-200">');
 return {code:s,map:null};
 }
 if(path.endsWith("/src/QaAccessCheckOverview.tsx")){
 s='import { AccessAgentCombo, AccessHelp } from "./QaAccessUxControls";\n'+s;
 s=replace(s,'  onOpenSetup,\n}: {','  onOpenSetup,\n  onNewCheck,\n}: {');s=replace(s,'  onOpenSetup: (username: string) => void;','  onOpenSetup: (username: string) => void;\n  onNewCheck: () => void;');
 s=replace(s,'  const [search, setSearch] = useState("");','  const [search, setSearch] = useState("");\n  const [selectedSearchAgent,setSelectedSearchAgent]=useState("");');
 s=replace(s,'      if (teamFilter !== "all" && row.teamName !== teamFilter) return false;','      if (teamFilter !== "all" && row.teamName !== teamFilter) return false;\n      if(selectedSearchAgent) return row.username.toLowerCase()===selectedSearchAgent.toLowerCase();');
 s=replace(s,'}, [pendingRows, search, teamFilter]);','}, [pendingRows, search, teamFilter, selectedSearchAgent]);');
 s=replace(s,'<section className="rounded-[28px] border border-violet-100 bg-white p-5 shadow-[0_18px_45px_rgba(76,29,149,0.08)] sm:p-6">','<section className="qaac-overview rounded-[20px] border border-violet-100 bg-white p-5 sm:p-6">');
 s=segment(s,'        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">','        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">',`        <div className="qaac-heading"><h2>Pending Overview <AccessHelp text="ตรวจรายการค้างและแก้จำนวนคำหรือจำนวนรอบ"/></h2><button type="button" className="qaac-btn qaac-primary" title="สร้างรายการ QA Access Check ให้ Agent" onClick={onNewCheck}>+ New Check</button></div>

`);
 s=replace(s,'<div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">','<div className="qaac-metrics mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">');
 for(const [label,desc,icon] of [["Pending Agents","จำนวน Agent ที่มีรายการค้าง","◷"],["Pending Items","จำนวนรายการทั้งหมดที่ยังต้องทำ","▤"],["Pass History","จำนวนผล Pass ใน History","✓"],["Fail / Timeout","จำนวนผล Fail และ Timeout ใน History","!"]]){
 const re=new RegExp('(<div className="text-\\\\[10px\\\\][^"]*">)'+label.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+'<\\/div>');s=s.replace(re,'$1<span aria-hidden="true" className="qaac-metric-symbol">'+icon+'</span> '+label+' <AccessHelp text="'+desc+'"/></div>');
 }
 for(const x of ["คนที่ยังมี Queue ค้าง","รายการที่ยังต้องทำ","ผล Pass ที่บันทึกใน History","ผลที่ยังไม่ผ่านใน History"])s=s.replace(new RegExp('<div className="mt-1 text-\\[10px\\][^"]*">'+x+'<\\/div>'),'');
 s=segment(s,'        <div className="mt-5 grid gap-3 md:grid-cols-[minmax(0,1fr)_240px]">','          <label className="block">\n            <span className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">Team</span>',`        <div className="qaac-toolbar mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_220px_auto]">
          <div><div className="qaac-label">Search</div><AccessAgentCombo agents={agents} value={selectedSearchAgent} query={search} onQuery={q=>{setSelectedSearchAgent("");setSearch(q)}} onSelect={u=>{setSelectedSearchAgent(u);setSearch("")}} allowText allOption/></div>
`);
 s=replace(s,'          </label>\n        </div>\n\n        {message ?','          </label><button type="button" className="qaac-btn qaac-reset" title="ล้างตัวกรองรายการค้าง" onClick={()=>{setSearch("");setSelectedSearchAgent("");setTeamFilter("all")}}>Reset</button>\n        </div>\n\n        {message ?');
 s=replace(s,'onClick={() => onOpenSetup(row.username)}','title="เปิด Setup ของ Agent คนนี้" onClick={() => onOpenSetup(row.username)}');
 s=replace(s,'onClick={() => beginEdit(row.username, challenge)}','title="แก้จำนวนคำหรือรอบ ระบบคำนวณเกณฑ์ใหม่" onClick={() => beginEdit(row.username, challenge)}');
 s=replace(s,'Edit {unitLabel}','Edit Target');
 s=replace(s,'<div className="text-base font-black text-emerald-800">ไม่มี QA Access Check ค้างในมุมมองนี้</div>','<div className="qaac-empty-icon" aria-hidden="true">✓</div><div className="text-base font-black text-emerald-800">{loadError?"Unable to load queue":pendingRows.length?"No matching items":"All caught up"}</div>');
 s=replace(s,'Pending Queue ของ Agent ที่ตรงกับ Filter เป็น 0 รายการ','{loadError?"ตรวจสอบการเชื่อมต่อแล้วลองใหม่":"ไม่มีรายการ QA Access Check ค้างในมุมมองนี้"}');
 return {code:s,map:null};
 }
 if(path.endsWith("/src/QaTypingChallengeAdmin.tsx")){
 s='import { AccessHelp, AccessDialog } from "./QaAccessUxControls";\n'+s;
 s=replace(s,'  const [busy, setBusy] = useState(false);','  const [busy, setBusy] = useState(false);\n  const [confirmation,setConfirmation]=useState<{kind:"assign"|"clear"|"remove"; item?:QaTypingChallenge}|null>(null);');
 s=replace(s,'    setMessage("");\n    setError("");\n    setQueue([]);','    setConfirmation(null);\n    setMessage("");\n    setError("");\n    setQueue([]);');
 s=replace(s,'<section className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 p-3 shadow-sm">','<section className="qaac-challenge rounded-2xl border border-violet-100 bg-white p-4">');
 s=replace(s,'            QA Access Check\n','            Typing Challenge\n');
 s=s.replace(/<div className="mt-1 text-xs font-bold text-slate-700">\s*รองรับทั้งคำและประโยค ระบบตรวจจับโหมดอัตโนมัติและเรียงหลายรายการเป็น Queue\s*<\/div>/,'');
 s=replace(s,'คำ / ประโยคที่ให้พิมพ์','Word / Sentence *');
 s=replace(s,'{isSentence ? "จำนวนรอบ" : "จำนวนคำ"}','{isSentence ? "Round Count" : "Word Count"}');
 s=replace(s,'>ยอมให้ผิดได้</span>','>Allowed Mistakes</span>');s=replace(s,'>เวลา</span>','>Time Limit</span>');
 s=replace(s,'>ต้องถูกอย่างน้อย</div>','>Required Correct</div>');
 s=replace(s,'sm:grid-cols-2 xl:grid-cols-[1.5fr_.7fr_.8fr_.9fr]','sm:grid-cols-2 xl:grid-cols-[1.5fr_.7fr_.8fr_.9fr] qaac-fields');
 s=segment(s,'      <div className="mt-2 rounded-xl border border-slate-100 bg-white/70 px-3 py-2 text-[10px] font-semibold leading-5 text-slate-500">','      <div className="mt-3 flex flex-wrap items-center gap-2">',`      <div className="qaac-standards">30 WPM · 95% Accuracy · 5 chars/word <AccessHelp text="Word Mode นับจำนวนคำ; Sentence Mode นับตัวอักษรและจำนวนรอบ เวลาอย่างน้อย 30 วินาที สูงสุด 60 นาที จำนวน 1–500 คำหรือรอบ รายการใหม่ต่อท้าย Queue"/></div>

`);
 // Case-link block is inserted before the action row by existing patch; preserve it if within replaced segment.
 // Insert case section recovered from original transformed source if it was removed by segment.
 if(!s.includes("value={caseIdInput}")){
 const start=code.indexOf('      <div className="mt-3 rounded-2xl border border-violet-200 bg-white/90 p-3">');
 const end=code.indexOf('      <div className="mt-3 flex flex-wrap items-center gap-2">',start);
 if(start<0||end<0)throw Error("QA Access V3 missing Case ID block");
 s=replace(s,'      <div className="mt-3 flex flex-wrap items-center gap-2">',code.slice(start,end)+'      <div className="mt-3 flex flex-wrap items-center gap-2">');
 }
 s=replace(s,'ผูก Case ID · ข้อ 4','Linked Cases · Topic 4');
 s=s.replace('ยังไม่ได้ผูก Case ID · ต้องผูกอย่างน้อย 1 เคสก่อนส่ง','ต้องผูก Case ID อย่างน้อย 1 เคส');
 s=s.replace('>เพิ่ม Case ID</button>',' title="เพิ่ม Case ID หรือกด Enter">Add Case</button>');
 s=replace(s,'onClick={() => void assignChallenge()}','title="ตรวจสอบและส่งรายการต่อท้าย Queue" onClick={() => setConfirmation({kind:"assign"})}');
 s=replace(s,'{busy ? "กำลังดำเนินการ..." : queue.length ? "+ เพิ่มเข้าคิว" : "ส่ง QA Access Check"}','{busy ? "Working…" : "Assign Check"}');
 s=replace(s,'onClick={() => void clearQueue()}','title="ยกเลิกรายการค้างทั้งหมดของ Agent คนนี้" onClick={() => setConfirmation({kind:"clear"})}');
 s=replace(s,'ยกเลิกทั้งหมด\n','Clear Queue\n');
 s=replace(s,'onClick={() => void removeChallenge(item)}','title="นำรายการนี้ออกจาก Queue" onClick={() => setConfirmation({kind:"remove",item})}');
 s=replace(s,'นำออก\n','Remove\n');
 s=replace(s,'        <span className="text-[10px] font-semibold text-slate-500">Agent: {agentName}</span>','        <button type="button" className="qaac-btn" title="ล้างโจทย์และ Case ID ที่กำลังกรอก" disabled={busy} onClick={()=>{setWord("");setRepeatCount(100);setCaseIdInput("");setCaseIds([])}}>Reset</button>');
 s=replace(s,'      {message ? <div','      {confirmation&&<AccessDialog title={confirmation.kind==="assign"?"Assign Check":confirmation.kind==="clear"?"Clear Queue":"Remove Item"} busy={busy} onClose={()=>setConfirmation(null)} onConfirm={()=>{const action=confirmation;setConfirmation(null);if(action.kind==="assign")void assignChallenge();else if(action.kind==="clear")void clearQueue();else if(action.item)void removeChallenge(action.item)}}><p>{confirmation.kind==="assign"? "ส่งโจทย์ให้ "+agentName+" · "+cleanWord+" · "+safeRepeatCount+" "+unitLabel:confirmation.kind==="clear"?"ยกเลิกรายการค้างทั้งหมดของ "+agentName:"นำ "+confirmation.item?.word+" ออกจาก Queue ของ "+agentName}</p>{confirmation.kind==="assign"&&<p className="mt-2">Case ID: {caseIds.join(", ")}</p>}</AccessDialog>}\n      {message ? <div');
 return {code:s,map:null};
 }
 return null;
 }}
}
