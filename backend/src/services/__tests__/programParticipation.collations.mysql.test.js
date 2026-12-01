import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {isolatedWorkflowMysql, recoveryMysqlEnabled} from './fixtures/isolatedWorkflowMysql.js';
vi.mock('../../config/database.js', () => ({default: {}}));
import {programParticipation} from '../programParticipation.service.js';

describe.skipIf(!recoveryMysqlEnabled)('program participation across legacy MySQL8 collations', () => {
 let fixture, db;
 beforeAll(async () => {
  fixture=await isolatedWorkflowMysql('program_participation');
  db=await fixture.db.getConnection();
  const [[version]]=await db.query('SELECT VERSION() AS version');
  expect(version.version).toMatch(/^8\.0\./);
  for(const sql of [
   "CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci,organization_type VARCHAR(30))",
   'CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT)',
   'CREATE TABLE organization_affiliations(agency_id INT,organization_id INT)',
   'CREATE TABLE client_organization_assignments(client_id INT,organization_id INT,is_active INT)',
   "CREATE TABLE company_events(id INT PRIMARY KEY,agency_id INT,title VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,registration_audience VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,medicaid_eligible INT,is_active INT,ends_at DATETIME,recurrence_json JSON)",
   'CREATE TABLE company_event_clients(company_event_id INT,agency_id INT,client_id INT,is_active INT)',
   'CREATE TABLE company_event_session_dates(company_event_id INT,ends_at DATETIME)',
   'CREATE TABLE skills_groups(id INT PRIMARY KEY,company_event_id INT,agency_id INT,end_date DATE)',
   'CREATE TABLE skills_group_clients(skills_group_id INT,client_id INT)',
   "CREATE TABLE learning_program_classes(id INT PRIMARY KEY,organization_id INT,class_name VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,registration_audience VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,medicaid_eligible INT,status VARCHAR(30),ends_at DATETIME)",
   'CREATE TABLE learning_class_client_memberships(learning_class_id INT,client_id INT,membership_status VARCHAR(30))',
   "CREATE TABLE client_program_past_participants(client_id INT,agency_id INT,kind VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,offering_id INT,name VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci,audience VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci)",
   "CREATE TABLE client_program_retirement_history(client_id INT,agency_id INT,organization_id INT,organization_name VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci)",
   "INSERT INTO agencies VALUES(1,'Agency one','agency'),(2,'Agency two','agency'),(31,'Learning center','learning'),(100,'Thérapie programme','program'),(200,'Other program','program')",
   'INSERT INTO clients VALUES(11,1,100),(22,2,200)',
   'INSERT INTO organization_affiliations VALUES(1,31),(1,100),(2,200)',
   'INSERT INTO client_organization_assignments VALUES(11,100,1),(22,200,1)',
   "INSERT INTO company_events VALUES(10,1,'Niño event','client',1,1,'2099-01-01',NULL),(11,1,'Atelier déjà vu','family',0,1,'2099-01-01',NULL),(12,2,'Other event','client',0,1,'2099-01-01',NULL)",
   'INSERT INTO company_event_clients VALUES(10,1,11,1),(12,2,22,1)',
   "INSERT INTO skills_groups VALUES(7,11,1,'2099-01-01')",
   'INSERT INTO skills_group_clients VALUES(7,11)',
   "INSERT INTO learning_program_classes VALUES(20,31,'Café 學','client',1,'active','2099-01-01')",
   "INSERT INTO learning_class_client_memberships VALUES(20,11,'active')",
   "INSERT INTO client_program_past_participants VALUES(11,1,'class',20,'Café 學','client')",
   "INSERT INTO client_program_retirement_history VALUES(11,1,100,'Thérapie programme')"
  ])await db.query(sql);
 });
 beforeEach(async () => {await db.beginTransaction();});
 afterEach(async () => {await db.rollback();});
 afterAll(async () => {db?.release();if(fixture)await fixture.close();});

 it('reproduces an unnormalized UNION failure and reads all six real source arms without losing Unicode or history', async () => {
  await expect(db.execute('SELECT title AS name FROM company_events UNION SELECT class_name FROM learning_program_classes')).rejects.toThrow(/Illegal mix of collations/);
  const rows=await programParticipation(11,1,db);
  expect(rows).toHaveLength(6);
  expect(rows.map(r=>[r.kind,r.id,r.name,r.audience,r.period])).toEqual(expect.arrayContaining([
   ['event',10,'Niño event','client','current'],
   ['event',11,'Atelier déjà vu','family','current'],
   ['class',20,'Café 學','client','current'],
   ['class',20,'Café 學','client','past'],
   ['program',100,'Thérapie programme','unclassified','current'],
   ['program',100,'Thérapie programme','unclassified','past']
  ]));
 });
 it('keeps client and agency filters on every source arm', async () => {
  expect(await programParticipation(11,2,db)).toEqual([]);
  expect(await programParticipation(22,1,db)).toEqual([]);
  expect(await programParticipation(999,1,db)).toEqual([]);
  expect((await programParticipation(22,2,db)).map(r=>r.name).sort()).toEqual(['Other event','Other program']);
 });
 it('preserves current/past changes and the eligible duplicate preference', async () => {
  await db.query('UPDATE company_events SET is_active=0 WHERE id=10');
  await db.query("UPDATE learning_class_client_memberships SET membership_status='completed' WHERE client_id=11");
  await db.query('UPDATE client_organization_assignments SET is_active=0 WHERE client_id=11');
  const rows=await programParticipation(11,1,db);
  expect(rows.filter(r=>r.kind==='class'&&r.id===20)).toEqual([expect.objectContaining({period:'past',medicaid_eligible:1})]);
  expect(rows.filter(r=>r.kind==='program'&&r.id===100)).toEqual([expect.objectContaining({period:'past'})]);
  expect(rows.find(r=>r.kind==='event'&&r.id===10).period).toBe('past');
  expect(rows.find(r=>r.kind==='event'&&r.id===11).period).toBe('current');
 });
 it('does not depend on the connection default collation', async () => {
  const expected=await programParticipation(11,1,db);
  for(const collation of ['utf8mb4_0900_ai_ci','utf8mb4_general_ci','utf8mb4_unicode_ci']){
   await db.query(`SET collation_connection='${collation}'`);
   expect(await programParticipation(11,1,db)).toEqual(expected);
  }
 });
});
