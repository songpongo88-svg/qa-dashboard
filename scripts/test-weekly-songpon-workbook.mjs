import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import JSZip from "jszip";
import {JSDOM} from "jsdom";
import ts from "typescript";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const tmp=fs.mkdtempSync(path.join(root,".songpon-test-"));
try{
  const input=fs.readFileSync(path.join(root,"src/weeklySongponWorkbook.ts"),"utf8");
  const file=path.join(tmp,"export.mjs");
  fs.writeFileSync(file,ts.transpileModule(input,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,esModuleInterop:true}}).outputText);
  // Importing in Node (without any browser globals) must not throw.
  const {fillSongponWorkbook}=await import(pathToFileURL(file).href);
  const dom=new JSDOM("");
  globalThis.DOMParser=dom.window.DOMParser;
  globalThis.XMLSerializer=dom.window.XMLSerializer;
  const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const zip=new JSZip();
  zip.file("xl/workbook.xml",'<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Weekly Input" sheetId="1" r:id="rId5"/><sheet name="KPI Target" sheetId="2" r:id="rId6"/></sheets></workbook>');
  zip.file("xl/_rels/workbook.xml.rels",'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Target="worksheets/sheet1.xml"/><Relationship Id="rId6" Target="worksheets/sheet2.xml"/></Relationships>');
  zip.file("xl/styles.xml",'<styleSheet xmlns="'+ns+'"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="0" fillId="3" fontId="2" borderId="1"/></cellXfs></styleSheet>');
  const fixture='<worksheet xmlns="'+ns+'"><sheetData><row r="23"><c r="G23" s="1"><v>99</v></c></row><row r="24"><c r="G24" s="1"/><c r="H24" s="1"/><c r="I24"><f>H24-G24</f><v>0</v></c><c r="J24" s="1"/></row><row r="25"><c r="G25" s="1"/></row><row r="162"><c r="E162" s="1"/></row><row r="178"><c r="C178" s="1"/><c r="F178" s="1"/></row><row r="214"><c r="C214" s="1"><v>32</v></c><c r="D214" s="1"><v>201</v></c><c r="F214" s="1"/></row></sheetData></worksheet>';
  zip.file("xl/worksheets/sheet1.xml",fixture);zip.file("xl/worksheets/sheet2.xml","<untouched>target data</untouched>");zip.file("xl/sharedStrings.xml","<untouched>shared strings</untouched>");
  const bytes=await zip.generateAsync({type:"arraybuffer"});
  const out=await fillSongponWorkbook(bytes,[{address:"G24",value:.85,percentage:true},{address:"H24",value:.9,percentage:true},{address:"J24",value:.875,percentage:true},{address:"G25",value:0},{address:"E162",value:.81,percentage:true},{address:"C178",value:"Scheduled HC"},{address:"F178",value:9},{address:"F214",value:.88,percentage:true}]);
  const result=await JSZip.loadAsync(await out.arrayBuffer());
  for(const name of ["xl/workbook.xml","xl/_rels/workbook.xml.rels","xl/worksheets/sheet2.xml","xl/sharedStrings.xml"])assert.equal(await result.file(name).async("string"),await zip.file(name).async("string"),name+" must be unchanged");
  const d=new DOMParser().parseFromString(await result.file("xl/worksheets/sheet1.xml").async("string"),"application/xml");
  const cells=new Map(Array.from(d.getElementsByTagNameNS("*","c")).map(c=>[c.getAttribute("r"),c]));
  const val=a=>cells.get(a).getElementsByTagNameNS("*","v")[0]?.textContent;
  assert.equal(val("G23"),"99"); assert.equal(val("G24"),"0.85");assert.equal(val("H24"),"0.9");assert.equal(val("J24"),"0.875");assert.equal(val("G25"),"0");
  assert.equal(cells.get("I24").getElementsByTagNameNS("*","f")[0].textContent,"H24-G24");
  assert.equal(val("C214"),"32");assert.equal(val("D214"),"201");assert.equal(val("F214"),"0.88");assert.equal(cells.get("C178").getElementsByTagNameNS("*","t")[0].textContent,"Scheduled HC");
  const styles=new DOMParser().parseFromString(await result.file("xl/styles.xml").async("string"),"application/xml");
  const xfs=Array.from(styles.getElementsByTagNameNS("*","cellXfs")[0].children);
  const pct=xfs[Number(cells.get("G24").getAttribute("s"))];assert.equal(pct.getAttribute("numFmtId"),"10");assert.equal(pct.getAttribute("fillId"),"3");assert.equal(pct.getAttribute("fontId"),"2");assert.equal(pct.getAttribute("borderId"),"1");
  assert.equal(cells.get("G23").getAttribute("s"),"1");
  await assert.rejects(fillSongponWorkbook(bytes,[{address:"G23",value:123}]),/นอกขอบเขต/);
  await assert.rejects(fillSongponWorkbook(bytes,[{address:"G26",value:123}]),/ไม่พบช่องกรอก/);
  await assert.rejects(fillSongponWorkbook(bytes,[{address:"G24",value:Infinity}]),/Invalid number/);
  console.log("Weekly Songpon workbook regression passed: allowed cells, zero, percentage style, other PIC, formulas, other sheets, import without DOM.");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

// The weekly report is its own permission-gated workspace, not a Report Center subpage.
const appSource=fs.readFileSync(path.join(root,"src/App.tsx"),"utf8");
const reportSource=fs.readFileSync(path.join(root,"src/ReportCenterMockup.tsx"),"utf8");
const weeklySource=fs.readFileSync(path.join(root,"src/WeeklySongponReview.tsx"),"utf8");
assert.ok(appSource.includes('| "weekly-operations"'));
assert.ok(appSource.includes('key: "weekly-operations", label: "Weekly Operations Review"'));
assert.ok(appSource.includes('tab === "weekly-operations" && !weeklyOperationsAllowed'));
assert.ok(appSource.includes('activeTab === "weekly-operations" && weeklyOperationsAllowed'));
assert.ok(appSource.includes('reportCenterAllowed && analyticsAllowed && analyticsExportAllowed && analyticsAllAgentsAllowed && analyticsAllTeamsAllowed && roleScopedAgentNames.length === 0'));
assert.ok(!reportSource.includes('WeeklySongponReview'));
assert.ok(weeklySource.includes('loadCanonicalReportData()'));
assert.ok(!weeklySource.includes('← Report Center'));
for(const tab of ["Weekly Overview","Quality Assurance","Workforce Management","Data Sources","Report Center"])assert.ok(weeklySource.includes(tab));
console.log("Standalone Weekly Operations route, navigation and permissions passed");
