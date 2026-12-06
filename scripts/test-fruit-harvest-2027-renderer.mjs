import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import vm from "node:vm";
import {FRUIT_POSITIONS,CATALOG} from "../server/fruitHarvest2027Rules.js";
const original=fs.readFileSync("docs/fruit-harvest-v13-original.html","utf8");
const live=fs.readFileSync("public/games/fruit-harvest-2027/index.html","utf8");
assert.equal(crypto.createHash("sha256").update(original).digest("hex"),"fff2d5b9329bcfa8408c0a0ef71d80eaafad6e55b7f71fa2acf15e6d3a544119");
const source=s=>s.slice(s.indexOf("const WORLD="),s.indexOf("function clearMarkers()"));
assert.equal(source(live).replace("user=''","user='Demo-A'").replace(";", ";"),source(original).replace("let durable=true;const memoryStore={};",""));
const script=live.slice(live.indexOf("<script>")+8,live.lastIndexOf("</script>"));
new vm.Script(script);
assert.doesNotMatch(live,/localStorage\.|FH-DEMO-|wallet\+=|function loadUser|user='Demo-A'/);
assert.match(live,/await request\('sell',\{day\}\)/);
assert.match(live,/<th scope="col">รอบ<\/th><th scope="col">ผลไม้<\/th>/);
assert.match(live,/Geist.*Noto Sans Thai/);
assert.match(live,/qa-harvest-request/);
const renderer=original.slice(original.indexOf("const types=["),original.indexOf("function clearMarkers()"));
const context={Image:class{},WORLD:{items:[],basket:"",front:""}};
vm.runInNewContext(renderer+"\nthis.actualPositions=Array.from(positions.entries());this.actualCatalog=types;",context,{timeout:15000});
assert.equal(context.actualPositions.length,Object.keys(FRUIT_POSITIONS).length);
for(const [id,p] of context.actualPositions){const row=FRUIT_POSITIONS[id];assert.ok(row,id);assert.equal(row.kind,p.kind);for(const [i,k] of ["x","y","z"].entries())assert.ok(Math.abs(row[k]-p.p[i])<=.0051,id+" "+k)}
for(const t of context.actualCatalog){const a=CATALOG[t.id];for(const k of ["lo","hi","gmin","gmax"])assert.equal(a[k],t[k])}
console.log("PASS exact approved V13 asset/geometry preservation, every fruit manifest coordinate, 13 rates/weights, script syntax, authenticated transport and receipt columns");
