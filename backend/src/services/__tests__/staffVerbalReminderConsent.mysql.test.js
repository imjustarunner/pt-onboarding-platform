import { beforeAll, afterAll, beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

// Real SQL, named locks and transactions. Authorization and carrier delivery are
// synthetic boundaries; these tests never use an application or carrier account.
const runtime = vi.hoisted(() => ({ db: null, senders: {}, latestIntake: null }));
vi.mock('../staffReminderRecipientPreferences.service.js',()=>({
  reminderRecipientPreferences:vi.fn(async()=>({email:true,sms:false,optionalReminders:true})),
  additionalReminderRecipients:vi.fn(async()=>[])
}));
vi.mock('../../config/database.js', () => ({ default: {
  execute: (...args) => runtime.db.execute(...args), getConnection: () => runtime.db.getConnection()
} }));
vi.mock('../clientAccountSupportAccess.service.js', () => ({ requireClientAccountSupport: vi.fn(async () => ({ id: 101, agency_id: 2, client_type: 'school' })) }));
vi.mock('../appointmentFamilyRecipients.service.js', () => ({ authorizedAppointmentNoticeRecipient: vi.fn(async () => ({ id: 101, agency_id: 2 })) }));
vi.mock('../sharedCareNumber.service.js', () => ({ configuredReminderNumberId: async () => 3, getSharedCareNumber: async () => runtime.senders.care }));
vi.mock('../providerSmsRelayIdentity.service.js', () => ({ resolveRelayFamily: async () => ({ guardianUserId: 55 }) }));
vi.mock('../smsCompliance.service.js', () => ({
  getSmsSender: async from => Object.values(runtime.senders).find(sender => sender.phone_number === from),
  resolveRegisteredSmsSender: async ({ purpose }) => runtime.senders[purpose]?.phone_number,
  isSmsSuppressed: async (...args) => (await vi.importActual('../smsCompliance.service.js')).isSmsSuppressed(...args)
}));
vi.mock('../intakeCommunicationChoices.service.js', () => ({ latestIntakeCommunicationChoices: async () => runtime.latestIntake }));
vi.mock('../clientSmsStartConsent.service.js', () => ({ clientStartPurposes: () => [], clientSmsStartAllowed: async () => false }));
import { recordStaffCombinedTextConsent, recordStaffVerbalReminderConsent, staffReminderConsentContext, reviewedVerbalReminderGrant } from '../staffVerbalReminderConsent.service.js';
import { VERBAL_CLIENT_TEXT_CONSENT_VERSION, verbalClientTextDisclosure, VERBAL_TEXT_PROGRAMS, verbalReminderDisclosure, verbalProviderDisclosure } from '../../utils/staffVerbalReminderConsent.js';
import { notifyrePhoneKey } from '../notifyreRecipientState.service.js';
import { recordAffirmativeClientTexts, enableCampaignReminderPreferences, CLIENT_TEXT_CONSENT_VERSION } from '../clientTextConsent.service.js';

describe.runIf(process.env.MOBILE_MYSQL_TEST === '1')('saved verbal text consent with actual MySQL evidence and locks', () => {
  const name = `verbal_sms_release_${process.pid}_${Date.now()}`, phone = '+13035550100', user = { id: 19, role: 'support' };
  let admin, send, refresh;
  const registration = { provider: 'notifyre', brandId: 'synthetic-brand', campaignId: 'synthetic-campaign', brandName: 'Synthetic Practice', legalName: 'Synthetic Practice LLC', resellerId: 'synthetic', supportContact: 'support@example.invalid', website: 'https://example.invalid', privacyUrl: 'https://example.invalid/privacy', termsUrl: 'https://example.invalid/terms', evidenceUrl: 'https://example.invalid/consent', purposes: ['reminders','care'], keywordOwner: 'notifyre', approved: true, numberLinked: true };
  const input = (purpose = 'reminders') => ({ purpose, recipientId: 55, phone, method: 'phone', collectedAt: new Date(Date.now() - 60000).toISOString(), attested: true, authorityConfirmed: true, phoneConfirmed: true, version: VERBAL_TEXT_PROGRAMS[purpose].version, disclosure: (purpose === 'reminders' ? verbalReminderDisclosure : verbalProviderDisclosure)({ name: 'Synthetic Practice' }, runtime.senders[purpose].registration), requestKey: randomUUID() });
  const save = (evidence, actor = user) => recordStaffVerbalReminderConsent({ user: actor, clientId: 101, input: evidence, sendConfirmation: send, refreshReminders: refresh });
  const approve = purpose => { const program = VERBAL_TEXT_PROGRAMS[purpose]; Object.assign(runtime.senders[purpose].registration, { [program.approval + 'Approved']: true, [program.approval + 'Version']: program.version }); };
  const resume = (eventId, purpose = 'reminders', overrides = {}) => ({ purpose, recipientId: 55, phone, resumeConsentEventId: eventId, ...overrides });
  beforeAll(async () => {
    const options = { host: '127.0.0.1', port: Number(process.env.MOBILE_MYSQL_PORT || 3408), user: 'root', password: process.env.MOBILE_MYSQL_PASSWORD || '', multipleStatements: true, timezone: '+00:00' };
    if(process.env.CI==='true'){
      expect(process.env.MOBILE_MYSQL_PORT).toMatch(/^[1-9]\d{0,4}$/);
      expect(options.port).toBeLessThanOrEqual(65535);
    }
    admin = await mysql.createConnection(options);
    if(process.env.CI==='true')expect((await admin.query('SELECT VERSION() v'))[0][0].v).toMatch(/^8\./);
    await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    runtime.db = mysql.createPool({ ...options, database: name, connectionLimit: 6 });
    await runtime.db.query(await readFile(new URL('../../../../database/migrations/1538_sms_campaign_consent.sql', import.meta.url), 'utf8'));
    await runtime.db.query(await readFile(new URL('../../../../database/migrations/1948_guardian_sms_failure_emails.sql', import.meta.url), 'utf8'));
    await runtime.db.query(`
      CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(255),official_name VARCHAR(255),slug VARCHAR(128),phone_number VARCHAR(30),feature_flags JSON,is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0);
      CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(50),last_name VARCHAR(50),email VARCHAR(255),phone_number VARCHAR(30),personal_phone VARCHAR(30),work_phone VARCHAR(30),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,status_expires_at DATETIME,terminated_at DATETIME,status VARCHAR(32));
      CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,full_name VARCHAR(255),date_of_birth DATE,contact_phone VARCHAR(30),email VARCHAR(255),status VARCHAR(32),compliance_archived_at DATETIME,client_type VARCHAR(32),organization_id INT,provider_id INT,client_status_id INT);
      CREATE TABLE client_statuses(id INT PRIMARY KEY,status_key VARCHAR(32),label VARCHAR(100));
      CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_active BOOLEAN);
      CREATE TABLE client_provider_assignments(client_id INT,organization_id INT,provider_user_id INT,is_active BOOLEAN);
      CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN);
      CREATE TABLE client_service_enrollments(client_id INT,agency_id INT,provider_user_id INT,service_status VARCHAR(32),is_active BOOLEAN);
      CREATE TABLE client_guardians(client_id INT,guardian_user_id INT,access_enabled BOOLEAN,relationship_type VARCHAR(32));
      CREATE TABLE auricwell_sms_phone_state(phone_key CHAR(64) PRIMARY KEY,blocked BOOLEAN DEFAULT 0);
      CREATE TABLE twilio_opt_in_state(client_id INT,number_id INT,status VARCHAR(32));
      CREATE TABLE twilio_numbers(id INT PRIMARY KEY, agency_id INT, phone_number VARCHAR(30), number_purpose VARCHAR(32), status VARCHAR(32), is_active BOOLEAN);
      CREATE TABLE agency_campaign_opt_outs(agency_id INT,user_id INT);
      CREATE TABLE client_session_notification_preferences(agency_id INT,client_id INT,guardian_user_id INT,channels_json JSON,optional_reminders_enabled BOOLEAN,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(agency_id,client_id,guardian_user_id));
      CREATE TABLE family_notification_choices(agency_id INT,client_id INT,guardian_user_id INT,recipient_hash CHAR(64),phone_hash CHAR(64),choices_json JSON,revision INT,PRIMARY KEY(agency_id,client_id,guardian_user_id));
      CREATE TABLE user_activity_log(id INT AUTO_INCREMENT PRIMARY KEY,action_type VARCHAR(100),user_id INT,agency_id INT,metadata JSON);
    `);
    await runtime.db.query(await readFile(new URL('../../../../database/migrations/1877_imported_guardian_notification_choices.sql', import.meta.url), 'utf8'));
    await runtime.db.query("INSERT INTO imported_guardian_notification_choices(agency_id,client_id,guardian_user_id,affiliation_id,email_hash,email_enabled,sms_enabled,source_reminders,recorded_by_user_id) VALUES(2,101,55,8,REPEAT('a',64),1,1,'Reminder consent only',19)");
    await runtime.db.query(await readFile(new URL('../../../../database/migrations/1892_imported_provider_text_consent.sql', import.meta.url), 'utf8'));
  });
  beforeEach(async () => {
    vi.stubEnv('NOTIFYRE_CLIENT_CAMPAIGNS_JSON', JSON.stringify({ '2': { brandId: 'synthetic-brand', campaignId: 'synthetic-campaign' } }));
    for (const [key, value] of Object.entries({ NOTIFYRE_ENABLED: 'true', NOTIFYRE_API_TOKEN: 'synthetic-not-a-credential', NOTIFYRE_WEBHOOK_SECRET: 'synthetic-not-a-credential', NOTIFYRE_BAA_REFERENCE: 'synthetic-fixture' })) vi.stubEnv(key, value);
    send = vi.fn(async () => ({ sid: 'synthetic-delivery-id' })); refresh = vi.fn(); runtime.latestIntake = null;
    runtime.senders = Object.fromEntries(['reminders','care'].map((purpose, index) => [purpose, { id: index + 3, agency_id: 2, scope: 'campaign:synthetic-campaign', phone_number: `+1303555010${index + 1}`, registration: { ...registration } }]));
    await runtime.db.query('DROP TRIGGER IF EXISTS fail_synthetic_consent_audit');
    for (const table of ['twilio_numbers','sms_sender_registrations','sms_recipient_permissions','sms_permission_events','user_activity_log','client_session_notification_preferences','family_notification_choices','auricwell_sms_phone_state','client_guardians','client_provider_assignments','client_agency_assignments','client_service_enrollments','user_agencies','clients','users','agencies']) await runtime.db.query(`DELETE FROM ${table}`);
    await runtime.db.query(`INSERT INTO agencies(id,name,official_name) VALUES(2,'Synthetic Practice','Synthetic Practice LLC');
      INSERT INTO users(id,first_name,last_name,email,phone_number) VALUES(55,'Synthetic','Guardian','guardian@example.invalid','${phone}');
      INSERT INTO clients(id,agency_id,full_name,date_of_birth,contact_phone,email,status,compliance_archived_at,client_type) VALUES(101,2,'Synthetic child','2015-01-01',NULL,NULL,'ACTIVE',NULL,'school');
      INSERT INTO client_guardians VALUES(101,55,1,'guardian');
      INSERT INTO family_notification_choices VALUES(2,101,55,NULL,NULL,JSON_OBJECT('appointments','email','schedule_changes','email','school_sessions','none'),1);`);
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => { await runtime.db?.end(); if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end(); } });

  it('saves immutable pending evidence without enabling preferences or sending', async () => {
    const saved = await save(input()); expect(saved).toMatchObject({ recorded: true, activated: false, confirmation: 'not_sent' });
    const [events] = await runtime.db.query('SELECT * FROM sms_permission_events'); expect(events).toHaveLength(1); expect(events[0].status).toBe('pending'); expect(events[0].evidence_json.actorUserId).toBe(19);
    expect((await runtime.db.query('SELECT * FROM sms_recipient_permissions'))[0]).toEqual([]);
    expect((await runtime.db.query('SELECT * FROM client_session_notification_preferences'))[0]).toEqual([]);
    expect(send).not.toHaveBeenCalled(); expect(refresh).not.toHaveBeenCalled();
    const context = await staffReminderConsentContext(user, 101); expect(context.recipients[0].textChoices.reminders).toMatchObject({ state: 'pending', canActivateSaved: false }); expect(context.programs.reminders.activationBlocked).toContain('carrier approved');
  });
  it('activates the original event once, keeps its original actor/time and preserves email choices', async () => {
    const collected = input(), saved = await save(collected), [[before]] = await runtime.db.execute('SELECT * FROM sms_permission_events WHERE id=?', [saved.consentEventId]);
    approve('reminders'); const result = await save(resume(saved.consentEventId), { id: 20, role: 'support' }); expect(result).toMatchObject({ activated: true, confirmation: 'accepted', reminderSchedule: 'updated' });
    expect((await runtime.db.execute('SELECT * FROM sms_permission_events WHERE id=?', [saved.consentEventId]))[0][0]).toEqual(before);
    const [[preferences]] = await runtime.db.query('SELECT channels_json FROM client_session_notification_preferences'); expect(preferences.channels_json).toMatchObject({ email: true, sms: true });
    const [[family]] = await runtime.db.query('SELECT choices_json FROM family_notification_choices'); expect(family.choices_json.appointments).toBe('both');
    expect(send).toHaveBeenCalledTimes(1); expect(send.mock.calls[0][0]).toMatchObject({ purpose: 'reminders', from: '+13035550101' }); expect(send.mock.calls[0][0].body).toContain('NOREMIND');
    await save(resume(saved.consentEventId)); expect(send).toHaveBeenCalledTimes(1); expect(refresh).toHaveBeenCalledTimes(1);
    const context = await staffReminderConsentContext(user, 101); expect(context.recipients[0].textChoices.reminders).toMatchObject({ state: 'verbal', confirmation: 'accepted' });
  });
  it('requires separate purpose approvals and sends separate welcomes from the selected lines', async () => {
    approve('reminders'); const reminder = await save(input()); const pendingCare = await save(input('care'));
    expect(reminder.activated).toBe(true); expect(pendingCare.activated).toBe(false); expect(send).toHaveBeenCalledTimes(1);
    approve('care'); expect((await save(resume(pendingCare.consentEventId, 'care'))).activated).toBe(true);
    expect(send).toHaveBeenCalledTimes(2); expect(send.mock.calls.map(([message]) => [message.purpose, message.from])).toEqual([['reminders','+13035550101'],['care','+13035550102']]);
    expect(send.mock.calls[1][0].body).toContain('NOPROVIDER'); expect(refresh).toHaveBeenCalledTimes(1);
    const [permissions] = await runtime.db.query('SELECT purpose FROM sms_recipient_permissions ORDER BY purpose'); expect(permissions.map(p => p.purpose)).toEqual(['care','reminders']);
  });
  it('serializes simultaneous retries with one attestation, activation and welcome', async () => {
    approve('reminders'); const evidence = input(); const results = await Promise.all([save(evidence), save(evidence)]);
    expect(results.filter(r => r.activated)).toHaveLength(1); expect(results.filter(r => r.duplicate)).toHaveLength(1); expect(send).toHaveBeenCalledTimes(1);
    const [events] = await runtime.db.query('SELECT status FROM sms_permission_events'); expect(events).toHaveLength(2); expect(events.map(e => e.status).sort()).toEqual(['opted_in','pending']);
  });
  it('rejects changed phone, disclosure and revoked relationships when resuming', async () => {
    const saved = await save(input()); approve('reminders');
    await runtime.db.query("UPDATE users SET phone_number='+13035550199' WHERE id=55"); await expect(save(resume(saved.consentEventId))).rejects.toThrow('phone number changed');
    await expect(save(resume(saved.consentEventId, 'reminders', { phone: '+13035550199' }))).rejects.toThrow('fresh consent');
    await runtime.db.query(`UPDATE users SET phone_number='${phone}' WHERE id=55`); runtime.senders.reminders.registration.brandName = 'Changed disclosure brand';
    await expect(save(resume(saved.consentEventId))).rejects.toThrow('fresh consent'); runtime.senders.reminders.registration.brandName = registration.brandName;
    await runtime.db.query('UPDATE client_guardians SET access_enabled=0'); await expect(save(resume(saved.consentEventId))).rejects.toThrow('current eligible'); expect(send).not.toHaveBeenCalled();
    expect((await runtime.db.query('SELECT * FROM sms_recipient_permissions'))[0]).toEqual([]);
  });
  it('keeps NOPROVIDER independent and never clears account STOP', async () => {
    approve('reminders'); approve('care'); await runtime.db.execute("INSERT INTO sms_recipient_permissions(scope_key,phone,purpose,status,evidence_json) VALUES(?,?,'care','opted_out',?)", [runtime.senders.care.scope, phone, JSON.stringify({ source: 'inbound_noprovider' })]);
    expect((await save(input())).activated).toBe(true); await expect(save(input('care'))).rejects.toThrow('opted out'); expect(send).toHaveBeenCalledTimes(1);
    await runtime.db.execute('INSERT INTO auricwell_sms_phone_state(phone_key,blocked) VALUES(?,1)', [notifyrePhoneKey(phone)]);
    await expect(save(input())).rejects.toThrow('selected STOP'); expect((await runtime.db.query('SELECT blocked FROM auricwell_sms_phone_state'))[0][0].blocked).toBe(1);
    expect((await runtime.db.query("SELECT status FROM sms_recipient_permissions WHERE purpose='care'"))[0][0].status).toBe('opted_out'); expect(send).toHaveBeenCalledTimes(1);
  });
  it('honors a later intake decline before activating saved consent', async () => {
    const evidence = input(), saved = await save(evidence); approve('reminders'); runtime.latestIntake = { smsPreference: 'no', signedAt: new Date().toISOString() };
    await expect(save(resume(saved.consentEventId))).rejects.toThrow('declined texts after'); expect(send).not.toHaveBeenCalled(); expect((await runtime.db.query('SELECT * FROM sms_recipient_permissions'))[0]).toEqual([]);
  });
  it('rolls back evidence, permissions and preferences when the audit write fails', async () => {
    approve('reminders'); await runtime.db.query("CREATE TRIGGER fail_synthetic_consent_audit BEFORE INSERT ON user_activity_log FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic audit failure'");
    await expect(save(input())).rejects.toThrow('synthetic audit failure');
    for (const table of ['sms_permission_events','sms_recipient_permissions','client_session_notification_preferences']) expect((await runtime.db.query(`SELECT * FROM ${table}`))[0]).toEqual([]);
    expect(send).not.toHaveBeenCalled(); expect(refresh).not.toHaveBeenCalled();
  });
  it('rechecks the exact recipient phone when consuming a recorded grant', async () => {
    approve('reminders'); await save(input()); const [[permission]] = await runtime.db.query("SELECT evidence_json FROM sms_recipient_permissions WHERE purpose='reminders'");
    const context = { evidence: permission.evidence_json, agencyId: 2, clientId: 101, phone, recipientUserId: 55, purpose: 'reminders', sender: runtime.senders.reminders };
    expect(await reviewedVerbalReminderGrant(context)).toMatchObject({ source: 'staff_verbal', actorUserId: 19 });
    await runtime.db.query("UPDATE users SET phone_number='+13035550199' WHERE id=55"); expect(await reviewedVerbalReminderGrant(context)).toBeNull();
  });
  it('activates both registered lines on the verbal attestation and authorizes receipt delivery without START', async () => {
    const flags = { smsReminderNumberId: 3, smsSharedCareNumberId: 4 };
    await runtime.db.execute("UPDATE agencies SET slug='itsco', feature_flags=? WHERE id=2", [JSON.stringify(flags)]);
    for (const [purpose, sender] of Object.entries(runtime.senders)) {
      Object.assign(sender, {
        agency_slug: 'itsco', agency_feature_flags: flags, campaign_id: registration.campaignId,
        status: 'active', is_active: 1, number_purpose: purpose === 'care' ? 'clinical_care' : 'client_reminders'
      });
      await runtime.db.execute('INSERT INTO twilio_numbers VALUES (?,?,?,?,?,?)',
        [sender.id, sender.agency_id, sender.phone_number, sender.number_purpose, sender.status, sender.is_active]);
      await runtime.db.execute('INSERT INTO sms_sender_registrations (number_id,campaign_id,registration_json) VALUES (?,?,?)',
        [sender.id, sender.campaign_id, JSON.stringify(sender.registration)]);
    }
    const { prepareSmsDelivery, recordedReminderConsent, recordedProviderTextConsent } = await vi.importActual('../smsCompliance.service.js');
    const accepted = [];
    send.mockImplementation(async message => {
      accepted.push(await prepareSmsDelivery(message));
      return { sid: 'synthetic-carrier-receipt' };
    });
    const evidence = {
      ...input(), purpose: 'both', version: VERBAL_CLIENT_TEXT_CONSENT_VERSION,
      disclosure: verbalClientTextDisclosure({ name: 'Synthetic Practice' }, registration)
    };
    const submit = () => recordStaffCombinedTextConsent({ user, clientId: 101, input: evidence, sendConfirmation: send, refreshReminders: refresh });
    const result = await submit();
    for (const purpose of ['reminders', 'care']) {
      expect(result.outcomes[purpose]).toMatchObject({ activated: true, confirmation: 'accepted', pendingReason: null });
    }
    expect(accepted).toMatchObject([
      { purpose: 'reminders', from: runtime.senders.reminders.phone_number, body: expect.stringContaining('NOREMIND') },
      { purpose: 'care', from: runtime.senders.care.phone_number, body: expect.stringContaining('NOPROVIDER') }
    ]);
    for (const receipt of accepted) {
      expect(receipt.body).toContain('STOP');
      expect(receipt.body).not.toContain('START');
    }
    for (const readConsent of [recordedReminderConsent, recordedProviderTextConsent]) {
      await expect(readConsent(2, phone, { clientId: 101, recipientUserId: 55, requireActive: true }))
        .resolves.toMatchObject({ source: 'staff_verbal', actorUserId: user.id });
    }
    await submit();
    expect(send).toHaveBeenCalledTimes(2);
    await runtime.db.execute('INSERT INTO auricwell_sms_phone_state (phone_key,blocked) VALUES (?,TRUE)', [notifyrePhoneKey(phone)]);
    for (const [message] of send.mock.calls) await expect(prepareSmsDelivery(message)).rejects.toMatchObject({ code: 'sms_opted_out' });
  });

  it('retains both line-specific confirmation receipts after one transport fails and staff retry',async()=>{
    for(const sender of Object.values(runtime.senders))Object.assign(sender.registration,{
      verbalClientTextConsentApproved:true,verbalClientTextConsentVersion:VERBAL_CLIENT_TEXT_CONSENT_VERSION});
    send.mockImplementation(async message=>{if(message.purpose==='care')throw Error('Synthetic sender failure');return {sid:'captured'};});
    const combined={...input(),purpose:'both',version:VERBAL_CLIENT_TEXT_CONSENT_VERSION,
      disclosure:verbalClientTextDisclosure({name:'Synthetic Practice'},registration)};
    const submit=()=>recordStaffCombinedTextConsent({user,clientId:101,input:combined,sendConfirmation:send,refreshReminders:refresh});
    const first=await submit();
    expect(first.outcomes.reminders).toMatchObject({activated:true,confirmation:'accepted'});
    expect(first.outcomes.care).toMatchObject({activated:true,confirmation:'review'});
    await submit();
    const context=await staffReminderConsentContext(user,101);
    expect(context.recipients[0].textChoices.reminders.confirmation).toBe('accepted');
    expect(context.recipients[0].textChoices.care.confirmation).toBe('review');
    expect(send.mock.calls.map(([message])=>message.purpose)).toEqual(['reminders','care']);
    const report=await readFile(new URL('../../scripts/reportPortalVerbalConsent.sql',import.meta.url),'utf8');
    const db=await runtime.db.getConnection();
    try {
      await db.query('SET @practice=2');
      const [results]=await db.query(report);
      expect(results.filter(Array.isArray).at(-1)).toEqual([{finding:'Both activations recorded',agreements:1}]);
      await db.query('SET @practice=99');
      expect((await db.query(report))[0].filter(Array.isArray).flat()).toEqual([]);
    } finally {db.release();}
  });

  it('saves one combined attestation on both lines and resumes each without duplicate welcome texts', async () => {
    const combined = {
      ...input(), purpose: 'both', version: VERBAL_CLIENT_TEXT_CONSENT_VERSION,
      disclosure: verbalClientTextDisclosure({ name: 'Synthetic Practice' }, registration)
    };
    const submit = () => recordStaffCombinedTextConsent({ user, clientId: 101, input: combined, sendConfirmation: send, refreshReminders: refresh });
    const pending = await submit();
    expect(pending.outcomes.reminders).toMatchObject({ recorded: true, activated: false });
    expect(pending.outcomes.care).toMatchObject({ recorded: true, activated: false });
    expect(send).not.toHaveBeenCalled();
    for (const purpose of ['reminders', 'care']) {
      Object.assign(runtime.senders[purpose].registration, {
        verbalClientTextConsentApproved: true, verbalClientTextConsentVersion: VERBAL_CLIENT_TEXT_CONSENT_VERSION
      });
      const context = await staffReminderConsentContext(user, 101);
      expect(context.recipients[0].textChoices[purpose]).toMatchObject({ state: 'pending', canActivateSaved: true });
      const eventId = pending.outcomes[purpose].consentEventId;
      expect(await save(resume(eventId, purpose))).toMatchObject({ activated: true, consentEventId: eventId });
    }
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.map(([message]) => [message.purpose, message.from])).toEqual([
      ['reminders', runtime.senders.reminders.phone_number], ['care', runtime.senders.care.phone_number]
    ]);
    await submit();
    expect(send).toHaveBeenCalledTimes(2);
    const context = await staffReminderConsentContext(user, 101);
    expect(context.recipients[0].textChoices.reminders.state).toBe('verbal');
    expect(context.recipients[0].textChoices.care.state).toBe('verbal');
  });

  const affirmative = () => ({ agencyId: 2, clientId: 101, recipientUserId: 55, phone,
    source: 'portal_preferences', reference: randomUUID(), version: CLIENT_TEXT_CONSENT_VERSION,
    disclosure: 'Synthetic combined reminder and provider texting agreement.',
    collectedAt: new Date(Date.now() - 60000).toISOString() });
  it('keeps imported source fields and nullable provider evidence unchanged after migration 1892', async () => {
    const [[row]] = await runtime.db.query('SELECT email_enabled,sms_enabled,source_reminders,source_provider_consent FROM imported_guardian_notification_choices');
    expect(row).toEqual({ email_enabled: 1, sms_enabled: 1, source_reminders: 'Reminder consent only', source_provider_consent: null });
    const [[column]] = await runtime.db.query("SELECT DATA_TYPE,CHARACTER_MAXIMUM_LENGTH,IS_NULLABLE,COLUMN_DEFAULT FROM information_schema.columns WHERE table_schema=? AND table_name='imported_guardian_notification_choices' AND column_name='source_provider_consent'", [name]);
    expect(column).toMatchObject({ DATA_TYPE: 'varchar', CHARACTER_MAXIMUM_LENGTH: 255, IS_NULLABLE: 'YES', COLUMN_DEFAULT: null });
  });
  const affirmativeOptions = () => ({ db: runtime.db, loadPrograms: async () => runtime.senders,
    checkRecipient: async () => {}, send, refresh });
  it('serializes affirmative portal retries across both purposes with one confirmation per line and automation attribution', async () => {
    const consent = affirmative(), options = affirmativeOptions();
    const results = await Promise.all([recordAffirmativeClientTexts(consent, options), recordAffirmativeClientTexts(consent, options)]);
    expect(results.every(result => result.activated)).toBe(true);
    expect(results.filter(result => result.outcomes.reminders.duplicate)).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.map(([message]) => message.from).sort()).toEqual(Object.values(runtime.senders).map(sender => sender.phone_number).sort());
    expect((await runtime.db.query('SELECT purpose,status FROM sms_recipient_permissions ORDER BY purpose'))[0]).toEqual([
      { purpose: 'care', status: 'opted_in' }, { purpose: 'reminders', status: 'opted_in' }
    ]);
    const [audit] = await runtime.db.query("SELECT user_id,metadata FROM user_activity_log WHERE action_type='client_text_consent'");
    expect(audit).toHaveLength(2);
    expect(audit.every(row => row.user_id === null && row.metadata.actor.kind === 'automation')).toBe(true);
  });
  it('sends one welcome per line when different consent paths activate three siblings concurrently', async () => {
    await runtime.db.query(`INSERT INTO clients(id,agency_id,full_name,date_of_birth,status,client_type)
      VALUES (102,2,'Synthetic sibling one','2015-01-01','ACTIVE','school'),
             (103,2,'Synthetic sibling two','2016-01-01','ACTIVE','school');
      INSERT INTO client_guardians VALUES (102,55,1,'guardian'),(103,55,1,'guardian');`);
    const results = await Promise.all(['enrollment', 'portal_preferences', 'email_confirmation'].map((source, index) =>
      recordAffirmativeClientTexts({ ...affirmative(), source, clientId: 101 + index }, affirmativeOptions())));
    expect(results.every(result => result.activated)).toBe(true);
    expect(results.map(result => result.outcomes.reminders.confirmation).sort()).toEqual(['accepted', 'not_repeated', 'not_repeated']);
    expect(results.map(result => result.outcomes.care.confirmation).sort()).toEqual(['accepted', 'not_repeated', 'not_repeated']);
    expect(send.mock.calls.map(([message]) => message.from).sort()).toEqual(['+13035550101', '+13035550102']);
    const [permissions] = await runtime.db.query('SELECT evidence_json FROM sms_recipient_permissions');
    expect(permissions).toHaveLength(2);
    for (const permission of permissions) {
      expect(permission.evidence_json.grants.map(grant => grant.clientId).sort()).toEqual([101, 102, 103]);
    }
  });
  it('rolls back the combined affirmative grant when one category remains opted out', async () => {
    await runtime.db.execute("INSERT INTO sms_recipient_permissions(scope_key,phone,purpose,status,evidence_json) VALUES(?,?,'care','opted_out',?)", [runtime.senders.care.scope, phone, JSON.stringify({ source: 'inbound_noprovider' })]);
    await expect(recordAffirmativeClientTexts(affirmative(), affirmativeOptions())).rejects.toThrow('category is stopped');
    expect((await runtime.db.query('SELECT purpose,status FROM sms_recipient_permissions'))[0]).toEqual([{ purpose: 'care', status: 'opted_out' }]);
    expect((await runtime.db.query('SELECT id FROM sms_permission_events'))[0]).toEqual([]);
    expect((await runtime.db.query('SELECT id FROM user_activity_log'))[0]).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });
  it('preserves account STOP during an affirmative portal confirmation', async () => {
    await runtime.db.execute('INSERT INTO auricwell_sms_phone_state(phone_key,blocked) VALUES(?,1)', [notifyrePhoneKey(phone)]);
    await expect(recordAffirmativeClientTexts({...affirmative(),restoreCategories:true}, affirmativeOptions())).rejects.toThrow('Texts are stopped');
    expect((await runtime.db.query('SELECT blocked FROM auricwell_sms_phone_state'))[0]).toEqual([{ blocked: 1 }]);
    expect((await runtime.db.query('SELECT id FROM sms_permission_events'))[0]).toEqual([]);
    expect((await runtime.db.query('SELECT scope_key FROM sms_recipient_permissions'))[0]).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });
  it('lets a fresh campaign agreement restore an older category choice while preserving non-SMS preferences', async () => {
    const consent={...affirmative(),restoreCategories:true};
    const old=new Date(Date.now()-7200000).toISOString();
    await runtime.db.execute("INSERT INTO sms_recipient_permissions(scope_key,phone,purpose,status,evidence_json,updated_at) VALUES(?,?,'care','opted_out',?,DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 HOUR))",[runtime.senders.care.scope,phone,JSON.stringify({source:'portal_text_category_off',collectedAt:old})]);
    await runtime.db.execute("INSERT INTO client_session_notification_preferences(agency_id,client_id,guardian_user_id,channels_json,optional_reminders_enabled,updated_at) VALUES(2,101,55,?,0,DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 HOUR))",[JSON.stringify({email:false,sms:false,in_app:true,phone:true,insurance:true})]);
    const options={...affirmativeOptions(),beforeRecord:db=>enableCampaignReminderPreferences({...consent,defaultEmail:false},db)};
    expect((await recordAffirmativeClientTexts(consent,options)).activated).toBe(true);
    const [[preferences]]=await runtime.db.query('SELECT channels_json FROM client_session_notification_preferences');
    expect(preferences.channels_json).toMatchObject({email:false,sms:true,in_app:true,phone:true,insurance:true});
    const [permissions]=await runtime.db.query('SELECT purpose,status FROM sms_recipient_permissions ORDER BY purpose');
    expect(permissions).toEqual([{purpose:'care',status:'opted_in'},{purpose:'reminders',status:'opted_in'}]);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('rejects reuse of an old agreement after a newer reminder choice even if the request timestamp changes', async () => {
    const consent={...affirmative(),collectedAt:new Date(Date.now()-120000).toISOString(),restoreCategories:true};
    const options={...affirmativeOptions(),beforeRecord:db=>enableCampaignReminderPreferences(consent,db)};
    await recordAffirmativeClientTexts(consent,options);
    await runtime.db.query("UPDATE client_session_notification_preferences SET channels_json=JSON_SET(channels_json,'$.sms',FALSE),updated_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 SECOND)");
    await expect(recordAffirmativeClientTexts({...consent,collectedAt:new Date(Date.now()-15000).toISOString()},options)).rejects.toThrow('newer choice');
    const [[preferences]]=await runtime.db.query('SELECT channels_json FROM client_session_notification_preferences');
    expect(preferences.channels_json.sms).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('lets the assigned provider attest on the client chart and denies an unassigned provider', async () => {
    const assigned = {id:23,role:'provider'};
    await runtime.db.execute('UPDATE clients SET provider_id=? WHERE id=?',[assigned.id,101]);
    for (const sender of Object.values(runtime.senders)) {
      Object.assign(sender.registration,{verbalClientTextConsentApproved:true,verbalClientTextConsentVersion:VERBAL_CLIENT_TEXT_CONSENT_VERSION});
    }
    const context = await staffReminderConsentContext(assigned,101,{agencyId:2});
    expect(context.recipients).toHaveLength(1);
    await expect(save(input(),{id:24,role:'provider'})).rejects.toMatchObject({status:403});
    const combined={...input(),...context.combinedProgram};
    const record=()=>recordStaffCombinedTextConsent({user:assigned,clientId:101,agencyId:2,input:combined,sendConfirmation:send,refreshReminders:refresh});
    expect(await record()).toMatchObject({outcomes:{reminders:{activated:true,confirmation:'accepted'},care:{activated:true,confirmation:'accepted'}}});
    await record();
    expect(send.mock.calls.map(([message])=>message.from)).toEqual(['+13035550101','+13035550102']);
    const [events]=await runtime.db.execute("SELECT evidence_json FROM sms_permission_events WHERE status='pending'");
    expect(events).toHaveLength(2);
    for (const event of events) expect(event.evidence_json).toMatchObject({actorUserId:23,recipientUserId:55});
    await runtime.db.execute('UPDATE clients SET provider_id=NULL WHERE id=101');
    await expect(staffReminderConsentContext(assigned,101)).rejects.toMatchObject({status:403});
  });
  it('scopes a provider’s affiliated service to its agency campaign', async () => {
    const {requireStaffTextConsentAccess}=await import('../staffTextConsentAccess.service.js');
    await runtime.db.query("INSERT INTO agencies(id,name) VALUES(3,'Affiliated agency'); INSERT INTO client_agency_assignments VALUES(101,3,1); INSERT INTO user_agencies VALUES(23,3,1); INSERT INTO client_service_enrollments VALUES(101,3,23,'active',1)");
    const actor={id:23,role:'provider'};
    await expect(requireStaffTextConsentAccess(actor,101,3,runtime.db)).resolves.toMatchObject({agency_id:3});
    await expect(requireStaffTextConsentAccess(actor,101,2,runtime.db)).rejects.toMatchObject({status:403});
    await runtime.db.execute('UPDATE client_service_enrollments SET is_active=0');
    await expect(requireStaffTextConsentAccess(actor,101,3,runtime.db)).rejects.toMatchObject({status:403});
  });
  it('keeps a newer recipient preferences decline when staff tries to activate saved verbal consent', async () => {
    const saved=await save(input()); approve('reminders');
    await runtime.db.query("INSERT INTO client_session_notification_preferences (agency_id,client_id,guardian_user_id,channels_json,optional_reminders_enabled) VALUES (2,101,55,JSON_OBJECT('sms',false),0)");
    const context=await staffReminderConsentContext(user,101);
    expect(context.recipients[0].textChoices.reminders.canActivateSaved).toBe(false);
    await expect(save(resume(saved.consentEventId))).rejects.toThrow('turned off reminder texts');
    expect(send).not.toHaveBeenCalled();
  });

});
