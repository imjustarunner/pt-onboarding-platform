// Developer-only native SQL gate. Requires a local, disposable MySQL server.
// Never reads application .env or database config, never uses an existing DB.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {makeConversaSendIntent,withConversaSendIntent} from '../../src/services/conversaSendIntent.service.js';
import {drainTicketProjectionWork,readTicketProjectionWork} from '../../src/services/ticketEmailProjectionWork.service.js';
const enabled=process.env.CONVERSA_03B_MYSQL_TEST==='1';
test('native MySQL: additive migrations, transaction capture, concurrent reservation and generation CAS',{skip:!enabled,timeout:30000},async()=>{
 const url=new URL(process.env.CONVERSA_03B_MYSQL_URL||'');
 assert.ok(url.protocol==='mysql:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname) && ['', '/'].includes(url.pathname),'Use an explicitly disposable loopback server and no database name');
 const mysql=(await import('mysql2/promise')).default;
 const config={host:url.hostname==='[::1]'?'::1':url.hostname,port:Number(url.port||3306),user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),supportBigNumbers:true,bigNumberStrings:true};
 const dbname='conversa03b_test_'+randomBytes(8).toString('hex');
 const admin=await mysql.createConnection(config);
 let db,created=false;
 try {
  await admin.query(`CREATE DATABASE \`${dbname}\``);created=true;
  db=mysql.createPool({...config,database:dbname,connectionLimit:4});
  await db.query(`CREATE TABLE support_tickets (id INT PRIMARY KEY,agency_id INT,source_channel VARCHAR(32),source_email_from VARCHAR(255),created_by_source_key VARCHAR(64)) ENGINE=InnoDB`);
  for(const table of ['support_ticket_messages','support_ticket_email_messages','support_ticket_attachments'])await db.query(`CREATE TABLE ${table} (id INT PRIMARY KEY,ticket_id INT NOT NULL,value_no INT DEFAULT 0) ENGINE=InnoDB`);
  await db.query("INSERT INTO support_tickets VALUES (3,2,'email','fictional@example.com',NULL),(4,2,'app',NULL,NULL)");
  for(const name of ['1940_conversa_send_intents.sql','1941_conversa_ticket_projection_work.sql']){
   const sql=(await readFile(new URL(`../../../database/migrations/${name}`,import.meta.url),'utf8')).replace(/^\s*--[^\n]*/gm,'');
   for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.query(statement);
  }
  assert.equal((await readTicketProjectionWork(db,3,2)).revision,'1');assert.equal(await readTicketProjectionWork(db,4,2),null);
  const [triggers]=await db.query('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=?',[dbname]);assert.equal(triggers.length,12);
  const baseline=await readTicketProjectionWork(db,3,2);const conn=await db.getConnection();try{await conn.beginTransaction();await conn.query('INSERT INTO support_ticket_messages VALUES (11,3,0)');await conn.rollback();}finally{conn.release();}
  assert.equal((await readTicketProjectionWork(db,3,2)).revision,baseline.revision);
  for(const [i,table] of ['support_ticket_messages','support_ticket_email_messages','support_ticket_attachments'].entries()){
   let old=BigInt((await readTicketProjectionWork(db,3,2)).revision);await db.query(`INSERT INTO ${table} VALUES (?,3,0)`,[i+1]);assert.ok(BigInt((await readTicketProjectionWork(db,3,2)).revision)>old);
   old=BigInt((await readTicketProjectionWork(db,3,2)).revision);await db.query(`UPDATE ${table} SET value_no=1 WHERE id=?`,[i+1]);assert.ok(BigInt((await readTicketProjectionWork(db,3,2)).revision)>old);
   old=BigInt((await readTicketProjectionWork(db,3,2)).revision);await db.query(`DELETE FROM ${table} WHERE id=?`,[i+1]);assert.ok(BigInt((await readTicketProjectionWork(db,3,2)).revision)>old);
  }
  const result=await drainTicketProjectionWork({}, {database:db,syncTicket:async()=>{await db.query('INSERT INTO support_ticket_messages VALUES (21,3,0)');return {completedTicketIds:[3]};}});assert.equal(result.superseded,1);
  assert.equal((await drainTicketProjectionWork({}, {database:db,syncTicket:async()=>({completedTicketIds:[3]})})).completed,1);
  const current=await readTicketProjectionWork(db,3,2);assert.equal(current.projected_revision,current.revision);
  const intent=makeConversaSendIntent({key:'00000000-0000-4000-8000-000000000001',actorId:7,agencyId:2,operation:'clinical_sms',payload:{text:'Synthetic text'}});
  let calls=0,unlock,entered;const gate=new Promise(r=>unlock=r),started=new Promise(r=>entered=r);
  const dispatch=async ctx=>{calls++;await ctx.linkReference({messageLogId:42});entered();await gate;return {id:42};};
  const first=withConversaSendIntent(intent,dispatch,{database:db});await Promise.race([started,first.then(()=>{throw Error('Expected pending dispatch');})]);try{await assert.rejects(withConversaSendIntent(intent,dispatch,{database:db}),{code:'CONVERSA_SEND_REVIEW_REQUIRED'});}finally{unlock();}await first;
  await assert.rejects(withConversaSendIntent(intent,dispatch,{database:db}),{code:'CONVERSA_SEND_ALREADY_RECORDED'});assert.equal(calls,1);
 } finally {if(db)await db.end();if(created)await admin.query(`DROP DATABASE \`${dbname}\``);await admin.end();}
});
