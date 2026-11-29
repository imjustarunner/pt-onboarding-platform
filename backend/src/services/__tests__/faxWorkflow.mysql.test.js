// Opt-in only. This test pins every connection to a disposable localhost server.
// Cloud OCR/KMS/storage and staff authentication are replaced with synthetic fixtures.
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
if (process.env.FAX_WORKFLOW_TEST_DATABASE !== 'local-disposable') throw new Error('Set FAX_WORKFLOW_TEST_DATABASE=local-disposable; start a disposable MySQL on 127.0.0.1:33473.');
Object.assign(process.env, { NODE_ENV: 'test', SKIP_DB_CONNECT: '1', DB_HOST: '127.0.0.1', DB_PORT: '33473', DB_NAME: 'fax_workflow_test', DB_USER: 'fax_workflow_test', DB_PASSWORD: 'fax-local-test-only',
  CLINICAL_DB_HOST: '127.0.0.1', CLINICAL_DB_PORT: '33473', CLINICAL_DB_NAME: 'fax_workflow_test', CLINICAL_DB_USER: 'fax_workflow_test', CLINICAL_DB_PASSWORD: 'fax-local-test-only',
  FAMILY_BILLING_ENCRYPTION_KEY_BASE64: Buffer.alloc(32, 7).toString('base64'), CLIENT_CHAT_ENCRYPTION_KEY_BASE64: Buffer.alloc(32, 8).toString('base64') });
const fixture = vi.hoisted(() => ({ settings: null, pool: null, failDocument: false, objects: new Map(), ctx: null }));
vi.mock('../auricwell/clientMessaging.js', () => ({ practiceMessagingContext: async practiceId => ({ ...fixture.ctx, practiceId, accountId: '00000000-0000-4000-8000-000000000000' }),
  linkedStaffMessagingContext: async () => fixture.ctx }));
