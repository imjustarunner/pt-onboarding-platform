import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFileSync} from 'node:fs';
vi.mock('../../config/database.js',()=>({default:{}}));
import {readScheduleDisplayPreferences,saveScheduleDisplayPreferences} from '../scheduleDisplayPreferences.service.js';
const socketPath=process.env.SCHEDULE_DISPLAY_TEST_SOCKET;
describe.skipIf(!socketPath)('schedule display preferences on disposable MySQL',()=>{
 let db;
 beforeAll(async()=>{
  // A dedicated empty database on a local, socket-only test server. No application credentials.
  db=mysql.createPool({socketPath,user:'root',database:'calendar_display_test',connectionLimit:4,multipleStatements:true});
  await db.query(`CREATE TABLE users(id INT PRIMARY KEY,role VARCHAR(50),first_name VARCHAR(80),last_name VARCHAR(80),preferred_name VARCHAR(80),profile_photo_path VARCHAR(255),is_active BOOLEAN,is_archived BOOLEAN,is_assistant_account BOOLEAN);
   CREATE TABLE agencies(id INT PRIMARY KEY,is_active BOOLEAN,is_archived BOOLEAN);
   CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN,PRIMARY KEY(user_id,agency_id));
   CREATE TABLE user_preferences(user_id INT PRIMARY KEY,schedule_display_prefs JSON,schedule_color_overrides JSON,email_enabled BOOLEAN DEFAULT TRUE,sms_enabled BOOLEAN DEFAULT FALSE);
   CREATE TABLE admin_audit_log(id INT AUTO_INCREMENT PRIMARY KEY,action_type ENUM('reset_module') NOT NULL,actor_user_id INT,target_user_id INT,agency_id INT,metadata JSON);
   INSERT INTO users VALUES(900001,'clinical_practice_assistant','Fixture','Helper',NULL,NULL,1,0,0),(900002,'provider','Fixture','Owner',NULL,'uploads/test.jpg',1,0,0),(900003,'provider','Fixture','Other',NULL,NULL,1,0,0);
   INSERT INTO agencies VALUES(990001,1,0),(990002,1,0);
   INSERT INTO user_agencies VALUES(900001,990001,1),(900002,990001,1),(900003,990002,1);
   INSERT INTO user_preferences(user_id,schedule_display_prefs,schedule_color_overrides) VALUES(900002,'{"clientNameDisplay":"initials","rowHeightMode":"large","unrelated":"preserve"}','{"town_hall":"#abcdef"}');`);
 });
 afterAll(async()=>{await db?.end();});
 it('adds the audit action idempotently without dropping prior actions',async()=>{
  const migration=readFileSync(new URL('../../../../database/migrations/1931_schedule_display_preferences_audit.sql',import.meta.url),'utf8');
  await db.query(migration);await db.query(migration);
  const [[column]]=await db.query("SHOW COLUMNS FROM admin_audit_log LIKE 'action_type'");
  expect(column.Type).toContain("'reset_module'");expect(column.Type).toContain("'schedule_display_preferences_updated'");
 });
 it('persists the selected owner’s color and preserves unrelated preferences with an attributed audit',async()=>{
  await saveScheduleDisplayPreferences({id:900001},900002,{schedule_display_prefs:{singleColorEnabled:true,singleColor:'#123456'},schedule_color_overrides:{school:'#654321'}},db);
  const read=await readScheduleDisplayPreferences({id:900002},900002,db);
  expect(read).toMatchObject({subject:{id:900002,firstName:'Fixture'},schedule_display_prefs:{singleColorEnabled:true,singleColor:'#123456',clientNameDisplay:'initials',rowHeightMode:'large',unrelated:'preserve'},schedule_color_overrides:{town_hall:'#abcdef',school:'#654321'}});
  const [[prefs]]=await db.execute('SELECT email_enabled,sms_enabled FROM user_preferences WHERE user_id=900002');expect(prefs).toEqual({email_enabled:1,sms_enabled:0});
  const [[audit]]=await db.execute('SELECT * FROM admin_audit_log');
  expect(audit).toMatchObject({actor_user_id:900001,target_user_id:900002,agency_id:990001,action_type:'schedule_display_preferences_updated'});
  expect(audit.metadata.before.schedule_display_prefs.singleColorEnabled).toBeUndefined();
 });
 it('merges concurrent updates and creates an absent preferences row',async()=>{
  await Promise.all([
   saveScheduleDisplayPreferences({id:900001},900002,{schedule_display_prefs:{rowHeightMode:'compact'}},db),
   saveScheduleDisplayPreferences({id:900001},900002,{schedule_color_overrides:{office_assigned:'#aabbcc'}},db)
  ]);
  const prefs=await readScheduleDisplayPreferences({id:900002},900002,db);
  expect(prefs.schedule_display_prefs).toMatchObject({rowHeightMode:'compact',singleColorEnabled:true});
  expect(prefs.schedule_color_overrides).toMatchObject({office_assigned:'#aabbcc',school:'#654321'});
  await saveScheduleDisplayPreferences({id:900001},900001,{schedule_display_prefs:{singleColorEnabled:false}},db);
  expect((await readScheduleDisplayPreferences({id:900001},900001,db)).schedule_display_prefs.singleColorEnabled).toBe(false);
 });
 it('rejects a cross-agency write and retains the original owner’s values and audit history',async()=>{
  await expect(saveScheduleDisplayPreferences({id:900001},900003,{schedule_display_prefs:{singleColorEnabled:true}},db)).rejects.toMatchObject({status:403});
  const [[{count}]]=await db.execute('SELECT COUNT(*) AS count FROM user_preferences WHERE user_id=900003');expect(count).toBe(0);
  const [[{audits}]]=await db.execute('SELECT COUNT(*) AS audits FROM admin_audit_log');expect(audits).toBe(3);
 });
});
