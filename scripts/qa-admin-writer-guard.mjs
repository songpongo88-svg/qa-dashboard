export function assertQaAdminWriterSafe({script,dryRun=false,env=process.env}={}){
 if(dryRun)return Object.freeze({dryRun:true,directWrite:false});
 if(env.QA_FAILOVER!=='OFF')throw new Error('QA_ADMIN_WRITE_BLOCKED_FAILOVER_NOT_OFF');
 // Admin tools must be migrated to the same authenticated gateway/outbox.
 // No command-line flag or environment variable bypasses this guard.
 throw new Error(`QA_ADMIN_DIRECT_FIRESTORE_WRITE_DISABLED:${script||'unknown'}:USE_TRUSTED_GATEWAY`);
}
