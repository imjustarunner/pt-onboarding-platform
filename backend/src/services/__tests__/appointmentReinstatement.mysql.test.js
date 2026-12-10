import { readFile } from 'node:fs/promises';
import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import mysql from 'mysql2/promise';
vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: () => {} }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: {} }));
import { createAppointmentReinstatement } from '../appointmentReinstatement.service.js';
import { applyReinstatementClinical, reviewReinstatementClinical } from '../appointmentReinstatementClinical.service.js';
import { restoreReinstatementOffice } from '../appointmentReinstatementOffice.service.js';
import { APPOINTMENT_CHANGE_CLAIM_BLOCK } from '../appointmentChangeNote.service.js';
import { assertClientServiceSchedulingActive } from '../clientServiceSchedulingGuard.service.js';
import { buildScheduleNoticeMessage } from '../scheduleNoticeMessage.service.js';

const socket = process.env.REINSTATEMENT_MYSQL_SOCKET;
const schema = `reinstatement_${process.pid}_${Date.now()}`;
const actor = { id: 4, role: 'provider' };
const seriesId = 'a1234567-89ab-4123-8123-123456789012';
const first = '2027-01-04 18:00:00';
const second = '2027-01-11 18:00:00';
const decision = '2026-12-10 18:00:00';
const nextHour = start => start.replace('18:00:00', '19:00:00');
const canceled = 'canceled_by_provider';
const identity = { agencyId: 2, providerUserId: 4, clientId: 8 };

