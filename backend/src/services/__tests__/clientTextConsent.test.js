import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../notifyre.service.js',()=>({smsTransport:vi.fn(()=> 'notifyre')}));
vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../smsCompliance.service.js', () => ({ isSmsSuppressed: vi.fn(), resolveRegisteredSmsSender: vi.fn(), getSmsSender: vi.fn() }));
vi.mock('../clientSmsStartConsent.service.js', () => ({ clientSmsStartRecipients: vi.fn(), clientSmsStartAllowed: vi.fn() }));
vi.mock('../intakeCommunicationChoices.service.js', () => ({ latestIntakeCommunicationChoices: vi.fn() }));
vi.mock('../sharedCareNumber.service.js', () => ({ getSharedCareNumber: vi.fn(), configuredReminderNumberId: vi.fn() }));
import {smsTransport} from '../notifyre.service.js';
import { isSmsSuppressed, getSmsSender, resolveRegisteredSmsSender } from '../smsCompliance.service.js';
import { clientSmsStartRecipients, clientSmsStartAllowed } from '../clientSmsStartConsent.service.js';
import { latestIntakeCommunicationChoices } from '../intakeCommunicationChoices.service.js';
import { getSharedCareNumber, configuredReminderNumberId } from '../sharedCareNumber.service.js';
import { CLIENT_TEXT_CONSENT_VERSION, recordAffirmativeClientTexts, affirmativeClientTextGrant, clientTextPrograms, activateEnrollmentClientTexts, confirmClientStartPrograms, enableCampaignReminderPreferences } from '../clientTextConsent.service.js';
import { formatRegisteredSms } from '../../utils/smsCompliancePolicy.js';

const phone = '+13035550100';
const registration = { provider:'notifyre',brandId:'brand',campaignId:'campaign',brandName:'Practice',legalName:'Practice LLC',resellerId:'reseller',supportContact:'help@example.test',website:'https://example.test',termsUrl:'https://example.test/terms',privacyUrl:'https://example.test/privacy',evidenceUrl:'https://example.test/consent',purposes:['reminders','care'],keywordOwner:'notifyre',approved:true,numberLinked:true };
const programs = Object.fromEntries(['reminders','care'].map((p,i) => [p,{id:3+i,agency_id:2,scope:'campaign:campaign',campaign_id:'campaign',phone_number:`+1303555010${i+1}`,registration}]));
let events, permissions, connection, db, send, refresh, input, preferences;
const permissionKey = args => `${args[0]}:${args[1]}:${args[2]}`;
beforeEach(() => {
  vi.resetAllMocks();events=[];permissions=new Map();preferences=null;
  isSmsSuppressed.mockResolvedValue(false);
  clientSmsStartRecipients.mockResolvedValue([{clientId:101,guardianUserId:55}]);
  clientSmsStartAllowed.mockResolvedValue(true);
  latestIntakeCommunicationChoices.mockResolvedValue(null);
  getSharedCareNumber.mockResolvedValue({id:4});configuredReminderNumberId.mockResolvedValue(3);
  resolveRegisteredSmsSender.mockImplementation(async ({purpose})=>programs[purpose].phone_number);
  getSmsSender.mockImplementation(async from=>Object.values(programs).find(s=>s.phone_number===from));
  const execute=vi.fn(async(sql,args=[])=>{
    if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
    if(sql.includes('FROM client_session_notification_preferences'))return [preferences?[preferences]:[]];
    if(sql.startsWith('SELECT id,evidence_json FROM sms_permission_events'))return [events.filter(e=>e.scope===args[0]&&e.phone===args[1]&&e.purpose===args[2]&&e.key===args[3]).map(e=>({...e,evidence_json:e.evidence}))];
    if(sql.startsWith('SELECT evidence_json FROM sms_permission_events'))return [events.filter(e=>e.id===args[0]&&e.scope===args[1]&&e.phone===args[2]&&e.purpose===args[3]).map(e=>({evidence_json:e.evidence}))];
    if(sql.includes('FROM sms_recipient_permissions'))return [[permissions.get(permissionKey(args))].filter(Boolean)];
    if(sql.startsWith('INSERT INTO sms_permission_events')){
      const id=events.length+1;events.push({id,scope:args[0],phone:args[1],purpose:args[2],evidence:JSON.parse(args[3]),key:args[4]});return [{insertId:id,affectedRows:1}];
    }
    if(sql.startsWith('INSERT INTO sms_recipient_permissions'))permissions.set(permissionKey(args),{status:'opted_in',evidence_json:JSON.parse(args[3])});
    return [{affectedRows:1}];
  });
  connection={execute,beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};
  db={execute,getConnection:vi.fn(async()=>connection)};
  send=vi.fn(async()=>({sid:'synthetic-receipt'}));refresh=vi.fn();
  input={agencyId:2,clientId:101,recipientUserId:55,phone,source:'portal_preferences',reference:'recipient-confirmation-1',version:'current',disclosure:'Both appointment reminders and direct provider texting disclosed.',collectedAt:new Date(Date.now()-1000).toISOString()};
});
const options=()=>({db,loadPrograms:async()=>programs,send,refresh});
const record=()=>recordAffirmativeClientTexts(input,options());
const allowed=(purpose='care',patch={})=>affirmativeClientTextGrant({evidence:permissions.get(`campaign:campaign:${phone}:${purpose}`)?.evidence_json,sender:programs[purpose],phone,purpose,clientId:101,recipientUserId:55,...patch},db);

