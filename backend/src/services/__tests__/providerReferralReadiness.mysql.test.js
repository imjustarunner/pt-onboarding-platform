import {beforeEach,afterEach,describe,it,expect} from 'vitest';
import mysql from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {applyProviderReferralMigrations} from '../../scripts/providerReferralReleaseMigrations.mjs';
const socket=process.env.PROVIDER_REFERRAL_TEST_SOCKET;
describe.skipIf(!socket)('named provider referral migration guards on native MySQL',()=>{
 let db,database;
 beforeEach(async()=>{
  database='provider_ready_'+randomBytes(5).toString('hex');db=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
  await db.query(`CREATE DATABASE ${database};USE ${database}`);
  await db.query(`CREATE TABLE migrations_log(migration_name VARCHAR(255) UNIQUE,execution_time_ms INT,success BOOLEAN,error_message TEXT);
   CREATE TABLE clinical_migrations_log LIKE migrations_log;CREATE TABLE agencies(id INT PRIMARY KEY);CREATE TABLE clients(id INT PRIMARY KEY);CREATE TABLE support_tickets(id INT PRIMARY KEY);CREATE TABLE referral_directory_entries(id INT PRIMARY KEY);
   CREATE TABLE clinical_treatment_plans(id BIGINT PRIMARY KEY,agency_id INT,client_id INT,created_by_user_id INT,status VARCHAR(30),created_at DATETIME,updated_at DATETIME);
   INSERT INTO clinical_treatment_plans VALUES(1,450,1,7,'active','2026-01-01',NULL),(2,450,1,7,'active','2026-02-01',NULL),(3,450,1,8,'active','2026-01-01',NULL),(4,450,1,7,'draft','2026-12-02',NULL);`);
 });
 afterEach(async()=>{if(db){await db.query(`DROP DATABASE ${database}`);await db.end();}});
 it('verifies without creating schema, changing plans or writing receipts',async()=>{
  const proof=await applyProviderReferralMigrations(db,db);expect(proof.every(p=>!p.applied&&!p.alreadyApplied)).toBe(true);
  expect((await db.query('SELECT * FROM migrations_log'))[0]).toEqual([]);expect((await db.query("SELECT COUNT(*) n FROM clinical_treatment_plans WHERE status='superseded'"))[0][0].n).toBe(0);
 });
 it('applies only the three named migrations once and skips every recorded repeat',async()=>{
  expect((await applyProviderReferralMigrations(db,db,{mode:'apply'})).every(p=>p.applied)).toBe(true);
  const repeat=await applyProviderReferralMigrations(db,db,{mode:'apply'});expect(repeat.every(p=>p.alreadyApplied&&!p.applied)).toBe(true);
  expect((await db.query('SELECT COUNT(*) n FROM migrations_log'))[0][0].n).toBe(1);expect((await db.query('SELECT COUNT(*) n FROM clinical_migrations_log'))[0][0].n).toBe(2);
  expect((await db.query('SELECT id,status FROM clinical_treatment_plans ORDER BY id'))[0]).toEqual([{id:1,status:'superseded'},{id:2,status:'active'},{id:3,status:'active'},{id:4,status:'draft'}]);
 });
 it('never reruns recorded 040 or reactivates historically superseded records',async()=>{
  await db.query("INSERT INTO clinical_migrations_log VALUES('040_single_active_treatment_plan',0,1,NULL);UPDATE clinical_treatment_plans SET status='superseded' WHERE id IN(1,3)");
  const proof=await applyProviderReferralMigrations(db,db,{mode:'apply'});expect(proof[1]).toMatchObject({alreadyApplied:true,applied:false});expect((await db.query('SELECT status FROM clinical_treatment_plans WHERE id=3'))[0][0].status).toBe('superseded');
 });
 it('blocks all schema writes when original clinical history records a failed migration',async()=>{
  await db.query("INSERT INTO clinical_migrations_log VALUES('040_single_active_treatment_plan',0,0,'original failure')");
  await expect(applyProviderReferralMigrations(db,db,{mode:'apply'})).rejects.toThrow();expect((await db.query('SELECT * FROM migrations_log'))[0]).toEqual([]);
 });
 it('blocks a partial unreceipted main schema instead of attempting repair DDL',async()=>{
  await db.query('ALTER TABLE referral_directory_entries ADD is_public_listing BOOLEAN NOT NULL DEFAULT TRUE');await expect(applyProviderReferralMigrations(db,db,{mode:'apply'})).rejects.toThrow();expect((await db.query('SELECT * FROM migrations_log'))[0]).toEqual([]);
 });
 it('checks later schema receipts before applying any earlier migration',async()=>{
  await db.query(readFileSync(new URL('../../../../database/clinical_migrations/043_provider_treatment_plan_assignments.sql',import.meta.url),'utf8'));
  await expect(applyProviderReferralMigrations(db,db,{mode:'apply'})).rejects.toThrow();expect((await db.query('SELECT * FROM migrations_log'))[0]).toEqual([]);
 });
});
