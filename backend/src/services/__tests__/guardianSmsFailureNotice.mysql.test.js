import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';
import { beginGuardianSmsTracking, finishGuardianSmsTracking, assertGuardianFailureEmailEnvelope } from '../guardianSmsFailureTracking.service.js';
import { guardianFailureMessage, lookupGuardianSmsOutcome, processGuardianSmsFailures } from '../guardianSmsFailureNotice.service.js';
import { acceptNotifyreDelivery } from '../notifyreDeliveryReconciliation.service.js';
import { sendNotifyreSms } from '../notifyre.service.js';
import { enrollmentMailBrand, renderPortalEmail } from '../portalEmailBranding.service.js';
import { setGuardianFailureEmail } from '../guardianNotificationSetup.service.js';
import { createHash } from 'node:crypto';

const app = vi.hoisted(() => ({ db:null, authorized:vi.fn(), authorizeContact:vi.fn(), portalEnabled:1, contacts:vi.fn(), sender:vi.fn(), stop:vi.fn() }));
vi.mock('../../config/database.js', () => ({default:{execute:(...args)=>app.db.execute(...args)}}));
vi.mock('../../models/ClientGuardian.model.js', () => ({default:{listForClient:app.contacts}}));
vi.mock('../appointmentFamilyRecipients.service.js', () => ({authorizedAppointmentNoticeRecipient:app.authorizeContact}));
vi.mock('../guardianAppointments.service.js', () => ({authorizedClient:app.authorized,guardianReminderPreferences:vi.fn()}));
vi.mock('../smsCompliance.service.js', () => ({getSmsSender:app.sender,isSmsSuppressed:app.stop}));
vi.mock('../clientPortalEmail.service.js', () => ({clientEmailContext:async()=>({client:{id:3,guardian_portal_enabled:app.portalEnabled},url:()=> 'https://example.test/agency/login'}),sendClientPortalEmail:vi.fn()}));

const from = '+13035550120', phone = '+13035550121', email = 'parent@example.test';
const delivery = {agencyId:2,purpose:'care',from,to:phone,guardianFailureTarget:{clientId:3,guardianId:4,numberId:5}};
const contact = {guardian_user_id:4,email,phone,access_enabled:1,is_active:1,relationship_type:'guardian'};
const registration = {provider:'notifyre',brandName:'Practice',brandId:'b',campaignId:'c',legalName:'Practice',
  resellerId:'r',supportContact:'support@example.test',website:'https://example.test',privacyUrl:'https://example.test/privacy',
  termsUrl:'https://example.test/terms',evidenceUrl:'https://example.test/evidence',purposes:['care','reminders'],keywordOwner:'notifyre',approved:true,numberLinked:true,allowRestart:true};

it('renders the established portal email frame, portal button and supported START link in both languages', () => {
  for (const locale of ['en','es']) {
    const content = guardianFailureMessage({senderNumber:from,allowRestart:true,portalUrl:'https://example.test/agency/login',locale});
    const brand = enrollmentMailBrand({agency:{name:'Example Agency',slug:'example'},domain:'example.test',clinicalOverride:true});
    const html = renderPortalEmail({brand,...content});
    expect(html).toContain('data-portal-email="v2"');
    expect(html).toContain(`href="sms:${from}?body=START"`);
    expect(html).toContain('href="https://example.test/agency/login"');
    expect(html).toContain('AuricWell');
    expect(content.text).not.toContain(phone);
    expect(guardianFailureMessage({senderNumber:from,allowRestart:false,portalUrl:'https://example.test'}).text).not.toContain('START');
    expect(guardianFailureMessage({senderNumber:from,allowRestart:true,reason:'invalid_number',portalUrl:'https://example.test'}).text).not.toContain('START');
  }
});

