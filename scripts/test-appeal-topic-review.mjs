import { unlockedMonthlyResultFixture } from "./fixtures/unlocked-monthly-result.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import React, { act, useState } from "react";
import { JSDOM } from "jsdom";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

function loadDeclarations(file, names, bindings = {}) {
  const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map();
  for (const node of tree.statements) {
    if (ts.isFunctionDeclaration(node) && node.name) declarations.set(node.name.text, { node, text: node.getText().replace(/^export\s+/, "") });
    if (ts.isVariableStatement(node)) for (const declaration of node.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name)) declarations.set(declaration.name.text, { node: declaration, text: `const ${declaration.getText()};` });
    }
  }
  const selected = new Map();
  function include(name) {
    if (selected.has(name) || Object.hasOwn(bindings, name)) return;
    const declaration = declarations.get(name);
    if (!declaration) return;
    selected.set(name, declaration.text);
    function visit(node) {
      if (ts.isIdentifier(node) && declarations.has(node.text)) include(node.text);
      ts.forEachChild(node, visit);
    }
    visit(declaration.node);
  }
  names.forEach(include);
  names.forEach((name) => assert.ok(selected.has(name), `real ${name} exists`));
  const compiled = ts.transpileModule([...selected.entries()].sort(([a], [b]) => declarations.get(a).node.pos - declarations.get(b).node.pos).map(([, text]) => text).join("\n") + `\nreturn {${names.join(",")}};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, module: ts.ModuleKind.None },
  }).outputText;
  return Function(...Object.keys(bindings), compiled)(...Object.values(bindings));
}

const workflowLabels = loadDeclarations("../src/workflowStatusLabels.ts", ["appealStatusLabel", "workflowStatusTone", "WORKFLOW_STATUS"]);
const helper = loadDeclarations("../src/appealReview.ts", ["getAppealTopicDecision", "summarizeAppealDecisions", "appealScoreAfterReview", "prepareAppealReview", "appealIssueTagsBeforeReview", "appealTopicIssueTags", "appealIssueTagChanges", "appealIssueTagsChanged", "appealIssueTagValidation", "normalizeAppealIssueTags", "applyAppealIssueTagReviews"]);
const actionHistory = loadDeclarations("../src/appealActionHistory.ts", ["buildAppealActionHistory", "topicAppealActions", "topicAppealActionNumber"], helper);
const requestFunctions = loadDeclarations("../src/AppealRequestsMockup.tsx", ["buildAppealRequests", "exportAppealRows"], {
  ...actionHistory,
  ...helper, XLSX: { utils: { json_to_sheet: rows => rows, book_new: () => ({}), book_append_sheet: (_book, sheet) => { globalThis.__exportedAppeals = sheet; } }, writeFile() {} },
});
const topics = [
  { code: "1", label: "Process", score: 29, max: 35, comment: "Original process", wantsAppeal: true, appealReason: "Check process", evidenceImages: [{ id: "image_1", url: "/api/google-drive-download?inline=1&id=image_1", name: "proof.jpg", size: 100, width: 10, height: 10 }] },
  { code: "2", label: "Answer", score: 16, max: 20, comment: "Original answer", wantsAppeal: true, appealReason: "Check answer" },
  { code: "3", label: "Follow-up", score: 20, max: 25, comment: "Original follow-up", wantsAppeal: true, appealReason: "Check follow-up" },
  { code: "4", label: "Communication", score: 17, max: 20, comment: "Original communication", wantsAppeal: false, appealReason: "ไม่อุทธรณ์หัวข้อนี้" },
].map((topic, index) => ({ ...topic, issueTags: [["ตรวจขั้นตอน", "เกิน SLA"], ["คำตอบคลาดเคลื่อน"], ["ติดตามล่าช้า"], []][index] }));
const submission = { id: "submit-fixture", event_type: "appeal_request_submitted", case_id: "AA990070", target_agent: "Test Agent", created_at: "2026-10-07T02:00:00Z", details: {
  requestId: "fixture-1791338400000", topics, finalScore: 82, grade: "C", auditDate: "2026-10-06", submittedBy: "Test Agent", submittedByUsername: "test-agent",
} };
const pending = requestFunctions.buildAppealRequests([submission])[0];
assert.equal(pending.status, "Pending");
assert.equal(pending.topics.length, 3);
assert.ok(pending.topics.every(topic => topic.decision === undefined));
assert.throws(() => helper.prepareAppealReview(pending.topics, 82), /ครบทุกหัวข้อ/);
const choices = pending.topics.map((topic, index) => ({ ...topic, decision: index === 1 ? "Rejected" : "Approved", revisedScore: index === 1 ? 20 : topic.score + 2, revisedComment: `Revised ${topic.code}`, rejectReason: index === 1 ? "Keep answer assessment" : "", ...(index === 0 ? { revisedIssueTags: ["เกิน SLA"] } : index === 2 ? { revisedIssueTags: ["ติดตามไม่ครบ"], replacementIssueTag: "ติดตามไม่ครบ" } : {}) }));
const result = helper.prepareAppealReview(choices, 82);
assert.equal(result.decision, "Partially Approved");
assert.equal(result.finalScore, 86);
const tagBase = choices[0];
for (const [patch, pattern] of [
  [{ revisedIssueTags: tagBase.issueTags }, /นำ Tag.*อย่างน้อย/],
  [{ revisedIssueTags: [], revisedScore: 31 }, /Tag ทดแทน/],
  [{ revisedIssueTags: ["เกิน SLA"], revisedScore: 35 }, /นำ Tag ทั้งหมดออก/],
  [{ issueTags: undefined, revisedIssueTags: undefined }, /ตรวจ Tag ก่อนรอบนี้/],
]) assert.throws(() => helper.prepareAppealReview([{ ...tagBase, ...patch }], 82), pattern);
assert.equal(helper.prepareAppealReview([{ ...tagBase, revisedScore: 35, revisedIssueTags: [] }], 82).topics[0].revisedIssueTags.length, 0);
assert.equal(helper.appealIssueTagValidation({ ...tagBase, score: 31, revisedScore: 31, revisedIssueTags: tagBase.issueTags }), "");
assert.equal(helper.appealIssueTagValidation({ ...tagBase, decision: "Rejected", revisedIssueTags: [] }), "");
console.log("PASS required Tag removal, full-score clearance, residual deduction, missing snapshot and unchanged score guards");
assert.ok(!Object.hasOwn(result.topics[1], "revisedScore"));
assert.ok(!Object.hasOwn(result.topics[1], "revisedComment"));
assert.throws(() => helper.prepareAppealReview(choices.map(topic => ({ ...topic, rejectReason: "" })), 82), /Reject Reason.*2/);
assert.throws(() => helper.prepareAppealReview(choices.map(topic => ({ ...topic, revisedComment: "" })), 82), /Revised Comment.*1/);
assert.throws(() => helper.prepareAppealReview([{ ...choices[0], revisedScore: 36 }], 82), /0 ถึง 35/);
console.log("PASS independent choices require each appealed topic's decision, valid score and own reason; rejected stale scores never affect totals");
const reviewEvent = { id: "review-fixture", event_type: "appeal_request_reviewed", case_id: submission.case_id, created_at: "2026-10-07T02:10:00Z", details: { requestId: submission.details.requestId, decision: result.decision, topics: result.topics, reviewedBy: "Test Reviewer", reviewSummary: "Reviewed each topic" } };
const logs = JSON.parse(JSON.stringify([reviewEvent, submission]));
const reviewed = requestFunctions.buildAppealRequests(logs)[0];
assert.equal(reviewed.status, "Partially Approved");
assert.deepEqual(reviewed.topics.map(topic => topic.decision), ["Approved", "Rejected", "Approved"]);
assert.deepEqual(reviewed.topics[0].evidenceImages, topics[0].evidenceImages);
for (const decision of ["Approved", "Rejected"]) {
  const legacy = requestFunctions.buildAppealRequests([{ ...reviewEvent, details: { ...reviewEvent.details, decision, topics: choices.map(({ decision: _decision, ...topic }) => topic) } }, submission])[0];
  assert.equal(legacy.status, decision);
  assert.ok(legacy.topics.every(topic => topic.decision === decision));
}
const reset = { event_type: "appeal_request_reset", created_at: "2026-10-07T02:20:00Z", details: { requestId: submission.details.requestId } };
assert.equal(requestFunctions.buildAppealRequests([reset, ...logs])[0].status, "Reset");
requestFunctions.exportAppealRows([reviewed]);
assert.equal(globalThis.__exportedAppeals[0]["Final Score"], 86);
assert.equal(globalThis.__exportedAppeals[0].Grade, "B");
assert.equal(globalThis.__exportedAppeals[0]["2 Decision"], "Rejected");
assert.equal(globalThis.__exportedAppeals[0]["2 Revised Score"], "");
console.log("PASS saved mixed decisions, evidence, old all-approved/all-rejected reviews, Reset and per-topic row export remain consistent");

const policy = loadDeclarations("../src/lib/scoreIncentivePolicy.ts", ["scoreToGrade"]);
const richText = loadDeclarations("../src/richText.tsx", ["RichTextContent", "richTextToPlainText"], { React, ...React });
const rubric = {};
Function("exports", ts.transpileModule(fs.readFileSync(new URL("../src/lib/rubricVersions.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText)(rubric);
const tagComponents = loadDeclarations("../src/AppealIssueTags.tsx", ["AppealIssueTagHistory", "AppealIssueTagEditor"], { React, ...helper });
const actionTimeline = loadDeclarations("../src/AppealActionTimeline.tsx", ["AppealActionTimeline"], {
  React, ...workflowLabels, ...richText, ...actionHistory, ...tagComponents, AppealEvidenceGallery: () => null, appealEvidenceStartIndex: () => 0,
});
const dashboard = loadDeclarations("../src/DashboardMockup.tsx", ["buildApprovedAppealMergeMap", "buildAppealOutcomeMap", "applyAppealMapsToCaseItems", "CaseDetailTopicTable"], {
  ...workflowLabels, ...actionTimeline,
  ...helper, ...requestFunctions, ...policy, React, useState,
  ...richText,
  getCaseDetailTopicTitle: rubric.getCaseDetailTopicTitle,
  AppealEvidenceGallery: () => null,
  appealEvidenceStartIndex: () => 0,
  canonicalizeAgentName: value => String(value || ""),
});
const monthMap = new Map([[submission.case_id, "2026-10"]]);
const mergeMap = dashboard.buildApprovedAppealMergeMap(logs, monthMap);
const outcomeMap = dashboard.buildAppealOutcomeMap(logs, monthMap);
assert.equal(mergeMap.get(submission.case_id).finalScore, 86);
assert.deepEqual(mergeMap.get(submission.case_id).revisedTopics.map(topic => topic.code), ["1", "3"]);
assert.equal(outcomeMap.get(submission.case_id).reviewedTopics[1].decision, "Rejected");
assert.equal(outcomeMap.get(submission.case_id).reviewedTopics[1].comment, "Keep answer assessment");
const baseCase = { caseId: submission.case_id, agent: "Test Agent", monthKey: "2026-10", finalScore: 82, grade: "C", topics: topics.map(topic => ({ ...topic, pct: topic.score / topic.max * 100, issueTags: ["เกิน SLA"] })) };
const merged = dashboard.applyAppealMapsToCaseItems([baseCase], mergeMap, outcomeMap)[0];
assert.equal(merged.finalScore, 86);
assert.equal(merged.grade, "B");
assert.equal(merged.appealStatus, "Partially Approved");
assert.deepEqual(baseCase.topics.map(topic => topic.score), [29, 16, 20, 17]);
console.log("PASS real Dashboard event merge updates only approved topics and crosses KPI 85 using the existing grade policy");

const additionalRetained = { ...reviewEvent, id: "additional-reject", created_at: "2026-10-07T03:10:00Z", details: {
  ...reviewEvent.details, roundId: "additional-retained", reviewId: "additional-reject", decision: "Partially Approved",
  topics: result.topics.map(topic => topic.code === "1" ? { ...topic, originalScore: topic.score, score: 31, decision: "Rejected", revisedScore: undefined, revisedComment: "", retainedComment: "Revised 1", rejectReason: "No further adjustment" } : topic),
} };
const retainedLogs = [additionalRetained, ...logs];
const retainedMerge = dashboard.buildApprovedAppealMergeMap(retainedLogs, monthMap);
const retainedOutcome = dashboard.buildAppealOutcomeMap(retainedLogs, monthMap);
const retainedCase = dashboard.applyAppealMapsToCaseItems([baseCase], retainedMerge, retainedOutcome)[0];
assert.equal(retainedCase.finalScore, 86, "rejecting additional evidence preserves previously approved total");
assert.equal(retainedCase.revisedTopics.find(topic => topic.code === "1").score, 31);
assert.equal(retainedCase.revisedTopics.find(topic => topic.code === "1").comment, "Revised 1", "operating comment remains the previous approval");
assert.equal(retainedCase.appealReviewedTopics.find(topic => topic.code === "1").decision, "Rejected");
assert.equal(retainedCase.appealReviewedTopics.find(topic => topic.code === "1").comment, "No further adjustment", "new rejection reason stays separate");
const onlyRetained = { ...additionalRetained, details: { ...additionalRetained.details, decision: "Rejected", topics: [additionalRetained.details.topics[0]] } };
const onlySubmission = { ...submission, details: { ...submission.details, topics: [topics[0]] } };
const onlyRetainedMap = dashboard.buildApprovedAppealMergeMap([onlyRetained, onlySubmission], monthMap);
assert.equal(onlyRetainedMap.get(submission.case_id).finalScore, 84, "an all-rejected additional round still applies the retained score delta");
const onlyRetainedCase = dashboard.applyAppealMapsToCaseItems([baseCase], onlyRetainedMap, dashboard.buildAppealOutcomeMap([onlyRetained, onlySubmission], monthMap))[0];
assert.equal(onlyRetainedCase.finalScore, 84, "a Rejected latest status must not discard the retained Dashboard score");
assert.equal(onlyRetainedCase.revisedTopics[0].score, 31);
assert.equal(onlyRetainedCase.appealStatus, "Rejected");
console.log("PASS Dashboard, current Case Detail scores and comments preserve prior approvals after additional rejection, including an all-rejected round");

const summary = loadDeclarations("../src/SummaryMockup.tsx", ["buildApprovedAppealMergeMap"], { ...helper, ...requestFunctions });
const signature = loadDeclarations("../src/SignatureCenterMockup.tsx", ["buildSignatureApprovedAppealMap"], { ...helper, ...requestFunctions });
const coaching = loadDeclarations("../src/coachingCanonicalStore.ts", ["applyFirebaseAppeals"], {
  ...helper, ...requestFunctions, ...policy,
  fetchAppealEvents: async () => globalThis.__scoreConsumerLogs,
  getStoredEvaluationMonthKey: record => record.evaluationMonthKey,
});
const furtherApproved = { ...onlyRetained, details: { ...onlyRetained.details, decision: "Approved", topics: [{ ...onlyRetained.details.topics[0], decision: "Approved", revisedScore: 33, revisedComment: "Further approved" }] } };
for (const [scenario, consumerLogs, expectedScore, expectedTotal, expectedComment] of [
  ["mixed additional rejection", retainedLogs, 31, 86, "Revised 1"],
  ["all-rejected additional round", [onlyRetained, onlySubmission], 31, 84, "Revised 1"],
  ["additional approval", [furtherApproved, onlySubmission], 33, 86, "Further approved"],
]) {
  const summaryResult = summary.buildApprovedAppealMergeMap(consumerLogs, monthMap).get(submission.case_id);
  assert.equal(summaryResult.finalScore, expectedTotal, `${scenario}: Summary uses original evaluation as the total baseline`);
  assert.equal(summaryResult.revisedTopics.find(topic => topic.code === "1").score, expectedScore);
  assert.equal(summaryResult.revisedTopics.find(topic => topic.code === "1").comment, expectedComment);
  const signatureResult = signature.buildSignatureApprovedAppealMap(consumerLogs).get(submission.case_id);
  assert.equal(signatureResult.finalScore, expectedTotal, `${scenario}: signature document total`);
  assert.equal(signatureResult.topics.find(topic => topic.code === "1").score, expectedScore);
  globalThis.__scoreConsumerLogs = consumerLogs;
  const coached = (await coaching.applyFirebaseAppeals([{ ...baseCase, evaluationMonthKey: "2026-10" }], new Set()))[0];
  assert.equal(coached.finalScore, expectedTotal, `${scenario}: coaching score`);
  assert.equal(coached.topics.find(topic => topic.code === "1").comment, expectedComment);
  requestFunctions.exportAppealRows(requestFunctions.buildAppealRequests(consumerLogs));
  assert.equal(globalThis.__exportedAppeals[0]["Final Score"], expectedTotal);
  assert.equal(globalThis.__exportedAppeals[0].Grade, expectedTotal >= 85 ? "B" : "C");
}
console.log("PASS Summary, signature documents, Coaching and exported scores/grades preserve prior approvals on Reject and use cumulative original baselines on a new approval");

const tagReview = helper.prepareAppealReview(choices.map(topic => ({ ...topic, revisedScore: topic.score,
  revisedIssueTags: topic.code === "1" ? ["เกิน SLA"] : [], revisedComment: topic.comment,
})), 82);
assert.equal(tagReview.finalScore, 82, "removing Tags does not recalculate manual scores");
assert.ok(!Object.hasOwn(tagReview.topics[1], "revisedIssueTags"), "Reject discards stale Tag edits");
assert.throws(() => helper.prepareAppealReview([{ ...choices[0], revisedIssueTags: ["new-unapproved-tag"] }], 82), /Tag.*ก่อนรอบนี้/);
assert.equal(helper.appealTopicIssueTags({}), undefined, "legacy requests have an unknown snapshot");
assert.deepEqual(helper.appealTopicIssueTags({ issueTags: ["original"], decision: "Approved", revisedIssueTags: [] }), [], "an intentional empty selection never restores the original");
const tagEvent = { ...reviewEvent, details: { ...reviewEvent.details, topics: tagReview.topics } };
const tagLogs = [tagEvent, submission];
const tagRequest = requestFunctions.buildAppealRequests(tagLogs)[0];
const currentTagRecords = helper.applyAppealIssueTagReviews([baseCase], [tagRequest]);
assert.deepEqual(currentTagRecords[0].topics.slice(0, 3).map(topic => topic.issueTags), [["เกิน SLA"], ["คำตอบคลาดเคลื่อน"], []]);
assert.deepEqual(helper.applyAppealIssueTagReviews([baseCase], requestFunctions.buildAppealRequests([reset, ...tagLogs]))[0].topics, baseCase.topics, "Reset uses original stored Tags");
assert.deepEqual(topics[0].issueTags, ["ตรวจขั้นตอน", "เกิน SLA"], "the evaluation and submitted snapshots are immutable");
for (const consumer of [dashboard.buildApprovedAppealMergeMap, summary.buildApprovedAppealMergeMap]) {
  const row = consumer(tagLogs, monthMap).get(submission.case_id);
  assert.equal(row.finalScore, 82);
  assert.deepEqual(row.revisedTopics.find(topic => topic.code === "1").issueTags, ["เกิน SLA"]);
  assert.deepEqual(row.revisedTopics.find(topic => topic.code === "3").issueTags, []);
}
assert.deepEqual(signature.buildSignatureApprovedAppealMap(tagLogs).get(submission.case_id).topics.find(topic => topic.code === "3").issueTags, []);
globalThis.__scoreConsumerLogs = tagLogs;
assert.deepEqual((await coaching.applyFirebaseAppeals([{ ...baseCase, evaluationMonthKey: "2026-10" }], new Set()))[0].topics.find(topic => topic.code === "3").issueTags, []);
requestFunctions.exportAppealRows([tagRequest]);
assert.equal(globalThis.__exportedAppeals[0]["1 Original Issue Tags"], "ตรวจขั้นตอน | เกิน SLA");
assert.equal(globalThis.__exportedAppeals[0]["1 Current Issue Tags"], "เกิน SLA");
assert.equal(globalThis.__exportedAppeals[0]["1 Removed Issue Tags"], "ตรวจขั้นตอน");
const retainedTagTopic = { ...tagReview.topics[0], originalScore: topics[0].score, retainedIssueTags: ["เกิน SLA"], decision: "Rejected", revisedIssueTags: [], rejectReason: "No further change" };
const retainedTagEvent = { ...tagEvent, created_at: "2026-10-07T04:00:00Z", details: { ...tagEvent.details, decision: "Rejected", topics: [retainedTagTopic, tagReview.topics[1], { ...tagReview.topics[2], originalScore: topics[2].score, retainedIssueTags: [], decision: "Rejected", rejectReason: "Keep prior outcome" }] } };
const retainedTagLogs = [retainedTagEvent, ...tagLogs];
const retainedTagRequest = requestFunctions.buildAppealRequests(retainedTagLogs)[0];
assert.deepEqual(helper.applyAppealIssueTagReviews([baseCase], [retainedTagRequest])[0].topics.slice(0, 3).map(topic => topic.issueTags), [["เกิน SLA"], ["คำตอบคลาดเคลื่อน"], []], "additional rejection preserves previous removals");
assert.deepEqual(dashboard.buildApprovedAppealMergeMap(retainedTagLogs, monthMap).get(submission.case_id).revisedTopics.find(topic => topic.code === "3").issueTags, []);
assert.deepEqual(tagRequest.actionHistory[0].reviews[0].topics[0].issueTags, topics[0].issueTags);
assert.deepEqual(tagRequest.actionHistory[0].reviews[0].topics[2].revisedIssueTags, []);
console.log("PASS Tag-only approval, all-removed Tags, Reject, additional rejection, immutable history, Reset and every data consumer preserve effective Tags without changing scores");

const dom = new JSDOM("<div id='root'></div>", { url: "https://qa.test" });
const keys = ["window", "document", "HTMLElement", "HTMLInputElement", "Event", "MouseEvent", "HTMLTextAreaElement", "HTMLSelectElement", "CustomEvent"];
const originals = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
keys.forEach(key => { globalThis[key] = dom.window[key]; });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.alert = message => { globalThis.__appealAlert = message; };
window.confirm = () => true;
const { createRoot } = await import("react-dom/client");
const root = createRoot(document.getElementById("root"));
const temp = await mkdtemp(resolve(fileURLToPath(new URL("../", import.meta.url)), ".appeal-review-test-"));
try {
  await act(async () => root.render(React.createElement(dashboard.CaseDetailTopicTable, merged)));
  assert.ok(document.body.textContent.includes("Keep answer assessment"));
  assert.ok(document.body.textContent.includes("Reject Reason"));
  assert.ok(document.body.textContent.includes("Revised 1"));
  assert.ok(document.body.textContent.includes("Revised 3"));
  console.log("PASS Case Detail renders each topic's decision and correct approval/rejection comment");

  const reviewAt = (event_type, time, details) => ({ event_type, case_id: submission.case_id, target_agent: "Test Agent", created_at: `2026-10-07T${time}:00Z`, details: { requestId: submission.details.requestId, ...details } });
  const firstTopicApproved = { ...result.topics[0], revisedScore: 31 };
  const firstTopicRetained = { ...firstTopicApproved, score: 31, originalScore: 29, decision: "Rejected", revisedScore: undefined, revisedComment: undefined, retainedComment: firstTopicApproved.revisedComment, rejectReason: "KEEP_PREVIOUS_TOPIC_RESULT" };
  const newTopicApproved = { ...topics[1], decision: "Approved", revisedScore: 18, revisedComment: "NEW_TOPIC_APPROVED" };
  const actionSummaryLogs = [onlySubmission,
    reviewAt("appeal_request_reviewed", "02:10", { reviewId: "summary-first", decision: "Approved", topics: [firstTopicApproved], reviewSummary: "FIRST_TOPIC_FIRST_SUMMARY" }),
    reviewAt("appeal_additional_round_opened", "03:00", { roundId: "summary-repeat", topics: [topics[0]], openedAt: "2026-10-07T03:00:00Z", expiresAt: "2026-10-10T03:00:00Z" }),
    reviewAt("appeal_additional_evidence_submitted", "03:01", { roundId: "summary-repeat", topics: [topics[0]] }),
    reviewAt("appeal_request_reviewed", "03:02", { roundId: "summary-repeat", reviewId: "summary-reject", decision: "Rejected", topics: [firstTopicRetained], reviewSummary: "FIRST_TOPIC_REJECT_SUMMARY" }),
    reviewAt("appeal_additional_round_opened", "04:00", { roundId: "summary-new-topic", topics: [topics[1]], openedAt: "2026-10-07T04:00:00Z", expiresAt: "2026-10-10T04:00:00Z" }),
    reviewAt("appeal_additional_evidence_submitted", "04:01", { roundId: "summary-new-topic", topics: [topics[1]] }),
    reviewAt("appeal_request_reviewed", "04:02", { roundId: "summary-new-topic", reviewId: "summary-latest", decision: "Partially Approved", topics: [firstTopicRetained, newTopicApproved], reviewSummary: "SECOND_TOPIC_OWN_SUMMARY" }),
  ];
  const actionSummarySnapshot = JSON.stringify(actionSummaryLogs);
  const summaryCase = dashboard.applyAppealMapsToCaseItems([baseCase], dashboard.buildApprovedAppealMergeMap(actionSummaryLogs, monthMap), dashboard.buildAppealOutcomeMap(actionSummaryLogs, monthMap))[0];
  assert.equal(summaryCase.finalScore, 86);
  await act(async () => root.render(React.createElement(dashboard.CaseDetailTopicTable, summaryCase)));
  const topicDetails = [...document.querySelectorAll("details.group")];
  assert.ok(topicDetails.every(node => !node.textContent.includes("Review Summary") && !node.textContent.includes("_SUMMARY")), "saved summaries are hidden from every Topic/Action");
  assert.equal(JSON.stringify(actionSummaryLogs), actionSummarySnapshot);
  for (const status of ["Approved", "Rejected"]) {
    const legacy = { ...summaryCase, appealActionHistory: [], appealStatus: status, appealReviewSummary: "LEGACY_REVIEW_SUMMARY", appealReviewedTopics: summaryCase.appealReviewedTopics.map(topic => ({ ...topic, decision: status })) };
    await act(async () => root.render(React.createElement(dashboard.CaseDetailTopicTable, legacy)));
    const summaries = [...document.querySelectorAll('[data-appeal-review-summary="legacy-topic"]')];
    assert.equal(summaries.length, 0, `${status}: legacy summaries are also hidden`);
    assert.ok(summaries.every(node => node.closest("details.group") && node.textContent.includes("LEGACY_REVIEW_SUMMARY")));
  }
  console.log("PASS Case Detail hides Review Summary from current and legacy Topic/Actions while preserving stored history and scores");

  const olderSubmission={...submission,id:'older-submission',case_id:'AA990069',created_at:'2026-10-07T01:00:00Z',details:{...submission.details,requestId:'older-appeal',submittedAt:'2026-10-07T01:00:00Z'}};
  const newerSubmission={...submission,id:'newer-submission',case_id:'AA990071',created_at:'2026-10-07T03:00:00Z',details:{...submission.details,requestId:'newer-appeal',submittedAt:'2026-10-07T03:00:00Z'}};
  globalThis.__appealFixtureLogs = [newerSubmission,submission,olderSubmission];
  globalThis.__appealFixtureWrites = [];
  globalThis.__appealFixtureReads = [];
  const output = resolve(temp, "review.mjs");
  await build({ jsx: "automatic", entryPoints: ["src/AppealRequestsMockup.tsx"], outfile: output, bundle: true, platform: "node", format: "esm", packages: "external", logLevel: "silent", plugins: [unlockedMonthlyResultFixture(), { name: "fixture-storage-boundary", setup(builder) {
    builder.onResolve({ filter: /^\.\/appealStore$/ }, () => ({ path: "store", namespace: "fixture" }));
    builder.onResolve({ filter: /^\.\/userRoleStore$/ }, () => ({ path: "profiles", namespace: "fixture" }));
    builder.onLoad({ filter: /^profiles$/, namespace: "fixture" }, () => ({ loader: "js", contents: "export async function fetchStoredUserProfiles(){return []}" }));
    builder.onResolve({ filter: /^\.\/PageHero$/ }, () => ({ path: "hero", namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents: args.path === "hero" ? "export default function Hero(){return null}" : `
      export async function fetchAppealEvents(types,options){
        globalThis.__appealFixtureReads.push(options);
        const outOfWindow=globalThis.__appealReadWindowRequestId;
        globalThis.__appealReadWindowRequestId='';
        return globalThis.__appealFixtureLogs.filter(event=>(!types||types.includes(event.event_type))&&
          (options?.requestId ? event.details?.requestId===options.requestId : event.details?.requestId!==outOfWindow));
      }
      export async function fetchAdditionalAppealReasonOptions(){return []}
      export async function fetchAssignedAppealRequestIds(){return []}
      export async function fetchAppealDiscussionEvents(){return []}
      export async function updateAppealDiscussionMessage(){throw new Error("Discussion editing is tested in the workflow suite")}
      export async function writeAdditionalAppealAccessDecision(){throw new Error('not used in score-review fixture')}
      export async function writeAppealEvent(user,event_type,payload){
        if(globalThis.__appealFixtureFailure === 'before'){globalThis.__appealFixtureFailure='';throw new Error('offline')}
        const event={...payload,event_type,created_at:new Date().toISOString()};
        globalThis.__appealFixtureWrites.push(event);globalThis.__appealFixtureLogs.unshift(event);
        if(globalThis.__appealFixtureFailure === 'after'){globalThis.__appealFixtureFailure='';throw new Error('acknowledgement lost')}
        return true;
      }` }));
  } }] });
  const { default: ReviewComponent } = await import(pathToFileURL(output).href);
  await act(async () => root.render(React.createElement(ReviewComponent, { currentUser: { username: "fixture-qa", displayName: "Test Reviewer", role: "Quality Assurance" }, allowReview: true,
    externalCaseDetailCases: [{ caseId: submission.case_id, agent: "Test Agent", appealReviewedAt: "-" }],
  })));
  const click = async element => { assert.ok(element, "UI element exists"); await act(async () => element.dispatchEvent(new MouseEvent("click", { bubbles: true }))); };
  const requestRows=[...document.querySelectorAll('tbody tr')].filter(row=>/AA9900(?:69|70|71)/.test(row.textContent));
  const orderedCases=(requestRows.length ? requestRows : [...document.querySelectorAll('button')]).map(node=>node.textContent.match(/AA9900(?:69|70|71)/)?.[0]).filter(Boolean);
  assert.deepEqual(orderedCases,['AA990069','AA990070','AA990071'],'Appeal Review renders oldest submissions first regardless of database order');
  globalThis.__appealFixtureLogs=[submission,newerSubmission];
  await act(async()=>window.dispatchEvent(new CustomEvent('qa-dashboard-data-refresh')));
  console.log('PASS actual Appeal Review orders requests by submission time, oldest first');
  if (!document.querySelector('[role="group"]')) {
    await click([...document.querySelectorAll('tbody tr')].find(row => row.textContent.includes(submission.case_id)));
    await click([...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'เปิดรายละเอียดอุทธรณ์ ↗'));
  }
  const groups = () => [...document.querySelectorAll('[role="group"]')].filter(node => node.getAttribute("aria-label").startsWith("ผลพิจารณาหัวข้อ"));
  assert.equal(groups().length, 3);
  const setText = async (id, value) => { const element = document.getElementById(id); assert.ok(element, id); await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true })); element.dispatchEvent(new Event("change", { bubbles: true }));
  }); };
  await click(groups()[0].querySelectorAll("button")[0]);
  await click(groups()[1].querySelectorAll("button")[1]);
  await click(groups()[2].querySelectorAll("button")[0]);
  const tagEditor = code => document.querySelector(`[data-appeal-tag-editor="${code}"]`);
  assert.equal(tagEditor("2").querySelectorAll("button").length, 0, "Rejected topics cannot remove Tags");
  await click(tagEditor("1").querySelector('button[aria-label^="เอา Tag ตรวจขั้นตอน"]'));
  await click([...tagEditor("1").querySelectorAll("button")].find(button => button.textContent.includes("คืน Tag")));
  assert.ok(tagEditor("1").querySelector('button[aria-label^="เอา Tag ตรวจขั้นตอน"]'), "Undo restores the original Tag");
  await click(tagEditor("1").querySelector('button[aria-label^="เอา Tag ตรวจขั้นตอน"]'));
  await click(tagEditor("3").querySelector('button[aria-label^="เอา Tag"]'));
  const setScore = async (group, value) => {
    const select = group.parentElement.querySelector("select");
    assert.ok(select);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, String(value));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  await setScore(groups()[0], 31);
  await setScore(groups()[2], 22);
  const replacementField = tagEditor("3").querySelector("input");
  assert.ok(replacementField, "remaining deduction requires a replacement Tag");
  assert.ok([...document.querySelectorAll("button")].find(button => button.textContent === "Save Review").disabled);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(replacementField, "ติดตามไม่ครบ"); replacementField.dispatchEvent(new Event("input", { bubbles: true })); replacementField.dispatchEvent(new Event("change", { bubbles: true })); });
  await click([...tagEditor("3").querySelectorAll("button")].find(button => button.textContent === "เลือก Tag ทดแทน"));
  await setText("revised-comment-1", "New process explanation");
  await setText("reject-reason-2", "Original answer is correct");
  await setText("revised-comment-3", "New follow-up explanation");
  await click([...document.querySelectorAll("button")].find(button => button.textContent === "Save Review"));
  assert.equal(globalThis.__appealFixtureWrites.length, 0, "confirmation opens before any write");
  assert.ok(document.querySelector("dialog").textContent.includes("82.00 → 86.00"));
  assert.ok(document.querySelector("dialog").textContent.includes("Grade B"));
  globalThis.__appealReadWindowRequestId = submission.details.requestId;
  await click([...document.querySelectorAll("dialog button")].find(button => button.textContent === "ยืนยันบันทึก"));
  assert.equal(globalThis.__appealFixtureWrites.length, 1, globalThis.__appealAlert);
  const freshRead = globalThis.__appealFixtureReads.filter(options => options?.requestId === submission.details.requestId).at(-1);
  assert.equal(freshRead.limit, 250);
  assert.equal(freshRead.forceRefresh, true);
  assert.ok([...document.querySelectorAll('tbody tr')].some(row => row.textContent.includes(newerSubmission.case_id)), "a scoped confirmation keeps other requests in the list");
  const saved = globalThis.__appealFixtureWrites[0];
  assert.equal(saved.details.decision, "Partially Approved");
  assert.deepEqual(saved.details.topics.map(topic => topic.decision), ["Approved", "Rejected", "Approved"]);
  assert.equal(saved.details.topics[0].revisedScore, 31);
  assert.equal(saved.details.topics[2].revisedScore, 22);
  assert.deepEqual(saved.details.topics[0].issueTags, topics[0].issueTags);
  assert.deepEqual(saved.details.topics[0].revisedIssueTags, ["เกิน SLA"]);
  assert.deepEqual(saved.details.topics[2].revisedIssueTags, ["ติดตามไม่ครบ"]);
  assert.ok(!Object.hasOwn(saved.details.topics[1], "revisedIssueTags"));
  assert.equal(helper.appealScoreAfterReview(saved.details.topics, 82), 86);
  assert.ok(!Object.hasOwn(saved.details.topics[1], "revisedScore"));
  assert.equal(saved.details.reviewedBy, "Test Reviewer");
  assert.equal(requestFunctions.buildAppealRequests(globalThis.__appealFixtureLogs)[0].status, "Partially Approved");
  console.log("PASS per-topic feedback saves without Review Summary with Case Detail display dates, checks the selected request outside the global window and preserves other requests");
  console.log("PASS real Appeal Review UI independently selects three decisions and saves one complete mixed review with reviewer identity");
  const button = text => [...document.querySelectorAll("button")].find(node => node.textContent === text);
  assert.ok(document.querySelector("dialog").textContent.includes("บันทึกผลอุทธรณ์เรียบร้อย"));
  await click(button("รับทราบ"));
  assert.ok(groups().every(group => [...group.querySelectorAll("button")].every(node => node.disabled)));
  await click(button("แก้ไขผลอุทธรณ์"));
  await click(button("ยกเลิกการแก้ไข"));
  assert.equal(document.getElementById("appeal-review-summary"), null);
  assert.equal(globalThis.__appealFixtureWrites.length, 1);
  await click(button("แก้ไขผลอุทธรณ์"));
  await click(groups()[0].querySelectorAll("button")[1]);
  await click(groups()[1].querySelectorAll("button")[0]);
  await click(groups()[2].querySelectorAll("button")[1]);
  await setScore(groups()[1], 19);
  await click(tagEditor("2").querySelector('button[aria-label^="เอา Tag"]'));
  const secondReplacement = tagEditor("2").querySelector("input");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(secondReplacement, "คำตอบไม่ครบถ้วน"); secondReplacement.dispatchEvent(new Event("input", { bubbles: true })); secondReplacement.dispatchEvent(new Event("change", { bubbles: true })); });
  await click([...tagEditor("2").querySelectorAll("button")].find(button => button.textContent === "เลือก Tag ทดแทน"));
  await setText("reject-reason-1", "Keep original process score");
  await setText("revised-comment-2", "Reconsidered answer score");
  await setText("reject-reason-3", "Keep original follow-up score");
  await click(button("Save Review"));
  assert.ok(document.querySelector("dialog").textContent.includes("86.00 → 85.00"));
  await click(button("กลับไปแก้ไข"));
  assert.equal(document.querySelector("dialog"), null);
  assert.equal(document.getElementById("appeal-review-summary"), null);
  await click(button("Save Review"));
  globalThis.__appealFixtureFailure = "before";
  await click(button("ยืนยันบันทึก"));
  assert.ok(document.querySelector('[role="alertdialog"]').textContent.includes("ผลที่กรอกยังอยู่"));
  assert.equal(globalThis.__appealFixtureWrites.length, 1);
  await click(button("กลับไปตรวจสอบ"));
  await act(async () => {
    const confirm = button("ยืนยันบันทึก");
    confirm.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    confirm.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  assert.equal(globalThis.__appealFixtureWrites.length, 2, "double click creates one revision");
  const edited = globalThis.__appealFixtureWrites[1];
  assert.equal(edited.details.requestId, submission.details.requestId);
  assert.equal(edited.details.previousReviewId, saved.details.reviewId);
  assert.equal(edited.details.reviewAction, "edited");
  assert.equal(edited.details.reviewVersion, 2);
  assert.notEqual(edited.details.reviewId, saved.details.reviewId);
  assert.deepEqual(edited.details.topics.map(topic => topic.decision), ["Rejected", "Approved", "Rejected"]);
  assert.equal(helper.appealScoreAfterReview(edited.details.topics, 82), 85);
  const current = requestFunctions.buildAppealRequests([saved, submission, edited])[0];
  assert.equal(current.reviewSummary, "");
  assert.equal(current.reviewHistory.length, 2);
  assert.equal(current.reviewHistory[1].reviewSummary, "");
  requestFunctions.exportAppealRows([current]);
  assert.equal(globalThis.__exportedAppeals[0]["Final Score"], 85);
  assert.equal(globalThis.__exportedAppeals[0]["1 Revised Score"], "");
  const revisedMap = dashboard.buildApprovedAppealMergeMap([saved, submission, edited], monthMap);
  const revisedOutcome = dashboard.buildAppealOutcomeMap([saved, submission, edited], monthMap);
  const updated = dashboard.applyAppealMapsToCaseItems([baseCase], revisedMap, revisedOutcome)[0];
  assert.equal(updated.finalScore, 85, "recalculate against original 82, not previous 86");
  assert.equal(updated.grade, "B");
  assert.deepEqual(updated.topics.map(topic => topic.score), [29, 16, 20, 17], "original topic scores remain intact");
  assert.deepEqual(revisedMap.get(submission.case_id).revisedTopics.map(topic => [topic.code, topic.score]), [["2", 19]]);
  await click(button("รับทราบ"));
  assert.ok(document.body.textContent.includes("ประวัติการพิจารณา (2 ครั้ง)"));
  console.log("PASS edit prefill, cancel, before/after preview, offline retry, double-click protection, preserved history and latest Dashboard/export score 86 → 85");

  await click(button("แก้ไขผลอุทธรณ์"));
  await click(groups()[1].querySelectorAll("button")[1]);
  await setText("reject-reason-2", "Keep all original scores");
  await click(button("Save Review"));
  assert.ok(document.querySelector("dialog").textContent.includes("85.00 → 82.00"));
  assert.ok(document.querySelector("dialog").textContent.includes("ไม่ผ่าน KPI"));
  globalThis.__appealFixtureFailure = "after";
  await click(button("ยืนยันบันทึก"));
  assert.equal(globalThis.__appealFixtureWrites.length, 3);
  await click(button("กลับไปตรวจสอบ"));
  await click(button("ยืนยันบันทึก"));
  assert.equal(globalThis.__appealFixtureWrites.length, 3, "acknowledgement retry detects already saved revision");
  assert.ok(document.querySelector("dialog").textContent.includes("แก้ไขผลอุทธรณ์เรียบร้อย"));
  const rejected = requestFunctions.buildAppealRequests(globalThis.__appealFixtureLogs)[0];
  assert.equal(rejected.status, "Rejected");
  assert.equal(rejected.reviewHistory.length, 3);
  assert.equal(dashboard.applyAppealMapsToCaseItems([baseCase], dashboard.buildApprovedAppealMergeMap(globalThis.__appealFixtureLogs, monthMap), dashboard.buildAppealOutcomeMap(globalThis.__appealFixtureLogs, monthMap))[0].finalScore, 82);
  await click(button("รับทราบ"));
  await click(button("แก้ไขผลอุทธรณ์"));
  await click(button("Save Review"));
  assert.ok(document.querySelector("dialog"), "Save Review works without a summary");
  await click(button("กลับไปแก้ไข"));
  await click(button("Save Review"));
  const external = { ...globalThis.__appealFixtureWrites[2], id: "external-review", created_at: new Date(Date.now()+1000).toISOString(), details: {
    ...globalThis.__appealFixtureWrites[2].details, reviewId: "external-review", reviewVersion: 4, reviewSummary: "Changed in another tab",
  } };
  globalThis.__appealFixtureLogs.unshift(external);
  await click(button("ยืนยันบันทึก"));
  assert.ok(document.querySelector('[role="alertdialog"]').textContent.includes("คำขอนี้มีการเปลี่ยนแปลง"));
  assert.equal(globalThis.__appealFixtureWrites.length, 3);
  await click(button("กลับไปตรวจสอบ"));
  await click(button("แก้ไขผลอุทธรณ์"));
  await click(button("Save Review"));
  globalThis.__appealFixtureLogs.unshift({ ...reset, created_at: new Date(Date.now()+2000).toISOString() });
  await click(button("ยืนยันบันทึก"));
  assert.equal(globalThis.__appealFixtureWrites.length, 3, "Reset cannot be revived by saving a stale edit");
  assert.ok(document.querySelector('[role="alertdialog"]').textContent.includes("Reset"));
  console.log("PASS rejecting a previously approved topic restores original scores; saved-but-unacknowledged retry is idempotent; validation, newer reviews and Reset block stale saves");

  globalThis.__appealStoredDocs = new Map([["qa_appeal_events/legacy-submission", submission], ["qa_appeal_events/legacy-review", reviewEvent]]);
  const storeOutput = resolve(temp, "store.mjs");
  await build({ jsx: "automatic", entryPoints: ["src/appealStore.ts"], outfile: storeOutput, bundle: true, platform: "node", format: "esm", packages: "external", logLevel: "silent", plugins: [unlockedMonthlyResultFixture({storage:true,sourceCases:true}), { name: "fixture-firestore-boundary", setup(builder) {
    // Dashboard revision polling is tested separately; do not contact the real Firebase SDK.
    builder.onResolve({ filter: /^\.\/dashboardRevision$/ }, () => ({ path: "revision", namespace: "fixture" }));
    builder.onLoad({ filter: /^revision$/, namespace: "fixture" }, () => ({ loader: "js", contents: "export async function fetchDashboardRevision(){return null}" }));
    builder.onResolve({ filter: /^\.\/appealCaseAvailability$/ }, () => ({ path: "available-cases", namespace: "fixture" }));
    builder.onLoad({ filter: /^available-cases$/, namespace: "fixture" }, () => ({ loader: "js", contents: "export async function checkAppealSourceCases(events){return events}" }));
    builder.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: "firestore", namespace: "fixture" }));
    builder.onResolve({ filter: /^\.\/firebaseClient$/ }, () => ({ path: "client", namespace: "fixture" }));
    builder.onResolve({ filter: /^\.\/lib\/agentIdentity$/ }, () => ({ path: "identity", namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents: args.path === "client" ? "export const firebaseDb={}" : args.path === "identity" ? "export const canonicalizeAgentName=value=>String(value||'');export const canonicalAgentIdentityKey=value=>String(value||'').toLowerCase()" : `
      export const collection=(_db,name)=>name;
      export const doc=(_db,name,id)=>name+'/'+id;
      export const query=(...values)=>values;
      export const limit=value=>value;
      export const orderBy=(...values)=>values;
      export const where=(...values)=>values;
      export function writeBatch(){const writes=[];return{set:(path,data)=>writes.push([path,data]),commit:async()=>{for(const [path,data] of writes)globalThis.__appealStoredDocs.set(path,structuredClone(data))}}}
      export async function runTransaction(_db,callback){const writes=[];const result=await callback({get:async path=>({exists:()=>globalThis.__appealStoredDocs.has(path),data:()=>globalThis.__appealStoredDocs.get(path)}),set:(path,data)=>writes.push([path,data])});for(const [path,data] of writes)globalThis.__appealStoredDocs.set(path,structuredClone(data));return result}
      export async function setDoc(path,data){globalThis.__appealStoredDocs.set(path,structuredClone(data))}
      export const getDocsFromServer=(...args)=>getDocs(...args);
      export async function getDocs(){return {docs:[...globalThis.__appealStoredDocs.entries()].sort((a,b)=>b[1].created_at.localeCompare(a[1].created_at)).map(([path,data])=>({id:path.split('/').pop(),data:()=>structuredClone(data)}))}}
    ` }));
  } }] });
  const store = await import(pathToFileURL(storeOutput).href);
  const user = { username: "fixture-qa", displayName: "Test Reviewer", role: "Quality Assurance" };
  await act(async () => { await store.writeAppealEvent(user, "appeal_request_reviewed", edited); });
  assert.equal(globalThis.__appealStoredDocs.size, 3, "new review retains legacy review document");
  await act(async () => { await store.writeAppealEvent(user, "appeal_request_reviewed", edited); });
  assert.equal(globalThis.__appealStoredDocs.size, 3, "same review ID updates only its own retry document");
  assert.deepEqual(globalThis.__appealStoredDocs.get("qa_appeal_events/legacy-review"), reviewEvent);
  const persisted = requestFunctions.buildAppealRequests(await store.fetchAppealEvents(undefined, {forceRefresh:true,limit:2000}))[0];
  assert.equal(persisted.reviewHistory.length, 2);
  assert.equal(persisted.reviewId, edited.details.reviewId);
  assert.equal(persisted.reviewSummary, "");
  assert.equal(helper.appealScoreAfterReview(persisted.topics, 82), 85);
  console.log("PASS real appealStore writes append review revisions, keeps legacy records, reuses retry IDs and reads the latest persisted result");
} finally {
  await act(async () => root.unmount());
  await rm(temp, { recursive: true, force: true });
  dom.window.close();
  for (const [key, descriptor] of originals) descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key];
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  delete globalThis.__appealStoredDocs;
  delete globalThis.__appealFixtureFailure;
}
