import {afterAll,beforeAll,beforeEach,describe,it,expect,vi} from 'vitest';import mysql from 'mysql2/promise';import {readFile} from 'node:fs/promises';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../../models/User.model.js',()=>({default:{}}));
import {createAppointmentBookingJobs} from '../appointmentBookingJobs.service.js';
import {createAppointmentVirtualRooms,virtualRoomScope} from '../appointmentVirtualRoom.service.js';
const socket=process.env.SERIES_ROOMS_MYSQL_SOCKET;const schema=`codex_virtual_rooms_${process.pid}_${Date.now()}`;
describe.skipIf(!socket)('real MySQL room history and concurrency',()=>{
 let admin,db,rooms;const now=new Date('2026-11-30T10:00:00Z');
 const a={id:1,agencyId:2,providerUserId:7,providerScheduleEventId:101,videoRoomMode:'google_meet',status:'scheduled',startAt:'2026-12-01 16:00:00'};
 beforeAll(async()=>{
  if(!socket.startsWith('/private/tmp/pt-series-rooms-mysql.'))throw Error('Use a task-owned disposable test socket.');
  const options={socketPath:socket,user:'root',password:'',timezone:'+00:00',dateStrings:true};admin=await mysql.createConnection(options);await admin.query(`CREATE DATABASE ${schema}`);db=mysql.createPool({...options,database:schema,connectionLimit:4});
  for(const sql of [
   'CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,provider_schedule_event_id INT,office_event_id INT)',
   'CREATE TABLE appointment_participants(appointment_id INT,client_id INT)',
   'CREATE TABLE provider_schedule_events(id INT PRIMARY KEY,agency_id INT,provider_id INT,client_id INT,recurrence_series_id VARCHAR(128),recurrence_frequency VARCHAR(32))',
   'CREATE TABLE office_events(id INT PRIMARY KEY,booked_provider_id INT,assigned_provider_id INT,client_id INT,booking_plan_id INT,standing_assignment_id INT,session_context_json JSON)',
   'CREATE TABLE office_booking_requests(id INT PRIMARY KEY,requested_provider_id INT,client_id INT,recurrence VARCHAR(32))',
   'CREATE TABLE office_booking_plans(id INT PRIMARY KEY,standing_assignment_id INT,booked_frequency VARCHAR(32),session_context_json JSON)'
  ])await db.execute(sql);
  const migration=await readFile(new URL('../../../../database/migrations/1898_appointment_virtual_rooms.sql',import.meta.url),'utf8');await db.query(migration);await db.query(migration);
  const verifiedMigration=await readFile(new URL('../../../../database/migrations/1906_verified_guest_meeting_rooms.sql',import.meta.url),'utf8');await db.query(verifiedMigration);
  const jobsMigration=await readFile(new URL('../../../../database/migrations/1899_appointment_booking_jobs.sql',import.meta.url),'utf8');await db.query(jobsMigration);await db.query(jobsMigration);
  rooms=createAppointmentVirtualRooms({db,now:()=>now});
 });
 afterAll(async()=>{if(db)await db.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${schema}`);await admin.end();}});
 beforeEach(async()=>{
  for(const t of ['appointment_booking_jobs','appointment_virtual_rooms','appointments','appointment_participants','provider_schedule_events'])await db.execute(`DELETE FROM ${t}`);
  await db.execute('INSERT INTO appointments VALUES (1,2,7,101,NULL),(2,2,7,102,NULL),(3,2,7,103,NULL)');await db.execute('INSERT INTO appointment_participants VALUES (1,11),(2,11),(3,12)');await db.execute("INSERT INTO provider_schedule_events VALUES (101,2,7,11,'shared-series','WEEKLY'),(102,2,7,11,'shared-series','WEEKLY'),(103,2,7,12,'shared-series','WEEKLY')");
 });
 it('serializes simultaneous bookings into one room without mixing another client',async()=>{
  const conn1=await db.getConnection(),conn2=await db.getConnection();const create=vi.fn(async()=>{await new Promise(r=>setTimeout(r,25));return {type:'google_meet',url:'https://meet.google.com/abc-defg-hij',spaceName:'spaces/synthetic',organizer:'automation@example.com'};});
  try{const result=await Promise.all([rooms.prepare(a,conn1,create),rooms.prepare({...a,id:2,providerScheduleEventId:102},conn2,create)]);expect(create).toHaveBeenCalledOnce();expect(result[0].url).toBe(result[1].url);}finally{conn1.release();conn2.release();}
  expect(await rooms.read({...a,id:3,providerScheduleEventId:103})).toBeNull();
  const [[saved]]=await db.execute('SELECT COUNT(*) AS n FROM appointment_virtual_rooms');expect(Number(saved.n)).toBe(1);
 });
 it('retains previous destinations and rejects stale replacement revisions under a real lock',async()=>{
  const conn=await db.getConnection();try{await rooms.prepare(a,conn,async()=>({type:'google_meet',url:'https://meet.google.com/abc-defg-hij'}));}finally{conn.release();}
  const later=createAppointmentVirtualRooms({db,now:()=>new Date('2026-12-02T10:00:00Z')});const upcoming={...a,id:2,providerScheduleEventId:102,startAt:'2026-12-08 16:00:00'};
  await later.replace(upcoming,'https://doxy.me/provider',7,1);expect(await later.read(a)).toMatchObject({type:'google_meet',revision:1});expect(await later.read(upcoming)).toMatchObject({type:'doxy',revision:2});await expect(later.replace(upcoming,'https://doxy.me/changed',7,1)).rejects.toHaveProperty('status',409);
 });
 it('keeps duplicate background submissions in one durable job and persists committed progress',async()=>{
  const user={id:7,role:'provider',is_active:1};const request={agencyId:2,providerUserId:7,clientRequestId:'00000000-0000-4000-8000-000000000001',backgroundBooking:true,startAt:'2026-12-01T08:00:00',endAt:'2026-12-01T09:00:00',timeZone:'America/Denver'};
  const book=vi.fn(async(req,res)=>{const saved={id:999,agencyId:2,providerUserId:7,startAt:'2026-12-01 15:00:00',endAt:'2026-12-01 16:00:00'};await req.onAppointmentBooked(saved);res.status(201).json({appointment:saved,appointments:[saved]});});
  const jobs=createAppointmentBookingJobs({db,users:{findById:async()=>user,getAgencies:async()=>[{id:2}]},book,encrypt:JSON.stringify,decrypt:JSON.parse});
  const accepted=await Promise.all([jobs.queue(user,request,1),jobs.queue(user,request,1)]);expect(accepted[0].job.id).toBe(accepted[1].job.id);
  await jobs.processPending();const job=await jobs.list(user,accepted[0].job.id);expect(job).toMatchObject({status:'completed',completed:1,total:1});expect(job.result.appointments[0].startAt).toBe('2026-12-01 15:00:00');expect(book).toHaveBeenCalledOnce();
 });
 it('does not infer a single-client scope for a group appointment',async()=>{await db.execute('INSERT INTO appointment_participants VALUES (1,12)');expect(await virtualRoomScope(a,db)).toMatchObject({group:true,clientId:0,recurring:false,seriesKey:'appointment:1'});});
});
