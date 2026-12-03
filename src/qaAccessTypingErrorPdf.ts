import { jsPDF } from "jspdf";
import { registerTHSarabunNew } from "./THSarabunNew-jsPDF";
import { buildTypingErrorReport, typingReportDate, typingDifference } from "./qaAccessTypingErrorModel.mjs";
import type { QaTypingChallengeHistoryRecord } from "./qaTypingChallengeHistoryStore";

type Agent = {username:string; displayName?:string; agentName?:string; teamName?:string; team?:string; department?:string};
type Filters = {start?:string;end?:string;team?:string;result?:string};

function dateTime(value: string) {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",dateStyle:"short",timeStyle:"medium",hour12:false}).format(d) : "-";
}

export function downloadTypingErrorPdf(records: QaTypingChallengeHistoryRecord[], agents: Agent[], scope: string, filters: Filters) {
  const report = buildTypingErrorReport(records, agents, filters);
  if (!report.scopedCount) { window.alert("ไม่พบประวัติที่ตรงกับตัวกรอง"); return; }
  const doc = new jsPDF({orientation:"landscape",unit:"mm",format:"a4"});
  registerTHSarabunNew(doc as any);
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10, TW = W - 2*M;
  const navy = [23,54,93] as const, pale = [239,244,250] as const;
  let y = 10;
  const font = (size:number,bold=false) => {doc.setFont("THSarabunNew",bold?"bold":"normal");doc.setFontSize(size);};
  const header = () => {
    doc.setFillColor(...navy); doc.roundedRect(M,10,TW,19,2,2,"F");
    doc.setTextColor(255,255,255);font(19,true);doc.text("QA ACCESS CHECK | TYPING ERROR ANALYSIS",M+4,17);
    font(11);doc.text("Robinhood Delivery • Quality Assurance",M+4,23);
    doc.text("Generated: "+dateTime(new Date().toISOString()),W-M-4,23,{align:"right"});
    y=34;
    doc.setTextColor(45,55,70);font(12);
    const scopeText = "User: "+scope+" | Team: "+(filters.team && filters.team!=="all"?filters.team:"All Teams")+" | Result: "+(filters.result||"All");
    const lines=doc.splitTextToSize(scopeText,TW);
    doc.text(lines,M,y);y+=lines.length*4.8;
    doc.text("Period: "+(filters.start||"All dates")+" – "+(filters.end||"All dates")+" (Asia/Bangkok)",M,y);y+=6;
  };
  const newPage=()=>{doc.addPage();header();};
  const ensure=(height:number)=>{if(y+height>H-13)newPage();};
  const section=(label:string)=>{ensure(12);doc.setFillColor(...navy);doc.rect(M,y,TW,7,"F");font(13,true);doc.setTextColor(255,255,255);doc.text(label,M+3,y+4.8);y+=9;};
  const note=(value:string)=>{font(12);doc.setTextColor(60,70,85);const lines=doc.splitTextToSize(value,TW-3);for(const line of lines){ensure(5);doc.text(line,M,y+3.5);y+=4.5;}y+=2;};
  const table=(heads:string[], widths:number[], rows:string[][], wrongIndex=-1) => {
    const drawHead=()=>{font(12,true);let x=M;heads.forEach((h,i)=>{doc.setFillColor(...pale);doc.setDrawColor(205,215,228);doc.rect(x,y,widths[i],7,"FD");doc.setTextColor(...navy);doc.text(h,x+2,y+4.9);x+=widths[i];});y+=7;};
    ensure(15);drawHead();
    for(const row of rows){
      font(12);
      const lineSets=row.map((value,i)=>doc.splitTextToSize(String(value??"-"),widths[i]-4) as string[]);
      const max=Math.max(1,...lineSets.map(a=>a.length));
      let at=0;
      while(at<max){
        if(y+8>H-13){newPage();drawHead();}
        const take=Math.max(1,Math.min(max-at,Math.floor((H-13-y-3)/4.5)));
        const height=take*4.5+3;
        let x=M;
        font(12);
        for(let i=0;i<widths.length;i++){
          doc.setFillColor(255,255,255);doc.setDrawColor(210,220,230);doc.rect(x,y,widths[i],height,"FD");
          if(i===wrongIndex)doc.setTextColor(170,38,48);else doc.setTextColor(33,45,60);
          const chunk=lineSets[i].slice(at,at+take);
          chunk.forEach((line,j)=>doc.text(line,x+2,y+4.7+j*4.5));
          x+=widths[i];
        }
        y+=height;at+=take;
      }
    }
    y+=4;
  };
  const comparison = (correct:string,typed:string|null,side:"expected"|"typed") => {
    const original=side==="expected"?correct:typed;
    if(original===null)return "ไม่พบข้อมูลคำที่พิมพ์จริง";
    if(typed===null)return original||"(ว่าง)";
    const spans=typingDifference(correct,typed);
    if(!spans.length)return original||"(ว่าง)";
    const excerpt=spans.map(span=>JSON.stringify(span[side])).join(" / ");
    return (original||"(ว่าง)")+"\nจุดต่าง: "+excerpt;
  };
  header();
  section("01 | REPORT OVERVIEW");
  note("Users: "+report.users.length+"   |   Attempts: "+report.attempts+"   |   Wrong units: "+report.errors+"   |   Recorded details: "+report.captured+"   |   Details unavailable: "+report.missing+"   |   Unique error pairs: "+report.unique);
  note("Auto-Pass excluded: "+report.autoPassExcluded+" | Counts reflect recorded incorrect words or sentence rounds, not inferred spelling errors. Sentence difference spans are comparisons only; full recorded text is retained. Date/time is attempt completion. Multiple linked cases do not multiply counts.");
  note("Source: currently loaded QA Access Check History (up to 1,500 records). A missing detail is not a zero error and cannot be reconstructed.");
  table(["Agent / Username","Team","Attempts","Wrong units","Recorded","Unavailable","Unique pairs"],[76,46,30,35,30,32,28],report.users.map(g=>[g.name+" (@"+g.username+")",g.team||"-",String(g.attempts),String(g.errors),String(g.captured),String(g.missing),String(g.pairs.length)]));
  if(!report.users.length)note("No manually typed attempts in the selected records.");
  for(const g of report.users){
    newPage();
    section("02 | INDIVIDUAL TYPING ERROR DETAIL");
    note(g.name+" (@"+g.username+") | Team: "+(g.team||"-")+" | Attempts: "+g.attempts+" | Wrong units: "+g.errors+" | Recorded: "+g.captured+" | Unavailable: "+g.missing);
    if(g.rows.length){
      table(["Date / Time","Case ID / History ID","Correct word / sentence","Typed word / sentence","Count","Result"],[37,51,73,73,19,24],
        g.rows.map(r=>[dateTime(r.date),r.reference,comparison(r.correct,r.typed,"expected"),comparison(r.correct,r.typed,"typed"),String(r.count),r.result]),3);
    } else note("No recorded wrong units.");
    section("03 | MOST FREQUENT TYPING ERRORS");
    if(g.pairs.length) table(["Correct word / sentence","Typed word / sentence","Count"],[125,125,27],g.pairs.map(p=>[comparison(p.correct,p.typed,"expected"),comparison(p.correct,p.typed,"typed"),String(p.count)]),1);
    else note("No recorded error pairs available for coaching.");
    if(g.pairs.length)note("Coaching Focus: ทบทวนคำหรือประโยคที่พิมพ์ผิดบ่อยที่สุดตามตาราง (ไม่นับข้อมูลที่ไม่มีคำผิดจริง)");
  }
  const count=doc.getNumberOfPages();
  for(let i=1;i<=count;i++){doc.setPage(i);font(10);doc.setTextColor(100,110,125);doc.text("QA Access Check | Confidential",M,H-5);doc.text("Page "+i+" / "+count,W-M,H-5,{align:"right"});}
  const safe=scope.replace(/[^a-zA-Z0-9ก-๙_-]+/g,"_").slice(0,80)||"History";
  doc.save("QA_Access_Check_Typing_Errors_"+safe+"_"+typingReportDate(new Date().toISOString())+".pdf");
}
