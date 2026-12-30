import { finalMonthCloseout } from "./lib/december2026Closeout.mjs";
import { coachingStatusText } from "./workflowStatusLabels";
import { getStoredEvaluationMonthKey, type StoredEvaluation } from './evaluationStore';
import { canonicalAgentIdentityKey } from './lib/agentIdentity';
import type { StoredCoachingRecord, CoachingRecordStatus } from './coachingStore';

export type CoachingAccount = { username: string; displayName: string; agentName: string; role: string; teamName?: string; teamLead?: string; status?: string; qaEvaluationTarget?: boolean };
export type CoachingAction = { id: string; topic: string; issue: string; plan: string; owner: string; dueDate: string; expectedResult: string; followUpNote: string; status: 'Not Started' | 'In Progress' | 'Completed' | 'Not Achieved' };
export type CoachingAttachment = { name: string; url: string; path: string; uploadedBy: string; uploadedAt: string };
export type CoachingAppointment = { date: string; startTime: string; duration: number; method: string; url: string; other: string; participants: string[]; agenda: string[]; note: string };
export type CoachingResult = { date: string; startTime: string; endTime: string; topics: string[]; note: string; finalNote: string; noPlanReason: string };
export type CoachingForm = { summary: string; topics: string[]; coachId: string; appointment: CoachingAppointment; result: CoachingResult; actions: CoachingAction[]; review: string; attachments: CoachingAttachment[] };
export const COACHING_STATUSES: CoachingRecordStatus[] = ['Draft', 'Waiting Appointment', 'Appointment Scheduled', 'Waiting Senior', 'Coaching In Progress', 'Action Plan Submitted', 'QA Reviewed', 'Follow-up Next Month', 'Closed', 'No Coaching Required'];
const preparation: CoachingRecordStatus[] = ['Draft', 'Waiting Appointment', 'Appointment Scheduled'];
const seniorEditing: CoachingRecordStatus[] = ['Waiting Senior', 'Coaching In Progress', 'QA Reviewed'];
export const sameIdentity = (a: unknown, b: unknown) => Boolean(canonicalAgentIdentityKey(a) && canonicalAgentIdentityKey(a) === canonicalAgentIdentityKey(b));
export const belongsToAgent = (account: CoachingAccount, id: unknown, name: unknown) => String(id || '').trim() ? String(id).trim().toLowerCase() === account.username.trim().toLowerCase() : [account.agentName, account.displayName, account.username].some(value => sameIdentity(value, name));
export function seniorFor(accounts: CoachingAccount[], agent: CoachingAccount) {
  const matches = accounts.filter(a => a.role === 'Senior' && a.status !== 'Suspended' && [a.username, a.displayName, a.agentName].some(value => sameIdentity(value, agent.teamLead)));
  return matches.length === 1 ? matches[0] : null;
}
export function isAssignedCoach(record: StoredCoachingRecord | null | undefined, actor: CoachingAccount | null | undefined) {
  if (!record || !actor) return false;
  const coachId = String(record.coachId || record.seniorId || '').trim().toLowerCase();
  if (coachId) return coachId === actor.username.trim().toLowerCase();
  const coachName = record.coachName || record.coachedBy || record.seniorName || '';
  return [actor.username, actor.displayName, actor.agentName].some(value => sameIdentity(value, coachName));
}

export function isCoachingParticipant(record: StoredCoachingRecord | null | undefined, actor: CoachingAccount | null | undefined) {
  if (!record || !actor) return false;
  if (belongsToAgent(actor, record.agentId, record.agent)) return true;
  if (isAssignedCoach(record, actor)) return true;
  return (record.appointment?.participants || []).some(name =>
    [actor.username, actor.displayName, actor.agentName].some(value => sameIdentity(value, name))
  );
}

