export type IndividualPermissionSnapshot = {
  username: string;
  role: string;
  permissions: Record<string, boolean>;
  revision: string | null;
  profileAvailable: boolean;
  status: string;
  staleRole?: boolean;
};
type Actor = { username: string; sessionId?: string };
async function requestIndividualPermission(actor: Actor, action: string, payload: Record<string, unknown>): Promise<IndividualPermissionSnapshot> {
  if (!actor?.username || !actor.sessionId) throw new Error("กรุณาเข้าสู่ระบบใหม่ก่อนจัดการสิทธิ์");
  const response = await fetch("/api/cloud-status", {
    method: "POST", headers: { "Content-Type": "application/json", "x-qa-quick-access": "1" },
    credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ action, actorUsername: actor.username, sessionId: actor.sessionId, ...payload }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 429 || (response.status === 503 && result.code === "FIRESTORE_HTTP_429")) {
      throw Object.assign(new Error("Firebase Firestore จำกัดการใช้งานชั่วคราว"), { code: "resource-exhausted", status: 429 });
    }
    if (response.status === 409) throw new Error("ข้อมูลสิทธิ์หรือ Role เปลี่ยนแล้ว กรุณายกเลิกและโหลดข้อมูลใหม่");
    if (response.status === 401) throw new Error("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
    if (response.status === 403) throw new Error("บัญชีนี้ไม่มีสิทธิ์จัดการรายการดังกล่าว");
    if (response.status === 404) throw new Error("ไม่พบข้อมูลบัญชีในระบบกลาง");
    throw new Error("ตรวจสอบหรือบันทึกสิทธิ์กับระบบกลางไม่สำเร็จ");
  }
  if (!result.username || !result.role || typeof result.permissions !== "object" || !result.permissions || Array.isArray(result.permissions) || (result.revision !== null && typeof result.revision !== "string")) throw new Error("ข้อมูลสิทธิ์จากระบบกลางไม่สมบูรณ์");
  return result;
}
export const fetchIndividualPermissions = (actor: Actor, targetUsername?: string) =>
  requestIndividualPermission(actor, "qa-user-permissions-read", { targetUsername });
export const saveIndividualPermissions = (actor: Actor, targetUsername: string, snapshot: IndividualPermissionSnapshot, permissions: Record<string, boolean>) =>
  requestIndividualPermission(actor, "qa-user-permissions-save", { targetUsername, expectedRole: snapshot.role, expectedRevision: snapshot.revision, permissions });
