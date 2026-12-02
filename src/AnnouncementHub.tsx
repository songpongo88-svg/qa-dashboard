import DateTime24Input from './DateTime24Input';
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import AnnouncementDetail, { announcementDetailUrl, type AnnouncementReaderUser } from "./AnnouncementDetail";
import {
  deleteStoredAnnouncement,
  subscribeAnnouncementReceipts,
  subscribeStoredAnnouncements,
  upsertAnnouncementReceipt,
  upsertStoredAnnouncement,
  type AnnouncementMedia,
  type AnnouncementMediaType,
  type AnnouncementPriority,
  type AnnouncementReceipt,
  type AnnouncementTickerMode,
  type StoredAnnouncement,
} from "./announcementStore";
import "./announcementTicker.css";
import { SparkQuestAnnouncementPopup, SparkQuestAnnouncementInbox } from "./SparkQuestAnnouncement";
import { FinalCollectionAnnouncementSlot, FinalCollectionAnnouncementInbox, startFinalCollectionFromAnnouncement } from "./FinalCollectionAnnouncement";
import { THANK_YOU_SUPPORT_ANNOUNCEMENT_ID, thankYouSupportAnnouncementFor } from "./thankYouSupport2026.mjs";

type HubUser = {
  username: string;
  displayName: string;
  role: string;
  agentName?: string;
  teamName?: string;
  email?: string;
  sessionId?: string;
};

type AnnouncementHubProps = {
  currentUser: HubUser;
  users: HubUser[];
  shortcutVisible: boolean;
  onOpenShortcut: () => void;
  onNavigateToSparks: () => void;
};

type HubView = "inbox" | "control" | "analytics";
type PopupDeliveryKind = "legacy" | "immediate" | "reminder";

const ROLE_OPTIONS = [
  "Admin Live Chat",
  "Virtual Rider",
  "Senior",
  "Supervisor",
  "Quality Assurance",
];

const CATEGORY_OPTIONS = [
  "General",
  "QA Update",
  "Process Update",
  "System Maintenance",
  "Coaching",
  "Schedule / OT",
  "Urgent Notice",
];

const CATEGORY_LABELS: Record<string, string> = {
  General: "ทั่วไป",
  "QA Update": "อัปเดต QA",
  "Process Update": "อัปเดตขั้นตอนการทำงาน",
  "System Maintenance": "แจ้งปิดปรับปรุงระบบ",
  Coaching: "Coaching",
  "Schedule / OT": "ตารางงาน / OT",
  "Urgent Notice": "ประกาศเร่งด่วน",
};

const PRIORITY_LABELS: Record<AnnouncementPriority, string> = {
  Normal: "ปกติ",
  Important: "สำคัญ",
  Urgent: "เร่งด่วน",
};

const TICKER_MODE_OPTIONS: Array<{
  value: AnnouncementTickerMode;
  label: string;
  detail: string;
}> = [
  { value: "scroll", label: "วิ่งต่อเนื่อง", detail: "เหมาะกับประกาศยาวหรือหลายข้อความ" },
  { value: "static", label: "ข้อความนิ่ง", detail: "เหมาะกับข้อความสั้นที่ต้องการเน้น" },
  { value: "rotate", label: "สลับข้อความ", detail: "เหมาะเมื่อมีหลายประกาศพร้อมกัน" },
];

const TICKER_TEXT_COLORS = [
  { value: "#33264B", label: "ม่วงเข้ม" },
  { value: "#6D28D9", label: "ม่วง" },
  { value: "#0369A1", label: "น้ำเงิน" },
  { value: "#047857", label: "เขียว" },
  { value: "#C2410C", label: "ส้ม" },
  { value: "#BE123C", label: "แดง" },
  { value: "#111827", label: "ดำ" },
  { value: "#FFFFFF", label: "ขาว" },
];

const STATUS_LABELS: Record<string, string> = {
  Active: "กำลังแสดง",
  Scheduled: "ตั้งเวลาแล้ว",
  Expired: "หมดเวลา",
  Archived: "เก็บถาวร",
};

const SESSION_SNOOZE_KEY = "qa-announcement-session-snooze-v1";

function normalize(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function splitTickerText(value: unknown) {
  return String(value || "")
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);
}

function canManageAnnouncements(user: HubUser) {
  return normalize(user.role) === "quality assurance";
}

// Subscriptions only hide optional, ordinary Announcement popups.
// Required acknowledgements, important notices, safety and maintenance remain visible.
export function announcementShieldMaySuppress(item: StoredAnnouncement){
 return item.priority==="Normal" && item.actionRequired!=="Acknowledge"
   && item.popupMode!=="Until Acknowledged"
   && item.category!=="System Maintenance" && item.category!=="Urgent Notice";
}

function localDateTimeInput(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function formatDateTime(value: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function localDatePart(value: string) {
  const raw = String(value || "").trim();
  const direct = /^(\d{4}-\d{2}-\d{2})(?:T\d{0,2}:?\d{0,2})?$/.exec(raw);
  if (direct) return direct[1];
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? "" : localDateTimeInput(date).slice(0, 10);
}

function localTimePart(value: string) {
  const raw = String(value || "").trim();
  const direct = /^(?:\d{4}-\d{2}-\d{2})?T(\d{0,2}:?\d{0,2})$/.exec(raw);
  if (direct) return direct[1];
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? "" : localDateTimeInput(date).slice(11, 16);
}

function typedTime(value: string) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, 4);
  return digits.length >= 3
    ? `${digits.slice(0, 2)}:${digits.slice(2)}`
    : digits;
}

