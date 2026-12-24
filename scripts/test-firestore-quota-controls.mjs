import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import React, { act } from "react";
import { JSDOM } from "jsdom";
import { qaAccessCheckOverviewPatch } from "../build/qaAccessCheckOverviewPatch.js";
import { qaAccessCaseLinkPatchV2 } from "../build/qaAccessCaseLinkPatchV2.js";
import { qaAccessCheckWriteFixPatch } from "../build/qaAccessCheckWriteFixPatch.js";
import { qaAccessCheckDirectWriteFixPatch } from "../build/qaAccessCheckDirectWriteFixPatch.js";
import { qaAccessCheckQueueVisibilityFixPatch } from "../build/qaAccessCheckQueueVisibilityFixPatch.js";


// QA session polling must not burn Firestore quota every 30s in hidden tabs.
const qaSessionApp = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.match(qaSessionApp, /SESSION_CHECK_INTERVAL_MS = 15 \* 60 \* 1000/);
assert.match(qaSessionApp, /SESSION_TOUCH_INTERVAL_MS = 30 \* 60 \* 1000/);
assert.ok(qaSessionApp.includes('document.visibilityState !== "visible"'),
  "hidden or pinned Dashboard tabs must skip central session checks");
assert.ok(qaSessionApp.includes("navigator.onLine === false"),
  "offline tabs must not repeatedly query Firebase");
assert.ok(qaSessionApp.includes("cancelled || checking"),
  "concurrent focus/timer session checks must be deduplicated");
assert.ok(qaSessionApp.includes("now - lastCheckedAt < SESSION_CHECK_INTERVAL_MS"),
  "focus must not bypass the quota-saving session throttle");
assert.ok(qaSessionApp.includes('window.addEventListener("storage", handleStoredSessionChange)'),
  "immediate same-browser logout propagation must remain enabled");

await mkdir("node_modules/.cache", { recursive: true });
const folder = await mkdtemp(resolve("node_modules/.cache/quota-controls-"));
const dom = new JSDOM("<!doctype html><body><div id='root'></div></body>", { url: "https://qa.test", pretendToBeVisual: true });
for (const key of ["window", "document", "HTMLElement", "MutationObserver", "Event", "MouseEvent"]) globalThis[key] = dom.window[key];
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const root = createRoot(document.querySelector("#root"));
const originalFetch = globalThis.fetch, originalNow = Date.now;
let clock = originalNow();
Date.now = () => clock;
const tick = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const render = async component => { await act(async () => root.render(component)); await tick(); };
const click = async element => { assert.ok(element); await act(async () => element.click()); await tick(); };
const focus = async () => { await act(async () => window.dispatchEvent(new Event("focus"))); await tick(); };
let fixture;
function resetFixture() {
  fixture = globalThis.__quotaControlFixture = {
    documents: new Map(), reads: [], queries: [], listeners: new Set(), writes: 0, revision: "v1", probes: 0,
    transactionQueue: Promise.resolve(),
    snapshot(path) { const value = this.documents.get(path); return { id: path.split("/").at(-1), ref: { kind: "doc", path }, exists: () => value !== undefined, data: () => value === undefined ? undefined : structuredClone(value) }; },
    rows(target) {
      const ref = target.kind === "query" ? target.ref : target;
      let rows = [...this.documents.keys()].filter(path => path.startsWith(ref.path + "/") && !path.slice(ref.path.length + 1).includes("/"))
        .map(path => this.snapshot(path));
      for (const filter of target.filters || []) {
        if (filter.kind === "where") rows = rows.filter(row => filter.op === "in" ? filter.value.includes(row.data()[filter.field]) : row.data()[filter.field] === filter.value);
        if (filter.kind === "order") rows.sort((a, b) => String(b.data()[filter.field] || "").localeCompare(String(a.data()[filter.field] || "")));
        if (filter.kind === "limit") rows = rows.slice(0, filter.value);
      }
      return { docs: rows };
    },
    emit() { for (const listener of this.listeners) listener.callback(listener.target.kind === "doc" ? this.snapshot(listener.target.path) : this.rows(listener.target)); },
  };
  return fixture;
}
const databaseMock = `
 const f=()=>globalThis.__quotaControlFixture;
 export const collection=(db,name)=>({kind:'collection',path:(db?.path?db.path+'/':'')+name});
 export const doc=(db,name,id)=>({kind:'doc',path:(db?.path?db.path+'/':'')+name+(id===undefined?'':'/'+id)});
 export const query=(ref,...filters)=>({kind:'query',ref,filters}),where=(field,op,value)=>({kind:'where',field,op,value});
 export const limit=value=>({kind:'limit',value}),orderBy=(field,direction)=>({kind:'order',field,direction});
 export const serverTimestamp=()=>new Date().toISOString();
 export async function addDoc(){throw new Error("Unexpected write in read-only fixture")}
 export async function getDoc(ref){f().reads.push(ref.path);return f().snapshot(ref.path)}
 export const getDocFromServer=getDoc;
 export async function getDocs(target){f().queries.push(target);if(f().rejectQuotaReads)throw Object.assign(new Error("quota exceeded"),{code:"resource-exhausted"});return f().rows(target)}
 export const getDocsFromServer=getDocs;
 export async function getDocsFromCache(target){return f().rows(target)}
 export function onSnapshot(target,callback,error){const item={target,callback,error};f().listeners.add(item);callback(target.kind==='doc'?f().snapshot(target.path):f().rows(target));return()=>f().listeners.delete(item)}
 export async function setDoc(ref,data,options){const fixture=f();fixture.writes++;fixture.documents.set(ref.path,options?.merge?{...fixture.documents.get(ref.path),...data}:data);fixture.emit()}
 export async function deleteDoc(ref){f().documents.delete(ref.path);f().emit()}
 export function runTransaction(_db,callback){const fixture=f();const pending=fixture.transactionQueue.catch(()=>{}).then(async()=>{const writes=[];const result=await callback({get:async ref=>fixture.snapshot(ref.path),set:(ref,data,options)=>writes.push([ref,data,options]),delete:ref=>fixture.documents.delete(ref.path)});for(const args of writes)await setDoc(...args);return result});fixture.transactionQueue=pending;return pending}
 export const documentId=()=> '__name__',deleteField=()=>undefined,startAfter=()=>({});
 export async function getCountFromServer(target){return {data:()=>({count:f().rows(target).docs.length})}}
`;
const replacements = {
  userRoleStore: `export const fetchStoredUserProfiles=async()=>[],readCachedUserProfiles=()=>[],fetchStoredRolePermissions=async()=>[];`,
};
async function bundle(name, contents, extra = {}) {
  const outfile = resolve(folder, name + ".mjs");
  await build({ stdin: { contents, loader: "tsx", resolveDir: resolve("src") }, outfile,
    bundle: true, platform: "node", format: "esm", packages: "external", loader: { ".css": "empty" }, logLevel: "silent",
    plugins: [{ name: "isolated-quota-test", setup(builder) {
      builder.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: "database", namespace: "mock" }));
      builder.onResolve({ filter: /firebaseClient$/ }, () => ({ path: "client", namespace: "mock" }));
      for (const [key, value] of Object.entries({ ...replacements, ...extra })) builder.onResolve({ filter: new RegExp("(?:^|/)" + key.replaceAll(".", "\\.") + "$") }, () => ({ path: value, namespace: "replacement" }));
      builder.onLoad({ filter: /.*/, namespace: "replacement" }, args => ({ contents: args.path, loader: "js" }));
      builder.onLoad({ filter: /.*/, namespace: "mock" }, args => ({ contents: args.path === "database" ? databaseMock : "export const firebaseDb={};", loader: "js" }));
    } }],
  });
  return import(pathToFileURL(outfile).href);
}

