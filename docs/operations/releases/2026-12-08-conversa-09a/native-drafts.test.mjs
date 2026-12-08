import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createConversaNativeDraftService, resolveHubNativeDraftTarget } from '../../../../backend/src/services/conversaNativeDraft.service.js';
import { createConversaNativeDraftSync } from '../../../../frontend/src/utils/conversaNativeDraftSync.js';
import { beforeConversaDispatch, conversaDispatchFailure, createConversaSendRecovery, canRetryConversaSend, blocksConversaSend } from '../../../../frontend/src/utils/conversaSendRecovery.js';

// Synthetic database boundary: exercises the actual service and AES-GCM, not
// native MySQL locking, DDL, HTTP middleware, or a mounted Vue component.
process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64 = randomBytes(32).toString('base64');
function fixture(){
  const rows=new Map(),receipts=new Map(),calls=[];
  const f={rows,receipts,calls,allowed:true,postAllowed:true,family:false,thread:{id:11,agency_id:10,message_channel:'internal',thread_type:'direct',client_id:null,company_event_id:null}};
  const key=(a,b)=>`${a}:${b}`;
  f.db={async execute(sql,p){
    calls.push({sql,p});
    if(sql.includes('FROM chat_threads WHERE'))return [[f.thread?.id===p[0]?f.thread:undefined]];
    if(sql.includes('FROM chat_thread_participants'))return [[f.family?{yes:1}:undefined]];
    if(sql.startsWith('SELECT revision')){const r=rows.get(key(p[0],p[1]));return [[r?.agency_id===p[2]?{...r}:undefined]];}
    if(sql.startsWith('SELECT message_id FROM conversa_native_draft_receipts')){return [[receipts.get(p.join(':'))]];}
    if(sql.startsWith('INSERT INTO conversa_native_draft_receipts')){const k=p.slice(0,4).join(':');if(receipts.has(k))throw Error('duplicate receipt');receipts.set(k,{message_id:p[4]});return [{affectedRows:1}];}
    if(sql.startsWith('INSERT')){const [u,t,a,revision,review_required,ciphertext,iv,auth_tag,key_id]=p;const k=key(u,t);if(rows.has(k))throw Object.assign(Error('duplicate'),{code:'ER_DUP_ENTRY'});rows.set(k,{agency_id:a,revision,review_required,ciphertext,iv,auth_tag,key_id});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE conversa_native_thread_drafts SET dispatch_revision')){const [claimed,u,t,a,rev,previous]=p;const r=rows.get(key(u,t));if(!r||r.agency_id!==a||r.revision!==rev||!r.review_required||r.dispatch_revision===previous)return [{affectedRows:0}];r.dispatch_revision=claimed;return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE')){const [revision,review_required,ciphertext,iv,auth_tag,key_id,u,t,a,old,resolve]=p;const k=key(u,t),r=rows.get(k);if(!r||r.agency_id!==a||r.revision!==old||(r.review_required&&!resolve))return [{affectedRows:0}];rows.set(k,{...r,agency_id:a,revision,review_required,ciphertext,iv,auth_tag,key_id});return [{affectedRows:1}];}
    throw Error('Unexpected synthetic query');
  }};
  f.service=createConversaNativeDraftService({db:f.db,authorizeThread:async()=>{if(!f.allowed)throw Object.assign(Error('denied'),{status:403});},authorizePost:async()=>{if(!f.postAllowed)throw Object.assign(Error('denied'),{status:403});}});
  f.input={actor:{id:1,role:'provider'},expectedActorId:1,agencyId:10,threadId:11};
  f.write=(body,revision,reviewRequired=false,extra={})=>f.service.write({...f.input,body,revision,reviewRequired,...extra});
  f.read=()=>f.service.read(f.input);
  f.claim=(body,revision,extra={})=>f.service.claimDispatch({...f.input,body,revision,...extra});
  return f;
}
const code=c=>e=>e.code===c;
test('encrypted private save, read and separate actor rows',async()=>{const f=fixture();assert.deepEqual(await f.read(),{revision:0,body:'',reviewRequired:false});await f.write('synthetic private text',0);assert.equal((await f.read()).body,'synthetic private text');assert.ok(f.rows.get('1:11').ciphertext);assert.ok(!JSON.stringify(f.rows.get('1:11')).includes('synthetic private text'));assert.equal((await f.service.read({...f.input,actor:{id:2,role:'provider'},expectedActorId:2})).body,'');});
test('expected actor mismatch, wrong agency and non-staff rejected before draft read',async()=>{const f=fixture();for(const input of [{expectedActorId:2},{agencyId:99},{actor:{id:1,role:'client_guardian'}},{actor:{id:1,role:'provider',is_assistant_account:1}}])await assert.rejects(f.service.read({...f.input,...input}),code('DRAFT_ACCESS_DENIED'));assert.ok(!f.calls.some(x=>x.sql.startsWith('SELECT revision')));});
test('revoked thread and managed posting permission do not return saved text',async()=>{const f=fixture();await f.write('private',0);f.allowed=false;await assert.rejects(f.read(),e=>e.status===403);f.allowed=true;f.postAllowed=false;await assert.rejects(f.read(),e=>e.status===403);});
test('family, secure and event contexts are not silently enrolled in staff persistence',async()=>{const f=fixture();f.family=true;await assert.rejects(f.read(),code('DRAFT_NOT_SUPPORTED'));f.family=false;for(const patch of [{message_channel:'secure'},{client_id:4},{company_event_id:2}]){const original=f.thread;f.thread={...original,...patch};await assert.rejects(f.read(),code('DRAFT_NOT_SUPPORTED'));f.thread=original;}});
test('CAS conflicts and empty tombstones prevent stale resurrection',async()=>{const f=fixture();await f.write('first',0);await assert.rejects(f.write('stale',0),code('DRAFT_REVISION_CONFLICT'));await f.write('',1);await assert.rejects(f.write('old',1),code('DRAFT_REVISION_CONFLICT'));assert.deepEqual(await f.read(),{revision:2,body:'',reviewRequired:false});});
test('review fence survives reload and ordinary writes cannot clear it',async()=>{const f=fixture();await f.write('pending',0);await f.write('pending',1,true);assert.equal((await f.read()).reviewRequired,true);await assert.rejects(f.write('new',2),code('DRAFT_REVISION_CONFLICT'));await f.write('',2,false,{resolveReview:true});assert.deepEqual(await f.read(),{revision:3,body:'',reviewRequired:false});});
test('ciphertext cannot be replayed under another actor or revision',async()=>{const f=fixture();await f.write('private',0);f.rows.set('2:11',{...f.rows.get('1:11')});await assert.rejects(f.service.read({...f.input,actor:{id:2,role:'provider'},expectedActorId:2}),code('DRAFT_UNAVAILABLE'));f.rows.get('1:11').revision=2;await assert.rejects(f.read(),code('DRAFT_UNAVAILABLE'));});
test('missing encryption configuration rejects save without plaintext fallback',async()=>{const f=fixture();const old=process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64;delete process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64;try{await assert.rejects(f.write('must not persist',0),code('DRAFT_UNAVAILABLE'));assert.equal(f.rows.size,0);}finally{process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64=old;}});
test('invalid draft payload and review combinations rejected',async()=>{const f=fixture();for(const [body,rev,flag,extra] of [[123,0,false,{}],['x',-1,false,{}],['x',0,'false',{}],['x',0,true,{resolveReview:true}],['x'.repeat(65536),0,false,{}]])await assert.rejects(f.write(body,rev,flag,extra),code('DRAFT_INVALID'));assert.equal(f.rows.size,0);});

