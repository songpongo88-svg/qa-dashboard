// Vercel Cron: Bangkok 11:00. Existing server checks CRON_SECRET and release gates.
import sparksHandler from "../sparks-admin.js";
export default function handler(req,res){return sparksHandler(req,res);}
