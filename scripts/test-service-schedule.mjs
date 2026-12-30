import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SERVICE_END, showDashboardOrNotice } from "../src/serviceSchedule.mjs";

const closureTime = Date.parse("2026-12-30T07:44:00Z");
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

test("Bangkok closure is 14:44 on December 30; the notice has no form", () => {
  assert.equal(SERVICE_END, closureTime);
  const html = readFileSync(new URL("../public/out-of-service.html", import.meta.url), "utf8");
  assert.match(html, /OUT OF SERVICE/);
  assert.match(html, /วันที่ 30 ธันวาคม 2569 เวลา 14:44 น./);
  assert.doesNotMatch(html, /<(form|input|script|iframe|button)\b/i);
});

test("a page opened before the deadline switches at the closure time without refreshing", async t => {
  const ui = setup(t, closureTime - 1000);
  await ui.start();
  assert.deepEqual(ui.calls, ["dashboard"]);
  assert.equal(ui.timer().delay, 1000);
  ui.setTime(closureTime);
  await ui.timer().fn();
  assert.deepEqual(ui.calls, ["dashboard", "notice"]);
});

for (const offset of [0, 1000, day * 30]) {
  test("only the notice at or after closure (+" + offset + " ms)", async t => {
    t.mock.method(Date, "now", () => closureTime - day);
    const ui = setup(t, closureTime + offset);
    await ui.start();
    assert.deepEqual(ui.calls, ["notice"]);
  });
}

test("a tab opened days earlier schedules progressively, starting the dashboard once", async t => {
  const ui = setup(t, closureTime - day * 3);
  await ui.start();
  assert.equal(ui.timer().delay, day);
  ui.setTime(closureTime - 3000);
  await ui.timer().fn();
  assert.equal(ui.timer().delay, 3000);
  assert.deepEqual(ui.calls, ["dashboard"]);
});

test("restoring a suspended tab checks the site clock", async t => {
  const ui = setup(t, closureTime - 3000);
  await ui.start();
  ui.setTime(closureTime + 1000);
  ui.tab.dispatchEvent(new Event("visibilitychange"));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ui.calls, ["dashboard", "notice"]);
});

test("when the HTTP clock is unavailable the local clock is used", async t => {
  t.mock.method(Date, "now", () => closureTime);
  const ui = setup(t, closureTime, true);
  await ui.start();
  assert.deepEqual(ui.calls, ["notice"]);
});
