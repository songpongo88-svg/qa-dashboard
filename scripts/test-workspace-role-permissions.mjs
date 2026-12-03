import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WORKSPACE_PERMISSION_KEYS, WORKSPACE_PAGE_PERMISSION, defaultWorkspacePermissions, effectiveWorkspacePermission, workspacePermissionEligible } from "../src/lib/workspaceRolePermissions.mjs";
import { buildRolePermissionPatches } from "../src/lib/rolePermissionIsolation.mjs";

for(const role of ["Admin Live Chat","Virtual Rider","SKY CC","Senior","Supervisor","Quality Assurance"]){
  const defaults=defaultWorkspacePermissions(role);
  for(const key of Object.values(WORKSPACE_PAGE_PERMISSION)){
    assert.equal(defaults[key],true,"existing workspace access preserved");
    assert.equal(effectiveWorkspacePermission(role,key,{[key]:false}),false);
    assert.equal(effectiveWorkspacePermission(role,key,{[key]:true}),true);
  }
  const qa=role==="Quality Assurance",manager=["Senior","Supervisor","Quality Assurance"].includes(role);
  assert.equal(defaults.downloadCaseAudio,qa);
  assert.equal(effectiveWorkspacePermission(role,"downloadCaseAudio",{downloadCaseAudio:true}),qa,"non-QA cannot grant audio");
  assert.equal(effectiveWorkspacePermission(role,"downloadCaseAudio",{downloadCaseAudio:false}),false);
  assert.equal(defaults.manageSchedule,manager);
  assert.equal(effectiveWorkspacePermission(role,"manageSchedule",{manageSchedule:true}),manager);
  assert.equal(effectiveWorkspacePermission(role,"manageSchedule",{manageSchedule:false}),false);
}
assert.equal(workspacePermissionEligible("QA","downloadCaseAudio"),true);
assert.equal(defaultWorkspacePermissions("Team Lead").manageSchedule,true,"existing manager scope remains");
const roles=["Quality Assurance","Senior"];
const defaults=r=>defaultWorkspacePermissions(r);
const saved=Object.fromEntries(roles.map(r=>[r,defaults(r)]));
const next={...saved,"Quality Assurance":{...saved["Quality Assurance"],downloadCaseAudio:false}};
const patch=buildRolePermissionPatches(roles,next,saved,WORKSPACE_PERMISSION_KEYS,defaults,v=>v);
assert.deepEqual(patch.map(({roleName,permissions})=>({roleName,permissions})),[{roleName:"Quality Assurance",permissions:{downloadCaseAudio:false}}],"new permissions only save changed keys and roles");

const app=readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
const ui=readFileSync(new URL("../src/UserRoleAdminMockup.tsx",import.meta.url),"utf8");
const dash=readFileSync(new URL("../src/DashboardMockup.tsx",import.meta.url),"utf8");
const schedule=readFileSync(new URL("../src/ScheduleMockup.tsx",import.meta.url),"utf8");
const appeal=readFileSync(new URL("../src/AppealRequestsMockup.tsx",import.meta.url),"utf8");
for(const key of WORKSPACE_PERMISSION_KEYS){
  assert.ok(ui.includes('key: "'+key+'"'),"permission switch present: "+key);
  assert.ok(ui.includes(key+': "'),"Thai description exists: "+key);
}
assert.match(app,/if \(WORKSPACE_PERMISSION_KEYS\.includes\(key\)\) return withIndividual\(effectiveWorkspacePermission/);
assert.match(app,/const workspacePermission = WORKSPACE_PAGE_PERMISSION/);
assert.match(app,/retainedWorkspaceAppTabs\.filter\(tab => !getTabBlockedReason\(tab\)\)/);
assert.match(app,/getTabBlockedReason\(activeTab\) \?/);
assert.match(app,/reportGeneratorContent=\{reportCenterAllowed \?/);
assert.match(app,/canDownloadCaseAudio=\{downloadCaseAudioAllowed\}/);
assert.equal((dash.match(/canDownloadCaseAudio \? <QaAudioDownload/g)||[]).length,2);
assert.match(app,/canManagePermission=\{manageScheduleAllowed\}/);
assert.match(schedule,/canManageSchedule\(currentUser\.role\) && canManagePermission/);
assert.match(schedule,/if \(!canManage \|\| !selectedCandidates\.length\) return/);
assert.match(schedule,/if \(!canManage \|\| !month \|\| !editEntry\) return/);
assert.match(app,/allowRawdataExport=\{appealRawdataExportAllowed\}/);
assert.match(appeal,/allowReview && allowRawdataExport && <button/);
assert.match(ui,/workspacePermissionEligible\(roleName, key\)/);
assert.match(ui,/PERMISSION_THAI_HELP\[key\]/);
assert.match(ui,/data-permission-matrix-v6="true"/);
assert.match(ui,/sortedRoles\.map\(role => <th/);
assert.match(ui,/disabled=\{!editingPermissions \|\| busyPermissions\}/);
assert.match(ui,/onCancelPermissions\(\)/);
assert.match(ui,/role="combobox"/);
assert.match(ui,/saveIndividualPermissions\(actor, selectedUser\.username, userSnapshot, userDraft\)/);
assert.match(ui,/Inherit Role/);
assert.match(app,/effectiveIndividualPermission\(user, permissions\[INDIVIDUAL_PERMISSION_CONTEXT\]/);
assert.match(app,/if \(individual\.error\)/);
assert.doesNotMatch(ui,/key: "useTeamChat"/,"disabled Chat/Calls must not have an editable permission switch");
assert.match(app,/const CHAT_FEATURE_ENABLED = import\.meta\.env\.VITE_QA_TEAM_CHAT_ENABLED === "1";/);
assert.match(app,/currentUser && CHAT_FEATURE_ENABLED && hasRolePermission\(currentUser, rolePermissions, "useTeamChat"\)/);
console.log("PASS Role permissions: defaults, scope locks, isolated save, page/route/cache gates, schedule handlers, audio and Appeal export controls");
