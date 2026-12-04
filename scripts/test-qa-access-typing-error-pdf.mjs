import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";

const root = process.cwd();
const tmp = await fs.mkdtemp(path.join(root, ".qa-access-pdf-"));
const captured = [];
const alerts = [];
globalThis.__qaAccessPdfFixture = captured;
try {
  const outfile = path.join(tmp, "report.mjs");
  await build({
    entryPoints: [path.join(root, "src/qaAccessTypingErrorPdf.ts")],
    outfile, bundle:true, platform:"node", format:"esm", packages:"external",
    plugins:[{name:"capture-pdf-download",setup(builder){
      builder.onResolve({filter:/^jspdf$/},args=>args.namespace==="capture-pdf" ? {path:"jspdf",external:true} : {path:"pdf",namespace:"capture-pdf"});
      builder.onLoad({filter:/.*/,namespace:"capture-pdf"},()=>({
        loader:"js",contents:'import {jsPDF as RealPdf} from "jspdf"; export const jsPDF = function(...args){const doc=new RealPdf(...args);doc.save=name=>globalThis.__qaAccessPdfFixture.push({name,doc});return doc;};'
      }));
    }}]
  });
  const {downloadTypingErrorPdf} = await import(pathToFileURL(outfile).href);
  const records=[
    {id:"record-a",username:"alice",displayName:"Agent Alice",completedAt:"2026-12-03T03:15:00Z",caseIds:["AA350001","AA350002"],word:"correct",result:"Pass",mistakeCount:3,mistakeDetails:[{expected:"correct",typed:"corect"},{expected:"correct",typed:"corect"}]},
    {id:"old-record",username:"alice",displayName:"Agent Alice",completedAt:"2026-12-03T04:00:00Z",word:"อนุญาต",result:"Fail",mistakeCount:1},
    {id:"thai-record",username:"alice",displayName:"Agent Alice",completedAt:"2026-12-03T05:00:00Z",word:"อนุญาต",result:"Timeout",caseIds:["AA350003"],mistakeCount:1,mistakeDetails:[{expected:"อนุญาต",typed:"อนุญาติ"}]},
    {id:"auto-record",username:"alice",displayName:"Agent Alice",completedAt:"2026-12-03T06:00:00Z",caseIds:["AA999999"],word:"auto",result:"Pass",completionMethod:"auto-pass",mistakeCount:99},
    {id:"other-team",username:"bob",displayName:"Agent Bob",completedAt:"2026-12-03T07:00:00Z",caseIds:["AA888888"],word:"other",result:"Fail",mistakeCount:1,mistakeDetails:[{expected:"other",typed:"othre"}]}
  ];
  const agents=[{username:"alice",teamName:"Team One"},{username:"bob",teamName:"Team Two"}];
  downloadTypingErrorPdf(records,agents,"All Agents",{start:"2026-12-03",end:"2026-12-03",team:"Team One",result:"All"},{verifiedCount:records.length});
  assert.equal(alerts.length,0);
  assert.equal(captured.length,1);
  const {name,doc}=captured[0];
  assert.match(name,/^QA_Access_Check_Typing_Errors_.*\.pdf$/);
  assert.equal(doc.getNumberOfPages(),1);
  assert.ok(doc.internal.pageSize.getWidth()>doc.internal.pageSize.getHeight());
  const bytes=new Uint8Array(doc.output("arraybuffer"));
  assert.ok(bytes.length>1000);
  const file=path.join(tmp,"typing-error-fixture.pdf");
  await fs.writeFile(file,bytes);
  const fonts=execFileSync("pdffonts",[file],{encoding:"utf8"});
  assert.match(fonts,/Sarabun/i);
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const parsed=await getDocument({data:bytes.slice()}).promise;
  const pages=[];
  for(let i=1;i<=parsed.numPages;i++){
    const page=await parsed.getPage(i);
    pages.push((await page.getTextContent()).items.map(item=>item.str).join(" "));
  }
  const text=pages.join(" ").replace(/\s+/g," ");
  for(const expected of ["TYPING ERROR SUMMARY","ASSIGNED WORDS WITH TYPING ERRORS","Agent Alice","AA350001","AA350002","AA350003","correct","03/12/2026","Agents with recorded errors: 1","Records checked: 4","Auto-Pass excluded: 1","Server count verified: 5"]) assert.ok(text.includes(expected),expected);
  for(const excluded of ["Agent Bob","AA888888","AA999999","corect","old-record","MOST FREQUENT TYPING ERRORS","Wrong units:","Timeout"]) assert.ok(!text.includes(excluded),excluded);
  assert.equal((text.match(/\bcorrect\b/g)||[]).length,1,"each assigned target appears once");
  globalThis.window = { alert: message => alerts.push(message) };
  downloadTypingErrorPdf(records,agents,"No match",{start:"2026-12-04"});
  assert.equal(captured.length,1);
  assert.equal(alerts.length,1);
  console.log("PASS real QA Access PDF generation, deduplicated assigned words and scoped case references, embedded Thai font, missing history and Auto-Pass exclusions");
  await parsed.destroy();
} finally {
  delete globalThis.__qaAccessPdfFixture;
  delete globalThis.window;
  await fs.rm(tmp,{recursive:true,force:true});
}
