// Synthetic, DB-free reproduction. Run with node --expose-gc. No application
// identity, network access, date/result cache, or production data is used.
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const directory=process.env.TIMEZONE_HELPER_DIRECTORY;
const helper=directory?new URL('officeEventDateTime.util.js',pathToFileURL(directory.endsWith('/')?directory:directory+'/')):new URL('../backend/src/utils/officeEventDateTime.util.js',import.meta.url);
const {mysqlDateTimeForDateHour}=await import(helper);
const Original=Intl.DateTimeFormat;let constructed=0;
Intl.DateTimeFormat=new Proxy(Original,{construct(target,args){constructed++;return Reflect.construct(target,args);}});
global.gc?.();const before=process.memoryUsage(),started=performance.now(),digest=createHash('sha256');
let converted=0;
outer:for(let room=0;room<12;room++)for(let week=0;week<52;week++){
 const date=new Date(Date.UTC(2026,11,7+week*7)).toISOString().slice(0,10);
 for(let hour=9;hour<17;hour++){
  digest.update(mysqlDateTimeForDateHour(date,hour,'America/Denver'));digest.update(mysqlDateTimeForDateHour(date,hour+1,'America/Denver'));converted+=2;
  if(converted===6160)break outer;
  if(converted%64===0&&(process.memoryUsage().rss>650*1048576||performance.now()-started>15000))throw Error('Synthetic safety limit reached');
 }
}
const after=process.memoryUsage(),ms=performance.now()-started;global.gc?.();const afterGc=process.memoryUsage();
const result={syntheticOnly:true,conversions:converted,formattersConstructed:constructed,ms,node:process.version,platform:process.platform,before,after,afterGc,outputSha256:digest.digest('hex')};
if(process.env.TIMEZONE_MEMORY_RESULTS)writeFileSync(process.env.TIMEZONE_MEMORY_RESULTS,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({conversions:converted,formattersConstructed:constructed,ms:Math.round(ms),rssBeforeMiB:Math.round(before.rss/1048576),rssAfterMiB:Math.round(after.rss/1048576),heapAfterMiB:Math.round(after.heapUsed/1048576),outputSha256:result.outputSha256}));
