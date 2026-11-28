// Opt-in, disposable loopback SQL only. All people and clinical configuration are synthetic.
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
if(process.env.WINDCHIME_MYSQL_TEST!=='local-disposable')throw new Error('Use a disposable MySQL on 127.0.0.1:33361.');
Object.assign(process.env,{SKIP_DB_CONNECT:'1',SKIP_CLINICAL_DB_CONNECT:'1',DB_HOST:'127.0.0.1',DB_PORT:'33361',DB_NAME:'windchime_test',DB_USER:'windchime_test',DB_PASSWORD:'synthetic-windchime-only',CLIENT_CHAT_ENCRYPTION_KEY_BASE64:Buffer.alloc(32,9).toString('base64')});
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../clientInsurance.service.js',()=>({readClientInsurance:async()=>({primary:{programType:'medicaid',insurerName:'Synthetic Medicaid'}})}));
vi.mock('../officeCheckinForms.service.js',async original=>({...await original(),formsForCheckin:async()=>({forms:[{id:'module:1',respondentType:'adult_self',fields:[{id:'q',type:'select',required:true,options:[{value:'yes'}]}]}],unavailable:false})}));
let admin,pool,Strike,attendance,submissions,legacyBefore;
const migration=name=>readFile(new URL('../../../../database/migrations/'+name,import.meta.url),'utf8');
const snapshot=()=>admin.query('SELECT event_id,provider_id,agency_id,forms_json,answers_json,completed_at,created_at FROM office_client_checkin_submissions WHERE id=1');
beforeAll(async()=>{
 admin=await mysql.createConnection({host:'127.0.0.1',port:33361,user:'root',password:'',multipleStatements:true});
 await admin.query("CREATE DATABASE windchime_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;CREATE USER 'windchime_test'@'localhost' IDENTIFIED BY 'synthetic-windchime-only';GRANT ALL ON windchime_test.* TO 'windchime_test'@'localhost';USE windchime_test");
 await admin.query(`CREATE TABLE agencies(id INT PRIMARY KEY,timezone VARCHAR(64));
 CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(50),last_name VARCHAR(50));CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN);
 CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT);CREATE TABLE office_events(id INT PRIMARY KEY);
 CREATE TABLE appointments(id INT UNSIGNED PRIMARY KEY,agency_id INT,provider_user_id INT);
 CREATE TABLE office_slot_questionnaire_rules(id INT PRIMARY KEY);
 CREATE TABLE notifications(id INT AUTO_INCREMENT PRIMARY KEY,type VARCHAR(80),severity VARCHAR(20),title VARCHAR(255),message TEXT,user_id INT,agency_id INT,related_entity_type VARCHAR(80),related_entity_id BIGINT,actor_source VARCHAR(80));
 INSERT INTO agencies VALUES(11,'America/Denver'),(12,'America/Denver');INSERT INTO users VALUES(3,'Synthetic','Provider'),(7,'First','Reviewer'),(8,'Other','Reviewer');INSERT INTO user_agencies VALUES(3,11,1);
 INSERT INTO clients VALUES(4,11),(5,12);INSERT INTO office_events VALUES(42);
 INSERT INTO appointments VALUES(75,11,3),(76,11,3),(100,11,3),(101,11,3),(102,11,3),(103,11,3),(104,11,3),(105,12,3);`);
 await admin.query(await migration('1514_office_client_checkin_submissions.sql'));
 await admin.query(await migration('1394_medicaid_missed_appointment_strikes.sql'));
 await admin.execute("INSERT INTO office_client_checkin_submissions(token_hash,office_location_id,event_id,provider_id,agency_id,scheduled_start_at,scheduled_end_at,forms_json,answers_json,completed_at,expires_at) VALUES(?,2,42,3,11,'2026-11-28 18:00:00','2026-11-28 19:00:00',?,?,UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY))",['legacy-synthetic-token',JSON.stringify({respondentType:'adult_self',forms:[]}),JSON.stringify({syntheticArchive:'preserve-original'})]);
 legacyBefore=JSON.stringify((await snapshot())[0]);
 await admin.query(await migration('1888_office_appointment_questionnaires.sql'));
 pool=(await import('../../config/database.js')).default;Strike=(await import('../../models/ClientMedicaidAttendanceStrike.model.js')).default;
 attendance=await import('../medicaidAttendance.service.js');submissions=await import('../officeClientSubmissions.service.js');
});
afterAll(async()=>{if(pool)await pool.end();if(admin){await admin.query("DROP DATABASE IF EXISTS windchime_test;DROP USER IF EXISTS 'windchime_test'@'localhost'");await admin.end();}});
const event=(direct=false,id=75)=>({id:direct?-id:42,appointment_id:direct?id:null,office_location_id:2,booked_provider_id:3,start_at:'2026-11-28 18:00:00',end_at:'2026-11-28 19:00:00'});
it('migration retains the legacy snapshot and makes the direct appointment foreign key nullable',async()=>{
 expect(JSON.stringify((await snapshot())[0])).toBe(legacyBefore);
 const [[column]]=await admin.query("SELECT column_type AS column_type,is_nullable AS is_nullable FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='office_client_checkin_submissions' AND column_name='appointment_id'");expect(column).toMatchObject({column_type:'int unsigned',is_nullable:'YES'});
 const [[rule]]=await admin.query("SELECT delete_rule AS delete_rule FROM information_schema.referential_constraints WHERE constraint_schema=DATABASE() AND constraint_name='fk_office_submission_appointment'");expect(rule.delete_rule).toBe('SET NULL');
});
it('legacy and direct receipts retain separate identifiers and reject cross-appointment token reuse',async()=>{
 for(const direct of [false,true]){
  const key=crypto.randomUUID();await submissions.beginClientSubmission(admin,event(direct),11,key,'adult_self');
  await submissions.beginClientSubmission(admin,event(direct),11,key,'adult_self');
  const [rows]=await admin.execute('SELECT event_id,appointment_id FROM office_client_checkin_submissions WHERE token_hash=?',[submissions.submissionTokenHash(key)]);
  expect(rows).toHaveLength(1);expect(rows[0]).toEqual({event_id:direct?null:42,appointment_id:direct?75:null});
  if(direct)await expect(submissions.beginClientSubmission(admin,event(true,76),11,key,'adult_self')).rejects.toMatchObject({status:409});
 }
});
it('questionnaire completion encrypts feedback, rolls back notification failure and retries once',async()=>{
 const key=crypto.randomUUID();await submissions.beginClientSubmission(admin,event(true,76),11,key,'adult_self');
 await admin.query("CREATE TRIGGER reject_synthetic_notice BEFORE INSERT ON notifications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic notice failure'");
 try{await expect(submissions.completeClientSubmission({locationId:2,key,answers:{'module:1':{q:'yes'}}})).rejects.toThrow('synthetic notice failure');}finally{await admin.query('DROP TRIGGER reject_synthetic_notice');}
 const [[before]]=await admin.execute('SELECT completed_at,answers_json FROM office_client_checkin_submissions WHERE token_hash=?',[submissions.submissionTokenHash(key)]);expect(before).toEqual({completed_at:null,answers_json:null});
 for(let n=0;n<2;n++)expect(await submissions.completeClientSubmission({locationId:2,key,answers:{'module:1':{q:'yes'}}})).toEqual({ok:true});
 const [[saved]]=await admin.execute('SELECT answers_json FROM office_client_checkin_submissions WHERE token_hash=?',[submissions.submissionTokenHash(key)]);expect(saved.answers_json).toHaveProperty('encryptedFeedback');expect(submissions.readSubmissionAnswers(saved.answers_json)).toEqual({answers:{'module:1':{q:'yes'}},skippedFormIds:[]});
 const [[count]]=await admin.query("SELECT COUNT(*) n FROM notifications WHERE type='kiosk_feedback_ready'");expect(count.n).toBe(1);
});
it('calendar-year counts respect Denver midnight and leave historical rows intact',async()=>{
 await admin.query('DELETE FROM client_medicaid_attendance_strikes');
 await Strike.create({agencyId:11,clientId:4,appointmentId:100,struckAt:'2027-01-01T06:59:59Z',eventKind:'no_show',db:admin});
 expect((await Strike.listYear({agencyId:11,clientId:4,asOf:'2027-01-01T06:59:59Z',db:admin})).records).toHaveLength(1);
 expect((await Strike.listYear({agencyId:11,clientId:4,asOf:'2027-01-01T07:00:00Z',db:admin})).records).toHaveLength(0);
 const [[row]]=await admin.query('SELECT DATE_FORMAT(expires_at,"%Y-%m-%d %H:%i:%s") expires FROM client_medicaid_attendance_strikes');expect(row.expires).toBe('2027-01-01 07:00:00');
});
it('client locking deduplicates retries and serializes the third-strike recommendation',async()=>{
 await admin.query('DELETE FROM client_medicaid_attendance_strikes');
 const input={agencyId:11,clientId:4,struckAt:'2026-11-28T18:00:00Z',eventKind:'no_show',actorUserId:3};
 const repeated=await Promise.all(Array.from({length:5},()=>attendance.recordMedicaidAttendanceStrike({...input,appointmentId:101})));expect(repeated.filter(r=>r.created)).toHaveLength(1);
 await Promise.all([102,103].map(appointmentId=>attendance.recordMedicaidAttendanceStrike({...input,appointmentId})));
 const year=await Strike.listYear({agencyId:11,clientId:4,asOf:input.struckAt,db:admin});expect(year.records).toHaveLength(3);expect(year.records.filter(r=>r.terminationRecommendation)).toHaveLength(1);
});
it('waivers retain their first actor/reason and preserve the original visit history',async()=>{
 const year=await Strike.listYear({agencyId:11,clientId:4,asOf:'2026-11-28T18:00:00Z',db:admin}),third=year.records.find(r=>r.terminationRecommendation);
 await Strike.waiveTerminationRecommendation(third.id,{reason:'Synthetic reviewed exception',waivedByUserId:7,db:admin});
 await Strike.waiveTerminationRecommendation(third.id,{reason:'Attempted overwrite',waivedByUserId:8,db:admin});
 const saved=await Strike.findByAppointmentId(third.appointmentId,admin);expect(saved.terminationWaivedByUserId).toBe(7);expect(saved.terminationWaiverReason).toBe('Synthetic reviewed exception');
 expect(await Strike.countActive({agencyId:11,clientId:4,asOf:'2026-11-28T18:00:00Z',db:admin})).toBe(2);expect((await Strike.listYear({agencyId:11,clientId:4,asOf:'2026-11-28T18:00:00Z',db:admin})).records).toHaveLength(3);
});
it('family late-cancel recording requires the agency flag and the strict 24-hour window',async()=>{
 await admin.query('DELETE FROM client_medicaid_attendance_strikes');const appointment={id:104,agencyId:11,startAt:'2026-11-28T18:00:00Z'};
 expect(await attendance.recordFamilyMedicaidLateCancel({appointment,clientId:4,canceledAt:'2026-11-28T17:00:00Z',actorUserId:3})).toBeNull();
 await admin.query('UPDATE agencies SET medicaid_strike_policy_enabled=1 WHERE id=11');
 expect(await attendance.recordFamilyMedicaidLateCancel({appointment,clientId:4,canceledAt:'2026-11-27T18:00:00Z',actorUserId:3})).toBeNull();
 expect((await attendance.recordFamilyMedicaidLateCancel({appointment,clientId:4,canceledAt:'2026-11-27T18:00:01Z',actorUserId:3})).created).toBe(true);
 expect(await attendance.recordFamilyMedicaidLateCancel({appointment:{...appointment,id:105,agencyId:12},clientId:5,canceledAt:'2026-11-28T17:00:00Z',actorUserId:3})).toBeNull();
});