vi.mock('../auricwell/sharedProviders.js', () => ({ staffIdentity: async () => ({ active: true, userId: 9 }), hydrateProviders: vi.fn(), providerMetadata: vi.fn() }));
vi.mock('../auricwell/sharedPatients.js', () => ({ owningAgency: async (ctx, db) => {
  const [[row]] = await db.execute('SELECT agency_id FROM auricwell_practices WHERE id=?', [ctx.practiceId]); return row.agency_id;
}, hydratePatient: vi.fn(), hydratePatients: vi.fn(), createSharedPatient: vi.fn(), updateSharedPatient: vi.fn() }));
vi.mock('../auricwell/sharedAppointments.js', () => ({ hydrateAppointments: vi.fn(), createSharedAppointment: vi.fn(), updateSharedAppointment: vi.fn() }));
vi.mock('../auricwell/platformIntegrations.js', () => ({ platformIntegrations: async () => ({ settings: fixture.settings }) }));
vi.mock('../../models/Client.model.js', () => ({ default: {
  create: async (payload, { executor }) => {
    const [result] = await executor.execute('INSERT INTO clients (agency_id,organization_id,full_name) VALUES (?,?,?)', [payload.agency_id, payload.organization_id, payload.full_name]); return { id: result.insertId };
  }, findById: async id => { const [[row]] = await fixture.pool.execute('SELECT * FROM clients WHERE id=?', [id]); return row; }
} }));
vi.mock('../documentEncryption.service.js', () => ({ default: {
  encryptBuffer: async bytes => ({ encryptedBuffer: Buffer.from(bytes).map(byte => byte ^ 91), encryptionKeyId: 'synthetic-kms', encryptionWrappedKeyB64: 'synthetic', encryptionIvB64: 'iv', encryptionAuthTagB64: 'tag', encryptionAlg: 'test-only' }),
  decryptBuffer: async ({ encryptedBuffer }) => Buffer.from(encryptedBuffer).map(byte => byte ^ 91)
} }));
vi.mock('../storage.service.js', () => ({ default: { getGCSBucket: async () => ({ file: path => ({
  save: async bytes => { if (fixture.failDocument) throw new Error('synthetic storage failure'); fixture.objects.set(path, bytes); }, delete: async () => fixture.objects.delete(path)
}) }) } }));
vi.mock('../demographicsImport.service.js', () => ({ encryptDemographicsPayload: () => ({ synthetic: 'encrypted' }) }));
vi.mock('../guardianIntakeEncryption.service.js', () => ({ encryptGuardianIntake: () => ({ ciphertextB64: 'synthetic', ivB64: 'iv', authTagB64: 'tag', keyId: 'v1' }) }));
let admin, repo, fax, intake, workflow;
const practiceId = '10000000-0000-4000-8000-000000000000';
const schema = `
CREATE TABLE agencies (id INT PRIMARY KEY);
CREATE TABLE users (id INT PRIMARY KEY,role VARCHAR(40),status VARCHAR(40),is_active TINYINT DEFAULT 1,is_archived TINYINT DEFAULT 0);
CREATE TABLE user_agencies (user_id INT,agency_id INT,is_active TINYINT DEFAULT 1);
CREATE TABLE clients (id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,organization_id INT,full_name VARCHAR(255),demographics_phi_enc TEXT,email VARCHAR(255),address_street VARCHAR(255),address_city VARCHAR(100),address_state VARCHAR(40),address_zip VARCHAR(20));
CREATE TABLE support_tickets (id INT AUTO_INCREMENT PRIMARY KEY,school_organization_id INT,agency_id INT,created_by_user_id INT NULL,created_by_source_key VARCHAR(64),source_channel VARCHAR(24),subject VARCHAR(255),question TEXT NULL,status VARCHAR(32),priority VARCHAR(16),target_scope VARCHAR(20),topic VARCHAR(32),client_id INT NULL,question_ciphertext MEDIUMTEXT,question_iv VARCHAR(64),question_auth_tag VARCHAR(64),question_encryption_key_id VARCHAR(64));
CREATE TABLE notifications (id INT AUTO_INCREMENT PRIMARY KEY,type VARCHAR(80),severity VARCHAR(20),title VARCHAR(255),message TEXT,user_id INT,agency_id INT,related_entity_type VARCHAR(40),related_entity_id INT,actor_user_id INT NULL,actor_source VARCHAR(80));
CREATE TABLE referral_directory_entries (id INT PRIMARY KEY,agency_id INT,is_active BOOLEAN,approval_status VARCHAR(24));
CREATE TABLE client_phi_documents (id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,agency_id INT,school_organization_id INT,storage_path VARCHAR(255),original_name VARCHAR(255),document_title VARCHAR(255),document_type VARCHAR(40),mime_type VARCHAR(100),uploaded_by_user_id INT,is_encrypted BOOLEAN,encryption_key_id VARCHAR(255),encryption_wrapped_key TEXT,encryption_iv VARCHAR(100),encryption_auth_tag VARCHAR(100),encryption_alg VARCHAR(40));
CREATE TABLE phi_document_audit_logs (document_id INT,client_id INT,action VARCHAR(40),actor_user_id INT,metadata JSON);
CREATE TABLE client_guardian_intake_profiles (client_id INT,profile_encrypted TEXT,encryption_iv_b64 VARCHAR(100),encryption_auth_tag_b64 VARCHAR(100),encryption_key_id VARCHAR(100),source VARCHAR(40));
INSERT INTO agencies VALUES (7),(8);
INSERT INTO users (id,role,status) VALUES (9,'support','ACTIVE');
INSERT INTO user_agencies (user_id,agency_id) VALUES (9,7);
INSERT INTO referral_directory_entries VALUES (10,7,TRUE,'approved');`;
const migration = name => readFile(new URL(`../../../../database/migrations/${name}`, import.meta.url), 'utf8');
beforeAll(async () => {
  admin = await mysql.createConnection({ host: '127.0.0.1', port: 33473, user: 'root', password: '', multipleStatements: true });
  await admin.query('CREATE DATABASE fax_workflow_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query("CREATE USER 'fax_workflow_test'@'localhost' IDENTIFIED BY 'fax-local-test-only'");
  await admin.query("GRANT ALL ON fax_workflow_test.* TO 'fax_workflow_test'@'localhost'");
  await admin.query('USE fax_workflow_test'); await admin.query(schema);
  await admin.query(await migration('1495_auricwell_product.sql'));
  await admin.query('ALTER TABLE auricwell_records ADD COLUMN canonical_client_id INT NULL, ADD COLUMN canonical_appointment_id INT UNSIGNED NULL');
  await admin.query(await migration('1495_fax_intake_referral_links.sql'));
  await admin.query('ALTER TABLE fax_intake_drafts ADD COLUMN fax_referral_id CHAR(36) NULL');
  await admin.query(await migration('1843_inbound_fax_tickets.sql'));
  repo = await import('../auricwell/repository.js'); fixture.pool = repo.pool;
  fax = await import('../auricwell/faxMessaging.js'); intake = await import('../faxIntake.service.js'); workflow = await import('../faxWorkflow.service.js');
  fixture.ctx = { practiceId, accountId: '20000000-0000-4000-8000-000000000000', actorType: 'staff', permissions: ['schedule'], settings: { phiActivatedAt: 'test' } };
  await admin.execute("INSERT INTO auricwell_practices (id,agency_id,slug,name,status,settings) VALUES (?,7,'synthetic','Synthetic','active',?)", [practiceId, repo.seal(fixture.ctx.settings, `auricwell:practice:${practiceId}`)]);
  fixture.settings = { notifyre: { apiToken: 'synthetic', baaReference: 'synthetic', webhookSecret: 'synthetic' }, clientMessaging: { routes: [{ practiceId, mainNumber: '+17195550100', faxNumber: '+17195550888', faxVerifiedAt: 'test', faxEnabled: false }] } };
});
afterAll(async () => {
  if (fixture.pool) await fixture.pool.end();
  if (admin) { await admin.query('DROP DATABASE IF EXISTS fax_workflow_test'); await admin.query("DROP USER IF EXISTS 'fax_workflow_test'@'localhost'"); await admin.end(); }
});
const event = id => ({ Event: 'fax_received', Timestamp: Math.floor(Date.now()/1000), Payload: { ID: id, From: '+17195550444', To: '+17195550888', Pages: 1 } });
async function received(id) {
  await fax.acceptFaxEvent(fixture.settings, event(id));
  return (await fax.faxInbox(fixture.ctx)).records.find(row => row.data.carrierId === id);
}
async function draft(record) {
  return intake.saveFaxDraft({ buffer: Buffer.from('%PDF-synthetic'), mimeType: 'application/pdf', pages: [], candidates: [], agencyId: 7, organizationId: 7, userId: 9,
    source: { practiceId, faxId: record.id, accountId: fixture.ctx.accountId } });
}
const create = draftId => intake.createClientFromFax({ payload: { agency_id: 7, organization_id: 7 }, userId: 9,
  fax: { draftId, entryId: 10, reviewed: true, fields: { client_full_name: 'Synthetic Client', referrer_contact: 'Synthetic Referrer' } } });
it('applies migration idempotently; concurrent callbacks create one encrypted ticket with an automation actor', async () => {
  await admin.query(await migration('1843_inbound_fax_tickets.sql'));
  await Promise.all([fax.acceptFaxEvent(fixture.settings,event('same-fax')),fax.acceptFaxEvent(fixture.settings,event('same-fax'))]);
  const [[counts]] = await admin.query('SELECT (SELECT COUNT(*) FROM support_tickets) tickets,(SELECT COUNT(*) FROM notifications) notifications,(SELECT COUNT(*) FROM inbound_fax_tickets) links');
  expect(counts).toEqual({ tickets: 1, notifications: 1, links: 1 });
  const [[ticket]] = await admin.query('SELECT * FROM support_tickets');
  expect(ticket.created_by_user_id).toBeNull(); expect(ticket.question).toBeNull(); expect(ticket.question_ciphertext).toBeTruthy(); expect(ticket.source_channel).toBe('fax');
  const [[audit]] = await admin.query("SELECT actor_id FROM auricwell_audit WHERE action='fax.support_ticket_created'");
  expect(audit.actor_id).toBe('00000000-0000-4000-8000-000000000000');
  expect((await fax.faxInbox(fixture.ctx)).number).toBe('+17195550888');
});
it('rolls back the whole inbound receipt when a ticket notification cannot be persisted, then retries once', async () => {
  await admin.query("CREATE TRIGGER fax_test_notification_failure BEFORE INSERT ON notifications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic notification failure'");
  await expect(fax.acceptFaxEvent(fixture.settings,event('retry-fax'))).rejects.toThrow('synthetic notification failure');
  const [[row]] = await admin.query('SELECT COUNT(*) n FROM support_tickets'); expect(row.n).toBe(1);
  const inbox = await fax.faxInbox(fixture.ctx); expect(inbox.records.some(row => row.data.carrierId === 'retry-fax')).toBe(false);
  await admin.query('DROP TRIGGER fax_test_notification_failure'); await received('retry-fax');
});
it('two independently reviewed drafts of the same fax create one client, document and attributed referral', async () => {
  const record = await received('intake-fax');
  const drafts = await Promise.all([draft(record),draft(record)]);
  const clients = await Promise.all(drafts.map(create)); expect(clients[0].id).toBe(clients[1].id);
  const [[counts]] = await admin.query('SELECT (SELECT COUNT(*) FROM clients) clients,(SELECT COUNT(*) FROM client_phi_documents) documents,(SELECT COUNT(*) FROM client_referral_links) referrals');
  expect(counts).toEqual({ clients: 1, documents: 1, referrals: 1 });
  const [[link]] = await admin.query('SELECT f.client_id,t.client_id ticket_client_id FROM inbound_fax_tickets f JOIN support_tickets t ON t.id=f.ticket_id WHERE f.fax_record_id=?',[record.id]);
  expect(link.client_id).toBe(clients[0].id); expect(link.ticket_client_id).toBe(clients[0].id);
  const stored = await repo.get(fixture.ctx,'fax',record.id); expect(stored.data.referralEntryId).toBe(10); expect(stored.data.phiDocumentId).toBeTruthy();
  const [[referral]] = await admin.query('SELECT direction,created_by_user_id FROM client_referral_links'); expect(referral).toEqual({ direction: 'incoming', created_by_user_id: 9 });
  expect((await create(drafts[0])).id).toBe(clients[0].id);
});
it('rolls back the client and document if ticket linking fails; the encrypted draft remains retryable', async () => {
  const record = await received('rollback-fax'), id = await draft(record);
  await admin.query("CREATE TRIGGER fax_test_link_failure BEFORE UPDATE ON support_tickets FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic ticket failure'");
  await expect(create(id)).rejects.toThrow('No client was created');
  const [[count]] = await admin.query('SELECT COUNT(*) n FROM clients'); expect(count.n).toBe(1);
  const [[row]] = await admin.query('SELECT client_id,payload_encrypted FROM fax_intake_drafts WHERE id=?',[id]); expect(row.client_id).toBeNull(); expect(row.payload_encrypted).toBeTruthy();
  await admin.query('DROP TRIGGER fax_test_link_failure'); expect((await create(id)).id).toBeTruthy();
});
it('does not overwrite a staff-linked existing client or accept a foreign agency', async () => {
  const record = await received('linked-fax');
  await admin.query('UPDATE support_tickets SET client_id=(SELECT MIN(id) FROM clients) WHERE id=?',[record.data.supportTicketId]);
  await expect(create(await draft(record))).rejects.toThrow('already linked');
  await expect(workflow.lockFaxIntakeSource({ practiceId, faxId: record.id, accountId: fixture.ctx.accountId },8,9,repo.pool)).rejects.toMatchObject({ status: 403 });
});
it('reports missing migration and encryption as inbound readiness blockers', async () => {
  const key = process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64;
  try {
    delete process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64;
    const inbox = await fax.faxInbox(fixture.ctx);
    expect(inbox.canReceive).toBe(false); expect(inbox.blockers.join(' ')).toContain('encryption');
  } finally { process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64 = key; }
  await admin.query('RENAME TABLE inbound_fax_tickets TO inbound_fax_tickets_test_backup');
  try {
    const inbox = await fax.faxInbox(fixture.ctx);
    expect(inbox.canReceive).toBe(false); expect(inbox.blockers.join(' ')).toContain('1843');
  } finally { await admin.query('RENAME TABLE inbound_fax_tickets_test_backup TO inbound_fax_tickets'); }
});
