import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { after, test } from 'node:test';

assert.equal(process.env.DB_HOST,'127.0.0.1');
assert.equal(process.env.DB_NAME,'perf_09a_main');
assert.equal(process.env.PERF_ISOLATION_MODE,'1');
const {default:db}=await import('../../../../backend/src/config/database.js');
const {readNativeDraft,writeNativeDraft}=await import('../../../../backend/src/controllers/conversaNativeDraft.controller.js');
const fixture=JSON.parse(fs.readFileSync(process.env.PACKAGE09A_FIXTURES));
const [agency,otherAgency]=fixture.agencies,[user,other,guardian]=fixture.users;
const [created]=await db.execute("INSERT INTO chat_threads(agency_id,thread_type) VALUES(?,'group')",[agency]);
const thread=created.insertId;
await db.execute("INSERT INTO chat_thread_participants(thread_id,user_id) VALUES(?,?),(?,?)",[thread,user,thread,other]);
after(()=>db.end());
async function request(body,options={}) {
  const req={user:{id:user,role:'provider'},query:{expectedActorId:user,agencyId:agency},params:{threadId:thread},body,...options};
  const response={statusCode:200,headers:{},set(k,v){this.headers[k]=v;},status(k){this.statusCode=k;return this;},json(v){this.data=v;}};
  await (body?writeNativeDraft:readNativeDraft)(req,response,error=>{response.statusCode=error.status;});
  assert.match(response.headers['Cache-Control'],/no-store/);return response;
}
const payload=(body,revision,reviewRequired=false,resolveReview=false)=>({body,revision,reviewRequired,resolveReview});
const row=async()=> (await db.execute("SELECT revision,review_required,ciphertext,iv,auth_tag,key_id FROM conversa_native_thread_drafts WHERE user_id=? AND thread_id=?",[user,thread]))[0][0];
test('physical indexes, foreign keys and coordinated migration ledger', async()=>{
  const [keys]=await db.query("SHOW INDEX FROM conversa_native_thread_drafts");
  assert.deepEqual(keys.filter(k=>k.Key_name==='PRIMARY').map(k=>k.Column_name),['user_id','thread_id']);
  const [fks]=await db.query("SELECT REFERENCED_TABLE_NAME AS t FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='conversa_native_thread_drafts' AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY t");
  assert.deepEqual(fks.map(x=>x.t),['chat_threads','users']);
  const [ledger]=await db.query("SELECT migration_name,success FROM migrations_log WHERE migration_name LIKE '1949%' OR migration_name LIKE '1941%'");
  assert.deepEqual(ledger.map(r=>[r.migration_name,r.success]),[['1949_conversa_native_thread_drafts',1]]);
});
test('concurrent first save and update have one winner; ciphertext at rest',async()=>{
  for(const rev of [0,1]){const both=await Promise.all(['synthetic one','synthetic two'].map(b=>request(payload(b,rev))));
    assert.deepEqual(both.map(r=>r.statusCode).sort(),[200,409]);}
  const r=await row();assert.equal(r.revision,2);assert.ok(r.iv && r.auth_tag && r.key_id);assert.ok(!r.ciphertext.includes('synthetic'));
  assert.match((await request()).data.body,/^synthetic/);
});
test('scope mismatch, different actor, preview, family and managed post eligibility',async()=>{
  for(const opts of [{query:{agencyId:otherAgency,expectedActorId:user}},{query:{agencyId:agency,expectedActorId:other}},{quickView:true},{user:{id:guardian,role:'client_guardian'}}])assert.equal((await request(undefined,opts)).statusCode,403);
  assert.equal((await request(undefined,{params:{threadId:fixture.threads[3]}})).statusCode,422);
  assert.equal((await request(undefined,{user:{id:other,role:'staff'},query:{agencyId:agency,expectedActorId:other}})).data.body,'');
  await db.execute("INSERT INTO managed_workspace_groups(agency_id,group_key,email,label,chat_thread_id) VALUES(?,'billing',?,'QA',?)",[agency,'qa-'+thread+'@example.invalid',thread]);
  try{assert.equal((await request()).statusCode,403);}finally{await db.execute("DELETE FROM managed_workspace_groups WHERE chat_thread_id=?",[thread]);}
});
test('in-flight CAS cannot commit after participant removal',async()=>{
  const blocking=await db.getConnection();let pending;
  try{await blocking.beginTransaction();await blocking.execute("SELECT revision FROM conversa_native_thread_drafts WHERE user_id=? AND thread_id=? FOR UPDATE",[user,thread]);
    pending=request(payload('changed after removal',2));
    let waiting=false;for(let i=0;i<100 && !waiting;i++){const [rows]=await db.query("SHOW FULL PROCESSLIST");waiting=rows.some(r=>r.Info?.startsWith('UPDATE conversa_native_thread_drafts SET revision='));if(!waiting)await delay(20);}
    assert.ok(waiting,'CAS reached the blocked native row');
    await db.execute("DELETE FROM chat_thread_participants WHERE user_id=? AND thread_id=?",[user,thread]);
    await blocking.commit();assert.equal((await pending).statusCode,403);assert.equal((await row()).revision,2);
  }finally{await blocking.rollback();blocking.release();await pending;await db.execute("INSERT IGNORE INTO chat_thread_participants(thread_id,user_id) VALUES(?,?)",[thread,user]);}
});
test('rotation reads old ciphertext, missing primary blocks even empty saves',async()=>{
  const k='CLIENT_CHAT_ENCRYPTION_KEY_BASE64',old=process.env[k],id=process.env.CLIENT_CHAT_ENCRYPTION_KEY_ID;
  try{process.env[k]=randomBytes(32).toString('base64');assert.equal((await request()).statusCode,503);
    process.env.CLIENT_CHAT_ENCRYPTION_KEYS_JSON=JSON.stringify({[id]:old});assert.equal((await request()).statusCode,200);
    delete process.env[k];assert.equal((await request(payload('',2))).statusCode,503);assert.equal((await row()).revision,2);
  }finally{process.env[k]=old;delete process.env.CLIENT_CHAT_ENCRYPTION_KEYS_JSON;}
});
test('review survives fresh reads, explicit discard writes a tombstone and rejects replay',async()=>{
  assert.equal((await request(payload('scope-bound review',2,true))).statusCode,200);
  assert.equal((await request()).data.reviewRequired,true);
  assert.equal((await request(payload('',3))).statusCode,409);
  assert.equal((await request(payload('',3,false,true))).data.revision,4);
  assert.equal((await row()).ciphertext,null);assert.equal((await request(payload('stale tab',3))).statusCode,409);
});
test('indexed synthetic draft read/write sample',async(t)=>{
  const reads=[],writes=[];let rev=4;
  for(let i=0;i<30;i++){let start=performance.now();assert.equal((await request()).statusCode,200);reads.push(performance.now()-start);start=performance.now();assert.equal((await request(payload('synthetic latency '+i,rev++))).statusCode,200);writes.push(performance.now()-start);}
  const summarize=x=>{x.sort((a,b)=>a-b);return {medianMs:+x[14].toFixed(1),p95Ms:+x[28].toFixed(1)};};
  t.diagnostic(JSON.stringify({samples:30,read:summarize(reads),write:summarize(writes)}));
});