it.each(['portal_preferences','email_confirmation','enrollment'])('records %s with immutable recipient/phone evidence and a purpose-specific confirmation from each line',async source=>{
  input.source=source;expect(await record()).toMatchObject({activated:true,reminderSchedule:'updated',outcomes:{reminders:{confirmation:'accepted'},care:{confirmation:'accepted'}}});
  expect(events).toHaveLength(2);expect(events[0].evidence).toMatchObject({source,clientId:101,recipientUserId:55,phoneHash:expect.any(String),disclosure:input.disclosure});
  expect(events[0].evidence).not.toHaveProperty('signerVerified');
  expect(send.mock.calls.map(([s])=>[s.from,s.purpose])).toEqual([['+13035550101','reminders'],['+13035550102','care']]);
  expect(send.mock.calls[0][0].body).toContain('NOREMIND');expect(send.mock.calls[1][0].body).toContain('NOPROVIDER');
  expect(db.execute.mock.calls.filter(([s])=>s.includes('user_activity_log')).every(([s])=>s.includes('NULL'))).toBe(true);
  expect(await allowed()).toMatchObject({source});
});
it('does not repeat confirmations or append consent events on the same request',async()=>{
  await record();await record();expect(send).toHaveBeenCalledTimes(2);expect(events).toHaveLength(2);
});
it('shares the welcome limit across enrollment, email confirmation and portal preferences for siblings', async () => {
  clientSmsStartRecipients.mockResolvedValue([101, 102, 103].map(clientId => ({ clientId, guardianUserId: 55 })));
  for (const [index, source] of ['enrollment', 'email_confirmation', 'portal_preferences'].entries()) {
    const result = await recordAffirmativeClientTexts({ ...input, source, clientId: 101 + index, reference: `test-${source}` }, options());
    const confirmation = index ? 'not_repeated' : 'accepted';
    expect(result.outcomes).toMatchObject({ reminders: { confirmation }, care: { confirmation } });
  }
  expect(send.mock.calls.map(([message]) => message.from)).toEqual([programs.reminders.phone_number, programs.care.phone_number]);
  expect(events).toHaveLength(6);
  expect(permissions.get(`campaign:campaign:${phone}:care`).evidence_json.grants.map(grant => grant.clientId)).toEqual([101, 102, 103]);
  expect(refresh).toHaveBeenCalledWith(2, 103, 55);
});

