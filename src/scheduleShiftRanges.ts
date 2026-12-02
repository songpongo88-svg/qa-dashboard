// Preserve the standard rows for older months and discover every additional
// valid shift from the selected month's imported and edited entries.
export type ShiftRange = { start: string; end: string };
export const STANDARD_SHIFT_RANGES: ShiftRange[] = [
  {start:"07:30",end:"16:30"},{start:"08:00",end:"17:00"},
  {start:"08:30",end:"17:30"},{start:"09:00",end:"18:00"},
  {start:"10:00",end:"19:00"},{start:"11:00",end:"20:00"},
  {start:"11:30",end:"20:30"},{start:"12:00",end:"21:00"},
];
const validClock = (value:string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export function collectShiftRanges(ranges: Iterable<ShiftRange>): ShiftRange[] {
  const result=new Map<string,ShiftRange>();
  for(const range of [...STANDARD_SHIFT_RANGES,...ranges]){
    if(validClock(range.start)&&validClock(range.end)&&range.start!==range.end)
      result.set(range.start+"-"+range.end,range);
  }
  return [...result.values()].sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end));
}
export function isAutomaticScheduleWfh(start:string,date:string):boolean {
  return ["07:30","11:00","12:00"].includes(start) ||
    (date >= "2026-12-02" && /^\d{4}-\d{2}-\d{2}$/.test(date) && start === "13:00");
}