export function coachingSaveRole(record: StoredCoachingRecord | null | undefined, actor: CoachingAccount, status?: CoachingRecordStatus) {
  if (isAssignedCoach(record, actor) && (status ? ['Coaching In Progress', 'Action Plan Submitted'].includes(status) : seniorEditing.includes(record!.status))) return 'Assigned Coach';
  return actor.role;
}

export function coachingTaskFor(record: StoredCoachingRecord | null | undefined, actor: CoachingAccount, rows: StoredEvaluation[] = []) {
  if (record && record.monthKey < COACHING_WORKFLOW_START) return false;
  if (isAssignedCoach(record, actor) && seniorEditing.includes(record!.status)) return true;
  if (actor.role !== 'Quality Assurance') return false;
  if (record?.qaOwnerId && record.qaOwnerId.trim().toLowerCase() !== actor.username.trim().toLowerCase()) return false;
  if (!record?.qaOwnerId) {
    const evaluators = [...new Set(rows.map(row => row.evaluatorName).filter(Boolean))];
    if (evaluators.length && !evaluators.some(name => [actor.username, actor.displayName, actor.agentName].some(value => sameIdentity(value, name)))) return false;
  }
  return !record || preparation.includes(record.status) || ['Action Plan Submitted', 'Follow-up Next Month'].includes(record.status) ||
    (isCoachingAccepted(record.status) && !record.qaReviewComment?.trim());
}

export function recordVisibleToUser(record: StoredCoachingRecord | null | undefined, actor: CoachingAccount | null | undefined) {
  if (!record || !actor || actor.status === 'Suspended') return false;
  return actor.role === 'Quality Assurance' || isCoachingParticipant(record, actor);
}