it('welcomes a newly subscribed category when the other category is already on', async () => {
  await recordAffirmativeClientTexts({ ...input, purposes: ['reminders'] }, options());
  const result = await recordAffirmativeClientTexts({ ...input, reference: 'both' }, options());
  expect(result.outcomes).toMatchObject({ reminders: { confirmation: 'not_repeated' }, care: { confirmation: 'accepted' } });
  expect(send.mock.calls.map(([message]) => message.from)).toEqual([programs.reminders.phone_number, programs.care.phone_number]);
});
it.each(['STOP','category','revoked','changed-phone','later-intake','later-preferences','missing-line'])('refuses activation with %s',async condition=>{
  if(condition==='STOP')isSmsSuppressed.mockResolvedValue(true);
  if(condition==='category')permissions.set(`campaign:campaign:${phone}:care`,{status:'opted_out'});
  if(['revoked','changed-phone'].includes(condition))clientSmsStartRecipients.mockResolvedValue([]);
  if(condition==='later-intake')latestIntakeCommunicationChoices.mockResolvedValue({guardianUserId:55,smsPreference:'no',signedAt:new Date().toISOString()});
  if(condition==='later-preferences')preferences={channels_json:{sms:false},updated_at:new Date()};
  const opts=options();if(condition==='missing-line')opts.loadPrograms=async()=>({reminders:programs.reminders});
  await expect(recordAffirmativeClientTexts(input,opts)).rejects.toMatchObject({status:409});expect(send).not.toHaveBeenCalled();
  expect(connection.commit).not.toHaveBeenCalled();
});
it('records confirmation and scheduling failures as review without inventing a receipt or sending twice',async()=>{
  send.mockRejectedValue(new Error('uncertain delivery'));refresh.mockRejectedValue(new Error('schedule unavailable'));
  expect(await record()).toMatchObject({activated:true,reminderSchedule:'review',outcomes:{care:{confirmation:'review'},reminders:{confirmation:'review'}}});
  await record();expect(send).toHaveBeenCalledTimes(2);
});
it.each(['client','recipient','phone','revoked','later-intake','campaign','event'])('rejects stale or mismatched %s at delivery',async condition=>{
  await record();const patch={};
  if(condition==='client')patch.clientId=102;
  if(condition==='recipient')patch.recipientUserId=56;
  if(condition==='phone')patch.phone='+13035550199';
  if(condition==='revoked')clientSmsStartRecipients.mockResolvedValue([]);
  if(condition==='later-intake')latestIntakeCommunicationChoices.mockResolvedValue({guardianUserId:55,providerTextingOptIn:'no',signedAt:new Date().toISOString()});
  if(condition==='campaign')patch.sender={...programs.care,campaign_id:'other-campaign'};
  if(condition==='event')events=[];
  expect(await allowed('care',patch)).toBeNull();
});
it('uses one current campaign grant for authorized siblings and preserves newer explicit declines',async()=>{
 input.version=CLIENT_TEXT_CONSENT_VERSION;input.guardianAccountScope=true;
 input.disclosure='Both texting services cover the verified phone and all linked dependents.';
 clientSmsStartRecipients.mockResolvedValue([{clientId:101,guardianUserId:55},{clientId:102,guardianUserId:55},{clientId:103,guardianUserId:56}]);
 const execute=db.execute.getMockImplementation();
 db.execute.mockImplementation((sql,args) => sql.startsWith('SELECT DISTINCT n.agency_id') ? [[{agency_id:9}]] : execute(sql,args));
 clientSmsStartRecipients.mockImplementation(async ({agencyId}) => agencyId===9 ? [{clientId:104,guardianUserId:55}] :
  [{clientId:101,guardianUserId:55},{clientId:102,guardianUserId:55},{clientId:103,guardianUserId:56}]);
 await record();
 expect(refresh.mock.calls).toEqual([[2,101,55],[2,102,55],[9,104,55]]);
 expect(await allowed('care',{clientId:104,sender:{...programs.care,agency_id:9}})).toMatchObject({guardianAccountScope:true,recipientUserId:55});
 expect(await allowed('care',{clientId:103,recipientUserId:56})).toBeNull();
 expect(await allowed('care',{clientId:102,sender:{...programs.care,campaign_id:'unrelated'}})).toBeNull();
 latestIntakeCommunicationChoices.mockResolvedValue({guardianUserId:55,providerTextingOptIn:'no',signedAt:new Date().toISOString()});
 expect(await allowed('care',{clientId:102})).toBeNull();
 expect(await allowed('reminders',{clientId:102})).toMatchObject({guardianAccountScope:true});
});
it('retains separate consent references for siblings on the same phone',async()=>{
  await record();input.clientId=102;clientSmsStartRecipients.mockResolvedValue([{clientId:101,guardianUserId:55},{clientId:102,guardianUserId:55}]);
  await record();expect(permissions.get(`campaign:campaign:${phone}:care`).evidence_json.grants).toHaveLength(2);
  expect(await allowed()).toMatchObject({clientId:101});expect(await allowed('care',{clientId:102})).toMatchObject({clientId:102});
});
it('runs dependent preference writes within the transaction and releases the consent lock after failure',async()=>{
  const beforeRecord=vi.fn(async()=>{throw Object.assign(new Error('stale revision'),{status:409});});
  await expect(recordAffirmativeClientTexts(input,{...options(),beforeRecord})).rejects.toMatchObject({status:409});
  expect(beforeRecord).toHaveBeenCalledWith(connection);expect(connection.rollback).toHaveBeenCalledOnce();expect(connection.release).toHaveBeenCalledOnce();expect(send).not.toHaveBeenCalled();
});
it('resolves only the configured reminder and shared care lines',async()=>{
  expect(await clientTextPrograms(2)).toEqual(programs);
  expect(resolveRegisteredSmsSender).toHaveBeenCalledWith({agencyId:2,purpose:'care',numberId:4});
  getSharedCareNumber.mockResolvedValue(null);expect(await clientTextPrograms(2)).toEqual({reminders:programs.reminders});
  getSharedCareNumber.mockResolvedValue({id:4});configuredReminderNumberId.mockResolvedValue(3);getSmsSender.mockResolvedValue({...programs.care,agency_id:3});expect(await clientTextPrograms(2)).toEqual({});
});
it('activates both categories only from a signed combined enrollment, and retains legacy reminder-only meaning',async()=>{
  const cp={signatureAccepted:true,signerName:'Synthetic signer',signedAt:input.collectedAt,disclosureHash:'hash',smsPreference:'scheduling_only',providerTextingOptIn:'yes',recipientPhone:phone,submissionId:90,version:'legacy',disclosure:'Explicit signed text choices',termsUrl:'https://example.test/terms',privacyUrl:'https://example.test/privacy'};
  latestIntakeCommunicationChoices.mockResolvedValue({...cp,combinedTextVersion:'2026-11-28.1'});
  await activateEnrollmentClientTexts({agencyId:2,clientIds:[101],recipientUserId:55,submissionId:90},options());expect(send).toHaveBeenCalledTimes(2);
  events=[];permissions.clear();send.mockClear();latestIntakeCommunicationChoices.mockResolvedValue(cp);
  await activateEnrollmentClientTexts({agencyId:2,clientIds:[101],recipientUserId:55,submissionId:90},options());expect(send).toHaveBeenCalledOnce();expect(send.mock.calls[0][0].purpose).toBe('reminders');
});
it('sends two welcomes for one signed household enrollment with three linked children', async () => {
  const clientIds = [101, 102, 103];
  clientSmsStartRecipients.mockResolvedValue(clientIds.map(clientId => ({ clientId, guardianUserId: 55 })));
  latestIntakeCommunicationChoices.mockResolvedValue({ signatureAccepted: true, signerName: 'Synthetic signer',
    signedAt: input.collectedAt, disclosureHash: 'test-hash', smsPreference: 'scheduling_only',
    providerTextingOptIn: 'yes', recipientPhone: phone, submissionId: 90, combinedTextVersion: '2026-12-01.1',
    disclosure: 'Signed combined texting disclosure', termsUrl: 'https://example.test/terms', privacyUrl: 'https://example.test/privacy' });
  const results = await activateEnrollmentClientTexts({ agencyId: 2, clientIds, recipientUserId: 55, submissionId: 90 }, options());
  expect(results.map(result => result.activated)).toEqual([true, true, true]);
  expect(events).toHaveLength(6);
  expect(send.mock.calls.map(([message]) => message.from)).toEqual([programs.reminders.phone_number, programs.care.phone_number]);
});
it('does not turn an unsigned, mismatched or declined enrollment into consent',async()=>{
  for(const cp of [{signatureAccepted:false},{signatureAccepted:true,submissionId:89},{signatureAccepted:true,smsPreference:'no',providerTextingOptIn:'no'}]) {
    latestIntakeCommunicationChoices.mockResolvedValue(cp);
    await activateEnrollmentClientTexts({agencyId:2,clientIds:[101],recipientUserId:55,submissionId:90},options());
  }
  expect(send).not.toHaveBeenCalled();expect(events).toHaveLength(0);
});
it('recovers an explicitly signed legacy scheduling choice without activating provider texting', async () => {
  const cp = { signatureAccepted: true, signerName: 'Test signer', signedAt: input.collectedAt,
    disclosureHash: 'test-hash', smsPreference: 'yes_restricted', providerTextingOptIn: 'yes',
    guardianUserId: 55, recipientPhone: phone, submissionId: 90, version: 'legacy',
    disclosure: 'Appointment reminders', termsUrl: 'https://example.test/terms', privacyUrl: 'https://example.test/privacy' };
  const recovery = { phone, email: 'guardian@example.test', purposes: ['reminders', 'care'], staffUserId: 7 };
  const activate = () => activateEnrollmentClientTexts({ agencyId: 2, clientIds: [101], recipientUserId: 55, submissionId: 90, recovery }, options());
  latestIntakeCommunicationChoices.mockResolvedValue(cp);
  expect(await activate()).toEqual([expect.objectContaining({ activated: true })]);
  expect(latestIntakeCommunicationChoices).toHaveBeenCalledWith(101, 2, 55, recovery.email, { matchUnlinkedSigner: true });
  expect(events.map(event => event.purpose)).toEqual(['reminders']);
  expect(send).toHaveBeenCalledOnce();
  expect(await activate()).toEqual([expect.objectContaining({ activated: false })]);
  expect(send).toHaveBeenCalledOnce();
});