function syncFixture(){const f=fixture();let snapshot,valid=true;const input=c=>({...f.input,expectedActorId:c.params.expectedActorId,agencyId:c.params.agencyId});const api={get:async(_p,c)=>({data:await f.service.read(input(c))}),put:async(_p,data,c)=>{try{return {data:await f.service.write({...input(c),...data})};}catch(e){throw Object.assign(e,{response:{status:e.status,data:{error:{code:e.code}}}});}}};const scope={actorId:1,agencyId:10,threadId:11};const make=()=>createConversaNativeDraftSync({api,canUse:()=>valid,onChange:s=>snapshot=s,debounceMs:60000});return {f,api,scope,make,snapshot:()=>snapshot,invalidate:()=>valid=false};}
test('durable text restores in a fresh synchronizer after acknowledged save',async()=>{const x=syncFixture(),a=x.make();await a.open(x.scope);a.edit('working text');assert.ok(await a.flush());assert.equal(x.snapshot().state,'saved');a.reset();const b=x.make();await b.open(x.scope);assert.equal(x.snapshot().body,'working text');b.reset();});
test('typing before delayed initial read preserves local text and reports divergent draft',async()=>{const x=syncFixture();await x.f.write('previous',0);let finish;const original=x.api.get;x.api.get=(...args)=>new Promise(r=>{finish=async()=>r(await original(...args));});const a=x.make();const loading=a.open(x.scope);a.edit('new text');await finish();await loading;assert.equal(x.snapshot().state,'conflict');assert.equal(x.snapshot().body,'new text');a.reset();});
test('two tabs cannot silently overwrite; explicit conflict resolution updates revision',async()=>{const x=syncFixture(),a=x.make(),b=x.make();await a.open(x.scope);await b.open(x.scope);a.edit('tab A');await a.flush();b.edit('tab B');assert.equal(await b.flush(),false);assert.equal(x.snapshot().state,'conflict');assert.equal(x.snapshot().body,'tab B');assert.equal(await b.resolve('local'),true);assert.equal((await x.f.read()).body,'tab B');a.reset();b.reset();});
test('persisted fence before dispatch remains after a new synchronizer opens',async()=>{const x=syncFixture(),a=x.make();await a.open(x.scope);a.edit('send intent');const ticket=await a.prepareSend();assert.equal(ticket.body,'send intent');assert.equal((await x.f.read()).reviewRequired,true);a.reset();const b=x.make();await b.open(x.scope);assert.equal(x.snapshot().state,'review');assert.equal(await b.prepareSend(),false);assert.equal(await b.resolveReview(false),true);assert.equal((await x.f.read()).reviewRequired,false);b.reset();});
test('confirmed send clears exact draft, not a different revision',async()=>{const x=syncFixture(),a=x.make();await a.open(x.scope);a.edit('text to send');const ticket=await a.prepareSend();assert.equal(await a.clearSent(ticket),true);assert.equal((await x.f.read()).body,'');assert.equal((await x.f.read()).reviewRequired,false);a.reset();});
test('a lost fence-save response cannot authorize a send',async()=>{const x=syncFixture(),a=x.make();await a.open(x.scope);a.edit('text');await a.flush();const put=x.api.put;x.api.put=async(...args)=>{await put(...args);throw Error('network response lost');};assert.equal(await a.prepareSend(),false);assert.equal((await x.f.read()).reviewRequired,true);a.reset();});
test('reset invalidates late reads and prevents account crossover',async()=>{const x=syncFixture();await x.f.write('prior actor',0);let finish;const get=x.api.get;x.api.get=(...args)=>new Promise(r=>{finish=async()=>r(await get(...args));});const a=x.make();const p=a.open(x.scope);a.reset();x.invalidate();await finish();await p;assert.notEqual(x.snapshot()?.body,'prior actor');});
test('known unsupported conversation retains existing send path, not a false draft save',async()=>{const x=syncFixture();x.api.get=async()=>{throw {response:{status:422,data:{error:{code:'DRAFT_NOT_SUPPORTED'}}}};};const a=x.make();await a.open(x.scope,'text');assert.equal(x.snapshot().state,'unsupported');assert.equal(await a.prepareSend(),null);a.reset();});
test('ordinary errors cannot silently downgrade to unsupported',async()=>{const x=syncFixture();x.api.get=async()=>{throw {response:{status:503}};};const a=x.make();await a.open(x.scope,'text');assert.equal(x.snapshot().state,'error');assert.equal(await a.prepareSend(),false);a.reset();});
test('known offline and pre-dispatch failures allow explicit retry; unknown POST never auto retries',()=>{assert.equal(canRetryConversaSend(beforeConversaDispatch(false)),true);assert.equal(beforeConversaDispatch(true),null);assert.equal(canRetryConversaSend(conversaDispatchFailure(Error(),{dispatched:false})),true);for(const e of [Error('offline'),{response:{status:409}},{response:{status:500}}]){const s=conversaDispatchFailure(e,{dispatched:true});assert.equal(s.kind,'review');assert.equal(canRetryConversaSend(s),false);assert.equal(blocksConversaSend(s),true);}assert.equal(conversaDispatchFailure(Error(),{accepted:true}).kind,'recorded');});
test('send recovery is scoped and cleared at identity change',()=>{const m=createConversaSendRecovery();m.set('actor:1:thread:2',{kind:'review'});assert.equal(m.get('actor:1:thread:3'),null);assert.equal(m.get('actor:2:thread:2'),null);m.clear();assert.equal(m.get('actor:1:thread:2'),null);});

