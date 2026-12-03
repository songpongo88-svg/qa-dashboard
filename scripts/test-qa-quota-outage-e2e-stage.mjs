import assert from 'node:assert/strict';
import {executeQaTrustedMutationStage} from '../server/qaTrustedMutationGatewayStage.js';

// Synthetic, no-network proof of the domain workflow while source quota is
// unavailable. This is not production activation or a substitute for browser E2E.
const env={QA_TRUSTED_MUTATION_GATEWAY_STAGE:'1',QA_FAILOVER:'OFF'};
const fence={epoch:12,authority:'local',leaseId:'quota-outage-lease',
 leaseExpiresAt:new Date(Date.now()+60_000).toISOString(),allGates:true};
const local=new Map(),intents=new Map();let sourceCalls=0;
const fields=value=>({fields:value});
const events=[
 {operationId:'quota-evaluation-20261203-0001',documentPath:'qa_evaluations/E-QUOTA-1',operation:'upsert',documentJson:fields({score:{integerValue:'88'}})},
 {operationId:'quota-appeal-20261203-0001',documentPath:'qa_appeal_events/A-QUOTA-1',operation:'upsert',documentJson:fields({status:{stringValue:'submitted'}})},
 {operationId:'quota-report-20261203-0001',documentPath:'qa_signature_documents/R-QUOTA-1',operation:'upsert',documentJson:fields({state:{stringValue:'generated'}})},
 {operationId:'quota-progress-delete-20261203-0001',documentPath:'qa_evaluation_progress/P-QUOTA-1',operation:'delete',documentJson:null},
];
const authenticateAndAuthorize=async ({operationId,documentPath})=>({
 authority:'qa-trusted-authenticated-actor',actorId:'qa-outage-user',operationId,
 documentPath,permissionGranted:true,lockGranted:true});
const persistDurableIntent=async e=>{
 const prior=intents.get(e.operationId);if(prior)return {...prior,replay:true};
 const receipt={authority:'qa-private-durable-intent',operationId:e.operationId,
  documentPath:e.documentPath,authorityEpoch:e.authorityEpoch,actorId:e.actorId,
  durable:true,replay:false};intents.set(e.operationId,receipt);return receipt;
};
const writeSource=async()=>{sourceCalls++;throw Object.assign(Error('quota exceeded'),{code:'resource-exhausted'})};
const writeLocal=async e=>{if(e.operation==='delete')local.delete(e.documentPath);
 else local.set(e.documentPath,structuredClone(e.documentJson));
 return {authority:'qa-local-mutation-receipt',operationId:e.operationId,
  documentPath:e.documentPath,authorityEpoch:e.authorityEpoch,payloadHash:e.payloadHash,
  revision:`local-${e.operationId}`};};
const confirmDurableOutcome=async e=>({authority:'qa-private-outcome-confirmation',
 operationId:e.operationId,confirmed:e.outcome==='confirmed'});
const common={env,sessionToken:'opaque',leaseId:fence.leaseId,authenticateAndAuthorize,
 readFence:async()=>fence,persistDurableIntent,writeSource,writeLocal,confirmDurableOutcome};

local.set('qa_evaluation_progress/P-QUOTA-1',fields({draft:{booleanValue:true}}));
for(const event of events){
 const result=await executeQaTrustedMutationStage({...common,event});
 assert.equal(result.status,'AUTHORITATIVE_WRITE_CONFIRMED');assert.equal(result.target,'local');
}
assert.equal(sourceCalls,0);assert.equal(local.size,3);
assert.equal(local.get('qa_evaluations/E-QUOTA-1').fields.score.integerValue,'88');
assert.equal(local.get('qa_appeal_events/A-QUOTA-1').fields.status.stringValue,'submitted');
assert.equal(local.get('qa_signature_documents/R-QUOTA-1').fields.state.stringValue,'generated');
assert.equal(local.has('qa_evaluation_progress/P-QUOTA-1'),false);
for(const event of events){
 const replay=await executeQaTrustedMutationStage({...common,event});
 assert.equal(replay.status,'DURABLE_REPLAY_NO_DUPLICATE_WRITE');
}
assert.equal(local.size,3);assert.equal(intents.size,4);assert.equal(sourceCalls,0);
await assert.rejects(executeQaTrustedMutationStage({...common,event:events[0],
 readFence:async()=>({...fence,authority:'failback_draining'})}),/qa_failback_drain_write_blocked/);
console.log('PASS quota-outage stage: evaluation, appeal, report, delete, idempotent replay; zero source writes');
