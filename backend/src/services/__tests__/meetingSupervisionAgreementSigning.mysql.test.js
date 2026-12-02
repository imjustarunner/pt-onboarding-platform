import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import { splitSqlStatements, stripSqlLineComments } from '../../../../database/migrationSqlUtils.js';

const state = vi.hoisted(() => ({ db: null, pdf: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: {
  getConnection: () => state.db.getConnection()
} }));
vi.mock('../meetingJoinPolicy.service.js', () => ({ hasActiveMeetingMembership: async () => true }));
vi.mock('../recordingAgreementDocument.service.js', async original => ({
  ...await original(), saveRecordingAgreementPdf: state.pdf
}));
import { documentHash } from '../recordingAgreementDocument.service.js';
import { signSupervisionAgreement,ensureOnboardingSupervisionAgreements,assertOnboardingSupervisionAgreements } from '../supervisionAgreement.service.js';
import { SUPERVISION_AGREEMENT_VERSION } from '../../content/supervisionAgreement.en.js';

const socket = process.env.SUPERVISION_AGREEMENT_TEST_SOCKET;
describe.skipIf(!socket)('supervision signing with required task foreign keys', () => {
  const document = { agencyName: 'Test agency', version: SUPERVISION_AGREEMENT_VERSION,
    text: 'Test agreement', parties: [{ name: 'Supervisor' }, { name: 'Supervisee' }] };
  const hash = documentHash(document);
  const sign = userId => signSupervisionAgreement({ agreementId: 1, userId,
    input: { accepted: true, typedName: 'Test signer', documentHash: hash } });

  beforeAll(async () => {
    if (!/^\/private\/tmp\/supervision-signing-test\.[^/]+\/mysql\.sock$/.test(socket)) {
      throw new Error('Use a disposable supervision signing test database socket.');
    }
    const admin = await mysql.createConnection({ socketPath: socket, user: 'root' });
    try { await admin.query('CREATE DATABASE supervision_signing_test'); } finally { await admin.end(); }
    state.db = mysql.createPool({ socketPath: socket, user: 'root', database: 'supervision_signing_test', timezone: 'Z' });
    for (const table of ['users', 'agencies', 'icons']) {
      await state.db.query(`CREATE TABLE ${table} (id INT PRIMARY KEY${table==='users'?',is_active INT DEFAULT 1,is_archived INT DEFAULT 0':''})`);
    }
    // Use the real migrations, retaining the stricter original task requirement
    // on user-specific documents as well as the current signed_documents schema.
    const migrations = [
      ['015_add_unified_task_system.sql', sql => /^CREATE TABLE IF NOT EXISTS (tasks|document_templates|signed_documents) \(/.test(sql)],
      ['016_add_document_action_type.sql', sql => /^ALTER TABLE tasks/.test(sql)],
      ['059_add_user_documents_and_variables.sql', sql => !/^INSERT INTO/.test(sql)],
      ['1370_signed_documents_usd_nullable.sql', () => true],
      ['1517_supervision_and_clinical_recording_consent.sql', sql => /^CREATE TABLE IF NOT EXISTS supervision_agreements /.test(sql)]
    ];
    for (const [name, include] of migrations) {
      const sql = await readFile(new URL(`../../../../database/migrations/${name}`, import.meta.url), 'utf8');
      for (const statement of splitSqlStatements(stripSqlLineComments(sql))) {
        if (include(statement.trim())) await state.db.query(statement);
      }
    }
    await state.db.query('CREATE TABLE hire_portal_packets(user_id INT,agency_id INT,config_json JSON)');
    await state.db.query("INSERT INTO hire_portal_packets VALUES (8,2,?)",[JSON.stringify({onboardingContractDefaults:{source:{generationId:99},supervisionRequired:false}})]);
    await state.db.query('CREATE TABLE supervisor_assignments (id INT PRIMARY KEY, supervisor_id INT, supervisee_id INT, agency_id INT)');
    await state.db.query("ALTER TABLE users ADD first_name VARCHAR(100),ADD last_name VARCHAR(100),ADD email VARCHAR(255),ADD personal_email VARCHAR(255),ADD work_email VARCHAR(255),ADD hired_at DATETIME,ADD created_at DATETIME,ADD status VARCHAR(40),ADD role VARCHAR(40)");
    await state.db.query("ALTER TABLE agencies ADD name VARCHAR(100),ADD color_palette JSON,ADD organization_type VARCHAR(40) DEFAULT 'agency',ADD is_active INT DEFAULT 1");
    await state.db.query('CREATE TABLE agency_business_types(agency_id INT,business_type VARCHAR(40),is_enabled INT)');
    await state.db.query('CREATE TABLE user_info_field_definitions(id INT,field_key VARCHAR(100),agency_id INT)');
    await state.db.query('CREATE TABLE user_info_values(user_id INT,field_definition_id INT,value TEXT)');
    await state.db.query("ALTER TABLE supervisor_assignments ADD supervisor_type VARCHAR(30) DEFAULT 'clinical'");
    await state.db.query("INSERT INTO users(id,first_name,last_name,email,status,role) VALUES(7,'QA','Supervisor','qa-supervisor@example.com','ACTIVE_EMPLOYEE','provider'),(8,'QA','Hire','qa-hire@example.com','ONBOARDING','facilitator')");
    await state.db.query('CREATE TABLE user_activity_log(id INT PRIMARY KEY AUTO_INCREMENT,action_type VARCHAR(100),user_id INT,agency_id INT,metadata JSON)');
    await state.db.query('CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active INT DEFAULT 1)');
    await state.db.query('INSERT INTO user_agencies(user_id,agency_id) VALUES (7,2),(8,2)');
    await state.db.query('CREATE TABLE notifications(id INT PRIMARY KEY AUTO_INCREMENT,type VARCHAR(100),severity VARCHAR(20),title TEXT,message TEXT,user_id INT,agency_id INT,related_entity_type VARCHAR(100),related_entity_id INT,actor_user_id INT,actor_source VARCHAR(40),is_resolved BOOLEAN DEFAULT FALSE,resolved_at DATETIME)');
    await state.db.query('INSERT INTO agencies(id) VALUES (2)');
    await state.db.query('CREATE TABLE hire_journeys(user_id INT PRIMARY KEY,agency_id INT,onboarding_started_at DATETIME,onboarding_completed_at DATETIME)');
    await state.db.query("INSERT INTO hire_journeys VALUES(8,2,UTC_TIMESTAMP(),UTC_TIMESTAMP())");
    await state.db.query('CREATE TABLE hiring_profiles(id INT PRIMARY KEY,candidate_user_id INT UNIQUE,applied_role VARCHAR(100))');
    await state.db.query('INSERT INTO supervisor_assignments(id,supervisor_id,supervisee_id,agency_id) VALUES (4,7,8,2)');
    vi.stubEnv('GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64', Buffer.alloc(32, 1).toString('base64'));
  });

  beforeEach(async () => {
    await state.db.query('DROP TRIGGER IF EXISTS reject_second_signed_copy');
    for (const table of ['signed_documents', 'user_specific_documents', 'tasks', 'notifications', 'user_activity_log', 'supervision_agreements']) {
      await state.db.query(`DELETE FROM ${table}`);
    }
    await state.db.execute(`INSERT INTO supervision_agreements
      (id,assignment_id,agency_id,supervisor_user_id,supervisee_user_id,version,document_json,document_hash)
      VALUES (1,4,2,7,8,?,?,?)`, [document.version, JSON.stringify(document), hash]);
    state.pdf.mockReset().mockResolvedValue({ path: 'private/test-signed.pdf', hash: 'a'.repeat(64) });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (state.db) {
      try { await state.db.query('DROP DATABASE supervision_signing_test'); } finally { await state.db.end(); }
    }
  });

  async function copies() {
    const [rows] = await state.db.query(`SELECT s.user_id, s.task_id, s.signed_pdf_path, s.pdf_hash, s.audit_trail,
      t.status, t.completed_at, t.assigned_to_user_id, t.assigned_to_agency_id,
      d.user_id AS document_user_id, d.task_id AS document_task_id
      FROM signed_documents s JOIN tasks t ON t.id=s.task_id
      JOIN user_specific_documents d ON d.id=s.user_specific_document_id AND t.reference_id=d.id
      ORDER BY s.user_id`);
    return rows;
  }

  it.each([[7, 8], [8, 7]])('files both signed copies when user %s signs before %s, without duplicating retries', async (first, second) => {
    expect((await sign(first)).complete).toBe(false);
    const [[pending]]=await state.db.query('SELECT COUNT(*) AS total FROM notifications WHERE is_resolved=FALSE');
    expect(pending.total).toBe(1);
    expect(await copies()).toEqual([]);
    expect((await sign(second)).complete).toBe(true);
    const rows = await copies();
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map(row => row.task_id)).size).toBe(2);
    for (const [index, row] of rows.entries()) {
      expect(row).toMatchObject({ user_id: index + 7, assigned_to_user_id: index + 7,
        document_user_id: index + 7, document_task_id: row.task_id, assigned_to_agency_id: 2,
        status: 'completed', signed_pdf_path: 'private/test-signed.pdf', pdf_hash: 'a'.repeat(64) });
      expect(row.completed_at).toBeTruthy();
      expect(row.audit_trail).toMatchObject({ supervisionAgreementId: 1, documentHash: hash });
      expect(row.audit_trail.signers).toHaveLength(2);
    }
    await sign(first);
    await sign(second);
    const [[remaining]]=await state.db.query('SELECT COUNT(*) AS total FROM notifications WHERE is_resolved=FALSE');expect(remaining.total).toBe(0);
    expect(await copies()).toEqual(rows);
    expect(state.pdf).toHaveBeenCalledTimes(2);
  });

  it('rolls back both copies and the second signature on filing failure, then permits retry', async () => {
    await sign(7);
    await state.db.query(`CREATE TRIGGER reject_second_signed_copy BEFORE INSERT ON signed_documents FOR EACH ROW
      BEGIN IF NEW.user_id=8 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test filing failure'; END IF; END`);
    await expect(sign(8)).rejects.toThrow('Test filing failure');
    const [[agreement]] = await state.db.query('SELECT * FROM supervision_agreements WHERE id=1');
    expect(agreement.supervisor_signed_at).toBeTruthy();
    expect(agreement.supervisee_signed_at).toBeNull();
    for (const table of ['signed_documents', 'user_specific_documents', 'tasks']) {
      const [[count]] = await state.db.query(`SELECT COUNT(*) AS total FROM ${table}`);
      expect(count.total).toBe(0);
    }
    await state.db.query('DROP TRIGGER reject_second_signed_copy');
    expect((await sign(8)).complete).toBe(true);
    expect(await copies()).toHaveLength(2);
  });
  it('allows own-signature submission but requires both CURRENT signatures for activation',async()=>{
    await expect(assertOnboardingSupervisionAgreements(8,2,state.db,{employeeSubmission:true})).rejects.toMatchObject({status:409});
    await sign(8);
    await state.db.query('UPDATE supervisor_assignments SET supervisor_type=NULL');
    await expect(assertOnboardingSupervisionAgreements(8,2,state.db,{employeeSubmission:true})).resolves.toBeUndefined();
    await expect(assertOnboardingSupervisionAgreements(8,2,state.db)).rejects.toMatchObject({status:409});
    await sign(7);await expect(assertOnboardingSupervisionAgreements(8,2,state.db)).resolves.toBeUndefined();
    await state.db.query('UPDATE supervision_agreements SET version=version-1');
    await expect(assertOnboardingSupervisionAgreements(8,2,state.db,{employeeSubmission:true})).rejects.toMatchObject({status:409});
  });

  it('shows a submitted hire awaiting only the current company supervisor in the real staff queue query',async()=>{
    const source=await readFile(new URL('../../controllers/hiring.controller.js',import.meta.url),'utf8');
    const block=source.slice(source.indexOf('export const listOnboardingCandidates ='));
    const match=block.match(/`(SELECT[\s\S]*?)`,\s*\[SUPERVISION_AGREEMENT_VERSION,agencyId,agencyId\]/);
    expect(match).not.toBeNull();const sql=match[1].replace('${agencyClause}','AND ua.agency_id = 2');
    await sign(8);const [[pending]]=await state.db.execute(sql,[SUPERVISION_AGREEMENT_VERSION,2,2]);expect(pending.awaiting_supervisor_count).toBe(1);
    const [[otherCompany]]=await state.db.execute(sql,[SUPERVISION_AGREEMENT_VERSION,6,6]);expect(otherCompany.awaiting_supervisor_count).toBe(0);
    await sign(7);const [[done]]=await state.db.execute(sql,[SUPERVISION_AGREEMENT_VERSION,2,2]);expect(done.awaiting_supervisor_count).toBe(0);
  });

  it('creates the standard two-party agreement and one notice per signer when supervised onboarding starts',async()=>{
    await state.db.query('DELETE FROM supervision_agreements');const db=await state.db.getConnection();
    try{await db.beginTransaction();const first=await ensureOnboardingSupervisionAgreements(8,2,db);const second=await ensureOnboardingSupervisionAgreements(8,2,db);await db.commit();
      expect(first).toHaveLength(1);expect(second[0].id).toBe(first[0].id);expect(first[0].supervisor_signed_at).toBeNull();expect(first[0].supervisee_signed_at).toBeNull();
      const [[count]]=await db.query('SELECT COUNT(*) AS total FROM notifications');expect(count.total).toBe(2);expect(await copies()).toEqual([]);
    }catch(error){await db.rollback();throw error;}finally{db.release();}
  });

});
