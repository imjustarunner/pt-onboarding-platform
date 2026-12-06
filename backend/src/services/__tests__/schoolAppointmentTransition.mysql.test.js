/** Disposable native MySQL only. Never reads .env or uses the application pool. */
import {beforeAll,beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {splitSqlStatements} from '../../utils/migrationSql.js';
const m=vi.hoisted(()=>({execute:vi.fn(),query:vi.fn(),getConnection:vi.fn(),clinical:vi.fn(),notices:vi.fn(),notifications:vi.fn(),rollout:vi.fn(async()=>({enabled:true}))}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,query:m.query,getConnection:m.getConnection},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:m.execute}}));
vi.mock('../clientSessionBookingRollout.service.js',()=>({clientSessionBookingAccess:m.rollout,requireClientSessionBooking:vi.fn()}));
vi.mock('../qaAppointmentBilling.service.js',()=>({recordQaAttendanceTerms:vi.fn(),syncQaAppointmentBalance:vi.fn(),requireQaOutcomeElapsed:vi.fn()}));
vi.mock('../guardianAppointments.service.js',()=>({requireAppointmentRequestProvider:vi.fn(),requireGuardianCancellation:vi.fn()}));
vi.mock('../appointmentClinicalLink.service.js',()=>({assertAppointmentClients:vi.fn(),ensureAppointmentClinicalLink:m.clinical}));
vi.mock('../appointmentServiceSetting.service.js',()=>({resolveAppointmentServiceSetting:vi.fn(async()=>({kind:'school'}))}));
vi.mock('../sessionNotification.service.js',()=>({scheduleSessionNotifications:m.notifications}));
vi.mock('../appointmentScheduleNotice.service.js',()=>({appointmentScheduleNotices:{queue:m.notices}}));
vi.mock('../appointmentReminder.service.js',()=>({cancelPendingReminders:vi.fn(),listReminders:vi.fn(async()=>[]),listCommunications:vi.fn(async()=>[])}));
vi.mock('../providerCalendarBusy.service.js',()=>({readProviderCalendarBusy:vi.fn(async()=>[])}));
vi.mock('../privateReplacementSlots.service.js',()=>({readPrivateReplacementSlots:vi.fn(async()=>[])}));
import Appointment from '../../models/Appointment.model.js';
import {updateAppointment} from '../appointment.service.js';
import {readSchoolStandingCapacity,readSchoolTransition,saveSchoolTransition,schoolAgendaLinkContext,linkSchoolAppointment,listSchoolBookedSessions,moveSchoolBookedSession,assertLinkedSchoolSlotPlanningEdits,requireSchoolTransitionSchema} from '../schoolAppointmentTransition.service.js';
const schema=`codex_school_transition_${process.pid}_${Date.now()}`;
const context={agencyId:450,schoolId:451,providerId:7,timeZone:'America/Denver'};
describe.skipIf(!process.env.SCHOOL_TRANSITION_TEST_MYSQL_PORT)('school transition real MySQL and appointment domain',()=>{
 let admin,db,createSafetyTrigger;
 beforeAll(async()=>{
  const port=Number(process.env.SCHOOL_TRANSITION_TEST_MYSQL_PORT);
  if(port===3307)throw new Error('Never use the live database proxy for this test.');
  const options={host:'127.0.0.1',port,user:'root',password:'',timezone:'+00:00',dateStrings:true};
  admin=await mysql.createConnection(options);await admin.query(`CREATE DATABASE ${schema}`);
  db=mysql.createPool({...options,database:schema,connectionLimit:10});m.execute.mockImplementation((...args)=>db.execute(...args));m.query.mockImplementation((...args)=>db.query(...args));m.getConnection.mockImplementation(()=>db.getConnection());
  for(const sql of [
   'CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(60),organization_type VARCHAR(20),timezone VARCHAR(60))',
   'CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(60),last_name VARCHAR(60),is_active BOOLEAN DEFAULT TRUE)',
   'CREATE TABLE tenant_services(id INT UNSIGNED PRIMARY KEY)',
   'CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT,provider_id INT,full_name VARCHAR(100),initials VARCHAR(20),identifier_code VARCHAR(30),status VARCHAR(30) DEFAULT \'ACTIVE\',client_status_id INT,is_demo BOOLEAN,created_via_dev_fill BOOLEAN,compliance_archived_at DATETIME,termination_reason VARCHAR(100),terminated_at DATETIME,terminated_by_user_id INT,termination_last_provider_id INT,termination_last_provider_name VARCHAR(100),termination_effective_date DATE,updated_at DATETIME)',
   'CREATE TABLE client_statuses(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,status_key VARCHAR(30),label VARCHAR(80),is_active BOOLEAN DEFAULT TRUE,UNIQUE(agency_id,status_key))',
   'CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_active BOOLEAN)',
   'CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN,PRIMARY KEY(user_id,agency_id))',
   'CREATE TABLE client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,provider_user_id INT,is_active BOOLEAN,service_status VARCHAR(30))',
   'CREATE TABLE office_locations(id INT PRIMARY KEY,agency_id INT,physical_office_location_id INT)',
   'CREATE TABLE office_booking_requests(id INT PRIMARY KEY,requested_provider_id INT,client_id INT,recurrence VARCHAR(32))',
   'CREATE TABLE office_booking_plans(id INT PRIMARY KEY,standing_assignment_id INT,booked_frequency VARCHAR(30),session_context_json JSON)',
   'CREATE TABLE client_status_history(id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,changed_by_user_id INT,field_changed VARCHAR(80),from_value TEXT,to_value TEXT,note TEXT)',
   'CREATE TABLE provider_school_assignments(id INT AUTO_INCREMENT PRIMARY KEY,school_organization_id INT,provider_user_id INT,day_of_week VARCHAR(20),is_active BOOLEAN,start_time TIME,end_time TIME,slots_total INT DEFAULT 6,slots_available INT DEFAULT 6,UNIQUE(provider_user_id,school_organization_id,day_of_week))',
   'CREATE TABLE agency_service_locations(id INT PRIMARY KEY,agency_id INT,school_organization_id INT,is_active BOOLEAN DEFAULT TRUE,place_of_service VARCHAR(2),billing_office_location_id INT)',
   'CREATE TABLE client_organization_assignments(client_id INT,organization_id INT,is_active BOOLEAN,PRIMARY KEY(client_id,organization_id))',
   'CREATE TABLE client_provider_assignments(client_id INT,organization_id INT,provider_user_id INT,is_active BOOLEAN,service_day VARCHAR(20),created_by_user_id INT,updated_by_user_id INT,UNIQUE(client_id,organization_id,provider_user_id,service_day))',
   'CREATE TABLE organization_affiliations(agency_id INT,organization_id INT,is_active BOOLEAN)',
   'CREATE TABLE agency_schools(agency_id INT,school_organization_id INT,is_active BOOLEAN)',
   'CREATE TABLE school_profiles(school_organization_id INT,district_name VARCHAR(60))',
   'CREATE TABLE company_events(id INT,agency_id INT,organization_id INT,district_name VARCHAR(60),event_type VARCHAR(60),title VARCHAR(60),description TEXT,starts_at DATETIME,ends_at DATETIME,timezone VARCHAR(60),created_at DATETIME,created_by_user_id INT,is_active BOOLEAN,school_event_status VARCHAR(30))',
   'CREATE TABLE client_schedule_termination_jobs(id INT,client_id INT,completed_at DATETIME)',
   'CREATE TABLE office_events(id INT,booked_provider_id INT,assigned_provider_id INT,client_id INT,status VARCHAR(30),start_at DATETIME,end_at DATETIME,updated_at DATETIME,session_context_json JSON)',
   'CREATE TABLE supervision_sessions(id INT,status VARCHAR(30),start_at DATETIME,end_at DATETIME,supervisor_user_id INT,co_facilitator_user_id INT,session_type VARCHAR(30),supervisee_user_id INT)',
   'CREATE TABLE supervision_session_attendees(session_id INT,user_id INT,is_required BOOLEAN,status VARCHAR(30))',
   'CREATE TABLE clinical_sessions(id INT PRIMARY KEY,appointment_id INT)',
   'CREATE TABLE clinical_notes(id INT PRIMARY KEY,clinical_session_id INT,is_deleted BOOLEAN,provider_signed_at DATETIME)',
   'CREATE TABLE provider_schedule_events(id INT PRIMARY KEY,provider_id INT,agency_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(30),updated_by_user_id INT,recurrence_series_id VARCHAR(100),recurrence_frequency VARCHAR(30))'
  ])await db.query(sql);
  for(const file of ['979_unified_appointments.sql','238_school_portal_soft_schedule_slots.sql','1786_school_appointment_transition.sql']){
   const contents=await readFile(new URL(`../../../../database/migrations/${file}`,import.meta.url),'utf8');for(const sql of splitSqlStatements(contents)){await db.query(sql);if(/CREATE TRIGGER school_schedule_slot_identity_detach/.test(sql))createSafetyTrigger=sql;}
  }
  // Complete the normal enrollment lifecycle schema used by the appointment domain.
  // Keep real reconciliation enabled rather than mocking away its client/status writes.
  await db.query(`ALTER TABLE clients ADD client_type VARCHAR(30),ADD service_day VARCHAR(20),ADD staff_onboarding_completed_at DATETIME,ADD agency_intake_json JSON,ADD onboarding_docs_json JSON,ADD updated_by_user_id INT,ADD last_activity_at DATETIME,ADD services_started_at DATE`);
  await db.query('ALTER TABLE office_events ADD office_location_id INT,ADD booking_plan_id INT,ADD standing_assignment_id INT');
  await db.query('ALTER TABLE provider_schedule_events ADD client_id INT');
  await db.query('ALTER TABLE clinical_sessions ADD agency_id INT,ADD client_id INT,ADD encounter_status VARCHAR(30),ADD scheduled_start_at DATETIME,ADD office_event_id INT');
  await db.query('ALTER TABLE clinical_notes ADD agency_id INT,ADD client_id INT,ADD note_type VARCHAR(40)');
  await db.query(`ALTER TABLE appointments ADD service_location_id INT,ADD source_timezone VARCHAR(60),ADD product_origin VARCHAR(30),ADD location_label VARCHAR(100),ADD service_code VARCHAR(30),ADD addon_service_codes_json JSON,ADD office_booking_request_id INT,ADD cancellation_policy_id INT,ADD cancel_deadline_at DATETIME,ADD cancellation_reason TEXT,ADD cancellation_fee_cents INT,ADD cancellation_recommendation_json JSON,ADD canceled_at DATETIME,ADD canceled_by_user_id INT,ADD others_present_names VARCHAR(500),ADD video_room_mode VARCHAR(30),ADD notification_mode VARCHAR(30)`);
  await db.query("INSERT INTO agencies VALUES(450,'Synthetic practice','agency','America/Denver'),(451,'Synthetic school','school','America/Denver'),(452,'Other school','school','America/Denver')");
  await db.query("INSERT INTO users(id,first_name,last_name) VALUES(7,'Synthetic','Provider'),(12,'Synthetic','School staff'),(99,'Synthetic','Admin')");
  await db.query('INSERT INTO agency_service_locations(id,agency_id,school_organization_id) VALUES(10,450,451),(20,450,452)');
  await db.query('INSERT INTO organization_affiliations VALUES(450,451,1)');
  await db.query("INSERT INTO school_profiles VALUES(451,'Synthetic district')");
  await db.query("INSERT INTO provider_school_assignments(id,school_organization_id,provider_user_id,day_of_week,is_active,start_time,end_time) VALUES(1,451,7,'Monday',1,'08:00','15:00'),(2,451,7,'Tuesday',1,'08:00','15:00')");
 });
 beforeEach(async()=>{
  for(const table of ['school_schedule_appointment_links','school_schedule_transitions','appointment_participants','appointment_billing','appointments','soft_schedule_slots','clients','client_provider_assignments','client_organization_assignments','clinical_notes','clinical_sessions','provider_schedule_events','company_events','client_status_history','client_service_enrollments','user_agencies','client_agency_assignments','school_day_schedules','school_day_provider_assignments'])await db.query(`DELETE FROM ${table}`);
  await db.query("DELETE FROM provider_school_assignments WHERE day_of_week NOT IN ('Monday','Tuesday')");
  await db.query('UPDATE provider_school_assignments SET slots_total=6,slots_available=6');
  await db.query("INSERT INTO clients(id,agency_id,organization_id,provider_id,initials,identifier_code) VALUES(1,450,451,7,'AA','SYN-AA'),(2,450,451,7,'BB','SYN-BB'),(3,999,451,7,'XX','OTHER-PRACTICE')");
  await db.query("UPDATE clients SET full_name=CASE id WHEN 1 THEN 'QA Student A' WHEN 2 THEN 'QA Student B' ELSE 'Outside scope' END");
  await db.query('INSERT INTO client_organization_assignments VALUES(1,451,1),(2,451,1),(3,451,1)');await db.query('INSERT INTO client_provider_assignments(client_id,organization_id,provider_user_id,is_active) VALUES(1,451,7,1),(2,451,7,1)');
  await db.query("INSERT INTO soft_schedule_slots(id,school_organization_id,weekday,provider_user_id,slot_index,start_time,end_time,client_id,created_by_user_id,updated_by_user_id) VALUES(10,451,'Monday',7,1,'09:00','10:00',1,99,99),(11,451,'Monday',7,2,NULL,NULL,2,99,99)");
  await db.query("INSERT INTO appointments(id,agency_id,provider_user_id,start_at,end_at,status,source,service_location_id,source_timezone,product_origin,service_code,provider_schedule_event_id) VALUES(100,450,7,'2028-11-06 16:00:00','2028-11-06 17:00:00','scheduled','school_weekly',10,'America/Denver','full_suite','90837',77)");
  await db.query("INSERT INTO appointment_participants(appointment_id,client_id,role) VALUES(100,1,'client')");await db.query("INSERT INTO provider_schedule_events(id,provider_id,agency_id,start_at,end_at,status,updated_by_user_id) VALUES(77,7,450,'2028-11-06 16:00:00','2028-11-06 17:00:00','ACTIVE',99)");
  m.rollout.mockResolvedValue({enabled:true});m.clinical.mockClear();m.notices.mockClear();m.notifications.mockClear();
 });
 afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE ${schema}`);await admin.end();}});
 const activate=()=>saveSchoolTransition({context,actorUserId:99,input:{effectiveDate:'2028-11-01',revision:0,reviewed:true},dbPool:db});
 const link=()=>linkSchoolAppointment({agencyId:450,schoolId:451,slotId:10,appointmentId:100,actorUserId:99,seriesKey:'synthetic-series'});
 const list=()=>listSchoolBookedSessions({context,startDate:'2028-11-06',endDate:'2028-11-13',db});
 it('applies the actual migration with foreign keys, explicit cutover, reviewed identity, and idempotent links',async()=>{
  expect(await readSchoolTransition({...context,db})).toBeNull();await expect(link()).rejects.toThrow('school transition date');
  await activate();expect(await link()).toMatchObject({alreadyLinked:false});expect(await link()).toMatchObject({alreadyLinked:true});
  expect((await db.query('SELECT * FROM school_schedule_appointment_links'))[0]).toHaveLength(1);
  const result=await list();expect(result.appointments).toHaveLength(1);expect(result.appointments[0]).toMatchObject({id:100,slotId:10,clientLabel:'QA Student A',startAt:'2028-11-06T16:00:00.000Z',canMove:true});
  await db.query('DELETE FROM soft_schedule_slots WHERE id=10');
  expect((await list()).appointments[0]).toMatchObject({id:100,planningWeekday:'Monday'});
 });
 it('reads provider recurring weekday/time edits directly from the canonical appointment and retains canceled bookings',async()=>{
  await activate();await link();await db.query("UPDATE appointments SET start_at='2028-11-07 17:00:00',end_at='2028-11-07 18:00:00' WHERE id=100");
  const moved=(await list()).appointments[0];expect(moved.startAt).toBe('2028-11-07T17:00:00.000Z');expect(moved.planningWeekday).toBe('Monday');
  await db.query("UPDATE appointments SET status='canceled_by_provider' WHERE id=100");expect((await list()).appointments[0]).toMatchObject({status:'canceled_by_provider',canMove:false});
 });
 it('rejects other schools and wrong clients, and resolves duplicate standing entries deterministically',async()=>{
  await activate();await expect(linkSchoolAppointment({db,agencyId:450,schoolId:452,slotId:10,appointmentId:100,actorUserId:99})).rejects.toThrow('service location');
  await expect(linkSchoolAppointment({db,agencyId:450,schoolId:451,slotId:11,appointmentId:100,actorUserId:99})).rejects.toThrow('school place');
  await db.query("INSERT INTO soft_schedule_slots(school_organization_id,weekday,provider_user_id,slot_index,client_id,created_by_user_id,updated_by_user_id) VALUES(451,'Monday',7,3,1,99,99)");
  await expect(schoolAgendaLinkContext({db,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2028-11-06'})).resolves.toMatchObject({slotId:10,needsAssignment:false});
  expect((await db.query('SELECT * FROM school_schedule_appointment_links'))[0]).toHaveLength(0);
 });
 it('updates the actual full-suite appointment and calendar facet through the normal domain service',async()=>{
  await activate();await link();const appointment=(await list()).appointments[0];
  await moveSchoolBookedSession({context,appointmentId:100,actorUserId:12,input:{date:'2028-11-07',startTime:'10:00',endTime:'11:00',fingerprint:appointment.fingerprint},db});
  const [[canonical]]=await db.query('SELECT start_at,end_at FROM appointments WHERE id=100');expect(canonical).toEqual({start_at:'2028-11-07 17:00:00',end_at:'2028-11-07 18:00:00'});
  const [[calendar]]=await db.query('SELECT start_at,end_at FROM provider_schedule_events WHERE id=77');expect(calendar).toEqual(canonical);
  expect(m.clinical).toHaveBeenCalledWith(100,12);expect(m.notifications).toHaveBeenCalledWith(100,{replace:true});expect(m.notices).toHaveBeenCalledWith(100,expect.objectContaining({eventType:'moved',actorUserId:12}));
  expect((await db.query('SELECT * FROM soft_schedule_slots WHERE client_id=1'))[0]).toHaveLength(1);
 });
 it('rejects stale school edits and an atomic UPDATE that raced another writer',async()=>{
  await activate();await link();const appointment=(await list()).appointments[0];await db.query("UPDATE appointments SET start_at='2028-11-06 17:00:00',end_at='2028-11-06 18:00:00' WHERE id=100");
  await expect(moveSchoolBookedSession({context,appointmentId:100,actorUserId:12,input:{date:'2028-11-07',startTime:'10:00',endTime:'11:00',fingerprint:appointment.fingerprint},db})).rejects.toThrow('changed');
  const reviewed=await Appointment.findById(100);let raced=false;
  const executor={execute:async(sql,args)=>{if(sql.startsWith('UPDATE appointments SET')&&!raced){raced=true;await db.query("UPDATE appointments SET status='canceled_by_provider' WHERE id=100");}return db.execute(sql,args);}};
  await expect(Appointment.updateInAvailableWindow(100,{startAt:'2028-11-07 17:00:00',endAt:'2028-11-07 18:00:00'},reviewed,{executor})).rejects.toMatchObject({status:409});
  expect((await db.query('SELECT status FROM appointments WHERE id=100'))[0][0].status).toBe('canceled_by_provider');
 });
 it('atomically rejects moving a school booking after another writer changed its participant',async()=>{
  const reviewed={...await Appointment.findById(100),expectedParticipantClientId:1};let raced=false;
  const executor={execute:async(sql,args)=>{if(sql.startsWith('UPDATE appointments SET')&&!raced){raced=true;await db.query('UPDATE appointment_participants SET client_id=2 WHERE appointment_id=100');}return db.execute(sql,args);}};
  await expect(Appointment.updateInAvailableWindow(100,{startAt:'2028-11-07 17:00:00',endAt:'2028-11-07 18:00:00'},reviewed,{executor})).rejects.toMatchObject({status:409});
  expect((await db.query('SELECT start_at FROM appointments WHERE id=100'))[0][0].start_at).toBe('2028-11-06 16:00:00');
 });
 it('keeps signed clinical records, appointment conflicts, school hours and closure rules enforced',async()=>{
  await activate();await link();let appointment=(await list()).appointments[0];
  const move=input=>moveSchoolBookedSession({context,appointmentId:100,actorUserId:12,input:{date:'2028-11-07',startTime:'10:00',endTime:'11:00',fingerprint:appointment.fingerprint,...input},db});
  await expect(move({startTime:'07:00',endTime:'08:00'})).rejects.toThrow('assigned school hours');
  await db.query("INSERT INTO company_events(id,agency_id,organization_id,event_type,title,starts_at,ends_at,timezone,is_active,school_event_status) VALUES(1,450,451,'school_sessions_prohibited','Synthetic closure','2028-11-07 00:00:00','2028-11-08 00:00:00','America/Denver',1,'scheduled')");
  await expect(move({})).rejects.toThrow('closed');await db.query('DELETE FROM company_events');
  await db.query("INSERT INTO appointments(id,agency_id,provider_user_id,start_at,end_at,status) VALUES(101,450,7,'2028-11-07 17:00:00','2028-11-07 18:00:00','scheduled')");
  await expect(move({})).rejects.toMatchObject({status:409});await db.query('DELETE FROM appointments WHERE id=101');
  await db.query('INSERT INTO clinical_sessions(id,appointment_id) VALUES(1,100)');await db.query("INSERT INTO clinical_notes(id,clinical_session_id,is_deleted,provider_signed_at) VALUES(1,1,0,'2028-11-05 17:00:00')");await db.query('UPDATE appointments SET clinical_session_id=1 WHERE id=100');
  appointment=(await list()).appointments[0];await expect(move({})).rejects.toThrow('signed note');
  expect((await db.query('SELECT start_at FROM appointments WHERE id=100'))[0][0].start_at).toBe('2028-11-06 16:00:00');
 });
 it('preserves linked slot capacity and rejects planning edits that would detach the booked client',async()=>{
  await activate();await link();await expect(assertLinkedSchoolSlotPlanningEdits({schoolId:451,providerId:7,weekday:'Monday',db,slots:[{id:10,client_id:1,start_time:'09:00',end_time:'10:00'},{id:11,client_id:2}]})).resolves.toBeUndefined();
  await expect(assertLinkedSchoolSlotPlanningEdits({schoolId:451,providerId:7,weekday:'Monday',db,slots:[{id:11,client_id:2},{id:10,client_id:1,start_time:'09:00',end_time:'10:00'}]})).resolves.toBeUndefined();
  await expect(assertLinkedSchoolSlotPlanningEdits({schoolId:451,providerId:7,weekday:'Monday',db,slots:[{id:10,client_id:2,start_time:'09:00',end_time:'10:00'}]})).rejects.toThrow('actual appointment');
  await expect(saveSchoolTransition({context,actorUserId:99,input:{effectiveDate:'2028-11-10',revision:1,reviewed:true},dbPool:db})).rejects.toThrow('already linked');
 });
 it('retains the canonical school history when a legacy lifecycle repurposes a planning row',async()=>{
  await activate();await link();await db.query('UPDATE soft_schedule_slots SET client_id=2 WHERE id=10');
  const [[saved]]=await db.query('SELECT slot_id,client_id,planning_weekday FROM school_schedule_appointment_links WHERE appointment_id=100');
  expect(saved).toEqual({slot_id:null,client_id:1,planning_weekday:'Monday'});expect((await list()).appointments[0]).toMatchObject({id:100,clientId:1,slotId:null});
 });
 it('blocks activation and school import preflight when the DDL tables exist but the safety trigger failed',async()=>{
  expect(await requireSchoolTransitionSchema({db})).toBe(true);await db.query('DROP TRIGGER school_schedule_slot_identity_detach');
  try {
   await expect(activate()).rejects.toMatchObject({status:503});
   await expect(schoolAgendaLinkContext({db,agencyId:450,schoolId:451,providerId:7,clientId:1,slotId:10,date:'2028-11-06'})).rejects.toMatchObject({status:503});
   expect(await readSchoolTransition({...context,db})).toBeNull();
  }finally{await db.query(createSafetyTrigger);}
 });
 it('saves an unrelated weekday without requiring that day to contain the provider’s linked Monday slots',async()=>{
  await activate();await link();
  await db.query("INSERT INTO soft_schedule_slots(id,school_organization_id,weekday,provider_user_id,slot_index,client_id,created_by_user_id,updated_by_user_id) VALUES(12,451,'Tuesday',7,1,2,99,99)");
  await expect(assertLinkedSchoolSlotPlanningEdits({schoolId:451,providerId:7,weekday:'Tuesday',db,slots:[{id:12,client_id:2,start_time:null,end_time:null}]})).resolves.toBeUndefined();
  await expect(assertLinkedSchoolSlotPlanningEdits({schoolId:451,providerId:7,weekday:'Monday',db,slots:[{id:11,client_id:2}]})).rejects.toThrow('actual appointment');
 });
 it('serializes new links with a source slot identity change and rejects the stale source instead of mislinking clients',async()=>{
  await activate();const editing=await db.getConnection();await editing.beginTransaction();await editing.execute('SELECT id FROM soft_schedule_slots WHERE id=10 FOR UPDATE');
  let done=false;const linking=link().then(value=>{done=true;return{value};},error=>{done=true;return{error};});
  try {
   await new Promise(resolve=>setTimeout(resolve,40));expect(done).toBe(false);
   await editing.execute('UPDATE soft_schedule_slots SET client_id=2 WHERE id=10');await editing.commit();
   const result=await linking;expect(result.error).toMatchObject({status:409});
   expect((await db.query('SELECT * FROM school_schedule_appointment_links'))[0]).toHaveLength(0);
  }finally{await editing.rollback();editing.release();}
 });
 it('keeps 5 of 6 standing places used when a real session is canceled and projects only school pickup details',async()=>{
  await activate();
  await db.query("INSERT INTO clients(id,agency_id,organization_id,provider_id,full_name,initials) VALUES(4,450,451,7,'QA Student C','CC'),(5,450,451,7,'QA Student D','DD'),(6,450,451,7,'QA Student E','EE')");
  await db.query("INSERT INTO soft_schedule_slots(school_organization_id,weekday,provider_user_id,slot_index,client_id,created_by_user_id,updated_by_user_id) VALUES(451,'Monday',7,3,4,99,99),(451,'Monday',7,4,5,99,99),(451,'Monday',7,5,6,99,99),(451,'Monday',7,6,NULL,99,99)");
  expect((await readSchoolStandingCapacity({context,db})).find(day=>day.weekday==='Monday')).toEqual({weekday:'Monday',total:6,used:5,available:1});
  const unlinked=(await list()).appointments[0];expect(unlinked).toMatchObject({clientLabel:'QA Student A',slotId:null,durationMinutes:60});
  expect(unlinked).not.toHaveProperty('serviceCode');expect(unlinked).not.toHaveProperty('identifier_code');
  await link();await updateAppointment(100,{status:'canceled_by_provider'},{actorUserId:99});
  expect((await readSchoolStandingCapacity({context,db})).find(day=>day.weekday==='Monday')).toEqual({weekday:'Monday',total:6,used:5,available:1});
  expect((await list()).appointments[0]).toMatchObject({status:'canceled_by_provider',durationMinutes:60});
 });
 it('claims an untimed open place at booking while preserving canonical times and append-only attribution',async()=>{
  await activate();await db.query('UPDATE soft_schedule_slots SET client_id=NULL,start_time=NULL,end_time=NULL WHERE id=10');
  await link();const [[place]]=await db.query('SELECT client_id,start_time,end_time,updated_by_user_id FROM soft_schedule_slots WHERE id=10');
  expect(place).toEqual({client_id:1,start_time:null,end_time:null,updated_by_user_id:99});
  const [[audit]]=await db.query("SELECT changed_by_user_id FROM client_status_history WHERE field_changed='school_day_place'");expect(audit.changed_by_user_id).toBe(99);
  const [[assignment]]=await db.query('SELECT service_day FROM client_provider_assignments WHERE client_id=1');expect(assignment.service_day).toBe('Monday');
  const [[availability]]=await db.query("SELECT slots_available FROM provider_school_assignments WHERE provider_user_id=7 AND day_of_week='Monday'");expect(availability.slots_available).toBe(4);
  expect((await list()).appointments[0]).toMatchObject({slotId:10,startAt:'2028-11-06T16:00:00.000Z',durationMinutes:60});
 });

 it('books a service-assigned school client without any legacy grid row, then retains one day place on retry and cancellation',async()=>{
  await activate();
  await db.query('DELETE FROM soft_schedule_slots WHERE client_id=1');
  await db.query('DELETE FROM client_provider_assignments WHERE client_id=1');
  await db.query('UPDATE clients SET provider_id=NULL,organization_id=NULL WHERE id=1');
  await db.query("INSERT INTO user_agencies VALUES(7,450,1)");
  await db.query("INSERT INTO client_service_enrollments VALUES(1,1,450,7,1,'active')");
  const input={db,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2028-11-06',actorUserId:99,startTime:'12:36',endTime:'13:21'};
  expect(await schoolAgendaLinkContext(input)).toMatchObject({slotId:null,planningWeekday:'Monday',needsAssignment:true});
  expect((await db.query('SELECT * FROM soft_schedule_slots WHERE client_id=1'))[0]).toHaveLength(0);
  await db.query("UPDATE appointments SET start_at='2028-11-06 19:36:00',end_at='2028-11-06 20:21:00' WHERE id=100");
  const booking={agencyId:450,schoolId:451,appointmentId:100,actorUserId:99};
  const first=await linkSchoolAppointment(booking);
  expect(first.alreadyLinked).toBe(false);expect(first.slotId).toBeGreaterThan(0);
  expect(await linkSchoolAppointment(booking)).toMatchObject({alreadyLinked:true,slotId:first.slotId});
  const [[place]]=await db.query('SELECT start_time,end_time,client_id FROM soft_schedule_slots WHERE id=?',[first.slotId]);
  expect(place).toEqual({start_time:null,end_time:null,client_id:1});
  expect((await list()).appointments[0]).toMatchObject({startAt:'2028-11-06T19:36:00.000Z',durationMinutes:45});
  const [[assignment]]=await db.query('SELECT service_day,created_by_user_id FROM client_provider_assignments WHERE client_id=1');
  expect(assignment).toEqual({service_day:'Monday',created_by_user_id:99});
  await updateAppointment(100,{status:'canceled_by_provider'},{actorUserId:99});
  expect((await readSchoolStandingCapacity({context,db})).find(day=>day.weekday==='Monday')).toMatchObject({used:2,available:4});
  expect((await db.query('SELECT * FROM soft_schedule_slots WHERE client_id=1'))[0]).toHaveLength(1);
  expect((await db.query("SELECT * FROM client_status_history WHERE field_changed='school_day_place' AND client_id=1"))[0]).toHaveLength(1);
 });

 it('keeps school capacity visible without stealing an occupied place or changing its configured total',async()=>{
  await activate();await db.query('DELETE FROM soft_schedule_slots WHERE client_id=1');
  await db.query("UPDATE provider_school_assignments SET slots_total=1 WHERE day_of_week='Monday'");
  const input={db,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2028-11-06',actorUserId:99};
  expect(await schoolAgendaLinkContext(input)).toMatchObject({slotId:null,capacityWarning:expect.stringContaining('no recorded openings')});
  await linkSchoolAppointment({agencyId:450,schoolId:451,appointmentId:100,actorUserId:99});
  const [[other]]=await db.query('SELECT client_id FROM soft_schedule_slots WHERE id=11');expect(other.client_id).toBe(2);
  expect((await readSchoolStandingCapacity({context,db})).find(day=>day.weekday==='Monday')).toEqual({weekday:'Monday',total:1,used:2,available:0});
 });

 it('still rejects a missing provider assignment, school affiliation, or provider school weekday',async()=>{
  await activate();await db.query('DELETE FROM soft_schedule_slots WHERE client_id=1');
  const input={db,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2028-11-06',actorUserId:99};
  await db.query('DELETE FROM client_provider_assignments WHERE client_id=1');await db.query('UPDATE clients SET provider_id=NULL WHERE id=1');
  await expect(schoolAgendaLinkContext(input)).rejects.toThrow('assigned to this provider and school');
  await db.query('UPDATE clients SET provider_id=7,organization_id=NULL WHERE id=1');await db.query('DELETE FROM client_organization_assignments WHERE client_id=1');
  await expect(schoolAgendaLinkContext(input)).rejects.toThrow('assigned to this provider and school');
  await db.query('INSERT INTO client_organization_assignments VALUES(1,451,1)');
  await expect(schoolAgendaLinkContext({...input,date:'2028-11-08'})).rejects.toThrow('not assigned to this school on Wednesday');
 });

 it('reuses an existing Monday assignment and sets the missing transition date during confirmed import only',async()=>{
  await db.query('DELETE FROM client_organization_assignments WHERE client_id=1');
  const input={db,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2028-11-06',actorUserId:99,allowImportSetup:true};
  expect(await schoolAgendaLinkContext(input)).toMatchObject({needsTransitionSetup:true,needsProviderDaySetup:false,needsSchoolAffiliation:true});
  expect(await readSchoolTransition({...context,db})).toBeNull();
  const booking={agencyId:450,schoolId:451,appointmentId:100,actorUserId:99,allowImportSetup:true};
  await linkSchoolAppointment(booking);await linkSchoolAppointment(booking);
  expect(await readSchoolTransition({...context,db})).toMatchObject({effectiveDate:'2028-11-06',revision:1});
  expect((await db.query("SELECT * FROM provider_school_assignments WHERE day_of_week='Monday'"))[0]).toHaveLength(1);
  expect((await db.query("SELECT * FROM school_day_provider_assignments WHERE weekday='Monday'"))[0]).toHaveLength(1);
  expect((await db.query('SELECT * FROM client_organization_assignments WHERE client_id=1 AND organization_id=451'))[0]).toHaveLength(1);
  expect((await db.query("SELECT * FROM client_status_history WHERE field_changed='school_import_setup'"))[0]).toHaveLength(1);
 });

 it('adds a changed school weekday and missing client affiliation without removing the original day or advertising new openings',async()=>{
  await db.query("UPDATE client_provider_assignments SET service_day='Monday' WHERE client_id=1");
  await db.query('DELETE FROM client_organization_assignments WHERE client_id=1');await db.query('UPDATE clients SET organization_id=NULL WHERE id=1');
  await db.query("UPDATE appointments SET start_at='2028-11-08 19:36:00',end_at='2028-11-08 20:21:00' WHERE id=100");
  const input={db,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2028-11-08',actorUserId:99,allowImportSetup:true};
  expect(await schoolAgendaLinkContext(input)).toMatchObject({needsSchoolAffiliation:true,needsProviderDaySetup:true,planningWeekday:'Wednesday'});
  expect((await db.query("SELECT * FROM provider_school_assignments WHERE day_of_week='Wednesday'"))[0]).toHaveLength(0);
  await linkSchoolAppointment({agencyId:450,schoolId:451,appointmentId:100,actorUserId:99,allowImportSetup:true});
  expect((await db.query('SELECT service_day FROM client_provider_assignments WHERE client_id=1 ORDER BY service_day'))[0].map(row=>row.service_day)).toEqual(['Monday','Wednesday']);
  expect((await db.query("SELECT client_id,start_time FROM soft_schedule_slots WHERE id=10"))[0][0]).toEqual({client_id:1,start_time:'09:00:00'});
  expect((await readSchoolStandingCapacity({context,db})).find(day=>day.weekday==='Wednesday')).toMatchObject({used:1,total:0,available:0});
  expect((await list()).appointments[0]).toMatchObject({startAt:'2028-11-08T19:36:00.000Z',durationMinutes:45});
  expect((await db.query("SELECT changed_by_user_id FROM client_status_history WHERE field_changed='school_import_setup'"))[0][0].changed_by_user_id).toBe(99);
 });

 it('moves the cutover earlier for an imported earlier visit but never borrows another practice’s school',async()=>{
  await activate();await db.query("UPDATE school_schedule_transitions SET effective_date='2028-11-20'");
  await linkSchoolAppointment({agencyId:450,schoolId:451,appointmentId:100,actorUserId:99,allowImportSetup:true});
  expect(await readSchoolTransition({...context,db})).toMatchObject({effectiveDate:'2028-11-06',revision:2});
  await expect(schoolAgendaLinkContext({db,agencyId:450,schoolId:452,providerId:7,clientId:1,date:'2028-11-06',actorUserId:99,allowImportSetup:true})).rejects.toMatchObject({status:403});
 });

 it('allows own-caseload bulk booking to establish a missing connection without exact legacy times',async()=>{
  const input={db,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2028-11-06',actorUserId:7,allowImportSetup:true,requireExistingSchoolAffiliation:true,startTime:'08:05',endTime:'08:52'};
  expect(await schoolAgendaLinkContext(input)).toMatchObject({needsTransitionSetup:true});
  await linkSchoolAppointment({agencyId:450,schoolId:451,appointmentId:100,actorUserId:7,allowImportSetup:true,requireExistingSchoolAffiliation:true});
  expect(await readSchoolTransition({...context,db})).toMatchObject({effectiveDate:'2028-11-06'});
  expect((await db.query('SELECT * FROM school_schedule_appointment_links WHERE appointment_id=100'))[0]).toHaveLength(1);
 });
 it('never creates a new school affiliation through a provider bulk booking, even on a retry',async()=>{
  await db.query('DELETE FROM client_organization_assignments WHERE client_id=1');
  await db.query('UPDATE clients SET organization_id=NULL WHERE id=1');
  const input={db,agencyId:450,schoolId:451,providerId:7,clientId:1,date:'2028-11-06',actorUserId:7,allowImportSetup:true,requireExistingSchoolAffiliation:true};
  await expect(schoolAgendaLinkContext(input)).rejects.toMatchObject({status:409});
  await expect(linkSchoolAppointment({agencyId:450,schoolId:451,appointmentId:100,actorUserId:7,allowImportSetup:true,requireExistingSchoolAffiliation:true})).rejects.toMatchObject({status:409});
  expect((await db.query('SELECT * FROM school_schedule_transitions'))[0]).toHaveLength(0);
  expect((await db.query('SELECT * FROM client_organization_assignments WHERE client_id=1'))[0]).toHaveLength(0);
 });

});
