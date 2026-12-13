// Only evaluations from the selected performance month belong in the
// ordinary Monthly Incentive Authorization; deferred payments are separate.
export function currentMonthIncentiveDocuments(month,docs) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month||""))) return [];
  return (Array.isArray(docs)?docs:[]).filter(doc=>doc &&
    doc.monthKey===month && !doc.carryOverFrom);
}
export function requireCurrentMonthIncentiveDocuments(month,docs) {
  const incoming=Array.isArray(docs)?docs:[];
  const monthly=currentMonthIncentiveDocuments(month,incoming);
  if(monthly.length!==incoming.length){
    const examples=incoming.filter(doc=>!doc||doc.monthKey!==month||doc.carryOverFrom)
      .map(doc=>String(doc?.id||doc?.monthKey||"?")).slice(0,5).join(", ");
    throw new Error(`Monthly Incentive ${month}: พบเอกสารต่างเดือนในรายงาน (${examples})`);
  }
  return monthly;
}

/** Payment cycle may contain the selected performance month and verified
 * carry-over from exactly the preceding month. The caller verifies deadlines,
 * signatures, coaching and the prior paid ledger before exporting. */
export function paymentCycleIncentiveDocuments(month, docs) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month||""))) return [];
  const [y,m]=month.split("-").map(Number);
  const prev=new Date(Date.UTC(y,m-2,1));
  const previous=prev.toISOString().slice(0,7);
  const unique=new Map();
  for(const doc of Array.isArray(docs)?docs:[]){
    if(!doc?.id) continue;
    const current=doc.monthKey===month && !doc.carryOverFrom;
    const carry=doc.monthKey===previous && doc.carryOverFrom===previous && doc.paymentCycle===month;
    if(current||carry) unique.set(doc.id,doc);
  }
  return [...unique.values()];
}
export function requirePaymentCycleIncentiveDocuments(month, docs) {
  const incoming=Array.isArray(docs)?docs:[];
  const scoped=paymentCycleIncentiveDocuments(month,incoming);
  if(scoped.length!==incoming.length) throw new Error("Monthly Payment: invalid or duplicate document in payment cycle "+month);
  return scoped;
}
