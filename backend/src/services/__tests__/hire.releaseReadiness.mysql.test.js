import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {randomUUID} from 'node:crypto';
import {assertIsolatedMysqlPort} from './fixtures/isolatedMysqlPort.mjs';
const state=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>state.db.execute(...args),getConnection:()=>state.db.getConnection()}}));
import TrainingTrack from '../../models/TrainingTrack.model.js';
import {defaultOrientationChecklist,queueInternalHireReview,finalizeHireFollowup} from '../hireFollowup.service.js';
import {queueHireMonitor} from '../hireMonitor.service.js';
import {applyPeopleOpsReleaseMigrations} from '../../scripts/peopleOpsReleaseMigrations.mjs';

const enabled=!!process.env.SCHEDULING_TEST_MYSQL_PORT;
const references={modules:'track_id',track_modules:'track_id',training_focus_steps:'training_focus_id',custom_checklist_items:'training_focus_id',user_tracks:'track_id',user_training_focus_progress:'training_focus_id',onboarding_package_training_focuses:'track_id',agency_public_training_focuses:'training_focus_id',notification_email_rules:'training_track_id'};
describe.skipIf(!enabled)('People Ops release on disposable native MySQL8',()=>{
 let admin,db,owned=false,initialMigrations;
 const schema='release_peopleops_'+randomUUID().replaceAll('-','');
 beforeAll(async()=>{
  const port=Number(process.env.SCHEDULING_TEST_MYSQL_PORT);assertIsolatedMysqlPort({host:'127.0.0.1',port,legacyPorts:[33316]});
  const options={host:'127.0.0.1',port,user:'root',password:'',multipleStatements:true,timezone:'+00:00'};
  admin=await mysql.createConnection(options);await admin.query('CREATE DATABASE `'+schema+'`');owned=true;
  db=mysql.createPool({...options,database:schema,connectionLimit:4});state.db=db;
  await db.query(`CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT);
   CREATE TABLE agencies(id INT PRIMARY KEY);
   CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(60),last_name VARCHAR(60),role VARCHAR(60),status VARCHAR(40),is_active TINYINT,is_archived TINYINT,terminated_at DATETIME NULL);
   CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active TINYINT,agency_role VARCHAR(60));
   CREATE TABLE tasks(id INT AUTO_INCREMENT PRIMARY KEY,task_type VARCHAR(40),title TEXT,description TEXT,assigned_to_user_id INT,assigned_to_agency_id INT,status VARCHAR(30),is_private TINYINT,metadata JSON,completed_at DATETIME);
   CREATE TABLE training_tracks(id INT PRIMARY KEY,agency_id INT,order_index INT,is_archived TINYINT DEFAULT 0)`);
  for(const [table,column]of Object.entries(references))await db.query(`CREATE TABLE ${table}(id INT PRIMARY KEY,${column} INT)`);
  initialMigrations=await applyPeopleOpsReleaseMigrations(db,{mode:'apply'});
 },60000);
 afterAll(async()=>{if(db)await db.end();state.db=null;if(admin){if(owned)await admin.query('DROP DATABASE `'+schema+'`');await admin.end();}});
 beforeEach(async()=>{
  for(const table of ['hire_monitor_notices','hire_followup','hire_followup_settings','tasks','user_agencies','users','agencies',...Object.keys(references),'training_tracks'])await db.query('DELETE FROM '+table);
  await db.query(`INSERT INTO agencies VALUES(2),(3);
   INSERT INTO users VALUES(14,'Synthetic','Employee','provider','ONBOARDING',1,0,NULL),(21,'Synthetic','Reviewer','admin','ACTIVE_EMPLOYEE',1,0,NULL),(22,'Synthetic','CPA','clinical_practice_assistant','ACTIVE_EMPLOYEE',1,0,NULL);
   INSERT INTO user_agencies VALUES(14,2,1,NULL),(21,2,1,NULL),(22,2,1,NULL);
   INSERT INTO training_tracks(id,agency_id,order_index) VALUES(1,2,0),(2,3,0),(3,2,1)`);
  await db.execute('INSERT INTO hire_followup_settings(agency_id,reviewer_user_id,orientation_user_id,orientation_checklist,updated_by_user_id)VALUES(2,21,22,?,21)',[JSON.stringify(defaultOrientationChecklist)]);
 });
 it('applies exact source migrations once and skips both on subsequent application',async()=>{
  expect(initialMigrations.every(m=>m.applied&&!m.alreadyApplied)).toBe(true);
  const again=await applyPeopleOpsReleaseMigrations(db,{mode:'apply'});expect(again.every(m=>!m.applied&&m.alreadyApplied)).toBe(true);
  const [[ledger]]=await db.query('SELECT COUNT(*) n,SUM(success) successful FROM migrations_log');expect(Number(ledger.n)).toBe(2);expect(Number(ledger.successful)).toBe(2);
  await db.execute('UPDATE training_tracks SET tags=? WHERE id=1',[JSON.stringify(['orientation','school'])]);
  expect((await db.query('SELECT tags FROM training_tracks WHERE id=1'))[0][0].tags).toEqual(['orientation','school']);
 });
 it('deletes only an empty unused course owned by the selected company',async()=>{
  expect(await TrainingTrack.deleteEmpty(2,2)).toBe(false);expect(await TrainingTrack.deleteEmpty(1,2)).toBe(true);
  expect((await db.query('SELECT id FROM training_tracks ORDER BY id'))[0].map(r=>r.id)).toEqual([2,3]);
 });
 it.each(Object.entries(references))('preserves a course referenced by %s',async(table,column)=>{
  await db.execute(`INSERT INTO ${table}(id,${column})VALUES(9,1)`);expect(await TrainingTrack.deleteEmpty(1,2)).toBe(false);
  expect((await db.query('SELECT COUNT(*) n FROM training_tracks WHERE id=1'))[0][0].n).toBe(1);
 });
 it('reorders only the complete current company list and rolls back stale input',async()=>{
  await TrainingTrack.reorder(2,[3,1]);expect((await db.query('SELECT id FROM training_tracks WHERE agency_id=2 ORDER BY order_index'))[0].map(r=>r.id)).toEqual([3,1]);
  await expect(TrainingTrack.reorder(2,[1,2])).rejects.toMatchObject({status:409});
  expect((await db.query('SELECT id FROM training_tracks WHERE agency_id=2 ORDER BY order_index'))[0].map(r=>r.id)).toEqual([3,1]);
 });
 it('queues one private internal review and preserves idempotence in actual SQL',async()=>{
  await queueInternalHireReview(14,2,db);await queueInternalHireReview(14,2,db);
  const [tasks]=await db.query('SELECT * FROM tasks');expect(tasks).toHaveLength(1);expect(tasks[0]).toMatchObject({assigned_to_user_id:21,assigned_to_agency_id:2,is_private:1});
  expect(tasks[0].metadata).toMatchObject({source:'hire_followup',hireUserId:14});
 });
 it('preserves the existing company flow when no reviewer settings are configured',async()=>{
  await db.query('DELETE FROM hire_followup_settings');await queueInternalHireReview(14,2,db);
  expect((await db.query('SELECT COUNT(*) n FROM hire_followup'))[0][0].n).toBe(0);
  expect((await db.query('SELECT COUNT(*) n FROM tasks'))[0][0].n).toBe(0);
 });
 it('rolls back a failed task creation with its queued internal review',async()=>{
  const conn=await db.getConnection();await conn.beginTransaction();
  const failing={execute:(sql,args)=>{if(sql.startsWith('INSERT INTO tasks'))throw new Error('Synthetic task storage failure');return conn.execute(sql,args);}};
  try{await expect(queueInternalHireReview(14,2,failing)).rejects.toThrow('Synthetic task storage failure');await conn.rollback();}finally{conn.release();}
  expect((await db.query('SELECT COUNT(*) n FROM hire_followup'))[0][0].n).toBe(0);expect((await db.query('SELECT COUNT(*) n FROM tasks'))[0][0].n).toBe(0);
 });
 it('requires the assigned reviewer and completed checks before queueing the CPA orientation',async()=>{
  await queueInternalHireReview(14,2,db);
  const [[review]]=await db.query("SELECT * FROM hire_followup WHERE phase='internal_review'");const checked=review.checklist.map((_,i)=>i);
  await expect(finalizeHireFollowup({db,userId:14,agencyId:2,actorId:99,checked})).rejects.toMatchObject({status:403});
  await expect(finalizeHireFollowup({db,userId:14,agencyId:2,actorId:21,checked:[]})).rejects.toMatchObject({status:400});
  await finalizeHireFollowup({db,userId:14,agencyId:2,actorId:21,checked});
  const [[orientation]]=await db.query("SELECT * FROM hire_followup WHERE phase='orientation'");expect(orientation).toMatchObject({assignee_user_id:22,welcome_status:'pending',completed_at:null});
  expect((await db.query('SELECT status FROM users WHERE id=14'))[0][0].status).toBe('ONBOARDING');
  expect((await db.query('SELECT COUNT(*) n FROM tasks'))[0][0].n).toBe(2);
 });
 it('rejects a CPA whose company membership no longer authorizes orientation',async()=>{
  await queueInternalHireReview(14,2,db);await db.query('UPDATE user_agencies SET agency_id=3 WHERE user_id=22');
  const [[review]]=await db.query("SELECT checklist FROM hire_followup WHERE phase='internal_review'");
  await expect(finalizeHireFollowup({db,userId:14,agencyId:2,actorId:21,checked:review.checklist.map((_,i)=>i)})).rejects.toMatchObject({status:409});
  expect((await db.query("SELECT COUNT(*) n FROM hire_followup WHERE phase='orientation'"))[0][0].n).toBe(0);
 });
 it('queues configured monitor receipts once without sending any transport',async()=>{
  await db.query("UPDATE hire_followup_settings SET monitor_email='monitor@example.test'");
  await queueHireMonitor({agencyId:2,userId:14,type:'active'},db);await queueHireMonitor({agencyId:2,userId:14,type:'active'},db);
  const [rows]=await db.query('SELECT status,communication_id FROM hire_monitor_notices');expect(rows).toEqual([{status:'pending',communication_id:null}]);
 });
});
