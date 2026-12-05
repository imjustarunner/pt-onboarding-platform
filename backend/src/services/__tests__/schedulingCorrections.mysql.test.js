// Local disposable schema only; never reads project .env or a Cloud SQL proxy.
import {beforeAll,afterAll,expect,it,vi,describe} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../../models/User.model.js',()=>({default:{}}));
vi.mock('../familyBillingEncryption.service.js',()=>({encryptFamilyBilling:vi.fn(),decryptFamilyBilling:vi.fn()}));
import {getAppointmentRecurrence} from '../appointmentRecurrence.service.js';
import {createAppointmentBookingJobs} from '../appointmentBookingJobs.service.js';
let admin,db;
const schema=`codex_schedule_corrections_${process.pid}_${Date.now()}`;
describe.skipIf(process.env.CI!=='true'||!process.env.SCHEDULING_TEST_MYSQL_PORT)('scheduling corrections in disposable MySQL',()=>{
 beforeAll(async()=>{
  const port=Number(process.env.SCHEDULING_TEST_MYSQL_PORT);if(port===3307)throw Error('Never use the production proxy.');
  const config={host:'127.0.0.1',port,user:'root',password:'',timezone:'+00:00'};
  admin=await mysql.createConnection(config);await admin.query(`CREATE DATABASE ${schema}`);
  db=mysql.createPool({...config,database:schema,connectionLimit:5});
  await db.query(await readFile(new URL('../../../../database/migrations/1899_appointment_booking_jobs.sql',import.meta.url),'utf8'));
 });
 afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE ${schema}`);await admin.end();}});
 it('persists a review pause and resumes exactly once with the server-owned booking payload',async()=>{
  const user={id:7,role:'provider',is_active:1},users={findById:async()=>user,getAgencies:async()=>[{id:2}]};
  let checked=false;const book=vi.fn(async(req,res)=>{
   if(!checked)return res.status(409).json({error:{code:'REVIEW_BOOKING_CONFLICTS',review:'server-token',message:'Busy dates',canBookAvailable:true,canOverlap:false}});
   expect(req.body).toMatchObject({bookingConflictChoice:'available',bookingConflictReview:'server-token'});
   await req.onAppointmentBooked({id:80,agencyId:2,providerUserId:7});res.status(201).json({appointment:{id:80}});
  });
  const jobs=createAppointmentBookingJobs({db,users,book,encrypt:JSON.stringify,decrypt:JSON.parse});
  const body={agencyId:2,providerUserId:7,backgroundBooking:true,clientRequestId:'00000000-0000-4000-8000-000000000001'};
  const {job}=await jobs.queue(user,body,3);await jobs.processPending();
  const paused=await jobs.list(user,job.id);expect(paused.status).toBe('needs_review');await jobs.processPending();expect(book).toHaveBeenCalledOnce();
  checked=true;const actions=await Promise.allSettled([1,2].map(()=>jobs.review(user,job.id,{token:paused.result.review.token,choice:'available'})));
  expect(actions.filter(a=>a.status==='fulfilled')).toHaveLength(1);expect(actions.filter(a=>a.status==='rejected')).toHaveLength(1);
  await jobs.processPending();expect((await jobs.list(user,job.id)).status).toBe('completed');expect(book).toHaveBeenCalledTimes(2);
  expect((await jobs.existing(user,body)).job.status).toBe('completed');
 });
 it('makes only the legacy H0004 scheduling default an hour and is safe to rerun',async()=>{
  await db.query('CREATE TABLE tenant_services(id INT PRIMARY KEY,service_code VARCHAR(40),business_type VARCHAR(40),default_duration_minutes INT)');
  await db.query("INSERT INTO tenant_services VALUES(1,'H0004','mental_health',15),(2,'H0004','mental_health',45),(3,'H0004','tutoring',15),(4,'90834','mental_health',45)");
  const migration=await readFile(new URL('../../../../database/migrations/1935_h0004_booking_duration.sql',import.meta.url),'utf8');
  await db.query(migration);await db.query(migration);const [rows]=await db.query('SELECT default_duration_minutes AS minutes FROM tenant_services ORDER BY id');expect(rows.map(row=>row.minutes)).toEqual([60,45,15,45]);
 });
 it('reads legacy precise-office cadence from its actual saved request and client series',async()=>{
  const tables=[
   'CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,office_event_id INT,provider_schedule_event_id INT)',
   'CREATE TABLE appointment_participants(appointment_id INT,client_id INT)',
   'CREATE TABLE provider_schedule_events(id INT,agency_id INT,provider_id INT,client_id INT,recurrence_series_id VARCHAR(80),recurrence_frequency VARCHAR(30))',
   'CREATE TABLE office_events(id INT PRIMARY KEY,booking_plan_id INT,standing_assignment_id INT,booked_provider_id INT,assigned_provider_id INT,client_id INT,session_context_json JSON)',
   'CREATE TABLE office_booking_plans(id INT,standing_assignment_id INT,booked_frequency VARCHAR(30),session_context_json JSON)',
   'CREATE TABLE office_booking_requests(id INT PRIMARY KEY,requested_provider_id INT,client_id INT,recurrence VARCHAR(30))'
  ];for(const sql of tables)await db.query(sql);
  await db.query('INSERT INTO appointments VALUES(81,2,7,8,NULL),(82,99,7,9,NULL)');
  await db.query('INSERT INTO appointment_participants VALUES(81,31),(82,31)');
  await db.execute('INSERT INTO office_events VALUES(8,NULL,NULL,7,7,31,?),(9,NULL,NULL,7,7,31,?)',[
   JSON.stringify({preciseOfficeRequestId:91,officeSessionSeriesId:'saved-series'}),JSON.stringify({preciseOfficeRequestId:91})]);
  await db.query("INSERT INTO office_booking_requests VALUES(91,7,31,'WEEKLY')");
  expect(await getAppointmentRecurrence({id:81,agencyId:2,officeEventId:8},db)).toEqual({recurrenceSeriesId:'saved-series',recurrenceFrequency:'WEEKLY'});
  await db.query('UPDATE office_booking_requests SET client_id=32 WHERE id=91');
  expect((await getAppointmentRecurrence({id:81,agencyId:2,officeEventId:8},db)).recurrenceFrequency).toBeNull();
 });
 it('reads office job receipts only within the booked provider and organization',async()=>{
  const user={id:7,role:'provider',is_active:1},users={findById:async()=>user,getAgencies:async()=>[{id:2}]};
  const officeBook=async(req,res)=>res.status(201).json({request:{id:91}});
  const readAppointment=vi.fn(async id=>({id,agencyId:2,providerUserId:7}));
  const jobs=createAppointmentBookingJobs({db,users,officeBook,readAppointment,encrypt:JSON.stringify,decrypt:JSON.parse});
  const {job}=await jobs.queue(user,{agencyId:2,providerUserId:7,backgroundBooking:true,clientRequestId:'00000000-0000-4000-8000-000000000002'},1,{operation:'office_request'});
  await jobs.processPending();expect(readAppointment).toHaveBeenCalledExactlyOnceWith(81);
  expect((await jobs.list(user,job.id)).result.appointments).toMatchObject([{id:81}]);
 });

});
