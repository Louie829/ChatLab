import {mkdirSync,writeFileSync} from "node:fs";
import {benchmark,csv} from "./public/transport.mjs";
const port=Number(process.env.CHAT_PORT||8766);
const testOrigin="http://127.0.0.1:"+port;
const intervals=process.argv.slice(2).map(Number);
if (!intervals.length) intervals.push(1000);
if (!intervals.every(n=>[500,1000,2000].includes(n))) throw Error("Use 500, 1000 or 2000 ms");
mkdirSync("results",{recursive:true});
const label=new Date().toISOString().replace(/\D/g,"").slice(0,14);
const all=[];
for (const interval of intervals) {
  console.log("Polling interval: "+interval+" ms");
  const runs=await benchmark(testOrigin,interval);
  for (const run of runs) {
    console.log(run.mode,run.latency,run.active,run.idle,run.recovery);
  }
  all.push(...runs);
}
writeFileSync("results/run-"+label+".csv",csv(all),"utf8");
writeFileSync("results/run-"+label+".json",JSON.stringify(all,null,2),"utf8");
console.log("Saved results/run-"+label+".csv and .json");
