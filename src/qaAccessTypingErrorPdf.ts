import { jsPDF } from "jspdf";
import { registerTHSarabunNew } from "./THSarabunNew-jsPDF";
import { buildTypingErrorSummary, typingReportDate } from "./qaAccessTypingErrorModel.mjs";
import type { QaTypingChallengeHistoryRecord } from "./qaTypingChallengeHistoryStore";

type Agent = {username:string; displayName?:string; agentName?:string; teamName?:string; team?:string; department?:string};
type Filters = {start?:string;end?:string;team?:string;result?:string};

function dateTime(value: string) {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",dateStyle:"short",timeStyle:"medium",hour12:false}).format(d) : "-";
}

export function downloadTypingErrorPdf(records: QaTypingChallengeHistoryRecord[], agents: Agent[], scope: string, filters: Filters, coverage?: {verifiedCount:number}) {
  const report = buildTypingErrorSummary(records, agents, filters);
  if (!report.scopedCount) { window.alert("ไม่พบประวัติที่ตรงกับตัวกรอง"); return; }
  const doc = new jsPDF({orientation:"landscape",unit:"mm",format:"a4"});
  registerTHSarabunNew(doc as any);
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10, TW = W - 2*M;
  const navy = [23,54,93] as const, pale = [239,244,250] as const;
  let y = 10;
  const font = (size:number,bold=false) => {doc.setFont("THSarabunNew",bold?"bold":"normal");doc.setFontSize(size);};
  const header = () => {
    doc.setFillColor(...navy); doc.roundedRect(M,10,TW,19,2,2,"F");
    doc.setTextColor(255,255,255);font(19,true);doc.text("QA ACCESS CHECK | TYPING ERROR SUMMARY",M+4,17);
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
  header();
  section("ASSIGNED WORDS WITH TYPING ERRORS");
  note("Agents with recorded errors: "+report.users.length+" | แสดงเฉพาะคำหรือประโยคที่กำหนดให้พิมพ์แล้วพบข้อผิดพลาด โดยรวมคำซ้ำของแต่ละ Agent");
  const displayDate = (date:string) => date.split("-").reverse().join("/");
  const actualPeriod=report.firstDate?displayDate(report.firstDate)+" - "+displayDate(report.lastDate):"-";
  note("Records checked: "+report.scopedCount+" | Auto-Pass excluded: "+report.autoPassExcluded+" | Actual History: "+actualPeriod+(report.undatedCount?" | Undated: "+report.undatedCount:""));
  if(coverage)note("Server count verified: "+coverage.verifiedCount+" | All Result statuses | ตรวจนับจากประวัติที่บันทึกไว้ ไม่รวมรอบที่ไม่เคยถูกบันทึก");
  const rows:string[][] = [];
  for(const g of report.users) {
    for(const target of g.targets){
      const dates=target.dates;
      const period=dates.length ? displayDate(dates[0])+(dates.length>1?" - "+displayDate(dates[dates.length-1]):"") : "-";
      rows.push([g.name, target.target, period, target.caseIds.join(", ")||"-"]);
    }
  }
  if(rows.length) table(["Agent","Assigned word / sentence","Date / Date range","Case ID"],[67,112,51,47],rows);
  else note("ไม่พบคำที่พิมพ์ผิดในขอบเขตที่เลือก");
  note("หมายเหตุ: ไม่รวม Auto-Pass | วันที่คือวันที่จบรอบที่พบข้อผิดพลาด | Case ID แสดงเมื่อมีข้อมูล | ประวัติเดิมที่มีจำนวนผิดแต่ไม่มีคำที่พิมพ์จริงยังแสดงคำที่กำหนดได้ตามข้อมูลที่บันทึกไว้");
  const count=doc.getNumberOfPages();
  for(let i=1;i<=count;i++){doc.setPage(i);font(10);doc.setTextColor(100,110,125);doc.text("QA Access Check | Confidential",M,H-5);doc.text("Page "+i+" / "+count,W-M,H-5,{align:"right"});}
  const safe=scope.replace(/[^a-zA-Z0-9ก-๙_-]+/g,"_").slice(0,80)||"History";
  doc.save("QA_Access_Check_Typing_Errors_"+safe+"_"+typingReportDate(new Date().toISOString())+".pdf");
}
