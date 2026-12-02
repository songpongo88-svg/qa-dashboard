import {ButterbearRewardItem} from "./ButterbearCard";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { EMPTY_SPARKS_ACCOUNT, getSparksAccount, invalidateSparksAccount, isWelcomeQuestOpen, type SparksAccount } from "./qaSparksStore";
import "./qaSparks.css";
import "./qaSparksProductCards.css";
import SparksHistory from "./SparksHistory";
import SparksTransfer from "./SparksTransfer";
import SparksWelcomeQuests, { SPARKS_WELCOME_OPEN_EVENT } from "./SparksWelcomeQuests";
import { FINAL_COLLECTION_GAME, FINAL_COLLECTION_JOIN_EVENT, takeFinalCollectionJoin } from "./finalCollectionAnnouncement.mjs";
import SparksEmailAuth, { type SparksVerifiedActor } from "./SparksEmailAuth";
import SparksAdminPanel from "./SparksAdminPanel";
import SparksQaCredentialMigration from "./SparksQaCredentialMigration";
import TypingReliefRewardCard from "./TypingReliefRewardCard";
import MiningBoostCard from "./MiningBoostCard";
import QaAutoPassRewardCard from "./QaAutoPassRewardCard";
import DailyCheckinQuest, {bangkokQuestToday} from "./DailyCheckinQuest";
import DecemberCheckinQuest from "./DecemberCheckinQuest";
import ProfileMakeoverQuest from "./ProfileMakeoverQuest";
import TrueMoneyReward from "./TrueMoneyReward";
import AnnouncementShieldItem from "./AnnouncementShieldItem";
import FruitMatchGame from "./FruitMatchGame";
import FifteenPuzzleGame from "./FifteenPuzzleGame";
import CrabColorMemoryGame from "./CrabColorMemoryGame";
import AngelNumberGame from "./AngelNumberGame";
import SnakesLaddersGame from "./SnakesLaddersGame";
import SparksMiniGamesGallery, {type SparksGameChoice} from "./SparksMiniGamesGallery";
import QALottery from "./QALottery";
import SpecialRewardCenter from "./SpecialRewardCenter";
import LotteryTicketInventory from "./LotteryTicketInventory";
import { sparksCalendarYear,getSparksMemberLevel } from "./qaSparksMemberLevels";
import MemberJourney, { SparksWalletSummary } from "./SparksMembership";
import { MATCH_THEMES, matchThemeAt } from "./fruitMatchRules.js";

