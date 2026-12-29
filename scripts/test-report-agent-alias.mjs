import assert from "node:assert/strict";
import { build } from "esbuild";
const bundle = await build({
  stdin: { contents: 'export { performanceAgentName, performanceAgentKey, performanceDisplayName, canonicalAgentIdentityKey, assertUnambiguousPaymentAgents } from "./src/lib/agentIdentity"; export { buildYearlyTeamReport } from "./src/yearlyTeamSummaryData";', resolveDir: process.cwd(), loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false,
});
const { performanceAgentName, performanceAgentKey, performanceDisplayName, canonicalAgentIdentityKey, assertUnambiguousPaymentAgents, buildYearlyTeamReport } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
assert.equal(performanceAgentName("Waratchaya"), "Waratchaya Nandi");
assert.equal(performanceAgentName("Krivut"), "Krivut Vongkampan");
assert.equal(performanceAgentName("Natcha"), "Natcha Chai-in");
assert.equal(performanceAgentName("Darunee"), "Darunee Teparsa");
for (const [short, full] of [
  ["Chatkonnaphat", "Chatkonnaphat Bhusomya"],
  ["Nithikorn", "Nithikorn wongsuntorn"],
  ["Russarin", "Russarin Teewara-udomwittaya"],
  ["Sirintra", "Sirintra Poomikong"],
]) {
  assert.equal(performanceDisplayName(short, { displayName: short, agentName: short }), full);
  assert.equal(performanceAgentKey(short), performanceAgentKey(full));
  assert.notEqual(canonicalAgentIdentityKey(short), canonicalAgentIdentityKey(full));
}
assert.equal(performanceDisplayName("Example Other", { displayName: "Example", agentName: "Example Other" }), "Example Other");
assert.equal(performanceDisplayName("Example Other", { displayName: "Example Current", agentName: "Example Other" }), "Example Current");
assert.equal(performanceDisplayName("Unknown", { displayName: "Unknown" }), "Unknown");
assert.notEqual(canonicalAgentIdentityKey("Krivut"), canonicalAgentIdentityKey("Krivut Vongkampan"));
assert.equal(performanceAgentKey("Waratchaya"), performanceAgentKey("Waratchaya Nandi"));
assert.notEqual(canonicalAgentIdentityKey("Waratchaya"), canonicalAgentIdentityKey("Waratchaya Nandi"), "account identity remains separate");
assert.notEqual(performanceAgentKey("Waratchaya Other"), performanceAgentKey("Waratchaya Nandi"));
const cases = Array.from({length: 10}, (_, i) => ({ agent: i < 5 ? "Waratchaya" : "Waratchaya Nandi", caseId: "CASE" + i, monthKey: "2026-12", finalScore: i === 0 ? 91 : 94 }));
const yearly = buildYearlyTeamReport(cases, "2026", { agentNames: ["Waratchaya", "Waratchaya Nandi"] });
assert.equal(yearly.agents.length, 1);
assert.equal(yearly.agents[0].agent, "Waratchaya Nandi");
assert.equal(yearly.agents[0].caseCount, 10);
assert.equal(yearly.agents[0].averageScore, 93.7);
const oldDoc = { id: "old", agentName: "Waratchaya", monthKey: "2026-12", agentId: "legacy" };
const currentDoc = { id: "current", agentName: "Waratchaya Nandi", monthKey: "2026-12", agentId: "current" };
assert.throws(() => assertUnambiguousPaymentAgents([currentDoc], [oldDoc, currentDoc]), /Incentive/);
assert.doesNotThrow(() => assertUnambiguousPaymentAgents([currentDoc], [currentDoc]));
assert.doesNotThrow(() => assertUnambiguousPaymentAgents([currentDoc], [{ ...oldDoc, monthKey: "2026-11" }, currentDoc]));
console.log("Report agent alias regression checks passed");
