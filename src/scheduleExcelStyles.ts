import JSZip from "jszip";
import * as XLSX from "xlsx";
import type { ScheduleColors } from "./scheduleAppearance";

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const parse = (xml: string) => {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw Error("Invalid Excel XML");
  return doc;
};
const serialize = (doc: Document) => new XMLSerializer().serializeToString(doc);
const children = (node: Element, name: string) => Array.from(node.children).filter(c => c.localName === name);
const one = (node: Document | Element, name: string) => Array.from(node.getElementsByTagNameNS("*",name))[0];
const read = async (zip: JSZip, path: string) => {
  const file = zip.file(path);
  if (!file) throw Error("Missing workbook component: " + path);
  return parse(await file.async("string"));
};
const el = (doc: Document, name: string, attrs: Record<string,string> = {}, ns=NS) => {
  const e = doc.createElementNS(ns,name);
  for (const [k,v] of Object.entries(attrs)) e.setAttribute(k,v);
  return e;
};
const rgb = (v?: string) => /^#[0-9a-f]{6}$/i.test(v || "") ? "FF" + v!.slice(1).toUpperCase() : "";
const fromRgb = (v: string | null | undefined) => v && /^[0-9a-f]{6,8}$/i.test(v) ? "#" + v.slice(-6).toUpperCase() : "";
const pathOf = (target: string) => target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//,"");
async function workbookSheets(zip: JSZip) {
  const wb = await read(zip,"xl/workbook.xml");
  const rels = await read(zip,"xl/_rels/workbook.xml.rels");
  const targets = new Map(Array.from(rels.documentElement.children).map(r => [r.getAttribute("Id"),r.getAttribute("Target") || ""]));
  const paths = new Map<string,string>();
  for (const sheet of Array.from(wb.getElementsByTagNameNS("*","sheet"))) {
    const target = targets.get(sheet.getAttributeNS(REL,"id") || sheet.getAttribute("r:id"));
    if (target) paths.set(sheet.getAttribute("name") || "",pathOf(target));
  }
  return {wb,rels,paths};
}

/** Read workbook metadata only: do not inflate or parse worksheet XML. */
export async function readScheduleSheetIndex(bytes: ArrayBuffer) {
  const zip = await JSZip.loadAsync(bytes);
  const wb = await read(zip,"xl/workbook.xml");
  return Array.from(wb.getElementsByTagNameNS("*","sheet")).map(sheet => ({
    name: sheet.getAttribute("name") || "",
    hidden: ["hidden", "veryHidden"].includes(sheet.getAttribute("state") || ""),
  })).filter(sheet => sheet.name);
}

/** Read explicit RGB font/fill values that the community SheetJS reader omits. */
export async function readScheduleSourceColors(bytes: ArrayBuffer, selectedSheets?: readonly string[]) {
  const result = new Map<string,Map<string,ScheduleColors>>();
  const zip = await JSZip.loadAsync(bytes);
  const {paths} = await workbookSheets(zip);
  const styles = await read(zip,"xl/styles.xml");
  const fonts = children(one(styles,"fonts"),"font"), fills = children(one(styles,"fills"),"fill");
  const xfs = children(one(styles,"cellXfs"),"xf");
  const selected = selectedSheets ? new Set(selectedSheets) : null;
  for (const [name,path] of paths) {
    if (selected && !selected.has(name)) continue;
    const sheet = await read(zip,path);
    const map = new Map<string,ScheduleColors>();
    for (const c of Array.from(sheet.getElementsByTagNameNS("*","c"))) {
      const xf = xfs[Number(c.getAttribute("s") || 0)];
      if (!xf) continue;
      const fill = fills[Number(xf.getAttribute("fillId") || 0)];
      const font = fonts[Number(xf.getAttribute("fontId") || 0)];
      const pat = fill && one(fill,"patternFill");
      const bg = pat && pat.getAttribute("patternType") === "solid" ? fromRgb(one(pat,"fgColor")?.getAttribute("rgb")) : "";
      const fg = font && fromRgb(one(font,"color")?.getAttribute("rgb"));
      if (bg || fg) map.set(c.getAttribute("r") || "",{fill:bg || undefined,font:fg || undefined});
    }
    result.set(name,map);
  }
  return result;
}

