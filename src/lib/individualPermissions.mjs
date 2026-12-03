import { normalizePermissionRole, workspacePermissionEligible, isQaAudioRole } from "./workspaceRolePermissions.mjs";

// Individual overrides are deliberately limited to actual feature gates.
// Role membership, data-scope selectors, mandatory case workflows and owner
// administration are not delegable through this map.
export const INDIVIDUAL_PERMISSION_KEYS = Object.freeze([
  "viewSummary","viewRubric","createEvaluation","takePreTest",
  "managePreTest","viewPreTestResults","resetPreTestRetake","exportPreTestResults",
  "viewTrainingCheckIn","viewTrainingAttendance","checkInTrainingSelf",
  "manageTrainingSessions","manageTrainingRoster","manualUpdateTrainingAttendance",
  "exportTrainingAttendance","viewReportCenter","viewQaSlides","exportPdf",
  "viewSchedule","manageSchedule","viewQaSparks","downloadCaseAudio",
  "reviewAppeals","appealOverride","exportAppealRawdata","manageQaAccessCheck"
]);
const qaOnly = new Set(["managePreTest","viewPreTestResults","reviewAppeals","exportAppealRawdata","manageQaAccessCheck"]);
const qaSupervisor = new Set(["resetPreTestRetake","exportPreTestResults","manageTrainingSessions","manageTrainingRoster","manualUpdateTrainingAttendance","exportTrainingAttendance","appealOverride"]);
export function canOverrideIndividualPermission(role,key) {
  if(!INDIVIDUAL_PERMISSION_KEYS.includes(key))return false;
  if(!workspacePermissionEligible(role,key))return false;
  if(qaOnly.has(key))return isQaAudioRole(role);
  if(qaSupervisor.has(key))return isQaAudioRole(role)||normalizePermissionRole(role)==="supervisor";
  return true;
}
export const normalizePermissionUsername = username => String(username||"").trim().toLowerCase();
export function validateIndividualPermissionValues(role,values) {
  if(!values||typeof values!=="object"||Array.isArray(values))throw new Error("INVALID_PERMISSIONS");
  const entries=Object.entries(values);
  if(entries.length>INDIVIDUAL_PERMISSION_KEYS.length)throw new Error("INVALID_PERMISSIONS");
  for(const [key,value] of entries)if(typeof value!=="boolean"||!canOverrideIndividualPermission(role,key))throw new Error("LOCKED_OR_INVALID_PERMISSION");
  return Object.fromEntries(entries.sort(([a],[b])=>a.localeCompare(b)));
}
export function individualPermissionValuesForUser(user,snapshot) {
  if(!user||!snapshot||normalizePermissionUsername(user.username)!==normalizePermissionUsername(snapshot.username)||!individualPermissionRoleMatches(user.role,snapshot.role))return {};
  const values=snapshot.permissions;
  if(!values||typeof values!=="object"||Array.isArray(values))return {};
  return Object.fromEntries(Object.entries(values).filter(([key,value])=>typeof value==="boolean"&&canOverrideIndividualPermission(user.role,key)));
}
export function effectiveIndividualPermission(user,snapshot,key,roleValue) {
  const value=individualPermissionValuesForUser(user,snapshot)[key];
  return typeof value==="boolean"?value:Boolean(roleValue);
}
function canonicalIndividualRole(value) {
  const role = normalizePermissionRole(value);
  return role === "qa" ? "quality assurance" : role === "agent" ? "admin live chat" : role;
}
export function individualPermissionRoleMatches(currentRole,storedRole) {
  return Boolean(currentRole&&storedRole&&canonicalIndividualRole(currentRole)===canonicalIndividualRole(storedRole));
}
