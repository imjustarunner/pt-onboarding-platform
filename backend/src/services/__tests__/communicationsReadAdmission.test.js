import {afterEach,expect,it,vi} from 'vitest';
import {AsyncLocalStorage} from 'node:async_hooks';
import {channel} from 'node:diagnostics_channel';
import {evidenceRequestContext} from '../../utils/evidenceRequestContext.js';
import {communicationReadQuery,createCommunicationReadScheduler} from '../communicationReadQuery.js';
afterEach(()=>vi.useRealTimers());
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
it('bounds expensive reads while accepting all16 concurrent requests and preserving each result',async()=>{
 const schedule=createCommunicationReadScheduler();let active=0,max=0;const release=[];
 const results=Array.from({length:16},(_,id)=>schedule(async()=>{active++;max=Math.max(active,max);const d=deferred();release.push(d);await d.promise;active--;return id;}));
 for(let i=0;i<8;i++){await vi.waitFor(()=>expect(release).toHaveLength((i+1)*2));release[i*2].resolve();release[i*2+1].resolve();}
 expect(await Promise.all(results)).toEqual(Array.from({length:16},(_,id)=>id));expect(max).toBe(2);
});
it('propagates the original SQL error and releases capacity for the next read',async()=>{
 const schedule=createCommunicationReadScheduler({maxActive:1});const d=deferred(),error=Object.assign(new Error('synthetic deadline'),{code:'ER_QUERY_TIMEOUT'});
 const first=schedule(()=>d.promise),rejection=expect(first).rejects.toBe(error);const next=vi.fn(async()=>['fresh']);const second=schedule(next);expect(next).not.toHaveBeenCalled();d.reject(error);await rejection;expect(await second).toEqual(['fresh']);
});
it('rejects overflow without executing unauthorized or fabricated queued work',async()=>{
 const schedule=createCommunicationReadScheduler({maxActive:1,maxQueued:1});const d=deferred();const first=schedule(()=>d.promise),second=schedule(async()=>2),overflow=vi.fn();
 await expect(schedule(overflow)).rejects.toMatchObject({code:'COMMUNICATIONS_READ_BUSY',status:503});expect(overflow).not.toHaveBeenCalled();d.resolve(1);expect(await Promise.all([first,second])).toEqual([1,2]);
});
it('expires queued work without running it later and leaves active reads untouched',async()=>{
 vi.useFakeTimers();const schedule=createCommunicationReadScheduler({maxActive:1,queueTimeoutMs:100});const d=deferred(),expired=vi.fn();const first=schedule(()=>d.promise),queued=schedule(expired),failure=expect(queued).rejects.toMatchObject({code:'COMMUNICATIONS_READ_BUSY',status:503});
 await vi.advanceTimersByTimeAsync(100);await failure;expect(expired).not.toHaveBeenCalled();d.resolve('active result');expect(await first).toBe('active result');expect(await schedule(async()=>['current'])).toEqual(['current']);
});

it('preserves each queued request identity and audit context when the previous request releases capacity',async()=>{
 const context=new AsyncLocalStorage(),schedule=createCommunicationReadScheduler({maxActive:1}),d=deferred(),seen=[];
 const first=context.run('first-request',()=>schedule(async()=>{seen.push(context.getStore());await d.promise;return context.getStore();}));
 const second=context.run('second-request',()=>schedule(async()=>{seen.push(context.getStore());return context.getStore();}));
 d.resolve();expect(await Promise.all([first,second])).toEqual(['first-request','second-request']);expect(seen).toEqual(['first-request','second-request']);
});

it('measures queued SQL under its own audit request without exposing values or error messages',async()=>{
 const metrics=[],observe=metric=>metrics.push(metric),log=vi.spyOn(console,'info').mockImplementation(()=>{});
 const first=deferred(),second=deferred(),db={query:vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockResolvedValueOnce([[{current:true}]])};
 const sql='SELECT /*+ MAX_EXECUTION_TIME(12000) */ ? AS synthetic_marker';
 const run=id=>evidenceRequestContext.run({evidenceContext:{requestId:id}},()=>communicationReadQuery(db,sql,['private fixture message']));
 channel('communications.read').subscribe(observe);
 try{
  const a=run('first'),b=run('second'),c=run('queued');
  await vi.waitFor(()=>expect(db.query).toHaveBeenCalledTimes(2));
  const failure=Object.assign(new Error('private fixture error text'),{code:'ER_QUERY_TIMEOUT'}),rejection=expect(a).rejects.toBe(failure);
  first.reject(failure);await rejection;second.resolve([[]]);await Promise.all([b,c]);
  expect(metrics.map(m=>m.requestId).sort()).toEqual(['first','queued','second']);
  expect(metrics.find(m=>m.requestId==='first')).toMatchObject({outcome:'error',errorCategory:'sql_timeout'});
  expect(metrics.find(m=>m.requestId==='queued').queueMs).toBeGreaterThan(0);
  expect(metrics.every(m=>m.totalMs>=m.sqlMs&&/^[a-f0-9]{16}$/.test(m.fingerprint))).toBe(true);
  expect(JSON.stringify(metrics)+JSON.stringify(log.mock.calls)).not.toContain('private fixture');
 }finally{channel('communications.read').unsubscribe(observe);log.mockRestore();}
});