function styleEditor(doc: Document) {
  const fills = one(doc,"fills"), fonts = one(doc,"fonts"), xfs = one(doc,"cellXfs");
  if (!fills || !fonts || !xfs) throw Error("Workbook style tables unavailable");
  const cache = new Map<string,string>();
  const append = (parent: Element, item: Element) => {
    const index = parent.children.length;
    parent.appendChild(item);
    parent.setAttribute("count",String(parent.children.length));
    return String(index);
  };
  return (cell: Element, colors: ScheduleColors) => {
    const fill = rgb(colors.fill), font = rgb(colors.font);
    if (!fill && !font) return;
    const base = cell.getAttribute("s") || "0";
    const key = base + "|" + fill + "|" + font;
    let id = cache.get(key);
    if (id === undefined) {
      const original = children(xfs,"xf")[Number(base)];
      if (!original) throw Error("Invalid original cell style");
      const xf = original.cloneNode(true) as Element;
      if (fill) {
        const f = el(doc,"fill"), p = el(doc,"patternFill",{patternType:"solid"});
        p.appendChild(el(doc,"fgColor",{rgb:fill}));
        p.appendChild(el(doc,"bgColor",{indexed:"64"}));
        f.appendChild(p);
        xf.setAttribute("fillId",append(fills,f));
        xf.setAttribute("applyFill","1");
      }
      if (font) {
        const originalFont = children(fonts,"font")[Number(xf.getAttribute("fontId") || 0)];
        const f = originalFont ? originalFont.cloneNode(true) as Element : el(doc,"font");
        const old = one(f,"color");
        if (old) old.replaceWith(el(doc,"color",{rgb:font}));
        else f.appendChild(el(doc,"color",{rgb:font}));
        xf.setAttribute("fontId",append(fonts,f));
        xf.setAttribute("applyFont","1");
      }
      id = append(xfs,xf);
      cache.set(key,id);
    }
    cell.setAttribute("s",id);
  };
}

export async function styledScheduleBytes(workbook: XLSX.WorkBook, colors: Map<string,ScheduleColors>) {
  const zip = await JSZip.loadAsync(XLSX.write(workbook,{type:"array",bookType:"xlsx",compression:true}));
  const {paths} = await workbookSheets(zip);
  const monthlyName = paths.has("Monthly Schedule") ? "Monthly Schedule" : "Current Schedule";
  if (!paths.has(monthlyName)) throw Error("Missing Monthly Schedule");
  const styles = await read(zip,"xl/styles.xml");
  const apply = styleEditor(styles);
  for (const name of [monthlyName, "Daily Schedule"]) {
    const path = paths.get(name);
    if (!path) continue;
    const sheet = await read(zip,path);
    for (const cell of Array.from(sheet.getElementsByTagNameNS("*","c"))) {
      const address = cell.getAttribute("r") || "";
      const color = colors.get(name === monthlyName ? address : `${name}!${address}`);
      if (color) apply(cell,color);
    }
    zip.file(path,serialize(sheet));
  }
  zip.file("xl/styles.xml",serialize(styles));
  return zip.generateAsync({type:"uint8array",compression:"DEFLATE"});
}

