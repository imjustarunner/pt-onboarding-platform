import {it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {splitSqlStatements,stripSqlLineComments} from '../../utils/migrationSql.js';
vi.mock('../claimMdWorkflow.service.js',()=>({recordClaimEvent:async({agencyId,claimId,eventType},db)=>{await db.execute('INSERT INTO test_events(agency_id,claim_id,event_type) VALUES(?,?,?)',[agencyId,claimId,eventType]);}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn(async()=>[[]])},onTableWrite:vi.fn()}));
import {visitsWithoutClaim} from '../chartClaimVisits.service.js';
import {loadBillingWorkItems} from '../billingWorkItems.service.js';
import {loadClinicalBillingApproval} from '../billingClinicalApproval.service.js';
import {createClaimResubmission} from '../claimResubmission.service.js';

it.skipIf(process.env.BILLING_WORKLIST_LOCAL_MYSQL_TEST!=='1' && !process.env.BILLING_TEST_MYSQL_SOCKET && process.env.BILLING_FOLLOWUP_MYSQL_TEST!=='1' && process.env.FEE_SCHEDULE_MYSQL_TEST!=='1')('MySQL work queue and immutable follow-up claims retain source records and exact tenant/encounter links',async()=>{
 const db=await mysql.createConnection(process.env.BILLING_WORKLIST_LOCAL_MYSQL_TEST==='1'?{host:'127.0.0.1',port:33319,user:'root',timezone:'+00:00'}:process.env.BILLING_TEST_MYSQL_SOCKET?{socketPath:process.env.BILLING_TEST_MYSQL_SOCKET,user:'root',timezone:'+00:00'}:{host:'127.0.0.1',port:process.env.FEE_SCHEDULE_MYSQL_TEST==='1'?33317:33316,user:'root',password:'synthetic-root-only',timezone:'+00:00'});
 const schema=`billing_work_${randomUUID().replaceAll('-','')}`;
 try{
  await db.query(`CREATE DATABASE ${schema}`);await db.query(`USE ${schema}`);
  for(const ddl of [
   `CREATE TABLE clinical_sessions(rendering_provider_user_id INT,id INT PRIMARY KEY,agency_id INT,client_id INT,appointment_id INT,office_event_id INT,provider_user_id INT,service_code VARCHAR(10),place_of_service VARCHAR(3),duration_minutes INT,service_location_id INT,updated_at DATETIME,scheduled_start_at DATETIME,scheduled_end_at DATETIME,source_timezone VARCHAR(64),metadata_json JSON,encounter_status VARCHAR(20))`,
   `CREATE TABLE clinical_claim_sessions(agency_id INT,clinical_session_id INT)`,
   `CREATE TABLE clinical_notes(id INT PRIMARY KEY,agency_id INT,client_id INT,clinical_session_id INT,is_deleted INT DEFAULT 0,provider_signed_at DATETIME,supervisor_cosigned_at DATETIME,supervisor_cosigned_by_user_id INT,is_billable INT,metadata_json JSON,note_type VARCHAR(30))`,
   `CREATE TABLE clinical_note_revision_heads(clinical_note_id INT,agency_id INT,effective_revision_id INT,pending_revision_id INT)`,
   `CREATE TABLE clinical_note_revisions(id INT,agency_id INT,requires_supervisor_cosign INT,responsible_supervisor_user_id INT,snapshot_json JSON,origin VARCHAR(20))`,
   `CREATE TABLE clinical_note_revision_approvals(revision_id INT,agency_id INT,approved_at DATETIME)`,
   `CREATE TABLE clinical_note_revision_signatures(revision_id INT,signature_action VARCHAR(40))`,
   `CREATE TABLE clinical_claims(id BIGINT PRIMARY KEY AUTO_INCREMENT,clinical_session_id INT,agency_id INT,client_id INT,claim_status VARCHAR(20),amount_cents INT,currency_code VARCHAR(3),claim_payload TEXT,metadata_json JSON,created_by_user_id INT,clinical_note_id INT,payer_name VARCHAR(100),destination_payer_id VARCHAR(30),billing_npi VARCHAR(10),rendering_npi VARCHAR(10),taxonomy_code VARCHAR(10),place_of_service VARCHAR(3),date_of_service DATE,claim_lifecycle VARCHAR(30),diagnosis_codes_json JSON,payer_sequence INT DEFAULT 1,parent_claim_id INT,is_deleted INT DEFAULT 0,claim_number VARCHAR(30),billing_revision INT DEFAULT 0,claimmd_last_status VARCHAR(30),claimmd_submitted_at DATETIME,claimmd_claim_id VARCHAR(40),claimmd_connection_id VARCHAR(120),updated_at DATETIME,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,
   `CREATE TABLE clinical_claim_lines(id INT PRIMARY KEY AUTO_INCREMENT,clinical_claim_id INT,line_number INT,procedure_code VARCHAR(10),modifiers_json JSON,units DECIMAL(8,2),charge_cents INT,diagnosis_pointers JSON,clinical_note_id INT,service_date DATE)`,
   `CREATE TABLE clinical_claim_change_requests(agency_id INT,clinical_session_id INT,status VARCHAR(30))`,
   `CREATE TABLE clinical_note_drafts(id INT,agency_id INT,client_id INT,user_id INT,clinical_session_id INT,office_event_id INT,service_code VARCHAR(10),date_of_service DATE,updated_at DATETIME,archived_at DATETIME)`,
   `CREATE TABLE appointments(id INT,agency_id INT,clinical_session_id INT,office_event_id INT,provider_user_id INT,service_code VARCHAR(10),start_at DATETIME,end_at DATETIME,source_timezone VARCHAR(64),updated_at DATETIME,status VARCHAR(20))`,
   `CREATE TABLE appointment_participants(appointment_id INT,client_id INT,role VARCHAR(20))`,
   `CREATE TABLE clients(id INT,agency_id INT,full_name VARCHAR(100),initials VARCHAR(10),is_demo INT DEFAULT 0,billing_insurance_payload TEXT)`,
   `CREATE TABLE users(id INT,first_name VARCHAR(40),last_name VARCHAR(40),credential VARCHAR(60),role VARCHAR(40),title VARCHAR(80),is_active TINYINT DEFAULT 1,is_archived TINYINT DEFAULT 0,status VARCHAR(40))`,
   `CREATE TABLE user_agencies(agency_id INT,user_id INT,claim_billing_mode VARCHAR(40))`,
   `CREATE TABLE supervisor_assignments(id INT PRIMARY KEY,agency_id INT,supervisee_id INT,supervisor_id INT,supervisor_type VARCHAR(30),is_primary INT)`,
   `CREATE TABLE agency_service_locations(id INT PRIMARY KEY,agency_id INT,name VARCHAR(100))`,
   `CREATE TABLE test_events(agency_id INT,claim_id INT,event_type VARCHAR(40))`
  ])await db.query(ddl);
  const addendaSql=await fs.readFile(new URL('../../../../database/clinical_migrations/013_addenda_interventions_billing_audit.sql',import.meta.url),'utf8');
  await db.query(addendaSql.match(/CREATE TABLE IF NOT EXISTS clinical_note_addenda\b[\s\S]*?;/)[0]);
  const referencesSql=await fs.readFile(new URL('../../../../database/clinical_migrations/029_claim_display_references.sql',import.meta.url),'utf8');
  for(const statement of splitSqlStatements(stripSqlLineComments(referencesSql)))await db.query(statement);
  await db.query(`INSERT INTO clients(id,agency_id,full_name) VALUES(10,1,'DEMO One'),(20,2,'DEMO Other')`);
  await db.query(`INSERT INTO users(id,first_name,last_name) VALUES(90,'DEMO','Provider'),(91,'DEMO','Supervisor'),(92,'Avery','Mentor'),(93,'Riley','Mentor'),(94,'Inactive','Mentor')`);
  await db.query("UPDATE users SET is_archived=1 WHERE id=94");
  await db.query(`INSERT INTO supervisor_assignments VALUES (1,1,90,92,'clinical',1),(2,1,90,93,'clinical',0),(3,1,90,94,'clinical',0),(4,2,90,91,'clinical',1),(5,1,90,91,'billing',1),(6,1,90,90,'clinical',1)`);
  await db.query(`INSERT INTO agency_service_locations VALUES(12,1,'Synthetic service location')`);
  await db.query(`INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,service_code,scheduled_start_at,scheduled_end_at,encounter_status) VALUES(1,1,10,90,'H0002','2025-01-02','2025-01-02 01:00','completed'),(2,1,10,90,'90834','2025-01-03','2025-01-03 01:00','completed'),(3,1,10,90,'90834','2099-01-03','2099-01-03 01:00','scheduled'),(4,2,20,90,'H0002','2025-01-02','2025-01-02 01:00','completed')`);
  await db.query(`INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,supervisor_cosigned_at,supervisor_cosigned_by_user_id,is_billable) VALUES(11,1,10,1,'2025-01-02','2025-01-02',91,1),(14,2,20,4,'2025-01-02','2025-01-02',91,1)`);
  await db.query(`INSERT INTO clinical_note_revision_heads VALUES(11,1,101,NULL),(14,2,104,NULL)`);
  await db.query(`INSERT INTO clinical_note_revisions VALUES(101,1,1,91,'{"isBillable":true,"encounterContext":{"dateOfService":"2025-01-02","serviceCode":"H0002","placeOfService":"10","billingPrimaryUnits":1,"durationMinutes":60,"serviceLocationId":12},"metadataJson":{"structuredChart":{"diagnoses":[{"icd10_code":"R69"}]}}}','original'),(104,2,1,91,'{}','original')`);
  await db.query(`INSERT INTO clinical_note_addenda(clinical_note_id,agency_id,client_id,body,created_by_user_id) VALUES(11,1,10,'Synthetic signed-note addendum',90),(11,2,20,'Other-practice fixture',90)`);
  await db.query(`INSERT INTO clinical_note_drafts(id,agency_id,client_id,user_id,clinical_session_id,service_code,date_of_service) VALUES(21,1,10,90,2,'90834','2025-01-03'),(22,1,10,90,NULL,'90791','2025-01-04')`);
  const deps={clinical:db,main:db};let result=await loadBillingWorkItems([1],deps);
  expect(result.items).toHaveLength(2);expect(result.items.find(r=>r.clinical_note_id===11)).toMatchObject({stage:'ready_to_submit',canPrepareClaim:true,client_name:'DEMO One',supervisor_name:'DEMO Supervisor',place_of_service:'10'});
  expect(result.items.find(r=>r.clinical_note_id===11)).toMatchObject({note_addendum_count:1,diagnosis_codes:['R69'],duration_minutes:60,service_location_id:12,clinical_place_of_service:'10'});
  expect(result.items.find(r=>r.clinical_note_id===11)).toMatchObject({assigned_supervisor_names:'Avery Mentor, Riley Mentor',supervisor_name:'DEMO Supervisor'});
  expect(result.items.find(r=>r.stage==='draft')).toMatchObject({assigned_supervisor_names:'Avery Mentor, Riley Mentor',billing_provider_user_id:null,supervisor_name:null});
  expect(result.items.filter(r=>r.stage==='draft')).toHaveLength(1);expect(result.items.some(r=>r.clinical_session_id===3)).toBe(false);expect(result.items.some(r=>r.draft_id===22)).toBe(false);
  await db.query("INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,service_code,encounter_status,scheduled_start_at,scheduled_end_at) VALUES(18,1,10,90,'H0004','completed','2025-01-04 12:00','2025-01-04 13:00')");
  result=await loadBillingWorkItems([1],deps);
  expect(result.items.find(r=>r.clinical_session_id===18)).toMatchObject({stage:'note_needed',assigned_supervisor_names:'Avery Mentor, Riley Mentor',billing_provider_user_id:null,claimId:null});
  // Recovery and the queue must agree on a legacy-observed, author-only H0002.
  await db.query(`INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,service_code,encounter_status) VALUES(5,1,10,90,'H0002','completed')`);
  await db.query(`INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,is_billable) VALUES(15,1,10,5,'2025-01-03',1)`);
  await db.query(`INSERT INTO clinical_note_revision_heads VALUES(15,1,105,NULL)`);
  await db.query(`INSERT INTO clinical_note_revisions VALUES(105,1,0,NULL,'{"isBillable":true}','original')`);
  result=await loadBillingWorkItems([1],deps);
  expect(result.items.find(r=>r.clinical_note_id===15)).toMatchObject({stage:'pending_review',canPrepareClaim:false});
  expect(await loadClinicalBillingApproval({noteId:15,agencyId:1},db)).toMatchObject({stage:'pending_review',approved:false});
  expect(await loadClinicalBillingApproval({noteId:15,agencyId:2},db)).toMatchObject({approved:false});
  await db.query(`INSERT INTO clinical_note_revision_signatures VALUES(105,'initial_author_sign')`);
  result=await loadBillingWorkItems([1],deps);
  expect(result.items.find(r=>r.clinical_note_id===15)).toMatchObject({stage:'ready_to_submit',canPrepareClaim:true});
  expect(await loadClinicalBillingApproval({noteId:15,agencyId:1},db)).toMatchObject({stage:'ready_to_submit',approved:true});
  await db.query(`INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,service_code,encounter_status) VALUES(6,1,10,90,'H0002','completed'),(7,1,10,90,'H0002','completed')`);
  await db.query(`INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,is_billable,metadata_json) VALUES(16,1,10,6,'2025-01-03',1,'{"structuredChart":{"diagnoses":[{"icd10_code":"F41.9"}]}}'),(17,1,10,7,NULL,1,'{"structuredChart":{"diagnoses":[{"icd10_code":"F41.9"}]}}')`);
  result=await loadBillingWorkItems([1],deps);
  expect(result.items.find(r=>r.clinical_note_id===16)).toMatchObject({diagnosis_codes:['F41.9'],note_addendum_count:0});
  expect(result.items.find(r=>r.clinical_note_id===17)).toMatchObject({diagnosis_codes:[]});
  await db.query(`INSERT INTO clinical_claims(id,clinical_session_id,agency_id,client_id,clinical_note_id,claim_lifecycle,billing_revision,amount_cents,payer_name,metadata_json,diagnosis_codes_json,date_of_service) VALUES(30,1,1,10,11,'paid',2,1000,'Synthetic payer','{"clinicalVersion":{"revisionId":101,"contentHash":"saved"}}','["R69"]','2025-01-02')`);
  await db.query(`INSERT INTO clinical_claim_lines(clinical_claim_id,line_number,procedure_code,units,charge_cents,diagnosis_pointers,clinical_note_id,service_date) VALUES(30,1,'H0002',1,1000,'[1]',11,'2025-01-02')`);
  const [[before]]=await db.query('SELECT * FROM clinical_claims WHERE id=30');
  const pool={getConnection:async()=>({...db,execute:db.execute.bind(db),beginTransaction:db.beginTransaction.bind(db),commit:db.commit.bind(db),rollback:db.rollback.bind(db),release:()=>{}})};
  const input={agencyId:1,claimId:30,actorUserId:91,kind:'replacement',revision:2,reason:'Correct approved diagnosis context',attested:true,payerSupportsElectronicCorrection:true,payerControlNumber:'TEST-ICN'};
  const created=await createClaimResubmission(input,pool);expect(created.claimTransmitted).toBe(false);expect(created.claimId).not.toBe(30);
  const repeated=await createClaimResubmission(input,pool);expect(repeated).toMatchObject({claimId:created.claimId,alreadyExists:true});
  const [[after]]=await db.query('SELECT * FROM clinical_claims WHERE id=30');expect(after).toEqual(before);
  const [[clone]]=await db.query('SELECT * FROM clinical_claims WHERE id=?',[created.claimId]);expect(clone.claim_lifecycle).toBe('draft');expect(clone.claim_number).toBe(null);expect(clone.metadata_json.clinicalVersion).toEqual(before.metadata_json.clinicalVersion);
  const [[lines]]=await db.query('SELECT COUNT(*) n FROM clinical_claim_lines WHERE clinical_claim_id=?',[created.claimId]);expect(lines.n).toBe(1);
  const [[events]]=await db.query('SELECT COUNT(*) n FROM test_events');expect(events.n).toBe(2);
  result=await loadBillingWorkItems([1],deps);expect(result.items.find(r=>r.claimId===created.claimId)).toMatchObject({stage:'ready_to_submit',canReviewClaim:true,resubmission_type:'replacement',billing_revision:0,claim_reference:expect.stringMatching(/^001-\d{4}-\d{2}-\d+$/)});
  expect(result.items.some(r=>r.claimId===30)).toBe(false);
  expect(result.items.find(r=>r.claimId===created.claimId)).toMatchObject({claim_reference:created.claimReference,claim_root_id:30,attempt_count:2,attempt_ids:[30,created.claimId]});
  await expect(createClaimResubmission({...input,kind:'void'},pool)).rejects.toThrow('already exists');
  await db.query("UPDATE clinical_claims SET claim_lifecycle='rejected',claimmd_submitted_at=NOW(),claimmd_claim_id='demo-response' WHERE id=?",[created.claimId]);
  const retry=await createClaimResubmission({...input,claimId:created.claimId,revision:0,kind:'original_retry'},pool);
  expect(retry).toMatchObject({rootClaimId:30,claimReference:created.claimReference,attemptNumber:3});
  const [[saved]]=await db.query('SELECT metadata_json FROM clinical_claims WHERE id=?',[retry.claimId]);
  expect(saved.metadata_json.resubmission).toMatchObject({sourceClaimId:created.claimId,rootClaimId:30,patientControlNumber:created.patientControlNumber});
  result=await loadBillingWorkItems([1],deps);
  expect(result.items.filter(r=>r.claimId)).toHaveLength(1);
  expect(result.items.find(r=>r.claimId===retry.claimId)).toMatchObject({claim_reference:created.claimReference,attempt_count:3,attempt_ids:[30,created.claimId,retry.claimId]});
  await expect(createClaimResubmission(input,pool)).rejects.toThrow('newer submission attempt');
  const [[originalAfterRetries]]=await db.query('SELECT * FROM clinical_claims WHERE id=30');expect(originalAfterRetries).toEqual(before);

  const ddl = 'CREATE TABLE booking_cancellation_policies (id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,name VARCHAR(200),scope_level VARCHAR(40),business_type VARCHAR(40),service_code VARCHAR(20),notice_hours INT,late_fee_cents INT,no_show_fee_cents INT,late_package_action VARCHAR(20),is_active INT,sort_order INT,payer_type VARCHAR(30),provider_category INT,provider_level INT,customer_tier_id VARCHAR(20),modality VARCHAR(20))';
  await db.query(ddl);
  const sql = await fs.readFile(new URL('../../../../database/migrations/1964_counseling_attendance_fee_defaults.sql',import.meta.url),'utf8');
  await db.query(sql);await db.query(sql);
  const [fees] = await db.query('SELECT service_code,late_fee_cents,no_show_fee_cents FROM booking_cancellation_policies ORDER BY service_code');
  expect(fees.map(f=>[f.service_code,f.late_fee_cents,f.no_show_fee_cents])).toEqual([[null,8000,10000],['90832',8000,10000],['90834',8000,10000],['90837',8000,10000]]);
  await db.query('ALTER TABLE clinical_sessions ADD effective_service_code VARCHAR(16),ADD billing_encounter_id INT');
  await db.query('ALTER TABLE clinical_claim_sessions ADD clinical_claim_id INT');
  await db.query('CREATE TABLE billing_encounters(id INT,agency_id INT,client_id INT,clinical_session_id INT)');
  await db.query(`INSERT INTO clinical_sessions(id,agency_id,client_id,service_code,encounter_status,source_timezone,scheduled_start_at)
    VALUES(101,1,55,'90832','completed','America/Denver','2026-12-05 01:10'),(102,1,55,'90832','completed',NULL,NULL),
    (103,1,55,'90832','completed',NULL,NULL),(104,1,55,'90832','completed',NULL,NULL),(105,1,55,'90832','completed',NULL,NULL),
    (106,1,55,'90832','completed',NULL,NULL),(107,1,55,'90832','no_show',NULL,NULL),(108,2,55,'90832','completed',NULL,NULL)`);
  await db.query(`INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id) VALUES(175,1,55,105)`);
  await db.query(`INSERT INTO clinical_claims(id,clinical_session_id,agency_id,client_id,clinical_note_id,date_of_service) VALUES
    (195,102,1,55,NULL,'2026-12-04'),(196,NULL,1,55,175,'2026-12-04')`);
  await db.query('INSERT INTO clinical_claim_sessions(agency_id,clinical_session_id,clinical_claim_id) VALUES(1,103,195)');
  await db.query('INSERT INTO billing_encounters VALUES(990,1,55,104),(991,1,55,NULL),(992,2,55,101)');
  await db.query('UPDATE clinical_sessions SET billing_encounter_id=991 WHERE id=106');
  expect(await visitsWithoutClaim(1,55,db,db)).toEqual([{sessionId:101,serviceCode:'90832',dateOfService:'2026-12-04'}]);
  await db.query('CREATE TABLE IF NOT EXISTS clinical_work_archives(id INT,agency_id INT,restored_at DATETIME)');
  await db.query('CREATE TABLE IF NOT EXISTS clinical_work_archive_resources(archive_id INT,resource_type VARCHAR(30),resource_id INT)');
  await db.query('UPDATE clients SET is_demo=1');
  await db.query('INSERT INTO clients(id,agency_id,is_demo) VALUES(55,1,0)');
  const impactSql = await fs.readFile(new URL('../../../scripts/aqc29BillingImpact.sql',import.meta.url),'utf8');
  await db.query('CREATE SQL SECURITY DEFINER VIEW reporting_aqc29_visit_claim_v1 AS '+impactSql.replaceAll('onboarding_stage.',schema+'.'));
  const [impact] = await db.query('SELECT * FROM reporting_aqc29_visit_claim_v1');
  expect(impact[0]).toEqual({measure:'completed_without_link',record_count:1,agency_count:1});
  const feeImpact = await fs.readFile(new URL('../../../scripts/aqc29AttendanceImpact.sql',import.meta.url),'utf8');
  await db.query('ALTER TABLE appointments ADD cancellation_policy_id INT, ADD parent_agency_id INT, ADD product_origin VARCHAR(30), ADD business_type VARCHAR(30), ADD package_entitlement_id INT');
  await db.query('CREATE TABLE appointment_billing(appointment_id INT,responsible_client_id INT,amount_cents INT,payment_status VARCHAR(20),settlement_mode VARCHAR(20),package_entitlement_id INT)');
  await db.query("INSERT INTO appointments(id,agency_id,service_code,status,product_origin,cancellation_policy_id) VALUES(901,1,'90832','no_show','full_suite',1)");
  await db.query("INSERT INTO appointment_billing VALUES(901,55,17500,'fee_pending','self_pay_only',NULL)");
  await db.query('CREATE SQL SECURITY DEFINER VIEW reporting_aqc29_attendance_v1 AS '+feeImpact);
  const [feeExposure] = await db.query('SELECT * FROM reporting_aqc29_attendance_v1');
  expect(feeExposure[0]).toMatchObject({with_linked_policy:1,differs_from_linked_policy_now:1,agencies_with_difference:1});
 }finally{await db.query(`DROP DATABASE IF EXISTS ${schema}`);await db.end();}
},20000);