function isValidTime(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return false;
  return Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

function joinLocalDateTime(date: string, time: string) {
  return `${date || ""}T${time || ""}`;
}

function formatThaiSchedule(dateValue: string, timeValue: string) {
  const date = new Date(`${dateValue}T00:00`);
  if (Number.isNaN(date.getTime())) return "ยังไม่ได้เลือกวันที่";
  const dateLabel = new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
  return `${dateLabel} เวลา ${timeValue || "--:--"} น.`;
}

function formatThaiDailySchedule(
  startDateValue: string,
  endDateValue: string,
  timeValue: string
) {
  const formatDate = (value: string) => {
    const date = new Date(`${value}T00:00`);
    if (Number.isNaN(date.getTime())) return "ยังไม่ได้เลือกวันที่";
    return new Intl.DateTimeFormat("th-TH", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  };
  return `${formatDate(startDateValue)}–${formatDate(
    endDateValue
  )} เวลา ${timeValue || "--:--"} น. ทุกวัน`;
}

function timeMinutes(value: string) {
  if (!isValidTime(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function localDayKey(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function receiptMatchesCurrentVersion(
  item: StoredAnnouncement,
  receiptValue: string | undefined
) {
  if (!receiptValue) return false;
  const receiptAt = new Date(receiptValue).getTime();
  const announcementAt = new Date(
    item.updatedAt || item.createdAt || 0
  ).getTime();
  return (
    !Number.isNaN(receiptAt) &&
    (Number.isNaN(announcementAt) || receiptAt >= announcementAt)
  );
}

function wasShownToday(
  item: StoredAnnouncement,
  receipt: AnnouncementReceipt | undefined,
  now: Date
) {
  return Boolean(
    receiptMatchesCurrentVersion(item, receipt?.lastShownAt) &&
      localDayKey(receipt?.lastShownAt || "") === localDayKey(now)
  );
}

function wasRead(item: StoredAnnouncement, receipt: AnnouncementReceipt | undefined) {
  return receiptMatchesCurrentVersion(item, receipt?.readAt);
}

function wasAcknowledged(
  item: StoredAnnouncement,
  receipt: AnnouncementReceipt | undefined
) {
  return receiptMatchesCurrentVersion(item, receipt?.acknowledgedAt);
}

function wasDailyReminderShownToday(
  item: StoredAnnouncement,
  receipt: AnnouncementReceipt | undefined,
  now: Date
) {
  return Boolean(
    receiptMatchesCurrentVersion(item, receipt?.reminderShownAt) &&
      localDayKey(receipt?.reminderShownAt || "") === localDayKey(now)
  );
}

function wasDailyReminderReadToday(
  item: StoredAnnouncement,
  receipt: AnnouncementReceipt | undefined,
  now: Date
) {
  return Boolean(
    receiptMatchesCurrentVersion(item, receipt?.reminderReadAt) &&
      localDayKey(receipt?.reminderReadAt || "") === localDayKey(now)
  );
}

function isDailyReminderOccurrenceDue(item: StoredAnnouncement, now: Date) {
  if (!item.reminderEnabled || item.repeatMode !== "daily") return false;

  const startDate = localDatePart(item.reminderAt);
  const endDate = localDatePart(item.endsAt);
  const today = localDayKey(now);
  const reminderTime = item.dailyStartTime || localTimePart(item.reminderAt);
  if (
    !startDate ||
    !endDate ||
    !today ||
    today < startDate ||
    today > endDate ||
    !isValidTime(reminderTime)
  ) {
    return false;
  }

  const occurrence = new Date(`${today}T${reminderTime}`);
  if (
    Number.isNaN(occurrence.getTime()) ||
    occurrence.getTime() > now.getTime()
  ) {
    return false;
  }

  const announcementUpdatedAt = new Date(
    item.updatedAt || item.createdAt || 0
  ).getTime();
  return (
    Number.isNaN(announcementUpdatedAt) ||
    occurrence.getTime() > announcementUpdatedAt
  );
}

function pendingModernDeliveryKind(
  item: StoredAnnouncement,
  receipt: AnnouncementReceipt | undefined,
  now: Date
): Exclude<PopupDeliveryKind, "legacy"> | null {
  if (item.deliveryModel !== "immediate-reminder") return null;
  if (
    item.showImmediately &&
    !receiptMatchesCurrentVersion(item, receipt?.immediateReadAt)
  ) {
    return "immediate";
  }

  if (item.repeatMode === "daily") {
    return isDailyReminderOccurrenceDue(item, now) &&
      !wasDailyReminderShownToday(item, receipt, now) &&
      !wasDailyReminderReadToday(item, receipt, now)
      ? "reminder"
      : null;
  }

  const reminderAt = new Date(item.reminderAt || "");
  if (
    item.reminderEnabled &&
    !Number.isNaN(reminderAt.getTime()) &&
    reminderAt.getTime() <= now.getTime() &&
    !receiptMatchesCurrentVersion(item, receipt?.reminderReadAt)
  ) {
    return "reminder";
  }
  return null;
}

function isCurrentDeliveryRead(
  item: StoredAnnouncement,
  receipt: AnnouncementReceipt | undefined,
  now: Date
) {
  if (item.deliveryModel !== "immediate-reminder") {
    return wasRead(item, receipt);
  }
  const immediateDone =
    !item.showImmediately ||
    receiptMatchesCurrentVersion(item, receipt?.immediateReadAt);
  if (item.repeatMode === "daily") {
    const reminderDone =
      !isDailyReminderOccurrenceDue(item, now) ||
      wasDailyReminderReadToday(item, receipt, now);
    return immediateDone && reminderDone;
  }
  const reminderAt = new Date(item.reminderAt || "");
  const reminderIsDue =
    item.reminderEnabled &&
    !Number.isNaN(reminderAt.getTime()) &&
    reminderAt.getTime() <= now.getTime();
  const reminderDone =
    !reminderIsDue ||
    receiptMatchesCurrentVersion(item, receipt?.reminderReadAt);
  return immediateDone && reminderDone;
}

function deliveryKey(
  item: StoredAnnouncement,
  kind: PopupDeliveryKind = "legacy"
) {
  const dailyKey =
    kind === "reminder" && item.repeatMode === "daily"
      ? `@@${localDayKey(new Date())}`
      : "";
  return `${item.id}@@${item.updatedAt || item.createdAt || "initial"}@@${kind}${dailyKey}`;
}

function isDailyDisplayWindow(item: StoredAnnouncement, now: Date) {
  if (item.repeatMode !== "daily") return true;
  const start = timeMinutes(item.dailyStartTime || localTimePart(item.startsAt));
  const end = timeMinutes(item.dailyEndTime || localTimePart(item.endsAt));
  if (start === null || end === null) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  return start <= end
    ? current >= start && current <= end
    : current >= start || current <= end;
}

function announcementStatus(item: StoredAnnouncement, now = new Date()) {
  if (item.archived) return "Archived";
  if (item.deliveryModel === "immediate-reminder") return "Active";
  const start = item.startsAt ? new Date(item.startsAt) : null;
  const end = item.endsAt ? new Date(item.endsAt) : null;
  if (start && start.getTime() > now.getTime()) return "Scheduled";
  if (end && end.getTime() < now.getTime()) return "Expired";
  return "Active";
}

function matchesTarget(item: StoredAnnouncement, user: HubUser) {
  if (item.targetAll) return true;
  const username = normalize(user.username);
  const role = normalize(user.role);
  const team = normalize(user.teamName);
  return (
    item.targetUsernames.some((value) => normalize(value) === username) ||
    item.targetRoles.some((value) => normalize(value) === role) ||
    Boolean(
      team &&
        item.targetTeams.some((value) => normalize(value) === team)
    )
  );
}

function readSnoozedIds() {
  try {
    const parsed = JSON.parse(
      window.sessionStorage.getItem(SESSION_SNOOZE_KEY) || "[]"
    );
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function saveSnoozedIds(ids: string[]) {
  window.sessionStorage.setItem(
    SESSION_SNOOZE_KEY,
    JSON.stringify([...new Set(ids)])
  );
}

function priorityClasses(priority: AnnouncementPriority) {
  if (priority === "Urgent") {
    return {
      badge: "border-rose-200 bg-rose-50 text-rose-700",
      panel: "from-rose-700 via-rose-600 to-orange-500",
    };
  }
  if (priority === "Important") {
    return {
      badge: "border-amber-200 bg-amber-50 text-amber-700",
      panel: "from-violet-800 via-violet-700 to-fuchsia-600",
    };
  }
  return {
    badge: "border-sky-200 bg-sky-50 text-sky-700",
    panel: "from-slate-900 via-violet-900 to-violet-700",
  };
}

function MediaPreview({ media, announcement, spotlight = false }: { media: AnnouncementMedia; announcement?: StoredAnnouncement; spotlight?: boolean }) {
  if (media.type === "image") {
    const image = (
        <img
          src={media.url}
          alt={media.label || "Announcement media"}
          className={spotlight ? "max-h-[72vh] w-full rounded-[26px] bg-slate-950 object-contain" : "max-h-[360px] w-full rounded-2xl border border-slate-200 bg-slate-50 object-contain"}
        />
    );
    return announcement?.id ? <a href={announcementDetailUrl(announcement.id, media.id)} target="_blank" rel="noopener noreferrer" aria-label={`เปิดรูปและประกาศฉบับเต็ม: ${announcement.title}`}>{image}</a> : image;
  }

  if (media.type === "video") {
    return (
      <video
        src={media.url}
        controls
        className={spotlight ? "max-h-[72vh] w-full rounded-[26px] bg-slate-950" : "max-h-[360px] w-full rounded-2xl border border-slate-200 bg-slate-950"}
      />
    );
  }

  return (
    <a
      href={media.url}
      target="_blank"
      rel="noreferrer"
      className="flex items-center justify-between gap-4 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm font-black text-violet-700 transition hover:bg-violet-100"
    >
      <span>{media.label || (media.type === "pdf" ? "Open PDF" : "Open Link")}</span>
      <span>Open ↗</span>
    </a>
  );
}

function ToggleChoice({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border px-3 py-2 text-xs font-black transition ${
        active
          ? "border-violet-500 bg-violet-600 text-white"
          : "border-slate-200 bg-white text-slate-600 hover:border-violet-300"
      }`}
    >
      {label}
    </button>
  );
}

function emptyDraft(user: HubUser): StoredAnnouncement {
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return {
    id: "",
    title: "",
    body: "",
    category: "General",
    priority: "Normal",
    popupMode: "Once",
    deliveryModel: "immediate-reminder",
    showImmediately: true,
    reminderEnabled: false,
    reminderAt: localDateTimeInput(tomorrow),
    repeatMode: "once",
    dailyStartTime: localDateTimeInput(now).slice(11, 16),
    dailyEndTime: localDateTimeInput(tomorrow).slice(11, 16),
    displayMode: "Media Only",
    tickerMode: "scroll",
    tickerTextColor: "#33264B",
    actionRequired: "Read Only",
    startsAt: localDateTimeInput(now),
    endsAt: localDateTimeInput(tomorrow),
    targetAll: true,
    targetRoles: [],
    targetTeams: [],
    targetUsernames: [],
    media: [],
    createdBy: user.username,
    createdByName: user.displayName,
    createdAt: "",
    updatedAt: "",
    archived: false,
  };
}

function canReadAnnouncementDetail(item: StoredAnnouncement, user: AnnouncementReaderUser) {
  if (item.id === THANK_YOU_SUPPORT_ANNOUNCEMENT_ID) return !item.archived && matchesTarget(item, user);
  return canManageAnnouncements(user) || (!item.archived && matchesTarget(item, user));
}

export default function AnnouncementHub(props: AnnouncementHubProps) {
  const [route] = useState(() => new URLSearchParams(window.location.search));
  const id = route.get("announcement")?.trim() || "";
  return id ? createPortal(<AnnouncementDetail announcementId={id} mediaId={route.get("media") || ""} currentUser={props.currentUser} canRead={canReadAnnouncementDetail} />, document.body)
    : <AnnouncementWorkspace {...props} />;
}

function AnnouncementWorkspace({
  currentUser,
  users,
  shortcutVisible,
  onOpenShortcut,
  onNavigateToSparks,
}: AnnouncementHubProps) {
  const [announcements, setAnnouncements] = useState<StoredAnnouncement[]>([]);
  // Personal popup receipts and manager statistics use independent listeners.
  const [receipts, setReceipts] = useState<AnnouncementReceipt[]>([]);
  const [personalReceiptsReady, setPersonalReceiptsReady] = useState(false);
  const [analyticsReceipts, setAnalyticsReceipts] = useState<AnnouncementReceipt[]>([]);
  const [analyticsReceiptsReady, setAnalyticsReceiptsReady] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);
  const [view, setView] = useState<HubView>("inbox");
  const [draft, setDraft] = useState<StoredAnnouncement>(() =>
    emptyDraft(currentUser)
  );
  const [selectedMessage, setSelectedMessage] =
    useState<StoredAnnouncement | null>(null);
  const [announcementPickerQuery, setAnnouncementPickerQuery] = useState("");
  const [announcementPickerOpen, setAnnouncementPickerOpen] = useState(false);
  const [announcementPickerIndex, setAnnouncementPickerIndex] = useState(0);
  const [popupMessage, setPopupMessage] =
    useState<StoredAnnouncement | null>(null);
  const [popupDeliveryKind, setPopupDeliveryKind] =
    useState<PopupDeliveryKind>("legacy");
  // A just-published Media Popup is the only announcement allowed to appear
  // above the management panel. Reading statistics must never trigger popups.
  const [justPublishedAnnouncementId, setJustPublishedAnnouncementId] = useState("");
  const [popupFromPublishedAnnouncement, setPopupFromPublishedAnnouncement] = useState(false);
  const [mediaDescriptionOpen, setMediaDescriptionOpen] = useState(false);
  const [mediaType, setMediaType] =
    useState<AnnouncementMediaType>("image");
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaLabel, setMediaLabel] = useState("");
  const [uploadMessage, setUploadMessage] = useState("");
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [snoozedIds, setSnoozedIds] = useState<string[]>(readSnoozedIds);
  const [scheduleTick, setScheduleTick] = useState(0);
  const [tickerTarget, setTickerTarget] = useState<HTMLElement | null>(null);
  const [tickerIndex, setTickerIndex] = useState(0);

  const manageAllowed = canManageAnnouncements(currentUser);
  const currentUsername = normalize(currentUser.username);
  const thankYouSupportAnnouncement = useMemo(() => thankYouSupportAnnouncementFor(currentUsername) as StoredAnnouncement | null, [currentUsername]);
  // Built-in campaign notice is read-only: available in the inbox and the admin list
  // without creating another Firestore listener or sending a second popup.
  const managementAnnouncements = useMemo(() => thankYouSupportAnnouncement && !announcements.some(item => item.id === THANK_YOU_SUPPORT_ANNOUNCEMENT_ID)
    ? [thankYouSupportAnnouncement, ...announcements] : announcements,
    [thankYouSupportAnnouncement, announcements]);
  const [shieldEntitled,setShieldEntitled]=useState(false);
  const [shieldReady,setShieldReady]=useState(false);
  useEffect(()=>{
    let alive=true,lastCheckedAt=0,requestPending=false;
    setShieldReady(false);setShieldEntitled(false);
    const update=async(force=false)=>{
      if(!currentUsername||!currentUser.sessionId){if(alive)setShieldReady(true);return;}
      // Avoid a Firestore/auth read on every tab-focus event.
      if(requestPending||(!force&&Date.now()-lastCheckedAt<5*60_000))return;
      requestPending=true;lastCheckedAt=Date.now();
      try{
        const response=await fetch("/api/sparks-admin",{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",
          body:JSON.stringify({action:"announcement-shield-state",actorUsername:currentUsername,sessionId:currentUser.sessionId})});
        if(!response.ok)throw new Error("Shield state unavailable");
        const data=await response.json();
        if(alive)setShieldEntitled(data.entitled===true);
      }catch{if(alive){setShieldEntitled(false);lastCheckedAt=0;}}
      finally{requestPending=false;if(alive)setShieldReady(true);}
    };
    const changed=()=>void update(true);
    const focused=()=>{if(document.visibilityState!=="hidden")void update();};
    void update();
    window.addEventListener("qa:announcement-shield-changed",changed);
    window.addEventListener("focus",focused);
    return()=>{alive=false;window.removeEventListener("qa:announcement-shield-changed",changed);window.removeEventListener("focus",focused);};
  },[currentUsername,currentUser.sessionId]);
  useEffect(()=>{
    if(shieldEntitled&&popupMessage&&announcementShieldMaySuppress(popupMessage))setPopupMessage(null);
  },[shieldEntitled,popupMessage]);

  useEffect(() => {
    if (!shortcutVisible) setHubOpen(false);
  }, [shortcutVisible]);

  useEffect(() => {
    setMediaDescriptionOpen(false);
  }, [popupMessage?.id]);

  useEffect(() => {
    const syncTarget = () => setTickerTarget(document.getElementById("qa-dashboard-announcement-ticker"));
    syncTarget();
    const observer = new MutationObserver(syncTarget);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  // Never clear a user's read status when opening the administrator's statistics.
  useEffect(() => subscribeStoredAnnouncements(
    setAnnouncements,
    (error) => console.warn("Announcement live update failed", error)
  ), []);

  useEffect(() => {
    setReceipts([]);
    setPersonalReceiptsReady(false);
    if (!currentUsername) return;
    return subscribeAnnouncementReceipts(
      (items) => {
        setReceipts(items);
        setPersonalReceiptsReady(true);
      },
      (error) => {
        setPersonalReceiptsReady(false);
        console.warn("Announcement personal receipt update failed", error);
      },
      currentUsername
    );
  }, [currentUsername]);

  const analyticsVisible = manageAllowed && shortcutVisible && hubOpen && view === "analytics";
  useEffect(() => {
    if (!analyticsVisible) {
      setAnalyticsReceipts([]);
      setAnalyticsReceiptsReady(false);
      return;
    }
    setAnalyticsReceiptsReady(false);
    return subscribeAnnouncementReceipts(
      (items) => {
        setAnalyticsReceipts(items);
        setAnalyticsReceiptsReady(true);
      },
      (error) => {
        setAnalyticsReceiptsReady(false);
        console.warn("Announcement analytics receipt update failed", error);
      }
    );
  }, [analyticsVisible]);

  useEffect(() => {
    let minuteTimer = 0;
    const now = new Date();
    const delayToNextMinute = Math.max(
      50,
      60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50
    );
    const boundaryTimer = window.setTimeout(() => {
      setScheduleTick((current) => current + 1);
      minuteTimer = window.setInterval(
        () => setScheduleTick((current) => current + 1),
        60_000
      );
    }, delayToNextMinute);

    return () => {
      window.clearTimeout(boundaryTimer);
      if (minuteTimer) window.clearInterval(minuteTimer);
    };
  }, [currentUsername]);

  const myReceiptMap = useMemo(() => {
    const map = new Map<string, AnnouncementReceipt>();
    receipts
      .filter((item) => normalize(item.username) === currentUsername)
      .forEach((item) => map.set(item.announcementId, item));
    return map;
  }, [receipts, currentUsername]);

  const myAnnouncements = useMemo(() => {
    const targeted = announcements
      .filter((item) => matchesTarget(item, currentUser));
    // The special notice is personalized: don't leak 500/1,000-point amounts
    // into the wrong user's inbox or generate another Firestore document.
    const combined = thankYouSupportAnnouncement && !targeted.some(item => item.id === THANK_YOU_SUPPORT_ANNOUNCEMENT_ID)
      ? [...targeted, thankYouSupportAnnouncement] : targeted;
    return combined
      .filter((item) => announcementStatus(item) !== "Archived")
      .sort((a, b) =>
        new Date(b.startsAt || b.createdAt || 0).getTime() -
        new Date(a.startsAt || a.createdAt || 0).getTime());
  }, [announcements, currentUser, thankYouSupportAnnouncement]);

  // Reuse the viewer-scoped announcement list; never expose untargeted
  // announcements through the title picker. myAnnouncements is latest first.
  const announcementPickerResults = useMemo(() => {
    const query = normalize(announcementPickerQuery);
    if (!query) return myAnnouncements;
    return myAnnouncements.filter((item) =>
      normalize(item.title).includes(query) ||
      normalize(formatDateTime(item.startsAt || item.createdAt)).includes(query)
    );
  }, [myAnnouncements, announcementPickerQuery]);

  const chooseAnnouncementFromPicker = (item: StoredAnnouncement) => {
    setSelectedMessage(item);
    setAnnouncementPickerQuery(item.title);
    setAnnouncementPickerIndex(0);
    setAnnouncementPickerOpen(false);
  };

  const unreadAnnouncements = useMemo(
    () =>
      !personalReceiptsReady ? [] : myAnnouncements.filter((item) => {
        // This archive notice is already delivered by the separate Sparks popup.
        if (item.id === THANK_YOU_SUPPORT_ANNOUNCEMENT_ID) return false;
        const now = new Date();
        const receipt = myReceiptMap.get(item.id);
        if (item.deliveryModel === "immediate-reminder") {
          return Boolean(pendingModernDeliveryKind(item, receipt, now));
        }
        if (announcementStatus(item, now) !== "Active") return false;
        if (item.repeatMode === "daily") {
          return isDailyDisplayWindow(item, now) && !wasShownToday(item, receipt, now);
        }
        if (item.repeatMode === "until-read") {
          return !wasAcknowledged(item, receipt);
        }
        return !wasRead(item, receipt);
      }),
    [myAnnouncements, myReceiptMap, scheduleTick, personalReceiptsReady]
  );

  useEffect(() => {
    const showJustPublished = hubOpen && view === "control" && Boolean(justPublishedAnnouncementId);
    if (!personalReceiptsReady || !shieldReady || popupMessage || (hubOpen && !showJustPublished)) return;
    if (document.visibilityState !== "visible") return;

    let next: StoredAnnouncement | null = null;
    let nextKind: PopupDeliveryKind = "legacy";
    for (const item of myAnnouncements) {
      // Publishing while managing announcements must not display older messages.
      if (showJustPublished && item.id !== justPublishedAnnouncementId) continue;
      if(shieldEntitled&&announcementShieldMaySuppress(item))continue;
      const now = new Date();
      if (
        item.popupMode === "Mailbox Only" ||
        item.displayMode === "Mailbox Only" ||
        item.displayMode === "Banner"
      )
        continue;
      const receipt = myReceiptMap.get(item.id);
      if (item.deliveryModel === "immediate-reminder") {
        const kind = pendingModernDeliveryKind(item, receipt, now);
        if (kind && !snoozedIds.includes(deliveryKey(item, kind))) {
          next = item;
          nextKind = kind;
          break;
        }
        continue;
      }
      if (announcementStatus(item, now) !== "Active") continue;
      if (item.repeatMode === "daily") {
        if (isDailyDisplayWindow(item, now) && !wasShownToday(item, receipt, now)) {
          next = item;
          break;
        }
        continue;
      }
      if (item.repeatMode === "until-read") {
        if (!wasAcknowledged(item, receipt)) {
          next = item;
          break;
        }
        continue;
      }
      if (!wasRead(item, receipt) && !snoozedIds.includes(deliveryKey(item))) {
        next = item;
        break;
      }
    }

    if (next) {
      setPopupMessage(next);
      setPopupDeliveryKind(nextKind);
      setPopupFromPublishedAnnouncement(showJustPublished);
      if (next.id === justPublishedAnnouncementId) setJustPublishedAnnouncementId("");
      const current = myReceiptMap.get(next.id);
      const shownAt = new Date().toISOString();
      void upsertAnnouncementReceipt({
        id: `${next.id}__${currentUsername}`,
        announcementId: next.id,
        username: currentUsername,
        displayName: currentUser.displayName,
        readAt: wasRead(next, current) ? current?.readAt || "" : "",
        acknowledgedAt: wasAcknowledged(next, current)
          ? current?.acknowledgedAt || ""
          : "",
        lastShownAt: shownAt,
        immediateShownAt:
          nextKind === "immediate"
            ? shownAt
            : receiptMatchesCurrentVersion(next, current?.immediateShownAt)
              ? current?.immediateShownAt || ""
              : "",
        immediateReadAt: receiptMatchesCurrentVersion(
          next,
          current?.immediateReadAt
        )
          ? current?.immediateReadAt || ""
          : "",
        reminderShownAt:
          nextKind === "reminder"
            ? shownAt
            : receiptMatchesCurrentVersion(next, current?.reminderShownAt)
              ? current?.reminderShownAt || ""
              : "",
        reminderReadAt: receiptMatchesCurrentVersion(
          next,
          current?.reminderReadAt
        )
          ? current?.reminderReadAt || ""
          : "",
      });
    }
  }, [
    myAnnouncements,
    myReceiptMap,
    popupMessage,
    snoozedIds,
    currentUsername,
    currentUser.displayName,
    scheduleTick,
    personalReceiptsReady,
    hubOpen,
    view,
    justPublishedAnnouncementId,
    shieldEntitled,
    shieldReady,
  ]);

  const markRead = async (
    item: StoredAnnouncement,
    acknowledge = false,
    kind: PopupDeliveryKind = "legacy"
  ) => {
    const current = myReceiptMap.get(item.id);
    const now = new Date().toISOString();
    const immediateReadAt = receiptMatchesCurrentVersion(
      item,
      current?.immediateReadAt
    )
      ? current?.immediateReadAt || ""
      : "";
    const reminderReadAt = receiptMatchesCurrentVersion(
      item,
      current?.reminderReadAt
    )
      ? current?.reminderReadAt || ""
      : "";
    await upsertAnnouncementReceipt({
      id: `${item.id}__${currentUsername}`,
      announcementId: item.id,
      username: currentUsername,
      displayName: currentUser.displayName,
      readAt: wasRead(item, current) ? current?.readAt || now : now,
      acknowledgedAt: acknowledge
        ? wasAcknowledged(item, current)
          ? current?.acknowledgedAt || now
          : now
        : wasAcknowledged(item, current)
          ? current?.acknowledgedAt || ""
          : "",
      lastShownAt: receiptMatchesCurrentVersion(item, current?.lastShownAt)
        ? current?.lastShownAt || now
        : now,
      immediateShownAt: receiptMatchesCurrentVersion(
        item,
        current?.immediateShownAt
      )
        ? current?.immediateShownAt || now
        : kind === "immediate"
          ? now
          : "",
      immediateReadAt: kind === "immediate" ? now : immediateReadAt,
      reminderShownAt:
        kind === "reminder"
          ? now
          : receiptMatchesCurrentVersion(item, current?.reminderShownAt)
            ? current?.reminderShownAt || now
            : "",
      reminderReadAt: kind === "reminder" ? now : reminderReadAt,
    });
    // The Firestore listener refreshes the UI after this write.
  };

  const acknowledgePopup = async () => {
    if (!popupMessage) return;
    await markRead(popupMessage, true, popupDeliveryKind);
    setPopupMessage(null);
    setPopupFromPublishedAnnouncement(false);
  };

  const readLater = () => {
    if (!popupMessage) return;
    const next = [
      ...snoozedIds,
      deliveryKey(popupMessage, popupDeliveryKind),
    ];
    setSnoozedIds(next);
    saveSnoozedIds(next);
    setPopupMessage(null);
    setPopupFromPublishedAnnouncement(false);
  };

  const openInboxMessage = (item: StoredAnnouncement) => {
    setSelectedMessage(item);
  };

  const saveAnnouncement = async () => {
    const isTicker = draft.displayMode === "Banner";
    if ((isTicker && !splitTickerText(draft.title).length) || (!isTicker && (!draft.title.trim() || !draft.body.trim()))) {
      setSaveMessage(isTicker ? "กรุณากรอกข้อความบนแถบประกาศ" : "กรุณากรอกหัวข้อและรายละเอียดประกาศ");
      return;
    }
    if (!isTicker && !draft.media.some((item) => item.type === "image" || item.type === "video")) {
      setSaveMessage("กรุณาแนบรูปภาพหรือวิดีโอสำหรับ Media Popup");
      return;
    }
    const tickerEndsAt = new Date(draft.endsAt);
    if (isTicker && (Number.isNaN(tickerEndsAt.getTime()) || tickerEndsAt.getTime() <= Date.now())) {
      setSaveMessage("กรุณาเลือกเวลาสิ้นสุดของข้อความให้เป็นเวลาในอนาคต");
      return;
    }
    const reminderDate = localDatePart(draft.reminderAt);
    const reminderTime = localTimePart(draft.reminderAt);
    const dailyEndDate = localDatePart(draft.endsAt);
    const dailyReminderEnabled =
      !isTicker && draft.reminderEnabled && draft.repeatMode === "daily";
    const reminderDateTime = new Date(
      joinLocalDateTime(reminderDate, reminderTime)
    );
    if (
      !isTicker && draft.reminderEnabled &&
      (!reminderDate ||
        !isValidTime(reminderTime) ||
        Number.isNaN(reminderDateTime.getTime()))
    ) {
      setSaveMessage("กรุณากรอกวันและเวลาแจ้งซ้ำให้ครบ เช่น 04/08/2026 เวลา 09:00");
      return;
    }
    if (
      !isTicker && draft.reminderEnabled &&
      !dailyReminderEnabled &&
      reminderDateTime.getTime() <= Date.now()
    ) {
      setSaveMessage("เวลาแจ้งซ้ำต้องเป็นเวลาในอนาคต");
      return;
    }
    if (dailyReminderEnabled && !dailyEndDate) {
      setSaveMessage("กรุณาเลือกวันที่สิ้นสุดสำหรับการแจ้งเตือนทุกวัน");
      return;
    }
    if (dailyReminderEnabled && dailyEndDate < reminderDate) {
      setSaveMessage("วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น");
      return;
    }
    if (dailyReminderEnabled && dailyEndDate < localDayKey(new Date())) {
      setSaveMessage("วันที่สิ้นสุดต้องเป็นวันนี้หรือวันในอนาคต");
      return;
    }
    if (
      !draft.targetAll &&
      !draft.targetRoles.length &&
      !draft.targetTeams.length &&
      !draft.targetUsernames.length
    ) {
      setSaveMessage("กรุณาเลือกผู้รับอย่างน้อย 1 กลุ่มหรือ 1 User");
      return;
    }

    setBusy(true);
    try {
      const publishedAt = new Date().toISOString();
      const reminderAt = !isTicker && draft.reminderEnabled
        ? reminderDateTime.toISOString()
        : "";
      const reminderEndsAt = isTicker
        ? tickerEndsAt.toISOString()
        : dailyReminderEnabled
          ? new Date(`${dailyEndDate}T23:59:59.999`).toISOString()
          : reminderAt || publishedAt;

      const savedAnnouncement = await upsertStoredAnnouncement({
        ...draft,
        title: draft.title.trim(),
        body: isTicker ? "" : draft.body,
        media: isTicker ? [] : draft.media,
        popupMode: isTicker ? "Mailbox Only" : "Once",
        deliveryModel: isTicker ? "legacy" : "immediate-reminder",
        showImmediately: !isTicker,
        reminderEnabled: !isTicker && draft.reminderEnabled,
        reminderAt,
        repeatMode: dailyReminderEnabled ? "daily" : "once",
        dailyStartTime: reminderTime,
        dailyEndTime: "",
        displayMode: isTicker ? "Banner" : "Media Only",
        actionRequired: "Read Only",
        id: draft.id || `announcement-${Date.now()}`,
        startsAt: publishedAt,
        endsAt: reminderEndsAt,
        createdBy: currentUser.username,
        createdByName: currentUser.displayName,
      });
      // Restore the original first-immediate-popup behavior for the publisher
      // when the publisher is also within the intended recipient audience.
      if (!isTicker && matchesTarget(savedAnnouncement, currentUser)) {
        setJustPublishedAnnouncementId(savedAnnouncement.id);
      }
      setSaveMessage(
        isTicker
          ? "แสดงข้อความบน Dashboard แล้ว"
          : dailyReminderEnabled
          ? `ส่ง Popup เข้าคิวผู้รับทันทีแล้ว และจะเด้งซ้ำ ${formatThaiDailySchedule(
              reminderDate,
              dailyEndDate,
              reminderTime
            )}`
          : draft.reminderEnabled
          ? `ส่ง Popup เข้าคิวผู้รับทันทีแล้ว และจะเด้งซ้ำ ${formatThaiSchedule(
              reminderDate,
              reminderTime
            )}`
          : "ส่ง Popup เข้าคิวผู้รับทันทีแล้ว"
      );
      setDraft(emptyDraft(currentUser));
      // The Firestore listener refreshes the UI after this write.
    } catch (error) {
      setSaveMessage(
        error instanceof Error ? error.message : "บันทึกประกาศไม่สำเร็จ"
      );
    } finally {
      setBusy(false);
    }
  };

  const removeAnnouncement = async (item: StoredAnnouncement) => {
    if (!window.confirm(`ลบประกาศ "${item.title}" ใช่หรือไม่`)) return;
    await deleteStoredAnnouncement(item.id);
    if (draft.id === item.id) setDraft(emptyDraft(currentUser));
    // The Firestore listener refreshes the UI after this write.
  };

  const editAnnouncement = (item: StoredAnnouncement) => {
    const editingTicker = item.displayMode === "Banner";
    const toLocal = (value: string) => {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? "" : localDateTimeInput(date);
    };
    const legacyStart = new Date(item.startsAt || "");
    const legacyReminderEnabled =
      item.deliveryModel === "legacy" &&
      !Number.isNaN(legacyStart.getTime()) &&
      legacyStart.getTime() > Date.now();
    const fallbackReminder = localDateTimeInput(
      new Date(Date.now() + 24 * 60 * 60 * 1000)
    );
    const reminderAt =
      item.deliveryModel === "immediate-reminder" && item.reminderAt
        ? toLocal(item.reminderAt)
        : legacyReminderEnabled
          ? toLocal(item.startsAt)
          : fallbackReminder;
    const dailyReminderEnabled =
      item.deliveryModel === "immediate-reminder" &&
      item.repeatMode === "daily";
    const reminderEndsAt = dailyReminderEnabled
      ? toLocal(item.endsAt) || reminderAt
      : reminderAt;
    setDraft({
      ...item,
      popupMode: editingTicker ? "Mailbox Only" : "Once",
      deliveryModel: editingTicker ? "legacy" : "immediate-reminder",
      showImmediately: !editingTicker,
      reminderEnabled:
        !editingTicker && item.deliveryModel === "immediate-reminder"
          ? item.reminderEnabled
          : !editingTicker && legacyReminderEnabled,
      reminderAt,
      repeatMode: dailyReminderEnabled ? "daily" : "once",
      dailyStartTime:
        dailyReminderEnabled && item.dailyStartTime
          ? item.dailyStartTime
          : localTimePart(reminderAt),
      dailyEndTime: "",
      displayMode: editingTicker ? "Banner" : "Media Only",
      actionRequired: "Read Only",
      startsAt: localDateTimeInput(new Date()),
      endsAt: editingTicker ? toLocal(item.endsAt) || fallbackReminder : reminderEndsAt,
    });
    setView("control");
    setHubOpen(true);
  };

  const inferMediaType = (file: File): AnnouncementMediaType => {
    if (file.type.startsWith("image/")) return "image";
    if (file.type.startsWith("video/")) return "video";
    return "image";
  };

  const handleFilesSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;

    const remainingSlots = Math.max(0, 5 - draft.media.length);
    if (!remainingSlots) {
      setUploadMessage("แนบได้สูงสุด 5 ไฟล์ต่อประกาศ");
      return;
    }

    const selected = files.slice(0, remainingSlots);
    const unsupported = selected.filter(
      (file) =>
        !file.type.startsWith("image/") && !file.type.startsWith("video/")
    );
    if (unsupported.length) {
      setUploadMessage("Media Popup รองรับเฉพาะรูปภาพและวิดีโอ");
      return;
    }
    const tooLarge = selected.filter((file) => file.size > 700 * 1024);
    if (tooLarge.length) {
      setUploadMessage(
        `ไฟล์ต้องไม่เกิน 700 KB ต่อไฟล์: ${tooLarge
          .map((file) => file.name)
          .join(", ")}`
      );
      return;
    }

    setUploadMessage("กำลังอ่านไฟล์...");
    try {
      const nextMedia = await Promise.all(
        selected.map(
          (file) =>
            new Promise<AnnouncementMedia>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve({
                  id: `file-${Date.now()}-${Math.random()
                    .toString(36)
                    .slice(2)}`,
                  type: inferMediaType(file),
                  url: String(reader.result || ""),
                  label: file.name,
                });
              reader.onerror = () =>
                reject(new Error(`อ่านไฟล์ ${file.name} ไม่สำเร็จ`));
              reader.readAsDataURL(file);
            })
        )
      );
      setDraft((current) => ({
        ...current,
        media: [...current.media, ...nextMedia],
      }));
      setUploadMessage(`แนบไฟล์สำเร็จ ${nextMedia.length} ไฟล์`);
    } catch (error) {
      setUploadMessage(
        error instanceof Error ? error.message : "แนบไฟล์ไม่สำเร็จ"
      );
    }
  };

  const addMedia = () => {
    if (!mediaUrl.trim()) return;
    setDraft({
      ...draft,
      media: [
        ...draft.media,
        {
          id: `media-${Date.now()}`,
          type: mediaType,
          url: mediaUrl.trim(),
          label: mediaLabel.trim(),
        },
      ],
    });
    setMediaUrl("");
    setMediaLabel("");
  };

  const teams = useMemo(
    () =>
      [...new Set(users.map((item) => item.teamName || "").filter(Boolean))].sort(),
    [users]
  );

  const filteredUsers = useMemo(() => {
    const keyword = normalize(search);
    return users
      .filter((item) => {
        if (!keyword) return true;
        return (
          normalize(item.username).includes(keyword) ||
          normalize(item.displayName).includes(keyword) ||
          normalize(item.role).includes(keyword) ||
          normalize(item.teamName).includes(keyword)
        );
      })
      .slice(0, 100);
  }, [users, search]);

  const receiptCountFor = (announcementId: string, field: "readAt" | "acknowledgedAt") =>
    analyticsReceipts.filter(
      (item) => item.announcementId === announcementId && Boolean(item[field])
    ).length;

  const activeTickerAnnouncements = useMemo(
    () => myAnnouncements
      .filter((item) => announcementStatus(item) === "Active" && item.displayMode === "Banner" && item.title.trim())
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()),
    [myAnnouncements, scheduleTick]
  );
  const tickerMode = activeTickerAnnouncements[0]?.tickerMode || "scroll";
  const tickerItems = activeTickerAnnouncements.flatMap((item) =>
    splitTickerText(item.title).map((text, index) => ({
      id: `${item.id}-${index}`,
      text,
      color: item.tickerTextColor || "#33264B",
    }))
  );
  const tickerRotationKey = tickerItems.map((item) => item.id).join("|");
  const tickerPriority: AnnouncementPriority = activeTickerAnnouncements.some((item) => item.priority === "Urgent")
    ? "Urgent"
    : activeTickerAnnouncements.some((item) => item.priority === "Important")
      ? "Important"
      : "Normal";
  const tickerDuration = Math.max(18, tickerItems.reduce((total, item) => total + item.text.length, 0) * 0.32);

  useEffect(() => {
    setTickerIndex(0);
    if (tickerMode !== "rotate" || tickerItems.length < 2) return;
    const timer = window.setInterval(
      () => setTickerIndex((current) => (current + 1) % tickerItems.length),
      5500
    );
    return () => window.clearInterval(timer);
  }, [tickerItems.length, tickerMode, tickerRotationKey]);

  const spotlightMode = popupMessage?.displayMode === "Media Spotlight" || popupMessage?.displayMode === "Media Only";
  const mediaOnlyMode = popupMessage?.displayMode === "Media Only";
  const spotlightMedia = popupMessage?.media?.[0] || null;
  const draftReminderDate = localDatePart(draft.reminderAt);
  const draftReminderTime =
    draft.repeatMode === "daily"
      ? draft.dailyStartTime || localTimePart(draft.reminderAt)
      : localTimePart(draft.reminderAt);
  const draftDailyEndDate = localDatePart(draft.endsAt);
  const fallbackReminderDate = localDateTimeInput(
    new Date(Date.now() + 24 * 60 * 60 * 1000)
  ).slice(0, 10);
  const updateReminderDate = (nextDate: string) => {
    setDraft((current) => {
      const nextTime =
        current.repeatMode === "daily"
          ? current.dailyStartTime || localTimePart(current.reminderAt) || "09:00"
          : localTimePart(current.reminderAt) || "09:00";
      const currentEndDate = localDatePart(current.endsAt);
      return {
        ...current,
        reminderAt: joinLocalDateTime(nextDate, nextTime),
        endsAt:
          current.repeatMode === "daily" &&
          (!currentEndDate || currentEndDate < nextDate)
            ? joinLocalDateTime(nextDate, "23:59")
            : current.endsAt,
      };
    });
  };
  const updateReminderTime = (nextValue: string) => {
    const nextTime = typedTime(nextValue);
    setDraft((current) => ({
      ...current,
      reminderAt: joinLocalDateTime(
        localDatePart(current.reminderAt) || fallbackReminderDate,
        nextTime
      ),
      dailyStartTime: nextTime,
    }));
  };
  const updateDailyEndDate = (nextDate: string) => {
    setDraft((current) => ({
      ...current,
      endsAt: joinLocalDateTime(nextDate, "23:59"),
    }));
  };
  const updateReminderRepeatMode = (repeatMode: "once" | "daily") => {
    setDraft((current) => {
      const startDate =
        localDatePart(current.reminderAt) || fallbackReminderDate;
      const currentEndDate = localDatePart(current.endsAt);
      const reminderTime =
        current.dailyStartTime || localTimePart(current.reminderAt) || "09:00";
      return {
        ...current,
        repeatMode,
        reminderAt: joinLocalDateTime(startDate, reminderTime),
        dailyStartTime: reminderTime,
        endsAt:
          repeatMode === "daily"
            ? joinLocalDateTime(
                currentEndDate && currentEndDate >= startDate
                  ? currentEndDate
                  : startDate,
                "23:59"
              )
            : current.endsAt,
      };
    });
  };
  const draftReminderValue = new Date(
    joinLocalDateTime(draftReminderDate, draftReminderTime)
  );
  const oneTimeReminderReady =
    !draft.reminderEnabled ||
    (!Number.isNaN(draftReminderValue.getTime()) &&
      isValidTime(draftReminderTime) &&
      draftReminderValue.getTime() > Date.now());
  const dailyReminderReady =
    draft.repeatMode !== "daily" ||
    (Boolean(draftReminderDate) &&
      Boolean(draftDailyEndDate) &&
      isValidTime(draftReminderTime) &&
      draftDailyEndDate >= draftReminderDate &&
      draftDailyEndDate >= localDayKey(new Date()));
  const scheduleStatus = !draft.reminderEnabled
    ? {
        label: "ส่งทันที",
        detail: "บันทึกแล้ว Popup จะเด้งให้ผู้รับทันที 1 รอบ",
      }
    : draft.repeatMode === "daily" && !dailyReminderReady
      ? {
          label: "ตรวจสอบช่วงวันที่",
          detail: "กรุณาเลือกวันเริ่มต้น วันสิ้นสุด และเวลาให้ครบ",
        }
      : draft.repeatMode !== "daily" && !oneTimeReminderReady
      ? {
          label: "ตรวจสอบเวลา",
          detail: "วันและเวลาแจ้งซ้ำต้องเป็นเวลาในอนาคต",
        }
      : draft.repeatMode === "daily"
        ? {
            label: "ส่งทันที + เตือนทุกวัน",
            detail: `Popup จะเด้งทันที 1 รอบ และเด้งวันละครั้ง ${formatThaiDailySchedule(
              draftReminderDate,
              draftDailyEndDate,
              draftReminderTime
            )}`,
          }
      : {
          label: "ส่งทันที + เตือนซ้ำ",
          detail: `Popup จะเด้งทันที 1 รอบ และเด้งซ้ำ ${formatThaiSchedule(
            draftReminderDate,
            draftReminderTime
          )}`,
        };

  return (
    <>
      <FinalCollectionAnnouncementSlot username={currentUsername} sessionId={currentUser.sessionId || ""}
        blocked={!shortcutVisible || hubOpen || Boolean(popupMessage)}
        onJoin={()=>startFinalCollectionFromAnnouncement(currentUsername,currentUser.sessionId||"",()=>{setHubOpen(false);onNavigateToSparks()})}>
        <SparkQuestAnnouncementPopup username={currentUsername}
          sessionId={currentUser.sessionId || ""}
          blocked={!shortcutVisible || hubOpen || Boolean(popupMessage)}
          onJoin={() => { setHubOpen(false); onNavigateToSparks(); }}/>
      </FinalCollectionAnnouncementSlot>
      {/* data-announcement-media-spotlight-v4 */}
      {tickerTarget && tickerItems.length ? createPortal(
        <section
          className="qaa-ticker"
          data-announcement-ticker-v1="true"
          data-priority={tickerPriority}
          data-mode={tickerMode}
          aria-label="ข้อความประกาศ"
        >
          <div className="qaa-ticker__label" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M4 13V9l13-5v14L4 13Z" />
              <path d="M7 14.2 8.5 20h3L10 15.4M17 8.5a4 4 0 0 1 0 5" />
            </svg>
            <span>ประกาศ</span>
          </div>
          <div className="qaa-ticker__viewport">
            {tickerMode === "scroll" ? (
              <div className="qaa-ticker__track" style={{ "--qaa-duration": `${tickerDuration}s` } as React.CSSProperties}>
                {[false, true].map((duplicate) => (
                  <div key={String(duplicate)} className="qaa-ticker__segment" aria-hidden={duplicate || undefined}>
                    {tickerItems.map((item) => (
                      <span
                        key={`${duplicate ? "copy" : "main"}-${item.id}`}
                        className="qaa-ticker__item"
                        style={{ color: item.color }}
                      >
                        {item.text}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ) : tickerMode === "rotate" && tickerItems.length > 1 ? (
              <div
                key={tickerItems[tickerIndex]?.id}
                className="qaa-ticker__static qaa-ticker__rotate"
                style={{ color: tickerItems[tickerIndex]?.color }}
              >
                {tickerItems[tickerIndex]?.text}
              </div>
            ) : (
              <div className="qaa-ticker__static">
                {tickerItems.map((item, index) => (
                  <React.Fragment key={item.id}>
                    {index ? <span className="qaa-ticker__separator" aria-hidden="true">•</span> : null}
                    <span style={{ color: item.color }}>{item.text}</span>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
          {manageAllowed ? (
            <button
              type="button"
              className="qaa-ticker__edit"
              aria-label="สร้างหรือแก้ไขข้อความบนแถบประกาศ"
              title="จัดการข้อความ"
              onClick={() => {
                setDraft({ ...emptyDraft(currentUser), displayMode: "Banner" });
                setView("control");
                setHubOpen(true);
              }}
            >
              ✎
            </button>
          ) : null}
        </section>,
        tickerTarget
      ) : null}

      {shortcutVisible ? <button
        type="button"
        data-announcement-delivery-v3="true"
        onClick={() => {
          onOpenShortcut();
          setHubOpen(true);
          setView("inbox");
        }}
        className="dashboard-announcement-shortcut grid place-items-center rounded-full border border-violet-200 bg-white text-violet-700 shadow-[0_8px_24px_rgba(76,29,149,0.15)] transition hover:-translate-y-0.5 hover:bg-violet-50"
        title="ประกาศและกล่องข้อความ"
        aria-label="ประกาศและกล่องข้อความ"
        aria-haspopup="dialog"
        aria-expanded={hubOpen}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4M12 2v1" />
        </svg>
        {unreadAnnouncements.length ? (
          <span className="absolute -right-1 -top-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded-full border-2 border-white bg-rose-600 px-1.5 text-[10px] font-black text-white">
            {unreadAnnouncements.length > 99 ? "99+" : unreadAnnouncements.length}
          </span>
        ) : null}
      </button> : null}

      {popupMessage && (!hubOpen || (view === "control" && popupFromPublishedAnnouncement)) && mediaOnlyMode ? (
        spotlightMedia ? (
          <div className="pointer-events-none fixed inset-0 z-[150] flex items-center justify-center">
            <div className="pointer-events-auto relative max-h-[92vh] max-w-[94vw] overflow-hidden rounded-[28px] shadow-[0_24px_80px_rgba(15,23,42,0.32)]">
              <button
                type="button"
                onClick={() => void acknowledgePopup()}
                className="absolute right-3 top-3 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/70 text-lg font-black text-white shadow-lg backdrop-blur-sm transition hover:bg-slate-950"
                aria-label="ปิดประกาศ"
              >
                ×
              </button>

              {spotlightMedia.type === "image" ? (
                <a
                  href={announcementDetailUrl(popupMessage.id, spotlightMedia.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block cursor-pointer bg-transparent p-0"
                  aria-label={`เปิดรูปและประกาศฉบับเต็ม: ${popupMessage.title}`}
                >
                  <img
                    src={spotlightMedia.url}
                    alt={spotlightMedia.label || popupMessage.title}
                    className="block max-h-[92vh] max-w-[94vw] object-contain"
                  />
                </a>
              ) : (
                <video
                  src={spotlightMedia.url}
                  controls
                  onClick={() => setMediaDescriptionOpen((current) => !current)}
                  className="block max-h-[92vh] max-w-[94vw] bg-transparent object-contain"
                />
              )}

              {mediaDescriptionOpen && popupMessage.body ? (
                <button
                  type="button"
                  onClick={() => setMediaDescriptionOpen(false)}
                  className="absolute inset-x-0 bottom-0 z-10 max-h-[46%] overflow-y-auto bg-slate-950/90 px-5 py-4 text-left text-sm leading-7 text-white backdrop-blur-md sm:px-7 sm:py-5"
                >
                  <span className="mb-1 block text-xs font-black text-violet-200">
                    {popupMessage.title}
                  </span>
                  <span className="block whitespace-pre-wrap">
                    {popupMessage.body}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      ) : popupMessage && (!hubOpen || (view === "control" && popupFromPublishedAnnouncement)) ? (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md">
          <div
            className={`overflow-hidden border border-white/20 bg-white shadow-[0_40px_120px_rgba(15,23,42,0.5)] ${
              popupMessage.displayMode === "Full Screen" || spotlightMode
                ? "h-[94vh] w-[96vw] rounded-[34px]"
                : "max-h-[92vh] w-full max-w-3xl rounded-[34px]"
            }`}
          >
            <div className={`bg-gradient-to-r ${priorityClasses(popupMessage.priority).panel} px-7 py-6 text-white`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="rounded-full border border-white/25 bg-white/15 px-3 py-1 text-[10px] font-black uppercase tracking-[0.16em]">{popupMessage.category}</span>
                <span className="text-xs font-bold text-white/80">{formatDateTime(popupMessage.startsAt)}</span>
              </div>
              <h2 className="mt-4 text-2xl font-black sm:text-3xl">{popupMessage.title}</h2>
              <div className="mt-2 text-sm font-bold text-white/80">จาก: {popupMessage.createdByName || popupMessage.createdBy}</div>
            </div>
            {spotlightMode ? (
              <div className="flex h-[calc(94vh-92px)] flex-col overflow-hidden bg-slate-950">
                <div className="flex min-h-0 flex-1 items-center justify-center p-4 sm:p-6">
                  {spotlightMedia ? <div className="w-full"><MediaPreview media={spotlightMedia} announcement={popupMessage} spotlight /></div> : <div className="text-white">ไม่พบ Media</div>}
                </div>
                {popupMessage.body ? (
                  <details className="border-t border-white/10 bg-slate-900 px-5 py-3 text-white">
                    <summary className="cursor-pointer text-sm font-black">ดูรายละเอียดประกาศ</summary>
                    <div className="mt-3 whitespace-pre-wrap text-sm leading-7 text-white/75">{popupMessage.body}</div>
                  </details>
                ) : null}
                {popupMessage.media.length > 1 ? (
                  <div className="flex gap-3 overflow-x-auto border-t border-white/10 bg-slate-900 p-3">
                    {popupMessage.media.slice(1).map((media) => <div key={media.id} className="min-w-[180px] max-w-[260px]"><MediaPreview media={media} announcement={popupMessage} /></div>)}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="max-h-[62vh] overflow-y-auto p-7">
                <div className="whitespace-pre-wrap text-base leading-8 text-slate-700">{popupMessage.body}</div>
                {popupMessage.media.length ? <div className="mt-6 space-y-4">{popupMessage.media.map((media) => <MediaPreview key={media.id} media={media} announcement={popupMessage} />)}</div> : null}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 bg-slate-50 px-7 py-5">
              {popupMessage.popupMode !== "Until Acknowledged" &&
              popupMessage.actionRequired !== "Acknowledge" ? (
                <button
                  type="button"
                  onClick={readLater}
                  className="rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm font-black text-slate-600"
                >
                  อ่านภายหลัง
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void acknowledgePopup()}
                className="rounded-2xl bg-gradient-to-r from-violet-700 to-fuchsia-600 px-6 py-3 text-sm font-black text-white shadow-lg"
              >
                รับทราบ
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {shortcutVisible && hubOpen ? (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-md sm:p-6">
          <div role="dialog" aria-label="ประกาศและกล่องข้อความ" className="flex max-h-[94vh] w-full max-w-[1500px] flex-col overflow-hidden rounded-[34px] border border-white/30 bg-[#f7f5ff] shadow-[0_40px_120px_rgba(15,23,42,0.5)]">
            <header className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-violet-950 via-violet-800 to-fuchsia-700 px-6 py-5 text-white">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
                  ศูนย์จัดการการสื่อสาร
                </div>
                <div className="mt-1 text-2xl font-black">
                  ประกาศและกล่องข้อความ
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHubOpen(false)}
                className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-black hover:bg-white/20"
              >
                ปิด
              </button>
            </header>

            <div className="grid grid-cols-2 gap-2 border-b border-violet-100 bg-white p-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => setView("inbox")}
                className={`rounded-2xl px-4 py-3 text-sm font-black ${
                  view === "inbox"
                    ? "bg-violet-700 text-white"
                    : "bg-slate-50 text-slate-600"
                }`}
              >
                ประกาศของฉัน ({unreadAnnouncements.length})
              </button>
              {manageAllowed ? (
                <button
                  type="button"
                  onClick={() => setView("control")}
                  className={`rounded-2xl px-4 py-3 text-sm font-black ${
                    view === "control"
                      ? "bg-violet-700 text-white"
                      : "bg-slate-50 text-slate-600"
                  }`}
                >
                  จัดการประกาศ
                </button>
              ) : null}
              {manageAllowed ? (
                <button
                  type="button"
                  onClick={() => setView("analytics")}
                  className={`rounded-2xl px-4 py-3 text-sm font-black ${
                    view === "analytics"
                      ? "bg-violet-700 text-white"
                      : "bg-slate-50 text-slate-600"
                  }`}
                >
                  สถิติการอ่าน
                </button>
              ) : null}
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {view === "inbox" ? (
                <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
                  <div className="space-y-3">
                    <div
                      className="relative z-20 rounded-2xl border border-violet-200 bg-white p-3 shadow-sm"
                      onBlur={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                          setAnnouncementPickerOpen(false);
                        }
                      }}
                    >
                      <label htmlFor="qa-announcement-title-picker" className="mb-2 block text-xs font-bold text-slate-700">
                        ค้นหาและเลือกประกาศ (ล่าสุดก่อน)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="qa-announcement-title-picker"
                          type="text"
                          value={announcementPickerQuery}
                          placeholder="พิมพ์ชื่อประกาศ หรือเลือกจากรายการ"
                          autoComplete="off"
                          role="combobox"
                          aria-autocomplete="list"
                          aria-expanded={announcementPickerOpen}
                          aria-controls="qa-announcement-picker-results"
                          onFocus={(event) => {
                            event.currentTarget.select();
                            setAnnouncementPickerOpen(true);
                          }}
                          onChange={(event) => {
                            setAnnouncementPickerQuery(event.target.value);
                            setAnnouncementPickerIndex(0);
                            setAnnouncementPickerOpen(true);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              setAnnouncementPickerOpen(false);
                            } else if (event.key === "ArrowDown") {
                              event.preventDefault();
                              setAnnouncementPickerOpen(true);
                              setAnnouncementPickerIndex((index) => Math.min(index + 1, announcementPickerResults.length - 1));
                            } else if (event.key === "ArrowUp") {
                              event.preventDefault();
                              setAnnouncementPickerOpen(true);
                              setAnnouncementPickerIndex((index) => Math.max(0, index - 1));
                            } else if (event.key === "Enter" && announcementPickerOpen && announcementPickerResults.length > 0) {
                              event.preventDefault();
                              chooseAnnouncementFromPicker(announcementPickerResults[Math.max(0, Math.min(announcementPickerIndex, announcementPickerResults.length - 1))]);
                              event.currentTarget.blur();
                            }
                          }}
                          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                        />
                        {announcementPickerQuery ? (
                          <button
                            type="button"
                            title="ล้างคำค้นหา"
                            aria-label="ล้างคำค้นหาประกาศ"
                            onClick={() => {
                              setAnnouncementPickerQuery("");
                              setAnnouncementPickerIndex(0);
                              setAnnouncementPickerOpen(true);
                              document.getElementById("qa-announcement-title-picker")?.focus();
                            }}
                            className="rounded-lg px-2 py-2 text-sm text-slate-500 hover:bg-slate-100"
                          >
                            ✕
                          </button>
                        ) : null}
                        <button
                          type="button"
                          aria-label="แสดงรายชื่อประกาศ"
                          aria-expanded={announcementPickerOpen}
                          onClick={() => {
                            setAnnouncementPickerOpen((open) => !open);
                            setAnnouncementPickerIndex(0);
                          }}
                          className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-xs font-bold text-violet-700"
                        >
                          ▾
                        </button>
                      </div>
                      {announcementPickerOpen ? (
                        <div
                          id="qa-announcement-picker-results"
                          role="listbox"
                          aria-label="รายชื่อประกาศเรียงตามวันที่ล่าสุด"
                          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-2xl border border-violet-200 bg-white p-1 shadow-xl"
                        >
                          {announcementPickerResults.length ? announcementPickerResults.map((item, index) => (
                            <button
                              key={item.id}
                              type="button"
                              role="option"
                              aria-selected={selectedMessage?.id === item.id}
                              onClick={() => chooseAnnouncementFromPicker(item)}
                              className={`flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left hover:bg-violet-50 focus:bg-violet-50 focus:outline-none ${index === announcementPickerIndex ? "bg-violet-50" : ""}`}
                            >
                              <span className="w-full truncate text-xs font-bold text-slate-800">{item.title}</span>
                              <span className="text-[10px] text-slate-500">{formatDateTime(item.startsAt || item.createdAt)}</span>
                            </button>
                          )) : (
                            <div className="px-3 py-5 text-center text-xs text-slate-500">ไม่พบประกาศที่ค้นหา</div>
                          )}
                        </div>
                      ) : null}
                    </div>
                    <FinalCollectionAnnouncementInbox onJoin={()=>startFinalCollectionFromAnnouncement(currentUsername,currentUser.sessionId||"",()=>{setHubOpen(false);onNavigateToSparks()})}/>
                    <SparkQuestAnnouncementInbox onJoin={() => { setHubOpen(false); onNavigateToSparks(); }}/>
                    {myAnnouncements.length ? (
                      myAnnouncements.map((item) => {
                        const receipt = myReceiptMap.get(item.id);
                        const deliveryRead = item.id === THANK_YOU_SUPPORT_ANNOUNCEMENT_ID || isCurrentDeliveryRead(
                          item,
                          receipt,
                          new Date()
                        );
                        return (
                          <button
                            type="button"
                            key={item.id}
                            onClick={() => openInboxMessage(item)}
                            className={`w-full rounded-[24px] border p-4 text-left transition hover:border-violet-300 ${
                              selectedMessage?.id === item.id
                                ? "border-violet-500 bg-violet-50 ring-2 ring-violet-200"
                                : deliveryRead
                                  ? "border-slate-200 bg-white"
                                  : "border-violet-300 bg-violet-50 shadow-md"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <span
                                className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${
                                  priorityClasses(item.priority).badge
                                }`}
                              >
                                {PRIORITY_LABELS[item.priority]}
                              </span>
                              {!deliveryRead ? (
                                <span className="h-2.5 w-2.5 rounded-full bg-violet-600" />
                              ) : null}
                            </div>
                            <div className="mt-3 font-black text-slate-950">
                              {item.title}
                            </div>
                            <div className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
                              {item.body}
                            </div>
                            <div className="mt-3 text-[10px] font-bold text-slate-400">
                              {formatDateTime(item.startsAt)} •{" "}
                              {STATUS_LABELS[announcementStatus(item)]}
                            </div>
                          </button>
                        );
                      })
                    ) : (
                      <div className="rounded-[24px] border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                        ยังไม่มีประกาศ
                      </div>
                    )}
                  </div>

                  <div className="min-h-[420px] rounded-[28px] border border-violet-100 bg-white p-6 shadow-sm">
                    {selectedMessage ? (
                      <>
                        {selectedMessage.media[0]?.type === "image" ? <div className="mb-6"><MediaPreview media={selectedMessage.media[0]} announcement={selectedMessage} /></div> : null}
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div>
                            <div className="text-xs font-black uppercase tracking-[0.16em] text-violet-600">
                              {CATEGORY_LABELS[selectedMessage.category] || selectedMessage.category}
                            </div>
                            <h2 className="mt-2 text-2xl font-black text-slate-950">
                              {selectedMessage.title}
                            </h2>
                            <div className="mt-2 text-sm font-bold text-slate-500">
                              จาก:{" "}
                              {selectedMessage.createdByName ||
                                selectedMessage.createdBy}{" "}
                              • {formatDateTime(selectedMessage.startsAt)}
                            </div>
                          </div>
                          <span
                            className={`rounded-full border px-3 py-1.5 text-xs font-black ${
                              priorityClasses(selectedMessage.priority).badge
                            }`}
                          >
                            {PRIORITY_LABELS[selectedMessage.priority]}
                          </span>
                        </div>
                        <div className="mt-6 whitespace-pre-wrap text-sm leading-8 text-slate-700">
                          {selectedMessage.body}
                        </div>
                        {selectedMessage.media.length ? (
                          <div className="mt-6 space-y-4">
                            {selectedMessage.media.map((media) => (
                              <MediaPreview key={media.id} media={media} announcement={selectedMessage} />
                            ))}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <div className="flex min-h-[380px] items-center justify-center text-center">
                        <div>
                          <div className="text-4xl">📩</div>
                          <div className="mt-4 text-lg font-black text-slate-900">
                            เลือกประกาศเพื่อดูรายละเอียด
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : null}

              {view === "control" && manageAllowed ? (
                <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_430px]">
                  <section className="rounded-[28px] border border-violet-100 bg-white p-6 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-black uppercase tracking-[0.16em] text-violet-600">
                          สร้างประกาศ
                        </div>
                        <div className="mt-1 text-2xl font-black text-slate-950">
                          {draft.id ? "แก้ไขประกาศ" : "ประกาศใหม่"}
                        </div>
                      </div>
                      {draft.id ? (
                        <button
                          type="button"
                          onClick={() => setDraft(emptyDraft(currentUser))}
                          className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-600"
                        >
                          สร้างใหม่
                        </button>
                      ) : null}
                    </div>

                    <div className="mt-6 grid gap-4 md:grid-cols-2">
                      <div className="md:col-span-2 rounded-[22px] border border-violet-200 bg-violet-50/60 p-4">
                        <div className="text-sm font-black text-slate-900">รูปแบบประกาศ</div>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => setDraft({ ...draft, displayMode: "Media Only" })}
                            className={`rounded-2xl border px-4 py-3 text-left transition ${draft.displayMode !== "Banner" ? "border-violet-500 bg-violet-600 text-white shadow-md" : "border-violet-200 bg-white text-slate-700 hover:border-violet-400"}`}
                          >
                            <span className="block text-sm font-black">Media Popup</span>
                            <span className={`mt-1 block text-xs ${draft.displayMode !== "Banner" ? "text-violet-100" : "text-slate-500"}`}>รูปภาพหรือวิดีโอแบบเดิม</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraft({ ...draft, displayMode: "Banner", reminderEnabled: false })}
                            className={`rounded-2xl border px-4 py-3 text-left transition ${draft.displayMode === "Banner" ? "border-fuchsia-500 bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-md" : "border-violet-200 bg-white text-slate-700 hover:border-violet-400"}`}
                          >
                            <span className="block text-sm font-black">แถบข้อความ Dashboard</span>
                            <span className={`mt-1 block text-xs ${draft.displayMode === "Banner" ? "text-fuchsia-100" : "text-slate-500"}`}>Text เท่านั้น ไม่ใช้รูปหรือไฟล์</span>
                          </button>
                        </div>
                      </div>

                      <label className="md:col-span-2">
                        <span className="mb-2 block text-xs font-black text-slate-500">
                          {draft.displayMode === "Banner" ? "ข้อความบนแถบ" : "หัวข้อประกาศ"}
                        </span>
                        <input
                          value={draft.title}
                          maxLength={draft.displayMode === "Banner" ? 500 : undefined}
                          onChange={(event) =>
                            setDraft({ ...draft, title: event.target.value })
                          }
                          placeholder={draft.displayMode === "Banner" ? "เช่น แจ้งกำหนดส่งงาน; ปิดระบบเวลา 22:00 น." : undefined}
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
                        />
                        {draft.displayMode === "Banner" ? (
                          <span className="mt-1 flex items-center justify-between gap-3 text-[10px] font-bold text-slate-400">
                            <span>ใช้ ; เพื่อแบ่งเป็นข้อความใหม่ ระบบจะข้ามส่วนที่เว้นว่าง</span>
                            <span>{draft.title.length}/500</span>
                          </span>
                        ) : null}
                      </label>

                      <label>
                        <span className="mb-2 block text-xs font-black text-slate-500">
                          ประเภท
                        </span>
                        <select
                          value={draft.category}
                          onChange={(event) =>
                            setDraft({ ...draft, category: event.target.value })
                          }
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"
                        >
                          {CATEGORY_OPTIONS.map((item) => (
                            <option key={item} value={item}>
                              {CATEGORY_LABELS[item] || item}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        <span className="mb-2 block text-xs font-black text-slate-500">
                          ระดับประกาศ
                        </span>
                        <select
                          value={draft.priority}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              priority: event.target.value as AnnouncementPriority,
                            })
                          }
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"
                        >
                          <option value="Normal">ปกติ</option>
                          <option value="Important">สำคัญ</option>
                          <option value="Urgent">เร่งด่วน</option>
                        </select>
                      </label>

                      {draft.displayMode === "Banner" ? (
                        <div className="md:col-span-2 rounded-[24px] border border-fuchsia-200 bg-gradient-to-br from-violet-50 to-fuchsia-50 p-4 sm:p-5">
                          <div className="text-sm font-black text-slate-900">การแสดงผลบน Dashboard</div>
                          <div className="mt-3 grid gap-2 md:grid-cols-3">
                            {TICKER_MODE_OPTIONS.map((option) => (
                              <button
                                key={option.value}
                                type="button"
                                onClick={() => setDraft({ ...draft, tickerMode: option.value })}
                                className={`rounded-2xl border px-4 py-3 text-left transition ${draft.tickerMode === option.value ? "border-violet-500 bg-white text-violet-800 shadow-md ring-2 ring-violet-100" : "border-violet-100 bg-white/60 text-slate-600 hover:border-violet-300"}`}
                              >
                                <span className="block text-sm font-black">{option.label}</span>
                                <span className="mt-1 block text-[11px] leading-5 text-slate-500">{option.detail}</span>
                              </button>
                            ))}
                          </div>
                          <div className="mt-5 border-t border-violet-200/80 pt-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-black text-slate-700">สีตัวอักษร</div>
                                <div className="mt-0.5 text-[11px] text-slate-500">เลือกสีสำเร็จรูป หรือกดช่องสีเพื่อเลือกเอง</div>
                              </div>
                              <div className="flex items-center gap-2 rounded-xl border border-violet-200 bg-white px-2.5 py-2">
                                <input
                                  type="color"
                                  value={draft.tickerTextColor}
                                  onChange={(event) => setDraft({ ...draft, tickerTextColor: event.target.value.toUpperCase() })}
                                  className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
                                  aria-label="เลือกสีตัวอักษรเอง"
                                />
                                <span className="text-xs font-black text-slate-600">{draft.tickerTextColor}</span>
                              </div>
                            </div>
                            <div className="mt-3 flex flex-wrap gap-2">
                              {TICKER_TEXT_COLORS.map((option) => (
                                <button
                                  key={option.value}
                                  type="button"
                                  onClick={() => setDraft({ ...draft, tickerTextColor: option.value })}
                                  className={`flex items-center gap-2 rounded-xl border bg-white px-3 py-2 text-xs font-bold transition ${draft.tickerTextColor === option.value ? "border-violet-500 ring-2 ring-violet-100" : "border-slate-200 hover:border-violet-300"}`}
                                  aria-pressed={draft.tickerTextColor === option.value}
                                >
                                  <span
                                    className="h-4 w-4 rounded-full border border-slate-300"
                                    style={{ backgroundColor: option.value }}
                                    aria-hidden="true"
                                  />
                                  {option.label}
                                </button>
                              ))}
                            </div>
                            <div className="mt-4 rounded-2xl border border-violet-100 bg-white px-4 py-3">
                              <div className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-400">ตัวอย่าง</div>
                              <div className="mt-1 truncate text-sm font-bold" style={{ color: draft.tickerTextColor }}>
                                {splitTickerText(draft.title).join("  •  ") || "ข้อความตัวอย่างจะแสดงตรงนี้"}
                              </div>
                            </div>
                          </div>
                          <label className="mt-4 block">
                            <span className="mb-2 block text-xs font-black text-slate-500">แสดงถึง</span>
                            <DateTime24Input
                              value={draft.endsAt}
                              min={localDateTimeInput(new Date())}
                              onValueChange={value => setDraft({ ...draft, endsAt: value })}
                              className="w-full rounded-2xl border border-violet-200 bg-white px-4 py-3 sm:max-w-sm"
                            />
                          </label>
                          <div className="mt-3 text-xs leading-5 text-violet-700">ข้อความจะแสดงทันทีตามผู้รับที่เลือก และหยุดอัตโนมัติตามเวลานี้</div>
                        </div>
                      ) : null}

                      <div
                        data-announcement-schedule-redesign-v2="true"
                        className={`${draft.displayMode === "Banner" ? "hidden" : ""} md:col-span-2 rounded-[24px] border border-violet-200 bg-gradient-to-br from-violet-50 to-fuchsia-50/50 p-4 sm:p-5`}
                      >
                        <div className="text-sm font-black text-slate-900">
                          การแจ้งเตือน
                        </div>

                        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-lg font-black text-white">
                            ✓
                          </span>
                          <div>
                            <div className="text-sm font-black text-emerald-900">
                              แจ้งทันทีหลังบันทึก
                            </div>
                            <div className="mt-0.5 text-xs text-emerald-700">
                              ผู้รับที่เปิดเว็บอยู่จะเห็น Popup ทันที ผู้รับที่ยังไม่เข้าเว็บจะเห็นเมื่อเข้าใช้งาน
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              reminderEnabled: !draft.reminderEnabled,
                            })
                          }
                          className={`mt-3 flex w-full items-center justify-between gap-4 rounded-2xl border px-4 py-3 text-left transition ${
                            draft.reminderEnabled
                              ? "border-violet-500 bg-violet-600 text-white shadow-md"
                              : "border-violet-200 bg-white text-slate-700 hover:border-violet-400"
                          }`}
                        >
                          <span>
                            <span className="block text-sm font-black">
                              แจ้งเตือนซ้ำตามกำหนด
                            </span>
                            <span
                              className={`mt-0.5 block text-xs ${
                                draft.reminderEnabled
                                  ? "text-violet-100"
                                  : "text-slate-500"
                              }`}
                            >
                              เลือกแจ้งซ้ำครั้งเดียว หรือแจ้งทุกวันตามช่วงวันที่
                            </span>
                          </span>
                          <span
                            className={`relative h-7 w-12 rounded-full transition ${
                              draft.reminderEnabled
                                ? "bg-white/30"
                                : "bg-slate-200"
                            }`}
                          >
                            <span
                              className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${
                                draft.reminderEnabled ? "left-6" : "left-1"
                              }`}
                            />
                          </span>
                        </button>

                        {draft.reminderEnabled ? (
                          <div
                            data-announcement-daily-reminder-v1="true"
                            className="mt-4 rounded-2xl border border-violet-200 bg-white p-4"
                          >
                            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-violet-50 p-1.5">
                              <button
                                type="button"
                                onClick={() => updateReminderRepeatMode("once")}
                                className={`rounded-xl px-3 py-2.5 text-xs font-black transition ${
                                  draft.repeatMode !== "daily"
                                    ? "bg-white text-violet-700 shadow-sm"
                                    : "text-slate-500 hover:text-violet-700"
                                }`}
                              >
                                แจ้งครั้งเดียว
                              </button>
                              <button
                                type="button"
                                onClick={() => updateReminderRepeatMode("daily")}
                                className={`rounded-xl px-3 py-2.5 text-xs font-black transition ${
                                  draft.repeatMode === "daily"
                                    ? "bg-violet-600 text-white shadow-sm"
                                    : "text-slate-500 hover:text-violet-700"
                                }`}
                              >
                                แจ้งทุกวัน
                              </button>
                            </div>

                            <div className="mt-4 text-sm font-black text-slate-900">
                              {draft.repeatMode === "daily"
                                ? "ช่วงวันที่และเวลาแจ้งประจำวัน"
                                : "วันและเวลาแจ้งซ้ำ"}
                            </div>
                            <div
                              className={`mt-3 grid gap-3 ${
                                draft.repeatMode === "daily"
                                  ? "sm:grid-cols-2 lg:grid-cols-3"
                                  : "sm:grid-cols-2"
                              }`}
                            >
                              <label>
                                <span className="mb-2 block text-xs font-black text-slate-500">
                                  {draft.repeatMode === "daily"
                                    ? "วันที่เริ่มต้น"
                                    : "วันที่แจ้งซ้ำ"}
                                </span>
                                <input
                                  type="date"
                                  value={draftReminderDate}
                                  onClick={(event) =>
                                    event.currentTarget.showPicker?.()
                                  }
                                  onChange={(event) =>
                                    updateReminderDate(event.target.value)
                                  }
                                  className="w-full rounded-2xl border border-violet-200 bg-white px-4 py-3"
                                />
                              </label>

                              {draft.repeatMode === "daily" ? (
                                <label>
                                  <span className="mb-2 block text-xs font-black text-slate-500">
                                    วันที่สิ้นสุด
                                  </span>
                                  <input
                                    type="date"
                                    value={draftDailyEndDate}
                                    onClick={(event) =>
                                      event.currentTarget.showPicker?.()
                                    }
                                    onChange={(event) =>
                                      updateDailyEndDate(event.target.value)
                                    }
                                    className="w-full rounded-2xl border border-violet-200 bg-white px-4 py-3"
                                  />
                                </label>
                              ) : null}

                              <label>
                                <span className="mb-2 block text-xs font-black text-slate-500">
                                  {draft.repeatMode === "daily"
                                    ? "เวลาแจ้งประจำวัน"
                                    : "เวลาแจ้งซ้ำ"}
                                </span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={5}
                                  value={draftReminderTime}
                                  placeholder="เช่น 09:00"
                                  onChange={(event) =>
                                    updateReminderTime(event.target.value)
                                  }
                                  className="w-full rounded-2xl border border-violet-200 bg-white px-4 py-3 text-center font-black tracking-wider"
                                />
                              </label>
                            </div>
                            <div className="mt-2 text-xs text-slate-500">
                              {draft.repeatMode === "daily"
                                ? "ระบบจะแจ้งวันละ 1 ครั้งตามเวลานี้ ตั้งแต่วันที่เริ่มต้นจนถึงวันที่สิ้นสุด"
                                : "พิมพ์เวลาแบบ 24 ชั่วโมง เช่น 09:00 หรือพิมพ์ 0900 ระบบจะจัดเป็น 09:00"}
                            </div>
                          </div>
                        ) : null}

                        <div className="mt-4 rounded-2xl border border-violet-200 bg-white p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-sm font-black text-slate-900">
                              สรุปการแจ้งเตือน
                            </div>
                            <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-black text-violet-700">
                              {scheduleStatus.label}
                            </span>
                          </div>
                          <div className="mt-3 grid gap-2 text-xs leading-5 text-slate-600">
                            <div>รอบแรก: ทันทีหลังบันทึก</div>
                            <div>
                              รอบแจ้งซ้ำ:{" "}
                              {draft.reminderEnabled
                                ? draft.repeatMode === "daily"
                                  ? formatThaiDailySchedule(
                                      draftReminderDate,
                                      draftDailyEndDate,
                                      draftReminderTime
                                    )
                                  : formatThaiSchedule(
                                      draftReminderDate,
                                      draftReminderTime
                                    )
                                : "ไม่แจ้งซ้ำ"}
                            </div>
                            <div className="font-black text-violet-700">
                              {scheduleStatus.detail}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className={`${draft.displayMode === "Banner" ? "hidden" : ""} md:col-span-2 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3`}>
                        <div className="text-xs font-black text-violet-800">
                          Media Popup
                        </div>
                        <div className="mt-1 text-xs leading-5 text-violet-700">
                          แสดงเฉพาะรูปภาพหรือวิดีโอบนหน้าเว็บ ไม่มีกรอบและไม่มีพื้นที่ว่างรอบ Media ผู้ใช้กด Media เพื่ออ่านรายละเอียดได้
                        </div>
                      </div>

                      <label className={`${draft.displayMode === "Banner" ? "hidden" : ""} md:col-span-2`}>
                        <span className="mb-2 block text-xs font-black text-slate-500">
                          รายละเอียดเมื่อกด Media
                        </span>
                        <textarea
                          value={draft.body}
                          onChange={(event) =>
                            setDraft({ ...draft, body: event.target.value })
                          }
                          rows={8}
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 leading-7 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
                        />
                      </label>
                    </div>

                    <div className={`${draft.displayMode === "Banner" ? "hidden" : ""} mt-6 rounded-[24px] border border-slate-200 bg-slate-50 p-4`}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-black text-slate-900">
                            เพิ่มรูปภาพหรือวิดีโอ
                          </div>
                          <div className="mt-1 text-xs text-slate-500">
                            แนบ Media สูงสุด 5 ไฟล์ และไม่เกิน 700 KB ต่อไฟล์
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="rounded-xl bg-gradient-to-r from-violet-700 to-fuchsia-600 px-4 py-2.5 text-sm font-black text-white shadow-md"
                        >
                          เลือกไฟล์
                        </button>
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          accept="image/*,video/*"
                          onChange={(event) => void handleFilesSelected(event)}
                          className="hidden"
                        />
                      </div>
                      {uploadMessage ? (
                        <div className="mt-3 rounded-xl border border-violet-100 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-700">
                          {uploadMessage}
                        </div>
                      ) : null}

                      <div className="mt-4 text-xs font-black uppercase tracking-[0.12em] text-slate-400">
                        หรือแนบด้วย URL
                      </div>
                      <div className="mt-3 grid gap-3 md:grid-cols-[140px_minmax(0,1fr)_minmax(0,0.7fr)_auto]">
                        <select
                          value={mediaType}
                          onChange={(event) =>
                            setMediaType(event.target.value as AnnouncementMediaType)
                          }
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2"
                        >
                          <option value="image">รูปภาพ</option>
                          <option value="video">วิดีโอ</option>
                        </select>
                        <input
                          value={mediaUrl}
                          onChange={(event) => setMediaUrl(event.target.value)}
                          placeholder="URL รูปภาพหรือวิดีโอ"
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2"
                        />
                        <input
                          value={mediaLabel}
                          onChange={(event) => setMediaLabel(event.target.value)}
                          placeholder="ชื่อ Media"
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2"
                        />
                        <button
                          type="button"
                          onClick={addMedia}
                          className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-black text-white"
                        >
                          เพิ่ม
                        </button>
                      </div>
                      {draft.media.length ? (
                        <div className="mt-3 space-y-2">
                          {draft.media.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                            >
                              <span className="truncate">
                                {item.type}: {item.label || item.url}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    media: draft.media.filter(
                                      (media) => media.id !== item.id
                                    ),
                                  })
                                }
                                className="font-black text-rose-600"
                              >
                                ลบ
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="mt-6 rounded-[24px] border border-violet-100 bg-violet-50/50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-sm font-black text-slate-900">
                          ผู้รับประกาศ
                        </div>
                        <ToggleChoice
                          active={draft.targetAll}
                          label="ผู้ใช้ทั้งหมด"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              targetAll: !draft.targetAll,
                            })
                          }
                        />
                      </div>

                      {!draft.targetAll ? (
                        <div className="mt-4 space-y-5">
                          <div>
                            <div className="mb-2 text-xs font-black text-slate-500">
                              ส่งตาม Role
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {ROLE_OPTIONS.map((role) => (
                                <ToggleChoice
                                  key={role}
                                  label={role}
                                  active={draft.targetRoles.includes(role)}
                                  onClick={() =>
                                    setDraft({
                                      ...draft,
                                      targetRoles: draft.targetRoles.includes(role)
                                        ? draft.targetRoles.filter(
                                            (item) => item !== role
                                          )
                                        : [...draft.targetRoles, role],
                                    })
                                  }
                                />
                              ))}
                            </div>
                          </div>

                          {teams.length ? (
                            <div>
                              <div className="mb-2 text-xs font-black text-slate-500">
                                ส่งตาม Team
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {teams.map((team) => (
                                  <ToggleChoice
                                    key={team}
                                    label={team}
                                    active={draft.targetTeams.includes(team)}
                                    onClick={() =>
                                      setDraft({
                                        ...draft,
                                        targetTeams: draft.targetTeams.includes(team)
                                          ? draft.targetTeams.filter(
                                              (item) => item !== team
                                            )
                                          : [...draft.targetTeams, team],
                                      })
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          ) : null}

                          <div>
                            <div className="mb-2 text-xs font-black text-slate-500">
                              ส่งราย User
                            </div>
                            <input
                              value={search}
                              onChange={(event) => setSearch(event.target.value)}
                              placeholder="ค้นหาชื่อ Username Role หรือ Team"
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                            />
                            <div className="mt-3 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2">
                              {filteredUsers.map((user) => {
                                const key = normalize(user.username);
                                const active =
                                  draft.targetUsernames.includes(key);
                                return (
                                  <button
                                    type="button"
                                    key={key}
                                    onClick={() =>
                                      setDraft({
                                        ...draft,
                                        targetUsernames: active
                                          ? draft.targetUsernames.filter(
                                              (item) => item !== key
                                            )
                                          : [...draft.targetUsernames, key],
                                      })
                                    }
                                    className={`mb-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
                                      active
                                        ? "bg-violet-600 text-white"
                                        : "hover:bg-violet-50"
                                    }`}
                                  >
                                    <span className="font-black">
                                      {user.displayName}
                                    </span>
                                    <span className="opacity-70">
                                      {user.role}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {saveMessage ? (
                      <div className="mt-4 rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm font-bold text-violet-800">
                        {saveMessage}
                      </div>
                    ) : null}

                    <div className="mt-5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => void saveAnnouncement()}
                        disabled={busy}
                        className="rounded-2xl bg-gradient-to-r from-violet-700 to-fuchsia-600 px-6 py-3 text-sm font-black text-white shadow-lg disabled:opacity-50"
                      >
                        {busy
                          ? "กำลังบันทึก..."
                          : draft.displayMode === "Banner"
                            ? draft.id ? "บันทึกข้อความ" : "แสดงข้อความบน Dashboard"
                          : draft.id
                            ? "บันทึกและส่งรอบใหม่"
                            : draft.reminderEnabled
                              ? draft.repeatMode === "daily"
                                ? "บันทึก ส่งทันที และตั้งเตือนทุกวัน"
                                : "บันทึก ส่งทันที และตั้งเตือน"
                              : "บันทึกและส่งทันที"}
                      </button>
                    </div>
                  </section>

                  <section className="rounded-[28px] border border-violet-100 bg-white p-5 shadow-sm">
                    <div className="text-xs font-black uppercase tracking-[0.16em] text-violet-600">
                      รายการประกาศ
                    </div>
                    <div className="mt-1 text-xl font-black text-slate-950">
                      ทั้งหมด {managementAnnouncements.length} รายการ
                    </div>
                    <div className="mt-4 max-h-[720px] space-y-3 overflow-y-auto pr-1">
                      {managementAnnouncements.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-[22px] border border-slate-200 bg-slate-50 p-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="font-black text-slate-950">
                                {item.title}
                              </div>
                              <div className="mt-1 text-[10px] font-bold text-slate-400">
                                {STATUS_LABELS[announcementStatus(item)]} •{" "}
                                {formatDateTime(item.startsAt)}
                              </div>
                            </div>
                            <span
                              className={`rounded-full border px-2 py-1 text-[10px] font-black ${
                                priorityClasses(item.priority).badge
                              }`}
                            >
                              {PRIORITY_LABELS[item.priority]}
                            </span>
                          </div>
                          <div className="mt-3 line-clamp-3 text-xs leading-5 text-slate-600">
                            {item.body}
                          </div>
                          {item.id === THANK_YOU_SUPPORT_ANNOUNCEMENT_ID ? (
                            <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-medium text-violet-800">
                              ประกาศระบบสำหรับผู้ได้รับ Sparks เท่านั้น · สร้างอัตโนมัติ ไม่สามารถแก้ไขหรือลบจากหน้านี้
                            </div>
                          ) : <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => editAnnouncement(item)}
                              className="rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs font-black text-violet-700"
                            >
                              แก้ไข
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeAnnouncement(item)}
                              className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-black text-rose-600"
                            >
                              ลบ
                            </button>
                          </div>}
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              ) : null}

              {view === "analytics" && manageAllowed ? (
                <div className="space-y-4">
                  {!analyticsReceiptsReady ? (
                    <p role="status" className="rounded-xl border border-violet-100 bg-white px-4 py-3 text-sm text-slate-600">
                      กำลังโหลดสถิติการอ่านประกาศ...
                    </p>
                  ) : null}
                  {analyticsReceiptsReady ? announcements.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-[26px] border border-violet-100 bg-white p-5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-lg font-black text-slate-950">
                            {item.title}
                          </div>
                          <div className="mt-1 text-xs font-bold text-slate-400">
                            {announcementStatus(item)} •{" "}
                            {formatDateTime(item.startsAt)}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <span className="rounded-xl bg-sky-50 px-3 py-2 text-xs font-black text-sky-700">
                            อ่านแล้ว {receiptCountFor(item.id, "readAt")}
                          </span>
                          <span className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-black text-emerald-700">
                            รับทราบแล้ว{" "}
                            {receiptCountFor(item.id, "acknowledgedAt")}
                          </span>
                        </div>
                      </div>
                      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {analyticsReceipts
                          .filter(
                            (receipt) =>
                              receipt.announcementId === item.id
                          )
                          .map((receipt) => (
                            <div
                              key={receipt.id}
                              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                            >
                              <div className="font-black text-slate-800">
                                {receipt.displayName || receipt.username}
                              </div>
                              <div className="mt-1 text-slate-500">
                                อ่าน: {formatDateTime(receipt.readAt)}
                              </div>
                              <div className="text-slate-500">
                                รับทราบ:{" "}
                                {formatDateTime(receipt.acknowledgedAt)}
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
