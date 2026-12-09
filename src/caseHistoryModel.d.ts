export type CaseHistoryChange={field:string;before:string;after:string};
export type CaseHistoryEvent={id:string;kind:string;at:string;source:string;actor:string;role:string;changes:CaseHistoryChange[];note:string};
export function historicalCaseEvents(row:any):CaseHistoryEvent[];
export function evaluationChanges(old:any,next:any):CaseHistoryChange[];
export function historyWritePatch(old:any,next:any,actor:any,at:string,id:string,kind?:string):Record<string,any>;
export function readCaseEvents(row:any):CaseHistoryEvent[];
export function appealCaseEvents(actions:any):CaseHistoryEvent[];
export function recordedEvaluation(row:any):{evaluator:string;score:string;grade:string};

export type CaseHistorySummary={label:string;kind:"updated"}|{label:string;kind:"values";before:string;after:string;delta?:number}|{label:string;kind:"list";added:string[];removed:string[]}|{label:string;kind:"counts";before:string;after:string;addedCount:number;removedCount:number};
export function summarizeHistoryChange(change:CaseHistoryChange):CaseHistorySummary;
