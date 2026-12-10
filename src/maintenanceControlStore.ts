import { doc, getDoc, onSnapshot, runTransaction, serverTimestamp, setDoc } from "firebase/firestore";
import { firebaseDb } from "./firebaseClient";
import { noteFirestoreReadError, sharedFirestoreRead, invalidateFirestoreReads } from "./firestoreReadPolicy";

const SYSTEM_SETTINGS_COLLECTION = "qa_system_settings";
const GLOBAL_MAINTENANCE_DOCUMENT = "global";
const TEMPLATE_DOCUMENT = "maintenance_templates";
const STATE_CACHE_KEY = "qa-dashboard:maintenance-control-v61";
const TEMPLATE_CACHE_KEY = "qa-dashboard:maintenance-templates-v61";

export type MaintenanceSeverity = "planned" | "important" | "emergency";
export type MaintenanceStatus = "open" | "scheduled" | "active" | "completed";

export type MaintenanceReasonTemplate = {
  id: string;
  name: string;
  title: string;
  message: string;
  severity: MaintenanceSeverity;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type MaintenanceControlState = {
  enabled: boolean;
  status: MaintenanceStatus;
  message: string;
  title: string;
  reasonId: string;
  reasonName: string;
  severity: MaintenanceSeverity;
  scheduledStartAt: string;
  scheduledEndAt: string;
  autoOpenEnabled: boolean;
  updatedAt: string;
  updatedBy: string;
  lastCancelledStartAt?: string;
  lastCancelledAt?: string;
};

export const DEFAULT_MAINTENANCE_REASONS: MaintenanceReasonTemplate[] = [
  {
    id: "system-update",
    name: "อัปเดตระบบและปรับปรุงประสิทธิภาพ",
    title: "ระบบอยู่ระหว่างการปรับปรุง",
    message: "ขณะนี้ระบบอยู่ระหว่างการอัปเดตและปรับปรุงประสิทธิภาพ กรุณากลับมาใช้งานอีกครั้งตามเวลาที่แจ้ง",
    severity: "planned",
    active: true,
  },
  {
    id: "qa-data-update",
    name: "อัปเดตข้อมูล QA",
    title: "ระบบอยู่ระหว่างอัปเดตข้อมูล",
    message: "ทีมงานกำลังอัปเดตข้อมูล QA เพื่อให้ข้อมูลในระบบถูกต้องและเป็นปัจจุบัน",
    severity: "planned",
    active: true,
  },
  {
    id: "permission-update",
    name: "อัปเดตสิทธิ์และบัญชีผู้ใช้",
    title: "กำลังปรับปรุงสิทธิ์การใช้งาน",
    message: "ระบบปิดใช้งานชั่วคราวเพื่ออัปเดตสิทธิ์ บทบาท และบัญชีผู้ใช้งาน",
    severity: "important",
    active: true,
  },
  {
    id: "database-maintenance",
    name: "บำรุงรักษาฐานข้อมูล",
    title: "ระบบอยู่ระหว่างบำรุงรักษา",
    message: "ทีมงานกำลังบำรุงรักษาฐานข้อมูลเพื่อเพิ่มความเสถียรและความปลอดภัยของระบบ",
    severity: "important",
    active: true,
  },
  {
    id: "urgent-fix",
    name: "แก้ไขข้อผิดพลาดเร่งด่วน",
    title: "ระบบปิดใช้งานชั่วคราว",
    message: "ตรวจพบปัญหาที่จำเป็นต้องแก้ไขเร่งด่วน ระบบจึงปิดใช้งานชั่วคราวเพื่อดำเนินการแก้ไข",
    severity: "emergency",
    active: true,
  },
];

export const DEFAULT_MAINTENANCE_CONTROL_STATE: MaintenanceControlState = {
  enabled: false,
  status: "open",
  message: "",
  title: "ระบบอยู่ระหว่างการปรับปรุง",
  reasonId: "",
  reasonName: "",
  severity: "planned",
  scheduledStartAt: "",
  scheduledEndAt: "",
  autoOpenEnabled: false,
  updatedAt: "",
  updatedBy: "",
};

function safeReadLocal<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;

  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteLocal<T>(key: string, value: T) {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Local cache is only a fallback.
  }
}

function normalizeSeverity(value: unknown): MaintenanceSeverity {
  return value === "important" || value === "emergency" ? value : "planned";
}

function normalizeStatus(value: unknown, enabled: boolean): MaintenanceStatus {
  if (value === "scheduled" || value === "active" || value === "completed") {
    return value;
  }

  return enabled ? "active" : "open";
}

