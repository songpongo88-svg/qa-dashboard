import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SERVICE_END, showDashboardOrNotice } from "../src/serviceSchedule.mjs";

const midnight = Date.parse("2026-12-31T17:00:00Z");
const day = 86400000;

function setup(t, time, offline = false) {
  const page = new EventTarget();
  const tab = new EventTarget();
  const calls = [];
  let now = time;
  let wake;
  const globals = {
    document: tab,
    window: page,
    fetch: async () => {
      if (offline) throw new Error("Offline");
      return new Response(null, {headers: {Date: new Date(now).toUTCString()}});
    },
    setTimeout: (fn, delay) => (wake = {fn, delay}),
    clearTimeout: id => { if (id === wake) wake = null; },
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable: true});
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  return {
    calls, page, tab,
    setTime: n => { now = n; },
    timer: () => wake,
    start: () => showDashboardOrNotice(() => calls.push("dashboard"), () => calls.push("notice")),
  };
}

test("Bangkok midnight is 17:00 UTC on December 31; the notice has no form", () => {
  assert.equal(SERVICE_END, midnight);
  const html = readFileSync(new URL("../public/out-of-service.html", import.meta.url), "utf8");
  assert.match(html, /OUT OF SERVICE/);
  assert.match(html, /วันที่ 1 มกราคม 2570 เวลา 00:00 น./);
  assert.doesNotMatch(html, /<(form|input|script|iframe|button)\b/i);
});

test("a page opened before the deadline switches at midnight without refreshing", async t => {
  const ui = setup(t, midnight - 1000);
  await ui.start();
  assert.deepEqual(ui.calls, ["dashboard"]);
  assert.equal(ui.timer().delay, 1000);
  ui.setTime(midnight);
  await ui.timer().fn();
  assert.deepEqual(ui.calls, ["dashboard", "notice"]);
});

for (const offset of [0, 1000, day * 30]) {
  test("only the notice at or after midnight (+" + offset + " ms)", async t => {
    t.mock.method(Date, "now", () => midnight - day);
    const ui = setup(t, midnight + offset);
    await ui.start();
    assert.deepEqual(ui.calls, ["notice"]);
  });
}

test("a tab opened days earlier schedules progressively, starting the dashboard once", async t => {
  const ui = setup(t, midnight - day * 3);
  await ui.start();
  assert.equal(ui.timer().delay, day);
  ui.setTime(midnight - 3000);
  await ui.timer().fn();
  assert.equal(ui.timer().delay, 3000);
  assert.deepEqual(ui.calls, ["dashboard"]);
});

test("restoring a suspended tab checks the site clock", async t => {
  const ui = setup(t, midnight - 3000);
  await ui.start();
  ui.setTime(midnight + 1000);
  ui.tab.dispatchEvent(new Event("visibilitychange"));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ui.calls, ["dashboard", "notice"]);
});

test("when the HTTP clock is unavailable the local clock is used", async t => {
  t.mock.method(Date, "now", () => midnight);
  const ui = setup(t, midnight, true);
  await ui.start();
  assert.deepEqual(ui.calls, ["notice"]);
});