export type TemplateCellUpdate = {address:string; value?:string|number; colors?:ScheduleColors};
export async function templateScheduleBytes(bytes: ArrayBuffer, sheetName: string, updates: TemplateCellUpdate[], details: XLSX.WorkSheet) {
  const zip = await JSZip.loadAsync(bytes);
  const {wb,rels,paths} = await workbookSheets(zip);
  const path = paths.get(sheetName);
  if (!path) throw Error("Selected source sheet not found");
  const sheet = await read(zip,path), styles = await read(zip,"xl/styles.xml");
  const apply = styleEditor(styles);
  const cells = new Map(Array.from(sheet.getElementsByTagNameNS("*","c")).map(c=>[c.getAttribute("r"),c]));
  const rows = new Map(Array.from(sheet.getElementsByTagNameNS("*","row")).map(r=>[Number(r.getAttribute("r")),r]));
  for (const update of updates) {
    let c = cells.get(update.address);
    if (!c) {
      const pos = XLSX.utils.decode_cell(update.address), row = rows.get(pos.r+1);
      if (!row) throw Error("Missing original row "+update.address);
      c = el(sheet,"c",{r:update.address});
      const following = children(row,"c").find(other=>XLSX.utils.decode_cell(other.getAttribute("r") || "A1").c > pos.c);
      row.insertBefore(c,following || null);
    }
    if (update.value !== undefined) {
      if (one(c,"f")) throw Error("Refusing to replace original formula at "+update.address);
      for (const child of Array.from(c.children)) if (["v","is"].includes(child.localName)) child.remove();
      if (typeof update.value === "number") {
        c.setAttribute("t","n");
        const v = el(sheet,"v"); v.textContent=String(update.value); c.appendChild(v);
      } else {
        c.setAttribute("t","inlineStr");
        const inline = el(sheet,"is"), t = el(sheet,"t");
        t.textContent=update.value; inline.appendChild(t); c.appendChild(inline);
      }
    }
    if (update.colors) apply(c,update.colors);
  }
  zip.file(path,serialize(sheet));
  zip.file("xl/styles.xml",serialize(styles));
  // Preserve the source worksheet coordinates and formulas; force recalculation.
  const calc = one(wb,"calcPr");
  if (calc) {calc.setAttribute("fullCalcOnLoad","1");calc.setAttribute("forceFullCalc","1");calc.setAttribute("calcMode","auto");}
  // Append live mode/OT/note details without inserting any columns in the source.
  const detailsBook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(detailsBook,details,"Details");
  const detailsZip = await JSZip.loadAsync(XLSX.write(detailsBook,{type:"array",bookType:"xlsx",bookSST:false}));
  const detailXml = await read(detailsZip,"xl/worksheets/sheet1.xml");
  for (const c of Array.from(detailXml.getElementsByTagNameNS("*","c"))) c.removeAttribute("s");
  let detailName = "SCH Current Details", n=2;
  while (paths.has(detailName)) detailName="SCH Current Details "+n++;
  let detailPath="xl/worksheets/schCurrentDetails.xml", i=2;
  while (zip.file(detailPath)) detailPath="xl/worksheets/schCurrentDetails"+i+++".xml";
  let rid="rIdSchCurrentDetails", j=2;
  const ids = new Set(Array.from(rels.documentElement.children).map(r=>r.getAttribute("Id")));
  while(ids.has(rid)) rid="rIdSchCurrentDetails"+j++;
  const sheets = one(wb,"sheets");
  const sid = Math.max(0,...children(sheets,"sheet").map(s=>Number(s.getAttribute("sheetId")) || 0))+1;
  const added = el(wb,"sheet",{name:detailName,sheetId:String(sid)});
  added.setAttributeNS(REL,"r:id",rid);
  sheets.appendChild(added);
  rels.documentElement.appendChild(el(rels,"Relationship",{Id:rid,Type:REL+"/worksheet",Target:detailPath.slice(3)},PKG));
  const types = await read(zip,"[Content_Types].xml");
  types.documentElement.appendChild(el(types,"Override",{PartName:"/"+detailPath,ContentType:"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"},CT));
  zip.file(detailPath,serialize(detailXml));
  zip.file("xl/workbook.xml",serialize(wb));
  zip.file("xl/_rels/workbook.xml.rels",serialize(rels));
  zip.file("[Content_Types].xml",serialize(types));
  return zip.generateAsync({type:"uint8array",compression:"DEFLATE"});
}
export function downloadScheduleBytes(bytes: Uint8Array, filename: string) {
  const blob = new Blob([new Uint8Array(bytes)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