function normalizeState(row: any): MaintenanceControlState {
  const enabled = row?.enabled === true;

  return {
    enabled,
    status: normalizeStatus(row?.status, enabled),
    message: String(row?.message || ""),
    title: String(row?.title || "ระบบอยู่ระหว่างการปรับปรุง"),
    reasonId: String(row?.reasonId || ""),
    reasonName: String(row?.reasonName || ""),
    severity: normalizeSeverity(row?.severity),
    scheduledStartAt: String(row?.scheduledStartAt || ""),
    scheduledEndAt: String(row?.scheduledEndAt || ""),
    autoOpenEnabled: row?.autoOpenEnabled === true,
    updatedAt: String(row?.updatedAt || ""),
    updatedBy: String(row?.updatedBy || ""),
    lastCancelledStartAt: String(row?.lastCancelledStartAt || ""),
    lastCancelledAt: String(row?.lastCancelledAt || ""),
  };
}

function normalizeTemplate(row: any): MaintenanceReasonTemplate | null {
  const id = String(row?.id || "").trim();
  const name = String(row?.name || "").trim();
  if (!id || !name) return null;

  return {
    id,
    name,
    title: String(row?.title || "ระบบอยู่ระหว่างการปรับปรุง"),
    message: String(row?.message || ""),
    severity: normalizeSeverity(row?.severity),
    active: row?.active !== false,
    createdAt: String(row?.createdAt || ""),
    updatedAt: String(row?.updatedAt || ""),
  };
}

// Read existing cache without starting a blocked Firestore request.
export function readCachedMaintenanceControlState(): MaintenanceControlState {
  return safeReadLocal(STATE_CACHE_KEY, DEFAULT_MAINTENANCE_CONTROL_STATE);
}
export function readCachedMaintenanceReasonTemplates(): MaintenanceReasonTemplate[] {
  return safeReadLocal(TEMPLATE_CACHE_KEY, DEFAULT_MAINTENANCE_REASONS);
}


// Supabase control is independent of the Firestore quota and is empty until
// the owner explicitly starts/restores/cancels a window.
export type CloudMaintenanceSnapshot={revision:number;state:MaintenanceControlState|null;previous?:MaintenanceControlState|null};
let cloudRead:Promise<CloudMaintenanceSnapshot>|null=null;
let lastCloud:CloudMaintenanceSnapshot|null=null;
let cloudReadAt=0;
export async function fetchCloudMaintenanceState(force=false):Promise<CloudMaintenanceSnapshot>{
  if(!force && lastCloud && Date.now()-cloudReadAt<15_000)return lastCloud;
  if(cloudRead)return cloudRead;
  cloudRead=(async()=>{
    const response=await fetch("/api/sparks-auth?action=qa-maintenance-state",{cache:"no-store",signal:AbortSignal.timeout(15000)});
    const value=await response.json();
    if(!response.ok || !Number.isSafeInteger(value?.revision) || !("state" in value))throw Error("Maintenance cloud unavailable");
    const next:CloudMaintenanceSnapshot={revision:value.revision,state:value.state?normalizeState(value.state):null};
    if(!lastCloud || next.revision>=lastCloud.revision)lastCloud=next;
    cloudReadAt=Date.now();
    return lastCloud;
  })().finally(()=>{cloudRead=null;});
  return cloudRead;
}
export async function writeCloudMaintenanceState(operation:"start"|"restore"|"cancel",revision:number,state?:MaintenanceControlState):Promise<CloudMaintenanceSnapshot>{
  const response=await fetch("/api/sparks-auth",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({action:"qa-maintenance-state",operation,revision,state}),signal:AbortSignal.timeout(20000)});
  const value=await response.json().catch(()=>null);
  if(!response.ok||!value?.state||!Number.isSafeInteger(value.revision))throw Error(response.status===409?"สถานะ Maintenance เปลี่ยนแล้ว กรุณาเปิดหน้าใหม่และตรวจสอบ":response.status===403?"กรุณายืนยันตัวตน Owner ก่อนดำเนินการ":"บันทึก Maintenance ผ่าน Cloud ไม่สำเร็จ");
  const next={revision:value.revision,state:normalizeState(value.state),previous:value.previous?normalizeState(value.previous):null};
  lastCloud=next;cloudReadAt=Date.now();
  window.dispatchEvent(new CustomEvent("qa-maintenance-cloud-changed"));
  return next;
}
export function preferMaintenanceCloud(firebase:MaintenanceControlState,cloud:CloudMaintenanceSnapshot|null):MaintenanceControlState{
  if(!cloud?.state)return firebase;
  const cloudTime=Date.parse(cloud.state.updatedAt);
  const firebaseTime=Date.parse(firebase.updatedAt);
  return Number.isFinite(firebaseTime)&&firebaseTime>cloudTime?firebase:cloud.state;
}
export function isCloudMaintenanceState(state:MaintenanceControlState):boolean{
  return Boolean(lastCloud?.state && state.updatedAt===lastCloud.state.updatedAt);
}

