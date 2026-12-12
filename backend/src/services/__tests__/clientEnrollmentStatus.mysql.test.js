import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
const state=vi.hoisted(()=>({pool:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>state.pool.execute(...args),getConnection:()=>state.pool.getConnection()},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:(...args)=>state.pool.execute(...args)}}));
import {reconcileClientEnrollmentStatus,ensureEnrollmentStatusCatalog} from '../clientEnrollmentStatus.service.js';
import {removeClientProgram} from '../clientProgramRemoval.service.js';
import {listPendingOfficeClients} from '../clientExchange.service.js';
const socketPath=process.env.ENROLLMENT_STATUS_TEST_SOCKET;
const recoveryHost=process.env.RECOVERY_TEST_MYSQL_HOST;
const recoveryPort=Number(process.env.RECOVERY_TEST_MYSQL_PORT);
describe.skipIf(!socketPath&&!recoveryHost)('enrollment lifecycle and program removal on isolated MySQL',()=>{
 let admin;
 const schema='enrollment_status_'+randomBytes(5).toString('hex');
 beforeAll(async()=>{
  if(socketPath ? !/^\/private\/tmp\/pt-enrollment-status-mysql-20261128\/mysql.sock$/.test(socketPath)
    : recoveryHost!=='127.0.0.1'||recoveryPort!==33326)throw Error('Use the disposable task database or explicit loopback CI fixture on port 33326.');
  const address=socketPath?{socketPath}:{host:recoveryHost,port:recoveryPort};
  admin=await mysql.createConnection({...address,user:'root',password:'',multipleStatements:true});
  await admin.query(`CREATE DATABASE ${schema}`);
  state.pool=mysql.createPool({...address,user:'root',password:'',database:schema,multipleStatements:true,connectionLimit:5});
  await state.pool.query(`
   CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(80),organization_type VARCHAR(30));
   CREATE TABLE users(id INT PRIMARY KEY,is_active INT,email VARCHAR(80),personal_email VARCHAR(80),work_email VARCHAR(80));
   CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active INT);
   CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT,provider_id INT,
    client_type VARCHAR(30),client_status_id INT,insurance_type_id INT,status VARCHAR(30),service_day VARCHAR(20),terminated_at DATETIME,
    staff_onboarding_completed_at DATETIME,services_started_at DATE,agency_intake_json JSON,onboarding_docs_json JSON,updated_by_user_id INT,last_activity_at DATETIME,
    initials VARCHAR(8),full_name VARCHAR(80),identifier_code VARCHAR(20),contact_phone VARCHAR(20),submission_date DATE,
    source VARCHAR(80),intake_preferences_json JSON,adaptive_intake_meta_json JSON,created_at DATETIME,date_of_birth DATE,
    created_via_dev_fill INT,enrollment_reopened_at DATETIME,enrollment_reopened_source VARCHAR(80),is_demo INT,email VARCHAR(80));
   CREATE TABLE client_statuses(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,status_key VARCHAR(50),label VARCHAR(80),is_active INT,UNIQUE(agency_id,status_key));
   CREATE TABLE insurance_types(id INT PRIMARY KEY,agency_id INT,insurance_key VARCHAR(50),label VARCHAR(80),is_active INT);
   CREATE TABLE client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,organization_id INT,
    provider_user_id INT,service_kind VARCHAR(30),is_active INT,service_status VARCHAR(30),updated_by_user_id INT,
    UNIQUE(client_id,agency_id,organization_id,provider_user_id,service_kind));
   CREATE TABLE client_provider_assignments(id INT PRIMARY KEY,client_id INT,organization_id INT,provider_user_id INT,is_active INT,is_primary INT,updated_by_user_id INT,service_day VARCHAR(20));
   CREATE TABLE organization_affiliations(agency_id INT,organization_id INT,is_active INT);
   CREATE TABLE client_organization_assignments(client_id INT,organization_id INT,is_active INT,is_primary INT,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(client_id,organization_id));
   CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,status VARCHAR(30),end_at DATETIME);
   CREATE TABLE appointment_participants(appointment_id INT,client_id INT,role VARCHAR(30));
   CREATE TABLE office_events(id INT PRIMARY KEY,client_id INT,status VARCHAR(30),end_at DATETIME,session_context_json JSON,office_location_id INT);
   CREATE TABLE office_locations(id INT PRIMARY KEY,agency_id INT);
   CREATE TABLE clinical_sessions(id INT PRIMARY KEY,agency_id INT,client_id INT,encounter_status VARCHAR(30),scheduled_start_at DATETIME,appointment_id INT,office_event_id INT);
   CREATE TABLE clinical_notes(id INT PRIMARY KEY,agency_id INT,client_id INT,clinical_session_id INT,provider_signed_at DATETIME,is_deleted INT,note_type VARCHAR(40));
   CREATE TABLE client_status_history(id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,changed_by_user_id INT,field_changed VARCHAR(80),from_value TEXT,to_value TEXT,note TEXT);
   CREATE TABLE client_guardians(client_id INT,guardian_user_id INT);
   INSERT INTO agencies VALUES(2,'Synthetic Agency','agency'),(30,'Synthetic Program','program');
   INSERT INTO users VALUES(7,1,NULL,NULL,NULL);
   INSERT INTO user_agencies VALUES(7,2,1);
   INSERT INTO organization_affiliations VALUES(2,30,1);
   INSERT INTO client_statuses VALUES(10,2,'received','Received',1),(11,2,'ready_to_schedule','Ready to Schedule',1),
     (12,2,'scheduled','Scheduled',1),(13,2,'current','Current',1);
  `);
 });
 beforeEach(async()=>{
  await state.pool.query(`DELETE FROM client_status_history;DELETE FROM clinical_notes;DELETE FROM clinical_sessions;
   DELETE FROM appointment_participants;DELETE FROM appointments;DELETE FROM client_service_enrollments;
   DELETE FROM client_provider_assignments;DELETE FROM client_organization_assignments;DELETE FROM clients;
   INSERT INTO clients(id,agency_id,organization_id,client_type,client_status_id,status,adaptive_intake_meta_json,source)
    VALUES(5,2,2,'clinical',10,'PACKET','{"whoFor":"self"}','ADMIN_CREATED');
  `);
 });
 afterAll(async()=>{
  if(state.pool)await state.pool.end();
  if(admin){await admin.query(`DROP DATABASE ${schema}`);await admin.end();}
 });
 const reconcile=()=>reconcileClientEnrollmentStatus({clientId:5,agencyId:2,actorUserId:7});
 const query=async sql=>(await state.pool.query(sql))[0];
 it('moves from service assignment through scheduled intake to current after its signed encounter',async()=>{
  expect((await listPendingOfficeClients({agencyId:2})).map(c=>c.id)).toEqual([5]);
  await state.pool.query("INSERT INTO client_service_enrollments VALUES(20,5,2,0,7,'counseling',1,'active',7)");
  expect(await listPendingOfficeClients({agencyId:2})).toEqual([]);
  expect(await reconcile()).toEqual({changed:true,statusKey:'ready_to_schedule'});
  await state.pool.query("INSERT INTO appointments VALUES(8,2,'scheduled',UTC_TIMESTAMP()+INTERVAL 1 DAY); INSERT INTO appointment_participants VALUES(8,5,'client')");
  expect(await reconcile()).toEqual({changed:true,statusKey:'scheduled'});
  await state.pool.query("INSERT INTO clinical_sessions VALUES(9,2,5,'scheduled',UTC_TIMESTAMP()-INTERVAL 1 HOUR,8,NULL); INSERT INTO clinical_notes VALUES(40,2,5,9,UTC_TIMESTAMP(),0,'INTAKE')");
  expect(await reconcile()).toEqual({changed:true,statusKey:'current'});
  expect((await query('SELECT COUNT(*) n FROM client_status_history'))[0].n).toBe(3);
  expect((await reconcile()).changed).toBe(false);
 });
 it('removes the primary program without losing the counselor or the linked service ID',async()=>{
  await state.pool.query("UPDATE clients SET organization_id=30,provider_id=7 WHERE id=5; INSERT INTO client_organization_assignments VALUES(5,30,1,1,NOW()); INSERT INTO client_service_enrollments VALUES(20,5,2,30,7,'counseling',1,'active',7)");
  expect(await removeClientProgram({clientId:5,agencyId:2,organizationId:30,actorUserId:7})).toEqual({ok:true,servicesRetained:1});
  expect((await query('SELECT provider_id,organization_id FROM clients WHERE id=5'))[0]).toMatchObject({provider_id:7,organization_id:2});
  expect((await query('SELECT id,provider_user_id,organization_id,is_active FROM client_service_enrollments'))[0]).toMatchObject({id:20,provider_user_id:7,organization_id:0,is_active:1});
  expect(await listPendingOfficeClients({agencyId:2})).toEqual([]);
 });
 it('retains an existing neutral service while detaching the program copy',async()=>{
  await state.pool.query("UPDATE clients SET organization_id=30,provider_id=7 WHERE id=5; INSERT INTO client_organization_assignments VALUES(5,30,1,1,NOW()); INSERT INTO client_service_enrollments VALUES(20,5,2,30,7,'counseling',1,'active',7),(21,5,2,0,7,'counseling',1,'active',7)");
  await removeClientProgram({clientId:5,agencyId:2,organizationId:30,actorUserId:7});
  expect(await query('SELECT id,organization_id,is_active FROM client_service_enrollments ORDER BY id')).toEqual([
   expect.objectContaining({id:20,organization_id:2,is_active:1}),expect.objectContaining({id:21,organization_id:0,is_active:1})
  ]);
 });
 it('reverts an unstarted scheduled enrollment after its only appointment is canceled',async()=>{
  await state.pool.query("INSERT INTO client_service_enrollments VALUES(20,5,2,0,7,'counseling',1,'active',7); INSERT INTO appointments VALUES(8,2,'scheduled',UTC_TIMESTAMP()+INTERVAL 1 DAY); INSERT INTO appointment_participants VALUES(8,5,'client')");
  expect((await reconcile()).statusKey).toBe('scheduled');
  await state.pool.query("UPDATE appointments SET status='canceled' WHERE id=8");
  expect((await reconcile()).statusKey).toBe('ready_to_schedule');
 });
 it('creates missing standard statuses while respecting a deliberately disabled choice',async()=>{
  await state.pool.query("DELETE FROM client_statuses WHERE agency_id=2 AND status_key IN ('current','being_seen'); UPDATE client_statuses SET is_active=0 WHERE status_key='scheduled' AND agency_id=2");
  await ensureEnrollmentStatusCatalog(2);
  const statuses=await query("SELECT status_key,is_active FROM client_statuses WHERE agency_id=2");
  expect(statuses.find(s=>s.status_key==='current').is_active).toBe(1);
  expect(statuses.find(s=>s.status_key==='scheduled').is_active).toBe(0);
  await state.pool.query("UPDATE client_statuses SET is_active=1 WHERE status_key='scheduled' AND agency_id=2");
 });
 it('serializes simultaneous reconciliation without duplicate history',async()=>{
  await state.pool.query("INSERT INTO client_service_enrollments VALUES(20,5,2,0,7,'counseling',1,'active',7)");
  const results=await Promise.all([reconcile(),reconcile()]);
  expect(results.filter(r=>r.changed)).toHaveLength(1);
  expect((await query('SELECT COUNT(*) n FROM client_status_history'))[0].n).toBe(1);
 });
});
