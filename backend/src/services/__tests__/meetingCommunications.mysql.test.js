import {beforeAll,afterAll,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {assertIsolatedMysqlPort} from './fixtures/isolatedMysqlPort.mjs';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../../models/UserCommunication.model.js',()=>({default:{}}));
vi.mock('../../models/User.model.js',()=>({default:{}}));
vi.mock('../../models/HiringInterview.model.js',()=>({default:{}}));
vi.mock('../hiringInterviewAccess.service.js',()=>({canAccessHiringInterview:vi.fn()}));
vi.mock('../meetingJoinPolicy.service.js',()=>({hasActiveMeetingMembership:vi.fn()}));
vi.mock('../meetingSettings.service.js',()=>({saveEventMeetingSettings:vi.fn()}));
vi.mock('../meetingParticipants.service.js',()=>({meetingParticipantRows:vi.fn()}));
vi.mock('../supervisionEmail.service.js',()=>({supervisionEmailPeople:vi.fn()}));
vi.mock('../meetingNotificationDelivery.service.js',()=>({meetingTextRoute:vi.fn()}));
import {meetingCommunicationQuery} from '../meetingCommunications.service.js';
const socketPath=process.env.MEETING_COMMUNICATIONS_TEST_SOCKET;
let db,admin;const name=`qa_meeting_communications_${process.pid}`;
beforeAll(async()=>{
 if(!socketPath)return;
 if(socketPath!=='/private/tmp/pt-meeting-communications-mysql/mysql.sock'){
  if(!socketPath.startsWith('/private/tmp/pt-meeting-communications-mysql/'))throw Error('Task-owned disposable socket required');
  assertIsolatedMysqlPort({host:'127.0.0.1',port:Number(process.env.WORKFLOW_MYSQL_ASSIGNED_PORT),legacyPorts:[]});
 }
 admin=await mysql.createConnection({socketPath,user:'root'});await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
 db=await mysql.createConnection({socketPath,user:'root',database:name,timezone:'Z'});
 const tables={
 users:'id INT PRIMARY KEY,preferred_name VARCHAR(80),first_name VARCHAR(80),last_name VARCHAR(80)',
 provider_schedule_events:'id INT PRIMARY KEY,agency_id INT,provider_id INT,kind VARCHAR(32),title VARCHAR(120),start_at DATETIME,recurrence_series_id VARCHAR(64)',
 supervision_sessions:'id INT PRIMARY KEY,agency_id INT,supervisor_user_id INT,co_facilitator_user_id INT,start_at DATETIME,recurrence_series_id VARCHAR(64)',
 user_communications:'id INT PRIMARY KEY,user_id INT,agency_id INT,channel VARCHAR(16),delivery_status VARCHAR(24),recipient_address VARCHAR(320),subject VARCHAR(255),body TEXT,opened_at DATETIME,delivered_at DATETIME,tracking_token VARCHAR(255),sent_at DATETIME',
 notification_sms_logs:'id INT PRIMARY KEY,user_id INT,agency_id INT,status VARCHAR(24),twilio_sid VARCHAR(64),to_number VARCHAR(32),body TEXT',
 notifications:'id INT PRIMARY KEY,user_id INT,agency_id INT,related_entity_type VARCHAR(80),related_entity_id INT,is_read BOOL,message TEXT,created_at DATETIME',
 meeting_change_deliveries:'batch_key CHAR(36),snapshot_hash CHAR(64),user_id INT,created_at DATETIME',
 meeting_reminder_deliveries:'event_id INT,user_id INT,reminder_key VARCHAR(40),start_at DATETIME,sent_at DATETIME,delivery_status VARCHAR(24),communication_id INT',
 meeting_followup_deliveries:'meeting_type VARCHAR(24),meeting_id INT,user_id INT,delivery_key VARCHAR(80),delivery_status VARCHAR(24),communication_id INT,notification_id INT,updated_at DATETIME',
 meeting_schedule_change_deliveries:'change_key CHAR(64),user_id INT,meeting_type VARCHAR(24),meeting_ids_json JSON,action_kind VARCHAR(24),delivery_status VARCHAR(24),communication_id INT,created_at DATETIME',
 supervision_rsvp_sms_deliveries:'id INT PRIMARY KEY,session_id INT,user_id INT,delivery_status VARCHAR(24),provider_ref VARCHAR(255),created_at DATETIME',
 };
 for(const [table,fields] of Object.entries(tables))await db.query(`CREATE TABLE ${table} (${fields})`);
 for(const [file,table] of [['1473_meeting_email_invitations.sql','meeting_email_invitations'],['1479_supervision_email_replies.sql','supervision_email_deliveries'],['1936_staff_meeting_invitations_and_finalization.sql','meeting_personal_invitation_copies'],['1937_meeting_notification_attempts.sql','meeting_notification_attempts']]){
  const migration=await readFile(new URL(`../../../../database/migrations/${file}`,import.meta.url),'utf8');
  const statement=migration.match(new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?${table} \\([\\s\\S]*?;`))[0];await db.query(statement);
 }
 const receiptMigration=await readFile(new URL('../../../../database/migrations/1937_meeting_notification_attempts.sql',import.meta.url),'utf8');await db.query(receiptMigration.match(/ALTER TABLE meeting_change_deliveries[\s\S]*?;/)[0]);await db.query(receiptMigration.match(/ALTER TABLE meeting_reminder_deliveries[\s\S]*?;/)[0]);
 await db.query('CREATE TABLE huddle_email_deliveries LIKE supervision_email_deliveries');await db.query('ALTER TABLE meeting_email_invitations ADD communication_id INT');
 await db.query("INSERT INTO users(id,first_name,last_name) VALUES(11,'Test','Staff')");
 await db.query("INSERT INTO provider_schedule_events VALUES(7,2,10,'TEAM_MEETING','Town Hall','2099-12-06 17:00:00','shared'),(8,3,10,'TEAM_MEETING','Other agency','2099-12-06 17:00:00','shared'),(9,2,20,'TEAM_MEETING','Other host','2099-12-06 17:00:00','shared'),(10,2,10,'CLINICAL','Private session','2099-12-06 17:00:00',NULL)");
 await db.query("INSERT INTO supervision_sessions VALUES(7,2,10,12,'2099-12-06 17:00:00','shared')");
 await db.query("INSERT INTO user_communications(id,user_id,agency_id,channel,delivery_status,recipient_address,subject,body,sent_at) VALUES(50,11,2,'email','sent','work@example.test','Town hall invite','Original work body',UTC_TIMESTAMP()),(51,11,2,'email','delivered','personal@example.test','Town hall personal copy','Original personal body',UTC_TIMESTAMP())");
 await db.query("INSERT INTO meeting_email_invitations(id,agency_id,provider_id,event_id,user_id,invitation_key,join_token,delivery_status,communication_id) VALUES(1,2,10,7,11,'invite','private','sent',50)");
 await db.query("INSERT INTO meeting_personal_invitation_copies(invitation_id,delivery_status,recipient_email,communication_id) VALUES(1,'sent','personal@example.test',51)");
 for(const id of [7,8,9,10])await db.query("INSERT INTO meeting_notification_attempts(meeting_type,meeting_id,agency_id,user_id,notification_key,start_at,channel,delivery_status,recipient_address) VALUES('team',?,?,11,'custom','2099-12-06 17:00:00','sms','review',?)",[id,id===8?3:2,`+130355500${id}`]);
 await db.query("INSERT INTO meeting_notification_attempts(meeting_type,meeting_id,agency_id,user_id,notification_key,start_at,channel,delivery_status,recipient_address) VALUES('supervision',7,2,11,'custom','2099-12-06 17:00:00','sms','sent','+13035550007')");
},30000);
afterAll(async()=>{if(db)await db.end();if(admin){await admin.query(`DROP DATABASE ${name}`);await admin.end();}});
async function query(input){const built=meetingCommunicationQuery(input);return (await db.execute(built.sql,built.params))[0];}
it.skipIf(!socketPath)('executes all history sources and filters with real MySQL, preserving agency and organizer scope',async()=>{
 const rows=await query({agencyId:2,actor:{id:10,role:'provider'}});expect(rows).toHaveLength(4);expect(rows.every(row=>row.agencyId===2)).toBe(true);expect(rows.filter(row=>row.channel==='email').map(row=>row.recipientAddress).sort()).toEqual(['personal@example.test','work@example.test']);
 expect(rows.some(row=>row.meetingId===9 || row.meetingId===10)).toBe(false);
 const personal=await query({agencyId:2,actor:{id:10},search:'personal@example.test'});expect(personal).toHaveLength(1);expect(personal[0].communicationId).toBe(51);
 const sms=await query({agencyId:2,actor:{id:10},channel:'sms',status:'review',search:'+1303555007'});expect(sms).toHaveLength(1);
});
it.skipIf(!socketPath)('scopes same-series receipts to the selected meeting type, host and agency',async()=>{
 const rows=await query({type:'team',event:{id:7,agency_id:2,provider_id:10,recurrence_series_id:'shared'},actor:{id:10}});expect(rows).toHaveLength(3);expect(rows.every(row=>row.meetingType==='team' && row.meetingId===7)).toBe(true);
 const cohost=await query({agencyId:2,actor:{id:12}});expect(cohost).toHaveLength(1);expect(cohost[0].meetingType).toBe('supervision');
});
it.skipIf(!socketPath)('migration claims each attempted channel once and never queues historical sends',async()=>{
 const values=['team',7,2,11,'once','2099-12-06 17:00:00','in_app'];const sql='INSERT IGNORE INTO meeting_notification_attempts(meeting_type,meeting_id,agency_id,user_id,notification_key,start_at,channel) VALUES (?,?,?,?,?,?,?)';
 expect((await db.execute(sql,values))[0].affectedRows).toBe(1);expect((await db.execute(sql,values))[0].affectedRows).toBe(0);
 const [[receipt]]=await db.query("SELECT delivery_status,communication_id FROM meeting_notification_attempts WHERE notification_key='once'");expect(receipt).toMatchObject({delivery_status:'sending',communication_id:null});
});