describe.skipIf(!socket)('reinstatement against isolated MySQL', () => {
  let admin, db, clinical, service, hooks;
  const query = async (sql, params) => (await db.execute(sql,params))[0];
  const chart = async (sql, params) => (await clinical.execute(sql,params))[0];

  beforeAll(async () => {
    admin = await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true});
    await admin.query(`CREATE DATABASE \`${schema}\`; CREATE DATABASE \`${schema}_clinical\``);
    db = mysql.createPool({socketPath:socket,user:'root',database:schema,dateStrings:true,timezone:'Z',multipleStatements:true});
    clinical = mysql.createPool({socketPath:socket,user:'root',database:schema+'_clinical',dateStrings:true,multipleStatements:true});
    const migration = await readFile(new URL('../../../../database/migrations/1961_appointment_reinstatements.sql',import.meta.url),'utf8');
    await db.query(migration);
    await db.query(`
      CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,status VARCHAR(64),
        start_at DATETIME,end_at DATETIME,canceled_at DATETIME,canceled_by_user_id INT,cancellation_reason VARCHAR(100),
        cancellation_fee_cents INT,cancellation_recommendation_json JSON,updated_by_user_id INT,provider_schedule_event_id INT,
        office_event_id INT,office_location_id INT,room_id INT,clinical_session_id INT,package_entitlement_id INT);
      CREATE TABLE users(id INT PRIMARY KEY,is_active INT,is_archived INT,first_name VARCHAR(60),last_name VARCHAR(60));
      INSERT INTO users VALUES(4,1,0,'Synthetic','Provider');
      CREATE TABLE appointment_participants(appointment_id INT,client_id INT);
      CREATE TABLE appointment_change_workflows(appointment_id INT PRIMARY KEY,agency_id INT,status VARCHAR(20),facts_json JSON,
        preview_json JSON,result_json JSON,signed_at DATETIME,signed_by_user_id INT,narrative TEXT);
      CREATE TABLE appointment_schedule_notices(id INT PRIMARY KEY,appointment_id INT,agency_id INT,event_type VARCHAR(24),status VARCHAR(24),batch_id INT,created_at DATETIME);
      CREATE TABLE appointment_schedule_notice_deliveries(id INT PRIMARY KEY,batch_id INT,status VARCHAR(24));
      CREATE TABLE appointment_cancellation_deliveries(id INT PRIMARY KEY,appointment_id INT,agency_id INT,delivery_status VARCHAR(24),error_message VARCHAR(100),created_at DATETIME);
      CREATE TABLE appointment_communications(id INT AUTO_INCREMENT PRIMARY KEY,appointment_id INT,agency_id INT,direction VARCHAR(25),channel VARCHAR(25),
        kind VARCHAR(32),body_preview TEXT,metadata_json TEXT,created_by_user_id INT);
      CREATE TABLE appointment_replacement_offers(id INT PRIMARY KEY,appointment_id INT,agency_id INT,status VARCHAR(24));
      CREATE TABLE appointment_change_waivers(appointment_id INT PRIMARY KEY,agency_id INT);
      CREATE TABLE appointment_billing(id INT PRIMARY KEY,appointment_id INT,payment_status VARCHAR(24),package_entitlement_id INT);
      CREATE TABLE client_medicaid_attendance_strikes(id INT PRIMARY KEY,appointment_id INT,agency_id INT);
      CREATE TABLE school_session_attendance_events(id INT PRIMARY KEY,appointment_id INT,agency_id INT);
      CREATE TABLE school_session_provider_notices(id INT PRIMARY KEY,appointment_id INT,agency_id INT,event_key VARCHAR(30),status VARCHAR(25));
      CREATE TABLE family_copay_attendance(agency_id INT,clinical_session_id INT,attendance VARCHAR(20),decision_source VARCHAR(40),
        receivable_id INT,collection_status VARCHAR(18),clinical_note_id INT,decided_by_user_id INT,PRIMARY KEY(agency_id,clinical_session_id));
      CREATE TABLE family_copay_attendance_events(agency_id INT,clinical_session_id INT,actor_user_id INT,attendance VARCHAR(20),decision_source VARCHAR(40));
      CREATE TABLE provider_schedule_events(id INT PRIMARY KEY,agency_id INT,provider_id INT,status VARCHAR(25),start_at DATETIME,end_at DATETIME,
        recurrence_series_id VARCHAR(90),recurrence_stopped INT DEFAULT 0,recurrence_horizon_held INT DEFAULT 0,recurrence_calendar_pending INT DEFAULT 0,
        recurrence_calendar_generation INT DEFAULT 0,recurrence_frequency VARCHAR(20),recurrence_policy VARCHAR(20),recurrence_index INT,updated_by_user_id INT,
        google_event_id VARCHAR(60),updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);
      CREATE TABLE guardian_service_cancellations(id CHAR(36) PRIMARY KEY,appointment_id INT,agency_id INT,provider_user_id INT,client_id INT,
        scope VARCHAR(25),status VARCHAR(20),service_kind VARCHAR(24),series_kind VARCHAR(24),series_key VARCHAR(190),review_json JSON,confirmed_at DATETIME);
      CREATE TABLE appointment_series_end_dates(agency_id INT,provider_user_id INT,cancellation_operation_id CHAR(36));
      CREATE TABLE client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,provider_user_id INT,service_kind VARCHAR(24),is_active INT);
      CREATE TABLE office_locations(id INT PRIMARY KEY,timezone VARCHAR(60),is_active INT);
      INSERT INTO office_locations VALUES(3,'America/Denver',1);
      CREATE TABLE office_rooms(id INT PRIMARY KEY,location_id INT,name VARCHAR(60),is_active INT);
      INSERT INTO office_rooms VALUES(6,3,'Office 6',1);
      CREATE TABLE office_events(id INT PRIMARY KEY,room_id INT,office_location_id INT,assigned_provider_id INT,booked_provider_id INT,
        client_id INT,clinical_session_id INT,note_context_id INT,billing_context_id INT,standing_assignment_id INT,booking_plan_id INT,
        start_at DATETIME,end_at DATETIME,status VARCHAR(20),slot_state VARCHAR(30),session_context_json JSON,
        status_outcome VARCHAR(20),cancellation_reason VARCHAR(100),updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        active_room INT GENERATED ALWAYS AS (IF(status<>'CANCELLED',room_id,NULL)) STORED,
        active_start DATETIME GENERATED ALWAYS AS (IF(status<>'CANCELLED',start_at,NULL)) STORED,
        active_end DATETIME GENERATED ALWAYS AS (IF(status<>'CANCELLED',end_at,NULL)) STORED,
        UNIQUE KEY uq_active_room_slot(active_room,active_start,active_end));
      CREATE TABLE office_booking_plans(id INT PRIMARY KEY,session_context_json JSON,skipped_dates_json JSON);
      CREATE TABLE office_standing_assignments(id INT PRIMARY KEY,provider_id INT,room_id INT,is_active INT,availability_mode VARCHAR(20),temporary_until_date DATE);
    `);
    await clinical.query(`
      CREATE TABLE clinical_sessions(id INT PRIMARY KEY,agency_id INT,client_id INT,provider_user_id INT,appointment_id INT,office_event_id INT,
        encounter_status VARCHAR(30),claim_blocked_reason VARCHAR(255),scheduled_start_at DATETIME,scheduled_end_at DATETIME,updated_at DATETIME);
      CREATE TABLE clinical_notes(id INT PRIMARY KEY,agency_id INT,clinical_session_id INT,note_type VARCHAR(30),is_deleted INT,note_payload TEXT,provider_signed_at DATETIME);
      CREATE TABLE clinical_claims(id INT PRIMARY KEY,agency_id INT,clinical_session_id INT);
    `);
  }, 30000);

  afterAll(async () => {
    await db?.end();
    await clinical?.end();
    if (admin) {
      await admin.query(`DROP DATABASE IF EXISTS \`${schema}\`; DROP DATABASE IF EXISTS \`${schema}_clinical\``);
      await admin.end();
    }
  });

  beforeEach(async () => {
    const keep = new Set(['users','office_rooms','office_locations']);
    const [tables] = await db.query('SHOW TABLES');
    for (const row of tables) {
      const name = Object.values(row)[0];
      if (!keep.has(name)) await db.query(`DELETE FROM \`${name}\``);
    }
    await clinical.query('DELETE FROM clinical_notes; DELETE FROM clinical_claims; DELETE FROM clinical_sessions');
    hooks = { reminders:vi.fn(), correction:vi.fn(), providerConflict:vi.fn(),
      recoverCalendar:vi.fn(),restoreOffice:vi.fn(restoreReinstatementOffice) };
    const find = async id => {
      const [r] = await query('SELECT * FROM appointments WHERE id=?',[id]);
      if (!r) return null;
      return { id:r.id,agencyId:r.agency_id,providerUserId:r.provider_user_id,status:r.status,startAt:r.start_at,endAt:r.end_at,
        canceledAt:r.canceled_at,canceledByUserId:r.canceled_by_user_id,cancellationReason:r.cancellation_reason,
        cancellationFeeCents:r.cancellation_fee_cents,cancellationRecommendationJson:r.cancellation_recommendation_json,
        sourceTimezone:'America/Denver',providerScheduleEventId:r.provider_schedule_event_id,
        clinicalSessionId:r.clinical_session_id,officeEventId:r.office_event_id,officeLocationId:r.office_location_id,
        roomId:r.room_id,packageEntitlementId:r.package_entitlement_id,modality:r.room_id?'IN_PERSON':'VIRTUAL',businessType:'mental_health' };
    };
    service = createAppointmentReinstatement({ db, find, authorize: async (user,id) => {
      const a = await find(id);
      if (user.id !== 4 || !a || a.agencyId !== 2) throw Object.assign(new Error('Agency access required'),{status:403});
      return a;
    }, participants: async (id, conn) => (await conn.execute('SELECT client_id AS clientId FROM appointment_participants WHERE appointment_id=?',[id]))[0],
    archive:vi.fn(),clientsActive:vi.fn(),activeService:assertClientServiceSchedulingActive,
    clientLock:(_,run)=>run(),seriesLock:run=>run(), now:()=>new Date(decision.replace(' ','T')+'Z'),
    encrypt: value=>'sealed:'+value,decrypt: value=>value.slice(7),
    clinical:(a,ids,workflow)=>reviewReinstatementClinical(a,ids,workflow,clinical,async()=>null),
    restoreClinical:(a,sessions,old)=>applyReinstatementClinical(a,sessions,old,clinical), ...hooks });
  });

  async function fixture(id, startAt, {series = false, fee = 0, room = false, clinicalId = 100+id, status = canceled} = {}) {
    const calendarId = room ? null : 20+id, officeId = room ? 40+id : null;
    await query(`INSERT INTO appointments VALUES(?,2,4,?,?,?,?,4,'Synthetic cancellation',?,NULL,4,?,?,?,?,?,NULL)`,
      [id,status,startAt,nextHour(startAt),decision,fee,calendarId,officeId,room?3:null,room?6:null,clinicalId||null]);
    await query('INSERT INTO appointment_participants VALUES(?,8)',[id]);
    if (calendarId) await query(
      `INSERT INTO provider_schedule_events(id,agency_id,provider_id,status,start_at,end_at,recurrence_series_id,recurrence_stopped,recurrence_frequency)
       VALUES (?,2,4,'CANCELLED',?,?,?,?,?)`,[calendarId,startAt,nextHour(startAt),series?'staff-series':null,series?1:0,series?'WEEKLY':null]);
    const result = room ? {officeReservation:{choice:'keep',originalOfficeEventId:officeId,officeEventId:70+id}} : {};
    await query(`INSERT INTO appointment_change_workflows VALUES(?,2,'completed',?,?,?, ?,4,'Signed original')`,
      [id, JSON.stringify({eventType:'canceled',cancellationRevision:'cancel-'+id,...(series?{staffSeriesOperationId:seriesId}:{})}),
        JSON.stringify({appointment:{id,providerUserId:4,startAt,status:'confirmed'}}), JSON.stringify(result),decision]);
    if (clinicalId) {
      await chart(`INSERT INTO clinical_sessions VALUES(?,2,8,4,?,?,'cancelled',?,?,?,NULL)`,
        [clinicalId,id,officeId,APPOINTMENT_CHANGE_CLAIM_BLOCK,startAt,nextHour(startAt)]);
      await chart(`INSERT INTO clinical_notes VALUES(?,2,?,'APPOINTMENT_CHANGE',0,'Signed cancellation note',?)`,[clinicalId,clinicalId,decision]);
      await query(`INSERT INTO family_copay_attendance VALUES(2,?,'did_not_occur','appointment_change',NULL,'suppressed',?,4)`,[clinicalId,clinicalId]);
    }
    if (room) {
      await query(`INSERT INTO office_events(id,room_id,office_location_id,assigned_provider_id,booked_provider_id,
        client_id,clinical_session_id,start_at,end_at,status,session_context_json)
        VALUES(?,6,3,4,4,8,?,?,?,'CANCELLED',JSON_OBJECT('agencyId',2))`,
      [officeId,clinicalId,startAt,nextHour(startAt)]);
      await query(`INSERT INTO office_events(id,room_id,office_location_id,assigned_provider_id,booked_provider_id,
        start_at,end_at,status,slot_state,session_context_json)
        VALUES(?,6,3,4,4,?,?,'BOOKED','ASSIGNED_BOOKED',JSON_OBJECT('detachedAppointmentId',?))`,
      [70+id,startAt,nextHour(startAt),id]);
    }
  }
  async function makeSeries(items) {
    await query(`INSERT INTO guardian_service_cancellations VALUES(?,1,2,4,8,'future','completed','counseling','provider','staff-series',?,?)`,
      [seriesId,JSON.stringify({staffAppointmentChange:true,items:items.map(id=>({id})),
        recurrenceBefore:{events:items.map(id=>({id:20+id,seriesId:'staff-series',stopped:0})),plans:[]}}),decision]);
  }
  function payload(review, ids, extra = {}) {
    return { scope:review.scope,appointmentIds:ids,reviewToken:review.reviewToken,reason:'Selected the wrong visit',...extra };
  }

  it('restores the original visit, suppresses queued cancellation, retains the signature and is idempotent', async () => {
    await fixture(1,first);
    await query("INSERT INTO appointment_schedule_notices VALUES(10,1,2,'canceled','pending',NULL,?)",[decision]);
    const preview = await service.preview(actor,1);
    expect(preview.appointments[0]).toMatchObject({available:true,startAt:first,cancellationSent:false});
    const input = payload(preview,[1]);
    const restored = await service.complete(actor,1,input);
    expect(restored.appointments[0]).toMatchObject({appointmentId:1,followUpState:'complete',correctionRequested:false});
    expect(await service.complete(actor,1,input)).toEqual(restored);
    expect((await query('SELECT status,canceled_at,start_at FROM appointments'))[0]).toEqual({status:'scheduled',canceled_at:null,start_at:first});
    expect((await query('SELECT status,recurrence_calendar_pending FROM provider_schedule_events'))[0]).toEqual({status:'ACTIVE',recurrence_calendar_pending:0});
    expect((await query('SELECT status FROM appointment_schedule_notices'))[0].status).toBe('superseded');
    expect(await query('SELECT * FROM appointment_change_workflows')).toEqual([]);
    const [audit] = await query('SELECT signed_cancellation,reason_encrypted,actor_user_id FROM appointment_reinstatements');
    expect(JSON.parse(audit.signed_cancellation.slice(7)).workflow).toMatchObject({signed_by_user_id:4,narrative:'Signed original'});
    expect(audit.actor_user_id).toBe(4);
    expect((await chart('SELECT encounter_status,claim_blocked_reason FROM clinical_sessions'))[0]).toEqual({encounter_status:'scheduled',claim_blocked_reason:null});
    expect((await chart('SELECT note_payload,provider_signed_at FROM clinical_notes'))[0]).toEqual({note_payload:'Signed cancellation note',provider_signed_at:decision});
    expect((await query('SELECT attendance,collection_status FROM family_copay_attendance'))[0]).toEqual({attendance:'pending',collection_status:'pending'});
    expect(hooks.reminders).toHaveBeenCalledExactlyOnceWith(1);
    expect(hooks.correction).not.toHaveBeenCalled();
  });

  it('restores only the exact future series dates and resumes their saved cadence after the last selection', async () => {
    await fixture(1,first,{series:true});
    await fixture(2,second,{series:true});
    await fixture(3,'2026-12-04 18:00:00',{series:true});
    await fixture(4,'2027-01-18 18:00:00');
    await makeSeries([1,2,3]);
    await expect(assertClientServiceSchedulingActive({...identity,providerScheduleEventId:21},db)).rejects.toThrow('series was canceled');
    const preview = await service.preview(actor,1,{scope:'series'});
    expect(preview.appointments.map(row=>[row.id,row.available])).toEqual([[1,true],[2,true],[3,false]]);
    await service.complete(actor,1,payload(preview,[1]));
    expect((await query('SELECT recurrence_stopped FROM provider_schedule_events WHERE id=21'))[0].recurrence_stopped).toBe(1);
    const remaining = await service.preview(actor,2,{scope:'series'});
    await service.complete(actor,2,payload(remaining,[2]));
    expect(await query('SELECT id,status FROM appointments ORDER BY id')).toEqual([
      {id:1,status:'scheduled'},{id:2,status:'scheduled'},{id:3,status:canceled},{id:4,status:canceled}
    ]);
    expect((await query('SELECT recurrence_stopped FROM provider_schedule_events WHERE recurrence_series_id=? ORDER BY id',['staff-series'])).map(row=>row.recurrence_stopped)).toEqual([0,0,0]);
    await expect(assertClientServiceSchedulingActive({...identity,providerScheduleEventId:21},db)).resolves.toBeUndefined();
  });

  it('leaves all selected dates canceled if a competing client appointment arrives after review', async () => {
    await fixture(1,first,{series:true});
    await fixture(2,second,{series:true});
    await makeSeries([1,2]);
    const review = await service.preview(actor,1,{scope:'series'});
    await fixture(3,second,{status:'scheduled'});
    await expect(service.complete(actor,1,payload(review,[1,2]))).rejects.toMatchObject({status:409});
    expect(await query('SELECT id,status FROM appointments ORDER BY id')).toEqual([{id:1,status:canceled},{id:2,status:canceled},{id:3,status:'scheduled'}]);
    expect(await query('SELECT * FROM appointment_reinstatements')).toEqual([]);
  });

  it('rolls back the appointments, notices, and signed-workflow history if a later date cannot be saved', async () => {
    await fixture(1,first,{series:true});
    await fixture(2,second,{series:true});
    await makeSeries([1,2]);
    await query("INSERT INTO appointment_schedule_notices VALUES(10,1,2,'canceled','pending',NULL,?)",[decision]);
    const review = await service.preview(actor,1,{scope:'series'});
    hooks.restoreOffice.mockImplementationOnce(restoreReinstatementOffice)
      .mockRejectedValueOnce(new Error('Synthetic calendar write failure'));
    await expect(service.complete(actor,1,payload(review,[1,2]))).rejects.toThrow('Synthetic calendar write failure');
    expect(await query('SELECT id,status FROM appointments ORDER BY id')).toEqual([{id:1,status:canceled},{id:2,status:canceled}]);
    expect(await query('SELECT status FROM appointment_schedule_notices')).toEqual([{status:'pending'}]);
    expect((await query('SELECT appointment_id FROM appointment_change_workflows ORDER BY appointment_id')).map(r=>r.appointment_id)).toEqual([1,2]);
    expect(await query('SELECT * FROM appointment_reinstatements')).toEqual([]);
    expect(hooks.reminders).not.toHaveBeenCalled();
  });

  it('blocks reused rooms and restores an unchanged retained room without a duplicate reservation', async () => {
    await fixture(1,first,{room:true});
    await query('UPDATE office_events SET client_id=77 WHERE id=71');
    let review = await service.preview(actor,1);
    expect(review.appointments[0]).toMatchObject({available:false,reason:expect.stringContaining('reused')});
    await query('UPDATE office_events SET client_id=NULL WHERE id=71');
    review = await service.preview(actor,1);
    expect(review.appointments[0]).toMatchObject({available:true,roomName:'Office 6'});
    await service.complete(actor,1,payload(review,[1]));
    expect(await query('SELECT id,status,client_id FROM office_events ORDER BY id')).toEqual(
      [{id:41,status:'BOOKED',client_id:8},{id:71,status:'CANCELLED',client_id:null}]);
  });

  it('keeps consequence and tenant guards intact', async () => {
    await fixture(1,first,{fee:1000});
    expect((await service.preview(actor,1)).appointments[0]).toMatchObject({available:false,reason:expect.stringContaining('fee')});
    await expect(service.preview({id:5},1)).rejects.toMatchObject({status:403});
    expect(await query('SELECT * FROM appointment_reinstatements')).toEqual([]);
  });

  it('queues one correction after a sent cancellation and checks a new virtual time with the original duration', async () => {
    await fixture(1,first);
    await query("INSERT INTO appointment_schedule_notices VALUES(10,1,2,'canceled','processed',10,?)",[decision]);
    await query("INSERT INTO appointment_schedule_notice_deliveries VALUES(1,10,'sent')");
    const alternateStartAt = '2027-01-05T17:30:00Z';
    const review = await service.preview(actor,1,{alternateStartAt});
    expect(review.appointments[0]).toMatchObject({available:true,cancellationSent:true,endAt:'2027-01-05 18:30:00'});
    const input = payload(review,[1],{alternateStartAt,sendCorrection:true});
    await service.complete(actor,1,input);
    await service.complete(actor,1,input);
    expect(hooks.correction).toHaveBeenCalledTimes(1);
    expect(await query('SELECT start_at,end_at FROM appointments')).toEqual([{start_at:'2027-01-05 17:30:00',end_at:'2027-01-05 18:30:00'}]);
  });

  it('recovers pending follow-up without repeating the saved restoration', async () => {
    await fixture(1,first);
    hooks.reminders.mockRejectedValueOnce(new Error('Synthetic queue interruption'));
    const review = await service.preview(actor,1);
    const result = await service.complete(actor,1,payload(review,[1]));
    expect(result.appointments[0].followUpState).toBe('pending');
    await query('UPDATE appointment_reinstatements SET next_attempt_at=UTC_TIMESTAMP()');
    await service.processDue();
    expect(await query('SELECT follow_up_state FROM appointment_reinstatements')).toEqual([{follow_up_state:'complete'}]);
    expect(await query('SELECT COUNT(*) AS n FROM appointment_reinstatements')).toEqual([{n:1}]);
  });

  it('reconciles a previously linked Google copy through the existing recovery path', async () => {
    await fixture(1,first);
    await query("UPDATE provider_schedule_events SET google_event_id='synthetic-copy' WHERE id=21");
    const review = await service.preview(actor,1);
    const result = await service.complete(actor,1,payload(review,[1]));
    expect(result.appointments[0]).toMatchObject({followUpState:'pending',calendarCopyPending:true});
    expect(hooks.recoverCalendar).not.toHaveBeenCalled();
    await service.processDue();
    expect(hooks.recoverCalendar).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({id:1,startAt:first}),4);
    expect(await query('SELECT recurrence_calendar_pending FROM provider_schedule_events')).toEqual([{recurrence_calendar_pending:0}]);
    expect(await query('SELECT follow_up_state FROM appointment_reinstatements')).toEqual([{follow_up_state:'complete'}]);
  });
});

it('labels a correction as a reinstatement for each restored date', () => {
  const entries = [first,second].map((startAt,index) => ({
    appointment:{id:index+1,startAt,endAt:nextHour(startAt),sourceTimezone:'America/Denver'},
    payload:{eventType:'reinstated'},portalUrl:'https://synthetic.example/appointments'
  }));
  const result = buildScheduleNoticeMessage(entries,entries[0].portalUrl);
  expect(result.subject).toBe('Your appointments have been reinstated');
  expect(result.text.match(/back on the schedule/g)).toHaveLength(2);
});