// 09B-1: one exact reviewed revision reserves at most one dispatch. These
// execute the real service with a deterministic SQL adapter, not native locks.
test('09B: unarmed, wrong-text, stale and wrong-scope dispatches are refused',async()=>{
  const f=fixture();await f.write('message',0);
  await assert.rejects(f.claim('message',1),code('DRAFT_REVISION_CONFLICT'));
  await f.write('message',1,true);
  for(const [body,revision,extra] of [['different',2,{}],['message',1,{}]])await assert.rejects(f.claim(body,revision,extra),code('DRAFT_REVISION_CONFLICT'));
  for(const extra of [{expectedActorId:2},{agencyId:99}])await assert.rejects(f.claim('message',2,extra),code('DRAFT_ACCESS_DENIED'));
  await assert.rejects(f.claim('message',2,{actor:{id:2,role:'provider'},expectedActorId:2}),code('DRAFT_REVISION_CONFLICT'));
  f.allowed=false;await assert.rejects(f.claim('message',2),e=>e.status===403);
  assert.equal(f.rows.get('1:11').dispatch_revision,undefined);
});
test('09B: competing native and queue submissions using the same revision have a single winner',async()=>{
  const f=fixture();await f.write('message',0);await f.write('message',1,true);
  const results=await Promise.allSettled([f.claim('message',2),f.claim('message',2)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.code,'DRAFT_REVISION_CONFLICT');
  assert.equal(f.rows.get('1:11').dispatch_revision,2);assert.equal((await f.read()).reviewRequired,true);
});
test('09B: claim acknowledgement loss is not permission to dispatch again',async()=>{
  const f=fixture();await f.write('message',0);await f.write('message',1,true);
  const execute=f.db.execute;f.db.execute=async(sql,params)=>{const result=await execute(sql,params);if(sql.startsWith('UPDATE conversa_native_thread_drafts SET dispatch_revision'))throw Error('claim response lost');return result;};
  await assert.rejects(f.claim('message',2));f.db.execute=execute;
  await assert.rejects(f.claim('message',2),code('DRAFT_REVISION_CONFLICT'));assert.equal((await f.read()).reviewRequired,true);
});
test('09B: a later explicit resolution and new revision do not revive a prior ticket',async()=>{
  const f=fixture();await f.write('message',0);await f.write('message',1,true);await f.claim('message',2);
  await f.write('',2,false,{resolveReview:true});await f.write('new message',3);await f.write('new message',4,true);
  await assert.rejects(f.claim('message',2),code('DRAFT_REVISION_CONFLICT'));
  await f.claim('new message',5);assert.equal(f.rows.get('1:11').dispatch_revision,5);
});
test('09B: target resolver never creates a thread and refuses ambiguity or mismatched agency',async()=>{
  const f={calls:[],rows:[{id:11,client_id:null,company_event_id:null}],authorized:[]};
  const input={db:{execute:async(sql,params)=>{f.calls.push({sql,params});return [f.rows];}},authorizeThread:async(...args)=>f.authorized.push(args),actor:{id:1,role:'provider'},agencyId:10,person:{personKey:'user:2@10',agencyId:10,userId:2,kinds:['staff']}};
  assert.deepEqual(await resolveHubNativeDraftTarget(input),{actorId:1,agencyId:10,threadId:11,personKey:'user:2@10',recipientId:2});
  assert.deepEqual(f.calls[0].params,[1,2,10]);assert.match(f.calls[0].sql,/organization_id IS NULL/);assert.match(f.calls[0].sql,/COUNT\(\*\).*?=2 LIMIT 2/);assert.deepEqual(f.authorized,[[1,11]]);
  for(const patch of [{agencyId:20},{actor:{id:1,role:'client_guardian'}},{person:{...input.person,clientId:9}},{person:{...input.person,userId:1}},{person:{...input.person,kinds:['guardian']}}])assert.equal(await resolveHubNativeDraftTarget({...input,...patch}),null);
  assert.equal(f.calls.length,1);
  for(const rows of [[],[{id:11},{id:12}],[{id:11,client_id:7}],[{id:11,company_event_id:2}]]){f.rows=rows;assert.equal(await resolveHubNativeDraftTarget(input),null);}
  f.rows=[{id:11}];await assert.rejects(resolveHubNativeDraftTarget({...input,authorizeThread:async()=>{throw Object.assign(Error('denied'),{status:403});}}),e=>e.status===403);
  assert.ok(f.calls.every(c=>c.sql.trim().startsWith('SELECT')));
});
test('09B: reopening a clean cached draft honors a tombstone from the other surface',async()=>{
  const x=syncFixture(),a=x.make(),b=x.make();await a.open(x.scope);a.edit('previous draft');await a.flush();a.deactivate();
  await b.open(x.scope);const ticket=await b.prepareSend();await b.clearSent(ticket);
  await a.open(x.scope,'previous draft');assert.equal(x.snapshot().body,'');assert.equal(x.snapshot().state,'saved');assert.equal((await x.f.read()).body,'');a.reset();b.reset();
});
test('09B: new unsaved local text conflicts with a remote tombstone rather than resurrecting it silently',async()=>{
  const x=syncFixture();await x.f.write('old',0);await x.f.write('',1);const a=x.make();await a.open(x.scope,'unsaved local text');
  assert.equal(x.snapshot().state,'conflict');assert.equal(x.snapshot().body,'unsaved local text');assert.equal((await x.f.read()).body,'');assert.equal(await a.resolve('remote'),true);assert.equal(x.snapshot().body,'');a.reset();
});
test('09B: a capability-advertised ticket is bound to its exact actor, agency, thread and revision',async()=>{
  const x=syncFixture(),get=x.api.get;x.api.get=async(...args)=>{const {data}=await get(...args);return {data:{...data,dispatchFence:true}};};
  const a=x.make();await a.open(x.scope);a.edit('message');const ticket=await a.prepareSend();assert.deepEqual(ticket.dispatch,{expectedActorId:1,agencyId:10,threadId:11,revision:2});
  await x.f.claim('message',ticket.dispatch.revision);assert.equal(await a.clearSent(ticket),true);a.reset();
});
test('09B: late completion cannot clear a newer reviewed revision even when text matches',async()=>{
  const x=syncFixture(),a=x.make();await a.open(x.scope);a.edit('same text');const old=await a.prepareSend();await a.resolveReview(false);const newer=await a.prepareSend();assert.notEqual(old.revision,newer.revision);assert.equal(await a.clearSent(old),false);assert.equal((await x.f.read()).reviewRequired,true);assert.equal(await a.clearSent(newer),true);a.reset();
});
test('09B: revocation on save removes cached draft text and does not authorize sending',async()=>{
  const x=syncFixture(),a=x.make();await a.open(x.scope);a.edit('private draft');x.f.allowed=false;assert.equal(await a.flush(),false);assert.equal(x.snapshot().body,'');assert.equal(await a.prepareSend(),false);a.reset();
});

// 09B-3A: explicit exact-revision evidence, no speculative delivery claims.
test('receipt query only on explicit review, not normal reads or unarmed drafts',async()=>{
  const f=fixture();await f.write('synthetic text',0);await f.service.read({...f.input,reviewEvidence:true});assert.equal(f.calls.filter(c=>c.sql.startsWith('SELECT message_id')).length,0);
  await f.write('synthetic text',1,true);await f.read();assert.equal(f.calls.filter(c=>c.sql.startsWith('SELECT message_id')).length,0);
  const read=await f.service.read({...f.input,reviewEvidence:true});assert.deepEqual(read.sendEvidence,{kind:'unknown',revision:2});
});
test('atomic persistence callback records only the exact actor, agency, thread and revision',async()=>{
  const f=fixture();await f.write('synthetic text',0);await f.write('synthetic text',1,true);
  let calls=0;const commit=()=>f.service.claimDispatch({...f.input,body:'synthetic text',revision:2},async db=>{assert.equal(db,f.db);calls++;return 501;});
  assert.deepEqual(await commit(),{revision:2,messageId:501});await assert.rejects(commit(),code('DRAFT_REVISION_CONFLICT'));assert.equal(calls,1);
  assert.deepEqual((await f.service.read({...f.input,reviewEvidence:true})).sendEvidence,{kind:'recorded',revision:2,messageId:501});
  assert.deepEqual(await f.service.read({...f.input,actor:{id:2,role:'provider'},expectedActorId:2,reviewEvidence:true}),{revision:0,body:'',reviewRequired:false});
  await assert.rejects(f.service.read({...f.input,agencyId:20,reviewEvidence:true}),code('DRAFT_ACCESS_DENIED'));
  f.allowed=false;await assert.rejects(f.service.read({...f.input,reviewEvidence:true}),e=>e.status===403);
});
test('recorded receipt blocks manual nonempty review unlock, permits discard, does not taint later revision',async()=>{
  const f=fixture();await f.write('same text',0);await f.write('same text',1,true);
  await f.service.claimDispatch({...f.input,body:'same text',revision:2},async()=>501);
  await assert.rejects(f.write('same text',2,false,{resolveReview:true,protectReceipts:true}),code('DRAFT_ALREADY_RECORDED'));
  assert.equal((await f.read()).reviewRequired,true);await f.write('',2,false,{resolveReview:true,protectReceipts:true});
  await f.write('same text',3);await f.write('same text',4,true);
  assert.deepEqual((await f.service.read({...f.input,reviewEvidence:true})).sendEvidence,{kind:'unknown',revision:5});assert.equal(f.receipts.size,1);
});
test('legacy queue reservation remains unknown rather than falsely declaring not sent',async()=>{
  const f=fixture();await f.write('queued text',0);await f.write('queued text',1,true);await f.claim('queued text',2);
  assert.deepEqual((await f.service.read({...f.input,reviewEvidence:true})).sendEvidence,{kind:'unknown',revision:2});assert.equal(f.receipts.size,0);
});
function receiptSyncFixture(){
  const x=syncFixture();const get=x.api.get;x.api.get=async(path,c)=>({data:{...(c.params.reviewEvidence==='1'?await x.f.service.read({...x.f.input,reviewEvidence:true}):(await get(path,c)).data),receiptCheck:true,dispatchFence:true}});
  return x;
}
test('lost response can be reconciled after reload without resending or clearing automatically',async()=>{
  const x=receiptSyncFixture(),a=x.make();await a.open(x.scope);a.edit('text to send');const ticket=await a.prepareSend();
  await x.f.service.claimDispatch({...x.f.input,body:ticket.body,revision:ticket.revision},async()=>501);a.reset();
  const b=x.make();await b.open(x.scope);assert.equal(x.snapshot().sendEvidence,null);assert.equal(x.snapshot().state,'review');
  assert.equal(await b.checkReviewEvidence(),true);assert.deepEqual(x.snapshot().sendEvidence,{kind:'recorded',revision:2,messageId:501});
  assert.equal(await b.resolveReview(false),false);assert.equal((await x.f.read()).reviewRequired,true);assert.equal(await b.prepareSend(),false);
  assert.equal(await b.resolveReview(true),true);assert.equal((await x.f.read()).body,'');b.reset();
});
test('absent receipt leaves review latch intact and does not dispatch',async()=>{
  const x=receiptSyncFixture(),a=x.make();await a.open(x.scope);a.edit('unknown');await a.prepareSend();assert.equal(await a.checkReviewEvidence(),false);assert.equal(x.snapshot().sendEvidence.kind,'unknown');assert.equal(await a.prepareSend(),false);assert.equal((await x.f.read()).reviewRequired,true);a.reset();
});
test('stale evidence response cannot populate another account or activation',async()=>{
  const x=receiptSyncFixture(),a=x.make();await a.open(x.scope);a.edit('text');await a.prepareSend();let finish;const get=x.api.get;x.api.get=(...args)=>new Promise(r=>{finish=async()=>r(await get(...args));});
  const pending=a.checkReviewEvidence();a.reset();x.invalidate();await finish();assert.equal(await pending,false);assert.notEqual(x.snapshot().sendEvidence.kind,'recorded');
});
test('changed server revision is reported without overwriting local reviewed writing',async()=>{
  const x=receiptSyncFixture(),a=x.make();await a.open(x.scope);a.edit('old');const ticket=await a.prepareSend();await x.f.write('',ticket.revision,false,{resolveReview:true});
  assert.equal(await a.checkReviewEvidence(),false);assert.equal(x.snapshot().sendEvidence.kind,'changed');assert.equal(x.snapshot().body,'old');a.reset();
});
test('revoked receipt read purges visible private draft and fails closed',async()=>{
  const x=receiptSyncFixture(),a=x.make();await a.open(x.scope);a.edit('private');await a.prepareSend();x.api.get=async()=>{throw {response:{status:403}};};assert.equal(await a.checkReviewEvidence(),false);assert.equal(x.snapshot().body,'');assert.equal(x.snapshot().state,'error');assert.equal(await a.prepareSend(),false);a.reset();
});
test('a review action cannot unlock a newer revision even if the same text is present',async()=>{
  const x=receiptSyncFixture(),a=x.make();await a.open(x.scope);a.edit('same text');const old=await a.prepareSend();await x.f.write('same text',old.revision,false,{resolveReview:true});await x.f.write('same text',old.revision+1,true);
  assert.equal(await a.resolveReview(false),false);assert.equal(x.snapshot().sendEvidence.kind,'changed');assert.equal((await x.f.read()).reviewRequired,true);a.reset();
});
