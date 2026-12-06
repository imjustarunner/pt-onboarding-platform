import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { chatCollectionFilterSql, createChatCollectionAccess, linkedInternalOrganizationSql, activeChatActorSql, directOrLinkedChatAgencySql } from '../../src/services/chatCurrentAccessPolicy.js';
import { createCurrentCommunicationReader } from '../../src/services/communicationCollectionAccessPolicy.js';
import { AsyncLocalStorage } from 'node:async_hooks';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,role TEXT,is_active INT,is_archived INT,is_assistant_account INT,status TEXT);
    CREATE TABLE agencies(id INTEGER PRIMARY KEY,is_active INT,is_archived INT);
    CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active INT);
    CREATE TABLE organization_affiliations(organization_id INT,agency_id INT,is_active INT);
    CREATE TABLE agency_schools(school_organization_id INT,agency_id INT,is_active INT);
    CREATE TABLE chat_threads(id INTEGER PRIMARY KEY,agency_id INT,organization_id INT,thread_type TEXT,client_id INT,message_channel TEXT,company_event_id INT);
    CREATE TABLE chat_thread_participants(thread_id INT,user_id INT);
    CREATE TABLE family_shared_conversations(thread_id INT);
    CREATE TABLE dependent_portal_threads(thread_id INT);
    CREATE TABLE dependent_private_conversations(thread_id INT);
    CREATE TABLE messages(id INTEGER PRIMARY KEY,thread_id INT,body TEXT);
    INSERT INTO users VALUES(7,'provider',1,0,0,'ACTIVE'),(8,'support',1,0,0,'ACTIVE');
    INSERT INTO agencies VALUES(1,1,0),(2,1,0),(3,1,0),(4,1,0),(5,0,0),(6,1,1),(11,1,0);
    INSERT INTO user_agencies VALUES(7,1,1),(7,2,0),(7,5,1),(7,6,1),(7,11,1),(8,2,1);
    INSERT INTO organization_affiliations VALUES(11,1,1);
    INSERT INTO agency_schools VALUES(11,2,1);
    INSERT INTO chat_threads VALUES
      (10,1,NULL,'direct',NULL,'internal',NULL),
      (20,2,NULL,'direct',NULL,'internal',NULL),
      (30,3,NULL,'group',NULL,'internal',NULL),
      (40,4,NULL,'channel',NULL,'internal',NULL),
      (50,5,NULL,'direct',NULL,'internal',NULL),
      (60,6,NULL,'direct',NULL,'internal',NULL),
      (71,1,11,'direct',NULL,'internal',NULL),
      (72,2,11,'direct',NULL,'internal',NULL),
      (80,2,NULL,'group',NULL,'internal',99),
      (90,2,NULL,'client_secure',101,'secure',NULL),
      (91,2,NULL,'client_secure',102,'secure',NULL),
      (92,2,NULL,'direct',NULL,'internal',NULL),
      (93,2,NULL,'direct',NULL,'internal',NULL),
      (99,1,NULL,'direct',NULL,'internal',NULL);
    INSERT INTO chat_thread_participants SELECT id,7 FROM chat_threads WHERE id<>99;
    INSERT INTO chat_thread_participants VALUES(99,8);
    INSERT INTO dependent_portal_threads VALUES(92);
    INSERT INTO family_shared_conversations VALUES(93);
    INSERT INTO messages SELECT id*10,id,'synthetic body '||id FROM chat_threads;`);
  const calls = [], grants = new Map([[3,{platformAccessOnly:true,role:'provider'}], [4,{financialAccessOnly:true,permissions:{has_billing_access:false}}]]);
  const special = new Set([80,90,92]);
  let providerFailure = null;
  const db = { execute: async (sql, params) => { calls.push(['sql',sql,params]); return [sqlite.prepare(sql).all(...params)]; } };
  const prepare = createChatCollectionAccess({ db,
    readAccess: async (uid, aid) => { calls.push(['grant',uid,aid]); if(providerFailure) throw providerFailure; return grants.get(aid) || null; },
    requireSpecialAccess: async (uid, tid, options) => { calls.push(['special',uid,tid,options]); if (!special.has(tid)) throw Object.assign(new Error('special denied'),{status:403}); }
  });
  const list = (scope, suffix='') => sqlite.prepare(`SELECT t.id FROM chat_threads t WHERE ${scope('t')} ORDER BY t.id ${suffix}`).all().map(r=>r.id);
  const reader = (id) => sqlite.prepare(`SELECT t.id FROM chat_threads t JOIN chat_thread_participants p ON p.thread_id=t.id JOIN agencies a ON a.id=t.agency_id AND a.is_active=1 AND COALESCE(a.is_archived,0)=0 JOIN users actor ON actor.id=p.user_id AND ${activeChatActorSql('actor','t')} WHERE p.thread_id=? AND p.user_id=? AND ${directOrLinkedChatAgencySql('p.user_id')}`).get(id,7)?.id;
  return { sqlite, calls, grants, special, prepare, list, reader, fail:(e)=>providerFailure=e };
}

test('ordinary reader and collection agree on current direct grants, inactive tenant, archived tenant and revoked participant', async () => {
  const f=fixture(); const scope=await f.prepare(7);
  assert.deepEqual(f.list(scope),[10,30,71,80,90,92]);
  assert.equal(f.reader(10),10); assert.equal(f.reader(20),undefined); assert.equal(f.reader(50),undefined); assert.equal(f.reader(60),undefined); assert.equal(f.reader(99),undefined);
});
test('revocation before final query removes previews and counts, even after preparing request scope',async()=>{
 const f=fixture(), scope=await f.prepare(7); f.sqlite.exec('UPDATE user_agencies SET is_active=0 WHERE user_id=7 AND agency_id=1');
 assert.deepEqual(f.list(scope),[30,71,80,90,92]); // linked-school grant remains current
 assert.equal(f.reader(10),undefined);
 const count=f.sqlite.prepare(`SELECT COUNT(*) n FROM chat_threads t WHERE ${scope('t')}`).get().n;
 const previews=f.sqlite.prepare(`SELECT m.body FROM messages m JOIN chat_threads t ON t.id=m.thread_id WHERE ${scope('t')} ORDER BY m.id DESC LIMIT 2`).all();
 assert.equal(count,5);assert.deepEqual(previews.map(r=>r.body),['synthetic body 92','synthetic body 90']);
});
test('new current affiliation overrides an older school-to-agency row; linked scope is resource-specific',async()=>{
 const f=fixture();assert.equal(f.reader(71),71);assert.equal(f.reader(72),undefined);
 f.sqlite.exec('UPDATE organization_affiliations SET agency_id=2 WHERE organization_id=11');
 f.sqlite.exec('UPDATE user_agencies SET is_active=0 WHERE user_id=7 AND agency_id=1');
 assert.equal(f.reader(71),undefined);assert.equal(f.reader(72),72);
 const scope=await f.prepare(7);assert.ok(f.list(scope).includes(72));assert.ok(!f.list(scope).includes(71));
});
test('legacy school affiliation remains supported only without current active affiliation',async()=>{
 const f=fixture();f.sqlite.exec('UPDATE organization_affiliations SET is_active=0');
 assert.equal(f.reader(72),72);const scope=await f.prepare(7);assert.ok(f.list(scope).includes(72));
});
test('shared family, event and dependent rows use dedicated authorization rather than an ordinary agency grant',async()=>{
 const f=fixture();const scope=await f.prepare(7);
 assert.deepEqual(f.calls.filter(c=>c[0]==='special').map(c=>c[2]).sort((a,b)=>a-b),[80,90,91,92,93]);
 assert.ok(f.list(scope).includes(90));assert.ok(!f.list(scope).includes(91));assert.ok(!f.list(scope).includes(93));
 f.special.delete(90);assert.ok(!f.list(await f.prepare(7)).includes(90));
});
test('no cross-request grant cache; disabled access-only and legacy grants fail closed',async()=>{
 const f=fixture();assert.ok(f.list(await f.prepare(7)).includes(30));
 f.grants.set(3,{legacyAccessOnly:true,permissions:{has_staff_access:false}});
 assert.ok(!f.list(await f.prepare(7)).includes(30));
 f.grants.set(3,{legacyAccessOnly:true,permissions:{has_staff_access:true}});
 assert.ok(f.list(await f.prepare(7)).includes(30));
});
test('grant evaluation is once per distinct agency, not per ordinary chat',async()=>{
 const f=fixture(); for(let i=100;i<200;i++){f.sqlite.prepare("INSERT INTO chat_threads VALUES(?,3,NULL,'direct',NULL,'internal',NULL)").run(i);f.sqlite.prepare('INSERT INTO chat_thread_participants VALUES(?,7)').run(i);}
 await f.prepare(7);assert.equal(f.calls.filter(c=>c[0]==='grant'&&c[2]===3).length,1);
});
test('SQL authorization happens before LIMIT and count; denied newer rows cannot displace allowed rows',async()=>{
 const f=fixture();const scope=await f.prepare(7);
 const page=f.sqlite.prepare(`SELECT t.id FROM chat_threads t WHERE ${scope('t')} ORDER BY t.id DESC LIMIT 3`).all().map(r=>r.id);
 assert.deepEqual(page,[92,90,80]);assert.equal(f.sqlite.prepare(`SELECT COUNT(*) n FROM chat_threads t WHERE ${scope('t')}`).get().n,6);
});
test('tenant-restricted preview does not inherit an invited event from another company',async()=>{
 const f=fixture();const scope=await f.prepare(7,{strictAgencyId:1,requireActiveAgency:true});
 assert.deepEqual(f.list(scope),[10,71]);assert.equal(f.calls.filter(c=>c[0]==='special').length,0);
});
test('normal scoped feed preserves deliberate invited events but not other organizations',async()=>{
 const f=fixture();const scope=await f.prepare(7,{scopeAgencyId:1,includeCrossAgencyEvents:true});assert.deepEqual(f.list(scope),[10,71,80]);
});
test('internal-only folders do not enumerate secure-family threads',async()=>{
 const f=fixture();const scope=await f.prepare(7,{internalOnly:true});assert.deepEqual(f.list(scope),[10,30,71,80,92]);assert.ok(!f.calls.some(c=>c[0]==='special'&&[90,91].includes(c[2])));
});
test('removed participant is not resurrected by a successful specialty check',async()=>{
 const f=fixture();const scope=await f.prepare(7);f.sqlite.exec('DELETE FROM chat_thread_participants WHERE thread_id=90 AND user_id=7');assert.ok(!f.list(scope).includes(90));
});
for(const [name,sql] of [['inactive','is_active=0'],['archived','is_archived=1'],['terminated',"status='TERMINATED_PENDING'"],['assistant','is_assistant_account=1'],['assistant role',"role='assistant'"]]){
 test(`${name} actor has no ordinary chat grant`,async()=>{const f=fixture();f.sqlite.exec(`UPDATE users SET ${sql} WHERE id=7`);const scope=await f.prepare(7);assert.equal(f.reader(10),undefined);assert.ok(!f.list(scope).some(id=>[10,30,71].includes(id)));});
}
test('access provider errors propagate instead of turning an unknown count into zero',async()=>{const f=fixture();f.fail(Object.assign(new Error('db unavailable'),{code:'ECONNRESET'}));await assert.rejects(f.prepare(7),{code:'ECONNRESET'});});
test('unexpected specialized access failure propagates instead of disappearing from the inbox',async()=>{const f=fixture();const prepare=createChatCollectionAccess({db:{execute:async(s,p)=>[f.sqlite.prepare(s).all(...p)]},readAccess:async()=>null,requireSpecialAccess:async()=>{throw new Error('unavailable')}});await assert.rejects(prepare(7),/unavailable/);});
test('invalid actor, aliases and embedded grant IDs cannot become SQL expressions',()=>{for(const value of ['7 OR 1=1',true,0,-1,1.1,[],null])assert.throws(()=>chatCollectionFilterSql({userId:value}));assert.throws(()=>chatCollectionFilterSql({userId:7},'t;DROP'));assert.throws(()=>chatCollectionFilterSql({userId:7,accessOnlyAgencyIds:['1,2']}));assert.throws(()=>linkedInternalOrganizationSql('p.user_id OR 1=1'));});

function agencyFixture(){
 const context=new AsyncLocalStorage(), calls=[], grants=new Map([[1,'support'],[2,'provider']]);
 const user={id:7,role:'support',scopedAgencyId:1};
 const reader=createCurrentCommunicationReader({resolvePrincipal:async(actor,aid,options)=>{calls.push(['resolve',actor,aid,options]);const role=grants.get(aid);if(!role)throw Object.assign(new Error('missing'),{status:404});return {principal:{...actor,role,scopedAgencyId:aid},access:{role}};},runWithAccess:(aid,work,opts)=>context.run({aid,...opts},work)});
 return {context,calls,grants,user,reader};
}
test('collection uses target agency role instead of selected support role',async()=>{const f=agencyFixture();const result=await f.reader(f.user,2,p=>({role:p.role,scope:f.context.getStore()}));assert.equal(result.role,'provider');assert.deepEqual(result.scope,{aid:2,userId:7,access:{role:'provider'},enforceRole:true});assert.equal(f.user.role,'support');});
test('parallel tenant pages retain isolated async context and do not mutate actor',async()=>{const f=agencyFixture();const results=await Promise.all([1,2].map(a=>f.reader(f.user,a,async p=>{await new Promise(r=>setImmediate(r));return [p.role,f.context.getStore().aid];})));assert.deepEqual(results,[['support',1],['provider',2]]);assert.equal(f.user.scopedAgencyId,1);});
test('revoked organization and narrowed preview are denied before callback',async()=>{const f=agencyFixture();let executed=0;f.grants.delete(2);await assert.rejects(f.reader(f.user,2,()=>executed++),{status:403});await assert.rejects(f.reader(f.user,1,()=>executed++,{previewAgencyId:2}),{status:403});assert.equal(executed,0);assert.equal(f.calls.length,1);});
test('trusted role restriction reaches the actual resource resolver; returned mismatched context denied',async()=>{const f=agencyFixture();await f.reader(f.user,2,()=>null,{restrictBroadMailboxRole:true});assert.equal(f.calls[0][3].restrictBroadMailboxRole,true);const wrong=createCurrentCommunicationReader({resolvePrincipal:async()=>({principal:{id:7,scopedAgencyId:1}}),runWithAccess:()=>assert.fail('must not enter work')});await assert.rejects(wrong(f.user,2,()=>null),{status:403});});
test('infrastructure error is not converted into an empty successful collection',async()=>{const reader=createCurrentCommunicationReader({resolvePrincipal:async()=>{throw Object.assign(new Error('db'),{code:'ETIMEDOUT'})},runWithAccess:()=>assert.fail('no work')});await assert.rejects(reader({id:7},1,()=>null),{code:'ETIMEDOUT'});});

test('legacy provider history rechecks assignment in the final SELECT and delegates mapped or guardian history', async () => {
  const { sqlite } = fixture();
  const sqliteSql = sql => sql.replaceAll('UTC_TIMESTAMP()', 'CURRENT_TIMESTAMP');
  sqlite.exec(`
    ALTER TABLE users ADD COLUMN terminated_at TEXT;
    ALTER TABLE users ADD COLUMN status_expires_at TEXT;
    ALTER TABLE chat_threads ADD COLUMN service_enrollment_id INT DEFAULT 0;
    CREATE TABLE clients(id INT PRIMARY KEY, agency_id INT, provider_id INT);
    CREATE TABLE client_guardians(client_id INT, guardian_user_id INT);
    CREATE TABLE client_provider_assignments(client_id INT, provider_user_id INT, is_active INT);
    UPDATE chat_threads SET agency_id=1 WHERE id IN (90,91);
    INSERT INTO clients VALUES(101,1,7),(102,1,8);
  `);
  const dedicated = [];
  const prepare = createChatCollectionAccess({
    db: { execute: async (sql, params) => [sqlite.prepare(sqliteSql(sql)).all(...params)] },
    readAccess: async () => null, batchLegacyProviders: true,
    requireSpecialAccess: async (_uid, id) => { dedicated.push(id); throw Object.assign(new Error('denied'), {status:403}); }
  });
  const predicate = sqliteSql((await prepare(7))('t'));
  const visible = () => sqlite.prepare(`SELECT id FROM chat_threads t WHERE t.id IN (90,91) AND ${predicate} ORDER BY id`).all().map(row => row.id);
  assert.deepEqual(visible(), [90]);
  assert.ok(!dedicated.includes(90) && !dedicated.includes(91));
  sqlite.exec('INSERT INTO client_provider_assignments VALUES(101,7,0),(102,7,1)');
  assert.deepEqual(visible(), [91]);
  sqlite.exec('INSERT INTO family_shared_conversations VALUES(91)');
  assert.deepEqual(visible(), []);
  sqlite.exec('INSERT INTO client_guardians VALUES(101,7)');
  await prepare(7);
  assert.ok(dedicated.includes(90) && dedicated.includes(91));
  dedicated.length = 0;
  sqlite.exec('DELETE FROM client_guardians; DELETE FROM family_shared_conversations WHERE thread_id=91');
  await prepare(7, {requireActiveAgency:true});
  assert.ok(dedicated.includes(90) && dedicated.includes(91));
  sqlite.close();
});