try {
  resetFixture();
  const policy = await bundle("policy", 'export * from "./firestoreReadPolicy";');
  let calls = 0;
  const load = async () => ++calls;
  assert.deepEqual(await Promise.all([policy.sharedFirestoreRead("a", 60_000, load), policy.sharedFirestoreRead("a", 60_000, load)]), [1, 1]);
  assert.equal(await policy.sharedFirestoreRead("a", 60_000, load), 1);
  policy.invalidateFirestoreReads("a");
  assert.equal(await policy.sharedFirestoreRead("a", 60_000, load), 2);
  await assert.rejects(policy.sharedFirestoreRead("quota", 0, async () => { throw { code: "resource-exhausted" }; }));
  await assert.rejects(policy.sharedFirestoreRead("blocked", 0, load));
  assert.equal(calls, 2, "quota cooldown makes no extra remote display reads");
  clock += 300_001;
  assert.equal(await policy.sharedFirestoreRead("blocked", 0, load), 3);
  window.sessionStorage.setItem("qa:firestore-read-metrics", "on");
  policy.recordFirestoreSnapshotDocs("coaching:full-collection", 120);
  policy.recordFirestoreSnapshotDocs("coaching:full-collection", 17);
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem("qa:firestore-read-metrics:summary"))["coaching:full-collection"],
    { queries: 2, returnedDocuments: 137 }, "diagnostics measure returned document counts without recording private rows");
  window.sessionStorage.removeItem("qa:firestore-read-metrics");
  // A quota-exhausted tab must share its display-only pause with other tabs
  // without clearing any draft keys or blocking authoritative writes.
  const currentLocal = JSON.parse(window.localStorage.getItem("qa-dashboard:firestore-display-read-backoff:v2"));
  assert.equal(currentLocal.failures, 0, "verified successful display reads reset quota backoff");
  await assert.rejects(policy.sharedFirestoreRead("quota-repeat-first", 0, async () => {
    throw {code:"resource-exhausted"};
  }));
  assert.ok(policy.firestoreReadWaitMs() >= 5 * 60_000);
  const beforeBlock = calls;
  await assert.rejects(policy.sharedFirestoreRead("quota-should-not-query", 0, load));
  assert.equal(calls, beforeBlock, "blocked display retry does not hit Firestore");
  const persistedReadBackoff = JSON.parse(window.localStorage.getItem("qa-dashboard:firestore-display-read-backoff:v2"));
  assert.ok(persistedReadBackoff.until > clock, "quota pause survives another browser tab reading localStorage");
  clock += 300_001;
  await assert.rejects(policy.sharedFirestoreRead("quota-repeat-second", 0, async () => {
    throw {code:"resource-exhausted"};
  }));
  assert.ok(policy.firestoreReadWaitMs() >= 10 * 60_000,
    "repeated quota failure backs off instead of retrying every five minutes");
  clock += 600_001;
  assert.equal(await policy.sharedFirestoreRead("resume-after-quota", 0, load), beforeBlock + 1);
  assert.equal(policy.firestoreReadWaitMs(), 0, "verified display read resumes normal behavior");

  // A single bounded server-only recovery probe can reopen display reads early.
  await assert.rejects(policy.sharedFirestoreRead("recovery-first", 0, async () => { throw {code:"resource-exhausted"}; }));
  clock += 300_001;
  await assert.rejects(policy.sharedFirestoreRead("recovery-second", 0, async () => { throw {code:"resource-exhausted"}; }));
  let recoveryCalls = 0;
  const serverProbe = async () => { recoveryCalls++; };
  assert.equal(await policy.probeFirestoreReadRecovery(serverProbe), false);
  assert.equal(recoveryCalls, 0);
  clock += 300_001;
  assert.ok(policy.firestoreReadWaitMs() > 0);
  assert.deepEqual(await Promise.all([policy.probeFirestoreReadRecovery(serverProbe), policy.probeFirestoreReadRecovery(serverProbe)]), [true, true]);
  assert.equal(recoveryCalls, 1);
  assert.equal(policy.firestoreReadWaitMs(), 0);
  assert.equal(policy.hasFirestoreReadBackoff(), false);
  assert.equal(await policy.probeFirestoreReadRecovery(serverProbe), false);
  await assert.rejects(policy.sharedFirestoreRead("recovery-failed-first", 0, async () => { throw {code:"resource-exhausted"}; }));
  clock += 300_001;
  await assert.rejects(policy.sharedFirestoreRead("recovery-failed-second", 0, async () => { throw {code:"resource-exhausted"}; }));
  clock += 300_001;
  assert.equal(await policy.probeFirestoreReadRecovery(async () => { recoveryCalls++; throw {code:"resource-exhausted"}; }), false);
  assert.ok(policy.firestoreReadWaitMs() > 0);
  assert.equal(await policy.probeFirestoreReadRecovery(serverProbe), false);
  assert.equal(recoveryCalls, 2);
  clock += 600_001;
  policy.noteFirestoreDisplayReadSuccess();

  const appReadPolicy=await readFile(new URL("../src/App.tsx",import.meta.url),"utf8");
  const dashboardReadPolicy=await readFile(new URL("../src/DashboardMockup.tsx",import.meta.url),"utf8");
  assert.match(appReadPolicy,/if \(firestoreReadWaitMs\(\) > 0\) return;/,
    "non-authoritative Inbox polling pauses during shared quota exhaustion");
  const passwordReadPolicy=await readFile(new URL("../src/passwordResetStore.ts",import.meta.url),"utf8");
  assert.match(appReadPolicy,/void loadPasswordResetRequests\(true\);\s*let lastBackgroundCheck/,
    "initial password badge fetch uses background quota protection");
  assert.match(appReadPolicy,/\[currentUser\?\.username, currentUser\?\.role, currentUser\?\.loginAt, maintenanceBlocked, passwordResetShortcutAllowed\]/,
    "password badge polling is stable across incidental profile object changes");
  assert.match(passwordReadPolicy,/if \(options\.background\) assertFirestoreReadAllowed\(\);/,
    "password badge store honors shared cooldown before any query");
  assert.match(passwordReadPolicy,/if \(isFirestoreQuotaError\(error\)\) throw error;/,
    "quota rejection of password revision probe never falls back to full history");
  assert.match(appReadPolicy,/themes:decorative-profile-summary/,
    "Theme profile collection reads are individually measured");
  assert.match(dashboardReadPolicy,/assertFirestoreReadAllowed\(\);/,
    "read-only recovery must not accidentally claim an old snapshot is live");
  assert.match(dashboardReadPolicy,/data-firestore-read-pause/,
    "Dashboard visibly explains why retry is paused");
  assert.match(dashboardReadPolicy,/data-firestore-read-diagnostics/,
    "QA can identify heavy read paths without sensitive data or new Firestore reads");
  assert.match(dashboardReadPolicy,/if \(firestoreReadWaitMs\(\) > 0\) \{ window\.dispatchEvent\(new Event\("qa-dashboard:quota-recovery-check"\)\); return; \}/,
    "manual refresh can request only a bounded recovery probe during cooldown");
  assert.match(appReadPolicy,/getDocsFromServer\(firestoreProbeQuery\(firestoreCollection\(firebaseDb, name\), firestoreProbeLimit\(1\)\)\)/,
    "only one server document is read for quota recovery");
  console.log("PASS Firestore quota: cross-tab bounded backoff, no repeated display reads, UI recovery and per-route diagnostics");
  console.log("PASS shared reads: concurrent dedup, TTL, invalidation and recoverable quota cooldown");

  resetFixture();
  const settingsPath = "qa_system_settings/global";
  const open = { enabled: false, status: "open", scheduledStartAt: "", scheduledEndAt: "", autoOpenEnabled: false };
  fixture.documents.set(settingsPath, open);
  const maintenance = await bundle("maintenance", 'export {default as Runtime} from "./MaintenanceRuntime";export {maintenanceStateAt,advanceMaintenanceSchedule,cancelScheduledMaintenance} from "./maintenanceControlStore";');
  await render(React.createElement(maintenance.Runtime));
  assert.equal(fixture.listeners.size, 1);
  for (let i = 0; i < 10; i++) await focus();
  assert.equal(fixture.reads.length + fixture.queries.length, 0, "focus and normal timer work reuse the live maintenance state");

  const publishMaintenance = async state => {
    fixture.documents.set(settingsPath, structuredClone(state));
    await act(async () => fixture.emit());
  };
  const serviceNotice = () => document.querySelector("dialog[data-qa-service-notice]");
  const future = { ...open, status: "scheduled", scheduledStartAt: new Date(clock + 60_000).toISOString(),
    scheduledEndAt: new Date(clock + 120_000).toISOString(), autoOpenEnabled: true };
  assert.equal(serviceNotice(), null);
  assert.doesNotMatch(document.body.textContent, /OUT OF SERVICE/);
  await publishMaintenance(future);
  assert.equal(serviceNotice(), null, "a future schedule is not a current outage");
  assert.doesNotMatch(document.body.textContent, /OUT OF SERVICE/);

  const active = { ...open, enabled: true, status: "active", title: "ประกาศทดสอบ", message: "กำลังตรวจสอบข้อมูลตัวอย่าง" };
  await publishMaintenance({ ...active, scheduledEndAt: future.scheduledEndAt });
  assert.equal(serviceNotice().querySelector("time"), null, "manual reopening ignores a stored end date");
  await publishMaintenance({ ...active, autoOpenEnabled: true, scheduledEndAt: "invalid" });
  assert.equal(serviceNotice().querySelector("time"), null, "an invalid end date is not a reopening time");
  const timed = { ...active, autoOpenEnabled: true, scheduledEndAt: future.scheduledEndAt };
  await publishMaintenance(timed);
  const notice = serviceNotice();
  assert.ok(notice?.open, "active maintenance shows a public notice");
  assert.equal(notice.querySelector("h1").textContent.trim(), "OUT OF SERVICE");
  assert.equal(notice.querySelector("h2").textContent.trim(), active.title);
  assert.ok(notice.textContent.includes(active.message));
  assert.equal(notice.querySelector("form, input"), null, "the notice does not collect credentials");
  assert.equal(notice.querySelector("time[datetime]")?.dateTime, timed.scheduledEndAt);
  await click([...notice.querySelectorAll("button")].find(button => button.textContent.includes("ปิดประกาศ")));
  assert.equal(serviceNotice(), null);
  assert.deepEqual(fixture.documents.get(settingsPath), timed, "dismissal does not change maintenance");
  await focus();
  assert.equal(serviceNotice(), null, "refocusing does not redisplay a dismissed notice");
  await publishMaintenance(open);
  assert.equal(serviceNotice(), null);
  await publishMaintenance(active);
  assert.ok(serviceNotice()?.open, "a new maintenance window resets dismissal");
  await publishMaintenance(open);
  assert.equal(serviceNotice(), null, "reopening removes the active notice");
  assert.equal(fixture.writes, 0, "viewing and dismissing notices never writes to Firestore");
  console.log("PASS Maintenance notice: active only, configured copy, valid reopen time and local dismissal");
  await render(null);
  assert.equal(fixture.listeners.size, 0, "root listener detaches on unmount");
  const scheduled = { ...open, status: "scheduled", scheduledStartAt: new Date(clock - 1).toISOString(), scheduledEndAt: new Date(clock + 60_000).toISOString(), autoOpenEnabled: true };
  assert.equal(maintenance.maintenanceStateAt(scheduled, clock).status, "active");
  assert.equal(maintenance.maintenanceStateAt(scheduled, clock + 60_001).status, "completed");
  fixture.documents.set(settingsPath, scheduled);
  const transitions = await Promise.all([maintenance.advanceMaintenanceSchedule(), maintenance.advanceMaintenanceSchedule()]);
  assert.equal(transitions.filter(r => r.changed).length, 1);
  assert.equal(fixture.writes, 1, "concurrent scheduled transitions persist once");
  fixture.documents.set(settingsPath,future);
  await assert.rejects(()=>maintenance.cancelScheduledMaintenance("wrong-schedule","QA Owner"));
  const cancelled=await maintenance.cancelScheduledMaintenance(future.scheduledStartAt,"QA Owner");
  assert.equal(cancelled.state.status,"open");
  assert.equal(cancelled.state.enabled,false);
  assert.equal(cancelled.state.scheduledStartAt,"");
  assert.equal(cancelled.state.scheduledEndAt,"");
  assert.equal(cancelled.state.lastCancelledStartAt,future.scheduledStartAt);
  assert.equal(maintenance.maintenanceStateAt(cancelled.state,clock+120_001).enabled,false);
  assert.equal((await maintenance.advanceMaintenanceSchedule()).changed,false);
  fixture.documents.set(settingsPath,scheduled);
  await assert.rejects(()=>maintenance.cancelScheduledMaintenance(scheduled.scheduledStartAt,"QA Owner"));
  console.log("PASS Maintenance: one listener, no focus polling, exact schedule boundaries, atomic transition and guarded cancellation");

  resetFixture();
  const wallet = { username: "Songpon", balance: 500, totalEarned: 500, totalSpent: 0, memberYear: 2026, memberYearEarned: 500, rewardOrders: 0 };
  fixture.documents.set("qa_sparks_wallets/songpon", wallet);
  for (let i = 0; i < 100; i++) fixture.documents.set("qa_sparks_wallets/songpon/history/" + i, { createdAt: String(i).padStart(3, "0"), title: "fixture", amount: 1, balanceAfter: 500 });
  const sparks = await bundle("sparks", 'export {default as Page} from "./QASparks";export {getSparksAccount,invalidateSparksAccount} from "./qaSparksStore";');
  await Promise.all([sparks.getSparksAccount("Songpon", { historyLimit: 0 }), sparks.getSparksAccount("Songpon", { historyLimit: 0 })]);
  assert.equal(fixture.reads.length, 1);assert.equal(fixture.queries.length, 0, "eligibility never loads History");
  let listCalls = 0, quotaLimited = false;
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    if (quotaLimited) return { ok: false, json: async () => ({ code: "FIRESTORE_RESOURCE_EXHAUSTED", error: "Firestore quota exceeded" }) };
    if (body.action === "list") { listCalls++; return { ok: true, json: async () => ({ users: [{ ...wallet, earned: 500, spent: 0, status: "Active", role: "Quality Assurance", displayName: "Fixture QA", firstLogin: null }] }) }; }
    assert.equal(body.action, "history");
    return { ok: true, json: async () => ({ username: "Songpon", wallet: { balance: 500, earned: 500, spent: 0, rewardOrders: 0, firstLogin: null }, history: [], truncated: false }) };
  };
  const props = { username: "Songpon", displayName: "Fixture QA", adminAccess: true, adminSessionId: "fixture-session", active: true };
  await render(React.createElement(sparks.Page, props));
  assert.equal(fixture.queries.length, 1);assert.equal(fixture.rows(fixture.queries[0]).docs.length, 5);
  for (let i = 0; i < 10; i++) await focus();
  assert.equal(fixture.reads.length, 1);assert.equal(fixture.queries.length, 1, "repeated focus shares wallet and preview cache");
  await click(document.querySelector("#qa-sparks-tab-admin"));
  assert.equal(listCalls, 1);
  clock += 60_001;
  for (let i = 0; i < 5; i++) await focus();
  assert.equal(fixture.reads.length, 2);assert.equal(listCalls, 1, "new personal wallet snapshot cannot reload the Admin directory");
  await render(React.createElement(sparks.Page, { ...props, active: false }));
  clock += 60_001;await focus();
  assert.equal(fixture.reads.length, 2, "a retained inactive Sparks page does not read on focus");
  await render(React.createElement(sparks.Page, props));
  await click(document.querySelector("#qa-sparks-tab-history"));
  // New responsive History uses client-side reveal to avoid a 100-row wall
  // inside the dashboard. All 100 fixture records must remain accessible.
  assert.equal(document.querySelectorAll('.qa-sparks-history-entry').length, 12,
    "full History initially shows a readable first page");
  const historyReadCount = fixture.reads.length + fixture.queries.length;
  for (let pageIndex = 0; pageIndex < 10; pageIndex++) {
    const more = document.querySelector(".qa-sparks-history-more button");
    if (!more) break;
    await click(more);
  }
  assert.equal(document.querySelectorAll('.qa-sparks-history-entry').length, 100,
    "view-more reveals all 100 loaded history records");
  assert.equal(fixture.reads.length + fixture.queries.length, historyReadCount,
    "local pagination must not make extra Firestore reads");
  assert.equal(document.querySelector(".qa-sparks-history-scroll"), null,
    "history does not require a horizontal scroll table");
  fixture.documents.set("qa_sparks_wallets/songpon", { ...wallet, balance: 650 });
  await act(async () => window.dispatchEvent(new Event("qa:sparks-updated")));await tick();
  assert.ok(document.querySelector('[data-sparks-metric="Current Sparks"] strong').textContent.includes("650"), "a successful mutation invalidates the wallet immediately");
  await click(document.querySelector("#qa-sparks-tab-admin"));
  assert.equal(document.querySelector("[data-sparks-metric]"), null, "Admin does not render the personal membership wallet or compact balance strip");
  await click(document.querySelector('[data-sparks-admin-section="points"]'));
  const beforeQuotaReads = fixture.reads.length + fixture.queries.length;
  quotaLimited = true;
  await click([...document.querySelectorAll("button")].find(button => button.textContent === "รีเฟรชข้อมูล"));
  await focus();
  assert.equal(fixture.reads.length + fixture.queries.length, beforeQuotaReads, "Admin quota fallback never starts extra profile/wallet/history network reads");
  assert.ok(document.querySelector('[role="alert"]')?.textContent.includes("Firestore"));
  await render(null);
  console.log("PASS Sparks: eligibility 1 doc, Overview 5 rows, History 100 rows, focus dedup, hidden-page pause, Admin isolation and immediate updates");

  resetFixture();
  const quest = id => ({ id, word: "ทดสอบ", mode: "word", repeatCount: 3, allowedMistakes: 0, timeLimitSeconds: 60, assignedAt: "2026-11-05" });
  fixture.documents.set("qa_typing_challenges/agent", { username: "agent", queue: [quest("canonical")] });
  fixture.documents.set("qa_typing_challenges/old-random-id", { username: "Agent", queue: [quest("legacy")] });
  fixture.documents.set("qa_typing_challenges/other", { username: "Other", queue: [quest("not-mine")] });
  let typingSource = await readFile("src/qaTypingChallengeStore.ts", "utf8");
  for (const factory of [qaAccessCheckOverviewPatch, qaAccessCaseLinkPatchV2, qaAccessCheckWriteFixPatch, qaAccessCheckDirectWriteFixPatch, qaAccessCheckQueueVisibilityFixPatch]) {
    const result = factory().transform.call({ error(message) { throw new Error(message); } }, typingSource, resolve("src/qaTypingChallengeStore.ts"));
    if (result) typingSource = result.code;
  }
  const typing = await bundle("typing", typingSource);
  let queue = [];
  const stop = typing.subscribeQaTypingChallengeQueue("Agent", rows => queue = rows);
  assert.deepEqual(queue.map(row => row.id).sort(), ["canonical", "legacy"]);
  assert.ok([...fixture.listeners].every(({ target }) => target.kind === "doc" || target.kind === "query" && target.filters.some(f => f.field === "username" && f.op === "in")));
  assert.deepEqual((await typing.fetchQaTypingChallengeQueue("Agent")).map(row => row.id).sort(), ["canonical", "legacy"]);
  assert.ok(fixture.queries.every(q => q.kind === "query" && q.filters.some(f => f.field === "username")));
  await typing.removeQaTypingChallenge("Agent", "legacy");
  assert.ok(fixture.documents.has("qa_typing_challenges/other"));
  assert.deepEqual(queue.map(row => row.id), ["canonical"]);
  stop();assert.equal(fixture.listeners.size, 0);
  console.log("PASS QA Access: production patches, owner-scoped listeners/reads, canonical plus legacy IDs, remove and detach");

  // Next fixture models a separate healthy browser after the simulated
  // Spark-admin quota incident; quota cooldown is intentionally browser-wide
  // in production, so reset only this test fixture's mock localStorage.
  window.localStorage.removeItem("qa-dashboard:firestore-display-read-backoff:v2");
  resetFixture();
  fixture.documents.set("qa_appeal_events/a", { event_type: "appeal_request_submitted", created_at: "2026-11-05", details: { requestId: "request-1" } });
  fixture.documents.set("qa_appeal_events/b", { event_type: "appeal_internal_message", created_at: "2026-11-05", details: { requestId: "request-1", seniorUsername: "Senior" } });
  const inbox = await bundle("inbox", 'export {fetchAppealEvents,fetchAppealInboxSnapshot,clearAppealEventReadCache} from "./appealStore";', {
    dashboardRevision: `export async function fetchDashboardRevision(){const f=globalThis.__quotaControlFixture;f.probes++;return f.revision}`,
    appealCaseAvailability: 'export const checkAppealSourceCases=async rows=>rows;',
    evaluationStore: 'export const fetchStoredEvaluationsForCases=async()=>[];',
    agentIdentity: 'export const canonicalizeAgentName=v=>v||"",canonicalAgentIdentityKey=v=>v||"";',
    monthlyResultLockStore: 'export const monthlyResultScope=()=>({}),prepareMonthlyResultReferences=async()=>[],readMonthlyResultReferences=async()=>{},touchMonthlyResults=()=>{};export class MonthlyResultLockCheckError extends Error{}',
  });
  const qa = { username: "Songpon", role: "Quality Assurance" };
  assert.equal((await inbox.fetchAppealInboxSnapshot(qa)).events.length, 1);
  const initialQueries = fixture.queries.length;
  await inbox.fetchAppealInboxSnapshot(qa);await inbox.fetchAppealInboxSnapshot(qa);
  assert.equal(fixture.queries.length, initialQueries, "unchanged Inbox revision cannot download the event collection again");
  fixture.documents.set("qa_appeal_events/c", { event_type: "appeal_request_reviewed", created_at: "2026-11-06", details: { requestId: "request-1" } });fixture.revision = "v2";
  assert.equal((await inbox.fetchAppealInboxSnapshot(qa)).events.length, 2);
  assert.equal(fixture.queries.length, initialQueries + 1, "QA event and discussion projections share the refreshed snapshot");
  inbox.clearAppealEventReadCache();await inbox.fetchAppealInboxSnapshot(qa);
  assert.equal(fixture.queries.length, initialQueries + 2);
  const persisted = JSON.parse(window.sessionStorage.getItem("qa-dashboard:appeal-inbox-session:v1") || "null");
  assert.equal(persisted?.revision, "v2", "a complete inbox projection may be recovered within this browser tab");
  const reloadedInbox = await bundle("inbox-reload", 'export {fetchAppealInboxSnapshot,clearAppealEventReadCache} from "./appealStore";', {
    dashboardRevision: `export async function fetchDashboardRevision(){const f=globalThis.__quotaControlFixture;f.probes++;return f.revision}`,
    appealCaseAvailability: 'export const checkAppealSourceCases=async rows=>rows;',
    evaluationStore: 'export const fetchStoredEvaluationsForCases=async()=>[];',
    agentIdentity: 'export const canonicalizeAgentName=v=>v||"",canonicalAgentIdentityKey=v=>v||"";',
    monthlyResultLockStore: 'export const monthlyResultScope=()=>({}),prepareMonthlyResultReferences=async()=>[],readMonthlyResultReferences=async()=>{},touchMonthlyResults=()=>{};export class MonthlyResultLockCheckError extends Error{}',
  });
  const beforeReloadQueries = fixture.queries.length;
  assert.equal((await reloadedInbox.fetchAppealInboxSnapshot(qa)).events.length, 2);
  assert.equal(fixture.queries.length, beforeReloadQueries,
    "unchanged server revision reuses tab-scoped Inbox projection after JS reload");
  reloadedInbox.clearAppealEventReadCache();
  assert.equal(window.sessionStorage.getItem("qa-dashboard:appeal-inbox-session:v1"), null,
    "an explicit appeal mutation invalidates both memory and tab-local data");
  inbox.clearAppealEventReadCache();
  const beforeConcurrentAppeal = fixture.queries.length;
  const [large, alsoLarge] = await Promise.all([
    inbox.fetchAppealEvents(["appeal_request_submitted", "appeal_request_reviewed"], {limit: 2000, forceRefresh: true}),
    inbox.fetchAppealEvents(["appeal_request_submitted", "appeal_request_reviewed"], {limit: 2000, forceRefresh: true}),
  ]);
  assert.equal(fixture.queries.length, beforeConcurrentAppeal + 1, "concurrent forced recent Appeal reads share one server query");
  assert.deepEqual(large, alsoLarge);
  const small = await inbox.fetchAppealEvents(["appeal_request_submitted", "appeal_request_reviewed"], {limit: 1});
  assert.equal(fixture.queries.length, beforeConcurrentAppeal + 1, "smaller recent Appeal reads reuse a covering snapshot");
  assert.equal(small.length, 1, "covering snapshot preserves requested result limit");
  await inbox.fetchAppealEvents(["appeal_request_submitted", "appeal_request_reviewed"], {limit: 1, forceRefresh: true});
  assert.equal(fixture.queries.length, beforeConcurrentAppeal + 2, "explicit fresh read does not reuse completed snapshot");
  console.log("PASS Inbox: revision sharing, tab-reload cache, changed revision, and explicit invalidation");

  window.localStorage.removeItem("qa-dashboard:firestore-display-read-backoff:v2");
  window.localStorage.removeItem("qa-dashboard:coaching-records-cache:v1");
  resetFixture();
  const coaching = await bundle("coaching-quota", 'export {fetchStoredCoachingRecords} from "./coachingStore";', {
    monthlyPaymentBatchStore: 'export const monthlyPaymentBatchReference=()=>({});',
    evaluationStore: 'export const getStoredEvaluationMonthKey=()=>"2026-12";',
  });
  assert.deepEqual(await coaching.fetchStoredCoachingRecords(), []);
  clock += 5 * 60_000 + 1;
  fixture.rejectQuotaReads = true;
  const beforeCoachingQuota = fixture.queries.length;
  await assert.rejects(coaching.fetchStoredCoachingRecords(), /quota exceeded/);
  assert.equal(fixture.queries.length, beforeCoachingQuota + 1, "quota during revision must not trigger a second full collection query");
  await assert.rejects(coaching.fetchStoredCoachingRecords(), /Firestore/);
  assert.equal(fixture.queries.length, beforeCoachingQuota + 1, "shared backoff blocks repeated background Coaching reads");
  await assert.rejects(coaching.fetchStoredCoachingRecords({forceRefresh:true}), /quota exceeded/);
  assert.equal(fixture.queries.length, beforeCoachingQuota + 2, "explicit authoritative Coaching refresh still checks the server");
  assert.match(qaSessionApp,/inboxPollIdentityRef\.current !== identity/);
  assert.match(qaSessionApp,/pollIfDue\(\);\s*const timer = window\.setInterval\(pollIfDue, INBOX_POLL_INTERVAL_MS\)/);
  console.log("PASS Coaching quota: no fallback full scan, shared pause, authoritative refresh preserved");
  // Invalid legacy rows are excluded from display, but must not make every
  // background revision look changed and trigger another full download.
  window.localStorage.removeItem("qa-dashboard:firestore-display-read-backoff:v2");
  resetFixture();
  const coachingLegacy = await bundle("coaching-legacy-quota", 'export {fetchStoredCoachingRecords} from "./coachingStore";', {
    monthlyPaymentBatchStore: 'export const monthlyPaymentBatchReference=()=>({});',
    evaluationStore: 'export const getStoredEvaluationMonthKey=()=>"2026-12";',
  });
  fixture.documents.set("qa_coaching_records/legacy", {updatedAt:"2026-12-01T00:00:00Z"});
  await coachingLegacy.fetchStoredCoachingRecords();
  const beforeLegacyProbe = fixture.queries.length;
  clock += 5 * 60_000 + 1;
  await coachingLegacy.fetchStoredCoachingRecords();
  assert.equal(fixture.queries.length, beforeLegacyProbe + 1, "legacy excluded rows do not force another full Coaching scan");
  resetFixture();
  const announcementsQuota = await bundle("announcement-quota", 'export {subscribeStoredAnnouncements,subscribeAnnouncementReceipts} from "./announcementStore";');
  const stopAnnouncements = announcementsQuota.subscribeStoredAnnouncements(()=>{});
  assert.equal(fixture.listeners.size, 1);
  const activeAnnouncement = [...fixture.listeners][0];
  activeAnnouncement.error(Object.assign(new Error("quota exceeded"),{code:"resource-exhausted"}));
  assert.equal(fixture.listeners.size, 0, "quota failure detaches the old listener");
  const stopReceipts = announcementsQuota.subscribeAnnouncementReceipts(()=>{}, undefined, "Agent");
  assert.equal(fixture.listeners.size, 0, "shared quota pause prevents new receipt subscriptions");
  stopAnnouncements();stopReceipts();
  window.localStorage.removeItem("qa-dashboard:firestore-display-read-backoff:v2");
  console.log("PASS Announcement quota pause and Coaching raw revision");


  window.localStorage.removeItem("qa-dashboard:firestore-display-read-backoff:v2");
  resetFixture();
  fixture.documents.set("qa_access_logs/one", {event_type:"login",created_at:"2026-12-01T02:00:00Z"});
  const usage = await bundle("usage-quota", 'export {fetchUsageLogs,fetchUsageLogsByEventTypes} from "./usageLog";', {
    agentIdentity: 'export const canonicalizeAgentName=v=>v||"";',
  });
  window.sessionStorage.setItem("qa:firestore-read-metrics","on");
  const beforeUsage = fixture.queries.length;
  const opts = {limit:500,forceRefresh:true};
  const [left,right] = await Promise.all([usage.fetchUsageLogs(opts),usage.fetchUsageLogs(opts)]);
  assert.deepEqual(left,right);
  assert.equal(left.length,1);
  assert.equal(fixture.queries.length,beforeUsage+1,"concurrent explicit log refreshes share one query");
  await usage.fetchUsageLogs(500);
  assert.equal(fixture.queries.length,beforeUsage+1,"recent log view uses cached data");
  assert.equal(JSON.parse(window.sessionStorage.getItem("qa:firestore-read-metrics:summary"))["usage-log:recent-documents"].returnedDocuments,1);
  fixture.rejectQuotaReads = true;
  await assert.rejects(usage.fetchUsageLogs(opts), /quota exceeded/);
  await assert.rejects(usage.fetchUsageLogs(opts), /Firestore/);
  assert.equal(fixture.queries.length,beforeUsage+2,"quota pause blocks repeated explicit log refreshes");
  assert.deepEqual(await usage.fetchUsageLogsByEventTypes(["password_changed"],500),[]);
  const chatPatch=await readFile(new URL("../build/firestoreQuotaProtectionPatch.js",import.meta.url),"utf8");
  assert.ok(chatPatch.includes('CHAT_FEATURE_ENABLED && (activeTab === "team-chat" || activeTab === "call-history")'));
  window.sessionStorage.removeItem("qa:firestore-read-metrics");
  console.log("PASS Activity Log: concurrent dedup, cache, diagnostics, quota pause and disabled chat listener guard");
} finally {
  await act(async () => root.unmount());
  globalThis.fetch = originalFetch;Date.now = originalNow;dom.window.close();
  delete globalThis.__quotaControlFixture;
  await rm(folder, { recursive: true, force: true });
}
