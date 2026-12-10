// One-time owner-requested QA Dashboard session reset. Does not alter data,
// passwords, Sparks identity, saved Drafts or the two-hour inactivity policy.
export const QA_SESSION_RESET_BEFORE_MS = Date.parse("2026-12-10T04:34:33.000Z");
export function qaSessionPredatesReset(createdAt) {
  const time = Date.parse(String(createdAt || ""));
  return !Number.isFinite(time) || time <= QA_SESSION_RESET_BEFORE_MS;
}
