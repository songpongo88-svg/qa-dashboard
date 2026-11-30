import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getSparksAccount } from "./qaSparksStore";
import DecemberCheckinQuest from "./DecemberCheckinQuest";

export const DAILY_CHECKIN_EVENT = Object.freeze({
  id: "daily-checkin-nov-2026", start: "2026-11-09", end: "2026-11-22",
  pointsPerDay: 50, days: 14, maxPoints: 700,
});
export const DAILY_CHECKIN_PHASE_2 = Object.freeze({
  id: "daily-checkin-nov-2026-phase-2", start: "2026-11-23", end: "2026-11-30",
  pointsPerDay: 50, days: 8, maxPoints: 550,
  specialDay: 24, specialPoints: 200,
});
export const CHECKIN_DAYS = Array.from({ length: 14 }, (_, index) => index + 9);
export const CHECKIN_PHASE_2_DAYS = Array.from({ length: 8 }, (_, index) => index + 23);
export function checkinRewardForDay(day: number, phase: 1 | 2 = 1): number {
  return phase === 2 && day === DAILY_CHECKIN_PHASE_2.specialDay
    ? DAILY_CHECKIN_PHASE_2.specialPoints : DAILY_CHECKIN_EVENT.pointsPerDay;
}
export function checkinActivePhase(today: string): 1 | 2 {
  return today >= DAILY_CHECKIN_PHASE_2.start ? 2 : 1;
}

export function bangkokQuestToday(now = new Date()) {
  const date = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Bangkok",
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (part: string) => date.find((item) => item.type === part)?.value || "";
  return get("year") + "-" + get("month") + "-" + get("day");
}
export function checkinDayKey(day: number) {
  return "2026-11-" + String(day).padStart(2, "0");
}
export function checkinStatus(day: number, today: string, claimed: readonly number[]) {
  if (claimed.includes(day)) return "claimed" as const;
  const date = checkinDayKey(day);
  return date < today ? "missed" as const : date > today ? "future" as const : "today" as const;
}

type ClaimResult = {
  updated: boolean; alreadyClaimed?: boolean; questId: string; questDate: string; amount?: number;
  claimedDays: number[]; balance: number; memberYearEarned: number;
};
type Props = {
  username: string; sessionId: string; claimedDays: number[]; claimedDaysPhase2?: number[];
  loaded: boolean;
  autoOpen?: boolean;
  hideTrigger?: boolean;
};

