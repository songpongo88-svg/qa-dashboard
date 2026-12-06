import React from "react";
import { DASHBOARD_RUBRIC_REFERENCES as references } from "./QARubricMockup";

type RubricCase = { qaScheme?: string; auditDateObj?: Date | null; monthKey?: string; };
function dateKey(date?: Date | null) {
  if (!date || !Number.isFinite(date.getTime())) return "";
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
function resolveCase(caseItem: RubricCase) {
  const saved = String(caseItem.qaScheme || "").trim();
  if (saved) {
    const reference = references.find(r => r.code === saved.toUpperCase() || r.key === saved.toUpperCase());
    return { code: reference?.code || saved, reference, source: "Saved rubric" };
  }
  const date = dateKey(caseItem.auditDateObj);
  const reference = date ? references.find(r => r.from <= date && (!r.to || r.to >= date)) : undefined;
  if (reference) return { code: reference.code, reference, source: "By audit date" };
  return { code: "", reference: undefined, source: "Not recorded" };
}
export function DashboardCaseRubric({caseItem, compact=false}: {caseItem: RubricCase;compact?:boolean}) {
  const resolved = resolveCase(caseItem);
  return <span className={compact ? "qa3-rubric-mini" : "qa3-rubric-case"} title={resolved.source + (resolved.reference ? " · " + resolved.reference.name : "")}>
    {!compact && <span className="qa3-eyebrow">Rubric Code</span>}
    <strong>{resolved.code || "—"}</strong>{!compact && <small>{resolved.reference?.name || resolved.source} · {resolved.reference ? resolved.source : "Rubric reference"}</small>}
  </span>;
}
export function DashboardRubricReference({cases,monthKeys=[]}: {cases: RubricCase[];monthKeys?: string[]}) {
  const resolved=cases.map(resolveCase);
  const unknown=resolved.filter(r=>!r.code).length;
  const storedUnknown=[...new Set(resolved.filter(r=>r.code&&!r.reference).map(r=>r.code))];
  const actualCodes=new Set(resolved.map(r=>r.code).filter(Boolean));
  const months=monthKeys.filter(m=>/^\d{4}-\d{2}$/.test(m));
  const applicable=cases.length ? references.filter(r=>actualCodes.has(r.code)) : references.filter(r=>months.some(m=>r.from.slice(0,7)<=m&&(!r.to||r.to.slice(0,7)>=m)));
  if (!applicable.length && !unknown && !storedUnknown.length) return null;
  return <section className="qa3-rubric-panel" aria-label="Rubric Version Control">
    <header><div><div className="qa3-eyebrow">RUBRIC VERSION CONTROL</div><h2>Assessment criteria</h2></div><span className="qa3-rubric-scope">{cases.length ? "Current selection" : "Period reference · no evaluations"}</span></header>
    <div className="qa3-rubric-grid">{applicable.map(r=><article key={r.code}>
      <div className="qa3-rubric-title"><strong>{r.code}</strong><span>{r.to ? "Historical" : "Active"}</span></div>
      <div className="qa3-rubric-name">{r.name}</div><small>{r.from} — {r.to||"Present"}</small>
      <div className="qa3-rubric-stats"><span>Sections <b>{r.sections}</b></span><span>Topics <b>{r.topics}</b></span><span>Total score <b>{r.total}</b></span></div>
      {cases.length>0 && <small>{resolved.filter(x=>x.code===r.code).length} case(s) · {resolved.some(x=>x.code===r.code&&x.source==="By audit date") ? "includes historical date reference" : "saved rubric"}</small>}
    </article>)}</div>
    {(unknown>0||storedUnknown.length>0)&&<div className="qa3-rubric-note">Rubric reference unavailable for {unknown} case(s){storedUnknown.length ? " · Saved code: "+storedUnknown.join(", ") : ""}. No rubric is assumed for uncovered dates.</div>}
  </section>;
}