// App supplies the existing all-agent Coaching read permission explicitly.
function isSkyCoachingObserver(actor: CoachingAccount | null | undefined, allowSkyRead: boolean) {
  return allowSkyRead && actor?.role === 'SKY CC' && actor.status !== 'Suspended';
}
export function visibleCoachingAgents(accounts: CoachingAccount[], currentUser?: CoachingAccount | null, records: StoredCoachingRecord[] = [], allowSkyRead = false) {
  if (!currentUser) return [];
  const actor = accounts.find(a => a.username.toLowerCase() === currentUser.username.toLowerCase() && a.status !== 'Suspended');
  if (!actor || actor.role !== currentUser.role) return [];
  const targets = accounts.filter(a => a.status !== 'Suspended' && (a.qaEvaluationTarget ?? ['Admin Live Chat', 'Virtual Rider'].includes(a.role)));
  if (actor.role === 'Quality Assurance' || isSkyCoachingObserver(actor, allowSkyRead)) return targets;
  return targets.filter(target =>
    records.some(record =>
      belongsToAgent(target, record.agentId, record.agent) && recordVisibleToUser(record, actor)
    )
  );
}
export const monthlyCoachingId = (username: string, month: string) => `coaching-${encodeURIComponent(username.trim().toLowerCase())}-${month}`;
export const COACHING_WORKFLOW_START = '2026-09';
export const isCoachingAccepted = (status?: string) => ['Follow-up Next Month', 'Closed', 'Coached', 'Completed'].includes(status || '');
export function coachingDeadline(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return '';
  const closeout = finalMonthCloseout(month);
  if (closeout) return closeout.dueAt.toISOString();
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year, monthNumber, 15, 16, 59, 59, 999)).toISOString();
}
export function coachingResultError(record: Pick<StoredCoachingRecord, 'actualCoaching' | 'actions' | 'recommendedTopics'>) {
  const result = record.actualCoaching;
  if (!result?.date || !/^\d{4}-\d{2}-\d{2}$/.test(result.date) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(result.startTime || '') ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(result.endTime || '') ||
      result.endTime <= result.startTime || !result.finalNote?.trim() ||
      !Number.isFinite(Date.parse(`${result.date}T${result.endTime}:00+07:00`))) {
    return 'กรุณาระบุวันที่ เวลาเริ่ม–สิ้นสุด และ Final Coaching Note ให้ครบ';
  }
  const topics = record.recommendedTopics || [];
  const actions = record.actions || [];
  if (actions.some(a => !topics.includes(a.topic) || !a.plan?.trim() || !a.owner?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(a.dueDate || ''))) return 'กรุณากรอกหัวข้อ แผน ผู้รับผิดชอบ และกำหนดส่งให้ครบ';
  if (topics.some(topic => !actions.some(a => a.topic === topic)) && !result.noPlanReason?.trim()) return 'กรุณากรอก Action Plan ทุกหัวข้อ หรือระบุเหตุผลที่ไม่ต้องทำแผน';
  if (!result.topics?.length && !result.noPlanReason?.trim()) return 'กรุณาเลือกหัวข้อที่คุยจริง';
  return '';
}
export const HISTORICAL_COACHING_MONTHS = Array.from({ length: 8 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
export const isHistoricalCoachingMonth = (month: string) => HISTORICAL_COACHING_MONTHS.includes(month);
export const coachingDisplayStatus = (month: string, status?: string) => isHistoricalCoachingMonth(month) ? 'Coaching แล้ว' : status;
export const currentCoachingMonth = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', calendar: 'gregory', year: 'numeric', month: '2-digit' }).formatToParts(date);
  return `${parts.find(p => p.type === 'year')!.value}-${parts.find(p => p.type === 'month')!.value}`;
};
export const coachingMonthLabel = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? `${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))}` : month;
export function initialCoachingMonth(view: { periodVersion?: number; month?: string } | null, current = currentCoachingMonth()) {
  return view?.periodVersion === 2 && /^\d{4}-(0[1-9]|1[0-2])$/.test(view.month || '') ? view.month! : current;
}
export function blankCoachingForm(): CoachingForm {
  return { summary: '', topics: [], coachId: '', appointment: { date: '', startTime: '', duration: 60, method: 'Face to Face', url: '', other: '', participants: [], agenda: [''], note: '' }, result: { date: '', startTime: '', endTime: '', topics: [], note: '', finalNote: '', noPlanReason: '' }, actions: [], review: '', attachments: [] };
}
export function formFromRecord(record?: StoredCoachingRecord | null): CoachingForm {
  const empty = blankCoachingForm();
  if (!record) return empty;
  return { summary: manualCoachingSummary(record), topics: record.recommendedTopics || [], coachId: String(record.coachId || ''), appointment: { ...empty.appointment, ...record.appointment }, result: { ...empty.result, ...record.actualCoaching }, actions: record.actions || [], review: record.qaReviewComment || '', attachments: record.attachments || [] };
}
export function allowedCoachingStatuses(role: string, record?: StoredCoachingRecord | null): CoachingRecordStatus[] {
  if (record && record.monthKey < COACHING_WORKFLOW_START) return [];
  if (role === 'Senior' || role === 'Assigned Coach') {
    return record && seniorEditing.includes(record.status) ? ['Coaching In Progress', 'Action Plan Submitted'] : [];
  }
  if (role !== 'Quality Assurance') return [];
  if (!record || preparation.includes(record.status)) return [...preparation, 'Waiting Senior', 'No Coaching Required'];
  if (record.status === 'Action Plan Submitted') return ['Action Plan Submitted', 'Follow-up Next Month', 'QA Reviewed'];
  if (record.status === 'Waiting Senior' || record.status === 'Coaching In Progress' || record.status === 'QA Reviewed') return [record.status];
  if (record.status === 'Follow-up Next Month') return ['Follow-up Next Month', 'Closed'];
  if (record.status === 'Closed') return ['Closed'];
  if (['Coached', 'Completed'].includes(record.status)) return [record.status, 'Closed'];
  return [];
}
export function restoreCoachingForm(record: StoredCoachingRecord | undefined, draft: CoachingForm | null, role: string) {
  const saved = formFromRecord(record);
  if (!draft) return saved;
  const allowed = allowedCoachingStatuses(role, record);
  if (role === 'Quality Assurance') return {
    ...saved,
    ...(allowed.includes('Draft') || (record && allowed.includes(record.status))
      ? { summary: draft.summary ?? saved.summary, topics: draft.topics || saved.topics, coachId: draft.coachId ?? saved.coachId, appointment: { ...saved.appointment, ...draft.appointment }, attachments: draft.attachments || saved.attachments }
      : {}),
    ...(allowed.includes('QA Reviewed') || allowed.includes('Closed') ? { review: draft.review ?? saved.review } : {})
  };
  return allowed.includes('Coaching In Progress') ? { ...saved, result: { ...saved.result, ...draft.result }, actions: draft.actions || saved.actions, attachments: draft.attachments || saved.attachments } : saved;
}
export function mergeMonthlyCoachingSave(previous: StoredCoachingRecord | null, next: StoredCoachingRecord, role: string): StoredCoachingRecord {
  if (!previous) return next;
  const merged = {
    ...previous,
    agentId: previous.agentId || next.agentId,
    seniorId: next.seniorId || previous.seniorId,
    seniorName: next.seniorName || previous.seniorName,
    coachId: next.coachId || previous.coachId,
    coachName: next.coachName || previous.coachName,
    coachedBy: next.coachedBy || previous.coachedBy,
    teamId: previous.teamId || previous.team || next.teamId,
    status: next.status,
    updatedAt: next.updatedAt
  };
  if (role === 'Senior' || role === 'Assigned Coach') return { ...merged,
    seniorId: previous.seniorId, seniorName: previous.seniorName, coachId: previous.coachId, coachName: previous.coachName, coachedBy: previous.coachedBy,
    actualCoaching: next.actualCoaching, actions: next.actions, coachingDate: next.actualCoaching?.date || previous.coachingDate, attachments: next.attachments };
  if (preparation.includes(previous.status) || (role === 'Quality Assurance' && next.status === previous.status)) {
    return { ...merged, qaSummary: next.qaSummary, recommendedTopics: next.recommendedTopics, appointment: next.appointment, attachments: next.attachments, evaluatedCases: next.evaluatedCases, averageScore: next.averageScore, grade: next.grade, criticalErrors: next.criticalErrors, caseReferences: next.caseReferences, topicSnapshot: next.topicSnapshot, qaReviewComment: next.qaReviewComment };
  }
  return { ...merged, qaReviewComment: next.qaReviewComment };
}
export function coachingSaveError(role: string, previous: StoredCoachingRecord | null, next: StoredCoachingRecord) {
  if (next.monthKey < COACHING_WORKFLOW_START) return 'ระบบ Coaching ใหม่เริ่มกันยายน 2026 เดือนก่อนหน้าเป็นประวัติอ่านอย่างเดียว';
  if (!allowedCoachingStatuses(role, previous).includes(next.status)) return 'สถานะเปลี่ยนแล้ว หรือบัญชีนี้ไม่มีสิทธิ์ทำรายการ กรุณาโหลดข้อมูลล่าสุด';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(next.monthKey)) return 'กรุณาเลือกเดือนและปี';
  if (next.status === 'Waiting Senior' && (!next.qaSummary?.trim() || !next.recommendedTopics?.length || !next.coachId)) return 'กรุณาระบุ QA Summary หัวข้อ Coaching และผู้ Coaching ก่อนส่ง';
  if (['Appointment Scheduled', 'Waiting Senior'].includes(next.status)) {
    const meeting = next.appointment;
    if (!meeting?.date || !meeting.startTime || !Number.isFinite(meeting.duration) || meeting.duration <= 0 || meeting.duration > 1440) return 'กรุณาระบุวัน เวลา และระยะเวลานัดหมายให้ครบ';
    if (meeting.method === 'MS Teams') { try { if (new URL(meeting.url).protocol !== 'https:') return 'กรุณาระบุลิงก์ประชุมแบบ https'; } catch { return 'กรุณาระบุลิงก์ประชุม MS Teams'; } }
    if (meeting.method === 'Other' && !meeting.other.trim()) return 'กรุณาระบุรายละเอียดช่องทางนัดหมาย';
  }
  if (next.status === 'QA Reviewed' && !next.qaReviewComment?.trim()) return 'กรุณาระบุเหตุผลที่ส่งคืนผู้ Coaching';
  if (next.status === 'Action Plan Submitted' || isCoachingAccepted(next.status)) {
    if (!next.qaSummary?.trim() || !next.recommendedTopics?.length) return 'กรุณาบันทึก QA สรุปและแนะนำหัวข้อการ Coaching ให้ครบ';
    const resultError = coachingResultError(next); if (resultError) return resultError;
    if (isCoachingAccepted(next.status) && !next.qaReviewComment?.trim()) return 'กรุณาระบุข้อสรุป QA Review ก่อนรับแผนหรือปิดเคส';
  }
  return '';
}
export function coachingEndTime(start: string, duration: number) {
  if (!start || !Number.isFinite(duration)) return '';
  const [h, m] = start.split(':').map(Number); const total = h * 60 + m + duration;
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}${total >= 1440 ? ' (+1 วัน)' : ''}`;
}
export function followUpLabel(current: { percentage: number; deductedCases: number }, previous?: { percentage: number }, hadPlan?: boolean) {
  if (!hadPlan) return current.deductedCases ? 'New Issue' : '';
  if (previous && current.percentage > previous.percentage + 0.5) return 'Improved';
  if (current.deductedCases) return 'Still Needs Improvement';
  return 'No Change';
}

export function coachingEvaluationScope(accounts: CoachingAccount[], user: CoachingAccount | null | undefined, evaluations: StoredEvaluation[], current = currentCoachingMonth(), records: StoredCoachingRecord[] = [], allowSkyRead = false) {
  const allowed = visibleCoachingAgents(accounts, user, records, allowSkyRead);
  const rowsByAgent = new Map<string, StoredEvaluation[]>();
  const months = new Set<string>();
  for (const row of evaluations) {
    const month = getStoredEvaluationMonthKey(row);
    if (row.isTestCase || row.evaluationType === 'no_case_month' || !Number.isFinite(row.finalScore) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > current) continue;
    const matches = allowed.filter(a => belongsToAgent(a, row.targetUsername, row.agentName));
    if (matches.length !== 1) continue;
    const target = matches[0];
    if (user?.role !== 'Quality Assurance' && !isSkyCoachingObserver(user, allowSkyRead)) {
      const visibleRecord = records.some(record =>
        record.monthKey === month &&
        belongsToAgent(target, record.agentId, record.agent) &&
        recordVisibleToUser(record, user)
      );
      if (!visibleRecord) continue;
    }
    const id = target.username;
    rowsByAgent.set(id, [...(rowsByAgent.get(id) || []), row]);
    months.add(month);
  }
  return { agents: allowed.filter(a => rowsByAgent.has(a.username)), rowsByAgent, months: [...months].sort() };
}
export function resolveCoachingMonth(requested: string, months: string[], current = currentCoachingMonth()) {
  return months.includes(requested) ? requested : months.includes(current) ? current : months[months.length - 1] || '';
}
export function manualCoachingSummary(record?: StoredCoachingRecord | null) {
  return typeof record?.qaSummary === 'string' ? record.qaSummary : record?.generalFeedback || '';
}
export function coachingStatusLabel(status?: string) { return coachingStatusText(status); }

export function monthlyCoachingPdfFileName(month: string, username: string) {
  return `Coaching_${month}_${username.replace(/[^a-zA-Z0-9ก-๙._-]+/g, '_')}.pdf`;
}
