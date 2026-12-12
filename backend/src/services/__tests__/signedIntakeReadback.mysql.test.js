import { expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const fixture=vi.hoisted(()=>({main:null,clinical:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>fixture.main.execute(...args)},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:(...args)=>fixture.clinical.execute(...args)}}));
vi.mock('../billingReportIngest.service.js',()=>({listBillingEncountersForClient:async()=>[]}));
vi.mock('../../utils/noteAidClientAgency.js',()=>({collectChartScope:async()=>({agencyIds:[14],clientIds:[212]})}));
import {listClientMedicalRecordRows} from '../medicalRecordList.service.js';
import {readNoteClaimRecord} from '../noteClaimConfiguration.service.js';

const socketPath=process.env.BILLING_TEST_MYSQL_SOCKET;
it.skipIf(!socketPath)('reads a signed intake, retained draft, diagnoses, setting and claim NPIs across separate databases',async()=>{
  expect(socketPath).toMatch(/^\/(?:private\/)?tmp\//);
  const prefix='aqc29_test_'+randomUUID().replaceAll('-','');
  const server=await mysql.createConnection({socketPath,user:'root'});
  try {
    for (const side of ['main','clinical']) {
      await server.query('CREATE DATABASE '+prefix+'_'+side);
      fixture[side]=await mysql.createConnection({socketPath,user:'root',database:prefix+'_'+side,multipleStatements:true});
    }
    const {main,clinical}=fixture;
    await main.query(`CREATE TABLE agencies(id INT,timezone VARCHAR(32));
      INSERT INTO agencies VALUES(14,'America/Denver');
      CREATE TABLE users(id INT,first_name VARCHAR(40),last_name VARCHAR(40)); INSERT INTO users VALUES(8,'Synthetic','Clinician');
      CREATE TABLE clients(id INT,agency_id INT,is_demo INT); INSERT INTO clients VALUES(212,14,0);
      CREATE TABLE clinical_note_drafts(id INT,user_id INT,agency_id INT,client_id INT,clinical_session_id INT,office_event_id INT,archived_at DATETIME,updated_at DATETIME,output_json JSON);
      INSERT INTO clinical_note_drafts VALUES(77,8,14,212,91,NULL,NULL,NOW(),'{}');
      CREATE TABLE client_intake_note_drafts(id INT,client_id INT,agency_id INT,status VARCHAR(20),service_code VARCHAR(20),session_context_enc TEXT,scrubbed_input_enc TEXT,note_body_enc TEXT,note_sections_json_enc TEXT,confirmed_dx_json JSON,suggested_dx_json JSON,created_at DATETIME,updated_at DATETIME,finalized_at DATETIME);
      CREATE TABLE office_events(id INT,start_at DATETIME,end_at DATETIME,service_code VARCHAR(20),client_id INT,status VARCHAR(20),assigned_provider_id INT,booked_provider_id INT,clinical_session_id INT,recurrence_group_id INT,booking_plan_id INT,standing_assignment_id INT);
      CREATE TABLE provider_schedule_events(id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(20),client_id INT,agency_id INT,title VARCHAR(20),provider_id INT);
      CREATE TABLE appointment_participants(appointment_id INT,client_id INT);
      CREATE TABLE appointments(id INT,start_at DATETIME,source_timezone VARCHAR(32),end_at DATETIME,service_code VARCHAR(20),status VARCHAR(20),agency_id INT,office_event_id INT,provider_schedule_event_id INT,clinical_session_id INT,provider_user_id INT);
      INSERT INTO appointments VALUES(20,'2025-12-08 18:00:00','America/Denver','2025-12-08 19:00:00','90791','completed',14,NULL,NULL,91,8);
      INSERT INTO appointment_participants VALUES(20,212);`);
    await clinical.query(`CREATE TABLE clinical_sessions(id INT,agency_id INT,client_id INT,provider_user_id INT,scheduled_start_at DATETIME,scheduled_end_at DATETIME,service_code VARCHAR(20),place_of_service VARCHAR(4),metadata_json JSON,created_at DATETIME);
      INSERT INTO clinical_sessions VALUES(91,14,212,8,'2025-12-08 18:00:00','2025-12-08 19:00:00','90791',NULL,'{}',NOW());
      CREATE TABLE clinical_notes(id INT,agency_id INT,client_id INT,clinical_session_id INT,provider_signed_at DATETIME,provider_signed_by_user_id INT,created_by_user_id INT,covering_rendered_by_user_id INT,created_at DATETIME,updated_at DATETIME,is_deleted INT,title VARCHAR(50),note_type VARCHAR(30),metadata_json JSON,primary_diagnosis_id INT);
      INSERT INTO clinical_notes VALUES(19,14,212,91,NOW(),8,8,NULL,NOW(),NOW(),0,'Synthetic intake','INTAKE','{}',NULL);
      CREATE TABLE clinical_note_revision_heads(clinical_note_id INT,agency_id INT,original_revision_id INT,effective_revision_id INT,pending_revision_id INT);
      INSERT INTO clinical_note_revision_heads VALUES(19,14,50,51,52);
      CREATE TABLE clinical_note_revisions(id INT,agency_id INT,clinical_note_id INT,revision_number INT,snapshot_json JSON);
      CREATE TABLE clinical_diagnoses(id INT,agency_id INT,client_id INT,icd10_code VARCHAR(20),description TEXT);
      CREATE TABLE clinical_claims(id INT,agency_id INT,client_id INT,clinical_session_id INT,clinical_note_id INT,claim_number VARCHAR(50),claim_status VARCHAR(20),claim_lifecycle VARCHAR(20),payer_sequence INT,parent_claim_id INT,metadata_json JSON,is_deleted INT,billing_npi VARCHAR(10),rendering_npi VARCHAR(10),place_of_service VARCHAR(4));
      INSERT INTO clinical_claims VALUES(3,14,212,91,NULL,NULL,'READY','ready',1,NULL,'{}',0,'1200000001','1200000002','10');
      CREATE TABLE clinical_claim_references(clinical_claim_id INT,agency_id INT,public_reference VARCHAR(50));
      INSERT INTO clinical_claim_references VALUES(3,14,'014-2026-12-003');
      CREATE TABLE clinical_claim_sessions(clinical_claim_id INT,agency_id INT,clinical_note_id INT,clinical_session_id INT);`);
    for(const [id,setting,codes] of [[50,'Original site',['OLD']],[51,'Synthetic office',['F41.1','F43.21']],[52,'Pending site',['PENDING']]]) {
      await clinical.execute('INSERT INTO clinical_note_revisions VALUES(?,14,19,?,?)',[id,id-49,JSON.stringify({encounterContext:{locationLabel:setting,placeOfService:'11'},metadataJson:{structuredChart:{diagnoses:codes.map(code=>({code}))}}})]);
    }
    const getRows=()=>listClientMedicalRecordRows({agencyId:14,clientId:212});
    const visit=await getRows();
    expect(visit).toHaveLength(1);
    expect(visit[0]).toMatchObject({note_status:'signed',clinical_note_id:19,clinical_session_id:91,appointment_id:20,clinical_claim_id:3,
      place_of_service:'11',service_location_label:'Synthetic office',diagnosis_text:'F41.1; F43.21',provider_last_name:'Clinician'});
    expect(visit[0]).not.toHaveProperty('draft_id');
    const note={id:19,agency_id:14,client_id:212,clinical_session_id:91,note_type:'INTAKE',provider_signed_at:'2025-12-08 19:00:00'};
    expect(await readNoteClaimRecord(note,clinical)).toMatchObject({claim_reference:'014-2026-12-003',place_of_service:'10',billing_npi:'1200000001',rendering_npi:'1200000002',link_rank:3});
    expect(await readNoteClaimRecord({...note,note_type:'CONTACT_NOTE'},clinical)).toBeNull();
    const impactSql=await readFile(new URL('../../../scripts/aqc29SignedIntakeImpact.sql',import.meta.url),'utf8');
    await clinical.query('CREATE SQL SECURITY DEFINER VIEW reporting_aqc29_signed_intake_v1 AS '+impactSql.replaceAll('onboarding_stage.',prefix+'_main.'));
    const [impact]=await clinical.query('SELECT * FROM reporting_aqc29_signed_intake_v1');
    expect(impact[0]).toMatchObject({signed_intakes:1,session_pos_blank_documented_pos_available:1,with_encounter_only_direct_claim:1,with_active_draft_on_same_encounter:1,with_direct_claim_pos_difference:1,with_direct_claim_missing_npi:0});
    await clinical.query("INSERT INTO clinical_notes SELECT 20,agency_id,client_id,clinical_session_id,provider_signed_at,provider_signed_by_user_id,created_by_user_id,NULL,created_at,updated_at,0,'Another signed note',note_type,metadata_json,NULL FROM clinical_notes WHERE id=19");
    expect(await readNoteClaimRecord(note,clinical)).toBeNull();
    await clinical.query('INSERT INTO clinical_claim_sessions VALUES(3,14,19,91)');
    expect(await readNoteClaimRecord(note,clinical)).toMatchObject({link_rank:2,claim_reference:'014-2026-12-003'});
    expect(await readNoteClaimRecord({...note,client_id:888},clinical)).toBeNull();
    await clinical.query("UPDATE clinical_note_revisions SET snapshot_json=JSON_SET(snapshot_json,'$.encounterContext',JSON_OBJECT('placeOfService',NULL,'locationLabel',NULL)) WHERE id=51");
    await clinical.query('DELETE FROM clinical_notes WHERE id=20');
    expect((await getRows())[0]).toMatchObject({place_of_service:null,service_location_label:null});
    expect((await main.query('SELECT archived_at FROM clinical_note_drafts WHERE id=77'))[0][0].archived_at).toBeNull();
  } finally {
    for (const side of ['main','clinical']) {
      if (fixture[side]) await fixture[side].end();
      await server.query('DROP DATABASE IF EXISTS '+prefix+'_'+side);
    }
    await server.end();
  }
});
