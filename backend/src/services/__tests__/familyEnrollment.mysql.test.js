import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {generateUniqueSixDigitClientCode} from '../../utils/clientCode.js';
const state = vi.hoisted(() => ({ pool: null, clinicalUnavailable: false,clinicalOverride:null }));
vi.mock('../../config/database.js', () => ({ default: {
 execute: (...args) => state.pool.execute(...args), getConnection: () => state.pool.getConnection()
}, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute:(...args)=>{if(state.clinicalUnavailable)throw Object.assign(new Error('Synthetic clinical store unavailable'),{status:503});return (state.clinicalOverride||state.pool).execute(...args);}, getConnection: async () => {
 if (state.clinicalUnavailable) throw new Error('Synthetic clinical store unavailable');
 // A shared-database deployment still has an available clinical connection.
 // Use a separate connection so each service retains its own transaction.
 return (state.clinicalOverride||state.pool).getConnection();
} } }));
import { mergeClients,previewClientMerge } from '../identityHygiene.service.js';
import {encryptDemographicsPayload,decryptDemographicsPayload} from '../demographicsImport.service.js';
import {encryptFamilyBilling,decryptFamilyBilling} from '../familyBillingEncryption.service.js';
import {readChartRecord} from '../clientChartRecordRead.service.js';
import { attachCaseloadIdentities, clientDuplicateReviewAgencies, linkClientChartIdentity, linkVerifiedPortalEnrollment, listLinkedClientCharts, reviewClientChartIdentity } from '../clientChartIdentity.service.js';
import { listPendingAcceptanceClients, listPendingOfficeClients } from '../clientExchange.service.js';
import { findNameDuplicateGroups } from '../clientNameDuplicate.service.js';
import User from '../../models/User.model.js';
import { enrollmentOptions } from '../guardianEnrollmentStart.service.js';
import {splitSqlStatements,stripSqlLineComments} from '../../utils/migrationSql.js';
import {ensureOriginalRevision,getRevisionSummary} from '../clinicalNoteVersion.service.js';
import { CLIENT_MERGE_FIELDS } from '../../utils/identityHygiene.js';
import {previewBulkClientProviderAssignment,applyBulkClientProviderAssignment} from '../bulkClientProviderAssignment.service.js';
import {previewPeopleMerge,applyPeopleMerge} from '../../controllers/identityHygiene.controller.js';

const reviewedMerge=async input=>mergeClients({...input,retentionReviewToken:(await previewClientMerge(input)).retentionReviewToken});
const connection = process.env.EVIDENCE_TEST_SOCKET ? { socketPath: process.env.EVIDENCE_TEST_SOCKET }
 : { host: '127.0.0.1', port: Number(process.env.EVIDENCE_TEST_MYSQL_PORT) };