export async function fetchMaintenanceControlState() {
  const cloud=await fetchCloudMaintenanceState().catch(()=>lastCloud);
  if(cloud?.state){
    // The independent notice remains authoritative if Firebase cannot be read.
    // A more recent verified Firebase update retains normal admin behavior.
    try{
      const firebase=await sharedFirestoreRead("maintenance:global",60_000,async()=>{
        const snapshot=await getDoc(doc(firebaseDb,SYSTEM_SETTINGS_COLLECTION,GLOBAL_MAINTENANCE_DOCUMENT));
        return snapshot.exists()&&!snapshot.metadata.fromCache?normalizeState(snapshot.data()):DEFAULT_MAINTENANCE_CONTROL_STATE;
      });
      return maintenanceStateAt(preferMaintenanceCloud(firebase,cloud));
    }catch{return maintenanceStateAt(cloud.state);}
  }
  try {
    return await sharedFirestoreRead("maintenance:global", 60_000, async () => {
      const snapshot = await getDoc(doc(firebaseDb, SYSTEM_SETTINGS_COLLECTION, GLOBAL_MAINTENANCE_DOCUMENT));

      const state = snapshot.exists() ? normalizeState(snapshot.data()) : DEFAULT_MAINTENANCE_CONTROL_STATE;

      safeWriteLocal(STATE_CACHE_KEY, state);
      return state;
    });
  } catch {
    return safeReadLocal(
      STATE_CACHE_KEY,
      DEFAULT_MAINTENANCE_CONTROL_STATE
    );
  }
}

export function subscribeMaintenanceControlState(
  onChange: (state: MaintenanceControlState) => void,
  onError?: (error: unknown) => void
) {
  let disposed=false;
  let firebase=readCachedMaintenanceControlState();
  let verifiedFirebase:MaintenanceControlState|null=null;
  let cloud=lastCloud;
  let stopFirebase:(()=>void)|undefined;
  let retryAt=0;
  const publish=()=>{if(!disposed)onChange(preferMaintenanceCloud(cloud?.state?(verifiedFirebase||DEFAULT_MAINTENANCE_CONTROL_STATE):firebase,cloud));};
  const refreshCloud=async(force=false)=>{
    if(disposed)return;
    try{cloud=await fetchCloudMaintenanceState(force);publish();}catch{/* Keep the last verified notice. */}
  };
  const connect=()=>{
    if(disposed||Date.now()<retryAt)return;
    stopFirebase?.();
    stopFirebase=onSnapshot(doc(firebaseDb,SYSTEM_SETTINGS_COLLECTION,GLOBAL_MAINTENANCE_DOCUMENT),snapshot=>{
      firebase=snapshot.exists()?normalizeState(snapshot.data()):DEFAULT_MAINTENANCE_CONTROL_STATE;
      if(!snapshot.metadata.fromCache)verifiedFirebase=firebase;
      safeWriteLocal(STATE_CACHE_KEY,firebase);invalidateFirestoreReads("maintenance:global");publish();
    },error=>{
      retryAt=Date.now()+300_000;
      noteFirestoreReadError(error);publish();onError?.(error);
    });
  };
  const tick=()=>{if(document.visibilityState==="visible"&&navigator.onLine!==false){void refreshCloud();if(retryAt&&Date.now()>=retryAt){retryAt=0;connect();}}};
  const changed=()=>void refreshCloud(true);
  connect();void refreshCloud();
  const interval=window.setInterval(tick,30_000);
  window.addEventListener("focus",tick);window.addEventListener("online",tick);
  window.addEventListener("qa-maintenance-cloud-changed",changed);
  document.addEventListener("visibilitychange",tick);
  return()=>{disposed=true;stopFirebase?.();window.clearInterval(interval);window.removeEventListener("focus",tick);window.removeEventListener("online",tick);window.removeEventListener("qa-maintenance-cloud-changed",changed);document.removeEventListener("visibilitychange",tick);};
}

export function maintenanceStateAt(state: MaintenanceControlState, now = Date.now()): MaintenanceControlState {
  let next = state;
  const start = Date.parse(state.scheduledStartAt);
  const end = Date.parse(state.scheduledEndAt);
  if (state.status === "scheduled" && Number.isFinite(start) && start <= now) {
    next = { ...next, enabled: true, status: "active" };
  }
  if (next.enabled && next.autoOpenEnabled && Number.isFinite(end) && end <= now) {
    next = { ...next, enabled: false, status: "completed" };
  }
  return next;
}

