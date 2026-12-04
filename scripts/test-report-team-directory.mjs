import assert from "node:assert/strict";
import { build } from "esbuild";
const bundle = await build({
  stdin: { contents: 'export { resolveCaseAgentProfile, resolveCaseAgentTeam } from "./src/lib/caseAgentTeam";', resolveDir: process.cwd(), loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false,
});
const { resolveCaseAgentProfile, resolveCaseAgentTeam } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const directory = [
  { username: "agent", displayName: "Example Other", agentName: "Example Other", teamName: "SKY CC" },
  { username: "agent-current", displayName: "Agent Current", agentName: "Agent Current", teamName: "Pink Panther Team" },
];
assert.equal(resolveCaseAgentTeam({agent: "Agent Current"}, directory).teamName, "Pink Panther Team", "never match a username prefix to a full name");
assert.equal(resolveCaseAgentTeam({agent: "Old Name", targetUsername: "AGENT-CURRENT"}, directory).teamName, "Pink Panther Team", "linked username overrides stale display name");
assert.equal(resolveCaseAgentProfile({agent: "Agent Current", targetUsername: "missing"}, directory), undefined, "a missing linked account must not match another account by name");
assert.equal(resolveCaseAgentProfile({agent: "Agent Current"}, [...directory, {...directory[1], username: "duplicate"}]), undefined, "ambiguous full name fails closed");
assert.equal(resolveCaseAgentTeam({agent: "Agent Current"}, directory.map(row => row.username === "agent-current" ? {...row, teamName: "New Team"} : row)).teamName, "New Team", "reports follow current directory");
assert.equal(resolveCaseAgentTeam({agent: "Unknown Agent"}, directory).teamName, "");
console.log("Report team directory regression checks passed");
