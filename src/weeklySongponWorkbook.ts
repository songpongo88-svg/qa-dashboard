import JSZip from "jszip";

export type SongponCell = {address:string;value:number|string;percentage?:boolean};
const mainNs="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relNs="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
function parse(xml:string){const d=new DOMParser().parseFromString(xml,"application/xml");if(d.getElementsByTagName("parsererror").length)throw new Error("ไฟล์ Excel XML ไม่ถูกต้อง");return d;}
const elems=(d:Document|Element,name:string)=>Array.from(d.getElementsByTagNameNS("*",name));
const stringify=(d:Document)=>new XMLSerializer().serializeToString(d);
export async function fillSongponWorkbook(bytes:ArrayBuffer, updates:SongponCell[], verifiedAddresses?:ReadonlySet<string>){
  const zip=await JSZip.loadAsync(bytes);
  const get=async(path:string)=>{const file=zip.file(path);if(!file)throw new Error("ไม่พบ "+path);return file.async("string");};
  const workbook=parse(await get("xl/workbook.xml"));
  const sheet=elems(workbook,"sheet").find(s=>s.getAttribute("name")==="Weekly Input");
  if(!sheet)throw new Error("ไม่พบ Weekly Input");
  const rid=sheet.getAttributeNS(relNs,"id");
  const relations=parse(await get("xl/_rels/workbook.xml.rels"));
  const relationship=elems(relations,"Relationship").find(r=>r.getAttribute("Id")===rid);
  const target=relationship?.getAttribute("Target");
  if(!target)throw new Error("ไม่พบตำแหน่ง Weekly Input");
  const path=target.startsWith("/")?target.slice(1):"xl/"+target;
  const doc=parse(await get(path));
  const styles=parse(await get("xl/styles.xml"));
  const xfs=elems(styles,"cellXfs")[0];if(!xfs)throw new Error("ไม่พบ Excel styles");
  const styleMap=new Map<number,number>();
  let styleChanged=false;
  const percentStyle=(original:number)=>{
    const current=Array.from(xfs.children)[original];if(!current)throw new Error("ไม่พบรูปแบบเซลล์เดิม");
    const nf=current.getAttribute("numFmtId");
    if(nf==="9"||nf==="10")return original;
    const existing=elems(styles,"numFmt").find(n=>n.getAttribute("numFmtId")===nf);
    if(existing?.getAttribute("formatCode")?.includes("%"))return original;
    if(styleMap.has(original))return styleMap.get(original)!;
    const next=current.cloneNode(true) as Element;
    next.setAttribute("numFmtId","10");next.setAttribute("applyNumberFormat","1");
    const id=xfs.children.length;xfs.appendChild(next);xfs.setAttribute("count",String(xfs.children.length));
    styleMap.set(original,id);styleChanged=true;return id;
  };
  const cells=new Map(elems(doc,"c").map(c=>[c.getAttribute("r"),c]));
  const allowed=/^(?:(?:G|H|J)(?:2[4-9]|3[0-9]|4[01]|155|156)|[E-J]162|[CF]17[6-9]|[CF]180|F2(?:1[4-9]|2[0-9]|3[0-3]))$/;
  for(const {address,value,percentage} of updates){
    if(!(verifiedAddresses?verifiedAddresses.has(address)&&/^(?:[C-J])\d+$/.test(address):allowed.test(address)))throw new Error("เซลล์นอกขอบเขต Songpon: "+address);
    const cell=cells.get(address);
    if(!cell||elems(cell,"f").length)throw new Error("ไม่พบช่องกรอกหรือเป็นสูตร: "+address);
    for(const child of Array.from(cell.children))if(["v","is"].includes(child.localName))child.remove();
    if(typeof value==="number"){
      if(!Number.isFinite(value))throw new Error("Invalid number: "+address);
      cell.removeAttribute("t");
      if(percentage)cell.setAttribute("s",String(percentStyle(Number(cell.getAttribute("s")||0))));
      const v=doc.createElementNS(mainNs,"v");v.textContent=String(value);cell.appendChild(v);
    }else{
      cell.setAttribute("t","inlineStr");const is=doc.createElementNS(mainNs,"is");const t=doc.createElementNS(mainNs,"t");t.textContent=value;is.appendChild(t);cell.appendChild(is);
    }
  }
  zip.file(path,stringify(doc));
  if(styleChanged)zip.file("xl/styles.xml",stringify(styles));
  return zip.generateAsync({type:"blob",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",compression:"DEFLATE"});
}
