import { timingSafeEqual } from "node:crypto";
import { runSparksProfileReconciliation } from "../../server/sparksProfileReconcile.js";

// Shared scheduled endpoint: Sparks profiles at 18:15 and QA migration at 15:15 Bangkok.
// The default Sparks task never reads QA scores. Disabled by default until
// the owner enables SPARKS_PROFILE_SYNC_ENABLED after verification.
export const config={maxDuration:300};
export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="GET")return res.status(405).json({error:"method-not-allowed"});
  const secret=String(process.env.CRON_SECRET||"");
  const expected=Buffer.from("Bearer "+secret), presented=Buffer.from(String(req.headers?.authorization||""));
  if(secret.length<20||presented.length!==expected.length||!timingSafeEqual(presented,expected))
    return res.status(401).json({error:"unauthorized"});
  const task=req.query?.task;
  if(task==="qa-migration"){
    try {
      const {runPostgresMigration}=await import("../../server/qaPostgresMigration.js");
      const result=await runPostgresMigration();
      console.info("qa_pg_migration_step",JSON.stringify(result));
      return res.status(200).json(result);
    }catch(error){
      const code=String(error?.code||"QA_MIGRATION_UNAVAILABLE");
      console.warn("qa_pg_migration_failed",/^QA_MIGRATION_[A-Z0-9_]+$/.test(code)?code:"QA_MIGRATION_UNAVAILABLE");
      return res.status(503).json({error:"migration-unavailable"});
    }
  }
  // Legacy complete-snapshot capture is retained for explicit reconciliation,
  // but no longer consumes a full scan on the scheduled migration job.
  if(task==="qa-recovery"){
    try {
      const {captureQaRecovery}=await import("../../server/qaRecoveryStage.js");
      const result=await captureQaRecovery();
      console.info("qa_recovery_capture",JSON.stringify(result));
      return res.status(result.ok?200:503).json(result);
    }catch(error){
      const code=String(error?.code||"QA_RECOVERY_CAPTURE_FAILED");
      console.warn("qa_recovery_capture_failed",/^QA_RECOVERY_[A-Z0-9_]+$/.test(code)?code:"QA_RECOVERY_CAPTURE_FAILED");
      return res.status(503).json({error:"recovery-capture-unavailable"});
    }
  }
  if(task!==undefined)return res.status(400).json({error:"unknown-task"});
  try {
    const result=await runSparksProfileReconciliation();
    return res.status(200).json(result);
  }catch(error){
    const code=String(error?.code||"SPARKS_PROFILE_SYNC_UNAVAILABLE");
    console.error("qa_sparks_daily_profile_reconcile_failed",code);
    return res.status(503).json({error:"sync-unavailable",code});
  }
}
