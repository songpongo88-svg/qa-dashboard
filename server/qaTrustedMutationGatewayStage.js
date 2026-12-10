// INTERNAL STAGING ONLY. This module has no route, timer, cloud client or
// Windows transport. It proves the fail-closed orchestration contract before
// any production writer is connected.
import {normalizeQaCoreIntent} from './qaCorePrivateOutbox.js';
import {assertMutationAuthority} from './qaFailoverAuthorityFence.js';

const fail=code=>{throw Object.assign(new Error(code),{code});};
const validActor=/^[A-Za-z0-9_.:@-]{1,200}$/;

function verifyActor(proof,event){
 if(proof?.authority!=='qa-trusted-authenticated-actor'||
    !validActor.test(proof.actorId||'')||
    proof.operationId!==event.operationId||
    proof.documentPath!==event.documentPath||
    proof.permissionGranted!==true||proof.lockGranted!==true)
  fail('qa_gateway_actor_or_permission_denied');
 return proof.actorId;
}

function verifyDurableReceipt(receipt,event,fence,actorId){
 if(receipt?.authority!=='qa-private-durable-intent'||
    receipt.operationId!==event.operationId||
    receipt.documentPath!==event.documentPath||
    Number(receipt.authorityEpoch)!==fence.epoch||
    receipt.actorId!==actorId||receipt.durable!==true)
  fail('qa_gateway_durable_intent_required');
}

function verifyWriteReceipt(receipt,{target,event,fence}){
 if(receipt?.authority!==`qa-${target}-mutation-receipt`||
    receipt.operationId!==event.operationId||
    receipt.documentPath!==event.documentPath||
    Number(receipt.authorityEpoch)!==fence.epoch||
    (event.operation==='upsert'&&receipt.payloadHash!==event.payloadHash)||
    typeof receipt.revision!=='string'||!receipt.revision)
  fail('qa_gateway_write_receipt_invalid');
}

export async function executeQaTrustedMutationStage({
 event,sessionToken,leaseId,env=process.env,
 authenticateAndAuthorize,readFence,persistDurableIntent,
 writeSource,writeLocal,confirmDurableOutcome,
}={}){
 if(env.QA_TRUSTED_MUTATION_GATEWAY_STAGE!=='1'||env.QA_FAILOVER!=='OFF'||
    typeof authenticateAndAuthorize!=='function'||typeof readFence!=='function'||
    typeof persistDurableIntent!=='function'||typeof confirmDurableOutcome!=='function')
  fail('qa_gateway_stage_disabled');
 const accepted=normalizeQaCoreIntent(event);
 const actorId=verifyActor(await authenticateAndAuthorize({
  sessionToken,operationId:accepted.operationId,
  documentPath:accepted.documentPath,operation:accepted.operation,
 }),accepted);
 const fence=await readFence();
 if(fence?.authority==='failback_draining')
  fail('qa_failback_drain_write_blocked');
 const target=fence?.authority;
 assertMutationAuthority(fence,{target,epoch:fence?.epoch,leaseId});
 const writer=target==='source'?writeSource:writeLocal;
 if(typeof writer!=='function')fail('qa_gateway_authoritative_writer_missing');
 const intent=await persistDurableIntent(Object.freeze({
  ...accepted,actorId,authorityEpoch:fence.epoch,target,
 }));
 verifyDurableReceipt(intent,accepted,fence,actorId);
 if(intent.replay===true)return Object.freeze({
  status:'DURABLE_REPLAY_NO_DUPLICATE_WRITE',target,
  operationId:accepted.operationId,authorityEpoch:fence.epoch,
 });
 if(intent.replay!==false)fail('qa_gateway_durable_replay_state_invalid');
 let receipt;
 try{
  receipt=await writer(Object.freeze({
   ...accepted,actorId,authorityEpoch:fence.epoch,
   leaseId:target==='local'?fence.leaseId:null,
  }));
  verifyWriteReceipt(receipt,{target,event:accepted,fence});
 }catch(error){
  await confirmDurableOutcome(Object.freeze({
   operationId:accepted.operationId,authorityEpoch:fence.epoch,
   target,outcome:'uncertain',actorId,
  }));
  throw Object.assign(new Error('qa_gateway_authoritative_write_uncertain'),
   {code:'qa_gateway_authoritative_write_uncertain',cause:error});
 }
 const confirmed=await confirmDurableOutcome(Object.freeze({
  operationId:accepted.operationId,authorityEpoch:fence.epoch,
  target,outcome:'confirmed',actorId,receipt,
 }));
 if(confirmed?.authority!=='qa-private-outcome-confirmation'||
    confirmed.operationId!==accepted.operationId||confirmed.confirmed!==true)
  fail('qa_gateway_outcome_confirmation_invalid');
 return Object.freeze({status:'AUTHORITATIVE_WRITE_CONFIRMED',target,
  operationId:accepted.operationId,authorityEpoch:fence.epoch,
  revision:receipt.revision});
}
