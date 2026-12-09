// QA core no-Google-billing path: repository-only direct Firestore writer inventory.
// Does not open Firestore, PostgreSQL, Cloudflare, or any user account.
// This is a BLOCKER report, not proof that all write paths have been found.
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {QA_SYNC_DATASETS} from '../server/qaLiveMirrorStage.js';

const root=new URL('../',import.meta.url);
const writers=Object.freeze({
 qa_evaluations:['src/evaluationStore.ts'],
 qa_appeal_events:['src/appealStore.ts'],
 qa_signature_documents:['src/signatureStore.ts'],
 qa_user_profiles:['src/userRoleStore.ts'],
 qa_role_permissions:['src/userRoleStore.ts'],
 qa_user_sessions:['src/sessionStore.ts'],
 qa_user_session_controls:['src/sessionStore.ts'],
 qa_role_definitions:['src/userRoleStore.ts'],
 qa_system_settings:['src/userRoleStore.ts'],
 qa_signature_library:['src/signatureStore.ts'],
 qa_evaluation_progress:['src/qaEvaluationProgressStore.ts','src/evaluationStore.ts','src/evaluationEditingStore.ts'],
});
const mutation=/(?:(?:await\s+)?(?:setDoc|updateDoc|addDoc|deleteDoc|runTransaction)\s*\(|transaction\.(?:set|update|delete)\s*\()/g;
const records=[];
for(const [collection,paths] of Object.entries(writers)){
 const files=[];
 for(const file of paths){
  const source=await readFile(new URL(file,root),'utf8');
  const matches=[...source.matchAll(mutation)].length;
  assert.ok(source.includes('firebase/firestore')||source.includes('FirestoreApi')||
    source.includes('qa_evaluation_progress'),
    'Expected Firestore module is missing from '+file);
  files.push({path:file,candidateMutations:matches});
 }
 records.push({collection,files});
}
assert.equal(records.length,11);
assert.ok(records.every(row=>row.files.some(file=>file.candidateMutations>0)),
 'Direct-writer inventory changed: re-audit all 11 datasets');
// Broader discovery is a candidate inventory, not proof of interception.
// Inspect local source only; never print code, document values or credentials.
const knownPaths=new Set(Object.values(writers).flat());
// Every broader candidate must have an explicit review class. This registry
// does not claim interception; it prevents a newly introduced writer from
// silently hiding inside the generic candidate count.
const reviewedCandidateClass=new Map(Object.entries({
 'scripts/generate-temp-passwords-for-access.mjs':'admin_tool',
 'scripts/patch-process-file-activation-v86.mjs':'build_patch',
 'scripts/patch-process-firestore-storage-v71.mjs':'build_patch',
 'scripts/patch-process-multifile-v84.mjs':'build_patch',
 'scripts/patch-process-reference-ui-v78.mjs':'build_patch',
 'scripts/patch-process-slide-title-memory-v90.mjs':'build_patch',
 'scripts/reset-signature-documents.mjs':'admin_tool',
 'scripts/set-test-password.mjs':'admin_tool',
 'src/announcementStore.ts':'runtime_writer',
 'src/App.tsx':'runtime_writer',
 'src/characterThemes/account.ts':'runtime_writer',
 'src/chatRealtimeStore.ts':'runtime_writer',
 'src/coachingScheduleStore.ts':'runtime_writer',
 'src/coachingStore.ts':'runtime_writer',
 'src/CorporateUserDirectoryProfile.tsx':'runtime_writer',
 'src/evaluationTagStore.ts':'runtime_writer',
 'src/knowledge/guideStore.ts':'runtime_writer',
 'src/knowledge/termsStore.ts':'runtime_writer',
 'src/lineDrawing/account.ts':'runtime_writer',
 'src/lineDrawing/release.ts':'runtime_writer',
 'src/maintenanceControlStore.ts':'runtime_writer',
 'src/monthlyPaymentBatchStore.ts':'runtime_writer',
 'src/monthlyResultLockStore.ts':'runtime_writer',
 'src/passwordResetStore.ts':'runtime_writer',
 'src/paymentCarryOverStore.ts':'runtime_writer',
 'src/processLibrary.tsx':'runtime_writer',
 'src/profileHistoryStore.ts':'runtime_writer',
 'src/profilePhotoStore.ts':'runtime_writer',
 'src/qaSparksStore.ts':'runtime_writer',
 'src/qaTypingChallengeHistoryStore.ts':'runtime_writer',
 'src/qaTypingChallengeStore.ts':'runtime_writer',
 'src/scheduleStore.ts':'runtime_writer',
 'src/specialThemes/usage.ts':'runtime_writer',
 'src/stickyNoteStore.ts':'runtime_writer',
 'src/usageLog.ts':'runtime_writer',
 'src/usernamePolicyMigrationStore.ts':'runtime_writer',
}));
const candidates=[];
const omittedDirectories=[];
const scanMutation=/(?:\b(?:setDoc|updateDoc|addDoc|deleteDoc|runTransaction|writeBatch)\s*\(|\b(?:transaction|batch|writer|bulkWriter)\s*\.\s*(?:set|update|delete|create|commit)\s*\(|\b(?:db|firestore|adminDb)\s*\.\s*(?:collection|doc|runTransaction|batch|bulkWriter)\s*\()/g;
async function scanDirectory(relative){
 let entries;
 try{entries=await readdir(new URL(relative+'/',root),{withFileTypes:true});}
 catch(error){if(error?.code==='ENOENT'){omittedDirectories.push(relative);return;}throw error;}
 for(const entry of entries){
  const file=relative+'/'+entry.name;
  if(entry.isDirectory()){
   if(!['node_modules','dist','coverage','.git','.next'].includes(entry.name))await scanDirectory(file);
   continue;
  }
  if(!entry.isFile()||! /\.(?:[cm]?js|jsx|ts|tsx)$/.test(entry.name)||knownPaths.has(file)||/\.(?:test|spec)\.[^.]+$/.test(entry.name)||/^test-/.test(entry.name)||file==='scripts/check-qa-no-billing-source-writers.mjs')continue;
  const source=await readFile(new URL(file,root),'utf8');
  const count=[...source.matchAll(scanMutation)].length;
  if(count&&/firestore|firebase-admin/i.test(source))candidates.push({path:file,candidateMutations:count});
 }
}
for(const directory of ['src','server','api','scripts','functions'])await scanDirectory(directory);
candidates.sort((a,b)=>a.path.localeCompare(b.path));
const candidatePaths=new Set(candidates.map(item=>item.path));
assert.deepEqual([...candidatePaths].sort(),[...reviewedCandidateClass.keys()].sort(),
 'Writer candidate registry changed: classify every added/removed direct writer');
for(const candidate of candidates)candidate.reviewClass=reviewedCandidateClass.get(candidate.path);
assert.ok(knownPaths.has('src/evaluationEditingStore.ts'),'Evaluation edit lock writer must be inventoried');

// Keep the live authorization inventory separate from the original writer groups.
// Only configured snapshot coverage is checked here. It cannot prove that any
// user's session, role, override, or revocation is current and authorized.
const authorizationSourcePath='server/quickAccessHandler.js';
const authorizationCollections=[
 'qa_user_profiles',
 'qa_user_sessions',
 'qa_user_session_controls',
 'qa_role_permissions',
 'qa_user_permission_overrides',
];
const otherQuickAccessCollections=['qa_access_logs','qa_evaluations'];
const quickAccessSource=await readFile(new URL(authorizationSourcePath,root),'utf8');
const referencedCollections=new Set(
 [...quickAccessSource.matchAll(/["']\/?(qa_[a-z0-9_]+)(?=\/|["'])/g)].map(match=>match[1])
);
assert.deepEqual([...referencedCollections].sort(),
 [...authorizationCollections,...otherQuickAccessCollections].sort(),
 'Quick Access collection inventory changed: re-audit live authorization coverage');
const coveredAuthorizationCollections=authorizationCollections.filter(collection=>
 QA_SYNC_DATASETS.includes(collection));
const missingAuthorizationCollections=authorizationCollections.filter(collection=>
 !QA_SYNC_DATASETS.includes(collection));
const authorizationCoverage={
 status:missingAuthorizationCollections.length?'MISSING_COLLECTIONS':'COVERED_NOT_VERIFIED',
 sourcePath:authorizationSourcePath,
 requiredCollections:authorizationCollections,
 snapshotCoveredCollections:coveredAuthorizationCollections,
 missingSnapshotCollections:missingAuthorizationCollections,
 productionAuthorizationCertified:false,
};

const report={
 status:'BLOCKED',firebaseBillingRequired:false,
 guarantee:'NOT_PROVEN',
 reason:'client_side_firestore_writes_and_no_durable_non_google_outbox',
 collectionCount:records.length,records,
 broaderDiscovery:{status:'REQUIRES_MANUAL_REVIEW',candidateFileCount:candidates.length,candidates,missingDirectories:omittedDirectories},
 authorizationCoverage,
 assertions:{
  eventarcProducerDeployed:false,
  trustedDurableWriteGateway:false,
  allWritesServerAuthorized:false,
  deleteAndLockParityCertified:false,
  full11DatasetParityCertified:false,
  windowsFailureRecoveryCertified:false,
 },
 failoverEnabled:false,
};
if(process.argv.includes('--json'))console.log(JSON.stringify(report,null,2));
else{
 console.log('QA_NO_BILLING_SOURCE_WRITERS='+records.length);
 console.log('QA_ADDITIONAL_WRITER_CANDIDATES='+candidates.length);
 console.log('QA_WRITER_FILES_CLASSIFIED='+reviewedCandidateClass.size);
 console.log('QA_RUNTIME_WRITER_CANDIDATES='+candidates.filter(row=>row.reviewClass==='runtime_writer').length);
 console.log('QA_ADMIN_BUILD_WRITER_CANDIDATES='+candidates.filter(row=>row.reviewClass!=='runtime_writer').length);
 for(const candidate of candidates)console.log('QA_WRITER_CANDIDATE='+candidate.path+':'+candidate.candidateMutations);
 console.log('QA_AUTHORIZATION_SNAPSHOT_COVERAGE='+authorizationCoverage.status);
 for(const collection of missingAuthorizationCollections){
  console.log('QA_AUTHORIZATION_MISSING_SNAPSHOT_COLLECTION='+collection);
 }
 console.log('QA_PRODUCTION_AUTHORIZATION_CERTIFIED=NO');
 console.log('QA_NO_BILLING_MIRROR_STATUS=BLOCKED');
 console.log('QA_NO_BILLING_GUARANTEE=NOT_PROVEN');
 console.log('QA_FAILOVER=OFF');
}
