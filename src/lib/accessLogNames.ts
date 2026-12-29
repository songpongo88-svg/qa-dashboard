import { performanceDisplayName, canonicalizeAgentName } from "./agentIdentity";
import { resolveCaseAgentProfile, type CaseAgentDirectoryEntry } from "./caseAgentTeam";

type AccessLogName = { username?: string; display_name?: string; agent_name?: string };
const clean = (value?: string) => String(value || "").trim();

// Normalize display labels only. Preserve the actual login account and historical
// event payload, even when two separate accounts have the same full name.
export function accessLogAccountKey(item: AccessLogName) {
  const username = clean(item.username).toLowerCase();
  if (username) return "username:" + username;
  return "unlinked:" + clean(item.display_name || item.agent_name).toLowerCase();
}

export function accessLogFullName(item: AccessLogName, directory: readonly CaseAgentDirectoryEntry[]) {
  const username = clean(item.username);
  const profile = username ? resolveCaseAgentProfile({targetUsername: username}, directory) : undefined;
  const verifiedName = [profile?.displayName, profile?.agentName].map(canonicalizeAgentName)
    .find(name => /\S\s+\S/.test(name));
  if (verifiedName) return performanceDisplayName(verifiedName);
  return performanceDisplayName(item.agent_name || item.display_name || username, {
    displayName: item.display_name, agentName: item.agent_name,
  }) || "-";
}

export function buildAccessLogUserOptions(logs: readonly AccessLogName[], directory: readonly CaseAgentDirectoryEntry[]) {
  const users = new Map<string, {key: string; name: string; username: string}>();
  for (const item of logs) {
    const key = accessLogAccountKey(item);
    const name = accessLogFullName(item, directory);
    const existing = users.get(key);
    if (!existing || (!/\S\s+\S/.test(existing.name) && /\S\s+\S/.test(name))) {
      users.set(key, {key, name, username: clean(item.username)});
    }
  }
  const counts = new Map<string, number>();
  for (const user of users.values()) {
    const nameKey = user.name.toLowerCase();
    counts.set(nameKey, (counts.get(nameKey) || 0) + 1);
  }
  return [...users.values()].map(user => ({
    ...user,
    label: (counts.get(user.name.toLowerCase()) || 0) > 1
      ? user.name + " (" + (user.username || "Unlinked log") + ")" : user.name,
  })).sort((a,b) => a.label.localeCompare(b.label));
}
