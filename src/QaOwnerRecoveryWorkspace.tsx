import React, { useCallback, useEffect, useRef, useState } from "react";
import DashboardMockup from "./DashboardMockup";
import CreateEvaluationMockup, { type EvaluationAgentOption } from "./CreateEvaluationMockup";
import SparksEmailAuth from "./SparksEmailAuth";

type Owner = { username: string; displayName: string; role: string; status: string };
type Grant = { owner: Owner; agents: EvaluationAgentOption[]; verifiedAt: number; expiresAt: number };
const API = "/api/sparks-auth?action=qa-owner-recovery";
const TTL = 120_000;
const HOME = "/?tab=dashboard";

// This route is not a regular Dashboard login. It only mounts cached reads
// and local drafts after a server-verified, active Supabase owner session
// AND an actual Firestore quota response. No locally asserted role is accepted.
export default function QaOwnerRecoveryWorkspace() {
  const [grant, setGrant] = useState<Grant | null>(null);
  const [busy, setBusy] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [healthy, setHealthy] = useState(false);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<"dashboard" | "evaluate">(() => new URLSearchParams(window.location.search).get("tab") === "create-evaluation" ? "evaluate" : "dashboard");
  const [caseDetail, setCaseDetail] = useState<{id:string;agent:string} | null>(null);
  const inFlight = useRef(false);
  const grantRef = useRef<Grant | null>(null);
  const alive = useRef(true);

  const check = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const response = await fetch(API, {cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(35000)});
      const result = await response.json().catch(() => ({}));
      if (!alive.current) return;
      if (response.status === 401 || response.status === 403) {
        grantRef.current = null; setGrant(null); setAuthRequired(true);
        setMessage(response.status === 403 ? "บัญชีที่ยืนยันยังไม่ใช่เจ้าของระบบ QA ที่ได้รับอนุญาต" : "");
        return;
      }
      if (!response.ok || result.ok !== true) throw new Error("ยังตรวจสอบระบบสำรองไม่สำเร็จ");
      if (result.recovery === false) {
        // Do not abruptly unmount a working draft just because quota returned.
        // The server has just reverified the owner; preserve the already-open local draft until the user returns.
        if (grantRef.current) { const next={...grantRef.current,expiresAt:Date.now()+TTL}; grantRef.current=next;setGrant(next); }
        setHealthy(true); setMessage("Firebase ตอบสนองแล้ว กรุณา Save Draft ก่อนกลับหน้าหลัก");
        return;
      }
      const owner = result.actor;
      if (result.recovery !== true || owner?.username !== "songpon" ||
          owner?.role !== "Quality Assurance" || owner?.status !== "Active" || !Array.isArray(result.directory))
        throw new Error("ไม่ได้รับสิทธิ์สำหรับ Emergency Workspace");
      const agents = result.directory
        .filter((row: any) => row?.status === "Active" && typeof row.username === "string" && typeof row.displayName === "string" && !["Quality Assurance", "SKY CC"].includes(row.role))
        .map((row: any) => ({username: row.username,displayName:row.displayName,agentName:row.displayName,role:String(row.role || "")}));
      const now = Date.now();
      const next = {owner,agents,verifiedAt:now,expiresAt:now+TTL};
      grantRef.current=next;setGrant(next);setAuthRequired(false);setHealthy(false);setMessage("");
    } catch {
      if (!alive.current) return;
      setMessage("ตรวจสอบระบบสำรองไม่ได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่");
      if (!grantRef.current || grantRef.current.expiresAt <= Date.now()) { grantRef.current=null;setGrant(null); }
    } finally { inFlight.current=false;if(alive.current)setBusy(false); }
  }, []);

  useEffect(() => {
    alive.current=true;
    void check();
    const timer=window.setInterval(() => {
      const previous=grantRef.current;
      if (previous && previous.expiresAt<=Date.now()) { grantRef.current=null;setGrant(null); }
      if(document.visibilityState==="visible")void check();
    },60_000);
    return () => {alive.current=false;window.clearInterval(timer);};
  }, [check]);

  async function signOut() {
    grantRef.current=null;setGrant(null);
    await fetch("/api/sparks-auth",{method:"DELETE",credentials:"same-origin"}).catch(()=>{});
    window.location.assign(HOME);
  }
  return <main data-qa-owner-recovery="true" className="min-h-screen bg-slate-50 text-slate-900" style={{fontFamily:"var(--qa-web-font)"}}>
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><img src="/robinhood-logo.png" alt="" className="h-10 w-10 object-contain"/><div><strong>Robinhood QA Operations</strong><div className="text-xs text-amber-700">Emergency Workspace · Offline QA</div></div></div>
        {grant && <nav className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={tab==="dashboard"} className={tab==="dashboard"?"rounded-lg bg-slate-800 px-4 py-2 text-white":"rounded-lg border px-4 py-2"} onClick={()=>setTab("dashboard")}>QA Dashboard</button>
          <button type="button" aria-pressed={tab==="evaluate"} className={tab==="evaluate"?"rounded-lg bg-slate-800 px-4 py-2 text-white":"rounded-lg border px-4 py-2"} onClick={()=>setTab("evaluate")}>Evaluate · Save Draft</button>
        </nav>}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {grant && <span>{grant.owner.displayName}</span>}
          <a href={HOME} className="rounded-lg border px-3 py-2">กลับระบบปกติ</a>
          {grant && <button type="button" onClick={()=>void signOut()} className="rounded-lg border px-3 py-2">ออกจากระบบสำรอง</button>}
        </div>
      </div>
      {grant && <p className="mt-2 text-xs text-amber-800">ดูข้อมูลสำรองเดิม · ประเมินและ Save Draft ในเบราว์เซอร์เดิมได้ · ปิด Submit, แก้ไขข้อมูลกลาง และรายงานทางการจนกว่าจะตรวจสอบ Firebase ได้</p>}
      {message && <p role="status" className="mt-2 text-sm text-amber-800">{message}</p>}
    </header>
    {!grant ? <section className="mx-auto max-w-xl p-5">
      <h1 className="mt-4 text-xl font-semibold">{healthy?"กลับเข้าสู่ระบบปกติ":"เข้าสู่ QA Dashboard แบบสำรอง"}</h1>
      <p className="my-3 text-sm text-slate-600">ยืนยันตัวตนของเจ้าของระบบผ่าน Supabase ก่อนเปิดข้อมูลที่เก็บไว้ในเครื่องและหน้า Evaluate โดยไม่ใช้สิทธิ์สำรองจาก Browser</p>
      {busy && <p role="status">กำลังตรวจสอบสิทธิ์...</p>}
      {!busy && !healthy && authRequired && <SparksEmailAuth username="songpon" onVerified={()=>void check()}/>}
      {!busy && !healthy && <button type="button" onClick={()=>void check()} className="mt-3 rounded-lg border bg-white px-4 py-2">ตรวจสอบอีกครั้ง</button>}
      {healthy && <a className="mt-3 inline-flex rounded-lg bg-slate-800 px-4 py-2 text-white" href={HOME}>เปิด QA Dashboard</a>}
    </section> : <div className="p-4">
      <div hidden={tab!=="dashboard"}>
        <DashboardMockup key={grant.owner.username} currentUser={{...grant.owner,agentName:grant.owner.displayName}} dashboardSubTab={caseDetail?"case-detail":"overview"} caseDetailWorkspaceMode={Boolean(caseDetail)} externalSelectedCaseId={caseDetail?.id} externalSelectedCaseAgent={caseDetail?.agent} onOpenCaseDetail={(id,agent)=>id&&setCaseDetail({id,agent:agent||""})} onCloseCaseDetail={()=>setCaseDetail(null)} canViewAgentsInOverview canDownloadCaseAudio={false} canViewAnalytics={false} recoveryOnly/>
      </div>
      <div hidden={tab!=="evaluate"}>
        <CreateEvaluationMockup key={grant.owner.username} currentUser={{...grant.owner,agentName:grant.owner.displayName,draftOnly:true}} agentOptions={grant.agents}/>
      </div>
    </div>}
  </main>;
}
