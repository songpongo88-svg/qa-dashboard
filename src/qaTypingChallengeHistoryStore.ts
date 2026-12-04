import { addDoc, collection, documentId, getCountFromServer, getDocsFromServer, limit, onSnapshot, orderBy, query, serverTimestamp, startAfter, where } from "firebase/firestore";
import { firebaseDb } from "./firebaseClient";
import { assertFirestoreReadAllowed, noteFirestoreReadError, noteFirestoreDisplayReadSuccess, recordFirestoreSnapshotDocs } from "./firestoreReadPolicy";
import { collectTypingHistoryPages, recordedTypingMistakeCount } from "./qaAccessTypingErrorModel.mjs";

const QA_TYPING_CHALLENGE_HISTORY_COLLECTION = "qa_typing_challenge_history";

export type QaTypingChallengeHistoryResult = "Pass" | "Fail" | "Timeout";

export type QaTypingChallengeHistoryRecord = {
  id: string;
  username: string;
  displayName: string;
  word: string;
  repeatCount: number;
  typedCount: number;
  correctCount: number;
  mistakeCount: number;
  allowedMistakes: number;
  timeLimitSeconds: number;
  timeUsedSeconds: number;
  result: QaTypingChallengeHistoryResult;
  completionMethod?: "typing" | "auto-pass";
  actualTypedCount?: number;
  completedAt: string;
  assignedAt: string;
  assignedBy: string;
};

type NewQaTypingChallengeHistoryRecord = Omit<QaTypingChallengeHistoryRecord, "id">;

function normalizeNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : fallback;
}

function normalizeHistoryRecord(id: string, row: any): QaTypingChallengeHistoryRecord {
  const repeatCount = normalizeNumber(row?.repeatCount, 0);
  const typedCount = normalizeNumber(row?.typedCount, 0);
  const correctCount = Math.min(typedCount, normalizeNumber(row?.correctCount, 0));
  const mistakeCount = Math.min(typedCount, normalizeNumber(row?.mistakeCount, Math.max(0, typedCount - correctCount)));
  const result: QaTypingChallengeHistoryResult =
    row?.result === "Pass" || row?.result === "Timeout" ? row.result : "Fail";

  return {
    id,
    username: String(row?.username || "").trim(),
    displayName: String(row?.displayName || "").trim(),
    word: String(row?.word || "").trim(),
    repeatCount,
    typedCount,
    correctCount,
    mistakeCount,
    allowedMistakes: normalizeNumber(row?.allowedMistakes, 0),
    timeLimitSeconds: normalizeNumber(row?.timeLimitSeconds, 60) || 60,
    timeUsedSeconds: normalizeNumber(row?.timeUsedSeconds, 0),
    result,
    completionMethod:row?.completionMethod==="auto-pass"?"auto-pass":"typing",
    actualTypedCount:row?.completionMethod==="auto-pass"?0:typedCount,
    completedAt: String(row?.completedAt || ""),
    assignedAt: String(row?.assignedAt || ""),
    assignedBy: String(row?.assignedBy || "").trim(),
  };
}

export async function saveQaTypingChallengeHistory(record: NewQaTypingChallengeHistoryRecord) {
  await addDoc(collection(firebaseDb, QA_TYPING_CHALLENGE_HISTORY_COLLECTION), {
    username: String(record.username || "").trim(),
    displayName: String(record.displayName || "").trim(),
    word: String(record.word || "").trim(),
    repeatCount: normalizeNumber(record.repeatCount, 0),
    typedCount: normalizeNumber(record.typedCount, 0),
    correctCount: normalizeNumber(record.correctCount, 0),
    mistakeCount: normalizeNumber(record.mistakeCount, 0),
    allowedMistakes: normalizeNumber(record.allowedMistakes, 0),
    timeLimitSeconds: normalizeNumber(record.timeLimitSeconds, 60) || 60,
    timeUsedSeconds: normalizeNumber(record.timeUsedSeconds, 0),
    result: record.result,
    completionMethod:record.completionMethod==="auto-pass"?"auto-pass":"typing",
    actualTypedCount:record.completionMethod==="auto-pass"?0:normalizeNumber(record.typedCount,0),
    completedAt: record.completedAt || new Date().toISOString(),
    assignedAt: record.assignedAt || "",
    assignedBy: String(record.assignedBy || "").trim(),
    createdAtServer: serverTimestamp(),
  });
}

export function subscribeQaTypingChallengeHistory(
  onChange: (records: QaTypingChallengeHistoryRecord[]) => void,
  onError?: (error: unknown) => void
) {
  const historyQuery = query(collection(firebaseDb, QA_TYPING_CHALLENGE_HISTORY_COLLECTION), limit(1500));

  return onSnapshot(
    historyQuery,
    (snapshot) => {
      const records = snapshot.docs
        .map((item) => normalizeHistoryRecord(item.id, item.data()))
        .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
      onChange(records);
    },
    (error) => onError?.(error)
  );
}

// Only called by the explicit report action. Existing live History remains capped.
// A manager may read the full collection; personal exports query their own username.
export async function fetchCompleteQaTypingChallengeHistory(scope: {canManage:boolean;username:string}): Promise<QaTypingChallengeHistoryRecord[]> {
  const username=String(scope.username||"").trim();
  if(!username) throw Error("ไม่พบข้อมูลบัญชีผู้ใช้งาน");
  const ref=collection(firebaseDb, QA_TYPING_CHALLENGE_HISTORY_COLLECTION);
  const base=scope.canManage ? query(ref) : query(ref,where("username","==",username));
  try {
    const records=await collectTypingHistoryPages(async (cursor: string|null, size:number)=>{
      assertFirestoreReadAllowed();
      const page=query(base,orderBy(documentId()),...(cursor?[startAfter(cursor)]:[]),limit(size));
      const snapshot=await getDocsFromServer(page);
      recordFirestoreSnapshotDocs("qa-access-report",snapshot.size);
      return snapshot.docs.map(item=>{
        const raw=item.data();
        const record=normalizeHistoryRecord(item.id,raw);
        const completedAt=raw.completedAt;
        return {...record, completedAt:typeof completedAt?.toDate==="function"?completedAt.toDate().toISOString():record.completedAt,
          mistakeCount:recordedTypingMistakeCount(raw)};
      });
    },async ()=>{
      assertFirestoreReadAllowed();
      return (await getCountFromServer(base)).data().count;
    });
    noteFirestoreDisplayReadSuccess();
    return records;
  } catch(error) {
    noteFirestoreReadError(error);
    throw error;
  }
}