// Several open browsers may reach the same boundary simultaneously. Commit a
// scheduled transition once, using the current state read inside the transaction.
export async function advanceMaintenanceSchedule(): Promise<{ state: MaintenanceControlState; changed: boolean }> {
  return runTransaction(firebaseDb, async transaction => {
    const ref = doc(firebaseDb, SYSTEM_SETTINGS_COLLECTION, GLOBAL_MAINTENANCE_DOCUMENT);
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists() ? normalizeState(snapshot.data()) : DEFAULT_MAINTENANCE_CONTROL_STATE;
    const next = maintenanceStateAt(current);
    if (next !== current) transaction.set(ref, {
      ...next, updatedAt: new Date().toISOString(), updatedBy: "System Scheduler", updatedAtServer: serverTimestamp(),
    }, { merge: true });
    return { state: next, changed: next !== current };
  });
}

// Cancel only the exact, still-future schedule; a concurrent start or replacement must not be overwritten.
export async function cancelScheduledMaintenance(expectedStartAt: string, updatedBy: string) {
  const result = await runTransaction(firebaseDb, async transaction => {
    const ref = doc(firebaseDb, SYSTEM_SETTINGS_COLLECTION, GLOBAL_MAINTENANCE_DOCUMENT);
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists() ? normalizeState(snapshot.data()) : DEFAULT_MAINTENANCE_CONTROL_STATE;
    const start = Date.parse(current.scheduledStartAt);
    const now = Date.now();
    if (current.status !== "scheduled" || current.enabled || !Number.isFinite(start) || start <= now || current.scheduledStartAt !== expectedStartAt) {
      throw new Error("กำหนดการเปลี่ยนแปลงหรือเริ่มทำงานแล้ว กรุณารีเฟรชสถานะ");
    }
    const stamp = new Date(now).toISOString();
    const state: MaintenanceControlState = { ...current, enabled: false, status: "open",
      scheduledStartAt: "", scheduledEndAt: "", autoOpenEnabled: false,
      lastCancelledStartAt: current.scheduledStartAt, lastCancelledAt: stamp,
      updatedAt: stamp, updatedBy };
    transaction.set(ref, { ...state, updatedAtServer: serverTimestamp() }, { merge: true });
    return { state, previous: current };
  });
  invalidateFirestoreReads("maintenance:global");
  safeWriteLocal(STATE_CACHE_KEY, result.state);
  return result;
}

export async function saveMaintenanceControlState(
  state: MaintenanceControlState
) {
  const nextState = normalizeState(state);

  await setDoc(
    doc(firebaseDb, SYSTEM_SETTINGS_COLLECTION, GLOBAL_MAINTENANCE_DOCUMENT),
    {
      ...nextState,
      updatedAt: nextState.updatedAt || new Date().toISOString(),
      updatedAtServer: serverTimestamp(),
    },
    { merge: true }
  );
  invalidateFirestoreReads("maintenance:global");

  safeWriteLocal(STATE_CACHE_KEY, nextState);
  return nextState;
}

export async function fetchMaintenanceReasonTemplates() {
  try {
    const snapshot = await getDoc(
      doc(firebaseDb, SYSTEM_SETTINGS_COLLECTION, TEMPLATE_DOCUMENT)
    );

    const storedTemplates = snapshot.exists()
      ? (snapshot.data()?.templates || [])
          .map(normalizeTemplate)
          .filter(Boolean) as MaintenanceReasonTemplate[]
      : [];

    const templates = storedTemplates.length
      ? storedTemplates
      : DEFAULT_MAINTENANCE_REASONS;

    safeWriteLocal(TEMPLATE_CACHE_KEY, templates);
    return templates;
  } catch {
    return safeReadLocal(
      TEMPLATE_CACHE_KEY,
      DEFAULT_MAINTENANCE_REASONS
    );
  }
}

export async function saveMaintenanceReasonTemplates(
  templates: MaintenanceReasonTemplate[]
) {
  const normalized = templates
    .map(normalizeTemplate)
    .filter(Boolean) as MaintenanceReasonTemplate[];

  await setDoc(
    doc(firebaseDb, SYSTEM_SETTINGS_COLLECTION, TEMPLATE_DOCUMENT),
    {
      templates: normalized,
      updatedAt: new Date().toISOString(),
      updatedAtServer: serverTimestamp(),
    },
    { merge: true }
  );

  safeWriteLocal(TEMPLATE_CACHE_KEY, normalized);
  return normalized;
}

export function isMaintenanceOwnerUsername(username: unknown) {
  return String(username || "").trim().toLowerCase() === "songpon";
}
