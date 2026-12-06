import {beforeAll,afterAll,it,describe,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const state=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>state.db.execute(...args)},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:(...args)=>state.db.execute(...args)}}));
import ClientNotes from '../../models/ClientNotes.model.js';
import Rating from '../../models/clinical/ClinicalTreatmentObjectiveRating.model.js';
import {loadClientSignedCareEvidence} from '../clientSignedCareEvidence.service.js';
import {queueSignedObjectiveAchievements} from '../treatmentPlanAchievement.service.js';
import {createClinicalSessionNoteReview} from '../clinicalSessionNoteReview.service.js';
import {importedGuardianEmailChoice} from '../importedGuardianNotifications.service.js';
describe.skipIf(!process.env.CHART_CARE_TEST_SOCKET)('chart workflow with isolated synthetic MySQL records',()=>{
 let admin;const name=`chart_care_${randomBytes(6).toString('hex')}`;
 beforeAll(async()=>{
  const config={socketPath:process.env.CHART_CARE_TEST_SOCKET,user:'root',multipleStatements:true,dateStrings:true,timezone:'Z'};
  admin=await mysql.createConnection(config);await admin.query(`CREATE DATABASE ${name}`);state.db=await mysql.createConnection({...config,database:name});
  await state.db.query(`CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(80),last_name VARCHAR(80));
   CREATE TABLE client_notes(id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,author_id INT,category VARCHAR(40),urgency VARCHAR(40),message TEXT,is_internal_only BOOLEAN,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
   CREATE TABLE clinical_sessions(id INT PRIMARY KEY,agency_id INT,client_id INT,provider_user_id INT,office_event_id INT,appointment_id INT,service_code VARCHAR(16),scheduled_start_at DATETIME,encounter_status VARCHAR(40));
   CREATE TABLE clinical_notes(id INT PRIMARY KEY,agency_id INT,client_id INT,clinical_session_id INT,note_type VARCHAR(40),title VARCHAR(80),provider_signed_at DATETIME,provider_signed_by_user_id INT,supervisor_cosigned_at DATETIME,metadata_json JSON,is_deleted BOOLEAN DEFAULT FALSE);
   CREATE TABLE clinical_treatment_plans(id INT PRIMARY KEY,status VARCHAR(40));
   INSERT INTO clinical_treatment_plans VALUES(1,'active'),(2,'draft'),(3,'superseded');
   CREATE TABLE clinical_treatment_plan_goals(id INT PRIMARY KEY,treatment_plan_id INT,goal_text TEXT,goal_index INT,status VARCHAR(40),superseded_at DATETIME);
   CREATE TABLE clinical_treatment_plan_objectives(id INT PRIMARY KEY,goal_id INT,objective_text TEXT,objective_index INT,scale_current INT,scale_target INT,scale_start INT,scale_direction VARCHAR(16),status VARCHAR(40),superseded_at DATETIME);
   CREATE TABLE clinical_treatment_objective_ratings(id INT PRIMARY KEY,agency_id INT,client_id INT,objective_id INT,goal_id INT,treatment_plan_id INT,rated_by_user_id INT,scale_value INT,scale_target_at_rating INT,disposition VARCHAR(40),rater_kind VARCHAR(40),rater_label VARCHAR(80),rated_at DATETIME,date_of_service DATE,clinical_note_id INT,draft_id INT);
   CREATE TABLE imported_guardian_notification_choices(agency_id INT,client_id INT,guardian_user_id INT,email_hash VARCHAR(64),email_enabled BOOLEAN,source_reminders VARCHAR(255),source_provider_consent VARCHAR(40),created_at DATETIME,activation_status VARCHAR(40));
   CREATE TABLE client_session_notification_preferences(agency_id INT,client_id INT,guardian_user_id INT,updated_at DATETIME);
   INSERT INTO imported_guardian_notification_choices VALUES(2,5,9,SHA2('synthetic@example.test',256),0,'Text (SMS)',NULL,'2026-11-01 10:00:00','active');
   INSERT INTO client_session_notification_preferences VALUES(2,5,9,'2026-11-01 10:00:00');
   INSERT INTO users VALUES(9,'Synthetic','Provider');
   INSERT INTO clinical_sessions VALUES(12,2,5,9,21,41,'90791','2026-11-01 17:00:00','scheduled');
   INSERT INTO clinical_notes VALUES(22,2,5,12,'INTAKE','Synthetic intake','2026-11-02 17:00:00',9,NULL,JSON_OBJECT('dateOfService','2026-11-01','sessionContext',JSON_OBJECT('participants','Parent only')),FALSE);
   INSERT INTO clinical_treatment_plan_goals VALUES(3,1,'Coping',1,'active',NULL);
   INSERT INTO clinical_treatment_plan_objectives VALUES(4,3,'Use a coping skill',1,8,8,4,'increase','active',NULL);
   INSERT INTO clinical_treatment_objective_ratings VALUES(1,2,5,4,3,1,9,8,8,'rated','clinician','clinical observation','2026-11-02 17:00:00','2026-11-01',22,NULL),
     (2,2,5,4,3,1,9,3,8,'rated','clinician','clinical observation','2026-11-03 17:00:00','2026-11-02',NULL,99);`);
  await state.db.query(await readFile(new URL('../../../../database/migrations/1936_client_note_record_dates.sql',import.meta.url),'utf8'));
  await state.db.query(await readFile(new URL('../../../../database/clinical_migrations/048_treatment_plan_publication_history.sql',import.meta.url),'utf8'));
 });
 afterAll(async()=>{await state.db?.end();if(admin){await admin.query(`DROP DATABASE ${name}`);await admin.end();}});
 it('creates historical notes through the real model while keeping creation time and actor separate',async()=>{
  const note=await ClientNotes.create({client_id:5,author_id:9,message:'Synthetic historical event',is_internal_only:true,category:'general',record_date:'2025-03-01'},{hasAgencyAccess:true,canViewInternalNotes:true});
  expect(note.record_date).toBe('2025-03-01');expect(note.created_at.startsWith('2025-03-01')).toBe(false);expect(note.author_id).toBe(9);
 });
 it('corrects an imported email-off default in the read model while preserving later recorded choices',async()=>{
  const context={agencyId:2,clientId:5,guardianUserId:9,email:'synthetic@example.test'};
  expect(await importedGuardianEmailChoice(context,state.db)).toMatchObject({email:true,restoreDefault:true});
  const [[stored]]=await state.db.query('SELECT email_enabled FROM imported_guardian_notification_choices');expect(stored.email_enabled).toBe(0);
  await state.db.query("UPDATE client_session_notification_preferences SET updated_at='2026-11-02 10:00:00'");
  expect(await importedGuardianEmailChoice(context,state.db)).toMatchObject({email:false,restoreDefault:false});
 });
 it('marks previously active plans as published without publishing discarded working drafts',async()=>{
  const [rows]=await state.db.query('SELECT id,was_active FROM clinical_treatment_plans ORDER BY id');expect(rows.map(r=>r.was_active)).toEqual([1,0,0]);
 });
 it('uses provider-signed parent-only service as attendance and operational evidence before cosign',async()=>{
  const evidence=await loadClientSignedCareEvidence({agencyId:2,clientIds:[5],db:state.db});
  expect(evidence.get(5)).toMatchObject({firstServiceAt:'2026-11-01',intakeAt:'2026-11-01',parentsContactedAt:'2026-11-01',parentsContactedSuccessful:true,appointmentIds:[41]});
  const [[visit]]=await state.db.query('SELECT encounter_status FROM clinical_sessions WHERE id=12');expect(visit.encounter_status).toBe('scheduled');
 });
 it('publishes the complete signed rating history while excluding unfinished provider draft ratings',async()=>{
  const rows=await Rating.listByClient({agencyId:2,clientId:5,allHistory:true,publishedOnly:true});expect(rows.map(r=>r.id)).toEqual([1]);
 });
 it('marks achieved work from a signed provider rating and creates its replacement-plan follow-up',async()=>{
  const ensureTask=vi.fn(async()=>({taskId:81}));await queueSignedObjectiveAchievements({id:22,agency_id:2,client_id:5,created_by_user_id:9,provider_signed_at:'2026-11-02'},{database:state.db,ensureTask});
  const [[goal]]=await state.db.query('SELECT status FROM clinical_treatment_plan_goals WHERE id=3');const [[objective]]=await state.db.query('SELECT status FROM clinical_treatment_plan_objectives WHERE id=4');
  expect(goal.status).toBe('achieved');expect(objective.status).toBe('achieved');expect(ensureTask).toHaveBeenCalledOnce();
 });
 it('reads the exact existing signed session without creating a reviewer-owned draft',async()=>{
  const review=createClinicalSessionNoteReview({db:state.db,clinical:state.db,agencyAccess:async()=>{},clientAccess:async()=>({ok:true})});
  expect(await review({actor:{id:9,role:'provider'},agencyId:2,sessionId:12})).toMatchObject({providerName:'Synthetic Provider',note:{id:22,signed:true},draft:null,readOnly:true});
 });
});
