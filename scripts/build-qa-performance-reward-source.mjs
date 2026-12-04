import {build} from "esbuild";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const outfile=resolve(process.argv[2]||"server/generated/qa-performance-reward-source.mjs");
await build({
  entryPoints:["src/lib/qaPerformanceRewardServerSource.ts"],
  outfile,bundle:true,platform:"node",format:"esm",target:"node22",packages:"external",
  loader:{".css":"empty",".png":"empty",".svg":"empty",".jpg":"empty",".webp":"empty"},
  define:{"import.meta.env":"{}"},
  // No browser Firebase client, network sessions or UI-side auth in the server bundle.
  plugins:[{name:"server-only-firebase-boundary",setup(builder){
    builder.onResolve({filter:/\\?url$/},()=>({path:"asset",namespace:"qa-server-no-client"}));
    builder.onResolve({filter:/firebaseClient$/},()=>({path:"client",namespace:"qa-server-no-client"}));
    builder.onLoad({filter:/.*/,namespace:"qa-server-no-client"},args=>({contents:args.path==="asset"?"export default \"\";":"export const firebaseApp=null,firebaseAuth=null,firebaseDb=null;",loader:"js"}));
  }}],
  logLevel:"warning"
});
const source=await import(pathToFileURL(outfile).href);
if(typeof source.loadServerRewardAudit!=="function")throw Error("Canonical reward source build missing");
console.log("PASS server canonical reward source imports in Node");
