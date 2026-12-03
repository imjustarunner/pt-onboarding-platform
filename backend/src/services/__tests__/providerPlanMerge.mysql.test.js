import {beforeAll,afterAll,beforeEach,describe,it,expect} from 'vitest';
import mysql from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mergeClinicalInventory,moveClinicalMergeRecords,clinicalMergeFingerprint} from '../clientClinicalMerge.service.js';
const socket=process.env.PROVIDER_REFERRAL_TEST_SOCKET;
describe.skipIf(!socket)('provider plan retention on native MySQL',()=>{
 let db;const database='provider_merge_'+randomBytes(5).toString('hex');
 beforeAll(async()=>{
  db=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true,timezone:'Z'});
  await db.query(`CREATE DATABASE ${database};USE ${database}`);
  await db.query('CREATE TABLE clinical_treatment_plans(id BIGINT PRIMARY KEY,client_id INT,agency_id INT,status VARCHAR(30),created_at DATETIME,updated_at DATETIME,created_by_user_id INT,title VARCHAR(255)) ENGINE=InnoDB');
  await db.query(readFileSync(new URL('../../../../database/clinical_migrations/043_provider_treatment_plan_assignments.sql',import.meta.url),'utf8'));
 });
 afterAll(async()=>{if(db){await db.query(`DROP DATABASE ${database}`);await db.end();}});
 beforeEach(async()=>{
  await db.query('DELETE FROM clinical_provider_treatment_plan_assignments;DELETE FROM clinical_treatment_plans');
  await db.query("INSERT INTO clinical_treatment_plans VALUES(10,1,450,'active','2026-01-01',NULL,7,'Older A'),(11,2,450,'final','2026-02-01',NULL,7,'Current A'),(12,2,450,'draft','2026-12-02',NULL,7,'Draft A'),(13,1,450,'active','2026-01-01',NULL,8,'Current B')");
 });
 const assignment=(id,client,provider,plan,from,to)=>db.execute('INSERT INTO clinical_provider_treatment_plan_assignments(id,agency_id,client_id,provider_user_id,treatment_plan_id,effective_from,effective_to,assigned_by_user_id) VALUES(?,450,?,?,?,?,?,42)',[id,client,provider,plan,from,to]);
 async function transfer(){await db.beginTransaction();try{const inventory=await mergeClinicalInventory(db,[1,2],{lock:true});await moveClinicalMergeRecords(db,1,[2],inventory);await db.commit();return inventory;}catch(e){await db.rollback();throw e;}}
 it('keeps one current approved plan per author and preserves drafts',async()=>{
  const inventory=await transfer();expect(inventory.currentPlans.map(p=>p.id)).toEqual([11,13]);
  expect((await db.query('SELECT id,client_id,status FROM clinical_treatment_plans ORDER BY id'))[0]).toEqual([{id:10,client_id:1,status:'superseded'},{id:11,client_id:1,status:'final'},{id:12,client_id:1,status:'draft'},{id:13,client_id:1,status:'active'}]);
 });
 it('moves dated provider history without replacing actors, dates or plan choices',async()=>{
  await assignment(1,2,7,10,'2026-01-01','2026-02-01');await assignment(2,2,7,11,'2026-02-01',null);
  const before=(await db.query('SELECT * FROM clinical_provider_treatment_plan_assignments ORDER BY id'))[0];await transfer();
  expect((await db.query('SELECT * FROM clinical_provider_treatment_plan_assignments ORDER BY id'))[0]).toEqual(before.map(row=>({...row,client_id:1})));
 });
 it('allows contiguous provider choices across charts',async()=>{await assignment(1,1,7,10,'2026-01-01','2026-02-01');await assignment(2,2,7,11,'2026-02-01',null);await expect(transfer()).resolves.toBeDefined();});
 it('allows identical overlapping defaults without discarding either original row',async()=>{await assignment(1,1,7,null,'2026-01-01',null);await assignment(2,2,7,null,'2026-02-01',null);await transfer();expect((await db.query('SELECT * FROM clinical_provider_treatment_plan_assignments'))[0]).toHaveLength(2);});
 it('blocks conflicting overlapping defaults before moving any clinical row',async()=>{
  await assignment(1,1,7,null,'2026-01-01',null);await assignment(2,2,7,11,'2026-02-01',null);
  await expect(transfer()).rejects.toMatchObject({status:409});expect((await db.query('SELECT client_id FROM clinical_treatment_plans WHERE id=11'))[0][0].client_id).toBe(2);
 });
 it('blocks an open explicit default pointing at a plan that would be retired',async()=>{await assignment(1,1,7,10,'2026-01-01',null);await expect(transfer()).rejects.toMatchObject({status:409});expect((await db.query('SELECT status FROM clinical_treatment_plans WHERE id=10'))[0][0].status).toBe('active');});
 it('detects a changed provider choice even when row counts remain identical',async()=>{
  await assignment(1,2,7,11,'2026-01-01',null);const first=await mergeClinicalInventory(db,[1,2]);
  await db.query('UPDATE clinical_provider_treatment_plan_assignments SET assigned_by_user_id=43 WHERE id=1');const second=await mergeClinicalInventory(db,[1,2]);
  expect(first.records).toEqual(second.records);expect(clinicalMergeFingerprint(first)).not.toBe(clinicalMergeFingerprint(second));
 });
 it('rolls plan status and provider history back together after a late failure',async()=>{
  await assignment(1,2,7,11,'2026-02-01',null);await db.beginTransaction();await moveClinicalMergeRecords(db,1,[2],await mergeClinicalInventory(db,[1,2],{lock:true}));await db.rollback();
  expect((await db.query('SELECT status FROM clinical_treatment_plans WHERE id=10'))[0][0].status).toBe('active');expect((await db.query('SELECT client_id FROM clinical_provider_treatment_plan_assignments'))[0][0].client_id).toBe(2);
 });
});
