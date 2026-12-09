import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { notifyWaitingTrainingHost } from '../scheduledTrainingHostWaiting.service.js';
import { cancelEmptyTrainingSessions } from '../emptyTrainingCancellation.service.js';
import { randomUUID } from 'node:crypto';

const fixture = vi.hoisted(() => ({db:null}));
vi.mock('../../config/database.js', () => ({onTableWrite:vi.fn(),default:{
  execute:(...args)=>fixture.db.execute(...args),
  getConnection:()=>fixture.db.getConnection()
}}));
vi.mock('../storage.service.js', () => ({default:{}}));
vi.mock('../meetingInvitations.service.js',()=>({sendMeetingScheduleChange:vi.fn(),queueMeetingInvitations:vi.fn()}));
vi.mock('../vonageVideo.service.js', () => ({default:{}}));
import { getTraining, trainingRsvp, updateTrainingPayPolicy, updateSessionRegistration, updateTrainingSeriesPolicy } from '../../controllers/scheduledTraining.controller.js';
import { cancelMeetingOccurrences } from '../recurringScheduleCancellation.service.js';

const socketPath = process.env.TRAINING_SESSION_TEST_SOCKET;
describe.skipIf(!socketPath)('calendar actions on a three-date scheduled training', () => {
  const schema = 'training_session_' + randomUUID().replaceAll('-','');
  let server;
  const actor = id => ({id,role:id === 1 ? 'provider_plus' : 'provider'});
  async function invoke(handler,userId,body={},eventId=12) {
    const res = {json:vi.fn()}, next = vi.fn();
    await handler({params:{eventId},user:actor(userId),body},res,next);
    if (next.mock.calls.length) throw next.mock.calls[0][0];
    return res.json.mock.calls[0][0];
  }
  beforeAll(async () => {
    if (!/^\/private\/tmp\/pt-training-mysql-[\w-]+\/mysql\.sock$/.test(socketPath)) throw Error('Use a disposable training fixture socket.');
    server = await mysql.createConnection({socketPath,user:'root'});
    await server.query('CREATE DATABASE '+schema);
    fixture.db = mysql.createPool({socketPath,user:'root',database:schema,timezone:'Z',multipleStatements:true});
    await fixture.db.query(`
      CREATE TABLE provider_schedule_event_join_presence(event_id INT,join_identity VARCHAR(80),last_seen_at DATETIME,left_at DATETIME,PRIMARY KEY(event_id,join_identity));
      CREATE TABLE agency_meeting_attendance_rollups(event_id INT,user_id INT,total_seconds INT);
      CREATE TABLE meeting_schedule_change_deliveries(change_key CHAR(64),user_id INT,meeting_type VARCHAR(24),meeting_ids_json JSON,action_kind VARCHAR(24),delivery_status VARCHAR(20) DEFAULT 'sending',communication_id INT,PRIMARY KEY(change_key,user_id));
      CREATE TABLE agencies(id INT PRIMARY KEY,is_active BOOL,is_archived BOOL);
      CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(50),last_name VARCHAR(50),preferred_name VARCHAR(50),
        role VARCHAR(50),email VARCHAR(80),is_assistant_account BOOL DEFAULT 0,is_active BOOL DEFAULT 1,is_demo BOOL DEFAULT 0,is_archived BOOL DEFAULT 0,status VARCHAR(30) DEFAULT 'ACTIVE');
      CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOL,PRIMARY KEY(user_id,agency_id));
      CREATE TABLE provider_schedule_events(id INT PRIMARY KEY,provider_id INT,agency_id INT,created_by_user_id INT,updated_by_user_id INT,
        status VARCHAR(20) DEFAULT 'ACTIVE',kind VARCHAR(20) DEFAULT 'TEAM_MEETING',meeting_subtype VARCHAR(20) DEFAULT 'training',
        start_at DATETIME,end_at DATETIME,meeting_completed_at DATETIME,title VARCHAR(100),event_timezone VARCHAR(80) DEFAULT 'America/Denver',
        meeting_settings_json JSON,recurrence_series_id VARCHAR(20),recurrence_horizon_held BOOL DEFAULT 0,recurrence_calendar_pending BOOL DEFAULT 0,
        updated_at DATETIME,client_id INT,is_private BOOL DEFAULT 0);
      CREATE TABLE scheduled_trainings(event_id INT PRIMARY KEY,series_key VARCHAR(20),topic VARCHAR(50),agency_visible BOOL,
        video_default_on BOOL,video_allowed BOOL,mute_all BOOL);
      CREATE TABLE provider_schedule_event_attendees(event_id INT,user_id INT,PRIMARY KEY(event_id,user_id));
      CREATE TABLE meeting_participant_preferences(event_id INT,user_id INT,is_required BOOL DEFAULT 0,is_cohost BOOL DEFAULT 0,
        rsvp VARCHAR(12) DEFAULT 'pending',rsvp_at DATETIME,rsvp_decline_reason TEXT,PRIMARY KEY(event_id,user_id));
      CREATE TABLE scheduled_training_assets(id INT,event_id INT,filename VARCHAR(50),size_bytes INT,created_at DATETIME);
      CREATE TABLE scheduled_training_hands(user_id INT,event_id INT,status VARCHAR(20),raised_at DATETIME);
      CREATE TABLE scheduled_training_logs(event_id INT,user_id INT);
      INSERT INTO agencies VALUES(2,1,0),(3,1,0);
      INSERT INTO users(id,first_name,role) VALUES (1,'Organizer','provider_plus'),(2,'Trainer','provider'),(3,'Invitee','provider'),(4,'Staff','provider'),(5,'Outside','provider');
      INSERT INTO user_agencies VALUES(1,2,1),(2,2,1),(3,2,1),(4,2,1),(5,3,1);
      INSERT INTO provider_schedule_events(id,provider_id,agency_id,created_by_user_id,start_at,end_at,title,meeting_settings_json,recurrence_series_id)
        VALUES (11,2,2,1,'2099-05-01 18:00','2099-05-01 19:00','First',JSON_OBJECT(),'abc'),
               (12,2,2,1,'2099-05-02 18:00','2099-05-02 19:00','Second',JSON_OBJECT('rsvpEnabled',false),'abc'),
               (13,2,2,1,'2099-05-03 18:00','2099-05-03 19:00','Third',JSON_OBJECT(),'abc');
      INSERT INTO scheduled_trainings SELECT id,'abc','Details',1,0,0,1 FROM provider_schedule_events;
      INSERT INTO provider_schedule_event_attendees VALUES(11,3),(12,3),(13,3);
      INSERT INTO meeting_participant_preferences(event_id,user_id,is_required) VALUES(11,3,1),(12,3,1),(13,3,1);
    `);
  });
  afterAll(async () => {
    await fixture.db?.end();
    if (server) { await server.query('DROP DATABASE '+schema); await server.end(); }
  });

  it('edits pay on the selected upcoming date and locks the policy once there is attendance',async()=>{
    await expect(invoke(updateTrainingPayPolicy,3,{trainingPayPolicy:'all_attendees'},11)).rejects.toMatchObject({status:403});
    await expect(invoke(updateTrainingPayPolicy,1,{trainingPayPolicy:'other'},11)).rejects.toMatchObject({status:400});
    expect(await invoke(updateTrainingPayPolicy,1,{trainingPayPolicy:'all_attendees'},11)).toEqual({trainingPayPolicy:'all_attendees'});
    expect((await invoke(getTraining,1,{},11)).event.trainingPayPolicy).toBe('all_attendees');
    expect((await invoke(getTraining,1,{},12)).event.trainingPayPolicy).toBe('mandatory_only');
    await fixture.db.query('INSERT INTO agency_meeting_attendance_rollups VALUES (11,3,51)');
    await expect(invoke(updateTrainingPayPolicy,1,{trainingPayPolicy:'unpaid'},11)).rejects.toMatchObject({status:409});
    await fixture.db.query('DELETE FROM agency_meeting_attendance_rollups WHERE event_id=11');
    await fixture.db.query('UPDATE provider_schedule_events SET updated_by_user_id=NULL WHERE id=11');
  });
  it('alerts once across simultaneous lobby arrivals, and suppresses alerts when the host has joined',async()=>{
    const db=fixture.db;
    const event={id:11,provider_id:2,agency_id:2,kind:'TEAM_MEETING',meeting_subtype:'training'};
    const send=vi.fn(async()=>({messageId:'synthetic-message',communicationId:10}));
    await db.execute("INSERT INTO provider_schedule_event_join_presence VALUES (11,'user-3',UTC_TIMESTAMP(),NULL),(11,'user-4',UTC_TIMESTAMP(),NULL),(13,'user-2',UTC_TIMESTAMP(),NULL),(13,'user-3',UTC_TIMESTAMP(),NULL)");
    await Promise.all([3,4,4].map(id=>notifyWaitingTrainingHost(event,id,db,send)));
    await notifyWaitingTrainingHost({...event,id:13},3,db,send);
    expect(send).toHaveBeenCalledTimes(1);
    const [receipts]=await db.query('SELECT user_id,delivery_status,communication_id FROM meeting_schedule_change_deliveries');
    expect(receipts).toEqual([{user_id:2,delivery_status:'sent',communication_id:10}]);
    await db.query('DELETE FROM provider_schedule_event_join_presence WHERE event_id IN (11,13)');
  });
  it('loads calendar details, enables a single RSVP, records both kinds of attendee and cancels that date independently',async () => {
    const detail = await invoke(getTraining,1);
    expect(detail).toMatchObject({proctor:false,invited:false,canManageSchedule:true,canManageSessionRsvp:true,event:{id:12,title:'Second',rsvpEnabled:false}});
    await expect(invoke(updateSessionRegistration,3,{rsvpEnabled:true})).rejects.toMatchObject({status:403});
    await expect(invoke(trainingRsvp,3,{scope:'single',response:'accepted'})).rejects.toMatchObject({status:409});
    await expect(invoke(trainingRsvp,3,{scope:'typo',response:'declined'})).rejects.toMatchObject({status:400});
    await expect(invoke(updateSessionRegistration,1,{rsvpEnabled:true,registrationClosesAt:'2099-05-03T12:00:00Z'})).rejects.toMatchObject({status:400});
    await invoke(updateSessionRegistration,1,{rsvpEnabled:true,registrationClosesAt:'2099-05-02T17:00:00Z'});
    expect(await invoke(getTraining,3)).toMatchObject({sessionRegistrationClosesAt:'2099-05-02T17:00:00.000Z',canManageSchedule:false,event:{rsvpEnabled:true}});
    expect(await invoke(getTraining,4)).toMatchObject({canJoin:true,invited:false,event:{rsvpEnabled:true}});
    await expect(invoke(trainingRsvp,3,{scope:'single',response:'declined'})).rejects.toMatchObject({status:400});
    await invoke(trainingRsvp,3,{scope:'single',response:'accepted'});
    await invoke(trainingRsvp,4,{scope:'single',response:'accepted'});
    const [responses] = await fixture.db.query('SELECT event_id,user_id,rsvp,is_required FROM meeting_participant_preferences ORDER BY event_id,user_id');
    expect(responses.map(r=>[r.event_id,r.user_id,r.rsvp,r.is_required])).toEqual([[11,3,'pending',1],[12,3,'accepted',1],[12,4,'accepted',0],[13,3,'pending',1]]);
    const [linked] = await fixture.db.query('SELECT event_id FROM provider_schedule_event_attendees WHERE user_id=4');
    expect(linked.map(r=>r.event_id)).toEqual([12]);
    const [updated] = await fixture.db.query('SELECT id FROM provider_schedule_events WHERE updated_by_user_id IS NOT NULL');
    expect(updated.map(r=>r.id)).toEqual([12]);
    // A closed date must stay closed even when responding through an older series invitation.
    await invoke(updateSessionRegistration,1,{rsvpEnabled:true,registrationClosesAt:'2000-05-02T17:00:00Z'});
    await invoke(trainingRsvp,3,{scope:'single',response:'declined',reason:'Unavailable'});
    await expect(invoke(trainingRsvp,3,{scope:'single',response:'accepted'})).rejects.toMatchObject({status:409});
    await invoke(trainingRsvp,3,{response:'accepted'},11);
    const [seriesResponses] = await fixture.db.query('SELECT rsvp FROM meeting_participant_preferences WHERE user_id=3 ORDER BY event_id');
    expect(seriesResponses.map(r=>r.rsvp)).toEqual(['accepted','declined','accepted']);
    await fixture.db.query('UPDATE scheduled_trainings SET agency_visible=0 WHERE event_id=12');
    expect(await invoke(getTraining,1)).toMatchObject({invited:false,canManageSchedule:true});
    await expect(invoke(getTraining,5)).rejects.toMatchObject({status:404});
    await cancelMeetingOccurrences({kind:'meeting',eventId:12,scope:'single',actorUserId:1,cancelReason:'Schedule changed'});
    await expect(invoke(trainingRsvp,3,{scope:'single',response:'accepted'})).rejects.toMatchObject({status:409});
    const [dates] = await fixture.db.query('SELECT status FROM provider_schedule_events ORDER BY id');
    expect(dates.map(d=>d.status)).toEqual(['ACTIVE','CANCELLED','ACTIVE']);
  });
  it('sets an opt-in series cutoff and cancels only unstarted empty dates with no attendee Yes', async()=>{
    const notify=vi.fn();
    const db=fixture.db;
    await db.query("UPDATE provider_schedule_events SET status='ACTIVE',start_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 90 MINUTE),meeting_settings_json=JSON_OBJECT('rsvpEnabled',true),meeting_completed_at=NULL");
    await db.query('DELETE FROM meeting_participant_preferences');
    const policy={trainingRsvpLeadMinutes:30,autoCancelEmptyTraining:true};
    await expect(invoke(updateTrainingSeriesPolicy,4,policy)).rejects.toMatchObject({status:403});
    await invoke(updateTrainingSeriesPolicy,1,policy);
    expect(await cancelEmptyTrainingSessions({notify})).toBe(0);
    await db.query("UPDATE provider_schedule_events SET start_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 29 MINUTE)");
    await db.query("INSERT INTO meeting_participant_preferences(event_id,user_id,rsvp,is_cohost) VALUES (11,3,'accepted',0),(12,2,'accepted',0),(12,3,'accepted',1)");
    await db.query("INSERT INTO provider_schedule_event_join_presence(event_id,join_identity) VALUES(13,'user-2')");
    await expect(invoke(trainingRsvp,3,{scope:'single',response:'accepted'},12)).rejects.toMatchObject({status:409});
    await expect(invoke(trainingRsvp,3,{scope:'single',response:'declined'},12)).rejects.toMatchObject({status:409});
    expect(await cancelEmptyTrainingSessions({notify})).toBe(1);
    const [events]=await db.query('SELECT id,status,updated_by_user_id,recurrence_calendar_pending FROM provider_schedule_events ORDER BY id');
    expect(events.map(e=>e.status)).toEqual(['ACTIVE','CANCELLED','ACTIVE']);
    expect(events[1]).toMatchObject({updated_by_user_id:null,recurrence_calendar_pending:1});
    expect(await cancelEmptyTrainingSessions({notify})).toBe(0);
    expect(notify).toHaveBeenCalledTimes(1);
  });

});