type SparksView = "overview" | "quests" | "games" | "rewards" | "items" | "history" | "admin";
type SparksIconName = "spark" | "gift" | "clock" | "grid" | "receipt" | "crown" | "calendar" | "package";
const paths: Record<SparksIconName, React.ReactNode> = {
  spark: <path d="m12 2 2.7 6.7L22 12l-7.3 3.3L12 22l-2.7-6.7L2 12l7.3-3.3z"/>,
  gift: <><rect x="3" y="10" width="18" height="11" rx="2"/><path d="M2 7h20v4H2zM12 7v14M12 7C7 7 6 5.5 7 3.8c1.5-2.4 5 0 5 3.2Zm0 0c5 0 6-1.5 5-3.2-1.5-2.4-5 0-5 3.2Z"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  grid: <><rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/></>,
  receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 9h6M9 13h6"/></>,
  crown: <><path d="m2 8 5 4 5-8 5 8 5-4-2 12H4z"/><path d="M5 16h14"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18m-12 5 2.5 2.5 4-4"/></>,
  package: <><path d="m3 8 9-5 9 5v10l-9 5-9-5z"/><path d="m3 8 9 5 9-5M12 13v10M7.5 5.5l9 5"/></>,
};
function SparksIcon({ name, size = 21 }: { name: SparksIconName; size?: number }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
function EmptyReward({ large = false }: { large?: boolean }) {
  return <section className={"qa-sparks-empty" + (large ? " qa-sparks-empty--large" : "")} aria-label="Reward Center ยังไม่มีของรางวัล">
    <div className="qa-sparks-illustration" aria-hidden="true">
      <span className="qa-sparks-illustration-halo"/>
      <span className="qa-sparks-illustration-emblem"><SparksIcon name="gift" size={57}/></span>
      <i className="qa-sparks-flare one"/><i className="qa-sparks-flare two"/>
    </div>
    <h3>ยังไม่มีของรางวัล</h3>
  </section>;
}
export default function QASparks({ displayName = "", username = "", adminAccess = false, adminSessionId = "", active = true, verifiedSparksActor = null }: { displayName?: string; username?: string; adminAccess?: boolean; adminSessionId?: string; active?: boolean; verifiedSparksActor?: SparksVerifiedActor | null }) {
  const [view, setView] = useState<SparksView>("overview");
  const [rewardCategory,setRewardCategory]=useState("all");
  const emailAuthMode = String(import.meta.env?.VITE_SPARKS_AUTH_MODE || "legacy");
  const normalizedSparksUser = username.trim().toLowerCase();
  // Every employee may voluntarily switch to Supabase login without modifying
  // the legacy fallback until OTP delivery and roster data are fully reviewed.
  // This local preference never grants access: server checks Supabase identity.
  const [emailAuthChoices,setEmailAuthChoices] = useState<Record<string,boolean>>({});
  const choiceKey = "qa:sparks:supabase-login:" + normalizedSparksUser;
  const rememberedChoice = (() => {
    if(!normalizedSparksUser || typeof window==="undefined")return false;
    try{return window.localStorage.getItem(choiceKey)==="1";}
    catch{return false;}
  })();
  const emailOptedIn = emailAuthChoices[normalizedSparksUser] ?? rememberedChoice;
  const chooseEmailAuth = (enabled:boolean) => {
    if(!normalizedSparksUser)return;
    try {
      if(enabled)window.localStorage.setItem(choiceKey,"1");
      else window.localStorage.removeItem(choiceKey);
    } catch {/* Browser storage does not control authorization. */}
    setEmailAuthChoices(current=>({...current,[normalizedSparksUser]:enabled}));
  };
  // Hybrid mode must allow the owner to return to the existing, server-verified
  // QA Dashboard session when the Supabase email provider is rate-limited.
  // The backend validates the QA session, role, suspension and policy before
  // any Sparks admin action; client state never grants admin privileges.
  const emailAuthEnabled = emailAuthMode === "supabase" || (
    emailAuthMode === "hybrid" && (Boolean(verifiedSparksActor) || emailOptedIn)
  );
  const [verifiedActor, setVerifiedActor] = useState<SparksVerifiedActor | null>(verifiedSparksActor);
  // Resolve the existing HTTP-only Supabase session before deciding whether
  // to render a password prompt. Do not treat the QA Dashboard login as
  // Supabase authorization. Only the server-verified actor can unlock Sparks.
  const [authBootstrap, setAuthBootstrap] = useState<"checking"|"done">("checking");
  const sparksAllowed = !emailAuthEnabled || (verifiedActor?.username.toLowerCase() === username.toLowerCase() && Boolean(username));
  const sparksSessionId = emailAuthEnabled ? "supabase-email-auth" : adminSessionId;
  useEffect(()=>{
    if(!active || !normalizedSparksUser)return;
    let current=true;
    setAuthBootstrap("checking");
    void fetch("/api/sparks-auth",{credentials:"same-origin",cache:"no-store"})
      .then(async response=>{
        const result=await response.json().catch(()=>({}));
        if(!current)return;
        if(response.ok && result?.actor?.username?.toLowerCase()===normalizedSparksUser
          && result.actor.status==="Active"){
          // A verified, already-signed-in user should go directly to Overview.
          setVerifiedActor(result.actor as SparksVerifiedActor);
          if(emailAuthMode==="hybrid")chooseEmailAuth(true);
        }else{
          setVerifiedActor(null);
        }
      }).catch(()=>{if(current)setVerifiedActor(null);})
      .finally(()=>{if(current)setAuthBootstrap("done");});
    // Supabase-only revalidation, never a Firestore polling loop. Close an
    // already-open view after the server revokes the account entitlement.
    const revalidate=async()=>{
      if(document.visibilityState==="hidden")return;
      try{
        const response=await fetch("/api/sparks-auth",{credentials:"same-origin",cache:"no-store"});
        if(!current)return;
        if(response.status===401||response.status===403){
          setVerifiedActor(null);invalidateSparksAccount(username);
          try{sessionStorage.removeItem("qa:sparks:verified-read-grant:v1");}catch{}
        }else if(response.ok){const data=await response.json();if(current&&data?.actor?.username?.toLowerCase()===normalizedSparksUser&&data.actor.status==="Active")setVerifiedActor(data.actor);}
      }catch{/* Temporary network failure is not proof of suspension; APIs still check each request. */}
    };
    const timer=emailAuthEnabled&&!verifiedSparksActor?window.setInterval(()=>void revalidate(),60_000):undefined;
    if(timer!==undefined)window.addEventListener("focus",revalidate);
    return()=>{current=false;if(timer!==undefined){window.clearInterval(timer);window.removeEventListener("focus",revalidate);}};
  },[active,normalizedSparksUser,emailAuthEnabled,Boolean(verifiedSparksActor)]);
  const [itemShelf,setItemShelf] = useState<"available"|"processing"|"history">("available");
  const [itemClock,setItemClock] = useState(0);
  const [gamesOpened, setGamesOpened] = useState(false);
  const [gameMode,setGameMode]=useState<SparksGameChoice|null>(null);
  const [account, setAccount] = useState<SparksAccount>(EMPTY_SPARKS_ACCOUNT);
  const [lastAccountLoadAt, setLastAccountLoadAt] = useState("");
  const [lastAccountUsername, setLastAccountUsername] = useState("");
  const [error, setError] = useState("");
  const [retryTick,setRetryTick]=useState(0);
  const [loading, setLoading] = useState(false);
  const requestSequence = useRef(0);
  const historyLimit = view === "history" ? 100 : view === "overview" ? 5 : 0;
  // Expiry transitions update locally while My Items is open; no extra API reads.
  useEffect(()=>{
    if(!["items","overview","quests"].includes(view)||!active)return;
    const interval=window.setInterval(()=>setItemClock(value=>value+1),60_000);
    return()=>window.clearInterval(interval);
  },[view,active]);
  useEffect(() => {
    setAccount(EMPTY_SPARKS_ACCOUNT);
    setLastAccountLoadAt("");
    setLastAccountUsername("");
    setError("");
  }, [username]);
  useEffect(() => {
    let alive = true;
    if (!username || !sparksAllowed) return;
    const refresh = (force = false) => {
      if (!active || document.visibilityState === "hidden") return;
      const sequence = ++requestSequence.current;
      setLoading(true);
      void getSparksAccount(username, { historyLimit, forceRefresh: force, sessionId: sparksSessionId }).then((result) => {
        if (alive && sequence === requestSequence.current) { setAccount(result); setLastAccountUsername(username); setLastAccountLoadAt(new Date().toISOString()); setError(""); }
      }).catch((failure) => {
        if(alive && sequence===requestSequence.current){
          const code=String(failure?.code||"").toLowerCase();
          if(code==="permission-denied"){setVerifiedActor(null);setAccount(EMPTY_SPARKS_ACCOUNT);setLastAccountUsername("");setLastAccountLoadAt("");invalidateSparksAccount(username);}
          const details=String(failure?.message||"");
          const message=code==="firebase-auth-quota"
            ?"Firebase จำกัดการตรวจสอบสิทธิ์ QA ชั่วคราว ไม่ใช่โควตาของกระเป๋า Sparks บน Supabase คะแนนเดิมไม่ได้ถูกลบ"
            :code.includes("resource-exhausted")||/quota|resource.exhausted/i.test(details)
            ?"ฐานข้อมูล Sparks ถึงขีดจำกัดการอ่านชั่วคราว กรุณารอให้โควตาพร้อมใช้งาน"
            :code.includes("permission")||code.includes("unauthenticated")||/session|สิทธิ์/i.test(details)
              ?"ไม่สามารถยืนยันสิทธิ์ในการอ่าน Sparks กรุณาออกจากระบบแล้ว Login ใหม่"
              :"ยังเชื่อมต่อข้อมูลกระเป๋า Sparks ไม่สำเร็จ ("+(code||"network")+"). ข้อมูลคะแนนเดิมไม่ได้ถูกลบ";
          setError(message);
          console.error("QA Sparks wallet read failed",code,details);
        }
      }).finally(() => { if (alive && sequence === requestSequence.current) setLoading(false); });
    };
    const changed = () => { invalidateSparksAccount(username); refresh(true); };
    const focused = () => refresh();
    refresh();
    window.addEventListener("qa:sparks-updated", changed);
    window.addEventListener("focus", focused);
    return () => { alive = false; window.removeEventListener("qa:sparks-updated", changed); window.removeEventListener("focus", focused); };
  }, [username, active, historyLimit, sparksSessionId, retryTick, sparksAllowed]);

  // Fetch once at Bangkok year change. Never zero a carried wallet locally.
  // This is not periodic network polling; only a calendar-year transition refreshes.
  useEffect(() => {
    if (!active) return;
    let lastYear=sparksCalendarYear();
    const refreshYear=()=>{
      const year=sparksCalendarYear();
      if(year===lastYear)return;
      lastYear=year;
      invalidateSparksAccount(username);
      setRetryTick(n=>n+1);
    };
    const id=window.setInterval(refreshYear,60_000);
    window.addEventListener("focus",refreshYear);
    return()=>{window.clearInterval(id);window.removeEventListener("focus",refreshYear)};
  }, [active,username]);

  const ownAccountSnapshot = useMemo(() => lastAccountLoadAt && lastAccountUsername.toLowerCase() === username.toLowerCase()
    ? { ...account, lastLoadedAt: lastAccountLoadAt } : null, [account, lastAccountLoadAt, lastAccountUsername, username]);
  const tabs: { key: SparksView; label: string; icon: SparksIconName }[] = [
    { key: "overview", label: "Overview", icon: "grid" },
    { key: "quests", label: "Quest Center", icon: "calendar" },
    { key: "games", label: "Mini Games", icon: "grid" },
    { key: "rewards", label: "Reward Center", icon: "gift" },
    { key: "items", label: "My Items", icon: "package" },
    { key: "history", label: "History", icon: "clock" },
    ...(adminAccess && (!emailAuthEnabled || (verifiedActor?.role === "Quality Assurance" && verifiedActor?.username === "songpon")) && import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY !== "1" ? [{ key: "admin" as SparksView, label: "Sparks Admin", icon: "crown" as SparksIconName }] : []),
  ];
  const walletLoaded = Boolean(lastAccountLoadAt && lastAccountUsername.toLowerCase() === username.toLowerCase());
  const [questToday,setQuestToday] = useState(()=>bangkokQuestToday());
  // Only update local date, never poll the wallet for the scheduled quest.
  useEffect(()=>{
    if(!active)return;
    const check=()=>setQuestToday(bangkokQuestToday());
    check();
    const id=window.setInterval(check,30_000);
    window.addEventListener("focus",check);
    return()=>{window.clearInterval(id);window.removeEventListener("focus",check)};
  },[active]);
  const finalCollectionQuestVisible = import.meta.env?.VITE_SPARKS_FINAL_COLLECTION_2026_ENABLED === "1" &&
    import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY !== "1" && questToday >= "2026-12-15" && questToday <= "2026-12-30";
  // A dashboard announcement carries only a same-account navigation intent.
  // Do not launch until the existing Sparks access gate and verified Active session succeed.
  useEffect(()=>{
    if(!active||!finalCollectionQuestVisible||authBootstrap!=="done"||verifiedActor?.status!=="Active"||verifiedActor.username.trim().toLowerCase()!==normalizedSparksUser)return;
    const open=()=>{
      let storage:Storage|undefined;try{storage=window.sessionStorage}catch{}
      if(takeFinalCollectionJoin(normalizedSparksUser,adminSessionId,storage))window.location.assign(FINAL_COLLECTION_GAME);
    };
    open();window.addEventListener(FINAL_COLLECTION_JOIN_EVENT,open);
    return()=>window.removeEventListener(FINAL_COLLECTION_JOIN_EVENT,open);
  },[active,finalCollectionQuestVisible,authBootstrap,verifiedActor,normalizedSparksUser,adminSessionId]);
  const dailyQuestVisible = questToday <= "2026-12-31";
  const profileQuestVisible = questToday <= "2026-12-15";
  const christmasQuestVisible = questToday <= "2026-12-25";
  const welcomePending = walletLoaded && isWelcomeQuestOpen()
    ? Number(!account.firstLogin) + Number(!account.sparkJourney2026) : 0;
  // Do not flash a login form while a valid server session is being checked.
  // This also protects existing QA-only users from a needless password prompt.
  if (authBootstrap==="checking" && active && Boolean(normalizedSparksUser)) return <section role="status"
    data-sparks-session-check="true" style={{padding:"28px 20px",textAlign:"center",color:"#646d84"}}>
    กำลังตรวจสอบ Session QA Sparks...
  </section>;
  if (emailAuthEnabled && !sparksAllowed) return <div data-sparks-employee-email-login="true">
    <SparksEmailAuth username={username} onVerified={actor=>{
      setVerifiedActor(actor);
      if(emailAuthMode==="hybrid")chooseEmailAuth(true);
    }}/>
    {emailAuthMode==="hybrid" && !verifiedSparksActor && <div style={{textAlign:"center",padding:"0 16px 24px"}}>
      <button type="button" data-sparks-legacy-fallback="true" onClick={()=>{
        void fetch("/api/sparks-auth",{method:"DELETE",credentials:"same-origin"}).catch(()=>{}).finally(()=>{
          chooseEmailAuth(false);
          setVerifiedActor(null);
        });
      }}>กลับไปใช้บัญชี QA Dashboard เดิม (ไม่ต้อง OTP)</button>
    </div>}
  </div>;
  return <main data-qa-sparks="true" data-sparks-data-mode={username ? "account" : "not-configured"} className="qa-sparks-page" data-sparks-visual="premium-ai" data-sparks-view={view}>
    <div className="qa-sparks-container">
      <header className="qa-sparks-page-heading"><SparksIcon name="gift" size={26}/><div><div className="qa-sparks-eyebrow">QA Dashboard · Rewards</div><h1>My QA Sparks / Reward Center</h1></div></header>
      <section className="qa-sparks-hero qa-sparks-hero--membership">
        <div className="qa-sparks-hero-copy">
          <div className="qa-sparks-eyebrow">MY REWARDS</div><h2>My QA Sparks</h2>
          <p>ระบบสะสมและแลกรางวัลสำหรับ QA Dashboard</p>
        </div>
        {displayName || username ? <div className="qa-sparks-member-owner"><span className="qa-sparks-owner-avatar" aria-hidden="true">QA</span><div><small>บัญชีผู้ใช้งาน</small><span>{displayName || username}</span></div></div> : null}
      </section>
      {emailAuthMode==="hybrid" && Boolean(normalizedSparksUser) && <section
        className="qa-sparks-auth-status" data-sparks-auth-mode={emailAuthEnabled?"supabase":"qa-session"}
        aria-label="สถานะการเข้าสู่ระบบ QA Sparks">
        <div className="qa-sparks-auth-status-copy">
          <strong>{emailAuthEnabled && verifiedActor?.username.toLowerCase()===normalizedSparksUser
            ?"เชื่อมต่อ Supabase Auth แล้ว":"กำลังใช้ QA Dashboard Login เดิม"}</strong>
          <span>{emailAuthEnabled
            ?"ยืนยันตัวตนผ่าน Supabase สำหรับ QA Sparks โดยไม่ต้องใช้ Firebase Session"
            :"การยืนยันตัวตนสำหรับ Sparks ยังใช้ QA Session ซึ่งอาจใช้โควต้า Firestore"}</span>
        </div>
        {emailAuthEnabled ? <button type="button" data-sparks-supabase-signout="true"
          onClick={()=>{
            void fetch("/api/sparks-auth",{method:"DELETE",credentials:"same-origin"}).finally(()=>{
              chooseEmailAuth(false);
              setVerifiedActor(null);
            });
          }}>ออกจาก QA Sparks (Supabase)</button> :
          <button type="button" data-sparks-supabase-optin="true"
            onClick={()=>chooseEmailAuth(true)}>เข้าใช้ Sparks ผ่าน Supabase</button>}
      </section>}
      {import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY === "1" ? <div role="status" className="qa-sparks-inline-error" style={{borderColor:"#a5b4fc",background:"#eef2ff",color:"#312e81"}}>
        <strong>SUPABASE PREVIEW · อ่านข้อมูลอย่างเดียว</strong> — นี่คือเว็บทดสอบสำหรับเทียบยอด Sparks และประวัติ
        ระบบปิดการรับแต้ม แลกรางวัล เล่นเกม และการทำธุรกรรมทั้งหมด รวมถึงปุ่ม Sparks Admin ไว้ การกดทำรายการจะไม่เปลี่ยนคะแนนจริง
      </div> : null}
      {error ? <div className="qa-sparks-inline-error" role="alert">{error} <button type="button" style={{marginLeft:12,textDecoration:"underline",fontWeight:700}} onClick={()=>{invalidateSparksAccount(username);setRetryTick(n=>n+1);}}>ลองโหลดอีกครั้ง</button></div> : null}
      {walletLoaded&&account.historyUnavailable&&historyLimit>0?<div className="qa-sparks-inline-error" role="status">โหลดกระเป๋า Sparks ได้แล้ว แต่ประวัติบางรายการยังไม่พร้อมแสดง ข้อมูลประวัติเดิมไม่ได้ถูกลบ</div>:null}
      {walletLoaded&&account.recoverySource==="server"?<div className="qa-sparks-loading" role="status">ยอดกระเป๋านี้ได้รับการยืนยันจากเซิร์ฟเวอร์ QA Sparks</div>:null}
      {loading ? <div className="qa-sparks-loading" role="status">กำลังอัปเดต Sparks...</div> : null}
      <nav className={"qa-sparks-tabs"+(view==="overview"?" qa-sparks-tabs-v4":"")} role="tablist" aria-label="QA Sparks sections">
        {view==="overview"?<span className="qa-v4-nav-brand" aria-hidden="true">QA Sparks <svg viewBox="0 0 24 28"><path d="M14 0 2 16h9L8 28l15-17h-9l4-11z" fill="#ffdb65"/></svg></span>:null}
        {tabs.map((tab) => <button type="button" role="tab" id={"qa-sparks-tab-" + tab.key}
          aria-controls={"qa-sparks-panel-" + tab.key} aria-selected={view === tab.key} tabIndex={view === tab.key ? 0 : -1}
          key={tab.key} className={view === tab.key ? "qa-sparks-tab active" : "qa-sparks-tab"} onClick={() => { if (tab.key === "games") {setGamesOpened(true);setGameMode(null);} setView(tab.key); }}>
          <SparksIcon name={tab.icon} size={19}/>{tab.label}
        </button>)}
      </nav>
      <div role="tabpanel" id={"qa-sparks-panel-" + view} aria-labelledby={"qa-sparks-tab-" + view} className="qa-sparks-content">
        {gamesOpened && view==="games" ? <section className="qa-sparks-games-container" aria-label="Mini Games">
          {gameMode===null
            ? <SparksMiniGamesGallery privateSnakes={adminAccess&&username.trim().toLowerCase()==="songpon"} adminAngel={adminAccess&&username.trim().toLowerCase()==="songpon"} onSelect={choice=>{if(choice==="fruit"||choice==="angel"||choice==="fifteen"||choice==="crab"||(choice==="snakes"&&adminAccess&&username.trim().toLowerCase()==="songpon"))setGameMode(choice);}}/>
            : <>
                <div className="qa-sparks-game-backbar">
                  <button type="button" data-sparks-back-to-games="true" onClick={()=>setGameMode(null)}>‹ กลับไปเลือกเกม</button>
                  <span>{gameMode==="snakes"?"บันไดงู Multiplayer":gameMode==="angel"?"เลขนางฟ้า · Angel Number":gameMode==="fifteen"?"15-Puzzle (4×4)":gameMode==="crab"?"ปูน้อยระบายสี (Poonoi Color Memory)":MATCH_THEMES[matchThemeAt()].title}</span>
                </div>
                {gameMode==="snakes"&&adminAccess&&username.trim().toLowerCase()==="songpon" ? <SnakesLaddersGame privateTest key={username+":"+sparksSessionId+":snakes"} username={username} sessionId={sparksSessionId}/> : gameMode==="fruit" ? <FruitMatchGame key={username+":"+sparksSessionId+":fruit"} username={username} sessionId={sparksSessionId}/> : gameMode==="fifteen" ? <FifteenPuzzleGame key={username+":"+sparksSessionId+":fifteen"} username={username} sessionId={sparksSessionId}/> : gameMode==="crab" ? <CrabColorMemoryGame key={username+":"+sparksSessionId+":crab"} username={username} sessionId={sparksSessionId}/> : gameMode==="angel" ? <AngelNumberGame key={username+":"+sparksSessionId+":angel"} username={username} sessionId={sparksSessionId} adminAccess={adminAccess} balance={account.balance}/> : null}
              </>}
        </section> : null}
        {view === "overview" && walletLoaded ? <MemberJourney key={username + ":" + sparksSessionId + ":" + account.memberYear} earned={account.memberYearEarned} year={account.memberYear} displayName={displayName || username} balance={account.balance} rewardOrders={account.rewardOrders} username={username} sessionId={sparksSessionId} birthdayDate={account.birthdayDate} birthdayMMDD={account.birthdayMMDD} birthdayClaimed2026At={account.birthdayClaimed2026At}/> : null}
        {view !== "overview" && view !== "admin" && view !== "games" && walletLoaded ? <section className="qa-sparks-membership qa-sparks-wallet-strip" aria-label="ยอด Sparks ของคุณ"><SparksWalletSummary balance={account.balance} rewardOrders={account.rewardOrders} compact/></section> : null}
        {(view==="overview"||view==="quests")?<div className={view==="overview"?"qa-premium-unified-center":"qa-premium-top-shell"} data-premium-overview={view==="overview"?"true":"false"}>
        {(view === "overview" || view === "quests") ? <section className="qa-sparks-compact-section qa-sparks-quest-center" aria-label="Quest Center">
          <div className="qa-sparks-compact-header"><h2><SparksIcon name="calendar" size={26}/> Quest Center</h2><span>ทำภารกิจ รับ Sparks เพิ่มทุกวัน</span>{view==="overview"?<button type="button" className="qa-premium-more" onClick={()=>setView("quests")}>ดูภารกิจทั้งหมด ›</button>:<span>{1+Number(dailyQuestVisible)+Number(profileQuestVisible)+Number(christmasQuestVisible)+Number(finalCollectionQuestVisible)+welcomePending} Quests</span>}</div>
          <div className="qa-sparks-mini-grid qa-sparks-quest-grid">
            {dailyQuestVisible ? (questToday >= "2026-12-01" ? <DecemberCheckinQuest key={username+":"+sparksSessionId} username={username} sessionId={sparksSessionId} claimedDays={account.dailyCheckinDecemberClaimedDays || []} loaded={walletLoaded}/> : <DailyCheckinQuest username={username} sessionId={sparksSessionId}
              claimedDays={account.dailyCheckinClaimedDays || []} claimedDaysPhase2={account.dailyCheckinPhase2ClaimedDays || []}
              loaded={walletLoaded}/>) : null}
            {profileQuestVisible ? <ProfileMakeoverQuest username={username} claimedAt={account.profileMakeoverClaimedAt} loaded={walletLoaded}/> : null}
            <QALottery username={username} sessionId={sparksSessionId} balance={account.balance} loaded={walletLoaded}/>
            {finalCollectionQuestVisible ? <a href="/games/final-collection/index.html" className="qa-sparks-mini-item" data-quest-item="final-collection-2026" aria-label="The Final Collection 2026 · สะสม 9 ไอเทมเพื่อโอน Sparks ข้ามปี" style={{textDecoration:"none"}}>
              <span className="qa-sparks-mini-art" style={{background:"linear-gradient(145deg,#284c39,#102b21)",borderColor:"#d8b266"}}><img alt="" src="/games/final-collection/relic.svg" style={{width:"96%",height:"96%",objectFit:"contain"}}/></span>
              <strong className="qa-sparks-mini-name">The Final Collection</strong>
              <span className="qa-sparks-mini-value">1 Spark/ไอเทม</span>
              <span className="qa-sparks-mini-hint">15–30 ธ.ค. · โอนคะแนนข้ามปี</span>
            </a> : null}
            {/* Christmas event uses the authenticated full-page game. */}
            {christmasQuestVisible ? <a href="/games/christmas-lucky-draw/index.html" className="qa-sparks-mini-item qa-sparks-christmas-event-item" data-quest-item="christmas-lucky-draw" aria-label="เปิด Christmas Lucky Draw · 2 Sparks ต่อใบ · รับ 100 Sparks" style={{textDecoration:"none"}}>
              <span className="qa-sparks-mini-art" style={{background:"linear-gradient(145deg,#9c263e,#39101d)",borderColor:"#d8b266"}}><img alt="" src="/games/christmas-lucky-draw/gift.svg" style={{width:"80%",height:"80%",objectFit:"contain"}}/><span className="qa-sparks-mini-corner">2</span></span>
              <strong className="qa-sparks-mini-name">Christmas Lucky Draw</strong>
              <span className="qa-sparks-mini-value">2 Sparks/ใบ</span>
              <span className="qa-sparks-mini-hint">1–25 ธ.ค. · รับ 100 Sparks</span>
            </a> : null}
            {walletLoaded && isWelcomeQuestOpen() && !account.firstLogin ? <article className="qa-sparks-welcome-quest">
              <span className="label">SPECIAL QUEST · UNTIL 25 DEC</span>
              <strong>Welcome Fruit Reward</strong>
              <p>เลือกผลไม้รับ Sparks ต้อนรับ 100–1,000 คะแนน · รับได้ครั้งเดียว</p>
              <button type="button" onClick={() => window.dispatchEvent(
                new CustomEvent(SPARKS_WELCOME_OPEN_EVENT,{detail:{quest:"fruit"}})
              )}>เลือกผลไม้</button>
            </article> : null}
            {walletLoaded && isWelcomeQuestOpen() && !account.sparkJourney2026 ? <article className="qa-sparks-welcome-quest">
              <span className="label">SPECIAL QUEST · UNTIL 25 DEC</span>
              <strong>The Spark Journey</strong>
              <p>เลือก 1 ใน 5 วิธีเดินทางไป Spark Land สุ่มรับ 150–800 คะแนน · 1 สิทธิ์</p>
              <button type="button" onClick={() => window.dispatchEvent(
                new CustomEvent(SPARKS_WELCOME_OPEN_EVENT,{detail:{quest:"journey"}})
              )}>เลือกการเดินทาง</button>
            </article> : null}
          </div>
        </section> : null}
        {view==="overview"?<section className="qa-sparks-panel qa-premium-unified-rewards" aria-label="Reward Center"><div className="qa-premium-reward-heading"><h2><SparksIcon name="gift" size={26}/> Reward Center</h2><p className="qa-sparks-reward-tagline">แลกรางวัลสุดพิเศษด้วย Sparks</p></div><div className="qa-sparks-shop-filters" role="group" aria-label="หมวดหมู่รางวัล">{[["all","ทั้งหมด"],["food","อาหาร & เครื่องดื่ม"],["entertainment","บันเทิง"],["lifestyle","ไลฟ์สไตล์"],["boost","บูสต์ & ไอเทม"]].map(([id,label])=><button type="button" key={id} aria-pressed={rewardCategory===id} onClick={()=>setRewardCategory(id)}>{label}</button>)}<button type="button" className="qa-premium-featured" aria-pressed={rewardCategory==="featured"} onClick={()=>setRewardCategory("featured")}>รางวัลเด่น</button></div><div className="qa-sparks-mini-grid qa-sparks-reward-grid" data-reward-category={rewardCategory}><ButterbearRewardItem username={username} sessionId={sparksSessionId} balance={account.balance} tier={getSparksMemberLevel(account.memberYearEarned).current} year={account.memberYear}/><TypingReliefRewardCard username={username} sessionId={sparksSessionId} balance={account.balance} owned={account.typingReliefOwned} loaded={walletLoaded}/><QaAutoPassRewardCard username={username} sessionId={sparksSessionId} balance={account.balance} owned={account.autoPassOwned} freeClaimedAt={account.autoPassFreeClaimedAt} loaded={walletLoaded}/><TrueMoneyReward mode="reward" username={username} sessionId={sparksSessionId} balance={account.balance} loaded={walletLoaded}/><AnnouncementShieldItem mode="reward" username={username} sessionId={sparksSessionId} balance={account.balance}/><SpecialRewardCenter mode="reward" username={username} sessionId={sparksSessionId} balance={account.balance} loaded={walletLoaded}/><MiningBoostCard username={username} sessionId={sparksSessionId}/></div></section>
        :null}
        </div>:null}
        {view==="overview"?<SparksTransfer username={username} sessionId={sparksSessionId} active={active&&sparksAllowed}/>:null}
        {view === "overview" || view === "quests" || view === "games" ? null : view === "rewards" ? <section className="qa-sparks-panel qa-sparks-single"><div className="qa-premium-reward-heading"><h2><SparksIcon name="gift" size={26}/> Reward Center</h2><p className="qa-sparks-reward-tagline">แลกรางวัลสุดพิเศษด้วย Sparks</p></div><div className="qa-sparks-shop-filters" role="group" aria-label="หมวดหมู่รางวัล">{[["all","ทั้งหมด"],["food","อาหาร & เครื่องดื่ม"],["entertainment","บันเทิง"],["lifestyle","ไลฟ์สไตล์"],["boost","บูสต์ & ไอเทม"]].map(([id,label])=><button type="button" key={id} aria-pressed={rewardCategory===id} onClick={()=>setRewardCategory(id)}>{label}</button>)}<button type="button" className="qa-premium-featured" aria-pressed={rewardCategory==="featured"} onClick={()=>setRewardCategory("featured")}>รางวัลเด่น</button></div><div className="qa-sparks-mini-grid qa-sparks-reward-grid" data-reward-category={rewardCategory}><ButterbearRewardItem username={username} sessionId={sparksSessionId} balance={account.balance} tier={getSparksMemberLevel(account.memberYearEarned).current} year={account.memberYear}/><TypingReliefRewardCard username={username} sessionId={sparksSessionId} balance={account.balance} owned={account.typingReliefOwned} loaded={walletLoaded}/><QaAutoPassRewardCard username={username} sessionId={sparksSessionId} balance={account.balance} owned={account.autoPassOwned} freeClaimedAt={account.autoPassFreeClaimedAt} loaded={walletLoaded}/><TrueMoneyReward mode="reward" username={username} sessionId={sparksSessionId} balance={account.balance} loaded={walletLoaded}/><AnnouncementShieldItem mode="reward" username={username} sessionId={sparksSessionId} balance={account.balance}/><SpecialRewardCenter mode="reward" username={username} sessionId={sparksSessionId} balance={account.balance} loaded={walletLoaded}/><MiningBoostCard username={username} sessionId={sparksSessionId}/></div></section>
        : view === "items" ? <section className="qa-sparks-panel qa-sparks-single qa-sparks-items-panel" data-inventory-clock={itemClock}>
          <h2><SparksIcon name="package"/> My Items</h2>
          <p className="qa-sparks-items-description">เลือกดู Item ตามสถานะ โดยรายการที่ใช้แล้วหรือหมดอายุจะเก็บไว้ในประวัติ ไม่ลบข้อมูลย้อนหลัง</p>
          <div className="qa-sparks-items-toolbar">
            <span>รายการทั้งหมดเก็บไว้ตามสถานะ ไม่มีการลบประวัติ</span>
            <button type="button" onClick={()=>window.dispatchEvent(new Event("qa:sparks-items-refresh"))}>
              รีเฟรชสถานะ Item
            </button>
          </div>
          <div className="qa-sparks-items-tabs" role="group" aria-label="เลือกสถานะ My Items">
            {([["available","พร้อมใช้งาน"],["processing","กำลังดำเนินการ"],["history","ประวัติ Item"]] as const).map(([key,label])=>
              <button key={key} type="button" aria-pressed={itemShelf===key} className={itemShelf===key?"active":""}
                onClick={()=>setItemShelf(key)}>{label}</button>)}
          </div>
          <div className="qa-sparks-mini-grid qa-sparks-inventory-grid" data-item-shelf={itemShelf}>
            {itemShelf==="available"&&walletLoaded&&account.typingReliefOwned>0
              ?<TypingReliefRewardCard mode="inventory" username={username} sessionId={sparksSessionId}
                  balance={account.balance} owned={account.typingReliefOwned} loaded={walletLoaded}/>:null}
            {itemShelf==="available"&&walletLoaded&&account.autoPassOwned>0
              ?<QaAutoPassRewardCard mode="inventory" username={username} sessionId={sparksSessionId}
                  balance={account.balance} owned={account.autoPassOwned}
                  freeClaimedAt={account.autoPassFreeClaimedAt} loaded={walletLoaded}/>:null}
            <MiningBoostCard mode="inventory" username={username} sessionId={sparksSessionId}/>
            <AnnouncementShieldItem mode="inventory" username={username} sessionId={sparksSessionId} balance={account.balance} inventoryFilter={itemShelf}/>
            <TrueMoneyReward mode="inventory" username={username} sessionId={sparksSessionId} balance={account.balance}
              loaded={walletLoaded} hasOtherItems={true} inventoryFilter={itemShelf}/>
            <SpecialRewardCenter mode="inventory" username={username} sessionId={sparksSessionId}
              balance={account.balance} loaded={walletLoaded} hasOtherItems={true} inventoryFilter={itemShelf}/>
            <LotteryTicketInventory username={username} sessionId={sparksSessionId} loaded={walletLoaded}
              inventoryFilter={itemShelf}/>
          </div>
          <div className="qa-sparks-items-state-empty" role="status">
            {itemShelf==="available"?"ยังไม่มี Item ที่พร้อมใช้งาน":
              itemShelf==="processing"?"ไม่มี Item ที่กำลังดำเนินการ":"ยังไม่มีประวัติ Item ในหมวดนี้"}
          </div>
        </section>
        : view === "history" ? <section className="qa-sparks-panel qa-sparks-single"><h2><SparksIcon name="clock"/> History</h2><SparksHistory history={account.history} large/></section>
        : adminAccess ? <div>
          {/* Visibility is owner-role gated here. Server validates the real QA session or verified Supabase Auth on every action. */}
          <SparksAdminPanel key={username + ":" + sparksSessionId} actorUsername={username} sessionId={sparksSessionId} ownAccount={ownAccountSnapshot} active={active}
            accountMigration={username.trim().toLowerCase()==="songpon" && import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY !== "1"
              ? <SparksQaCredentialMigration actorUsername={username} sessionId={adminSessionId} syncSessionId={sparksSessionId}/> : null}/>
        </div> : null}
      </div>
    </div>
    {username && active && import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY !== "1"
      ? <SparksWelcomeQuests key={username+":"+sparksSessionId}
          username={username} sessionId={sparksSessionId} /> : null}
  </main>;
}

