// Shared defaults and immutable scope limits for new, independently configurable permissions.
// Page permissions never widen existing data scopes or authorize protected backend operations.
export const WORKSPACE_PERMISSION_KEYS = [
  "viewReportCenter", "viewQaSlides", "viewSchedule", "manageSchedule", "viewQaSparks", "downloadCaseAudio"
];
export const WORKSPACE_PAGE_PERMISSION = {
  "report-center": "viewReportCenter", "presentation-builder": "viewQaSlides",
  "schedule": "viewSchedule", "qa-sparks": "viewQaSparks"
};
export const normalizePermissionRole = value => String(value || "").trim().toLowerCase().replace(/[-_]+/g," ").replace(/\s+/g," ");
export function isQaAudioRole(role) { return ["quality assurance","qa"].includes(normalizePermissionRole(role)); }
export function isScheduleManagerRole(role) {
  return /quality assurance|\bqa\b|supervisor|senior|team lead|department head/.test(normalizePermissionRole(role));
}
export function workspacePermissionEligible(role,key) {
  if(key==="downloadCaseAudio")return isQaAudioRole(role);
  if(key==="manageSchedule")return isScheduleManagerRole(role);
  return true;
}
export function defaultWorkspacePermissions(role) {
  return {
    viewReportCenter:true, viewQaSlides:true, viewSchedule:true,
    manageSchedule:isScheduleManagerRole(role), viewQaSparks:true, downloadCaseAudio:isQaAudioRole(role)
  };
}
export function effectiveWorkspacePermission(role,key,stored) {
  if(!workspacePermissionEligible(role,key))return false;
  if(typeof stored?.[key]==="boolean")return stored[key];
  return Boolean(defaultWorkspacePermissions(role)[key]);
}
