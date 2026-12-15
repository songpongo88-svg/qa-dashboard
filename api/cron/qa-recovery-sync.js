import { timingSafeEqual } from "node:crypto";
import { captureQaRecovery } from "../../server/qaRecoveryStage.js";

// One daily consistent scan after the Bangkok quota reset. No Firebase writes.
export const config={maxDuration:300};
export default async function handler(req,res){
 res.setHeader("Cache-Control","no-store, private");
 const secret=String(process.env.CRON_SECRET||""), presented=String(req.headers?.authorization||"");
 const expected="Bearer "+secret;
 if(req.method!=="GET")return res.status(405).json({error:"method-not-allowed"});
 if(secret.length<20||presented.length!==expected.length||!timingSafeEqual(Buffer.from(presented),Buffer.from(expected)))return res.status(401).json({error:"unauthorized"});
 try{const result=await captureQaRecovery();console.info("qa_recovery_capture",JSON.stringify(result));return res.status(result.ok?200:503).json(result);}
 catch(error){const code=String(error?.code||"QA_RECOVERY_CAPTURE_FAILED");console.warn("qa_recovery_capture_failed",/^QA_RECOVERY_[A-Z0-9_]+$/.test(code)?code:"QA_RECOVERY_CAPTURE_FAILED");return res.status(503).json({error:"recovery-capture-unavailable"});}
}
