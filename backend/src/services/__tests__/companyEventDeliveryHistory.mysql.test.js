import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';

const port=Number(process.env.RECOVERY_TEST_MYSQL_PORT);
const enabled=process.env.CI==='true'&&port===33326;
const controller=await fs.readFile(new URL('../../controllers/companyEvents.controller.js',import.meta.url),'utf8');
const sql=controller.match(/pool\.execute\(`(SELECT [^`]+FROM company_event_notification_deliveries[^`]+)`/)[1];
const schema=await fs.readFile(new URL('../../../../database/migrations/1800_company_event_invitation_reminders.sql',import.meta.url),'utf8');
async function fixture(work){
 assert.equal(enabled,true);
 const db=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password:'',multipleStatements:true,dateStrings:true});
 const name='release_company_event_delivery_history';let created=false;
 try{
  assert.match((await db.query('SELECT VERSION() version'))[0][0].version,/^8\.0\./);
  const [existing]=await db.execute('SELECT schema_name FROM information_schema.schemata WHERE schema_name=?',[name]);assert.equal(existing.length,0,'Never replace an existing database');
  await db.query(`CREATE DATABASE ${name};USE ${name}`);created=true;
  await db.query('CREATE TABLE users(id INT PRIMARY KEY);CREATE TABLE company_events(id INT PRIMARY KEY);INSERT INTO users VALUES(1);INSERT INTO company_events VALUES(1),(2)');
  await db.query(schema);
  await work(db);
 }finally{if(created)await db.query(`DROP DATABASE ${name}`);await db.end();}
}
test('delivery-history query runs against the real1800 schema with an empty history',{skip:!enabled},()=>fixture(async db=>{
 assert.deepEqual((await db.execute(sql,[1]))[0],[]);
}));
test('delivery history returns the durable claimed timestamp under the existing response field',{skip:!enabled},()=>fixture(async db=>{
 await db.execute(`INSERT INTO company_event_notification_deliveries(company_event_id,user_id,channel,delivery_kind,schedule_key,status,claimed_at,completed_at)VALUES(1,1,'inApp','invitation','synthetic','sent','2026-11-30 08:00:00','2026-11-30 08:00:03')`);
 const [rows]=await db.execute(sql,[1]);assert.equal(rows.length,1);assert.equal(rows[0].created_at,'2026-11-30 08:00:00');assert.equal(rows[0].completed_at,'2026-11-30 08:00:03');assert.equal(rows[0].status,'sent');
 await assert.rejects(db.execute(sql.replace('claimed_at AS created_at','created_at'),[1]),{code:'ER_BAD_FIELD_ERROR'});
}));
test('delivery history retains event and in-app channel restrictions',{skip:!enabled},()=>fixture(async db=>{
 await db.query(`INSERT INTO company_event_notification_deliveries(company_event_id,user_id,channel,delivery_kind,schedule_key)VALUES(1,1,'email','invitation','email'),(2,1,'inApp','invitation','other-event')`);
 assert.deepEqual((await db.execute(sql,[1]))[0],[]);
 assert.equal((await db.execute(sql,[2]))[0].length,1);
}));