describe.skipIf(!recoveryMysqlEnabled)('guardian failure reports and email claims on MySQL', () => {
  let fixture, db, send, lookup;
  const tick = () => processGuardianSmsFailures({db,send,lookup});
  const begin = () => beginGuardianSmsTracking(delivery,db);
  const bind = id => finishGuardianSmsTracking(id,'waiting','notifyre:report-1',db);
  const receipt = (status='failed', sender=from, recipient=phone, agency=2) => db.execute(`INSERT INTO notifyre_delivery_events
    (event_key,agency_id,number_id,sender_number,recipient_hash,provider_sid,provider_status)
    VALUES (UNHEX(SHA2(?,256)),?,5,?,UNHEX(SHA2(?,256)),'notifyre:report-1',?)`,[status+sender+recipient+agency,agency,sender,recipient,status]);
  const state = async id => (await db.execute('SELECT * FROM guardian_sms_failure_notices WHERE id=?',[id]))[0][0];
  const preference = enabled => setGuardianFailureEmail({clientId:3,agencyId:2,userId:4,input:{enabled}});
  beforeAll(async () => {
    fixture = await isolatedWorkflowMysql('guardian_sms_notice'); app.db=db=fixture.db;
    await db.query(`CREATE TABLE message_logs (id INT PRIMARY KEY AUTO_INCREMENT, agency_id INT, number_id INT,
      direction VARCHAR(10), from_number VARCHAR(20), to_number VARCHAR(20), twilio_message_sid VARCHAR(64),
      delivery_status VARCHAR(32), metadata JSON, INDEX(twilio_message_sid))`);
    for (const migration of ['1642_notifyre_webhook_receipts','1945_notifyre_delivery_reconciliation','1948_guardian_sms_failure_emails']) {
      const sql = await readFile(new URL('../../../../database/migrations/'+migration+'.sql',import.meta.url),'utf8');
      for (const stmt of sql.replace(/^--.*$/gm,'').split(';').map(v=>v.trim()).filter(Boolean)) await db.query(stmt);
    }
    await db.query('CREATE TABLE users (id INT PRIMARY KEY,email VARCHAR(254),is_active BOOLEAN,is_archived BOOLEAN,terminated_at DATETIME,phone_number VARCHAR(20),personal_phone VARCHAR(20),work_phone VARCHAR(20))');
    await db.query('CREATE TABLE client_guardians (client_id INT,guardian_user_id INT,relationship_type VARCHAR(16),access_enabled BOOLEAN)');
    await db.query('CREATE TABLE sms_recipient_permissions (scope_key VARCHAR(32),phone VARCHAR(24),purpose VARCHAR(32),status VARCHAR(16),expires_at DATETIME)');
    await db.execute('INSERT INTO users VALUES (4,?,1,0,NULL,?,NULL,NULL)',[email,phone]);
    await db.query("INSERT INTO client_guardians VALUES (3,4,'guardian',1)");
    await db.execute("INSERT INTO sms_recipient_permissions VALUES ('campaign:c',?,'care','opted_in',NULL)",[phone]);
  });
  beforeEach(async () => {
    for (const table of ['guardian_sms_failure_email_preferences','guardian_sms_failure_notices','notifyre_delivery_events','message_logs']) await db.query('DELETE FROM '+table);
    app.authorized.mockReset().mockResolvedValue({agency_id:2,portal_language:'en'});
    app.portalEnabled = 1;
    app.authorizeContact.mockReset().mockResolvedValue({id:3});
    app.contacts.mockReset().mockResolvedValue([contact]);
    app.sender.mockReset().mockResolvedValue({id:5,agency_id:2,scope:'campaign:c',registration});
    app.stop.mockReset().mockResolvedValue(false);
    send=vi.fn(async message=>{
      await assertGuardianFailureEmailEnvelope({noticeId:message.guardianSmsFailureNoticeId,...message},db);
      return {id:'accepted-by-mail-provider',communicationId:23};
    });
    lookup=vi.fn().mockResolvedValue(null);
  });
  afterAll(async()=>{await fixture?.close();});

  it('sends once by default when a verified receipt arrives before the submission ID is saved',async()=>{
    const id=await begin();await receipt('failed - unsubscribed contact');await tick();expect(send).not.toHaveBeenCalled();
    await bind(id);await Promise.all([tick(),tick()]);await tick();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({to:email,userId:4,clientId:3,agencyId:2,text:expect.stringContaining('If you want to resume texts')});
    expect(await state(id)).toMatchObject({state:'accepted',sms_status:'failed',status_source:'webhook',communication_id:23});
    await expect(assertGuardianFailureEmailEnvelope({noticeId:id,agencyId:2,clientId:3,userId:4,to:email},db)).rejects.toThrow();
  });
  it('tracks a normal Notifyre submission from the transport through a later recipient failure', async () => {
    const env = {
      NOTIFYRE_ENABLED:'true', NOTIFYRE_API_TOKEN:'synthetic', NOTIFYRE_WEBHOOK_SECRET:'synthetic', NOTIFYRE_BAA_REFERENCE:'synthetic',
      NOTIFYRE_CLIENT_CAMPAIGNS_JSON:JSON.stringify({2:{brandId:registration.brandId,campaignId:registration.campaignId}})
    };
    const fetchImpl = vi.fn(async () => ({ok:true,json:async()=>({success:true,payload:{smsMessageID:'report-1'}})}));
    const result = await sendNotifyreSms({...delivery,registration,body:'Synthetic text'}, {env,fetchImpl});
    const [[notice]] = await db.execute('SELECT id FROM guardian_sms_failure_notices WHERE provider_sid=?', [result.sid]);
    expect((await state(notice.id)).sms_status).toBe('accepted');
    await receipt('failed'); await tick();
    expect(await state(notice.id)).toMatchObject({sms_status:'failed',state:'accepted'});
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0].html).not.toContain('Synthetic text');
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it('notifies a staff-enrolled guardian with authorized contact and no portal login', async () => {
    app.portalEnabled = 0;
    app.authorized.mockRejectedValue(Object.assign(new Error(), {status:403}));
    const id = await begin();
    await finishGuardianSmsTracking(id, 'failed', null, db); await tick();
    expect(app.authorizeContact).toHaveBeenCalledWith(4, 3, {agencyId:2});
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0].html).not.toContain('/login');
  });
  it.each(['different email','different phone','revoked link','duplicate phone','parent opt-out','SMS stopped','other agency'])('suppresses mail for %s',async condition=>{
    const id=await begin();await finishGuardianSmsTracking(id,'failed',null,db);
    if (condition==='different email') app.contacts.mockResolvedValue([{...contact,email:'other@example.test'}]);
    if (condition==='different phone') app.contacts.mockResolvedValue([{...contact,phone:'+13035550122'}]);
    if (condition==='revoked link') app.authorizeContact.mockRejectedValue(Object.assign(new Error(),{status:403}));
    if (condition==='duplicate phone') app.contacts.mockResolvedValue([contact,{...contact,guardian_user_id:8}]);
    if (condition==='parent opt-out') {await preference(false);await preference(true);}
    if (condition==='SMS stopped') app.stop.mockResolvedValue(true);
    if (condition==='other agency') app.sender.mockResolvedValue({id:5,agency_id:99,registration});
    await tick();expect(send).not.toHaveBeenCalled();expect((await state(id)).state).toBe('suppressed');
  });
  it('continues tracking delivery for a parent who disabled failure emails',async()=>{
    await preference(false);const id=await begin();await bind(id);await receipt('delivered');await tick();
    expect((await state(id)).sms_status).toBe('delivered');expect(send).not.toHaveBeenCalled();
  });
  it('scopes callbacks and retrieves only the exact single recipient when a webhook is missing',async()=>{
    const id=await begin();await bind(id);
    await receipt('failed',from,'+13035550122');await receipt('failed',from,phone,99);
    await db.execute('UPDATE guardian_sms_failure_notices SET created_at=UTC_TIMESTAMP()-INTERVAL 3 MINUTE WHERE id=?',[id]);
    await db.execute("INSERT INTO message_logs (agency_id,number_id,direction,from_number,to_number,twilio_message_sid,delivery_status) VALUES (2,5,'OUTBOUND',?,?,'notifyre:report-1','sent')",[from,phone]);
    const request=vi.fn(async()=>({ok:true,json:async()=>({success:true,payload:{id:'report-1',recipients:[
      {fromNumber:from,toNumber:phone,deliveryStatus:'Failed - Invalid Number'}]}})}));
    lookup.mockImplementation(row=>lookupGuardianSmsOutcome(row,{token:'synthetic',fetchImpl:request}));
    await tick();expect(request.mock.calls[0][0]).toBe('https://api.notifyre.com/sms/send/report-1');
    expect((await state(id)).status_source).toBe('provider_lookup');expect(send.mock.calls[0][0].text).not.toContain('START');
    expect((await db.execute('SELECT delivery_status FROM message_logs'))[0][0].delivery_status).toBe('failed');
    const row=await state(id);
    expect(await lookupGuardianSmsOutcome({...row,phone_hash:createHash('sha256').update('wrong').digest()},{token:'synthetic',fetchImpl:request})).toBeNull();
  });
  it.each(['webhook', 'provider_lookup'])('emails once for a delayed failure via %s followed by duplicate callbacks', async source => {
    const id = await begin();
    await bind(id);
    const sender = { agency_id: 2, id: 5 };
    const callback = status => acceptNotifyreDelivery({ id: 'notifyre:report-1', from, to: phone, status }, sender, db);
    await db.execute(`INSERT INTO message_logs (agency_id,number_id,direction,from_number,to_number,twilio_message_sid,delivery_status)
      VALUES (2,5,'OUTBOUND',?,?,'notifyre:report-1','sent')`, [from, phone]);
    await tick();
    expect(send).not.toHaveBeenCalled();

    // Make the next normal poll due without sleeping or changing production retry timing.
    await db.execute(`UPDATE guardian_sms_failure_notices
      SET created_at=UTC_TIMESTAMP()-INTERVAL 3 MINUTE,next_check_at=UTC_TIMESTAMP() WHERE id=?`, [id]);
    const failure = 'failed - invalid number';
    if (source === 'webhook') {
      await callback('sent');
      await callback(failure);
      expect(await callback(failure)).toMatchObject({ duplicate: true });
    } else {
      const fetchReport = vi.fn(async () => ({ ok: true, json: async () => ({
        success: true, payload: { id: 'report-1', recipients: [{ fromNumber: from, toNumber: phone, deliveryStatus: failure }] }
      }) }));
      lookup.mockImplementation(row => lookupGuardianSmsOutcome(row, { token: 'synthetic', fetchImpl: fetchReport }));
    }
    await Promise.all([tick(), tick()]);
    await callback(failure);
    expect(await callback(failure)).toMatchObject({ duplicate: true });
    await tick();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ to: email, agencyId: 2, clientId: 3, userId: 4 });
    expect(send.mock.calls[0][0].text).not.toContain('START');
    expect(await state(id)).toMatchObject({ state: 'accepted', sms_status: 'failed', status_source: source, communication_id: 23 });
  });
  it('records the failure even if the guardian had no email at send time', async () => {
    await db.execute('UPDATE users SET email=NULL WHERE id=4');
    let id;
    try { id = await begin(); } finally { await db.execute('UPDATE users SET email=? WHERE id=4', [email]); }
    await bind(id); await receipt('failed'); await tick();
    expect(await state(id)).toMatchObject({sms_status:'failed', state:'suppressed'});
    expect(send).not.toHaveBeenCalled();
  });
  it('marks an unanswered week-old lookup for review', async () => {
    const id = await begin();
    await bind(id);
    await db.execute('UPDATE guardian_sms_failure_notices SET created_at=UTC_TIMESTAMP()-INTERVAL 8 DAY WHERE id=?',[id]);
    lookup.mockRejectedValue(new Error('unavailable'));
    await tick();
    expect(await state(id)).toMatchObject({sms_status:'review', state:'review'});
    expect(send).not.toHaveBeenCalled();
  });
  it.each(['sent','uncertain','delivered','conflicting'])('does not email on %s evidence',async condition=>{
    const id=await begin();await bind(id);
    if (condition==='conflicting') { await receipt('delivered');await receipt('failed'); }
    else await receipt(condition);
    await tick();expect(send).not.toHaveBeenCalled();
  });
  it('holds an uncertain email outcome for review without resending',async()=>{
    const id=await begin();await finishGuardianSmsTracking(id,'failed',null,db);
    send.mockRejectedValue(new Error('transport timed out'));await tick();await tick();
    expect(send).toHaveBeenCalledTimes(1);expect((await state(id)).state).toBe('review');
  });
});