describe.skipIf(!process.env.EVIDENCE_TEST_SOCKET && !process.env.EVIDENCE_TEST_MYSQL_PORT)('family enrollment SQL integration', () => {
 let admin;
 const database = `family_enrollment_${crypto.randomBytes(5).toString('hex')}`;
 beforeAll(async () => {
  admin = await mysql.createConnection({ ...connection, user: 'root', multipleStatements: true });
  await admin.query(`CREATE DATABASE ${database}`);
  state.pool = mysql.createPool({ ...connection, user: 'root', database, multipleStatements: true });
  await state.pool.query(`
   CREATE TABLE users (id INT PRIMARY KEY, first_name VARCHAR(255), last_name VARCHAR(255));
   CREATE TABLE clients (id INT PRIMARY KEY, agency_id INT, organization_id INT,
    provider_id INT, client_status_id INT, insurance_type_id INT NULL, last_activity_at TIMESTAMP NULL, enrollment_reopened_at DATETIME NULL,
    enrollment_reopened_source VARCHAR(32) NULL, ${CLIENT_MERGE_FIELDS.map(f => `${f.key} VARCHAR(255)`).join(',')});
   CREATE TABLE client_statuses (id INT PRIMARY KEY, label VARCHAR(100), status_key VARCHAR(100));
   CREATE TABLE insurance_types (
    id INT AUTO_INCREMENT PRIMARY KEY,
    agency_id INT NOT NULL,
    insurance_key VARCHAR(64) NOT NULL,
    label VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_insurance_type (agency_id, insurance_key)
   );
   CREATE TABLE client_organization_assignments(client_id INT,organization_id INT,is_primary INT,is_active INT,PRIMARY KEY(client_id,organization_id));
   CREATE TABLE client_contact_affiliations(id INT PRIMARY KEY,client_id INT,agency_contact_id INT,created_by_user_id INT,email_reminders_enabled INT,sms_reminders_enabled INT,is_active INT);
   CREATE TABLE agency_contacts(id INT PRIMARY KEY,client_id INT);
   CREATE TABLE client_guardians (id INT AUTO_INCREMENT PRIMARY KEY, client_id INT, guardian_user_id INT, relationship_type VARCHAR(32), access_enabled INT, permissions_json JSON, UNIQUE(client_id,guardian_user_id));
   CREATE TABLE intake_submissions (id INT PRIMARY KEY, client_id INT, guardian_user_id INT);
   CREATE TABLE intake_submission_clients (id INT PRIMARY KEY, client_id INT, intake_submission_id INT, bundle_pdf_path VARCHAR(255));
   CREATE TABLE intake_submission_documents (id INT PRIMARY KEY, client_id INT, intake_submission_id INT, signed_pdf_path VARCHAR(255));
   CREATE TABLE client_phi_documents (id INT PRIMARY KEY, client_id INT, storage_path VARCHAR(255));
   CREATE TABLE co_guardian_invite_clients (invite_id INT, client_id INT, PRIMARY KEY(invite_id,client_id));
   CREATE TABLE client_guardian_intake_profiles (id INT PRIMARY KEY, client_id INT UNIQUE, profile_encrypted TEXT);
   CREATE TABLE client_status_history (id INT AUTO_INCREMENT PRIMARY KEY, client_id INT, changed_by_user_id INT, field_changed VARCHAR(64), from_value TEXT, to_value TEXT, note TEXT);
   CREATE TABLE clinical_notes (id INT PRIMARY KEY,agency_id INT,client_id INT,provider_signed_at DATETIME NULL,is_deleted TINYINT NOT NULL DEFAULT 0);
   CREATE TABLE agencies (id INT PRIMARY KEY, name VARCHAR(255), slug VARCHAR(255), organization_type VARCHAR(32) DEFAULT 'agency', public_availability_enabled INT DEFAULT 0, feature_flags JSON, is_active INT DEFAULT 1, is_archived INT DEFAULT 0);
   CREATE TABLE agency_public_service_types (agency_id INT, service_type VARCHAR(32), is_enabled INT DEFAULT 0);
   CREATE TABLE user_agencies (user_id INT, agency_id INT, is_active INT DEFAULT 1);
   CREATE TABLE intake_links (id INT PRIMARY KEY, master_channel VARCHAR(32), organization_id INT, language_code VARCHAR(3), scope_type VARCHAR(32), form_type VARCHAR(32), inherits_school_master INT DEFAULT 0, is_school_master INT DEFAULT 0, is_office_master INT DEFAULT 0, is_active INT DEFAULT 1);
   CREATE TABLE agency_office_intake_masters (agency_id INT, published_intake_link_id INT);
   CREATE TABLE agency_channel_intake_masters (agency_id INT, channel VARCHAR(32), published_intake_link_id INT);
   CREATE TABLE agency_schools (agency_id INT, school_organization_id INT, is_active INT);
   CREATE TABLE organization_affiliations (agency_id INT, organization_id INT, is_active INT);
   INSERT INTO users VALUES(8,'Synthetic','Parent A'),(9,'Synthetic','Parent B'),(40,'Synthetic','Support Actor');
   INSERT INTO agencies(id,name) VALUES (450,'Demo'),(451,'Demo school'),(2,'Other agency');
   INSERT INTO user_agencies(user_id,agency_id) VALUES (8,450);
   INSERT INTO intake_links (id,organization_id,language_code,scope_type,form_type,inherits_school_master,is_active) VALUES
    (10,450,'en','agency','intake',0,1),(11,451,'es','school','intake',1,1),(12,2,'en','agency','intake',0,1),(13,450,'en','agency','intake',0,1),(14,451,'en','school','intake',1,0);
   INSERT INTO agency_office_intake_masters VALUES (450,10),(2,12);
   INSERT INTO agency_schools VALUES (450,451,1);
  `);
  const lifecycleMigration = await readFile(new URL('../../../../database/migrations/1203_role_based_client_lifecycle_status.sql', import.meta.url), 'utf8');
  await state.pool.query(lifecycleMigration.match(/CREATE TABLE IF NOT EXISTS client_year_dispositions[\s\S]+?;/)[0]);
  await state.pool.query(await readFile(new URL('../../../../database/migrations/1823_sequential_client_identifiers.sql',import.meta.url),'utf8'));
  await state.pool.query(await readFile(new URL('../../../../database/migrations/1858_client_chart_identity_members.sql',import.meta.url),'utf8'));
  await state.pool.query(`
    ALTER TABLE clients ADD source VARCHAR(64), ADD client_type VARCHAR(32), ADD submission_date DATE,
      ADD created_at DATETIME DEFAULT CURRENT_TIMESTAMP, ADD email VARCHAR(255),
      ADD is_demo INT DEFAULT 0, ADD created_via_dev_fill INT DEFAULT 0,
      ADD adaptive_intake_meta_json JSON, ADD intake_preferences_json JSON;
    ALTER TABLE users ADD email VARCHAR(255), ADD personal_email VARCHAR(255), ADD work_email VARCHAR(255);
    ALTER TABLE users ADD is_active BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE clients ADD updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
    CREATE TABLE office_client_assignment_events (id INT PRIMARY KEY, agency_id INT, client_id INT,
      provider_user_id INT, assigned_by_user_id INT, assigned_at DATETIME, exchanged_at DATETIME,
      marked_current_at DATETIME, ended_at DATETIME, exchange_listing_id INT);
    INSERT INTO client_statuses VALUES (1, 'Current', 'current');
  `);
  // Use the real table definitions while keeping this disposable fixture free
  // from migration backfills and production credentials.
  for (const file of ['259_client_multi_provider_assignments.sql','1681_client_service_enrollments.sql']) {
   const migration=await readFile(new URL('../../../../database/migrations/'+file,import.meta.url),'utf8');
   const create=migration.match(/CREATE TABLE IF NOT EXISTS [\s\S]*?;/)?.[0];
   if(!create)throw new Error('Assignment fixture DDL is required.');
   await state.pool.query(create);
  }
  await state.pool.query("ALTER TABLE client_service_enrollments ADD service_status VARCHAR(30) DEFAULT 'active'");
  vi.stubEnv('CLIENT_PHI_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,17).toString('base64'));
  vi.stubEnv('FAMILY_BILLING_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,18).toString('base64'));
  await state.pool.query(`
    ALTER TABLE clients ADD onboarding_docs_json JSON,ADD demographics_phi_enc JSON,ADD billing_insurance_payload JSON,
      ADD updated_by_user_id INT,ADD service_day VARCHAR(20),ADD roi_expires_at DATE,ADD primary_insurer_name VARCHAR(255),ADD compliance_archived_at DATETIME;
    ALTER TABLE client_phi_documents ADD agency_id INT DEFAULT 450,ADD is_encrypted INT DEFAULT 0,ADD document_type VARCHAR(80),ADD original_name VARCHAR(255);
    ALTER TABLE client_provider_assignments ADD is_primary BOOLEAN DEFAULT 0;
    CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_primary BOOLEAN DEFAULT 1,is_active BOOLEAN DEFAULT 1,PRIMARY KEY(client_id,agency_id));
    CREATE TABLE client_intake_note_drafts(id INT PRIMARY KEY,client_id INT,agency_id INT,status VARCHAR(30),note_body_enc TEXT);
    CREATE TABLE clinical_treatment_plans(id INT PRIMARY KEY,agency_id INT,client_id INT,status VARCHAR(30),source_tool_id VARCHAR(100),created_at DATETIME DEFAULT CURRENT_TIMESTAMP,created_by_user_id INT NULL,title VARCHAR(255) NULL);
    CREATE TABLE referral_packet_upload_drafts(id INT PRIMARY KEY,agency_id INT,created_client_id INT);
    CREATE TABLE tasks(id INT PRIMARY KEY,assigned_to_agency_id INT,metadata JSON,updated_at DATETIME);
    CREATE TABLE client_schedule_termination_jobs(id INT PRIMARY KEY,client_id INT,completed_at DATETIME);
    INSERT INTO client_statuses VALUES(2,'Being Seen','being_seen');
  `);
  await state.pool.query(await readFile(new URL('../../../../database/migrations/1828_client_chart_import_records.sql',import.meta.url),'utf8'));
  const aadMigration=await readFile(new URL('../../../../database/migrations/1911_school_client_reconciliation_document_context.sql',import.meta.url),'utf8');
  await state.pool.query(aadMigration);await state.pool.query(aadMigration);
  await state.pool.query(`ALTER TABLE client_service_enrollments ADD ended_at DATETIME,ADD closure_reason VARCHAR(40),ADD client_end_reason VARCHAR(500);
   CREATE TABLE provider_school_assignments(id INT AUTO_INCREMENT PRIMARY KEY,provider_user_id INT,school_organization_id INT,day_of_week VARCHAR(20),slots_total INT,slots_available INT,is_active BOOLEAN DEFAULT 1);
   CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,client_id INT,provider_user_id INT,start_at DATETIME,status VARCHAR(32),business_type VARCHAR(32));
   CREATE TABLE appointment_participants(appointment_id INT,client_id INT,role VARCHAR(20));`);
  const historyDDL=(await readFile(new URL('../../../../database/migrations/1821_client_reenrollment_packages.sql',import.meta.url),'utf8')).match(/CREATE TABLE client_service_provider_history[\s\S]*?;/)[0];
  await state.pool.query(historyDDL);
  const yearsDDL=(await readFile(new URL('../../../../database/migrations/1205_client_school_years.sql',import.meta.url),'utf8')).match(/CREATE TABLE IF NOT EXISTS client_school_years[\s\S]*?;/)[0];await state.pool.query(yearsDDL);


  await state.pool.query("ALTER TABLE client_guardians ADD relationship_title VARCHAR(100)");
  await state.pool.query(await readFile(new URL('../../../../database/migrations/1910_client_merge_operations.sql',import.meta.url),'utf8'));
  const clientUploadDDL=await readFile(new URL('../../../../database/migrations/127_bulk_client_upload_foundation.sql',import.meta.url),'utf8');
  await state.pool.query(clientUploadDDL.match(/CREATE TABLE IF NOT EXISTS paperwork_statuses[\s\S]*?;/)[0]);
  await state.pool.query(clientUploadDDL.match(/CREATE TABLE IF NOT EXISTS insurance_types[\s\S]*?;/)[0]);
  await state.pool.query('ALTER TABLE clients ADD insurance_type_id INT NULL REFERENCES insurance_types(id)');
  await state.pool.query(await readFile(new URL('../../../../database/migrations/273_create_client_paperwork_items.sql',import.meta.url),'utf8'));
  for(const file of ['540_client_school_staff_roi_access.sql','542_client_school_staff_roi_access_add_docs_level.sql','549_client_school_staff_roi_access_add_limited_level.sql'])
   await state.pool.query(await readFile(new URL('../../../../database/migrations/'+file,import.meta.url),'utf8'));
  await state.pool.query(`ALTER TABLE appointments ADD learning_context_json JSON;
   CREATE TABLE clinical_claims(id INT PRIMARY KEY,client_id INT,agency_id INT);
   CREATE TABLE school_schedule_appointment_links(appointment_id INT PRIMARY KEY,client_id INT,agency_id INT);
   CREATE TRIGGER preserve_school_link_identity BEFORE UPDATE ON school_schedule_appointment_links FOR EACH ROW
    BEGIN IF NEW.client_id<>OLD.client_id THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic immutable appointment identity'; END IF; END;`);
  await state.pool.query(`ALTER TABLE clients ADD paperwork_status_id INT,ADD paperwork_received_at DATETIME;
   CREATE TABLE client_paperwork_history(id INT PRIMARY KEY,client_id INT,paperwork_status_id INT,note TEXT,changed_by_user_id INT);
   INSERT INTO paperwork_statuses(id,agency_id,status_key,label) VALUES
    (1,450,'roi','ROI'),(2,450,'new_insurance','Insurance'),(3,450,'renewal','Renewal'),(4,450,'completed','Completed'),(5,450,'new_docs','New documents'),(99,2,'roi','Other agency ROI');`);
 });
 beforeEach(async () => {
  state.clinicalUnavailable = false;state.clinicalOverride=null;
  await state.pool.query('DELETE FROM client_school_staff_roi_access;DELETE FROM school_schedule_appointment_links;DELETE FROM clinical_claims');
  await state.pool.query('DELETE FROM client_paperwork_items;DELETE FROM client_paperwork_history');
  await state.pool.query("UPDATE client_identifier_sequences SET last_number=99999 WHERE sequence_key='client'");
  for (const table of ['client_year_dispositions','client_merge_operations','client_school_years','provider_school_assignments','appointments','appointment_participants','client_service_provider_history','client_chart_import_records','client_intake_note_drafts','clinical_treatment_plans','client_agency_assignments','referral_packet_upload_drafts','tasks','client_service_enrollments','client_provider_assignments','office_client_assignment_events','client_organization_assignments','client_contact_affiliations','agency_contacts','clients','client_guardians','intake_submissions','intake_submission_clients','intake_submission_documents','client_phi_documents','co_guardian_invite_clients','client_guardian_intake_profiles','client_status_history','clinical_notes']) await state.pool.query(`DELETE FROM ${table}`);
  await state.pool.query(`
   INSERT INTO clients (id,agency_id,full_name,date_of_birth,status,identifier_code) VALUES (1,450,'Synthetic Child','2015-01-01','PACKET','100001'),(2,450,'Synthetic Child','2015-01-01','PACKET','100002');
   INSERT INTO client_guardians (client_id,guardian_user_id,relationship_type,access_enabled,permissions_json) VALUES (1,8,'guardian',1,'{}'),(2,8,'guardian',1,'{}'),(2,9,'guardian',1,'{}');
   INSERT INTO intake_submissions VALUES (101,1,8),(102,2,8),(103,2,9);
   INSERT INTO intake_submission_clients VALUES (1,1,101,'a-original.pdf'),(2,2,102,'a-repeat.pdf'),(3,2,103,'b-private.pdf');
   INSERT INTO intake_submission_documents VALUES (1,2,102,'a-signed.pdf'),(2,2,103,'b-signed.pdf');
   INSERT INTO client_phi_documents(id,client_id,storage_path) VALUES (1,2,'signed-original.pdf');
   INSERT INTO co_guardian_invite_clients VALUES (18,1),(18,2),(19,2);
   INSERT INTO client_guardian_intake_profiles VALUES (1,2,'encrypted-snapshot');
  `);
 });
 afterAll(async () => {
  if (state.pool) await state.pool.end();
  if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${database}`); await admin.end(); }
  vi.unstubAllEnvs();
 });
 it('groups future verified family enrollment charts without expanding either agency’s access', async()=>{
  await state.pool.query(`UPDATE clients SET agency_id=2 WHERE id=2;
    INSERT INTO clients(id,agency_id,full_name,date_of_birth,status,identifier_code) VALUES(3,2,'Synthetic Sibling','2015-01-01','PACKET','100003');
    INSERT INTO client_guardians (client_id,guardian_user_id,relationship_type,access_enabled,permissions_json) VALUES(3,8,'guardian',1,'{}');`);
  await expect(linkVerifiedPortalEnrollment({userId:8,clientId:1,agencyId:450},state.pool)).resolves.toBe(true);
  const [members]=await state.pool.query('SELECT client_id,identity_id FROM client_chart_identity_members WHERE client_id IN (1,2,3) ORDER BY client_id');
  expect(members.map(member=>member.client_id)).toEqual([1,2]);
  expect(members[0].identity_id).toBe(members[1].identity_id);
  const [permissions]=await state.pool.query('SELECT id,agency_id FROM clients WHERE id IN (1,2) ORDER BY id');
  expect(permissions).toEqual([{id:1,agency_id:450},{id:2,agency_id:2}]);
  await state.pool.query('DELETE FROM client_chart_identity_members WHERE client_id IN (1,2,3)');
 });
 it('finds cross-agency duplicates within the reviewer scope and links the charts without moving either agency’s records', async () => {
  await state.pool.execute('UPDATE clients SET agency_id=2 WHERE id=2');
  const actor = { id: 40, role: 'super_admin' };
  const agencyIds = (await clientDuplicateReviewAgencies(actor)).map(agency => agency.id);
  const all = await findNameDuplicateGroups({ agencyIds });
  expect(all.groups[0].members.map(row => row.agency_id)).toEqual([450, 2]);
  const filtered = await findNameDuplicateGroups({ agencyIds, agencyId: 450 });
  expect(filtered.groups[0].members.map(row => row.id)).toEqual([1, 2]);
  expect((await findNameDuplicateGroups({ agencyIds: [450] })).groupCount).toBe(0);
  const getAgencies = vi.spyOn(User, 'getAgencies').mockResolvedValue([{ id: 450 }, { id: 2, is_platform_access_only: 1 }]);
  try {
    await expect(reviewClientChartIdentity({ id: 30, role: 'admin' }, 1, [2])).rejects.toHaveProperty('status', 403);
  } finally {
    getAgencies.mockRestore();
  }

  const review = await reviewClientChartIdentity(actor, 1, [2]);
  expect(review.crossAgency).toBe(true);
  await linkClientChartIdentity({ review, actorUserId: actor.id });
  await linkClientChartIdentity({ review, actorUserId: actor.id });
  expect((await findNameDuplicateGroups({ agencyIds })).groupCount).toBe(0);
  expect(await listLinkedClientCharts(actor, 1)).toEqual([{ id: 2, agencyId: 2, agencyName: 'Other agency', agencySlug: null }]);
  const [documents] = await state.pool.query('SELECT client_id FROM client_phi_documents');
  expect(documents).toEqual([{ client_id: 2 }]);
  const [events] = await state.pool.query('SELECT client_id,changed_by_user_id FROM client_status_history ORDER BY client_id');
  expect(events).toEqual([{ client_id: 1, changed_by_user_id: 40 }, { client_id: 2, changed_by_user_id: 40 }]);
 });
 it('requires all existing linked charts before combining identity sets', async () => {
  await state.pool.query(`
    UPDATE clients SET agency_id = 2 WHERE id = 2;
    INSERT INTO clients (id, agency_id, full_name, date_of_birth, status) VALUES
      (3,450,'Synthetic Child','2015-01-01','PACKET'),(4,2,'Synthetic Child','2015-01-01','PACKET');
  `);
  const actor = { id: 40, role: 'super_admin' };
  for (const [first, second] of [[1, 2], [3, 4]]) {
   await linkClientChartIdentity({ review: await reviewClientChartIdentity(actor, first, [second]), actorUserId: actor.id });
  }
  await expect(reviewClientChartIdentity(actor, 1, [3, 4])).rejects.toMatchObject({ status: 409 });
  await linkClientChartIdentity({ review: await reviewClientChartIdentity(actor, 1, [2, 3, 4]), actorUserId: actor.id });
  const assigned = await attachCaseloadIdentities([{ id: 1 }, { id: 4 }, { id: 99 }]);
  expect(assigned[0].caseload_identity).toBeTruthy();
  expect(assigned[1].caseload_identity).toBe(assigned[0].caseload_identity);
  expect(assigned[2]).toEqual({ id: 99 });
  const [[audit]] = await state.pool.query("SELECT COUNT(*) AS total FROM client_status_history WHERE field_changed='linked_client_identity' AND from_value IS NOT NULL");
  expect(audit.total).toBe(2);
 });
 it('only queues pending enrollments, classifies demos, and clears active or accepted records', async () => {
  await state.pool.query(`
    INSERT INTO insurance_types(id, agency_id, insurance_key, label) VALUES (1,450,'fixture','Synthetic coverage');
    UPDATE clients SET insurance_type_id=1 WHERE id=1;
    UPDATE clients SET client_type='clinical', source='PUBLIC_OFFICE_INTAKE' WHERE id IN (1,2);
    UPDATE clients SET is_demo=1 WHERE id=2;
    INSERT INTO clients (id, agency_id, client_type, status, client_status_id, provider_id) VALUES
      (3,450,'clinical','PENDING_REVIEW',1,NULL),
      (4,450,'school','PACKET',NULL,8),
      (5,450,'school','ACTIVE',NULL,8),
      (6,2,'clinical','PENDING_REVIEW',NULL,NULL),
      (7,450,'clinical','PACKET',NULL,8);
    INSERT INTO office_client_assignment_events (id, agency_id, client_id, provider_user_id, assigned_at, marked_current_at) VALUES
      (1,450,4,8,NOW(),NULL), (2,450,5,8,NOW(),NULL), (3,450,7,8,NOW(),NOW());
  `);
  const queue = await listPendingOfficeClients({ agencyId: 450, includeSchool: true });
  expect(queue.find(row => row.id === 1)?.insuranceLabel).toBe('Synthetic coverage');
  expect(queue.find(row => row.id === 2)?.insuranceLabel).toBeNull();
  expect(queue.map(({ id, isDemo }) => ({ id, isDemo })).sort((a,b) => a.id-b.id))
    .toEqual([{ id: 1, isDemo: false }, { id: 2, isDemo: true }]);
  const referred = await listPendingAcceptanceClients({ agencyId: 450 });
  expect(referred.map(row => row.id)).toEqual([4]);
 });
 it('seeds only the requested agencies with inactive 90837 fee terms', async () => {
  await state.pool.query(`
    ALTER TABLE agencies ADD portal_url VARCHAR(255);
    INSERT INTO agencies (id, name, slug) VALUES (31,'ITSCO','itsco'),(32,'NLU','nlu'),(33,'Inner Strength','tisi');
    CREATE TABLE booking_cancellation_policies (agency_id INT, name VARCHAR(200), description TEXT, scope_level VARCHAR(30),
      business_type VARCHAR(40), service_code VARCHAR(15), notice_hours INT, late_fee_cents INT,
      no_show_fee_cents INT, is_active INT);
  `);
  const migration = await readFile(new URL('../../../../database/migrations/1859_counseling_attendance_policy_drafts.sql', import.meta.url), 'utf8');
  await state.pool.query(migration);
  await state.pool.query(migration);
  const [rows] = await state.pool.query('SELECT agency_id, is_active, service_code, late_fee_cents, no_show_fee_cents FROM booking_cancellation_policies ORDER BY agency_id');
  expect(rows).toEqual([31,32,33].map(agency_id => ({
    agency_id, is_active: 0, service_code: '90837', late_fee_cents: 8000, no_show_fee_cents: 10000
  })));
  await state.pool.query(await readFile(new URL('../../../../database/migrations/1860_client_after_hours_self_pay_requests.sql', import.meta.url), 'utf8'));
  await state.pool.query('DROP TABLE client_after_hours_self_pay_requests, booking_cancellation_policies');
 });
 it('reserves distinct sequential six-digit numbers concurrently and skips existing legacy identifiers',async()=>{
  const codes=await Promise.all(Array.from({length:20},()=>generateUniqueSixDigitClientCode({agencyId:450},state.pool)));
  expect(new Set(codes).size).toBe(20);
  expect(codes.sort()).toEqual(Array.from({length:20},(_,index)=>String(index===0?100000:100002+index)));
 });
 it('stops at six-digit exhaustion without wrapping into existing identifiers',async()=>{
  await state.pool.query("UPDATE client_identifier_sequences SET last_number=999999 WHERE sequence_key='client'");
  await expect(generateUniqueSixDigitClientCode({agencyId:450},state.pool)).rejects.toThrow('All six-digit client numbers');
 });
 it('offers only published active forms in the guardian’s agencies, excluding personal or foreign links', async () => {
  const deps = { db: state.pool, users: { findById: async () => ({ id: 8, role: 'client_guardian', email: 'parent@example.test' }) } };
  const result = await enrollmentOptions({ id: 8, role: 'client_guardian' }, deps);
  expect(result.options.map(o => o.id)).toEqual([10,11]);
 });
 it('blocks merging or linking charts with conflicting birth dates even when their names match', async () => {
  await state.pool.query("UPDATE clients SET date_of_birth='2015-01-02' WHERE id=2");
  await expect(reviewedMerge({ keepId: 1, sourceIds: [2], actorUserId: 40 })).rejects.toThrow('same legal name and birth date');
  const [[document]] = await state.pool.query('SELECT client_id FROM intake_submission_documents WHERE id=1');
  expect(document.client_id).toBe(2);
  await state.pool.query("UPDATE clients SET agency_id=2, date_of_birth='2015-01-01' WHERE id=2");
  const actor = { id: 40, role: 'super_admin' };
  const review = await reviewClientChartIdentity(actor, 1, [2]);
  await state.pool.query("UPDATE clients SET date_of_birth='2015-01-02' WHERE id=2");
  await expect(linkClientChartIdentity({ review, actorUserId: 40 })).rejects.toHaveProperty('status', 409);
  const [[history]] = await state.pool.query("SELECT COUNT(*) AS n FROM client_status_history");
  expect(history.n).toBe(0);
 });
 it('merges a repeated enrollment and preserves both parents, every signed copy, pending invites, and audit', async () => {
  await reviewedMerge({ keepId: 1, sourceIds: [2], actorUserId: 40 });
  const [links] = await state.pool.query('SELECT client_id,guardian_user_id FROM client_guardians ORDER BY guardian_user_id');
  expect(links).toEqual([{ client_id: 1, guardian_user_id: 8 }, { client_id: 1, guardian_user_id: 9 }]);
  const [copies] = await state.pool.query('SELECT s.guardian_user_id, c.bundle_pdf_path FROM intake_submissions s JOIN intake_submission_clients c ON c.intake_submission_id=s.id WHERE c.client_id=1 ORDER BY s.id');
  expect(copies).toEqual([{ guardian_user_id: 8, bundle_pdf_path: 'a-original.pdf' }, { guardian_user_id: 8, bundle_pdf_path: 'a-repeat.pdf' }, { guardian_user_id: 9, bundle_pdf_path: 'b-private.pdf' }]);
  const [[archived]] = await state.pool.query('SELECT status FROM clients WHERE id=2');expect(archived.status).toBe('ARCHIVED');
  const [invites] = await state.pool.query('SELECT * FROM co_guardian_invite_clients ORDER BY invite_id');expect(invites).toEqual([{ invite_id: 18, client_id: 1 },{ invite_id: 19, client_id: 1 }]);
  const [[profile]] = await state.pool.query('SELECT client_id,profile_encrypted FROM client_guardian_intake_profiles');expect(profile).toEqual({ client_id: 1, profile_encrypted: 'encrypted-snapshot' });
  const [[audit]] = await state.pool.query('SELECT changed_by_user_id,to_value FROM client_status_history');expect(audit).toEqual({ changed_by_user_id: 40, to_value: '1' });
 });
 it('routes same-agency signed charts to the real merge review without silently linking them',async()=>{
  await state.pool.execute("INSERT INTO clinical_notes(id,agency_id,client_id,provider_signed_at) VALUES(99,450,2,'2026-12-01')");
  const review=await reviewClientChartIdentity({id:40,role:'super_admin'},1,[2]);expect(review).toMatchObject({crossAgency:false,preserveClinicalCharts:false});
  await expect(linkClientChartIdentity({review,actorUserId:40})).rejects.toMatchObject({status:409});
  expect((await state.pool.query('SELECT client_id FROM clinical_notes WHERE id=99'))[0][0].client_id).toBe(2);
  expect((await state.pool.query('SELECT COUNT(*) AS n FROM client_chart_identity_members'))[0][0].n).toBe(0);
 });
 it('rejects stale retention review after a document arrives',async()=>{
  const token=(await previewClientMerge({keepId:1,sourceIds:[2]})).retentionReviewToken;
  await state.pool.query("INSERT INTO client_phi_documents(id,client_id,storage_path) VALUES(9,2,'new-signed.pdf')");
  await expect(mergeClients({keepId:1,sourceIds:[2],actorUserId:40,retentionReviewToken:token})).rejects.toThrow('Reopen the comparison');
 });
 it('rolls back the whole merge on a guardian-permission conflict', async () => {
  await state.pool.query('UPDATE client_guardians SET access_enabled=0 WHERE client_id=2 AND guardian_user_id=8');
  await expect(reviewedMerge({ keepId: 1, sourceIds: [2], actorUserId: 40 })).rejects.toThrow('Guardian access differs');
  const [[client]] = await state.pool.query('SELECT status,identifier_code FROM clients WHERE id=2');expect(client).toEqual({ status: 'PACKET', identifier_code: '100002' });
  const [[copy]] = await state.pool.query('SELECT client_id FROM intake_submissions WHERE id=102');expect(copy.client_id).toBe(2);
  const [[audit]] = await state.pool.query('SELECT COUNT(*) AS n FROM client_status_history');expect(audit.n).toBe(0);
 });
 it('rolls back source archival and documents when clients belong to different agencies', async () => {
  await state.pool.query('UPDATE clients SET agency_id=2 WHERE id=2');
  await expect(reviewedMerge({ keepId: 1, sourceIds: [2], actorUserId: 40 })).rejects.toThrow('different agencies');
  const [[client]] = await state.pool.query('SELECT status FROM clients WHERE id=2');expect(client.status).toBe('PACKET');
 });
 it('preserves enrollment, source identity and signed records when signature-history storage is unavailable', async () => {
  await state.pool.query("INSERT INTO clinical_notes(id,agency_id,client_id,provider_signed_at,is_deleted) VALUES(7,450,2,'2026-10-01 12:00:00',1)");
  await expect(reviewedMerge({ keepId: 1, sourceIds: [2], actorUserId: 40 })).rejects.toHaveProperty('status', 503);
  const [[client]] = await state.pool.query('SELECT status,identifier_code FROM clients WHERE id=2');expect(client).toEqual({status:'PACKET',identifier_code:'100002'});
  const [[copy]] = await state.pool.query('SELECT client_id,signed_pdf_path FROM intake_submission_documents WHERE id=1');expect(copy).toEqual({client_id:2,signed_pdf_path:'a-signed.pdf'});
  const [[note]] = await state.pool.query('SELECT client_id,is_deleted FROM clinical_notes WHERE id=7');expect(note).toEqual({client_id:2,is_deleted:1});
  const [[audit]] = await state.pool.query('SELECT COUNT(*) AS n FROM client_status_history');expect(audit.n).toBe(0);
 });
 it('fails closed without modifying enrollment when clinical storage is genuinely unavailable', async () => {
  state.clinicalUnavailable = true;
  await expect(reviewedMerge({ keepId: 1, sourceIds: [2], actorUserId: 40 })).rejects.toHaveProperty('status', 503);
  const [[client]] = await state.pool.query('SELECT status,identifier_code FROM clients WHERE id=2');expect(client).toEqual({status:'PACKET',identifier_code:'100002'});
  const [[copy]] = await state.pool.query('SELECT client_id FROM intake_submissions WHERE id=102');expect(copy.client_id).toBe(2);
  const [[audit]] = await state.pool.query('SELECT COUNT(*) AS n FROM client_status_history');expect(audit.n).toBe(0);
 });

 async function schoolPair(){
  await state.pool.query(`UPDATE agencies SET organization_type='school' WHERE id=451;UPDATE clients SET full_name='SamRiv',initials='SamRiv',date_of_birth=NULL,client_type='school',organization_id=451,
    provider_id=8,service_day='Tuesday',client_status_id=2,status='ACTIVE',submission_date='2025-10-03',created_at='2025-10-03',roi_expires_at='2025-10-03' WHERE id=1;
   UPDATE clients SET full_name='Samuel Rivera',initials='Sam Riv',date_of_birth='2016-07-16',client_type='school',organization_id=451,
    provider_id=NULL,client_status_id=1,status='ACTIVE',submission_date='2026-11-27',created_at='2026-11-27',roi_expires_at='2030-01-01' WHERE id=2;
   INSERT INTO client_agency_assignments(client_id,agency_id) VALUES(1,450),(2,450);
   INSERT INTO client_organization_assignments VALUES(1,451,1,1),(2,451,1,1);
   INSERT INTO client_school_years(client_id,agency_id,school_year) VALUES(1,450,'2025-2026'),(1,450,'2026-2027'),(2,450,'2026-2027');
   INSERT INTO client_provider_assignments(id,client_id,organization_id,provider_user_id,service_day,is_active,is_primary) VALUES(77,1,451,8,'Tuesday',1,1);
   INSERT INTO client_service_enrollments(id,client_id,agency_id,service_kind,provider_user_id,organization_id,is_active,label) VALUES(88,1,450,'counseling',8,451,1,'Counseling');
   INSERT INTO client_intake_note_drafts VALUES(91,2,450,'draft','Original imported intake');
   INSERT INTO clinical_treatment_plans(id,agency_id,client_id,status,source_tool_id) VALUES(92,450,2,'draft','client_records_import:fixture');
   UPDATE client_phi_documents SET is_encrypted=1,document_type='private_client_medical_history',original_name='Original history.pdf' WHERE id=1;
   INSERT INTO referral_packet_upload_drafts VALUES(93,450,2);
   INSERT INTO tasks VALUES(94,450,JSON_OBJECT('clientId',2,'agencyId',450,'kind','records_import'),NOW());`);
  await state.pool.execute('UPDATE clients SET onboarding_docs_json=? WHERE id=1',[JSON.stringify({recordsImport:{status:'pending'},paperProcessing:{documentId:555,consent:'original-school-record'}})]);
  await state.pool.execute('UPDATE clients SET onboarding_docs_json=?,demographics_phi_enc=?,billing_insurance_payload=? WHERE id=2',[
   JSON.stringify({recordsImport:{status:'complete',revision:4,completedAt:'2026-11-27T12:00:00Z',selectedSections:['demographics','intake','plan']}}),
   JSON.stringify(encryptDemographicsPayload({fullName:'Samuel Rivera',dateOfBirth:'2016-07-16'})),
   encryptFamilyBilling({primary:{insurerName:'Synthetic insurer',memberId:'fixture-only'},patient:{}},'client-insurance:450:2')]);
  const payload=encryptDemographicsPayload({context:'450:2:plan_source_92:0',value:{text:'Original imported plan'}});
  await state.pool.execute('INSERT INTO client_chart_import_records(agency_id,client_id,section_key,owner_user_id,payload_enc,updated_by_user_id) VALUES(450,2,?,0,?,40)',['plan_source_92',JSON.stringify(payload)]);
 }
 const schoolPreview=(keepId,schoolUpdateSourceId)=>previewClientMerge({keepId,sourceIds:[keepId===1?2:1],schoolReconciliation:true,schoolUpdateSourceId});
 const schoolMerge=(keepId,preview,schoolUpdateSourceId)=>mergeClients({retentionReviewToken:preview.retentionReviewToken,keepId,sourceIds:[keepId===1?2:1],actorUserId:40,schoolReconciliation:true,confirmSchoolIdentity:true,schoolPreviewToken:preview.schoolReconciliation.previewToken,schoolUpdateSourceId});
 it('persists reviewed school year, lifecycle and identifier choices from the other chart', async()=>{
  await schoolPair();
  await state.pool.query("UPDATE clients SET school_year=IF(id=1,'2025-2026','2026-2027'),grade=IF(id=1,'6th','7th')");
  const fieldChoices={school_year:2,status:2,identifier_code:2,grade:1,date_of_birth:2};
  const preview=await previewClientMerge({keepId:1,sourceIds:[2],schoolReconciliation:true,fieldChoices});
  expect(preview.fields.find(field=>field.key==='date_of_birth')).toMatchObject({chosenSourceId:2,chosenValue:'2016-07-16'});
  expect(preview.fields.find(field=>field.key==='status').displayValues).toEqual({1:'Being Seen',2:'Current'});
  await mergeClients({keepId:1,sourceIds:[2],actorUserId:40,schoolReconciliation:true,confirmSchoolIdentity:true,
    schoolPreviewToken:preview.schoolReconciliation.previewToken,retentionReviewToken:preview.retentionReviewToken,fieldChoices});
  const [[saved]]=await state.pool.query('SELECT client_status_id,provider_id,service_day,school_year,grade,identifier_code FROM clients WHERE id=1');
  expect(saved).toEqual({client_status_id:1,provider_id:8,service_day:'Tuesday',school_year:'2026-2027',grade:'6th',identifier_code:'100002'});
 });
 it('recognizes school charts at the API boundary without a browser flag and accepts the same full name with one verified DOB',async()=>{
  await schoolPair();await state.pool.query("UPDATE clients SET full_name='Samuel Rivera',client_type=NULL");
  const agencies=vi.spyOn(User,'getAgencies').mockResolvedValue([{id:450}]);
  const req={baseUrl:'/api/clients',query:{},user:{id:40,role:'support'},body:{keepId:1,sourceIds:[2]}};
  const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();
  try{
   await previewPeopleMerge(req,res,next);expect(next).not.toHaveBeenCalled();
   const preview=res.json.mock.calls[0][0];expect(preview.schoolReconciliation.identity).toMatchObject({kind:'legal_name_and_school',birthDate:'2016-07-16',requiresSourceVerification:true});
   req.body={...req.body,confirmSchoolIdentity:true,schoolPreviewToken:preview.schoolReconciliation.previewToken,retentionReviewToken:preview.retentionReviewToken};res.json.mockClear();
   await applyPeopleMerge(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0]).toMatchObject({ok:true,result:{keepId:1}});
  }finally{agencies.mockRestore();}
 });
 it.each([1,2])('previews the required appointment keeper %s and preserves immutable appointment links when it is retained',async keepId=>{
  await schoolPair();await state.pool.execute('INSERT INTO school_schedule_appointment_links VALUES(10,?,450)',[keepId]);
  const wrong=await schoolPreview(keepId===1?2:1);expect(wrong.schoolReconciliation.keeper).toMatchObject({requiredKeepId:keepId,blocked:false});
  await expect(schoolMerge(keepId===1?2:1,wrong)).rejects.toMatchObject({status:409});
  await schoolMerge(keepId,await schoolPreview(keepId));
  expect((await state.pool.query('SELECT client_id FROM school_schedule_appointment_links'))[0]).toEqual([{client_id:keepId}]);
  const [[chart]]=await state.pool.query('SELECT full_name,client_status_id FROM clients WHERE id=?',[keepId]);expect(chart).toEqual({full_name:'Samuel Rivera',client_status_id:2});
 });
 it('previews and blocks evidence on both charts without changing or discarding either original',async()=>{
  await schoolPair();await state.pool.query('INSERT INTO school_schedule_appointment_links VALUES(10,1,450),(11,2,450)');
  const preview=await schoolPreview(1);expect(preview.schoolReconciliation.keeper.blocked).toBe(true);
  await expect(schoolMerge(1,preview)).rejects.toMatchObject({status:409});
  expect((await state.pool.query('SELECT client_id FROM school_schedule_appointment_links ORDER BY appointment_id'))[0]).toEqual([{client_id:1},{client_id:2}]);
 });
 it('keeps the chart containing clinical claims and retains each original claim identity',async()=>{
  await schoolPair();await state.pool.query('INSERT INTO clinical_claims VALUES(10,2,450)');
  const preview=await schoolPreview(2);expect(preview.schoolReconciliation.keeper.requiredKeepId).toBe(2);
  await schoolMerge(2,preview);expect((await state.pool.query('SELECT * FROM clinical_claims'))[0]).toEqual([{id:10,client_id:2,agency_id:450}]);
 });
 it('offers and applies an explicitly verified school chart link when both charts have immutable evidence',async()=>{
  await schoolPair();await state.pool.query('INSERT INTO school_schedule_appointment_links VALUES(10,1,450),(11,2,450)');
  const agencies=vi.spyOn(User,'getAgencies').mockResolvedValue([{id:450}]);
  const req={baseUrl:'/api/clients',query:{},user:{id:40,role:'support'},body:{keepId:1,sourceIds:[2]}};
  const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();
  try{
   await previewPeopleMerge(req,res,next);expect(next).not.toHaveBeenCalled();const preview=res.json.mock.calls[0][0];
   expect(preview).toMatchObject({crossAgency:true,preserveClinicalCharts:true,schoolLink:{identity:{birthDate:'2016-07-16'}}});
   req.body={...req.body,confirmIdentity:true,confirmSchoolIdentity:true,schoolLinkReviewToken:preview.schoolLink.previewToken};res.json.mockClear();
   await applyPeopleMerge(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0]).toMatchObject({ok:true,result:{linked:true}});
   expect((await state.pool.query('SELECT COUNT(DISTINCT identity_id) AS n,COUNT(*) AS charts FROM client_chart_identity_members'))[0][0]).toEqual({n:1,charts:2});
   expect((await state.pool.query('SELECT status FROM clients ORDER BY id'))[0]).toEqual([{status:'ACTIVE'},{status:'ACTIVE'}]);
   expect((await state.pool.query('SELECT client_id FROM school_schedule_appointment_links ORDER BY appointment_id'))[0]).toEqual([{client_id:1},{client_id:2}]);
   expect((await state.pool.query('SELECT client_id FROM client_phi_documents'))[0]).toEqual([{client_id:2}]);
  }finally{agencies.mockRestore();}
 });
 it('rejects a school chart link without verification or after its identity changed',async()=>{
  await schoolPair();await state.pool.query('INSERT INTO school_schedule_appointment_links VALUES(10,1,450),(11,2,450)');
  const agencies=vi.spyOn(User,'getAgencies').mockResolvedValue([{id:450}]);
  try{
   const review=await reviewClientChartIdentity({id:40,role:'support'},1,[2]);
   await expect(linkClientChartIdentity({review,actorUserId:40})).rejects.toMatchObject({status:409});
   await state.pool.query("UPDATE clients SET date_of_birth='2016-07-16' WHERE id=1");
   await expect(linkClientChartIdentity({review,actorUserId:40,confirmSchoolIdentity:true,schoolLinkReviewToken:review.schoolLinkReviewToken})).rejects.toMatchObject({status:409});
   expect((await state.pool.query('SELECT COUNT(*) AS n FROM client_chart_identity_members'))[0][0].n).toBe(0);
  }finally{agencies.mockRestore();}
 });
 it('merges appointment, provider, service, staff access, paperwork and imported update overlaps together',async()=>{
  await schoolPair();await schoolPaperwork();await state.pool.query(`INSERT INTO school_schedule_appointment_links VALUES(10,1,450);
   INSERT INTO client_provider_assignments(client_id,organization_id,provider_user_id,service_day,is_active) VALUES(2,451,8,'Tuesday',1);
   INSERT INTO client_service_enrollments(client_id,agency_id,service_kind,provider_user_id,organization_id,is_active,label) VALUES(2,450,'counseling',8,451,1,'Counseling');
   INSERT INTO client_school_staff_roi_access(client_id,school_organization_id,school_staff_user_id,access_level) VALUES(1,451,8,'roi_docs'),(2,451,8,'roi');`);
  await schoolMerge(1,await schoolPreview(1));
  expect((await state.pool.query('SELECT client_id FROM school_schedule_appointment_links'))[0]).toEqual([{client_id:1}]);
  expect((await state.pool.query('SELECT client_status_id,full_name FROM clients WHERE id=1'))[0][0]).toEqual({client_status_id:2,full_name:'Samuel Rivera'});
  expect((await state.pool.query('SELECT COUNT(*) AS n FROM client_paperwork_items WHERE client_id=1'))[0][0].n).toBe(4);
  expect((await state.pool.query('SELECT COUNT(*) AS n FROM client_service_enrollments WHERE client_id=1'))[0][0].n).toBe(1);
  expect((await state.pool.query('SELECT access_level FROM client_school_staff_roi_access WHERE client_id=1'))[0][0].access_level).toBe('roi');
  const [[record]]=await state.pool.query('SELECT client_id FROM client_chart_import_records WHERE client_id=1 LIMIT 1');expect(record.client_id).toBe(1);
 });
 it.each([1,2])('reconciles overlapping provider and service enrollments using older care with keeper %s',async keepId=>{
  await schoolPair();await state.pool.query(`INSERT INTO client_provider_assignments(client_id,organization_id,provider_user_id,service_day,is_active) VALUES(2,451,8,'Tuesday',1);
   INSERT INTO client_service_enrollments(id,client_id,agency_id,service_kind,provider_user_id,organization_id,is_active,label,service_status) VALUES(89,2,450,'counseling',8,451,0,'Newer chart label','discontinued');
   INSERT INTO client_service_provider_history(service_enrollment_id,client_id,agency_id,provider_user_id,label,service_status,ended_at) VALUES
    (88,1,450,8,'Original episode A','discontinued','2026-01-01'),(89,2,450,8,'Original episode B','discontinued','2026-01-01');`);
  await schoolMerge(keepId,await schoolPreview(keepId));
  const [services]=await state.pool.query('SELECT is_active,service_status,label FROM client_service_enrollments WHERE client_id=?',[keepId]);
  expect(services).toEqual([{is_active:1,service_status:'active',label:'Counseling'}]);
  const [providers]=await state.pool.query('SELECT provider_user_id,is_active FROM client_provider_assignments WHERE client_id=?',[keepId]);expect(providers).toEqual([{provider_user_id:8,is_active:1}]);
  const [[audit]]=await state.pool.query("SELECT changed_by_user_id,from_value FROM client_status_history WHERE field_changed='school_service_merge'");expect(audit.changed_by_user_id).toBe(40);expect(JSON.parse(audit.from_value)).toHaveLength(2);
  const [history]=await state.pool.query('SELECT service_enrollment_id,client_id,label FROM client_service_provider_history ORDER BY service_enrollment_id');
  expect(history).toEqual([{service_enrollment_id:88,client_id:keepId,label:'Original episode A'},{service_enrollment_id:89,client_id:keepId,label:'Original episode B'}]);
 });
 it.each([[1,'roi_docs','roi',1,1,'roi',1],[2,'roi','roi_docs',1,1,'roi',1],[1,'roi_docs','packet',1,1,'packet',1],[2,'roi_docs','roi',1,0,'roi',0]])('preserves restrictive staff access with keeper %s and levels %s/%s',async(keepId,a,b,activeA,activeB,level,active)=>{
  await schoolPair();await state.pool.execute(`INSERT INTO client_school_staff_roi_access(client_id,school_organization_id,school_staff_user_id,access_level,is_active,granted_by_user_id,revoked_by_user_id,revoked_at)
    VALUES(1,451,8,?,?,40,NULL,NULL),(2,451,8,?,?,9,?,?)`,[a,activeA,b,activeB,activeB?null:9,activeB?null:'2026-11-01 00:00:00']);
  const sourceId=keepId===1?2:1,[before]=await state.pool.query('SELECT * FROM client_school_staff_roi_access WHERE client_id=?',[sourceId]);
  const preview=await schoolPreview(keepId);expect(preview.schoolReconciliation.staffAccess).toMatchObject({overlaps:1,items:[{level,active:!!active}]});
  await schoolMerge(keepId,preview);
  const [[access]]=await state.pool.query('SELECT access_level,is_active FROM client_school_staff_roi_access WHERE client_id=?',[keepId]);expect(access).toEqual({access_level:level,is_active:active});
  expect((await state.pool.query('SELECT * FROM client_school_staff_roi_access WHERE client_id=?',[sourceId]))[0]).toEqual(before);
  const [[audit]]=await state.pool.query("SELECT changed_by_user_id FROM client_status_history WHERE field_changed='school_staff_roi_merge'");expect(audit.changed_by_user_id).toBe(40);
 });
 it('rejects a staff access change after the comparison was reviewed',async()=>{
  await schoolPair();await state.pool.query("INSERT INTO client_school_staff_roi_access(client_id,school_organization_id,school_staff_user_id,access_level) VALUES(2,451,8,'roi')");
  const preview=await schoolPreview(1);await state.pool.query("UPDATE client_school_staff_roi_access SET access_level='packet'");
  await expect(schoolMerge(1,preview)).rejects.toMatchObject({status:409});
 });
 it.each([1,2])('retains unique staff access with its original grant attribution when keeper %s is used',async keepId=>{
  await schoolPair();const sourceId=keepId===1?2:1;
  await state.pool.execute("INSERT INTO client_school_staff_roi_access(client_id,school_organization_id,school_staff_user_id,access_level,granted_by_user_id,granted_at) VALUES(?,451,8,'roi_docs',9,'2026-11-01 00:00:00')",[sourceId]);
  const [[before]]=await state.pool.query('SELECT * FROM client_school_staff_roi_access');await schoolMerge(keepId,await schoolPreview(keepId));
  const [[after]]=await state.pool.query('SELECT * FROM client_school_staff_roi_access');
  expect(after).toMatchObject({...before,client_id:keepId,updated_at:expect.any(Date)});
 });
 it.each([1,2])('merges school charts with null and nonnumeric task references, moving only exact source references with keeper %s',async keepId=>{
  await schoolPair();const sourceId=keepId===1?2:1;
  const metadata=[null,{}, {clientId:null}, {clientId:'null'}, {clientId:''}, {clientId:'unrelated-reference'},
   {clientId:String(sourceId)+'other'}, {clientId:'0'+sourceId}, {clientId:sourceId+.5}, {clientId:true},
   {clientId:[sourceId]}, {clientId:{value:sourceId}}, {clientId:keepId}, {clientId:999},
   {clientId:sourceId,nested:{clientId:sourceId},kind:'synthetic'}, {clientId:String(sourceId),kind:'legacy-string'},
   {clientId:sourceId,kind:'other-agency'}];
  for(let i=0;i<metadata.length;i++)await state.pool.execute('INSERT INTO tasks(id,assigned_to_agency_id,metadata,updated_at) VALUES(?,?,?,?)',
   [200+i,i===metadata.length-1?2:450,metadata[i]===null?null:JSON.stringify(metadata[i]),'2020-01-01 00:00:00']);
  await state.pool.execute('INSERT INTO tasks(id,assigned_to_agency_id,metadata,updated_at) VALUES(250,450,?,?)',['null','2020-01-01 00:00:00']);
  const [before]=await state.pool.query('SELECT * FROM tasks WHERE id>=200 ORDER BY id');
  await schoolMerge(keepId,await schoolPreview(keepId));
  const [after]=await state.pool.query('SELECT * FROM tasks WHERE id>=200 ORDER BY id');
  for(let i=0;i<after.length;i++){
   if([214,215].includes(after[i].id)){
    expect(after[i].metadata).toEqual({...before[i].metadata,clientId:keepId});
    expect(after[i].updated_at).not.toEqual(before[i].updated_at);
   }else expect(after[i]).toEqual(before[i]);
  }
  const [[chart]]=await state.pool.query('SELECT full_name,client_status_id,provider_id FROM clients WHERE id=?',[keepId]);
  expect(chart).toEqual({full_name:'Samuel Rivera',client_status_id:2,provider_id:8});
  const [[archived]]=await state.pool.query('SELECT status FROM clients WHERE id=?',[sourceId]);expect(archived.status).toBe('ARCHIVED');
 });
 async function schoolPaperwork(){
  await state.pool.query(`INSERT INTO client_paperwork_items(client_id,paperwork_status_id,is_needed,received_at,received_by_user_id) VALUES
   (1,1,1,NULL,NULL),(1,2,0,'2025-10-03 12:00:00',8),(1,3,1,NULL,NULL),
   (2,1,0,'2026-11-27 12:00:00',9),(2,2,1,NULL,NULL),(2,5,0,'2026-11-27 13:00:00',9);
   INSERT INTO client_paperwork_history VALUES(1,1,2,'Original school receipt',8),(2,2,1,'Original update receipt',9);`);
 }
 it.each([1,2])('reconciles overlapping paperwork using the reviewed update source while preserving evidence with keeper %s',async keepId=>{
  await schoolPair();await schoolPaperwork();
  const sourceId=keepId===1?2:1;
  const [originalSource]=await state.pool.query('SELECT * FROM client_paperwork_items WHERE client_id=? ORDER BY id',[sourceId]);
  const [originalHistory]=await state.pool.query('SELECT * FROM client_paperwork_history ORDER BY id');
  const preview=await schoolPreview(keepId);
  expect(preview.schoolReconciliation.paperwork).toMatchObject({updateSourceId:2,neededCount:2,overlapCount:2});
  expect(preview.schoolReconciliation.paperwork.items.map(item=>[item.paperworkStatusId,item.sourceClientId,item.isNeeded]))
    .toEqual([[1,2,false],[2,2,true],[3,1,true],[5,2,false]]);
  await schoolMerge(keepId,preview);
  const [items]=await state.pool.query('SELECT paperwork_status_id,is_needed,received_at,received_by_user_id FROM client_paperwork_items WHERE client_id=? ORDER BY paperwork_status_id',[keepId]);
  expect(items.map(row=>[row.paperwork_status_id,row.is_needed,row.received_by_user_id])).toEqual([[1,0,9],[2,1,null],[3,1,null],[5,0,9]]);
  expect(items[0].received_at).toEqual(new Date(2026,10,27,12));
  const [source]=await state.pool.query('SELECT * FROM client_paperwork_items WHERE client_id=? ORDER BY id',[sourceId]);expect(source).toEqual(originalSource);
  const [history]=await state.pool.query('SELECT * FROM client_paperwork_history ORDER BY id');expect(history).toEqual(originalHistory);
  const [[chart]]=await state.pool.query('SELECT client_status_id,paperwork_status_id,paperwork_received_at FROM clients WHERE id=?',[keepId]);
  expect(chart).toEqual({client_status_id:2,paperwork_status_id:null,paperwork_received_at:null});
  const [[audit]]=await state.pool.query("SELECT * FROM client_status_history WHERE field_changed='school_paperwork_reconciliation'");
  expect(audit.changed_by_user_id).toBe(40);expect(JSON.parse(audit.from_value).items).toHaveLength(6);
  expect(JSON.parse(audit.to_value).updateSourceId).toBe(2);
 });
 it.each([1,2])('honors a deliberately selected older update checklist with keeper %s',async keepId=>{
  await schoolPair();await schoolPaperwork();
  const preview=await schoolPreview(keepId,1);await schoolMerge(keepId,preview,1);
  const [items]=await state.pool.query('SELECT paperwork_status_id,is_needed,received_by_user_id FROM client_paperwork_items WHERE client_id=? ORDER BY paperwork_status_id',[keepId]);
  expect(items.map(row=>[row.paperwork_status_id,row.is_needed,row.received_by_user_id])).toEqual([[1,1,null],[2,0,8],[3,1,null],[5,0,9]]);
 });
 it.each([1,2])('recomputes completed paperwork from actual receipts without changing older care status with keeper %s',async keepId=>{
  await schoolPair();await schoolPaperwork();
  await state.pool.query("UPDATE client_paperwork_items SET is_needed=0,received_at='2026-11-28 12:00:00',received_by_user_id=9");
  await schoolMerge(keepId,await schoolPreview(keepId));
  const [[chart]]=await state.pool.query('SELECT client_status_id,paperwork_status_id,paperwork_received_at FROM clients WHERE id=?',[keepId]);
  expect(chart).toEqual({client_status_id:2,paperwork_status_id:4,paperwork_received_at:new Date(2026,10,28,12)});
 });
 it('uses the single pending paperwork category for the reporting rollup',async()=>{
  await schoolPair();await schoolPaperwork();
  await state.pool.query("UPDATE client_paperwork_items SET is_needed=0,received_at='2026-11-27 12:00:00',received_by_user_id=8 WHERE client_id=1 AND paperwork_status_id=3");
  await schoolMerge(1,await schoolPreview(1));
  const [[chart]]=await state.pool.query('SELECT paperwork_status_id,paperwork_received_at FROM clients WHERE id=1');
  expect(chart).toEqual({paperwork_status_id:2,paperwork_received_at:null});
 });
 it('rejects a checklist edit after review even when row counts are unchanged',async()=>{
  await schoolPair();await schoolPaperwork();const preview=await schoolPreview(1);
  await state.pool.query('UPDATE client_paperwork_items SET is_needed=1,received_at=NULL,received_by_user_id=NULL WHERE client_id=2 AND paperwork_status_id=1');
  await expect(schoolMerge(1,preview)).rejects.toMatchObject({status:409});
  const [[chart]]=await state.pool.query('SELECT full_name FROM clients WHERE id=1');expect(chart.full_name).toBe('SamRiv');
  const [[source]]=await state.pool.query('SELECT status FROM clients WHERE id=2');expect(source.status).toBe('ACTIVE');
  const [[audit]]=await state.pool.query('SELECT COUNT(*) AS n FROM client_status_history');expect(audit.n).toBe(0);
 });
 it('rejects paperwork categories belonging to another agency',async()=>{
  await schoolPair();await state.pool.query('INSERT INTO client_paperwork_items(client_id,paperwork_status_id) VALUES(2,99)');
  await expect(schoolPreview(1)).rejects.toMatchObject({status:409});
 });
 it('recognizes school affiliation when legacy charts have no client type through identity review and transactional merge',async()=>{
  await schoolPair();await state.pool.query('UPDATE clients SET client_type=NULL');
  const actor={id:40,role:'support'};
  const agencies=vi.spyOn(User,'getAgencies').mockResolvedValue([{id:450}]);
  try{
   const review=await reviewClientChartIdentity(actor,1,[2],{schoolReconciliation:true});expect(review.crossAgency).toBe(false);
   await schoolMerge(1,await schoolPreview(1));
   const [[chart]]=await state.pool.query('SELECT full_name,client_status_id,provider_id FROM clients WHERE id=1');
   expect(chart).toEqual({full_name:'Samuel Rivera',client_status_id:2,provider_id:8});
  }finally{agencies.mockRestore();}
 });
 it('flags and merges an initials-only school chart with a missing DOB, retaining older care and all completed update work',async()=>{
  await schoolPair();const groups=await findNameDuplicateGroups({agencyIds:[450]});expect(groups.groups[0].evidence).toBe('school_initials_missing_birth_date');
  const preview=await schoolPreview(1);expect(preview.schoolReconciliation.careSource).toMatchObject({id:1,status:'Being Seen'});expect(preview.schoolReconciliation.updateSource).toEqual({id:2,complete:true});
  await schoolMerge(1,preview);
  const [[chart]]=await state.pool.query('SELECT * FROM clients WHERE id=1');expect(chart).toMatchObject({full_name:'Samuel Rivera',date_of_birth:'2016-07-16',client_status_id:2,provider_id:8,service_day:'Tuesday',organization_id:451,status:'ACTIVE'});
  expect(chart.roi_expires_at.toISOString().slice(0,10)).toBe('2025-10-03');expect(chart.onboarding_docs_json.recordsImport).toMatchObject({status:'complete',revision:4});
  expect(chart.onboarding_docs_json.paperProcessing.documentId).toBe(555);expect(decryptDemographicsPayload(chart.demographics_phi_enc).fullName).toBe('Samuel Rivera');
  expect(decryptFamilyBilling(chart.billing_insurance_payload,'client-insurance:450:1').primary.memberId).toBe('fixture-only');
  expect((await readChartRecord({agencyId:450,clientId:1},'plan_source_92',0,state.pool)).value.text).toBe('Original imported plan');
  const [[intake]]=await state.pool.query('SELECT client_id,note_body_enc FROM client_intake_note_drafts');expect(intake).toEqual({client_id:1,note_body_enc:'Original imported intake'});
  const [[plan]]=await state.pool.query('SELECT client_id,source_tool_id FROM clinical_treatment_plans');expect(plan).toEqual({client_id:1,source_tool_id:'client_records_import:fixture'});
  const [[file]]=await state.pool.query('SELECT client_id,encryption_source_client_id,storage_path FROM client_phi_documents');expect(file).toEqual({client_id:1,encryption_source_client_id:2,storage_path:'signed-original.pdf'});
  const [[provider]]=await state.pool.query('SELECT id,client_id,is_active FROM client_provider_assignments');expect(provider).toEqual({id:77,client_id:1,is_active:1});
  const [[original]]=await state.pool.query('SELECT status,onboarding_docs_json FROM clients WHERE id=2');expect(original.status).toBe('ARCHIVED');expect(original.onboarding_docs_json.recordsImport.status).toBe('complete');
  expect((await findNameDuplicateGroups({agencyIds:[450]})).groupCount).toBe(0);
 });
 it('keeps the older school status and provider even when the fuller chart ID is retained',async()=>{
  await schoolPair();await schoolMerge(2,await schoolPreview(2));
  const [[chart]]=await state.pool.query('SELECT full_name,client_status_id,provider_id,service_day,organization_id,onboarding_docs_json FROM clients WHERE id=2');
  expect(chart).toMatchObject({full_name:'Samuel Rivera',client_status_id:2,provider_id:8,service_day:'Tuesday',organization_id:451});expect(chart.onboarding_docs_json.recordsImport.status).toBe('complete');
  const [[assignment]]=await state.pool.query('SELECT id,client_id FROM client_provider_assignments');expect(assignment).toEqual({id:77,client_id:2});
 });
 it('rejects stale school previews before modifying assignments, files or either client',async()=>{
  await schoolPair();const preview=await schoolPreview(1);await state.pool.query("UPDATE client_provider_assignments SET service_day='Monday' WHERE id=77");
  await expect(schoolMerge(1,preview)).rejects.toMatchObject({status:409});
  const [[chart]]=await state.pool.query('SELECT status,full_name FROM clients WHERE id=1');expect(chart.full_name).toBe('SamRiv');
  const [[source]]=await state.pool.query('SELECT status FROM clients WHERE id=2');expect(source.status).toBe('ACTIVE');
  const [[file]]=await state.pool.query('SELECT client_id FROM client_phi_documents');expect(file.client_id).toBe(2);
 });
 it('requires explicit source identity verification and never bypasses conflicting birth dates',async()=>{
  await schoolPair();const preview=await schoolPreview(1);
  await expect(mergeClients({keepId:1,sourceIds:[2],actorUserId:40,schoolReconciliation:true,schoolPreviewToken:preview.schoolReconciliation.previewToken})).rejects.toMatchObject({status:409});
  await state.pool.query("UPDATE clients SET date_of_birth='2016-07-17' WHERE id=1");await expect(schoolPreview(1)).rejects.toMatchObject({status:409});
 });
 it('retains every source record and rolls back imported-plan movement if a late merge write fails',async()=>{
  await schoolPair();await schoolPaperwork();
  await state.pool.query(`INSERT INTO client_service_enrollments(client_id,agency_id,service_kind,provider_user_id,organization_id,is_active,label) VALUES(2,450,'counseling',8,451,1,'Counseling');
   INSERT INTO client_school_staff_roi_access(client_id,school_organization_id,school_staff_user_id,access_level) VALUES(1,451,8,'roi_docs'),(2,451,8,'roi');`);
  const preview=await schoolPreview(1);
  const [originalAccess]=await state.pool.query('SELECT * FROM client_school_staff_roi_access ORDER BY id');
  const [originalServices]=await state.pool.query('SELECT * FROM client_service_enrollments ORDER BY id');
  const [originalItems]=await state.pool.query('SELECT * FROM client_paperwork_items ORDER BY id');
  const [originalHistory]=await state.pool.query('SELECT * FROM client_paperwork_history ORDER BY id');
  const [originalTasks]=await state.pool.query('SELECT * FROM tasks ORDER BY id');
  await state.pool.query("CREATE TRIGGER block_school_archive BEFORE UPDATE ON clients FOR EACH ROW BEGIN IF NEW.status='ARCHIVED' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic late merge failure'; END IF; END");
  try{await expect(schoolMerge(1,preview)).rejects.toThrow('Synthetic late merge failure');}finally{await state.pool.query('DROP TRIGGER block_school_archive');}
  const [[chart]]=await state.pool.query('SELECT full_name,onboarding_docs_json FROM clients WHERE id=1');expect(chart.full_name).toBe('SamRiv');expect(chart.onboarding_docs_json.recordsImport.status).toBe('pending');
  const [[plan]]=await state.pool.query('SELECT client_id FROM clinical_treatment_plans');expect(plan.client_id).toBe(2);
  const [[file]]=await state.pool.query('SELECT client_id,encryption_source_client_id FROM client_phi_documents');expect(file).toEqual({client_id:2,encryption_source_client_id:null});
  const [[source]]=await state.pool.query('SELECT status,identifier_code FROM clients WHERE id=2');expect(source).toEqual({status:'ACTIVE',identifier_code:'100002'});
  const [items]=await state.pool.query('SELECT * FROM client_paperwork_items ORDER BY id');expect(items).toEqual(originalItems);
  const [history]=await state.pool.query('SELECT * FROM client_paperwork_history ORDER BY id');expect(history).toEqual(originalHistory);
  const [tasks]=await state.pool.query('SELECT * FROM tasks ORDER BY id');expect(tasks).toEqual(originalTasks);
  expect((await state.pool.query('SELECT * FROM client_school_staff_roi_access ORDER BY id'))[0]).toEqual(originalAccess);
  expect((await state.pool.query('SELECT * FROM client_service_enrollments ORDER BY id'))[0]).toEqual(originalServices);
  const [[audit]]=await state.pool.query('SELECT COUNT(*) AS n FROM client_status_history');expect(audit.n).toBe(0);
 });
 it('preserves signed source notes and reports a conflict instead of changing their identity',async()=>{
  await schoolPair();await state.pool.query("INSERT INTO clinical_notes VALUES(7,450,2,NOW(),0)");
  await expect(schoolMerge(1,await schoolPreview(1))).rejects.toMatchObject({status:409});
  const [[note]]=await state.pool.query('SELECT client_id,provider_signed_at FROM clinical_notes');expect(note.client_id).toBe(2);expect(note.provider_signed_at).toBeTruthy();
 });

 it('unions school-year membership and keeps source copies without duplicate roster years',async()=>{
  await schoolPair();await schoolMerge(1,await schoolPreview(1));const [years]=await state.pool.query('SELECT school_year FROM client_school_years WHERE client_id=1 ORDER BY school_year');
  expect(years.map(row=>row.school_year)).toEqual(['2025-2026','2026-2027']);
 });
 it('commits and rolls back both real database schemas through one transaction',async()=>{
  await schoolPair();const other=`${database}_care`;await admin.query(`CREATE DATABASE ${other}`);
  const care=mysql.createPool({...connection,user:'root',database:other,multipleStatements:true});
  try{
   await care.query(`CREATE TABLE clinical_notes LIKE ${database}.clinical_notes;CREATE TABLE clinical_treatment_plans LIKE ${database}.clinical_treatment_plans;
    INSERT INTO clinical_treatment_plans SELECT * FROM ${database}.clinical_treatment_plans;
    CREATE TABLE client_outcome_measure_responses(id INT PRIMARY KEY,client_id INT,agency_id INT);
    INSERT INTO client_outcome_measure_responses VALUES(91,2,450);`);
   await state.pool.query('DELETE FROM clinical_treatment_plans');state.clinicalOverride=care;
   const stale=await schoolPreview(1);
   await care.query('INSERT INTO client_outcome_measure_responses VALUES(92,2,450)');
   await expect(schoolMerge(1,stale)).rejects.toThrow('Reopen the comparison');
   await care.query('DELETE FROM client_outcome_measure_responses WHERE id=92');
   const reviewed=await schoolPreview(1);
   await state.pool.query("CREATE TRIGGER fail_two_schema_merge BEFORE UPDATE ON clients FOR EACH ROW BEGIN IF NEW.status='ARCHIVED' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic two-schema failure'; END IF; END");
   try{await expect(schoolMerge(1,reviewed)).rejects.toThrow('Synthetic two-schema failure');}finally{await state.pool.query('DROP TRIGGER fail_two_schema_merge');}
   let [[plan]]=await care.query('SELECT client_id FROM clinical_treatment_plans');expect(plan.client_id).toBe(2);
   let [[outcome]]=await care.query('SELECT client_id FROM client_outcome_measure_responses');expect(outcome.client_id).toBe(2);
   let [[source]]=await state.pool.query('SELECT status FROM clients WHERE id=2');expect(source.status).toBe('ACTIVE');
   await schoolMerge(1,await schoolPreview(1));[[plan]]=await care.query('SELECT client_id FROM clinical_treatment_plans');expect(plan.client_id).toBe(1);
   [[outcome]]=await care.query('SELECT client_id FROM client_outcome_measure_responses');expect(outcome.client_id).toBe(1);
   [[source]]=await state.pool.query('SELECT status FROM clients WHERE id=2');expect(source.status).toBe('ARCHIVED');
  }finally{state.clinicalOverride=null;await care.end();await admin.query(`DROP DATABASE ${other}`);}
 });
 const bulkDeps=()=>({db:state.pool,users:{getAgencies:async()=>[{id:450,is_active:1}]},eligible:async()=>{},offers:async()=>{},coverage:async()=>{},sync:async()=>{},
  save:async(context,db)=>{const {clientId,agencyId,userId,input}=context;
   await db.execute('INSERT INTO client_service_enrollments(client_id,agency_id,service_kind,provider_user_id,organization_id,label,created_by_user_id,updated_by_user_id) VALUES(?,?,?,?,?,?,?,?)',[clientId,agencyId,input.serviceKind,input.providerUserId,input.organizationId,input.label,userId,userId]);}
 });
 it('bulk reassigns an assigned school client and preserves status, history, school days and capacity',async()=>{
  await schoolPair();await state.pool.query("INSERT INTO provider_school_assignments(provider_user_id,school_organization_id,day_of_week,slots_total,slots_available) VALUES(8,451,'Tuesday',4,3),(9,451,'Tuesday',1,1)");
  const actor={id:40,role:'support'},input={agencyId:450,providerId:9,clientIds:[1],serviceKind:'counseling',serviceDay:'keep'},deps=bulkDeps();
  const reviewed=await previewBulkClientProviderAssignment(actor,input,deps);expect(reviewed.items[0].status).toBe('ready');
  const result=await applyBulkClientProviderAssignment(actor,{...input,confirm:true,items:reviewed.items},deps);expect(result).toMatchObject({updated:1,failed:0});
  const [[client]]=await state.pool.query('SELECT provider_id,service_day,client_status_id,status FROM clients WHERE id=1');expect(client).toEqual({provider_id:9,service_day:'Tuesday',client_status_id:2,status:'ACTIVE'});
  const [services]=await state.pool.query('SELECT provider_user_id,is_active FROM client_service_enrollments WHERE client_id=1 ORDER BY id');expect(services).toEqual([{provider_user_id:8,is_active:0},{provider_user_id:9,is_active:1}]);
  const [[history]]=await state.pool.query('SELECT provider_user_id,closure_reason FROM client_service_provider_history');expect(history).toEqual({provider_user_id:8,closure_reason:'provider_transition'});
  const [slots]=await state.pool.query('SELECT provider_user_id,slots_available FROM provider_school_assignments ORDER BY provider_user_id');expect(slots).toEqual([{provider_user_id:8,slots_available:4},{provider_user_id:9,slots_available:0}]);
 });
 it('reports one successful bulk reassignment and one capacity block without partially changing the failed client',async()=>{
  await schoolPair();await state.pool.query("UPDATE clients SET service_day='Tuesday' WHERE id=2;INSERT INTO provider_school_assignments(provider_user_id,school_organization_id,day_of_week,slots_total,slots_available) VALUES(8,451,'Tuesday',4,3),(9,451,'Tuesday',1,1)");
  const actor={id:40,role:'support'},input={agencyId:450,providerId:9,clientIds:[1,2],serviceKind:'counseling',serviceDay:'keep'},deps=bulkDeps();
  const reviewed=await previewBulkClientProviderAssignment(actor,input,deps);expect(reviewed.items.every(item=>item.status==='ready')).toBe(true);
  const result=await applyBulkClientProviderAssignment(actor,{...input,confirm:true,items:reviewed.items},deps);expect(result).toMatchObject({updated:1,failed:1});
  const [[client]]=await state.pool.query('SELECT provider_id,client_status_id FROM clients WHERE id=2');expect(client).toEqual({provider_id:null,client_status_id:1});
  const [[count]]=await state.pool.query('SELECT COUNT(*) AS n FROM client_service_enrollments WHERE client_id=2');expect(count.n).toBe(0);
 });
 it('keeps a bulk provider replacement blocked while the current provider has future appointments',async()=>{
  await schoolPair();await state.pool.query("INSERT INTO appointments(id,agency_id,client_id,provider_user_id,start_at,status,business_type) VALUES(123,450,1,8,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 DAY),'confirmed','mental_health');INSERT INTO appointment_participants VALUES(123,1,'client')");
  const result=await previewBulkClientProviderAssignment({id:40,role:'support'},{agencyId:450,providerId:9,clientIds:[1]},bulkDeps());
  expect(result.items[0]).toMatchObject({status:'blocked'});expect(result.items[0].message).toContain('upcoming appointments');
  const [[appointment]]=await state.pool.query('SELECT provider_user_id,client_id FROM appointments');expect(appointment).toEqual({provider_user_id:8,client_id:1});
 });

 it.each([1, 2])('reconciles overlapping school years while keeping chart %i', async keepId => {
  await schoolPair();
  await state.pool.query(`INSERT INTO client_year_dispositions
    (client_id,agency_id,school_year,spring_outcome,fall_outcome,fall_comment,agency_cleared_at)
    VALUES(1,450,'2026-2027','returning',NULL,NULL,NULL),
          (2,450,'2026-2027','unknown','confirmed_returning','Synthetic fall evidence','2026-09-08'),
          (2,450,'2027-2028','returning',NULL,NULL,NULL)`);
  const preview = await schoolPreview(keepId);
  expect(preview.schoolReconciliation.yearDispositions).toContainEqual({
    schoolYear: '2026-2027', springSourceId: 1, fallSourceId: 2
  });
  await schoolMerge(keepId, preview);
  const [[current]] = await state.pool.execute(`SELECT * FROM client_year_dispositions
    WHERE client_id=? AND school_year='2026-2027'`, [keepId]);
  expect(current).toMatchObject({ spring_outcome:'returning', fall_outcome:'confirmed_returning', fall_comment:'Synthetic fall evidence' });
  expect(current.agency_cleared_at).toBeTruthy();
  const [[past]] = await state.pool.execute(`SELECT * FROM client_year_dispositions
    WHERE client_id=? AND school_year='2026-2027'`, [keepId === 1 ? 2 : 1]);
  expect(past.spring_outcome).toBe(keepId === 1 ? 'unknown' : 'returning');
  const [[audit]] = await state.pool.query(`SELECT from_value FROM client_status_history
    WHERE field_changed='school_merge_year_disposition' AND JSON_VALID(to_value)
      AND JSON_UNQUOTE(JSON_EXTRACT(to_value,'$.schoolYear'))='2026-2027'`);
  expect(decryptDemographicsPayload(audit.from_value).dispositionBeforeMerge.spring_outcome).toBe(keepId === 1 ? 'returning' : 'unknown');
 });

 it.each([false, true])('merges without restoring inactive school charts, both inactive %s', async bothInactive => {
  await schoolPair();
  await state.pool.query(`UPDATE clients SET status='ARCHIVED',organization_id=NULL WHERE id=${bothInactive ? '1 OR id=2' : '2'}`);
  const { groups } = await findNameDuplicateGroups({ agencyIds:[450], organizationId:451 });
  expect(groups[0].members.map(row => row.id)).toEqual([1,2]);
  const reviewer = { id:40, role:'super_admin' };
  expect((await reviewClientChartIdentity(reviewer, 2, [1])).schoolReconciliation).toBe(true);
  await schoolMerge(2, await schoolPreview(2));
  const [[keeper]] = await state.pool.query('SELECT status,client_status_id,provider_id,service_day FROM clients WHERE id=2');
  expect(keeper).toEqual({ status:bothInactive ? 'ARCHIVED' : 'ACTIVE', client_status_id:2, provider_id:8, service_day:'Tuesday' });
  await expect(reviewClientChartIdentity(reviewer, 2, [1])).rejects.toThrow('already been merged');
  expect((await findNameDuplicateGroups({ agencyIds:[450] })).groupCount).toBe(0);
 });

 it('includes school records that have only initials and neither a stored name nor DOB in the global duplicate scan',async()=>{
  await schoolPair();await state.pool.query('UPDATE clients SET full_name=NULL WHERE id=1');
  const result=await findNameDuplicateGroups({agencyIds:[450]});expect(result.groups).toHaveLength(1);expect(result.groups[0].members.map(row=>row.id)).toEqual([1,2]);
  await schoolMerge(1,await schoolPreview(1));const [[client]]=await state.pool.query('SELECT full_name,client_status_id FROM clients WHERE id=1');expect(client).toEqual({full_name:'Samuel Rivera',client_status_id:2});
 });
 it('merges three same-agency office charts, including an inactive already-linked chart, and preserves the external agency link',async()=>{
  await state.pool.query("UPDATE clients SET full_name='Synthetic Morgan Sample',status=IF(id=2,'ARCHIVED','ACTIVE'),client_type='clinical' WHERE id IN(1,2);INSERT INTO clients(id,agency_id,full_name,date_of_birth,status,identifier_code,client_type) VALUES(3,450,'Synthetic M. Sample','2015-01-01','ACTIVE','100003','clinical'),(4,2,'Synthetic Morgan Sample','2015-01-01','ACTIVE','100004','clinical');INSERT INTO client_chart_identity_members(client_id,identity_id) VALUES(1,'existing-link'),(2,'existing-link'),(3,'existing-link'),(4,'existing-link')");
  const before=await findNameDuplicateGroups({agencyIds:[450,2]});expect(before.groups.some(group=>[1,2,3].every(id=>group.members.some(member=>member.id===id)))).toBe(true);
  const actor={id:40,role:'super_admin'},review=await reviewClientChartIdentity(actor,1,[2,3]);expect(review.crossAgency).toBe(false);expect(review.preserveClinicalCharts).toBe(false);
  const input={keepId:1,sourceIds:[2,3],actorUserId:40,reviewedClientCharts:review.records};await reviewedMerge(input);
  expect((await state.pool.query('SELECT id,status FROM clients ORDER BY id'))[0]).toEqual([{id:1,status:'ACTIVE'},{id:2,status:'ARCHIVED'},{id:3,status:'ARCHIVED'},{id:4,status:'ACTIVE'}]);
  expect((await state.pool.query('SELECT client_id,identity_id FROM client_chart_identity_members ORDER BY client_id'))[0]).toEqual([{client_id:1,identity_id:'existing-link'},{client_id:4,identity_id:'existing-link'}]);
  expect((await state.pool.query('SELECT client_id FROM intake_submission_documents'))[0].every(row=>row.client_id===1)).toBe(true);
  expect((await findNameDuplicateGroups({agencyIds:[450,2]})).groups).toEqual([]);
  await expect(reviewClientChartIdentity(actor,1,[2])).rejects.toMatchObject({status:409});
  await expect(reviewedMerge({keepId:1,sourceIds:[2],actorUserId:40})).rejects.toThrow('already been merged');
 });

 it('retains the explicit two-chart school reconciliation when three charts are selected',async()=>{
  await state.pool.query("UPDATE clients SET client_type='school';INSERT INTO clients(id,agency_id,full_name,date_of_birth,status,identifier_code,client_type) VALUES(3,450,'Synthetic Child','2015-01-01','ACTIVE','100003','school')");
  await expect(reviewClientChartIdentity({id:40,role:'super_admin'},1,[2,3])).rejects.toThrow('two at a time');
 });

 it('truly merges signed same-agency office records across both data planes without rewriting signed versions or submitted claims',async()=>{
  const clinicalName=`${database}_signed`;
  await admin.query(`CREATE DATABASE ${clinicalName}`);
  const clinical=mysql.createPool({...connection,user:'root',password:'',database:clinicalName,multipleStatements:true,timezone:'Z'});
  try{
   for(const file of ['001_create_clinical_data_plane.sql','002_medical_billing_foundations.sql','003_session_service_code_location.sql','006_diagnosis_justification_and_plan_note_links.sql','007_treatment_plan_effective_date_direction_diagnoses.sql','013_addenda_interventions_billing_audit.sql','018_claimmd_workflow.sql','021_typed_note_entries.sql','027_immutable_note_revisions.sql','052_covering_note_signature.sql','055_reviewed_client_merge_reassociations.sql']){
    const sql=await readFile(new URL('../../../../database/clinical_migrations/'+file,import.meta.url),'utf8');for(const statement of splitSqlStatements(stripSqlLineComments(sql)))await clinical.query(statement);
   }
   state.clinicalOverride=clinical;
   await state.pool.query("UPDATE clients SET status=IF(id=2,'ARCHIVED','ACTIVE'),client_type='clinical';INSERT INTO clients(id,agency_id,full_name,date_of_birth,status,identifier_code,client_type) VALUES(3,450,'Synthetic Child','2015-01-01','ACTIVE','100003','clinical')");
   for(const id of [2,3]){
    await clinical.execute("INSERT INTO clinical_sessions(id,agency_id,client_id,office_event_id,provider_user_id,scheduled_start_at,scheduled_end_at,service_code) VALUES(?,450,?,?,40,'2026-12-01 17:00:00','2026-12-01 18:00:00','90837')",[id,id,70+id]);
    await clinical.execute("INSERT INTO clinical_notes(id,clinical_session_id,agency_id,client_id,title,note_payload,metadata_json,created_by_user_id,provider_signed_at,provider_signed_by_user_id) VALUES(?,?,450,?,'Synthetic signed note',?, ?,40,'2026-12-01 18:00:00',40)",[id,id,id,`Original signed text ${id}`,JSON.stringify({serviceCode:'90837',dateOfService:'2026-12-01'})]);
    await clinical.execute("INSERT INTO clinical_claims(id,clinical_session_id,agency_id,client_id,claim_status,amount_cents,claim_payload,created_by_user_id) VALUES(?,?,450,?,'PAID',10000,?,40)",[id,id,id,`Original accepted claim ${id}`]);
   }
   await clinical.execute("INSERT INTO clinical_note_addenda(clinical_note_id,agency_id,client_id,body,created_by_user_id,entry_kind,entry_reason,author_signed_at) VALUES(2,450,2,'Original signed addition',40,'addendum','Synthetic original','2026-12-01 19:00:00')");
   const [[originalNote]]=await clinical.query('SELECT * FROM clinical_notes WHERE id=2');const [[session]]=await clinical.query('SELECT * FROM clinical_sessions WHERE id=2');
   await ensureOriginalRevision({db:clinical,note:originalNote,session,signatureEvent:true,actorUserId:40});
   await expect(clinical.execute('UPDATE clinical_notes SET client_id=1 WHERE id=2')).rejects.toThrow('immutable');
   await expect(clinical.execute('UPDATE clinical_note_addenda SET client_id=1 WHERE clinical_note_id=2')).rejects.toThrow('immutable');
   const original=await getRevisionSummary({noteId:2,agencyId:450},clinical);
   const [signaturesBefore]=await clinical.query('SELECT * FROM clinical_note_revision_signatures ORDER BY id');
   // Deliberately corrupt a claim inside the clinical XA branch. The integrity
   // check must reject it and roll back both clinical and main-plane transfers.
   state.clinicalOverride={execute:(...args)=>clinical.execute(...args),getConnection:async()=>{
    const db=await clinical.getConnection();
    return new Proxy(db,{get(target,key){
     if(key==='execute')return async(sql,args)=>{const result=await target.execute(sql,args);if(sql.startsWith('UPDATE clinical_claims SET client_id='))await target.execute('UPDATE clinical_claims SET amount_cents=999 WHERE id=2');return result;};
     const value=target[key];return typeof value==='function'?value.bind(target):value;
    }});
   }};
   await expect(reviewedMerge({keepId:1,sourceIds:[2,3],actorUserId:40})).rejects.toThrow('financial history changed');
   state.clinicalOverride=clinical;
   expect((await clinical.query('SELECT client_id,amount_cents FROM clinical_claims WHERE id=2'))[0][0]).toEqual({client_id:2,amount_cents:10000});
   expect((await clinical.query('SELECT client_id FROM clinical_notes WHERE id=2'))[0][0].client_id).toBe(2);
   expect((await clinical.query('SELECT * FROM clinical_client_merge_reassociations'))[0]).toEqual([]);
   expect((await clinical.query('SELECT * FROM clinical_note_revision_signatures ORDER BY id'))[0]).toEqual(signaturesBefore);
   expect((await state.pool.query("SELECT COUNT(*) AS n FROM client_status_history WHERE field_changed='merged_into_client'"))[0][0].n).toBe(0);
   expect((await state.pool.query('SELECT client_id FROM intake_submission_documents WHERE id=2'))[0][0].client_id).toBe(2);
   const result=await reviewedMerge({keepId:1,sourceIds:[2,3],actorUserId:40});expect(result.mergedSourceIds).toEqual([2,3]);
   const [notes]=await clinical.query('SELECT id,client_id,note_payload,provider_signed_by_user_id,provider_signed_at FROM clinical_notes ORDER BY id');expect(notes.map(row=>row.client_id)).toEqual([1,1]);expect(notes.map(row=>row.note_payload)).toEqual(['Original signed text 2','Original signed text 3']);expect(notes.every(row=>row.provider_signed_by_user_id===40&&row.provider_signed_at)).toBe(true);
   const after=await getRevisionSummary({noteId:2,agencyId:450},clinical);expect(after.effectiveRevision.snapshot).toEqual(original.effectiveRevision.snapshot);expect(after.effectiveRevision.contentHash).toEqual(original.effectiveRevision.contentHash);expect(after.effectiveRevision.snapshot.encounterContext.clientId).toBe(2);
   expect((await clinical.query('SELECT * FROM clinical_note_revision_signatures ORDER BY id'))[0]).toEqual(signaturesBefore);
   expect((await clinical.query('SELECT client_id,body,author_signed_at FROM clinical_note_addenda'))[0][0]).toMatchObject({client_id:1,body:'Original signed addition'});
   await expect(clinical.execute("UPDATE clinical_notes SET note_payload='Tampered' WHERE id=2")).rejects.toThrow('immutable');
   await expect(clinical.execute("UPDATE clinical_note_addenda SET body='Tampered' WHERE clinical_note_id=2")).rejects.toThrow('immutable');
   await expect(clinical.execute('UPDATE clinical_note_addenda SET body=body WHERE clinical_note_id=2')).rejects.toThrow('immutable');
   await expect(clinical.execute('UPDATE clinical_notes SET client_id=99 WHERE id=2')).rejects.toThrow('immutable');
   await expect(clinical.query('DELETE FROM clinical_client_merge_reassociations')).rejects.toThrow('cannot be deleted');
   const legacy=await getRevisionSummary({noteId:3,agencyId:450},clinical);expect(legacy.effectiveRevision.provenance.kind).toBe('legacy_observed');expect(legacy.effectiveRevision.signatures).toEqual([]);expect(legacy.effectiveRevision.snapshot.encounterContext.clientId).toBe(3);
   expect((await clinical.query('SELECT id,client_id,claim_status,amount_cents,claim_payload FROM clinical_claims ORDER BY id'))[0]).toEqual([{id:2,client_id:1,claim_status:'PAID',amount_cents:10000,claim_payload:'Original accepted claim 2'},{id:3,client_id:1,claim_status:'PAID',amount_cents:10000,claim_payload:'Original accepted claim 3'}]);
   expect((await state.pool.query('SELECT id,status FROM clients ORDER BY id'))[0]).toEqual([{id:1,status:'ACTIVE'},{id:2,status:'ARCHIVED'},{id:3,status:'ARCHIVED'}]);
   expect((await state.pool.query("SELECT COUNT(*) AS n FROM client_status_history WHERE field_changed='merged_into_client'"))[0][0].n).toBe(2);
   const [[operation]]=await state.pool.query("SELECT state,manifest_json FROM client_merge_operations WHERE state='complete'");expect(operation.state).toBe('complete');expect(operation.manifest_json.signedRecordRetention.notes).toHaveLength(2);
  }finally{state.clinicalOverride=null;await clinical.end();await admin.query(`DROP DATABASE ${clinicalName}`);}
 });

});
