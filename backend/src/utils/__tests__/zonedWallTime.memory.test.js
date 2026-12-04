import {afterEach,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';

const Original=Intl.DateTimeFormat;
const originalTZ=process.env.TZ;
afterEach(()=>{Intl.DateTimeFormat=Original;if(originalTZ===undefined)delete process.env.TZ;else process.env.TZ=originalTZ;});
async function fresh(){vi.resetModules();return import('../zonedWallTime.util.js');}
function countConstructors(){let count=0;Intl.DateTimeFormat=new Proxy(Original,{construct(target,args){count++;return Reflect.construct(target,args);}});return ()=>count;}

it('bounds native formatter allocation across a realistic recurring-office conversion workload',async()=>{
 const count=countConstructors();const {mysqlDateTimeForDateHour}=await import('../officeEventDateTime.util.js');
 const digest=createHash('sha256');let converted=0;
 outer:for(let room=0;room<12;room++)for(let week=0;week<52;week++){
  const date=new Date(Date.UTC(2026,11,7+week*7)).toISOString().slice(0,10);
  for(let hour=9;hour<17;hour++){
   digest.update(mysqlDateTimeForDateHour(date,hour,'America/Denver'));digest.update(mysqlDateTimeForDateHour(date,hour+1,'America/Denver'));converted+=2;
   if(converted===6160)break outer;
  }
 }
 // Exact output from the deployed uncached helper, including the DST boundary.
 expect(digest.digest('hex')).toBe('33b8a2d3e9610239582dada47a4f8ab16162b5134d49d988c40adfe6f419c349');
 expect(count()).toBeLessThanOrEqual(2);
});
it('keeps date, parts and offset formatters distinct across timezones and DST transitions',async()=>{
 const api=await fresh();
 const instants=['2026-01-01T00:00:00Z','2026-03-08T08:59:59Z','2026-03-08T09:00:00Z','2026-11-01T07:59:59Z','2026-11-01T08:00:00Z','2026-12-04T18:00:00Z'];
 for(const zone of ['UTC','America/Denver','America/New_York','America/Chicago','America/Los_Angeles','Asia/Kathmandu','Australia/Lord_Howe','Pacific/Auckland'])for(const instant of instants){
  const date=new Date(instant),parts=new Original('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).formatToParts(date);
  const p=Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));if(p.hour===24)p.hour=0;
  expect(api.utcDateToZonedParts(date,zone)).toEqual(p);
  expect(api.utcDateToZonedYmd(date,zone)).toBe(`${p.year}-${String(p.month).padStart(2,'0')}-${String(p.day).padStart(2,'0')}`);
  expect(api.getTimeZoneOffsetMs(date,zone)).toBe(date.getTime()-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second));
 }
 expect(api.zonedDateHourToMysqlUtc('2026-03-08',1,'America/Denver')).toBe('2026-03-08 08:00:00');
 expect(api.zonedDateHourToMysqlUtc('2026-03-08',3,'America/Denver')).toBe('2026-03-08 09:00:00');
 expect(api.utcDateToZonedParts('invalid','UTC')).toBeNull();
 expect(api.utcDateToZonedYmd('2026-12-04T18:00:00Z','invalid/zone')).toBe(api.utcDateToZonedYmd('2026-12-04T18:00:00Z','America/Denver'));
});
it('bounds both successful configurations and negative timezone validation across distinct inputs',async()=>{
 const count=countConstructors(),api=await fresh(),zones=Intl.supportedValuesOf('timeZone').slice(0,80);
 for(const zone of zones){expect(api.isValidTimeZone(zone)).toBe(true);api.utcDateToZonedParts('2026-12-04T18:00:00Z',zone);}
 const before=count();api.isValidTimeZone(zones[0]);expect(count()).toBeGreaterThan(before);
 for(let n=0;n<80;n++)expect(api.isValidTimeZone(`invalid/zone${n}`)).toBe(false);
 const negative=count();expect(api.isValidTimeZone('invalid/zone0')).toBe(false);expect(count()).toBe(negative+1);
 expect(api.isValidTimeZone('invalid/'.repeat(1000))).toBe(false);
 expect(api.isValidTimeZone(' America/Denver ')).toBe(true);
});
it('does not pin implicit process timezone or change invalid raw-offset behavior',async()=>{
 const api=await fresh(),date=new Date('2026-12-04T18:00:00Z');
 process.env.TZ='UTC';expect(api.getTimeZoneOffsetMs(date,undefined)).toBe(0);
 process.env.TZ='America/New_York';expect(api.getTimeZoneOffsetMs(date,undefined)).toBe(5*3600000);
 expect(()=>api.getTimeZoneOffsetMs(date,'invalid/zone')).toThrow(RangeError);
 expect(api.isValidTimeZone(null)).toBe(false);expect(api.isValidTimeZone('')).toBe(false);
});
