import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { scanOrderedReviewPage } from '../../../../backend/src/services/insuranceCards/orderedReviewPage.js';
import { createRequestPerfMiddleware, getRequestPerfStore, wrapPoolForRequestPerf, beginAuthPerfPhase } from '../../../../backend/src/utils/requestPerf.js';
const profiles = n => Array.from({length:n},(_,i)=>({id:i+1}));
const pause = ms => new Promise(r=>setTimeout(r,ms));
const row = p => ({profileId:p.id});

test('out-of-order completion cannot skip earlier eligible records on page 2', async()=>{
  const list=profiles(9);
  const evalProfile=async p=>{await pause(p.id===1?15:1);return row(p);};
  const a=await scanOrderedReviewPage(list,evalProfile,{limit:1,concurrency:4});
  assert.deepEqual(a,{rows:[{profileId:1}],nextAfter:1});
  const b=await scanOrderedReviewPage(list.filter(p=>p.id>a.nextAfter),evalProfile,{limit:1,concurrency:4});
  assert.deepEqual(b,{rows:[{profileId:2}],nextAfter:2});
});
test('walk all limited pages with sparse matches, including lookahead',async()=>{
  const list=profiles(237);const seen=[];let cursor=0;let pages=0;
  do {const p=await scanOrderedReviewPage(list.filter(p=>p.id>cursor).slice(0,101),async p=>p.id%3===0?row(p):null,{limit:7,concurrency:6});seen.push(...p.rows.map(x=>x.profileId));cursor=p.nextAfter;assert.ok(++pages<100);}while(cursor!=null);
  assert.deepEqual(seen,list.filter(p=>p.id%3===0).map(p=>p.id));
});
test('first due reminder evaluates only a bounded group',async()=>{
  let n=0;const out=await scanOrderedReviewPage(profiles(40),async p=>{n++;return row(p);},{limit:1,concurrency:4});assert.equal(n,4);assert.equal(out.nextAfter,1);
});
test('unlimited pages preserve 100-profile scan cursor and sparse rows',async()=>{
  const out=await scanOrderedReviewPage(profiles(101),async p=>p.id%10===0?row(p):null);assert.equal(out.rows.length,10);assert.equal(out.nextAfter,100);
});
test('empty final and empty intermediate pages are distinct',async()=>{
  assert.deepEqual(await scanOrderedReviewPage([],async()=>null),{rows:[],nextAfter:null});
  assert.deepEqual(await scanOrderedReviewPage(profiles(101),async()=>null,{limit:1}),{rows:[],nextAfter:100});
  assert.deepEqual(await scanOrderedReviewPage(profiles(3),async()=>null,{limit:1}),{rows:[],nextAfter:null});
});
test('final match does not advertise a phantom page',async()=>{
  assert.deepEqual(await scanOrderedReviewPage(profiles(3),async p=>p.id===3?row(p):null,{limit:1}),{rows:[{profileId:3}],nextAfter:null});
});
test('bounded failure drains in-flight group without returning partial success',async()=>{
  let completed=0;await assert.rejects(scanOrderedReviewPage(profiles(20),async p=>{await pause(p.id===1?1:5);completed++;if(p.id===1)throw Error('synthetic');return row(p);},{limit:1,concurrency:4}),/synthetic/);assert.equal(completed,4);
});
async function captureLog(url,{method='GET',baseUrl='',route}={}){
  const req={originalUrl:url,method,baseUrl,route};const res=new EventEmitter();res.statusCode=200;res.headersSent=false;res.setHeader=()=>{};res.writeHead=()=>res;
  const logs=[];const original=console.warn;console.warn=x=>logs.push(JSON.parse(x));
  try{await createRequestPerfMiddleware({SLOW_REQUEST_LOG_MS:'0.001'})(req,res,async()=>{await pause(2);res.emit('finish');});}finally{console.warn=original;}
  assert.equal(logs.length,1);return logs[0];
}
test('dynamic tokens, emails, UUIDs, slugs, names and query strings never become diagnostic labels',async()=>{
  for(const url of ['/api/auth/reset/SYNTHETIC-SECRET','/api/users/synthetic@example.invalid','/api/clients/fictional-name','/api/unknown/5db3773a-596a-4e03-a174-87b8d726837c','/api/secret-tenant/anything','/api/guardian/encoded%40example.invalid?token=SECRET']){
    const log=await captureLog(url,{method:'SYNTHETIC-METHOD',baseUrl:'/api/private-name',route:{path:'/unexpected-value'}});
    assert.match(log.route,/^\/api\/(?:auth|users|clients|guardian)\/:route$|^\/api\/:unclassified$/);assert.equal(log.method,'OTHER');assert.ok(!JSON.stringify(log).includes('SECRET'));assert.ok(!JSON.stringify(log).includes('example.invalid'));
  }
});
test('known hot routes retain exact grouping without query data',async()=>{
  assert.equal((await captureLog('/api/communications/center-summary?client=synthetic')).route,'/api/communications/center-summary');
  assert.equal((await captureLog('/api/tenant-booking/agencies/123/booking-options?private=abc')).route,'/api/tenant-booking/agencies/:id/booking-options');
});
test('prefix collision cannot turn arbitrary paths into known endpoint labels',async()=>{
  assert.equal((await captureLog('/api/authx/private')).route,'/api/:unclassified');
  assert.equal((await captureLog('/api/communications/center-summary/secret')).route,'/api/communications/:route');
});
test('original SQL/auth counts and optional headers remain available',async()=>{
  const req={originalUrl:'/api/users/me',method:'GET'};const res=new EventEmitter();const headers={};res.statusCode=200;res.headersSent=false;res.setHeader=(k,v)=>headers[k]=v;res.writeHead=()=>res;
  const main=wrapPoolForRequestPerf({execute:async()=>[]});const clinical=wrapPoolForRequestPerf({query:async()=>[]},{clinical:true});
  await createRequestPerfMiddleware({PERF_TIMING_HEADERS:'1',SLOW_REQUEST_LOG_MS:'0'})(req,res,async()=>{const end=beginAuthPerfPhase();await main.execute('SELECT 1');end();await clinical.query('SELECT 2');assert.equal(getRequestPerfStore().clinicalSqlCount,1);res.writeHead(200);});
  assert.equal(headers['X-Perf-Sql-Count'],'2');assert.equal(headers['X-Perf-Auth-Sql-Count'],'1');assert.match(headers['Server-Timing'],/auth;dur=/);
});
