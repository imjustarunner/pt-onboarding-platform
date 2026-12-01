import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
const capacity=vi.hoisted(()=>vi.fn());
vi.mock('../providerSlots.service.js',()=>({adjustProviderSlots:capacity}));
import pool from '../../config/database.js';
import clinicalPool from '../../config/clinicalDatabase.js';
import {initiateClientTermination,completeInitiatedTermination,terminationWorkflowContext,readTerminationWorkflowNote} from '../clientTerminationWorkflow.service.js';
import {maybeEncryptNotePayload} from '../clinicalNoteCrypto.service.js';
import {processClientScheduleTermination} from '../clientScheduleTermination.service.js';
const socketPath=process.env.TERMINATION_TEST_MYSQL_SOCKET;
const testPort=Number(process.env.TERMINATION_TEST_MYSQL_PORT)||null;
const run=socketPath||testPort?describe:describe.skip;
run('isolated migrated MySQL provider transitions',()=>{
 let db,admin;
 const schemaName=`termination_synthetic_${process.pid}_${Date.now()}`;
 const key='11111111-1111-4111-8111-111111111111';
 const input=overrides=>({requestKey:key,providerId:8,reason:'Provider leaving',destination:'school',transferNote:'Advisory approach preference',confirmed:true,...overrides});
 const client={id:4,agency_id:2,provider_id:8,organization_id:3};
 const actor={id:12,role:'support'};
 const execute=(...args)=>db.execute(...args);
 beforeAll(async()=>{
  process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64=Buffer.alloc(32,4).toString('base64');
  if(socketPath?!socketPath.startsWith('/private/tmp/pt-termination-mysql-'):!(process.env.CI==='true'&&testPort===33316))throw new Error('Use the isolated temporary socket or the explicit CI loopback MySQL fixture.');
  const connection=socketPath?{socketPath,user:'root'}:{host:'127.0.0.1',port:testPort,user:'root',password:''};
  admin=await mysql.createConnection(connection);await admin.query(`CREATE DATABASE ${schemaName}`);
  db=mysql.createPool({...connection,database:schemaName,connectionLimit:6,multipleStatements:true,timezone:'+00:00'});
  await db.query(`CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT,provider_id INT,service_day VARCHAR(30),status VARCHAR(30),client_status_id INT,updated_by_user_id INT,last_activity_at DATETIME,admin_note TEXT);
  CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(80),organization_type VARCHAR(30));
  CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(50),last_name VARCHAR(50),role VARCHAR(40),is_active INT,is_archived INT);
  CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active INT);
  CREATE TABLE client_statuses(id INT PRIMARY KEY,agency_id INT,status_key VARCHAR(40),is_active INT);
  CREATE TABLE client_provider_assignments(id INT PRIMARY KEY,client_id INT,provider_user_id INT,organization_id INT,service_day VARCHAR(30),is_active INT,is_primary INT,updated_by_user_id INT);
  CREATE TABLE client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,provider_user_id INT,service_kind VARCHAR(30),is_active INT,service_status VARCHAR(30),ended_at DATETIME,updated_by_user_id INT,closure_reason VARCHAR(50),client_end_reason VARCHAR(100));
  CREATE TABLE provider_schedule_events(id INT PRIMARY KEY,client_id INT,provider_id INT,agency_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(20),recurrence_stopped INT,recurrence_calendar_pending INT,updated_by_user_id INT);
  CREATE TABLE note_aid_work_queue_items(id INT AUTO_INCREMENT PRIMARY KEY,user_id INT,agency_id INT,client_id INT,organization_id INT,office_event_id INT,clinical_session_id INT,task_id INT,draft_id INT,clinical_note_id INT,client_key VARCHAR(96),date_of_service DATE,service_code VARCHAR(30),note_kind VARCHAR(30),time_label VARCHAR(100),status VARCHAR(30),payload_enc LONGTEXT,started_at DATETIME,completed_at DATETIME,signed_at DATETIME);
  CREATE TABLE client_status_history(id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,changed_by_user_id INT,field_changed VARCHAR(80),from_value TEXT,to_value TEXT,note TEXT);
  CREATE TABLE client_schedule_termination_jobs(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,client_id INT,actor_user_id INT,cutoff_at DATETIME DEFAULT CURRENT_TIMESTAMP,completed_at DATETIME,attempts INT DEFAULT 0,last_error_code VARCHAR(100),closure_reason VARCHAR(80));
  CREATE TABLE client_schedule_termination_items(job_id BIGINT UNSIGNED,appointment_id INT,snapshot_json JSON,completed_at DATETIME,PRIMARY KEY(job_id,appointment_id));
  CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,office_event_id INT,provider_schedule_event_id INT,package_entitlement_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(40),clinical_session_id INT,cancellation_reason TEXT,cancellation_fee_cents INT,canceled_at DATETIME,canceled_by_user_id INT,updated_by_user_id INT);
  CREATE TABLE appointment_participants(id INT PRIMARY KEY,appointment_id INT,client_id INT,role VARCHAR(30),is_billing_responsible INT);
  CREATE TABLE appointment_billing(appointment_id INT,responsible_client_id INT,payment_status VARCHAR(30),notes TEXT);
  CREATE TABLE appointment_reminders(id INT PRIMARY KEY,appointment_id INT,status VARCHAR(30),recipient_participant_id INT);
  CREATE TABLE office_standing_assignments(id INT PRIMARY KEY,provider_id INT,booking_agency_id INT,client_booking_released_at DATETIME);
  CREATE TABLE office_booking_plans(id INT PRIMARY KEY,standing_assignment_id INT,is_active INT,session_context_json JSON);
  CREATE TABLE office_events(id INT PRIMARY KEY,booking_plan_id INT,standing_assignment_id INT,client_id INT,start_at DATETIME,status VARCHAR(30),google_provider_event_id VARCHAR(80),session_context_json JSON,booked_provider_id INT,assigned_provider_id INT);
  CREATE TABLE clinical_notes(id INT PRIMARY KEY,client_id INT,agency_id INT,note_type VARCHAR(40),is_deleted INT,provider_signed_at DATETIME,content_review_source VARCHAR(40),content_review_json JSON,created_by_user_id INT,created_at DATETIME,note_payload LONGTEXT);
  CREATE TABLE clinical_sessions(id INT PRIMARY KEY,appointment_id INT,client_id INT,agency_id INT,provider_user_id INT,scheduled_start_at DATETIME,encounter_status VARCHAR(30),billing_encounter_id INT,claim_blocked_reason TEXT,updated_at DATETIME);`);
  await db.query(await readFile(new URL('../../../../database/migrations/1900_client_termination_transfers.sql',import.meta.url),'utf8'));
  // Reproduce the existing production mix, rather than giving both tables the
  // same default collation and silently missing the read/join failure.
  await db.query('ALTER TABLE note_aid_work_queue_items MODIFY client_key VARCHAR(96) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await db.query('ALTER TABLE client_termination_workflows MODIFY work_queue_key VARCHAR(96) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NULL');
 });
 beforeEach(async()=>{
  vi.spyOn(pool,'execute').mockImplementation(execute);vi.spyOn(pool,'getConnection').mockImplementation(()=>db.getConnection());vi.spyOn(clinicalPool,'execute').mockImplementation(execute);
  capacity.mockClear();
  const tables=['client_termination_workflows','client_schedule_termination_items','client_schedule_termination_jobs','client_status_history','note_aid_work_queue_items','clinical_notes','clinical_sessions','office_events','office_booking_plans','office_standing_assignments','appointment_reminders','appointment_billing','appointment_participants','appointments','provider_schedule_events','client_service_enrollments','client_provider_assignments','clients','users','agencies','user_agencies','client_statuses'];
  for(const table of tables)await db.query(`DELETE FROM ${table}`);
  await db.query(`INSERT INTO clients VALUES(4,2,3,8,'Monday','ACTIVE',1,NULL,NULL,'Existing administrator-only note');
  INSERT INTO agencies VALUES(3,'Synthetic School','school');
  INSERT INTO users VALUES(8,'Outgoing','Provider','provider',1,0),(9,'Other','Provider','provider',1,0),(12,'Support','Staff','support',1,0);
  INSERT INTO user_agencies VALUES(8,2,1),(9,2,1),(12,2,1);
  INSERT INTO client_statuses VALUES(1,2,'being_seen',1),(2,2,'other_transfer',1),(3,2,'terminated',1);
  INSERT INTO client_provider_assignments VALUES(20,4,8,3,'Monday',1,1,NULL),(21,4,9,3,'Tuesday',1,0,NULL);
  INSERT INTO client_service_enrollments(id,client_id,agency_id,provider_user_id,service_kind,is_active,service_status) VALUES(30,4,2,8,'counseling',1,'active'),(31,4,2,9,'tutoring',1,'active');
  INSERT INTO provider_schedule_events VALUES(40,4,8,2,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),'ACTIVE',0,0,NULL),(41,4,9,2,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),'ACTIVE',0,0,NULL),(42,4,8,5,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 7 DAY),'ACTIVE',0,0,NULL),(43,4,8,2,DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY),DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY),'ACTIVE',0,0,NULL);
  INSERT INTO office_standing_assignments VALUES(60,8,2,NULL),(61,9,2,NULL);
  INSERT INTO office_booking_plans VALUES(70,60,1,'{"clientId":4,"agencyId":2}'),(71,61,1,'{"clientId":4,"agencyId":2}');
  INSERT INTO appointments(id,agency_id,provider_user_id,provider_schedule_event_id,start_at,end_at,status) SELECT id+10,agency_id,provider_id,id,start_at,end_at,'scheduled' FROM provider_schedule_events;
  INSERT INTO appointment_participants SELECT id+100,id,4,'client',1 FROM appointments;
  INSERT INTO appointment_reminders SELECT id,id,'pending',id+100 FROM appointments;
  INSERT INTO clinical_sessions(id,client_id,agency_id,provider_user_id,scheduled_start_at,encounter_status) SELECT id,4,agency_id,provider_id,start_at,'scheduled' FROM provider_schedule_events;`);
 });
 afterAll(async()=>{vi.restoreAllMocks();if(db)await db.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${schemaName}`);await admin.end();}});
 const initiate=overrides=>initiateClientTermination({client,actor,input:input(overrides)},{database:db});
 it('retains the school roster, ends only the selected provider, and creates an attributed encrypted clinical task',async()=>{
  const result=await initiate();expect(result.schedulePending).toBe(false);
  const [[c]]=await execute('SELECT * FROM clients WHERE id=4');expect(c).toMatchObject({organization_id:3,client_status_id:2,status:'ACTIVE',provider_id:9,service_day:'Tuesday',admin_note:'Existing administrator-only note'});
  const [assignments]=await execute('SELECT id,is_active FROM client_provider_assignments ORDER BY id');expect(assignments).toEqual([{id:20,is_active:0},{id:21,is_active:1}]);
  const [[work]]=await execute('SELECT * FROM client_termination_workflows');expect(work.initiated_by_user_id).toBe(12);expect(work.reason_enc).not.toContain('Provider leaving');expect(work.transfer_note_enc).not.toContain('Advisory');expect(work.destination).toBe('school');
  const [[task]]=await execute('SELECT * FROM note_aid_work_queue_items');expect(task.user_id).toBe(8);expect(task.note_kind).toBe('termination');expect(task.payload_enc).toContain('_enc');expect(capacity).toHaveBeenCalledWith(expect.any(Object),expect.objectContaining({providerUserId:8,schoolId:3,dayOfWeek:'Monday'}));
 });
 it('cancels canonical future appointments, reminders, plans, and clinical copies while preserving other providers, agencies and past sessions',async()=>{
  await initiate();const [appointments]=await execute('SELECT id,status FROM appointments ORDER BY id');expect(appointments).toEqual([{id:50,status:'canceled_by_organization'},{id:51,status:'scheduled'},{id:52,status:'scheduled'},{id:53,status:'scheduled'}]);
  const [events]=await execute('SELECT id,status FROM provider_schedule_events ORDER BY id');expect(events.map(e=>e.status)).toEqual(['CANCELLED','ACTIVE','ACTIVE','ACTIVE']);
  const [sessions]=await execute('SELECT encounter_status FROM clinical_sessions ORDER BY id');expect(sessions.map(s=>s.encounter_status)).toEqual(['cancelled','scheduled','scheduled','scheduled']);
  const [plans]=await execute('SELECT is_active FROM office_booking_plans ORDER BY id');expect(plans.map(p=>p.is_active)).toEqual([0,1]);const [reminders]=await execute('SELECT status FROM appointment_reminders ORDER BY id');expect(reminders.map(r=>r.status)).toEqual(['canceled','pending','pending','pending']);
 });
 it('removes only the transferring client from a shared appointment without canceling another client’s care',async()=>{
  await execute("INSERT INTO appointment_participants VALUES(999,50,5,'client',0)");
  await initiate();const [[appointment]]=await execute('SELECT status FROM appointments WHERE id=50');expect(appointment.status).toBe('scheduled');
  const [people]=await execute('SELECT client_id FROM appointment_participants WHERE appointment_id=50');expect(people).toEqual([{client_id:5}]);
  const [[event]]=await execute('SELECT status FROM provider_schedule_events WHERE id=40');expect(event.status).toBe('ACTIVE');
 });
 it('preserves the same provider’s assignments and services in another agency',async()=>{
  await execute("INSERT INTO client_provider_assignments VALUES(22,4,8,5,'Wednesday',1,0,NULL)");
  await execute("INSERT INTO client_service_enrollments(id,client_id,agency_id,provider_user_id,service_kind,is_active,service_status) VALUES(32,4,5,8,'tutoring',1,'active')");
  await initiate();const [[assignment]]=await execute('SELECT is_active FROM client_provider_assignments WHERE id=22');const [[service]]=await execute('SELECT is_active FROM client_service_enrollments WHERE id=32');expect(assignment.is_active).toBe(1);expect(service.is_active).toBe(1);
 });
 it('reuses an existing termination task instead of creating a second note or losing its draft',async()=>{
  await execute("INSERT INTO note_aid_work_queue_items(user_id,agency_id,client_id,client_key,note_kind,status,draft_id) VALUES(8,2,4,'client_closure_4','termination','started',501)");
  const result=await initiate();expect(result.workQueueKey).toBe('client_closure_4');const [[task]]=await execute('SELECT COUNT(*) n,MAX(draft_id) draft FROM note_aid_work_queue_items');expect(Number(task.n)).toBe(1);expect(task.draft).toBe(501);
 });
 it('retrying the same confirmed request never duplicates the transition or provider task',async()=>{await initiate();await initiate();const [[r]]=await execute('SELECT COUNT(*) n FROM client_termination_workflows');const [[q]]=await execute('SELECT COUNT(*) n FROM note_aid_work_queue_items');expect(Number(r.n)).toBe(1);expect(Number(q.n)).toBe(1);});
 it('rolls back all work when status configuration is missing',async()=>{await execute("DELETE FROM client_statuses WHERE status_key='other_transfer'");await expect(initiate()).rejects.toThrow(/not configured/);const [[r]]=await execute('SELECT is_active FROM client_provider_assignments WHERE id=20');expect(r.is_active).toBe(1);const [[q]]=await execute('SELECT COUNT(*) n FROM note_aid_work_queue_items');expect(Number(q.n)).toBe(0);});
 it('rejects providers attempting to remove another provider',async()=>{await expect(initiateClientTermination({client,actor:{id:9,role:'provider'},input:input()},{database:db})).rejects.toMatchObject({status:403});});
 it('supports school continuation with no other provider without making the client inactive',async()=>{await execute('DELETE FROM client_provider_assignments WHERE id=21');await execute('DELETE FROM client_service_enrollments WHERE id=31');await initiate();const [[r]]=await execute('SELECT status,provider_id,service_day,organization_id,client_status_id FROM clients WHERE id=4');expect(r).toEqual({status:'PENDING_REVIEW',provider_id:null,service_day:null,organization_id:3,client_status_id:2});});
 it('completion links the provider note without changing a continuing school client to terminated',async()=>{await initiate();const conn=await db.getConnection();try{await conn.beginTransaction();expect(await completeInitiatedTermination({id:91,client_id:4,agency_id:2,created_by_user_id:8,provider_signed_at:new Date()},conn)).toBe(true);await conn.commit();}finally{await conn.rollback();conn.release();}const [[r]]=await execute('SELECT client_status_id FROM clients WHERE id=4');expect(r.client_status_id).toBe(2);const context=await terminationWorkflowContext(client,{database:db});expect(context.workflows[0].noteId).toBe(91);expect(context.workflows[0].transferNote).toBe('Advisory approach preference');});
 it('keeps a failed office referral durable and retries it once without repeating cancellation or tasks',async()=>{
  const preferences={modality:'virtual',insurance:'Self-pay',concerns:['Continuity of care'],schedule:{days:['Monday'],periods:['morning']}};
  const createReferral=vi.fn().mockRejectedValueOnce(new Error('temporary outage')).mockResolvedValueOnce({id:77});
  const run=()=>initiateClientTermination({client,actor,input:input({destination:'office_exchange',preferences})},{database:db,createReferral});
  expect((await run()).referralPending).toBe(true);expect((await run()).referralPending).toBe(false);const [[r]]=await execute('SELECT COUNT(*) n,MAX(exchange_listing_id) listing FROM client_termination_workflows');expect(Number(r.n)).toBe(1);expect(Number(r.listing)).toBe(77);
 });
 it('does not send a school transfer into Client Exchange',async()=>{const createReferral=vi.fn();await initiateClientTermination({client,actor,input:input()},{database:db,createReferral});expect(createReferral).not.toHaveBeenCalled();});
 it('reproduces the original incompatible-collation join on actual MySQL',async()=>{
  await initiate();
  await expect(execute('SELECT w.id FROM client_termination_workflows w LEFT JOIN note_aid_work_queue_items q ON q.client_key=w.work_queue_key AND q.user_id=w.provider_user_id WHERE w.client_id=? AND w.agency_id=?',[4,2])).rejects.toMatchObject({code:'ER_CANT_AGGREGATE_2COLLATIONS'});
 });
 it('loads context and its saved draft across mixed collations without writing records',async()=>{
  const result=await initiate();await execute('UPDATE note_aid_work_queue_items SET draft_id=501 WHERE client_key=?',[result.workQueueKey]);
  const [before]=await execute('SELECT * FROM client_termination_workflows');
  const context=await terminationWorkflowContext(client,{database:db,clinicalDatabase:db});
  expect(context.workflows[0]).toMatchObject({id:result.workflowId,workQueueKey:result.workQueueKey,draftId:501,noteStatus:'not_started'});
  expect((await execute('SELECT * FROM client_termination_workflows'))[0]).toEqual(before);
 });
 it('reads the signed provider note across mixed collations through the existing identifiers',async()=>{
  const result=await initiate();const sections=[{title:'Summary',text:'Synthetic completed termination'}];
  await execute("INSERT INTO clinical_notes(id,client_id,agency_id,note_type,is_deleted,provider_signed_at,created_by_user_id,note_payload) VALUES(91,4,2,'TERMINATION',0,UTC_TIMESTAMP(),8,?)",[maybeEncryptNotePayload(JSON.stringify({sections}))]);
  await execute('UPDATE note_aid_work_queue_items SET clinical_note_id=91,status=? WHERE client_key=?',['completed',result.workQueueKey]);
  expect(await readTerminationWorkflowNote({clientId:4,agencyId:2,workflowId:result.workflowId},{database:db,clinicalDatabase:db})).toEqual({noteId:91,authorName:'Outgoing Provider',sections});
 });
 it.each([{clientId:5,agencyId:2},{clientId:4,agencyId:5}])('retains client/agency read restrictions with mixed collations: %j',async scope=>{
  const result=await initiate();await expect(readTerminationWorkflowNote({...scope,workflowId:result.workflowId},{database:db,clinicalDatabase:db})).rejects.toMatchObject({status:409});
 });
 it('does not join another provider’s note with the same key across mixed collations',async()=>{
  const result=await initiate();await execute("INSERT INTO note_aid_work_queue_items(user_id,agency_id,client_id,client_key,note_kind,status,clinical_note_id) VALUES(9,2,4,?,'termination','completed',99)",[result.workQueueKey]);
  const context=await terminationWorkflowContext(client,{database:db,clinicalDatabase:db});expect(context.workflows[0].noteId).toBeNull();expect(context.workflows[0].noteStatus).toBe('not_started');
 });
});