it('rejects recovery if a different intake appears while consent is being saved', async () => {
  const cp = { signatureAccepted: true, signerName: 'Test signer', signedAt: input.collectedAt,
    disclosureHash: 'test-hash', smsPreference: 'yes_restricted', guardianUserId: 55, recipientPhone: phone,
    submissionId: 90, version: 'legacy', disclosure: 'Appointment reminders',
    termsUrl: 'https://example.test/terms', privacyUrl: 'https://example.test/privacy' };
  latestIntakeCommunicationChoices.mockResolvedValueOnce(cp).mockResolvedValueOnce({ ...cp, submissionId: 91, smsPreference: 'no' });
  const result = await activateEnrollmentClientTexts({ agencyId: 2, clientIds: [101], recipientUserId: 55, submissionId: 90,
    recovery: { phone, email: 'guardian@example.test', purposes: ['reminders'] } }, options());
  expect(result).toEqual([expect.objectContaining({ activated: false })]);
  expect(events).toHaveLength(0);
  expect(send).not.toHaveBeenCalled();
});
it.each(['reminders', 'care'])('fits both welcome texts into two standard SMS parts starting from %s', async entryPurpose => {
  input.entryPurpose = entryPurpose;
  await record();
  expect(send).toHaveBeenCalledTimes(2);
  for (const [{purpose, body}] of send.mock.calls) {
    const sms = formatRegisteredSms(body, registration.brandName);
    expect(sms).toMatch(/^[a-zA-Z0-9 +&.,:'-]+$/); // Only single-unit GSM characters in this copy.
    expect(sms.length).toBeLessThanOrEqual(306);
    expect(sms.match(/\bSTOP\b/g)).toHaveLength(1);
    for (const keyword of ['NOREMIND', 'NOPROVIDER', 'HELP']) expect(sms).toContain(keyword);
    if (purpose === entryPurpose) expect(sms).toContain(programs[purpose === 'care' ? 'reminders' : 'care'].phone_number);
  }
});
it('sends START confirmations through each configured number with ordinary consent checks',async()=>{
  await record();send.mockClear();
  await confirmClientStartPrograms({sender:programs.reminders,phone,messageId:'carrier-event',newlyEnabled:new Set(['reminders','care'])},send,{db,loadPrograms:async()=>programs});
  expect(send.mock.calls.map(([s])=>s.purpose)).toEqual(['reminders','care']);
  expect(send.mock.calls.every(([s])=>!s.complianceReply)).toBe(true);
  clientSmsStartRecipients.mockResolvedValue([]);send.mockClear();await confirmClientStartPrograms({sender:programs.reminders,phone,messageId:'other'},send,{db,loadPrograms:async()=>programs});expect(send).not.toHaveBeenCalled();
});

it('rejects reusing a consent request key for a changed disclosure',async()=>{
 await record();input.disclosure='Different disclosure';
 await expect(record()).rejects.toMatchObject({status:409});expect(events).toHaveLength(2);expect(send).toHaveBeenCalledTimes(2);
});
it('still attempts both confirmations when storing the first receipt fails',async()=>{
 const execute=db.execute.getMockImplementation();db.execute.mockImplementation(async(sql,...args)=>{if(sql.includes("VALUES ('client_text_confirmation'"))throw new Error('audit storage unavailable');return execute(sql,...args);});
 expect(await record()).toMatchObject({outcomes:{reminders:{confirmation:'review'},care:{confirmation:'review'}}});expect(send).toHaveBeenCalledTimes(2);
});

it('keeps activation unavailable until the texting transport and agency campaign are ready',async()=>{
 smsTransport.mockImplementation(()=>{throw Object.assign(new Error('not configured'),{code:'notifyre_not_ready'});});
 expect(await clientTextPrograms(2)).toEqual({});
});

it('allows a registered category restart to restore previously evidenced affirmative consent',async()=>{
 await record();
 const permission=permissions.get(`campaign:campaign:${phone}:care`).evidence_json;
 const {restartNotifyrePurpose}=await import('../notifyreRecipientState.service.js');
 const connection={execute:vi.fn(async sql=>sql.startsWith('SELECT status,evidence_json')?[[{status:'opted_out',evidence_json:{source:'inbound_noprovider',previousGrant:{evidence:permission,expiresAt:null}}}]]:[{affectedRows:1}])};
 expect(await restartNotifyrePurpose({scope:'campaign:campaign',phone,purpose:'care',evidence:{source:'inbound_start'}},connection)).toBe(true);
 const update=connection.execute.mock.calls.find(([sql])=>sql.startsWith('UPDATE sms_recipient_permissions'));
 expect(JSON.parse(update[1][0])).toMatchObject({source:'client_affirmative',grants:permission.grants,restart:{source:'inbound_start'}});
});

it('restores both categories after a fresh explicit campaign agreement while retaining account STOP',async()=>{
 permissions.set(`campaign:campaign:${phone}:care`,{status:'opted_out',evidence_json:{source:'portal_text_category_off',collectedAt:new Date(Date.now()-5000).toISOString()}});
 input.restoreCategories=true;
 expect(await record()).toMatchObject({activated:true,outcomes:{care:{confirmation:'accepted'}}});
 isSmsSuppressed.mockResolvedValue(true);input.reference='new-request-after-stop';
 await expect(record()).rejects.toMatchObject({status:409});
});
it('a campaign click changes SMS reminder choices while preserving the recipient’s email and billing choices',async()=>{
 const before={appointments:'email',schedule_changes:'off',school_sessions:'off',billing:'email',insurance:'email',documents:'off'};
 const db={execute:vi.fn(async sql=>sql.startsWith('SELECT id FROM sms_permission_events')?[[]]:sql.startsWith('SELECT channels_json')?[[{channels_json:{email:false,sms:false}}]]:sql.startsWith('SELECT choices_json')?[[{choices_json:before,revision:3}]]:sql.startsWith('SELECT client_type')?[[{client_type:'school'}]]:[{}])};
 await enableCampaignReminderPreferences(input,db);
 const channels=db.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO client_session_notification_preferences'))[1][3];
 expect(JSON.parse(channels)).toMatchObject({sms:true,email:false});
 const choices=JSON.parse(db.execute.mock.calls.find(([sql])=>sql.startsWith('UPDATE family_notification_choices'))[1][0]);
 expect(choices).toMatchObject({appointments:'both',schedule_changes:'sms',school_sessions:'sms',billing:'email',insurance:'email',documents:'off'});
});
it('a repeated campaign request never overwrites newer reminder preferences',async()=>{
 const db={execute:vi.fn(async()=>[[{id:10}]])};
 await enableCampaignReminderPreferences(input,db);expect(db.execute).toHaveBeenCalledOnce();
});

it('preserves an intake email decline when the contact-card click creates the first reminder preference row',async()=>{
 const db={execute:vi.fn(async()=>[[]])};
 await enableCampaignReminderPreferences({...input,defaultEmail:false},db);
 const channels=JSON.parse(db.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO client_session_notification_preferences'))[1][3]);
 expect(channels).toMatchObject({email:false,sms:true});
});
