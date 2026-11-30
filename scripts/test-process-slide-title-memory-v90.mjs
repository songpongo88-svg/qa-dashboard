import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {processSlideMultiSelectPatch} from "../build/processSlideMultiSelectPatch.js";
import {effectiveSlideTitle,slideTitleOverridePayload,slideTitleKey}
  from "../src/lib/processSlideTitleMemory.mjs";

const original={slideTitles:Array.from({length:65},(_,index)=>"Slide "+(index+1))};
assert.equal(effectiveSlideTitle(original,44),"Slide 44");
assert.equal(effectiveSlideTitle({ ...original,slideTitleOverrides:{"44":"การยืนยันตัวตนร้านค้า (Merchant)"}},44),"การยืนยันตัวตนร้านค้า (Merchant)");
assert.equal(effectiveSlideTitle({ ...original,slideTitleOverrides:{"44":"ชื่อใหม่"}},45),"Slide 45");
assert.deepEqual(slideTitleOverridePayload(44,"  Merchant Verify  "),{slideTitleOverrides:{"44":"Merchant Verify"}});
assert.notDeepEqual(slideTitleKey("process-version-a",44),slideTitleKey("process-version-b",44));
assert.notDeepEqual(slideTitleKey("process-version-a",44),slideTitleKey("process-version-a",45));
assert.throws(()=>slideTitleOverridePayload(0,"invalid"));
assert.throws(()=>slideTitleOverridePayload(44,"   "));
const src=readFileSync(new URL("../src/processLibrary.tsx",import.meta.url),"utf8");
assert.match(src,/process-slide-title-persistence-v90/);
assert.match(src,/effectiveSlideTitle\(row, index \+ 1\)/);
assert.match(src,/slideTitleOverridePayload\(slideNumber,cleanTitle\),\{merge:true\}/);
assert.match(src,/titleDraftsV90\.current\.get\(slideTitleKey\(active\.id,slideNumber\)\)/);
assert.match(src,/titleSaveStateV90\.status==="error"/);
assert.doesNotMatch(src,/Backfill custom titles already stored in the current case into the Process Version/);
assert.doesNotMatch(src,/Repair titles from the submitted cases that originally introduced the custom names/);
console.log("PASS Process slide names: per-version, per-slide overrides, optimistic reselect, error feedback, no stale case title repair");

const transformed=processSlideMultiSelectPatch().transform(src,"/src/processLibrary.tsx").code;
assert.match(transformed,/return \{ \.\.\.\(existing \|\| fromVersion\(active, slideNumber, title\)\), slideTitle: title, step: title \};/);
assert.match(transformed,/\.\.\.previewMeta, slideTitle: title, step: title/);
assert.doesNotMatch(transformed,/fromVersion\(active, slideNumber, options\[0\]/);
assert.match(src,/return \{ slideNumber, title: originalTitle, isCustom:/);
const titles=Array.from({length:114},(_,i)=>"Slide "+(i+1));
titles[79]="การยืนยันตัวตนไรเดอร์ (Rider Verify)";
titles[97]="14. ระบบยิงงานไกลเกิน 8 กม.";
const active={id:"test-version",slideTitles:titles};
const parsedRefs=[{versionId:active.id,slideNumber:98,slideTitle:titles[97],step:"ข้อ 14"}];
const start=transformed.indexOf("const existingBySlide = new Map(parsedRefs.filter");
const end=transformed.indexOf("                  writeRefs(",start);
assert.ok(start>=0&&end>start);
const choose=Function("parsedRefs","active","pickerSlideNumbers","titleDraftsV90","slideTitleKey","fromVersion",transformed.slice(start,end)+"\nreturn selectedForActive;");
const fromVersion=(version,slideNumber,step)=>({versionId:version.id,slideNumber,slideTitle:version.slideTitles[slideNumber-1],step});
const titleDraftsV90={current:new Map()}; // Mirror the production React useRef<Map> shape.
const selected=choose(parsedRefs,active,[80,98],titleDraftsV90,slideTitleKey,fromVersion);
assert.deepEqual(selected.map(r=>[r.slideNumber,r.slideTitle,r.step]),[[80,titles[79],titles[79]],[98,titles[97],titles[97]]]);
assert.equal(parsedRefs[0].step,"ข้อ 14","saved input is not mutated");
// An optimistic rename must take priority over the imported or stale case title.
const renamed="ชื่อที่แก้ไขล่าสุด";
titleDraftsV90.current.set(slideTitleKey(active.id,98),renamed);
const renamedSelection=choose(parsedRefs,active,[80,98],titleDraftsV90,slideTitleKey,fromVersion);
assert.deepEqual(renamedSelection.map(r=>[r.slideNumber,r.slideTitle,r.step]),[[80,titles[79],titles[79]],[98,renamed,renamed]]);
assert.equal(parsedRefs[0].step,"ข้อ 14");
assert.equal(active.slideTitles[97],titles[97]);
console.log("PASS Process selected slides: full title for 80 and 98, stale Step repaired only on selection, original refs unchanged");
