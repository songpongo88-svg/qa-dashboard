import assert from "node:assert/strict";
import { startQaBackupPreview } from "../server/qaBackupPreview.js";

const snapshot = {
  snapshotAt: "2026-12-09T02:06:04.161Z",
  evaluations: [
    { id: "QA-123", agent: "Fixture", month: "2026-12", score: 0, status: "" },
    { id: "QA-124", agent: "Fixture", month: "2026-11", score: 78, status: "" },
  ],
  appeals: [{ id: "appeal-1", evaluationId: "QA-123", status: "appeal_request_submitted", at: "2026-12-08T01:00:00Z" }],
};

const { server, openUrl, origin } = await startQaBackupPreview(snapshot);
try {
  assert.equal(server.address().address, "127.0.0.1");
  assert.equal((await fetch(origin + "/api/backup")).status, 401);
  const entry = await fetch(openUrl, { redirect: "manual" });
  assert.equal(entry.status, 303);
  assert.equal(entry.headers.get("location"), "/");
  const setCookie = entry.headers.getSetCookie()[0];
  assert.match(setCookie, /SameSite=Strict; HttpOnly/);
  assert.equal((await fetch(openUrl, { redirect: "manual" })).status, 401);
  const headers = { Cookie: setCookie.split(";")[0] };

  const landing = await fetch(origin + "/", { headers });
  assert.equal(landing.status, 200);
  assert.match(landing.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(await landing.text(), /\/preview\.js/);
  for (const asset of ["/preview.js", "/preview.css"]) {
    assert.equal((await fetch(origin + asset, { headers })).status, 200);
  }

  const endpoint = origin + "/api/backup";
  const response = await fetch(endpoint + "?month=2026-12&case=qa-123", { headers });
  assert.equal(response.headers.get("cache-control"), "no-store");
  const result = await response.json();
  assert.deepEqual(result, { ...snapshot, evaluations: [snapshot.evaluations[0]] });

  const excluded = await fetch(endpoint + "?month=2026-11&case=QA-123", { headers });
  assert.deepEqual(await excluded.json(), { snapshotAt: snapshot.snapshotAt, evaluations: [], appeals: [] });
  assert.equal((await fetch(endpoint + "?month=2026-13", { headers })).status, 400);
  assert.equal((await fetch(endpoint + "?case=one&case=two", { headers })).status, 400);
  assert.equal((await fetch(endpoint, { headers, method: "POST" })).status, 405);
  assert.equal((await fetch(endpoint, { headers: { ...headers, Origin: "https://external.example" } })).status, 403);
  assert.equal((await fetch(endpoint, { headers: { ...headers, "Sec-Fetch-Site": "cross-site" } })).status, 403);
  console.log("PASS loopback backup preview: one-time session, no writes, no cross-site access, date/case filter");
} finally {
  server.close();
  server.closeAllConnections();
}
