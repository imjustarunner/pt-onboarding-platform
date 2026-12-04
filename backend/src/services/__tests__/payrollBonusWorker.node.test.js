import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../../server.js',import.meta.url),'utf8');
const start=source.indexOf('  let bonusEmailsBusy = false;');
const end=source.indexOf('  setInterval(sendPendingBonusEmails, 60_000)',start);
assert.ok(start>0&&end>start);
const callback=source.slice(start,end);
// Execute the actual production callback. Substitute only its external module
// loader, so no test can import a production database or send a real email.
const load="await import('./services/payrollBonusNotifications.service.js')";
const loadTime="await import('./services/payrollTimeClaimNotifications.service.js')";
assert.equal(callback.split(load).length,2);
const create=new Function('canRunServerBackgroundTick','loadBonusModule','loadTimeModule','console',
 callback.replace(load,'await loadBonusModule()').replace(loadTime,'await loadTimeModule()')+'\nreturn sendPendingBonusEmails;');
function fixture(canRun,tick=async()=>{}){
 let loads=0;const warnings=[];
 return {tick:create(canRun,async()=>{loads++;return {default:{tick}};},async()=>({default:{tick:async()=>{}}}),{warn:(...args)=>warnings.push(args)}),loads:()=>loads,warnings};
}
test('preview and retired workers cannot load or process payroll notices',async()=>{
 const f=fixture(async()=>false,()=>{throw Error('must not run');});await f.tick();assert.equal(f.loads(),0);assert.deepEqual(f.warnings,[]);
});
test('the current live worker processes its notices',async()=>{
 let processed=0;const f=fixture(async()=>true,async()=>{processed++;});await f.tick();assert.equal(processed,1);assert.equal(f.loads(),1);
});
test('overlapping intervals cannot process a second batch',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve;});let processed=0;
 const f=fixture(async()=>true,async()=>{processed++;await gate;});const first=f.tick();await new Promise(resolve=>setImmediate(resolve));await f.tick();assert.equal(processed,1);release();await first;
});
test('an unavailable revision check fails closed and permits a later safe tick',async()=>{
 let calls=0,processed=0;const f=fixture(async()=>{if(++calls===1)throw {code:'AUTHORITY_UNAVAILABLE'};return true;},async()=>{processed++;});
 await f.tick();assert.equal(f.loads(),0);await f.tick();assert.equal(processed,1);assert.deepEqual(f.warnings,[['[Payroll bonus emails]','AUTHORITY_UNAVAILABLE']]);
});
test('a failed delivery tick releases the busy guard for receipt reconciliation',async()=>{
 let calls=0;const f=fixture(async()=>true,async()=>{if(++calls===1)throw {code:'SYNTHETIC_FAILURE'};});await f.tick();await f.tick();assert.equal(calls,2);assert.deepEqual(f.warnings,[['[Payroll bonus emails]','SYNTHETIC_FAILURE']]);
});
