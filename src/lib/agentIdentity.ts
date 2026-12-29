const JIRAPONG_CANONICAL_NAME = "Jirapong Wongwangnoi";

const JIRAPONG_ALIASES = new Set([
  "jirapongwongwangnoi",
  "jirapongwongwaengnoi",
]);

function compactAgentIdentity(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9ก-๙]/g, "");
}

export function canonicalizeAgentName(value: unknown) {
  const name = String(value ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  return JIRAPONG_ALIASES.has(compactAgentIdentity(name)) ? JIRAPONG_CANONICAL_NAME : name;
}

export function canonicalAgentIdentityKey(value: unknown) {
  return compactAgentIdentity(canonicalizeAgentName(value));
}

export function isSameCanonicalAgent(a: unknown, b: unknown) {
  const left = canonicalAgentIdentityKey(a);
  const right = canonicalAgentIdentityKey(b);
  return Boolean(left && right && (left === right || left.includes(right) || right.includes(left)));
}

export const JIRAPONG_AGENT_NAME = JIRAPONG_CANONICAL_NAME;

// Explicit historical display-name alias, for reporting only.
// Never use for account lookup, session ownership, role scope or signature identity.
export function performanceAgentName(value: unknown) {
  const name = canonicalizeAgentName(value);
  const key = canonicalAgentIdentityKey(name);
  // Known historical reporting names; do not use to identify login accounts.
  const aliases: Record<string, string> = {
    waratchaya: "Waratchaya Nandi",
    waratchayanandi: "Waratchaya Nandi",
    krivut: "Krivut Vongkampan",
    krivutvongkampan: "Krivut Vongkampan",
    natcha: "Natcha Chai-in",
    natchachaiin: "Natcha Chai-in",
    darunee: "Darunee Teparsa",
    daruneeteparsa: "Darunee Teparsa",
    chatkonnaphat: "Chatkonnaphat Bhusomya",
    chatkonnaphatbhusomya: "Chatkonnaphat Bhusomya",
    nithikorn: "Nithikorn wongsuntorn",
    nithikornwongsuntorn: "Nithikorn wongsuntorn",
    russarin: "Russarin Teewara-udomwittaya",
    russarinteewaraudomwittaya: "Russarin Teewara-udomwittaya",
    sirintra: "Sirintra Poomikong",
    sirintrapoomikong: "Sirintra Poomikong",
  };
  return aliases[key] || name;
}

// Prefer a full name from the uniquely resolved directory entry. A short
// display name must not override a fuller agent name or historical case name.
export function performanceDisplayName(
  name: unknown,
  profile?: { displayName?: string; agentName?: string } | null
) {
  const candidates = [profile?.displayName, profile?.agentName, name]
    .map(performanceAgentName).filter(Boolean);
  return candidates.find(value => /\S\s+\S/.test(value)) || candidates[0] || "";
}

export function performanceAgentKey(value: unknown) {
  return canonicalAgentIdentityKey(performanceAgentName(value));
}

// Payment documents must keep their original IDs, signatures and recipients.
// A collision for the same performance month requires reconciliation, not merging.
export function assertUnambiguousPaymentAgents(
  candidates: readonly { id: string; monthKey: string; agentName: string; agentId?: string }[],
  documents: readonly { id: string; monthKey: string; agentName: string; agentId?: string }[],
) {
  for (const candidate of candidates) {
    const nameKey = performanceAgentKey(candidate.agentName);
    const username = String(candidate.agentId || "").trim().toLowerCase();
    const conflicting = [...documents, ...candidates].some(other =>
      other.id !== candidate.id && other.monthKey === candidate.monthKey &&
      ((nameKey === "waratchayanandi" && performanceAgentKey(other.agentName) === nameKey) ||
        Boolean(username && username === String(other.agentId || "").trim().toLowerCase()))
    );
    if (conflicting) throw new Error("พบเอกสารเบิก Incentive ซ้ำสำหรับ " + performanceAgentName(candidate.agentName) + " (" + candidate.monthKey + ") กรุณาตรวจสอบบัญชีและลายเซ็นก่อนส่งออก");
  }
}
