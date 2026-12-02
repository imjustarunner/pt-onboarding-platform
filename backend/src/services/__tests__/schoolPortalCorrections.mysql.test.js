import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFileSync } from 'node:fs';
const h=vi.hoisted(()=>({connection:null,access:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{getConnection:async()=>h.connection,execute:async(...args)=>h.connection.execute(...args)},onTableWrite:vi.fn()}));
vi.mock('../../services/clientRecordAccess.service.js',()=>({resolveClientRecordAccess:h.access}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:async()=>({organization_type:'school'})}}));
vi.mock('../../services/providerSlots.service.js',async original=>({...await original(),adjustProviderSlots:vi.fn()}));
vi.mock('../../services/auditEvent.service.js',()=>({logAuditEvent:vi.fn()}));
import { removeClientProgram } from '../clientProgramRemoval.service.js';
import { classifySchoolSupportingDocument } from '../schoolDocumentClassification.service.js';
import { removeClientAffiliation } from '../../controllers/client.controller.js';
import ClientPhiDocument from '../../models/ClientPhiDocument.model.js';
import { isPaperPacketClient } from '../../utils/paperPacketClient.js';

const socketPath=process.env.HUB_SCOPE_MYSQL_SOCKET;
describe.skipIf(!socketPath)('school portal corrections on strict MySQL',()=>{
  let db,connection;
  const database=`school_portal_fixes_${process.pid}`;
  beforeAll(async()=>{
    db=await mysql.createConnection({socketPath,user:'root'});
    await db.query(`CREATE DATABASE ${database}`);await db.query(`USE ${database}`);
    await db.query("SET SESSION sql_mode='STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'");
    connection={execute:(...args)=>db.execute(...args),beginTransaction:()=>db.beginTransaction(),commit:()=>db.commit(),rollback:()=>db.rollback(),release:vi.fn()};h.connection=connection;
    const schema=[
      'CREATE TABLE users(id INT PRIMARY KEY)',
      'CREATE TABLE agencies(id INT PRIMARY KEY,organization_type VARCHAR(30),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0)',
      `CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,organization_id INT,provider_id INT,client_type VARCHAR(30),
        client_status_id INT,service_day VARCHAR(30),updated_by_user_id INT,onboarding_docs_json JSON,
        default_place_of_service VARCHAR(4),default_service_location_id INT)`,
      'CREATE TABLE client_statuses(id INT PRIMARY KEY,status_key VARCHAR(30))',
      'CREATE TABLE organization_affiliations(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,organization_id INT,is_active BOOLEAN)',
      'CREATE TABLE client_organization_assignments(client_id INT,organization_id INT,is_active BOOLEAN,is_primary BOOLEAN,updated_at TIMESTAMP NULL)',
      'CREATE TABLE client_provider_assignments(id INT PRIMARY KEY,client_id INT,organization_id INT,provider_user_id INT,service_day VARCHAR(30),is_active BOOLEAN,is_primary BOOLEAN,updated_by_user_id INT)',
      `CREATE TABLE client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,organization_id INT NOT NULL DEFAULT 0,
        service_kind VARCHAR(30),provider_user_id INT,is_active BOOLEAN,service_status VARCHAR(30),ended_at DATETIME,updated_by_user_id INT,
        UNIQUE KEY uq_service(client_id,agency_id,service_kind,provider_user_id,organization_id))`,
      'CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,default_place_of_service VARCHAR(4),default_service_location_id INT)',
      'CREATE TABLE agency_service_locations(id INT PRIMARY KEY,school_organization_id INT)',
      'CREATE TABLE school_client_status_email_states(client_id INT,school_organization_id INT,state_hash VARCHAR(100))',
      'CREATE TABLE school_client_status_emails(client_id INT,school_organization_id INT,delivery_status VARCHAR(30))',
      `CREATE TABLE client_phi_documents(id INT PRIMARY KEY,client_id INT,agency_id INT,school_organization_id INT,
        document_type VARCHAR(80),scan_status VARCHAR(30) DEFAULT 'clean',removed_at DATETIME,uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,
      'CREATE TABLE referral_packet_upload_drafts(id INT PRIMARY KEY,phi_document_id INT,created_client_id INT,agency_id INT,status VARCHAR(30),submission_date DATE,submitted_at DATETIME)',
      'CREATE TABLE tasks(id INT PRIMARY KEY,source_ref_type VARCHAR(80),source_ref_id VARCHAR(80),assigned_to_agency_id INT,status VARCHAR(30),updated_at TIMESTAMP NULL)',
      'CREATE TABLE task_audit_log(id INT AUTO_INCREMENT PRIMARY KEY,task_id INT,action_type VARCHAR(30),actor_user_id INT,metadata JSON)'
    ];
    for(const statement of schema)await db.query(statement);
    // Use the actual required history column, which mocked query tests cannot enforce.
    await db.query(readFileSync(new URL('../../../../database/migrations/101_create_client_status_history.sql',import.meta.url),'utf8'));
    await db.query('INSERT INTO users VALUES (9)');
    await db.query("INSERT INTO agencies(id,organization_type) VALUES (2,'agency'),(8,'school'),(30,'program')");
    await db.query('INSERT INTO organization_affiliations(agency_id,organization_id,is_active) VALUES (2,8,1),(2,30,1)');
    await db.query("INSERT INTO client_statuses VALUES (1,'waitlist')");
  });
  afterAll(async()=>{if(db){await db.query(`DROP DATABASE ${database}`);await db.end();}});
  beforeEach(async()=>{
    for(const table of ['client_status_history','task_audit_log','tasks','referral_packet_upload_drafts','client_phi_documents','client_service_enrollments','client_provider_assignments','client_organization_assignments','clients'])await db.query(`DELETE FROM ${table}`);
    await db.execute("INSERT INTO clients(id,agency_id,organization_id,provider_id,client_type,client_status_id,onboarding_docs_json) VALUES(5,2,30,7,'school',1,?)",[JSON.stringify({paperPacketSource:{documentId:40,draftId:60},paperProcessing:{documentId:40,completedSteps:['demographics']},originalEvidence:{retained:true}})]);
    await db.query('INSERT INTO client_organization_assignments VALUES(5,30,1,1,NOW())');
    await db.query("INSERT INTO client_service_enrollments(id,client_id,agency_id,organization_id,service_kind,provider_user_id,is_active) VALUES(20,5,2,30,'counseling',7,1)");
    h.access.mockResolvedValue({ok:true,client:{id:5,agency_id:2}});
  });
  it('reproduces the reported history constraint, then removes the program while retaining care',async()=>{
    await expect(db.execute("INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,to_value) VALUES(5,9,'program_affiliation',NULL)")).rejects.toMatchObject({code:'ER_BAD_NULL_ERROR'});
    await expect(removeClientProgram({clientId:5,agencyId:2,organizationId:30,actorUserId:9},{getConnection:async()=>connection})).resolves.toMatchObject({ok:true});
    const [[client]]=await db.query('SELECT organization_id,provider_id FROM clients WHERE id=5');expect(client).toEqual({organization_id:2,provider_id:7});
    const [[service]]=await db.query('SELECT id,organization_id,is_active FROM client_service_enrollments WHERE id=20');expect(service).toEqual({id:20,organization_id:0,is_active:1});
    const [[history]]=await db.query('SELECT to_value,changed_by_user_id FROM client_status_history');expect(history).toEqual({to_value:'removed',changed_by_user_id:9});
  });
  it('allows support to remove the last primary school and records a non-null destination',async()=>{
    await db.query("UPDATE clients SET organization_id=8,provider_id=NULL WHERE id=5");
    await db.query('UPDATE client_organization_assignments SET organization_id=8 WHERE client_id=5');
    const req={params:{id:'5',organizationId:'8'},query:{importAgencyId:'2',replacementSchoolId:'0'},get:()=> '2',user:{id:9,role:'support'}};
    const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();
    await removeClientAffiliation(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.json).toHaveBeenCalledWith({ok:true,organizationId:2});
    const [[affiliation]]=await db.query('SELECT is_active,is_primary FROM client_organization_assignments');expect(affiliation).toEqual({is_active:0,is_primary:0});
    const [[history]]=await db.query('SELECT to_value FROM client_status_history');expect(history.to_value).toBe('removed');
    const [[client]]=await db.query('SELECT client_type FROM clients WHERE id=5');expect(client.client_type).toBe('clinical');
  });
  it('retains a corrected school document and its draft while excluding it from packet processing',async()=>{
    await db.query('UPDATE clients SET organization_id=8 WHERE id=5');
    await db.query("INSERT INTO client_phi_documents(id,client_id,agency_id,school_organization_id,document_type) VALUES(40,5,2,8,'full_paper_enrollment')");
    await db.query("INSERT INTO referral_packet_upload_drafts(id,phi_document_id,created_client_id,agency_id,status) VALUES(60,40,5,2,'submitted')");
    await db.query("INSERT INTO tasks VALUES(70,'paper_packet_processing','60',2,'pending',NOW())");
    await classifySchoolSupportingDocument({clientId:5,agencyId:2,documentId:40,actorId:9},{getConnection:async()=>connection});
    const [[doc]]=await db.query('SELECT document_type FROM client_phi_documents');expect(doc.document_type).toBe('school_supporting_document');
    const [[client]]=await db.query('SELECT \'SCHOOL_UPLOAD\' AS source,onboarding_docs_json FROM clients WHERE id=5');
    expect(isPaperPacketClient(client)).toBe(false);expect(client.onboarding_docs_json.originalEvidence).toEqual({retained:true});
    expect(await ClientPhiDocument.findSchoolPaperPacketsForClient(5)).toEqual([]);
    const [[task]]=await db.query('SELECT status FROM tasks');expect(task.status).toBe('overridden');
    const [[audit]]=await db.query('SELECT action_type,actor_user_id FROM task_audit_log');expect(audit).toEqual({action_type:'overridden',actor_user_id:9});
    const [[draft]]=await db.query('SELECT status FROM referral_packet_upload_drafts');expect(draft.status).toBe('submitted');
    await expect(classifySchoolSupportingDocument({clientId:5,agencyId:2,documentId:40,actorId:9},{getConnection:async()=>connection})).resolves.toMatchObject({alreadyClassified:true});
  });
});
