import quickAccessHandler from "../server/quickAccessHandler.js";

// Public, read-only status endpoint. Never returns keys, private project IDs,
// wallet amounts or user information. No Firebase or Supabase read is made.
function provider(value) {
  if (!value || value === "firebase") return "firebase";
  if (value === "supabase") return "supabase";
  return "unknown";
}

export default async function handler(req, res) {
  // Reuse this existing function slot for authenticated Quick Access POST actions;
  // all legacy status GETs and unrelated POSTs retain their existing behavior.
  if (req.method === "POST" && req.headers?.["x-qa-quick-access"] === "1") {
    // Isolated UI preview: use the existing authoritative permission endpoint
    // for self-read only. Never copy production service-account keys or grant fallback rights.
    if (process.env.VERCEL_ENV === "preview" &&
        process.env.VERCEL_GIT_COMMIT_REF === "preview/qa-dashboard-ux-v3" &&
        !process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON && !process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      const site = String(req.headers["sec-fetch-site"] || "");
      if (site && site !== "same-origin" && site !== "none")
        return res.status(403).json({error:"CROSS_ORIGIN_BLOCKED"});
      try {
        if (req.headers.origin) {
          const origin = new URL(req.headers.origin);
          if (origin.protocol !== "https:" || origin.host !== req.headers.host)
            return res.status(403).json({error:"ORIGIN_MISMATCH"});
        }
      } catch { return res.status(403).json({error:"ORIGIN_MISMATCH"}); }
      let body;
      try { body = typeof req.body === "string" ? JSON.parse(req.body) : req.body; }
      catch { return res.status(400).json({error:"INVALID_BODY"}); }
      if (body?.action === "qa-user-permissions-read") {
        res.setHeader("Cache-Control","no-store");
        res.setHeader("X-Content-Type-Options","nosniff");
        const actorUsername = String(body.actorUsername || "").trim();
        const sessionId = String(body.sessionId || "");
        const target = String(body.targetUsername || "").trim();
        if (!actorUsername || actorUsername.length > 100 || !sessionId || sessionId.length > 240)
          return res.status(401).json({error:"SESSION_ID_MISSING"});
        if (target && target.toLowerCase() !== actorUsername.toLowerCase())
          return res.status(403).json({error:"PREVIEW_SELF_READ_ONLY"});
        try {
          const upstream = await fetch("https://qa-dashboard-nine.vercel.app/api/cloud-status", {
            method:"POST",
            headers:{"content-type":"application/json","x-qa-quick-access":"1"},
            body:JSON.stringify({action:"qa-user-permissions-read",actorUsername,sessionId}),
            cache:"no-store",redirect:"error",signal:AbortSignal.timeout(16000)
          });
          const result = await upstream.json();
          return res.status(upstream.status).json(result);
        } catch {
          console.error("QA preview permission verification unavailable");
          return res.status(503).json({error:"QUICK_ACCESS_UNAVAILABLE"});
        }
      }
    }
    return quickAccessHandler(req, res);
  }
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  // Server-side is authoritative for Sparks API operations; the browser has
  // an independent build-time flag for direct wallet reads. The UI compares
  // these two facts and warns if configuration is inconsistent.
  const sparksApi = provider(process.env.SPARKS_DATA_BACKEND);
  const cloudPreviewLocked = sparksApi === "supabase" && process.env.SPARKS_CLOUD_READ_ONLY === "1";
  const environment = ["production","preview","development"].includes(process.env.VERCEL_ENV)
    ? process.env.VERCEL_ENV : "unknown";
  // This is an explicit release sign-off, not an inference from documents copied.
  const cutoverVerified = environment === "production" && sparksApi === "supabase"
    && !cloudPreviewLocked && process.env.SPARKS_WRITES_PAUSED!=="1" && process.env.SPARKS_CUTOVER_VERIFIED === "1";

  return res.status(200).json({
    statusVersion: 1,
    environment,
    qaDataProvider: "firebase",
    qaLoginProvider: "firebase",
    sparksApiProvider: sparksApi,
    sparksApiReadOnly: cloudPreviewLocked,
    sparksWritesPaused: process.env.SPARKS_WRITES_PAUSED==="1",
    cutoverVerified,
    migrationPhase: cutoverVerified ? "complete" : "in-progress",
    reviewedSnapshot: {
      asOf: "2026-11-08",
      documents: Number(process.env.SPARKS_MIGRATED_DOCUMENTS)||301,
      scope: "ตรวจสอบสำเนาฐานข้อมูล ณ วันที่ระบุ ไม่ใช่จำนวนข้อมูลสด",
    },
    migrationChecks: [
      {id:"snapshot",label:"คัดลอกข้อมูลและตรวจยอด Sparks",completed:true},
      {id:"preview",label:"ทดลองอ่าน Wallet, History และ My Items ผ่าน Supabase",completed:true},
      {id:"safeRead",label:"ป้องกันการหักแต้มจากการเปิดหน้าและบล็อกการทำรายการซ้ำ",completed:true},
      {id:"writeTests",label:"ทดสอบการเขียนแต้ม เกม และการแลกรางวัลทุกฟังก์ชัน",completed:cutoverVerified},
      {id:"typing",label:"ทดสอบ Typing Relief กับ QA Access Check ข้ามฐานข้อมูล",completed:cutoverVerified},
      {id:"switch",label:"ซิงก์ข้อมูลล่าสุด สลับระบบจริง และตรวจสอบหลังย้าย",completed:cutoverVerified},
    ],
    changeLog: [
      "ปรับยอด Sparks และประวัติ Announcement Shield ให้ตรงกับต้นฉบับ",
      "แยก QA Access Check ไว้บน Firebase ป้องกันการเขียนข้อมูลผิดฐาน",
      "เพิ่มการป้องกันการหัก 50 Sparks ขณะเปิดดูสถานะ Shield ใน Preview",
    ],
    changeLogReviewedAt: "2026-11-08",
  });
}
