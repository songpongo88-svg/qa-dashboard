import assert from "node:assert/strict";
import { build } from "esbuild";
const bundle = await build({
  stdin: { contents: 'export * from "./src/lib/accessLogNames";', resolveDir: process.cwd(), loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false,
});
const { accessLogAccountKey, accessLogFullName, buildAccessLogUserOptions } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const rows = [
  { username: "Waratchaya", display_name: "Waratchaya", agent_name: "Waratchaya" },
  { username: "waratchaya", display_name: "Waratchaya nandi", agent_name: "Waratchaya nandi" },
  { username: "Waratchaya.Nandi", display_name: "Waratchaya nandi", agent_name: "Waratchaya nandi" },
];
assert.equal(accessLogFullName(rows[0], []), "Waratchaya Nandi");
assert.equal(accessLogFullName(rows[1], []), "Waratchaya Nandi");
assert.equal(accessLogAccountKey(rows[0]), accessLogAccountKey(rows[1]));
assert.notEqual(accessLogAccountKey(rows[0]), accessLogAccountKey(rows[2]));
assert.equal(buildAccessLogUserOptions(rows, []).length, 2);
assert.equal(accessLogFullName({username:"agent", display_name:"Old"}, [{username:"agent",displayName:"Current Full Name"}]), "Current Full Name");
assert.equal(rows[0].display_name, "Waratchaya");
console.log("Access log display and identity regression checks passed");
