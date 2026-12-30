// Final employment-month closeout. Bangkok time, December 2026 only.
// Scheduling changes do not grant signatures, waivers, approvals or payment.
export const FINAL_QA_MONTH = "2026-12";
export const FINAL_APPEAL_CLOSE = "2026-12-29T23:59:59.999+07:00";
export const FINAL_SIGNATURE_OPEN = "2026-12-30T00:00:00+07:00";
export const FINAL_SIGNATURE_DUE = "2026-12-31T23:59:59.999+07:00";
export function finalMonthCloseout(month) {
  return month === FINAL_QA_MONTH ? {
    appealCloseAt: new Date(FINAL_APPEAL_CLOSE),
    openAt: new Date(FINAL_SIGNATURE_OPEN),
    dueAt: new Date(FINAL_SIGNATURE_DUE),
  } : null;
}
