const fail=code=>{throw Object.assign(new Error(code),{code});};

export function validateAuthorityFence(row,{now=Date.now()}={}){
 if(!row||!Number.isSafeInteger(Number(row.epoch))||Number(row.epoch)<1||
    !['source','local','failback_draining'].includes(row.authority)||
    typeof row.lease_id!=='string'||!row.lease_id)
  fail('qa_authority_fence_invalid');
 const gates=['writer_coverage_verified','parity_verified','auth_verified',
  'storage_verified','delete_verified','replay_verified'];
 const allGates=gates.every(key=>row[key]===true);
 if(row.authority!=='source'&&(row.failover_enabled!==true||!allGates))
  fail('qa_authority_gates_incomplete');
 if(row.authority==='local'){
  const expires=Date.parse(row.lease_expires_at);
  if(!Number.isFinite(expires)||expires<=now)fail('qa_local_authority_lease_expired');
 }
 return Object.freeze({epoch:Number(row.epoch),authority:row.authority,
  leaseId:row.lease_id,leaseExpiresAt:row.lease_expires_at,allGates});
}

export async function readAuthorityFence({pool,env=process.env,now=Date.now()}={}){
 if(env.QA_CORE_PRIVATE_OUTBOX_STAGING!=='1'||typeof pool?.query!=='function')
  fail('qa_authority_fence_disabled');
 const result=await pool.query('SELECT * FROM qa_core_replication_stage.authority_fence WHERE singleton=true');
 if(result?.rows?.length!==1)fail('qa_authority_fence_missing');
 return validateAuthorityFence(result.rows[0],{now});
}

export function assertMutationAuthority(fence,{target,epoch,leaseId}={}){
 if(!['source','local'].includes(target)||Number(epoch)!==fence.epoch)
  fail('qa_authority_epoch_mismatch');
 if(fence.authority==='failback_draining')fail('qa_failback_drain_write_blocked');
 if(fence.authority!==target)fail('qa_split_brain_write_blocked');
 if(target==='local'&&leaseId!==fence.leaseId)fail('qa_local_authority_lease_mismatch');
 return true;
}
