import assert from 'node:assert/strict';
import {assertMutationAuthority,validateAuthorityFence} from '../server/qaFailoverAuthorityFence.js';

const base={epoch:7,authority:'source',lease_id:'source-lease',lease_expires_at:'infinity',
 failover_enabled:false,writer_coverage_verified:false,parity_verified:false,
 auth_verified:false,storage_verified:false,delete_verified:false,replay_verified:false};
const source=validateAuthorityFence(base);
assert.equal(assertMutationAuthority(source,{target:'source',epoch:7}),true);
assert.throws(()=>assertMutationAuthority(source,{target:'local',epoch:7,leaseId:'source-lease'}),/qa_split_brain/);
assert.throws(()=>assertMutationAuthority(source,{target:'source',epoch:6}),/qa_authority_epoch/);
const ready={...base,epoch:8,authority:'local',lease_id:'local-lease',
 lease_expires_at:new Date(Date.now()+60_000).toISOString(),failover_enabled:true,
 writer_coverage_verified:true,parity_verified:true,auth_verified:true,
 storage_verified:true,delete_verified:true,replay_verified:true};
const local=validateAuthorityFence(ready);
assert.equal(assertMutationAuthority(local,{target:'local',epoch:8,leaseId:'local-lease'}),true);
assert.throws(()=>assertMutationAuthority(local,{target:'source',epoch:8}),/qa_split_brain/);
assert.throws(()=>assertMutationAuthority(local,{target:'local',epoch:8,leaseId:'wrong'}),/qa_local_authority_lease/);
assert.throws(()=>validateAuthorityFence({...ready,lease_expires_at:new Date(Date.now()-1).toISOString()}),/qa_local_authority_lease_expired/);
assert.throws(()=>validateAuthorityFence({...ready,storage_verified:false}),/qa_authority_gates_incomplete/);
const draining=validateAuthorityFence({...ready,authority:'failback_draining'});
assert.throws(()=>assertMutationAuthority(draining,{target:'local',epoch:8,leaseId:'local-lease'}),/qa_failback_drain/);
console.log('PASS failover fence: epoch, lease, all safety gates, split-brain block and failback drain');
