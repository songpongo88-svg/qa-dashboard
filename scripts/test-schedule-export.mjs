import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import * as XLSX from "xlsx";

import { JSDOM } from "jsdom";
const dom = new JSDOM();
globalThis.DOMParser = dom.window.DOMParser;
globalThis.XMLSerializer = dom.window.XMLSerializer;
const root = process.cwd();
const temp = await mkdtemp(path.join(root, ".sch-export-test-"));
try {
  const output = path.join(temp, "schedule-export.mjs");
  await build({
    entryPoints: [path.join(root, "src/scheduleExport.ts")],
    outfile: output, bundle: true, platform: "node", format: "esm",
    packages: "external", logLevel: "silent",
  });
  const { currentScheduleColors, createUploadedScheduleWorkbook, uploadedShiftValue, uploadedScheduleExportFileName, createDisplayedScheduleWorkbook, displayedScheduleExportFileName } =
    await import(pathToFileURL(output).href);
  const records = [
    {
      employeeId: "QA-001", agentName: "Agent Test", nickname: "A",
      section: "Live Chat", date: "2026-10-01",
      shiftCode: "12:00-21:00", shiftStart: "12:00", shiftEnd: "21:00",
      status: "", otText: "19:00-20:00", note: "edited later", manualShift: true,
      excelShiftCode: "09:00-18:00", excelShiftStart: "09:00", excelShiftEnd: "18:00",
      excelStatus: "", excelOtText: "18:00-19:00", excelNote: "OT requested",
      manualOtEdited: true, manualOtText: "19:00-20:00", manualNoteText: "edited later",
    },
    {
      employeeId: "QA-001", agentName: "Agent Test", nickname: "A",
      section: "Live Chat", date: "2026-10-02", shiftCode: "OFF", status: "OFF",
      excelShiftCode: "OFF", excelStatus: "OFF", excelOtText: "", excelNote: "",
    },
    {
      employeeId: "QA-002", agentName: "Another Agent", nickname: "B",
      section: "Live Chat", date: "2026-10-01",
      shiftCode: "08:00-17:00", status: "",
      excelShiftCode: "07:30-16:30", excelOtText: "", excelNote: "",
    },
  ];
  const month = {
    monthKey: "2026-10", sourceFileName: "schedule-original.xlsx",
    sheetName: "October", entries: records, holidayDates: ["2026-10-13"],
    updatedBy: "QA reviewer", updatedAtIso: "2026-11-06T07:00:00Z",
  };
  assert.equal(uploadedShiftValue(records[0]), "09:00-18:00");
  assert.equal(uploadedShiftValue({ manualShift: true, shiftCode: "11:00-20:00" }), "ไม่พบค่ากะต้นฉบับ");
  assert.equal(uploadedScheduleExportFileName(month), "SCH_Uploaded_2026-10.xlsx");

  const wb = createUploadedScheduleWorkbook(month);
  assert.deepEqual(wb.SheetNames, ["Uploaded Schedule", "Uploaded OT Notes", "Export Info"]);
  const bytes = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const reopened = XLSX.read(bytes, { type: "buffer", raw: true });
  const grid = XLSX.utils.sheet_to_json(reopened.Sheets["Uploaded Schedule"], { header: 1, defval: "" });
  assert.equal(grid[5][4], "01/10/2026");
  const byName = new Map(grid.slice(6).map(row => [row[1], row]));
  assert.equal(byName.get("Agent Test")[4], "09:00-18:00");
  assert.equal(byName.get("Agent Test")[5], "OFF");
  assert.equal(byName.get("Another Agent")[4], "07:30-16:30");
  assert.ok(!JSON.stringify(grid).includes("12:00-21:00"), "manual Dashboard edits must not appear as original shifts");
  const noteRows = XLSX.utils.sheet_to_json(reopened.Sheets["Uploaded OT Notes"], { header: 1, defval: "" });
  assert.equal(noteRows.length, 2);
  assert.deepEqual(noteRows[1].slice(4), ["09:00-18:00", "18:00-19:00", "OT requested"]);
  assert.ok(!JSON.stringify(noteRows).includes("edited later"));
  const info = XLSX.utils.sheet_to_json(reopened.Sheets["Export Info"], { header: 1, defval: "" });
  assert.ok(JSON.stringify(info).includes("schedule-original.xlsx"));
  assert.ok(JSON.stringify(info).includes("ไม่ได้เก็บไฟล์ต้นฉบับ"));
  console.log("PASS SCH uploaded Excel export: original baseline, OT/notes, multiple staff, selected month, accurate source limitation");

  // The Excel layout remains unchanged, but this button now exports the
  // processed, edited SCH values that users actually see on the screen.
  const modified = { ...month, entries: records.map((entry, index) => ({
    ...entry, workMode: index === 0 ? "WFH" : index === 2 ? "Workspace" : "",
  })) };
  const displayed = {
    shift: (entry) => entry.status || entry.shiftCode || "",
    workMode: (entry) => entry.status ? "" : entry.workMode || "Workspace",
    ot: (entry) => entry.otText ? `OT ${entry.otText}` : "",
    userDirectory: [{username:"QA-001",agentName:"Agent Test",role:"Admin Live Chat"},{username:"another",displayName:"Another Agent",role:"Senior"}],
  };
  assert.equal(displayedScheduleExportFileName(modified), "SCH_Current_2026-10.xlsx");
  const currentWb = createDisplayedScheduleWorkbook(modified, displayed);
  assert.deepEqual(currentWb.SheetNames, ["Monthly Schedule", "Daily Schedule", "OT & Notes"]);
  const currentBytes = XLSX.write(currentWb, { type: "buffer", bookType: "xlsx" });
  const currentExcel = XLSX.read(currentBytes, { type: "buffer" });
  const currentGrid = XLSX.utils.sheet_to_json(currentExcel.Sheets["Monthly Schedule"], { header: 1, defval: "" });
  assert.deepEqual(currentGrid[5], [...grid[5].slice(0,3),"Role",...grid[5].slice(4)], "current XLSX keeps the calendar layout but labels verified Role");
  assert.equal(currentGrid[6][3],"Admin Live Chat");
  assert.equal(currentGrid[7][3],"Senior");
  assert.deepEqual(currentGrid.slice(6).map(row => row[1]), ["Agent Test", "Another Agent"], "preserve imported employee order, not alphabetical order");
  assert.deepEqual(grid.slice(6).map(row => row[1]), ["Agent Test", "Another Agent"]);
  const currentByName = new Map(currentGrid.slice(6).map(row => [row[1], row]));
  assert.equal(currentByName.get("Agent Test")[4], "12:00-21:00 (WFH)", "manual shift and WFH are exported");
  assert.equal(currentByName.get("Agent Test")[5], "OFF", "OFF after import is exported");
  assert.equal(currentByName.get("Another Agent")[4], "08:00-17:00 (Office)", "legacy Workspace values are displayed as Office");
  assert.ok(!JSON.stringify(currentGrid).includes("07:30-16:30"), "original baseline must not replace the SCH current value");
  const currentNotes = XLSX.utils.sheet_to_json(currentExcel.Sheets["OT & Notes"], { header: 1, defval: "" });
  assert.deepEqual(currentNotes[1].slice(4), ["12:00-21:00 (WFH)", "OT 19:00-20:00", "edited later"]);
  assert.ok(!JSON.stringify(currentNotes).includes("OT requested"), "outdated Excel note must not replace edited SCH note");
  const styleOut=path.join(temp,"styles.mjs");
  await build({entryPoints:[path.join(root,"src/scheduleExcelStyles.ts")],outfile:styleOut,bundle:true,platform:"node",format:"esm",packages:"external",logLevel:"silent"});
  const {styledScheduleBytes,templateScheduleBytes,readScheduleSourceColors}=await import(pathToFileURL(styleOut).href);
  const greenMonth={...modified,entries:modified.entries.map((entry,index)=>({...entry,manualShift:false,sourceFill:index===0?"#FFC7CE":index===1?"#C6EFCE":"#00FF00",sourceFontColor:"#000000"}))};
  const greenBook=createDisplayedScheduleWorkbook(greenMonth,displayed);
  const styled=await styledScheduleBytes(greenBook,currentScheduleColors(greenBook));
  const readback=await readScheduleSourceColors(styled.buffer);
  assert.ok(!readback.get("Monthly Schedule").get("E8")?.fill,"Monthly must have no shift fill");
  assert.ok(!readback.get("Monthly Schedule").get("F7")?.fill,"Monthly OFF must have no shift fill");
  assert.ok(!readback.get("Monthly Schedule").get("E8")?.font,"Monthly must have no explicit shift font color");
  const templateBook=XLSX.utils.book_new();
  const templateSheet=XLSX.utils.aoa_to_sheet([["Title"],[],["Agent","Day","Total"],["A",8,0]]);
  templateSheet.C4={t:"n",f:"B4+1",v:9};
  templateSheet["!merges"]=[XLSX.utils.decode_range("A1:C1")];
  templateSheet["!cols"]=[{wch:32},{wch:11},{wch:11}];
  XLSX.utils.book_append_sheet(templateBook,templateSheet,"Original");
  const templateBytes=XLSX.write(templateBook,{type:"array",bookType:"xlsx"});
  const updated=await templateScheduleBytes(templateBytes,"Original",[{address:"B4",value:9,colors:{fill:"#00FF00",font:"#000000"}}],XLSX.utils.aoa_to_sheet([["Mode"],["Office"]]));
  const reopenedTemplate=XLSX.read(updated,{type:"array",cellStyles:true});
  assert.equal(reopenedTemplate.Sheets.Original.B4.v,9);
  assert.equal(reopenedTemplate.Sheets.Original.C4.f,"B4+1");
  assert.equal(reopenedTemplate.Sheets.Original["!merges"].length,1);
  assert.equal(reopenedTemplate.Sheets["SCH Current Details"].A2.v,"Office");
  assert.equal((await readScheduleSourceColors(updated.buffer)).get("Original").get("B4").fill,"#00FF00");
  console.log("PASS SCH styled export: two green fills, original coordinates, formulas, merges and live detail sheet");
  const daily = XLSX.utils.sheet_to_json(currentExcel.Sheets["Daily Schedule"], {header:1,defval:""});
  assert.equal(daily.length, 1 + 31 * 2);
  assert.deepEqual(daily[1], ["01/10/2026","QA-001","Agent Test","A","Admin Live Chat","12:00-21:00","WFH","OT 19:00-20:00","edited later"]);
  assert.equal(daily[2][6], "Office");
  assert.equal(daily[3][5], "OFF");
  assert.equal(daily[4][5], "");
  assert.equal(daily[4][8], "ไม่พบข้อมูลกะใน SCH");
  assert.equal(daily.at(-1)[0], "31/10/2026");
  assert.equal(daily[0][4], "Role");
  assert.equal(daily[2][4], "Senior");
  assert.equal(currentNotes[1][2], "Admin Live Chat");
  assert.ok(!readback.get("Daily Schedule").get("F3")?.fill, "Daily must have no shift fill");
  assert.ok(!readback.get("Daily Schedule").get("F3")?.font, "Daily must have no explicit shift font color");
  const unknown = createDisplayedScheduleWorkbook(modified,{...displayed,userDirectory:[]});
  assert.equal(XLSX.utils.sheet_to_json(unknown.Sheets["Daily Schedule"],{header:1})[1][4],"");
  const namePriority = createDisplayedScheduleWorkbook(modified,{...displayed,userDirectory:[{username:"QA-001",agentName:"Wrong Person",role:"Senior"},{username:"agent",displayName:"Agent Test",role:"Admin Live Chat"}]});
  assert.equal(XLSX.utils.sheet_to_json(namePriority.Sheets["Daily Schedule"],{header:1})[1][4],"Admin Live Chat");
  const near = createDisplayedScheduleWorkbook(modified,{...displayed,userDirectory:[{username:"agent",displayName:"Agent Tesst",role:"Admin Live Chat"}]});
  assert.equal(XLSX.utils.sheet_to_json(near.Sheets["Daily Schedule"],{header:1})[1][4],"Admin Live Chat");
  const conflict = createDisplayedScheduleWorkbook(modified,{...displayed,userDirectory:[{username:"x",agentName:"Agent Test",role:"Senior"},{username:"y",agentName:"Agent Test",role:"Admin Live Chat"}]});
  assert.equal(XLSX.utils.sheet_to_json(conflict.Sheets["Daily Schedule"],{header:1})[1][4],"");
  const outside = {...modified, entries:[...modified.entries,{...records[0],date:"2026-11-01",agentName:"Outside month",employeeId:"OUT"}]};
  const outsideBook = createDisplayedScheduleWorkbook(outside, displayed);
  assert.ok(!JSON.stringify(XLSX.utils.sheet_to_json(outsideBook.Sheets["Daily Schedule"],{header:1})).includes("Outside month"));
  assert.equal(outsideBook.SheetNames.length,3);
  const cleared = createDisplayedScheduleWorkbook(modified,{...displayed,ot:()=>""});
  assert.equal(XLSX.utils.sheet_to_json(cleared.Sheets["Daily Schedule"],{header:1,defval:""})[1][7],"");
  assert.equal(XLSX.utils.sheet_to_json(cleared.Sheets["OT & Notes"],{header:1,defval:""})[1][5],"");
  const rangesOutput = path.join(temp,"schedule-shift-ranges.mjs");
  await build({entryPoints:[path.join(root,"src/scheduleShiftRanges.ts")],outfile:rangesOutput,bundle:true,platform:"node",format:"esm",logLevel:"silent"});
  const {collectShiftRanges,isAutomaticScheduleWfh} = await import(pathToFileURL(rangesOutput).href);
  const late = {start:"13:00",end:"22:00"};
  const discovered = collectShiftRanges([late,late,{start:"13:00",end:"21:30"},{start:"14:00",end:"23:00"},{start:"99:00",end:"22:00"}]);
  assert.equal(discovered.filter(s=>s.start==="13:00").length,2);
  assert.deepEqual(discovered.slice(-3),[{start:"13:00",end:"21:30"},late,{start:"14:00",end:"23:00"}]);
  assert.ok(!collectShiftRanges([]).some(s=>s.start==="13:00"));
  assert.equal(isAutomaticScheduleWfh("13:00","2026-12-01"),false);
  assert.equal(isAutomaticScheduleWfh("13:00","2026-12-02"),true);
  assert.equal(isAutomaticScheduleWfh("09:00","2026-12-02"),false);
  assert.equal(isAutomaticScheduleWfh("12:00","2026-11-01"),true);
  const december={...month,monthKey:"2026-12",entries:[{...records[0],date:"2026-12-02",shiftCode:"13:00-22:00",shiftStart:"13:00",shiftEnd:"22:00",workMode:"WFH"}]};
  const decGrid=XLSX.utils.sheet_to_json(createDisplayedScheduleWorkbook(december,displayed).Sheets["Monthly Schedule"],{header:1,defval:""});
  assert.equal(decGrid[6][5],"13:00-22:00 (WFH)");
    const source = await readFile(path.join(root, "src/ScheduleMockup.tsx"), "utf8");
  assert.match(source,/shiftRanges\.map\(\(shift\) =>/);
  assert.ok(source.includes("base?.shiftStart === shift.start && base?.shiftEnd === shift.end"));
  assert.ok(source.includes("editOptions.filter"));
  assert.ok(source.includes("isAutomaticScheduleWfh(parsed.shiftStart, date)"));
  console.log("PASS SCH dynamic ranges: late and nonstandard shifts, deduplication, exact headcount range, date-scoped WFH, December export");
  assert.match(source, /createDisplayedScheduleWorkbook\(month,\s*\{/);
  assert.match(source, /shift:\s*\(entry\)\s*=>\s*scheduleCellLabel\(entry\)/);
  assert.match(source, /isWfhEntry\(entry\)/);
  assert.match(source, /scheduleOtLabel\(entry\)/);
  assert.match(source, /Export SCH Excel/);
  assert.ok(source.includes("const source = template;"), "normal export must never reuse cached source workbook");
  assert.ok(!source.includes("const source = template ||"), "source preservation must be explicit");
  assert.ok(source.includes('isWfhEntry(entry) ? "WFH" : "Office"'));
  assert.ok(source.includes('entry.workModeOverride === "Workspace"'), "keep legacy stored override compatible");
  assert.ok(source.includes("cell?.s?.fgColor?.rgb"), "read flat SheetJS fill styles");
  console.log("PASS SCH current-view export: processed shifts, WFH, Office, OFF, edited OT/notes, source order and screen-format integration");
} finally {
  await rm(temp, { recursive: true, force: true });
}
