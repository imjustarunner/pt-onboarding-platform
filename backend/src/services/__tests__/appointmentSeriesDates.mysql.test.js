/** Uses only a task-owned socket and synthetic schema; never reads .env. */
import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
const state=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>state.db.execute(...args),getConnection:()=>state.db.getConnection()},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
vi.mock('../privateReplacementSlots.service.js',()=>({readPrivateReplacementSlots:vi.fn(async()=>[])}));
import {createAppointmentSeriesDates} from '../appointmentSeriesDates.service.js';
import {releaseAppointmentCalendar} from '../appointmentCalendarMaintenance.service.js';
import {assertAppointmentWindowAvailable} from '../appointmentConflict.service.js';
import {readProviderCalendarBusy} from '../providerCalendarBusy.service.js';
const socket=process.env.SERIES_DATES_MYSQL_SOCKET;
const schema=`codex_series_dates_${process.pid}_${Date.now()}`;
describe.skipIf(!socket)('series dates, metadata transaction and released calendar time in MySQL',()=>{
 let admin,service,access,removed,db;
 const user={id:7,role:'provider'};
 const window={agencyId:2,providerUserId:7,status:'scheduled',startAt:'2027-01-04 16:00:00',endAt:'2027-01-04 16:50:00',sourceTimezone:'America/Denver'};
 const migration=new URL('../../../../database/migrations/1897_appointment_series_end_dates.sql',import.meta.url);
 beforeAll(async()=>{
  if(!socket.startsWith('/private/tmp/pt-series-dates-mysql.'))throw Error('Use a task-owned disposable MySQL socket.');
  const options={socketPath:socket,user:'root',password:'',timezone:'+00:00',dateStrings:true};
  admin=await mysql.createConnection(options);await admin.query(`CREATE DATABASE ${schema}`);
  db=mysql.createPool({...options,database:schema,connectionLimit:4});state.db=db;
  const tables=[
   'CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,tenant_service_id INT,service_location_id INT,provider_schedule_event_id INT,office_event_id INT,office_location_id INT,source VARCHAR(80),status VARCHAR(32),start_at DATETIME,end_at DATETIME,source_timezone VARCHAR(64),modality VARCHAR(20),audio_only INT,video_room_mode VARCHAR(32),created_by_user_id INT,updated_at DATETIME)',
   'CREATE TABLE appointment_participants(appointment_id INT,client_id INT,role VARCHAR(20))',
   'CREATE TABLE provider_schedule_events(id INT PRIMARY KEY,agency_id INT,provider_id INT,client_id INT,recurrence_series_id VARCHAR(64),recurrence_frequency VARCHAR(32),status VARCHAR(20),google_event_id VARCHAR(128),recurrence_calendar_pending INT DEFAULT 0,start_at DATETIME,end_at DATETIME,kind VARCHAR(30),reason_code VARCHAR(30),all_day INT,start_date DATE,end_date DATE,event_timezone VARCHAR(64),updated_by_user_id INT)',
   'CREATE TABLE provider_schedule_event_attendees(event_id INT,user_id INT)',
   'CREATE TABLE office_events(id INT,client_id INT,booked_provider_id INT,assigned_provider_id INT,booking_plan_id INT,standing_assignment_id INT,session_context_json JSON,status VARCHAR(32),start_at DATETIME,end_at DATETIME,updated_at DATETIME)',
   'CREATE TABLE office_booking_requests(id INT PRIMARY KEY,requested_provider_id INT,client_id INT,recurrence VARCHAR(32))',
   'CREATE TABLE office_booking_plans(id INT,standing_assignment_id INT,booked_frequency VARCHAR(32),session_context_json JSON)',
   'CREATE TABLE tenant_services(id INT,agency_id INT,service_code VARCHAR(12))',
   'CREATE TABLE agency_service_locations(id INT,agency_id INT,school_organization_id INT)',
   'CREATE TABLE school_schedule_appointment_links(appointment_id INT,agency_id INT,client_id INT,slot_id INT)',
   'CREATE TABLE guardian_service_cancellations(id CHAR(36) PRIMARY KEY,agency_id INT,status VARCHAR(20),completed_count INT,error_message VARCHAR(100))',
   'CREATE TABLE users(id INT,first_name VARCHAR(50),last_name VARCHAR(50))',
   'CREATE TABLE supervision_sessions(id INT,status VARCHAR(20),session_type VARCHAR(20),supervisor_user_id INT,co_facilitator_user_id INT,supervisee_user_id INT,start_at DATETIME,end_at DATETIME)',
   'CREATE TABLE supervision_session_attendees(session_id INT,user_id INT,is_required INT,status VARCHAR(20))',
   'CREATE TABLE appointment_reminders(appointment_id INT,status VARCHAR(20))'
  ];for(const sql of tables)await db.execute(sql);
  await db.query(await readFile(migration,'utf8'));await db.query(await readFile(migration,'utf8'));
 });
 afterAll(async()=>{if(db)await db.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${schema}`);await admin.end();}});
 beforeEach(async()=>{
  for(const table of ['appointments','appointment_participants','provider_schedule_events','appointment_reminders','guardian_service_cancellations','appointment_series_end_dates','tenant_services','agency_service_locations'])await db.execute(`DELETE FROM ${table}`);
  await db.execute("INSERT INTO tenant_services VALUES(3,2,'90834')");await db.execute('INSERT INTO agency_service_locations VALUES(5,2,NULL)');
  for(const [i,date] of ['2026-12-07','2026-12-21','2027-01-04'].entries()){
   await db.execute(`INSERT INTO appointments(id,agency_id,provider_user_id,tenant_service_id,service_location_id,provider_schedule_event_id,source,status,start_at,end_at,source_timezone,modality,audio_only,video_room_mode,created_by_user_id)
    VALUES(?,2,7,3,5,?,?,'scheduled',?,?,'America/Denver','TELEHEALTH',0,'google_meet',7)`,[i+1,101+i,`aw_agenda:${i}`,`${date} 16:00:00`,`${date} 16:50:00`]);
   await db.execute("INSERT INTO appointment_participants VALUES(?,31,'client')",[i+1]);
   await db.execute("INSERT INTO provider_schedule_events(id,agency_id,provider_id,client_id,recurrence_series_id,recurrence_frequency,status,start_at,end_at,kind,all_day,event_timezone) VALUES(?,2,7,31,'series','BIWEEKLY','ACTIVE',?,?,'PERSONAL_EVENT',0,'America/Denver')",[i+101,`${date} 16:00:00`,`${date} 16:50:00`]);
   await db.execute("INSERT INTO appointment_reminders VALUES(?,'pending')",[i+1]);
  }
  access=async(actor,id)=>{
   if(actor.id!==7)throw Object.assign(Error('Access denied'),{status:403});
   const [[a]]=await db.execute('SELECT * FROM appointments WHERE id=? AND agency_id=2 AND provider_user_id=7',[id]);
   if(!a)throw Object.assign(Error('Not found'),{status:404});
   return {id:a.id,agencyId:a.agency_id,providerUserId:a.provider_user_id,startAt:a.start_at,endAt:a.end_at,status:a.status,sourceTimezone:a.source_timezone,providerScheduleEventId:a.provider_schedule_event_id};
  };
  const cancellations={preview:async(_user,id)=>{
   const [[a]]=await db.execute('SELECT start_at FROM appointments WHERE id=?',[id]);
   const [rows]=await db.execute("SELECT id FROM appointments WHERE start_at>=? AND status='scheduled' ORDER BY start_at",[a.start_at]);removed=rows.map(row=>row.id);
   return {seriesChange:{count:rows.length,reviewToken:'reviewed-cancel',appointments:rows.map(row=>({...row,narrative:'Reviewed change.'}))}};
  },submit:async(_user,id,input,{onQueued})=>{
   const connection=await db.getConnection();try{await connection.beginTransaction();
    await connection.execute("INSERT INTO guardian_service_cancellations VALUES(?,2,'queued',0,NULL)",[input.cancellationRequestId]);
    await onQueued(connection);await connection.commit();return {id:input.cancellationRequestId,status:'queued',appointmentId:id};
   }catch(error){await connection.rollback();throw error;}finally{connection.release();}
  }};
  service=createAppointmentSeriesDates({db,access,participants:async id=>(await db.execute('SELECT client_id AS clientId FROM appointment_participants WHERE appointment_id=?',[id]))[0],cancellations,now:()=>new Date('2026-11-29T17:00:00Z'),sign:JSON.stringify,verify:JSON.parse});
 });
 const shorten=async()=>{const preview=await service.preview(user,3,{untilDate:'2026-12-31'});return service.commit(user,3,{reviewToken:preview.reviewToken,confirm:true,signatureConfirmed:true});};
 it('round-trips the chosen boundary and preserves unrelated agency settings',async()=>{
  await db.execute("INSERT INTO appointment_series_end_dates(agency_id,provider_user_id,series_key,until_date,updated_by_user_id) VALUES(9,7,'series','2028-01-01',77)");
  await shorten();expect(await service.get(user,1)).toMatchObject({untilDate:'2026-12-31',operation:{status:'queued'}});
  const [[foreign]]=await db.execute('SELECT until_date,updated_by_user_id FROM appointment_series_end_dates WHERE agency_id=9');expect(foreign).toMatchObject({until_date:'2028-01-01',updated_by_user_id:77});
 });
 it('releases actual appointment and calendar conflicts, then permits a different client in that time',async()=>{
  await expect(assertAppointmentWindowAvailable(db,window)).rejects.toMatchObject({code:'PROVIDER_TIME_CONFLICT'});
  await db.execute("UPDATE provider_schedule_events SET google_event_id=CONCAT('synthetic-',id)");
  const result=await shorten();expect(removed).toEqual([3]);
  // The production queue delegates each date to the existing signed cancellation
  // workflow. Exercise its real calendar-release primitive and occupancy queries.
  for(const id of removed){const appointment=await access(user,id);await db.execute("UPDATE appointments SET status='canceled_by_provider' WHERE id=?",[id]);await releaseAppointmentCalendar(appointment,user.id);await db.execute("UPDATE appointment_reminders SET status='canceled' WHERE appointment_id=?",[id]);}
  await db.execute("UPDATE guardian_service_cancellations SET status='completed',completed_count=1 WHERE id=?",[result.operation.id]);
  expect((await db.execute('SELECT id FROM provider_schedule_events WHERE recurrence_calendar_pending=1'))[0]).toEqual([{id:103}]);
  expect(await readProviderCalendarBusy(db,{providerId:7,startAt:window.startAt,endAt:window.endAt})).toEqual([]);
  await expect(assertAppointmentWindowAvailable(db,window)).resolves.toBeUndefined();
  await db.execute("INSERT INTO appointments(id,agency_id,provider_user_id,status,start_at,end_at) VALUES(99,2,7,'scheduled',?,?)",[window.startAt,window.endAt]);
  await db.execute("INSERT INTO appointment_participants VALUES(99,55,'client')");
  expect(await service.get(user,1)).toMatchObject({lastBookedDate:'2026-12-21',futureCount:2,operation:{status:'completed'}});
  await expect(assertAppointmentWindowAvailable(db,window)).rejects.toMatchObject({code:'PROVIDER_TIME_CONFLICT'});
 });
 it('rolls back queue creation if the boundary revision changed before its atomic write',async()=>{
  const preview=await service.preview(user,3,{untilDate:'2026-12-31'});
  // A real revision conflict is enforced by the metadata row's transaction lock.
  await db.execute("INSERT INTO appointment_series_end_dates(agency_id,provider_user_id,series_key,until_date,updated_by_user_id) VALUES(2,7,'series','2027-01-01',7)");
  await expect(service.commit(user,3,{reviewToken:preview.reviewToken,confirm:true,signatureConfirmed:true})).rejects.toThrow('series changed');
  const [[count]]=await db.execute('SELECT COUNT(*) AS count FROM guardian_service_cancellations');expect(count.count).toBe(0);
 });
});
