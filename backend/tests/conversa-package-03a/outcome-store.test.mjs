import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {loadSource,plain} from './source-fixture.mjs';

// SQLite executes the actual DML shape after adapting the MySQL null-safe
// comparison and JSON_UNQUOTE function. This is not a MySQL validation.
async function store(){
  const db=new DatabaseSync(':memory:');
  db.function('JSON_UNQUOTE',value=>value==null?null:String(value));
  db.exec(`CREATE TABLE message_logs(id INTEGER PRIMARY KEY,agency_id INTEGER,user_id INTEGER,direction TEXT,delivery_status TEXT,twilio_message_sid TEXT,metadata TEXT);
    CREATE TABLE hub_message_queue(id INTEGER PRIMARY KEY,status TEXT,error_message TEXT,updated_at TEXT);`);
  const meta=JSON.stringify({provider:'unknown',guardianUserId:90,startsParentContactConversation:true,clinicalSmsAttempt:{version:1,outcome:'awaiting_provider'}});
  const insert=db.prepare('INSERT INTO message_logs VALUES (?,?,?,?,?,?,?)');
  insert.run(42,2,7,'OUTBOUND','unknown',null,meta); insert.run(43,3,7,'OUTBOUND','unknown',null,meta);
  insert.run(44,2,8,'OUTBOUND','unknown',null,meta); insert.run(45,2,7,'INBOUND','received',null,meta);
  insert.run(46,2,7,'OUTBOUND','pending',null,'{"legacy":true}');
  const query=async(sql,params=[])=>{const stmt=db.prepare(sql.replaceAll('<=>','IS')); if(/^\s*SELECT/i.test(sql))return [stmt.all(...params)];return [{affectedRows:Number(stmt.run(...params).changes)}];};
  const {default:Model}=await loadSource('models/MessageLog.model.js',{'../config/database.js':{default:{execute:query}}});
  let syncs=0; Model.syncParentContact=async()=>{syncs++;};
  const queue=await loadSource('services/hubMessageQueue.service.js',{'../config/database.js':{default:{execute:query}}});
  const row=id=>{const r=db.prepare('SELECT * FROM message_logs WHERE id=?').get(id);return {...r,metadata:JSON.parse(r.metadata)};};
  const outcome=(id=42,patch={})=>Model.recordClinicalSmsOutcome(id,{agencyId:2,userId:7,outcome:'accepted',provider:'vonage',sid:'fixture-42',providerStatus:'sent',...patch});
  return {db,row,outcome,queue,syncs:()=>syncs};
}
test('outcome update persists acceptance and preserves existing metadata',async()=>{const f=await store();try{await f.outcome();const r=f.row(42);assert.equal(r.delivery_status,'sent');assert.equal(r.twilio_message_sid,'fixture-42');assert.equal(r.metadata.guardianUserId,90);assert.equal(r.metadata.clinicalSmsAttempt.outcome,'accepted');assert.equal(r.metadata.startsParentContactConversation,true);}finally{f.db.close();}});
test('a lost DB acknowledgment can repeat the same local recording without downgrading a delivery callback',async()=>{const f=await store();try{await f.outcome();f.db.exec("UPDATE message_logs SET delivery_status='delivered' WHERE id=42");await f.outcome();assert.equal(f.row(42).delivery_status,'delivered');assert.equal(f.row(42).metadata.clinicalSmsAttempt.outcome,'accepted');}finally{f.db.close();}});
test('a conflicting outcome or different receipt cannot overwrite the first recorded result',async()=>{const f=await store();try{await f.outcome();await assert.rejects(f.outcome(42,{sid:'different-receipt'}));await assert.rejects(f.outcome(42,{outcome:'rejected',sid:null,providerStatus:null}));assert.equal(f.row(42).twilio_message_sid,'fixture-42');assert.equal(f.row(42).metadata.clinicalSmsAttempt.outcome,'accepted');}finally{f.db.close();}});
test('wrong agency, actor, inbound row and legacy row cannot be modified',async()=>{const f=await store();try{for(const id of [43,44,45,46])await assert.rejects(f.outcome(id));assert.equal(f.row(43).delivery_status,'unknown');assert.equal(f.row(44).delivery_status,'unknown');assert.equal(f.row(45).delivery_status,'received');assert.deepEqual(f.row(46).metadata,{legacy:true});}finally{f.db.close();}});
test('partial receipt remains review evidence, never a canonical whole-message ID',async()=>{const f=await store();try{await f.outcome(42,{outcome:'uncertain',sid:'partial-fixture',reason:'provider_receipt_incomplete'});const r=f.row(42);assert.equal(r.delivery_status,'unknown');assert.equal(r.twilio_message_sid,null);assert.equal(r.metadata.clinicalSmsAttempt.providerReceiptId,'partial-fixture');assert.equal(f.syncs(),0);}finally{f.db.close();}});
test('definite non-submission records failure without creating provider evidence',async()=>{const f=await store();try{await f.outcome(42,{outcome:'not_submitted',provider:null,sid:null,providerStatus:null,reason:'not_submitted'});const r=f.row(42);assert.equal(r.delivery_status,'failed');assert.equal(r.twilio_message_sid,null);assert.equal(r.metadata.guardianUserId,90);assert.equal(f.syncs(),0);}finally{f.db.close();}});
test('queue completion is repeatable and cannot be overwritten by late failure',async()=>{const f=await store();try{f.db.exec("INSERT INTO hub_message_queue VALUES(1,'sending',NULL,NULL),(2,'cancelled',NULL,NULL),(3,'queued',NULL,NULL)");await f.queue.markHubQueueSent(1);await f.queue.markHubQueueSent(1);await f.queue.markHubQueueFailed(1,'late failure');await assert.rejects(f.queue.markHubQueueSent(2));await assert.rejects(f.queue.markHubQueueSent(3));await f.queue.markHubQueueFailed(2,'late failure');assert.deepEqual(f.db.prepare('SELECT id,status FROM hub_message_queue ORDER BY id').all().map(plain),[{id:1,status:'sent'},{id:2,status:'cancelled'},{id:3,status:'queued'}]);}finally{f.db.close();}});
