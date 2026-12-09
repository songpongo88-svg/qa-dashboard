import { execFile } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const host = "127.0.0.1";
const lifetimeMs = 30 * 60_000;
const rowLimit = 50;
const monthPattern = /^\d{4}-(?:0[1-9]|1[0-2])$/;

function parseSnapshot(input) {
  const snapshot = JSON.parse(input);
  if (typeof snapshot.snapshotAt !== "string" || !Number.isFinite(Date.parse(snapshot.snapshotAt)) ||
      !Array.isArray(snapshot.evaluations) || !Array.isArray(snapshot.appeals)) {
    throw new Error("The local backup snapshot is unavailable.");
  }
  const evaluations = snapshot.evaluations.map(row => ({
    id: row.id,
    agent: row.agent,
    month: row.month,
    score: typeof row.score === "string" && row.score !== "" && Number.isFinite(Number(row.score))
      ? Number(row.score) : null,
    status: row.status,
  }));
  const appeals = snapshot.appeals.map(row => ({
    id: row.id,
    evaluationId: row.evaluationId,
    status: row.status,
    at: row.at,
  }));
  return { snapshotAt: new Date(snapshot.snapshotAt).toISOString(), evaluations, appeals };
}

function matchesSecret(actual, secret) {
  return typeof actual === "string" && /^[a-f0-9]{64}$/.test(actual) &&
    timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(secret, "hex"));
}

export async function startQaBackupPreview(snapshot) {
  const staticFiles = new Map(await Promise.all([
    ["/", "./qaBackupPreview.html", "text/html"],
    ["/preview.js", "./qaBackupPreviewClient.js", "text/javascript"],
    ["/preview.css", "./qaBackupPreview.css", "text/css"],
  ].map(async ([route, file, type]) => [
    route, { type: type + "; charset=utf-8", body: await readFile(new URL(file, import.meta.url)) },
  ])));

  const entrySecret = randomBytes(32).toString("hex");
  const sessionSecret = randomBytes(32).toString("hex");
  let entryUsed = false;
  let origin;
  let cookieName;
  const server = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    response.setHeader("Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");

    function send(status, body, type = "application/json; charset=utf-8") {
      response.writeHead(status, { "Content-Type": type });
      response.end(body);
    }

    const browserOrigin = request.headers.origin;
    const requestSite = request.headers["sec-fetch-site"];
    if (request.headers.host !== new URL(origin).host ||
        (browserOrigin && browserOrigin !== origin) ||
        (requestSite && !["same-origin", "none"].includes(requestSite))) {
      return send(403, '{"error":"local_access_only"}');
    }
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return send(405, '{"error":"method_not_allowed"}');
    }

    if (!request.url?.startsWith("/") || request.url.startsWith("//")) {
      return send(400, '{"error":"invalid_path"}');
    }
    const url = new URL(request.url, origin);
    if (!entryUsed && !url.search && url.pathname.startsWith("/open/") &&
        matchesSecret(url.pathname.slice("/open/".length), entrySecret)) {
      entryUsed = true;
      response.writeHead(303, {
        Location: "/",
        "Set-Cookie": cookieName + "=" + sessionSecret + "; Path=/; SameSite=Strict; HttpOnly; Max-Age=1800",
      });
      return response.end();
    }

    const sessionCookie = (request.headers.cookie || "").split(";").map(value => value.trim())
      .find(value => value.startsWith(cookieName + "="));
    if (!matchesSecret(sessionCookie?.slice(cookieName.length + 1), sessionSecret)) {
      return send(401, "Open QA Backup Preview using the Windows launcher.", "text/plain; charset=utf-8");
    }

    const asset = staticFiles.get(url.pathname);
    if (asset && !url.search) return send(200, asset.body, asset.type);
    if (url.pathname !== "/api/backup") return send(404, '{"error":"not_found"}');

    const params = [...url.searchParams.keys()];
    const month = url.searchParams.get("month");
    const caseId = url.searchParams.get("case")?.trim();
    if (new Set(params).size !== params.length || params.some(key => key !== "month" && key !== "case") ||
        (month !== null && !monthPattern.test(month)) ||
        (caseId !== undefined && (!caseId || caseId.length > 160 || /[\x00-\x1f\x7f]/u.test(caseId)))) {
      return send(400, '{"error":"invalid_filter"}');
    }

    const lookupCase = caseId?.toLowerCase();
    return send(200, JSON.stringify({
      snapshotAt: snapshot.snapshotAt,
      evaluations: snapshot.evaluations.filter(row =>
        (!month || row.month === month) && (!lookupCase || row.id.toLowerCase() === lookupCase)).slice(0, rowLimit),
      appeals: snapshot.appeals.filter(row =>
        (!month || row.at.startsWith(month + "-")) && (!lookupCase || row.evaluationId.toLowerCase() === lookupCase)).slice(0, rowLimit),
    }));
  });
  server.requestTimeout = 10_000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => {
      server.off("error", reject);
      origin = "http://" + host + ":" + server.address().port;
      cookieName = "qa_preview_" + server.address().port;
      resolve();
    });
  });
  const expiry = setTimeout(() => {
    server.close();
    server.closeAllConnections();
  }, lifetimeMs);
  expiry.unref();
  server.once("close", () => clearTimeout(expiry));
  return { server, origin, openUrl: origin + "/open/" + entrySecret };
}

async function main() {
  const input = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 12 * 1024 * 1024) throw new Error("The local snapshot exceeds the preview size limit.");
    input.push(chunk);
  }
  const snapshot = parseSnapshot(Buffer.concat(input).toString("utf8").replace(/^\uFEFF/, ""));
  const { server, origin, openUrl } = await startQaBackupPreview(snapshot);
  if (process.argv.includes("--check")) {
    try {
      const entry = await fetch(openUrl, { redirect: "manual" });
      const cookie = entry.headers.getSetCookie()[0]?.split(";")[0];
      if (entry.status !== 303 || !cookie) throw new Error("The preview session could not be verified.");
      const result = await fetch(origin + "/api/backup", { headers: { Cookie: cookie } });
      if (!result.ok) throw new Error("The preview could not load the local data.");
      const sample = await result.json();
      const evaluation = sample.evaluations[0];
      const thaiNameCount = snapshot.evaluations.filter(row => /[\u0E00-\u0E7F]/u.test(row.agent)).length;
      if (!evaluation || !sample.appeals.length) throw new Error("The local snapshot has no records in scope.");
      console.log("QA_BACKUP_PREVIEW=PASS", JSON.stringify({
        snapshotAt: sample.snapshotAt,
        evaluations: snapshot.evaluations.length,
        appeals: snapshot.appeals.length,
        thaiNameCount,
      }));
    } finally {
      server.close();
      server.closeAllConnections();
    }
    return;
  }
  const browser = execFile("rundll32.exe", ["url.dll,FileProtocolHandler", openUrl], { windowsHide: true });
  browser.once("error", () => {
    console.error("The Windows browser could not be opened.");
    server.close();
    process.exitCode = 1;
  });
  console.log("QA Backup Preview available at " + origin + " for 30 minutes.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error instanceof SyntaxError ? "The local QA snapshot is not valid JSON." : error.message);
    process.exitCode = 1;
  });
}
