import assert from 'node:assert/strict';
import {executeQaTrustedMutationStage} from '../server/qaTrustedMutationGatewayStage.js';

const event={operationId:'qa-gateway-evaluation-20261203-0001',
 documentPath:'qa_evaluations/EV000001',operation:'upsert',
 documentJson:{fields:{finalScore:{integerValue:'91'}},
  updateTime:'2026-12-03T03:00:00.000000Z'}};
const env={QA_TRUSTED_MUTATION_GATEWAY_STAGE:'1',QA_FAILOVER:'OFF'};
const actor=async ({operationId,documentPath})=>({
 authority:'qa-trusted-authenticated-actor',actorId:'qa-user-1',
 operationId,documentPath,permissionGranted:true,lockGranted:true,
});
const sourceFence={epoch:4,authority:'source',leaseId:'source-lease',
 leaseExpiresAt:'infinity',allGates:false};
const localFence={epoch:5,authority:'local',leaseId:'local-lease',
 leaseExpiresAt:new Date(Date.now()+60_000).toISOString(),allGates:true};
const calls={intent:0,source:0,local:0,confirm:[]};
const persist=async e=>{calls.intent++;return {authority:'qa-private-durable-intent',
 operationId:e.operationId,documentPath:e.documentPath,authorityEpoch:e.authorityEpoch,
 actorId:e.actorId,durable:true,replay:false}};
const confirm=async e=>{calls.confirm.push(e);return {authority:'qa-private-outcome-confirmation',
 operationId:e.operationId,confirmed:e.outcome==='confirmed'}};
const writer=target=>async e=>{calls[target]++;return {authority:`qa-${target}-mutation-receipt`,
 operationId:e.operationId,documentPath:e.documentPath,authorityEpoch:e.authorityEpoch,
 payloadHash:e.payloadHash,revision:`${target}-revision-1`}};
const common={event,env,sessionToken:'opaque-session',authenticateAndAuthorize:actor,
 persistDurableIntent:persist,confirmDurableOutcome:confirm,
 writeSource:writer('source'),writeLocal:writer('local')};

const source=await executeQaTrustedMutationStage({...common,readFence:async()=>sourceFence});
assert.equal(source.target,'source');assert.equal(calls.source,1);assert.equal(calls.local,0);
const local=await executeQaTrustedMutationStage({...common,readFence:async()=>localFence,
 leaseId:'local-lease'});
assert.equal(local.target,'local');assert.equal(calls.local,1);
await assert.rejects(executeQaTrustedMutationStage({...common,readFence:async()=>localFence,
 leaseId:'wrong'}),/qa_local_authority_lease_mismatch/);
await assert.rejects(executeQaTrustedMutationStage({...common,
 readFence:async()=>({...localFence,authority:'failback_draining'})}),
 /qa_failback_drain_write_blocked/);
await assert.rejects(executeQaTrustedMutationStage({...common,env:{...env,QA_FAILOVER:'ON'},
 readFence:async()=>sourceFence}),/qa_gateway_stage_disabled/);
const replay=await executeQaTrustedMutationStage({...common,readFence:async()=>sourceFence,
 persistDurableIntent:async e=>({authority:'qa-private-durable-intent',
  operationId:e.operationId,documentPath:e.documentPath,authorityEpoch:e.authorityEpoch,
  actorId:e.actorId,durable:true,replay:true})});
assert.equal(replay.status,'DURABLE_REPLAY_NO_DUPLICATE_WRITE');assert.equal(calls.source,1);
await assert.rejects(executeQaTrustedMutationStage({...common,readFence:async()=>localFence,
 leaseId:'local-lease',writeLocal:async()=>{throw Error('disk unavailable')}}),
 /qa_gateway_authoritative_write_uncertain/);
assert.equal(calls.confirm.at(-1).outcome,'uncertain');
assert.equal(calls.intent,3);
console.log('PASS trusted mutation gateway: auth, permission, lock, durable intent, fencing, replay and failback drain');
