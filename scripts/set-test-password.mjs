import { initializeApp } from "firebase/app";
import { getFirestore, doc, setDoc, serverTimestamp } from "firebase/firestore";
import { assertQaAdminWriterSafe } from "./qa-admin-writer-guard.mjs";

assertQaAdminWriterSafe({script:"set-test-password"});

const firebaseConfig = {
  apiKey: "AIzaSyBn03smavKzc0l761okJQqCSyT0Wq022DQ",
  authDomain: "qa-dashboard-b0b5d.firebaseapp.com",
  projectId: "qa-dashboard-b0b5d",
  storageBucket: "qa-dashboard-b0b5d.firebasestorage.app",
  messagingSenderId: "441715183213",
  appId: "1:441715183213:web:4e00da66b84546ff03964"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const issuedAt = new Date();
const expiresAt = new Date(issuedAt);
expiresAt.setDate(expiresAt.getDate() + 15);

const targetUsername = String(process.env.QA_TEST_PASSWORD_USERNAME || "").trim();
const targetPassword = String(process.env.QA_TEST_PASSWORD_VALUE || "");
if (!targetUsername || targetPassword.length < 12) throw new Error("QA_TEST_PASSWORD_INPUT_REQUIRED");
await setDoc(doc(db, "qa_user_profiles", targetUsername), {
  password: targetPassword,
  passwordKind: "temporary",
  passwordIssuedAt: issuedAt.toISOString(),
  passwordExpiresAt: expiresAt.toISOString(),
  updatedAt: issuedAt.toISOString(),
  updatedAtServer: serverTimestamp()
}, { merge: true });

console.log("Done. Test password saved through the authorized target.");
