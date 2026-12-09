export function recordingKind(call: any): string;
export function audioCaseMetadata(row: any, rawCaseId: string): { date:string;agent:string;caseId:string;intent:string;month:string };
export function audioFilename(meta: ReturnType<typeof audioCaseMetadata>, call:any, sequence:number): string;
export function namedRecordingCalls<T extends { recordingName?: string }>(row:any, calls:readonly T[]): T[];
