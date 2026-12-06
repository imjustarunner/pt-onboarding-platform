// Execute actual controller/service source in an isolated module graph. Only
// boundary dependencies are substituted; no real DB, network or app startup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createCurrentCommunicationReader } from '../../src/services/communicationCollectionAccessPolicy.js';
import { AsyncLocalStorage } from 'node:async_hooks';

async function loadSource(path, overrides) {
  const source = await readFile(new URL(`../../src/${path}`, import.meta.url), 'utf8');
  const context = vm.createContext({ console: { warn() {}, log() {}, error() {} }, URL, Buffer, setTimeout, clearTimeout, process: {env:{}} });
  const names = new Map();
  for (const match of source.matchAll(/\bimport\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const [, clause, spec] = match;
    const exports = new Set();
    const named = clause.match(/\{([^}]+)\}/);
    if (named) for(const field of named[1].split(',')) { const n=field.trim().split(/\s+as\s+/)[0]; if(n)exports.add(n); }
    if (!clause.trim().startsWith('{') && !clause.trim().startsWith('*')) exports.add('default');
    names.set(spec,exports);
  }
  const modules=new Map();
  function stub(spec) {
    if(modules.has(spec))return modules.get(spec);
    const supplied=overrides[spec] || {};
    const exports=[...new Set([...(names.get(spec)||[]),...Object.keys(supplied)])];
    const m=new vm.SyntheticModule(exports,function(){for(const n of exports)this.setExport(n,Object.hasOwn(supplied,n)?supplied[n]:(()=>{throw new Error(`Unexpected boundary ${spec}:${n}`)}));},{context,identifier:spec});
    modules.set(spec,m);return m;
  }
  const root=new vm.SourceTextModule(source,{context,identifier:path,importModuleDynamically:async spec=>{const m=stub(spec);if(m.status==='unlinked')await m.link(()=>{throw new Error('Unexpected nested import')});if(m.status==='linked')await m.evaluate();return m;}});
  await root.link(spec=>stub(spec));await root.evaluate();return root.namespace;
}
const plain=v=>JSON.parse(JSON.stringify(v));
const deny=()=>Object.assign(new Error('revoked'),{status:403});
function response(){return {body:null,code:200,headers:{},status(n){this.code=n;return this;},json(value){this.body=plain(value);return this;},set(k,v){this.headers[k]=v;return this;}};}
async function inboxFixture(){
 const roleByAgency=new Map([[1,'support'],[2,'provider']]), calls=[], context=new AsyncLocalStorage();
 const actor={id:7,role:'support',scopedAgencyId:1};
 const withCurrentCommunicationAgency=createCurrentCommunicationReader({resolvePrincipal:async(user,aid)=>{calls.push(['principal',aid]);const role=roleByAgency.get(aid);if(!role)throw deny();return {principal:{...user,role,scopedAgencyId:aid},access:{role}};},runWithAccess:(aid,work)=>context.run(aid,work)});
 let countError=null;
 const module=await loadSource('controllers/unifiedInbox.controller.js',{
 '../services/communicationCollectionAccess.service.js':{withCurrentCommunicationAgency},
 '../services/personalMailbox.service.js':{isPersonalMailboxEligibleRole:r=>r==='provider'},
 '../models/User.model.js':{default:{getAgencies:async()=>[{id:1},{id:2}]}},
 '../services/unifiedInbox.service.js':{
 listConversations:async opts=>{calls.push(['list',plain(opts),context.getStore()]);return [{id:opts.agencyId*10}];},
 listInboxes:async opts=>{calls.push(['inboxes',plain(opts),context.getStore()]);return [];},
 getAttentionSummary:async opts=>{calls.push(['summary',plain(opts),context.getStore()]);return {unread:1,unreadByChannel:{email:1}};},
 reviewInboxNotices:async opts=>{calls.push(['review',plain(opts),context.getStore()]);return {reviewed:0};}},
 '../services/messagesHub.service.js':{countHubChatUnreadThreads:async()=>{if(countError)throw countError;return {internal:2};}}
 });
 async function invoke(name,query={},extra={}) { const req={user:actor,query:{agencyId:'2',...query},...extra},res=response(),errors=[];await module[name](req,res,e=>errors.push(e));return {res,errors,req}; }
 return {invoke,roleByAgency,calls,actor,failCount:()=>countError=new Error('count db unavailable')};
}
test('actual unified list uses resource role, personal scope, and target async context',async()=>{const f=await inboxFixture();const {res,errors}=await f.invoke('getUnifiedConversations');assert.equal(errors.length,0);assert.deepEqual(res.body,{conversations:[{id:20}]});const [,opts,scope]=f.calls.find(c=>c[0]==='list');assert.equal(opts.scopeToUserId,7);assert.equal(opts.isAdminViewer,false);assert.equal(opts.syncTickets,false);assert.equal(opts.viewer.role,'provider');assert.equal(scope,2);assert.equal(f.actor.role,'support');});
test('actual inbox listing and attention summary use current target role',async()=>{const f=await inboxFixture();await f.invoke('getUnifiedInboxes');const [,opts,scope]=f.calls.find(c=>c[0]==='inboxes');assert.equal(opts.includeShared,false);assert.equal(scope,2);const {res,errors}=await f.invoke('getUnifiedAttentionSummary');assert.equal(errors.length,0);assert.equal(res.body.summary.unread,1);assert.equal(f.calls.find(c=>c[0]==='summary')[1].scopeToUserId,7);});
test('actual batch handles a support tenant and provider tenant independently',async()=>{const f=await inboxFixture();const {res,errors}=await f.invoke('getUnifiedConversations',{hubScope:'1',agencyScopes:JSON.stringify([{agencyId:1,offset:0},{agencyId:2,offset:2}])});assert.equal(errors.length,0);assert.equal(res.body.conversations.length,2);const calls=f.calls.filter(c=>c[0]==='list');assert.deepEqual(calls.map(c=>[c[1].agencyId,c[1].viewer.role,c[2],c[1].scopeToUserId]).sort(),[[1,'support',1,7],[2,'provider',2,7]]);});
test('actual folder, summary and notice review deny a revoked tenant before reading or mutating it',async()=>{const f=await inboxFixture();f.roleByAgency.delete(2);for(const name of ['getUnifiedInboxes','getUnifiedConversations','getUnifiedAttentionSummary','postReviewInboxNotices']){const {errors,res}=await f.invoke(name);assert.ok(errors[0]?.status===403||res.code===403,name);assert.equal(res.body,null,name);}assert.ok(!f.calls.some(c=>['list','inboxes','summary','review'].includes(c[0])));});
test('actual preview request cannot select a different agency; selected preview excludes global records',async()=>{const f=await inboxFixture();const other=await f.invoke('getUnifiedConversations',{}, {auricwellPreview:{agencyId:1}});assert.equal(other.errors[0].status,403);const allowed=await f.invoke('getUnifiedConversations',{}, {auricwellPreview:{agencyId:2}});assert.equal(allowed.errors.length,0);assert.equal(f.calls.find(c=>c[0]==='list')[1].includeGlobal,false);});
test('actual attention route does not report an email-only count when chat count failed',async()=>{const f=await inboxFixture();f.failCount();const {res,errors}=await f.invoke('getUnifiedAttentionSummary',{hubScope:'1'});assert.equal(errors[0].message,'count db unavailable');assert.equal(res.body,null);});
test('actual Pulse refuses revoked membership before reading receipts or writing views',async()=>{const queries=[],mod=await loadSource('controllers/chatPulse.controller.js',{'../config/database.js':{default:{execute:async(s,p)=>{queries.push([s,p]);return [[{id:10}]];}}},'../services/chatResourceAccess.service.js':{requireCurrentChatThreadAccess:async()=>{throw deny();}}});for(const name of ['getMessagePulse','recordMessageViews']){queries.length=0;const res=response(),errors=[];await mod[name]({user:{id:7},params:{threadId:'10',messageId:'20'},body:{messageIds:[20]}},res,e=>errors.push(e));assert.equal(errors[0].status,403);assert.equal(queries.length,1);assert.ok(queries[0][0].startsWith('SELECT'));assert.equal(res.body,null);}});
test('actual topic lookup rejects revoked participant before returning a topic/thread identity',async()=>{const queries=[],mod=await loadSource('services/chatTopics.service.js',{'node:crypto':{randomUUID:()=>{throw new Error('not reached');}},'../config/database.js':{default:{execute:async(s,p)=>{queries.push([s,p]);return [[{thread_id:10}]];},getConnection:()=>assert.fail('no transaction allowed')}},'./chatResourceAccess.service.js':{requireCurrentChatThreadAccess:async()=>{throw deny();}}});await assert.rejects(mod.findExistingTopicThread({userId:7,otherUserId:8,legacyRootMessageId:20,agencyId:1,messageChannel:'internal'}),{status:403});await assert.rejects(mod.resolveChatTopic({userId:7,threadId:10,topicId:'existing'}),{status:403});assert.equal(queries.length,2);});
test('actual reaction reader denies stale participant before exposing reaction metadata',async()=>{const queries=[],mod=await loadSource('controllers/chatReactions.controller.js',{'../config/database.js':{default:{execute:async(s,p)=>{queries.push([s,p]);return [[{thread_id:10}]];}}},'../services/chatResourceAccess.service.js':{requireCurrentChatThreadAccess:async()=>{throw deny();}},'../services/familySecureMessageAccess.service.js':{canReadFamilySecureMessage:async()=>assert.fail('no message-level read after denial')}});const res=response(),errors=[];await mod.listReactions({user:{id:7},params:{messageId:'20'}},res,e=>errors.push(e));assert.equal(errors.length,0);assert.equal(res.code,403);assert.equal(queries.length,1);});
