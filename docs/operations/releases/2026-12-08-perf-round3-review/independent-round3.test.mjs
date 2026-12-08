import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { planUnreadBatchScope, UNREAD_BATCH_LEGACY_REQUIRED, UNREAD_BATCH_SCOPE_MISMATCH } from '../../../../backend/src/services/conversaUnreadBatchScope.js';
import { createConversaUnreadSnapshot } from '../../../../backend/src/services/conversaUnreadSnapshot.js';
import { mailboxAccessCteSql, resolvedMailboxVisibilitySql } from '../../../../backend/src/services/privateMailboxPolicy.js';
const fixed = new Date('2026-12-08T12:00:00Z');
const err = (code, status) => Object.assign(new Error('synthetic failure'), { code, status });

test('empty lower authorized tenant remains the global policy anchor', () => {
  assert.deepEqual(planUnreadBatchScope([9,2,5], [{agency_id:5},{agency_id:null}],true), {agencyIds:[2,5],includeGlobal:true});
});
test('global only uses first surviving authorized tenant', () => {
  assert.deepEqual(planUnreadBatchScope([9,5], [{agency_id:null}],true), {agencyIds:[5],includeGlobal:true});
});
test('preview never adds global partition or unrelated tenant', () => {
  assert.deepEqual(planUnreadBatchScope([5], [{agency_id:null},{agency_id:9},{agency_id:5}],false), {agencyIds:[5],includeGlobal:false});
});
test('no active conversations does not run aggregation', () => {
  assert.deepEqual(planUnreadBatchScope([2,5], [],true), {agencyIds:[],includeGlobal:false});
});
test('legacy global mailbox reference is routed to per-org policy', () => {
  assert.throws(()=>planUnreadBatchScope([2,5],[{agency_id:5,cross_global_mailbox:'1'}],true), {code:UNREAD_BATCH_LEGACY_REQUIRED});
});
test('two different non-null mailbox tenant references are not a legacy exception', () => {
  assert.throws(()=>planUnreadBatchScope([2,5],[{agency_id:5,cross_global_mailbox:1,cross_tenant_mailbox:1}],true), {code:UNREAD_BATCH_SCOPE_MISMATCH});
});
function fixture({batch,read}={}) {
  const calls=[];let batchCalls=0;
  const snapshot=createConversaUnreadSnapshot({listOrganizations:async()=>[9,2,5,2],readEmailBatch:async (...args)=>{batchCalls++;return batch(...args);},
    readEmail:async (_u,id,global,preview)=>{calls.push([id,global,preview]);return read ? read(id,global,preview) : {email:global?3:2};},readChat:async()=>({internal:1}),now:()=>fixed});
  return {snapshot,calls,batchCalls:()=>batchCalls};
}
test('normal batch uses single invocation and does not trigger legacy',async()=>{
  const f=fixture({batch:async()=>({email:7})});const r=await f.snapshot({user:{id:7}});assert.equal(r.unread,8);assert.equal(f.batchCalls(),1);assert.deepEqual(f.calls,[]);
});
test('aggregate denial reauthorizes each organization instead of returning false zero',async()=>{
  const f=fixture({batch:async()=>{throw err(null,403);},read:async(id,global)=>{if(id===2)throw err(null,403);return {email:global?3:2};}});
  const r=await f.snapshot({user:{id:7}});assert.equal(r.status,'complete');assert.equal(r.unread,6);assert.ok(f.calls.some(a=>a[0]===5&&a[1]));assert.equal(f.calls.filter(a=>a[1]).length,2);
});
test('legacy exception uses old partition once, not plus batch totals',async()=>{
  const f=fixture({batch:async()=>{throw err(UNREAD_BATCH_LEGACY_REQUIRED);}});const r=await f.snapshot({user:{id:7}});assert.equal(r.unread,8);assert.deepEqual(f.calls.sort((a,b)=>a[0]-b[0]),[[2,true,null],[5,false,null],[9,false,null]]);
});
test('cross-tenant mismatch yields partial null, never a legacy read',async()=>{
  const f=fixture({batch:async()=>{throw err(UNREAD_BATCH_SCOPE_MISMATCH);}});const r=await f.snapshot({user:{id:7}});assert.equal(r.status,'partial');assert.equal(r.unread,null);assert.equal(r.unreadByChannel,null);assert.deepEqual(f.calls,[]);
});
test('storage failure stays partial; does not amplify load by falling back',async()=>{
  const f=fixture({batch:async()=>{throw err('ETIMEDOUT');}});const r=await f.snapshot({user:{id:7}});assert.equal(r.status,'partial');assert.equal(r.unread,null);assert.deepEqual(f.calls,[]);
});
test('all per-organization denials remain authoritative chat-only result',async()=>{
  const f=fixture({batch:async()=>{throw err(null,404);},read:async()=>{throw err(null,403);}});const r=await f.snapshot({user:{id:7}});assert.equal(r.status,'complete');assert.equal(r.unread,1);
});
test('missing CTE row for existing private mailbox is not public in hardened batch',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE communication_inboxes(id INT,agency_id INT,kind TEXT,owner_user_id INT);
    CREATE TABLE communication_conversations(id INT,agency_id INT,inbox_id INT);
    INSERT INTO communication_inboxes VALUES (1,2,'shared',NULL),(2,9,'personal',88),(3,5,'shared',NULL),(4,2,'personal',88);
    INSERT INTO communication_conversations VALUES (1,2,1),(2,2,2),(3,2,3),(4,2,4),(5,2,NULL),(6,2,999);`);
  const model=readFileSync(new URL('../../../../backend/src/models/CommunicationConversation.model.js',import.meta.url),'utf8').split('static async attentionSummaryBatch')[1];
  const guard=model.match(/`\(c\.inbox_id IS NULL OR \(i\.id IS NOT NULL AND i\.agency_id <=> c\.agency_id\)[\s\S]*?\)`/)[0].slice(1,-1).replace('<=>','IS');
  const sql=`WITH mailbox_access AS (SELECT *,owner_user_id AS inferred_owner_user_id,(kind='personal' OR owner_user_id IS NOT NULL) AS individual_mailbox FROM communication_inboxes WHERE agency_id IN (2,5)) SELECT c.id FROM communication_conversations c LEFT JOIN mailbox_access i ON i.id=c.inbox_id WHERE ${resolvedMailboxVisibilitySql(7,'i')} `;
  assert.deepEqual(db.prepare(sql+'ORDER BY c.id').all().map(r=>r.id),[1,2,3,5,6]);
  assert.deepEqual(db.prepare(sql+'AND '+guard+' ORDER BY c.id').all().map(r=>r.id),[1,5,6]);db.close();
});
test('both mobile list and count retain original unscoped mailbox coverage',()=>{
  const source=readFileSync(new URL('../../../../backend/src/services/mobile/conversa.service.js',import.meta.url),'utf8');
  assert.equal((source.match(/const mailboxScope=\{agencyId,includeGlobal:false\};/g)||[]).length,2);
  assert.match(mailboxAccessCteSql({agencyId:null,includeGlobal:false}),/WHERE 1=1/);
  assert.doesNotMatch(source,/agencyIds:scope\.agencyIds,includeGlobal:false/);
});