function CalendarBadge({ size = 34 }: { size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 48 48" fill="none">
    <rect x="5" y="8" width="38" height="35" rx="9" fill="#FFF9F1" stroke="#CA8CDA" strokeWidth="2.5"/>
    <path d="M6.5 20h35" stroke="#CA8CDA" strokeWidth="2.5"/>
    <path d="M15 5v10M33 5v10" stroke="#A45DC9" strokeWidth="4" strokeLinecap="round"/>
    <path d="m16 31 6 5 11-11" stroke="#2EAE75" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

export default function DailyCheckinQuest({ username, sessionId, claimedDays, claimedDaysPhase2 = [], loaded, autoOpen = false, hideTrigger = false }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverDays, setServerDays] = useState<{ username: string; questId: string; days: number[] }[]>([]);
  const [today, setToday] = useState(() => bangkokQuestToday());
  const [viewPhase, setViewPhase] = useState<1 | 2>(() => checkinActivePhase(bangkokQuestToday()));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [modalTheme, setModalTheme] = useState({accent:"#7e22ce", dark:"#581c87",soft:"#faf5ff"});
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLElement>(null);
  const busyRef = useRef(busy);
  const autoOpenedRef = useRef(false);
  busyRef.current = busy;
  const event = viewPhase === 1 ? DAILY_CHECKIN_EVENT : DAILY_CHECKIN_PHASE_2;
  const phaseDays = viewPhase === 1 ? CHECKIN_DAYS : CHECKIN_PHASE_2_DAYS;
  const persistedDays = viewPhase === 1 ? claimedDays : claimedDaysPhase2;
  const validServerDays = serverDays.find((claim) => claim.username === username && claim.questId === event.id)?.days || [];
  const saved = [...new Set([...persistedDays, ...validServerDays])]
    .filter((n) => Number.isInteger(n) && phaseDays.includes(n)).sort((a, b) => a - b);
  const claimedCount = loaded ? saved.length : 0;
  const claimedSparks = saved.reduce((total,day)=>total + checkinRewardForDay(day,viewPhase),0);
  const upcoming = today < event.start;
  const finished = today > event.end;
  const currentDay = Number(today.slice(-2));
  const status = upcoming ? "เตรียมเปิดกิจกรรม" : finished ? "กิจกรรมสิ้นสุดแล้ว" : saved.includes(currentDay) ? "รับรางวัลวันนี้แล้ว" : "เช็กอินวันนี้ได้";
  // The short item label stays compact; full quest status is available in the calendar dialog.
  const statusClass = upcoming ? "upcoming" : finished ? "finished" : "live";
  const previousDateRef = useRef(today);
  useEffect(() => {
    if (previousDateRef.current !== today) {
      previousDateRef.current = today;
      if (today === DAILY_CHECKIN_PHASE_2.start) setViewPhase(2);
    }
  }, [today]);

  // The login prompt opens at most once per authenticated component mount.
  // Do not compete with the first-login fruit reward or another active dialog.
  useEffect(() => {
    if (!autoOpen || !loaded || !username || !sessionId || autoOpenedRef.current ||
        upcoming || finished || saved.includes(currentDay)) return;
    const tryOpen = () => {
      if (autoOpenedRef.current || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      // Recheck the local Thai date before opening if the tab stayed open overnight.
      if (bangkokQuestToday() !== today) { setToday(bangkokQuestToday()); return; }
      autoOpenedRef.current = true;
      openDetails();
    };
    const timer = window.setInterval(tryOpen, 600);
    tryOpen();
    return () => window.clearInterval(timer);
  }, [autoOpen, loaded, username, sessionId, upcoming, finished, currentDay, today, saved.includes(currentDay)]);


  useEffect(() => {
    if (!open) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const refreshToday = () => setToday(bangkokQuestToday());
    const id = window.setInterval(refreshToday, 30000);
    window.addEventListener("focus", refreshToday);
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) setOpen(false);
      if (event.key !== "Tab" || !modalRef.current) return;
      const items = [...modalRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'
      )];
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault(); items[items.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault(); items[0].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refreshToday);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = oldOverflow;
      trigger.current?.focus();
    };
  }, [open]);
  const openDetails = () => {
    if (trigger.current) {
      const theme = window.getComputedStyle(trigger.current);
      setModalTheme({
        accent: theme.getPropertyValue("--sparks-accent").trim() || "#7e22ce",
        dark: theme.getPropertyValue("--sparks-dark").trim() || "#581c87",
        soft: theme.getPropertyValue("--sparks-soft").trim() || "#faf5ff",
      });
    }
    setToday(bangkokQuestToday());
    setViewPhase(checkinActivePhase(bangkokQuestToday()));
    setMessage(""); setError(""); setOpen(true);
  };
  const claim = async (day: number) => {
    const currentDate = bangkokQuestToday();
    setToday(currentDate);
    if (!loaded || !sessionId || !username || busy || currentDate < event.start || currentDate > event.end ||
        checkinStatus(day, currentDate, saved) !== "today" || !phaseDays.includes(day)) return;
    setBusy(true);
    setError(""); setMessage("");
    try {
      const response = await fetch("/api/sparks-admin", {
        method: "POST", headers: { "content-type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          action: "claim-daily-checkin", actorUsername: username, sessionId,
          questDate: checkinDayKey(day),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(String(result.error || "ระบบไม่สามารถบันทึกเช็กอินได้"));
      const data = result as ClaimResult;
      setServerDays((previous) => [
        ...previous.filter((item) => item.username !== username || item.questId !== (data.questId || event.id)),
        { username, questId: data.questId || event.id, days: data.claimedDays },
      ]);
      setMessage(data.alreadyClaimed
        ? "คุณได้รับรางวัลของวันนี้ไปแล้ว ไม่ได้เพิ่มคะแนนซ้ำ"
        : "เช็กอินสำเร็จ! ได้รับ +" + (data.amount ?? checkinRewardForDay(day, viewPhase))
          + " QA Sparks บันทึกใน History และ Member Level แล้ว");
      window.dispatchEvent(new Event("qa:sparks-updated"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "ไม่สามารถรับรางวัลได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  };
  return <>
    {!hideTrigger && <button type="button" ref={trigger} className="qa-sparks-mini-item qa-sparks-mini-item--daily" data-quest-item="daily-checkin"
      aria-haspopup="dialog" aria-expanded={open} aria-label={"เปิด Daily Check-in · +50 Sparks ต่อวัน · " + status} onClick={openDetails}>
      <span className="qa-sparks-mini-art qa-sparks-mini-art--daily">
        <span className="qa-sparks-quest-big-calendar"><CalendarBadge size={76}/></span>
        <span className="qa-sparks-mini-corner">+50</span>
      </span>
      <strong className="qa-sparks-mini-name">Daily Check-in</strong>
      <span className="qa-sparks-mini-value">+50 Sparks/วัน</span>
      <span className="qa-sparks-mini-hint">{viewPhase === 1 ? "9–22 พ.ย." : "23–30 พ.ย. · Phase 2"}</span>
    </button>}

    {open && typeof document !== "undefined" ? createPortal(
      <div className="qa-sparks-checkin-backdrop" style={{
        "--sparks-accent": modalTheme.accent, "--sparks-dark": modalTheme.dark,
        "--sparks-soft": modalTheme.soft,
      } as React.CSSProperties} onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) setOpen(false);
      }}>
        <section ref={modalRef} className="qa-sparks-checkin-modal" role="dialog" aria-modal="true" aria-labelledby="qa-checkin-title" aria-describedby="qa-checkin-summary">
          <button className="qa-sparks-checkin-close" ref={closeButton} type="button" aria-label="ปิดรายละเอียด Daily Check-in"
            onClick={() => { if (!busy) setOpen(false); }} disabled={busy}>×</button>
          <div className="qa-sparks-checkin-hero">
            <span className="qa-sparks-checkin-hero-badge">✦ QA SPARKS QUEST · LIMITED EVENT</span>
            <div className="qa-sparks-checkin-hero-flex">
              <div className="qa-sparks-checkin-hero-icon"><CalendarBadge size={88}/></div>
              <div>
                <h2 id="qa-checkin-title">Daily Check-in {viewPhase === 2 ? "· Phase 2" : ""}</h2>
                <p id="qa-checkin-summary">เช็กอินทุกวันที่สะดวก กดรับด้วยตัวเอง วันละ 50 Sparks{viewPhase === 2 ? " · 24 พ.ย. รับพิเศษ 200 Sparks" : ""}</p>
                <span className="qa-sparks-checkin-event-dates">{viewPhase === 1 ? "9–22" : "23–30"} พ.ย. 2026 · เวลาไทย (UTC+7)</span>
              </div>
            </div>
          </div>
          <div className="qa-sparks-checkin-body">
            <div className="qa-sparks-checkin-stats">
              <div><span>รางวัลปกติต่อวัน</span><strong>+50 <small>Sparks</small></strong>{viewPhase === 2 ? <small className="qa-checkin-special-stats">24 พ.ย. +200</small> : null}</div>
              <div><span>รับแล้ว</span><strong>{loaded ? claimedCount : "—"} <small>/ {event.days} วัน</small></strong></div>
              <div><span>คะแนนที่ได้รับ</span><strong>{loaded ? claimedSparks : "—"} <small>/ {event.maxPoints} Sparks</small></strong></div>
            </div>
            <div className="qa-sparks-checkin-phase-switch" aria-label="เลือกรอบกิจกรรม Daily Check-in">
              <button type="button" aria-pressed={viewPhase===1} onClick={()=>{setViewPhase(1);setMessage("");setError("");}}>
                Phase 1 · 9–22 พ.ย.
              </button>
              <button type="button" aria-pressed={viewPhase===2} onClick={()=>{setViewPhase(2);setMessage("");setError("");}}>
                Phase 2 · 23–30 พ.ย.
              </button>
            </div>
            <div className="qa-sparks-checkin-calendar-head">
              <div><h3>ปฏิทินเช็กอิน</h3><span>พฤศจิกายน 2026 · เลือกรับรางวัลจากช่องวันที่ปัจจุบันเท่านั้น</span></div>
              <span className={"qa-sparks-quest-state " + statusClass}>{status}</span>
            </div>
            <div className="qa-sparks-checkin-calendar" aria-label={"ปฏิทินเช็กอิน " + (viewPhase===1 ? "9 ถึง 22" : "23 ถึง 30") + " พฤศจิกายน 2026"}>
              {["จ.","อ.","พ.","พฤ.","ศ.","ส.","อา."].map((day) =>
                <span key={day} className="qa-sparks-checkin-weekday">{day}</span>)}
              {phaseDays.map((day) => {
                const dayStatus = checkinStatus(day, today, saved);
                const isSpecial = viewPhase === 2 && day === DAILY_CHECKIN_PHASE_2.specialDay;
                const reward = checkinRewardForDay(day,viewPhase);
                const isToday = dayStatus === "today";
                const canClaim = loaded && Boolean(username && sessionId) && isToday && !busy;
                return <button key={day} type="button"
                  className={"qa-sparks-checkin-day " + dayStatus + (isSpecial ? " special-day" : "")}
                  title={(isSpecial ? "วันลอยกระทง · " : "") + (dayStatus === "claimed" ? "รับรางวัลแล้ว " + reward + " Sparks" : dayStatus === "missed" ? "พลาดแล้ว รับย้อนหลังไม่ได้" : isToday ? "รับ " + reward + " Sparks วันนี้" : "ยังไม่ถึงวันที่รับรางวัล")}
                  aria-label={"วันที่ " + day + " พฤศจิกายน 2026" + (isSpecial ? " วันลอยกระทงพิเศษ 200 Sparks" : "") + ", " + (dayStatus === "claimed" ? "รับรางวัลแล้ว" : dayStatus === "missed" ? "พลาดแล้ว" : isToday ? "กดรับรางวัล " + reward + " Sparks" : "ยังไม่เปิด")}
                  disabled={!canClaim}
                  onClick={() => void claim(day)}>
                  <span className="qa-sparks-checkin-day-num">{day}</span>
                  {isSpecial ? <span className="qa-sparks-checkin-special-label">วันลอยกระทง</span> : null}
                  <span className="qa-sparks-checkin-day-points">{dayStatus === "claimed" ? "✓ ได้รับแล้ว"
                    : dayStatus === "missed" ? "พลาด" : isToday ? busy ? "กำลังรับ..." : "รับ +" + reward : "+" + reward}</span>
                  {isSpecial ? <span className="qa-sparks-checkin-special-amount">+200 Sparks</span> :
                    <span className="qa-sparks-checkin-day-symbol" aria-hidden="true">{dayStatus === "claimed" ? "✓" : dayStatus === "missed" ? "×" : isToday ? "✦" : "○"}</span>}
                </button>;
              })}
            </div>
            {loaded && !upcoming && !finished && checkinStatus(currentDay, today, saved) === "today" ?
              <button type="button" className="qa-sparks-checkin-claim-primary" disabled={!sessionId || busy}
                onClick={() => void claim(currentDay)}>
                {busy ? "กำลังบันทึก..." : "รับ " + checkinRewardForDay(currentDay,viewPhase) + " Sparks วันนี้"}
              </button> : null}
            <div className="qa-sparks-checkin-legend">
              <span><i className="claimed"/> รับแล้ว</span><span><i className="today"/> รับได้วันนี้</span>
              <span><i className="missed"/> พลาดแล้ว</span><span><i className="future"/> ยังไม่เปิด</span>
            </div>
            {message ? <p role="status" className="qa-sparks-checkin-success">{message}</p> : null}
            {error ? <p role="alert" className="qa-sparks-checkin-error">{error}</p> : null}
            {!loaded ? <p role="status" className="qa-sparks-checkin-note">กำลังตรวจสอบข้อมูล Sparks กรุณารอโหลดบัญชีให้เสร็จ</p> : null}
            <div className="qa-sparks-checkin-rules">
              <h3>กติกาการรับรางวัล</h3>
              <p>กดที่ช่องวันที่ปัจจุบันเพื่อรับ 50 Sparks วันละ 1 ครั้ง ไม่มีการแจกคะแนนอัตโนมัติ</p>
              {viewPhase === 2 ? <p className="qa-sparks-checkin-special-note">พิเศษวันลอยกระทง 24 พฤศจิกายน 2026 รับ 200 Sparks แทน 50 Sparks (รับได้ครั้งเดียวในวันนั้น)</p> : null}
              <p>หากไม่ได้เข้ามาเช็กอินในวันใด วันนั้นจะพลาดถาวร ไม่สามารถรับย้อนหลังหรือล่วงหน้าได้ แต่ยังรับของวันต่อไปได้ตามปกติ</p>
              <p>รางวัลจะเพิ่มในยอด Sparks, History และคะแนนสะสม Member Level เมื่อบันทึกสำเร็จ</p>
            </div>
          </div>
        </section>
      </div>, document.body) : null}
  </>;
}


// Mounted once after a successful QA Dashboard login, independently of the QA Sparks tab.
// Wallet eligibility is read through the existing shared/cached store; no polling reads.
export function DailyCheckinLoginPrompt({ username, sessionId }: { username: string; sessionId: string }) {
  const [account, setAccount] = useState<{ username: string; days: number[]; daysPhase2: number[]; decemberDays: number[] } | null>(null);
  useEffect(() => {
    let active = true;
    setAccount(null);
    if (!username || !sessionId) return () => { active = false; };
    const today = bangkokQuestToday();
    if (today < DAILY_CHECKIN_EVENT.start || today > "2026-12-31")
      return () => { active = false; };
    void getSparksAccount(username, { historyLimit: 0, sessionId }).then((wallet) => {
      if (active) setAccount({ username, days: wallet.dailyCheckinClaimedDays || [],
        daysPhase2: wallet.dailyCheckinPhase2ClaimedDays || [], decemberDays: wallet.dailyCheckinDecemberClaimedDays || [] });
    }).catch((error) => {
      // Never present a reward claim without verified eligibility.
      console.warn("Unable to verify daily check-in eligibility", error);
    });
    return () => { active = false; };
  }, [username, sessionId]);
  if (!account || account.username !== username) return null;
  if (bangkokQuestToday() >= "2026-12-01") return bangkokQuestToday() <= "2026-12-31" ? <DecemberCheckinQuest key={username+":"+sessionId} username={username} sessionId={sessionId} claimedDays={account.decemberDays} loaded autoOpen hideTrigger/> : null;
  return <DailyCheckinQuest username={username} sessionId={sessionId} claimedDays={account.days}
    claimedDaysPhase2={account.daysPhase2} loaded autoOpen hideTrigger />;
}
