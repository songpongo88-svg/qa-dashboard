// Reuse persisted QA Access Check history. No database reads or writes.
export function typingReportDate(value) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "";
  return new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
}
export function buildTypingErrorReport(records, agents = [], filters = {}) {
  const normalize = value => String(value || "").trim().toLowerCase();
  const roster = new Map(agents.map(a => [normalize(a.username), a]));
  const groups = new Map();
  let autoPassExcluded = 0;
  const scoped = records.filter(r => {
    const date = typingReportDate(r.completedAt);
    const a = roster.get(normalize(r.username));
    const team = String(a?.teamName || a?.team || a?.department || "").trim();
    return (!filters.start || (date && date >= filters.start)) &&
      (!filters.end || (date && date <= filters.end)) &&
      (!filters.team || filters.team === "all" || team === filters.team);
  });
  for (const r of scoped) {
    if (r.completionMethod === "auto-pass") { autoPassExcluded++; continue; }
    const key = normalize(r.username);
    const a = roster.get(key);
    if (!groups.has(key)) groups.set(key, { username:r.username, name:r.displayName || a?.agentName || a?.displayName || r.username, team:String(a?.teamName || a?.team || a?.department || "").trim(), attempts:0, errors:0, captured:0, missing:0, rows:[], pairs:new Map() });
    const g = groups.get(key);
    g.attempts++;
    const errors = Math.max(0, Math.floor(Number(r.mistakeCount) || 0));
    g.errors += errors;
    if (!errors) continue;
    const cases = Array.isArray(r.caseIds) ? [...new Set(r.caseIds.filter(Boolean))].join(", ") : "";
    const reference = cases || "History: " + r.id;
    const base = {date:r.completedAt, reference, result:r.result, id:r.id};
    const valid = (Array.isArray(r.mistakeDetails) ? r.mistakeDetails : []).filter(x => x && typeof x.expected === "string" && typeof x.typed === "string" && x.expected !== x.typed).slice(0, errors);
    const distinct = new Map();
    for (const d of valid) {
      const pair = JSON.stringify([d.expected,d.typed]);
      if (!distinct.has(pair)) distinct.set(pair,{...base,correct:d.expected,typed:d.typed,count:0});
      distinct.get(pair).count++;
      if (!g.pairs.has(pair)) g.pairs.set(pair,{correct:d.expected,typed:d.typed,count:0});
      g.pairs.get(pair).count++;
    }
    g.rows.push(...distinct.values());
    g.captured += valid.length;
    const missing = errors - valid.length;
    g.missing += missing;
    if (missing) g.rows.push({...base,correct:r.word || "-",typed:null,count:missing});
  }
  const users = [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,"en")).map(g => ({
    ...g, rows:g.rows.sort((a,b)=>String(a.date).localeCompare(String(b.date))),
    pairs:[...g.pairs.values()].sort((a,b)=>b.count-a.count || a.correct.localeCompare(b.correct,"th"))
  }));
  const unique = new Set(users.flatMap(g=>g.pairs.map(p=>JSON.stringify([p.correct,p.typed]))));
  return {users,attempts:users.reduce((n,g)=>n+g.attempts,0),errors:users.reduce((n,g)=>n+g.errors,0),captured:users.reduce((n,g)=>n+g.captured,0),missing:users.reduce((n,g)=>n+g.missing,0),unique:unique.size,autoPassExcluded,scopedCount:scoped.length};
}
