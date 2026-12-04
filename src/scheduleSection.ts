import type { ShiftScheduleEntry } from "./scheduleStore";
import { canonicalAgentIdentityKey } from "./lib/agentIdentity";

export type ScheduleDirectoryPerson = { agentName?: string; displayName?: string; role?: string };
const clean = (value: unknown) => String(value || "").replace(/\s+/g," ").trim();
export function normalizeScheduleSection(value: unknown) {
  return clean(value).replace(/^Full Name/i,"").replace(/^Name\s+/i,"").replace(/^Name$/i,"")
    .replace(/\bSernior\b/gi,"Senior").replace(/\bVitual\b/gi,"Virtual").replace(/Non[_ ]+Voice/gi,"Non Voice").trim() || "Team";
}
function directorySection(value: unknown) {
  const role = clean(value).toLowerCase().replace(/[-_]+/g," ");
  if (["agent","admin","admin live chat"].includes(role)) return "Admin Live Chat";
  if (role === "senior") return "Senior";
  if (role === "virtual rider") return "Virtual Rider";
  if (role === "sky cc") return "SKY CC";
  if (role === "supervisor") return "Supervisor";
  if (role === "quality assurance" || role === "qa") return "Quality Assurance";
  return "";
}
/** The December source repeats the Senior heading over the admin block.
 * Only ambiguous group labels are repaired, by an exact unique staff match.
 * Do not use fuzzy first-name matches, shift times, or hard-coded staff lists.
 */
export function resolveScheduleSection(entry: Pick<ShiftScheduleEntry,"agentName"|"section">, directory: readonly ScheduleDirectoryPerson[]) {
  const source = normalizeScheduleSection(entry.section);
  if (!/^(Senior|Team)$/i.test(source)) return source;
  const key = canonicalAgentIdentityKey(entry.agentName);
  if (!key) return source;
  const matches = directory.filter(person=>[person.agentName,person.displayName].some(name=>canonicalAgentIdentityKey(name)===key));
  if (matches.length!==1) return source;
  return directorySection(matches[0].role) || source;
}
