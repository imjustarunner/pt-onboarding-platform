import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {readFile} from 'node:fs/promises';
const m=vi.hoisted(()=>({query:vi.fn(),execute:vi.fn(),connection:vi.fn(),find:vi.fn(),participants:vi.fn(),contacts:vi.fn(),
  join:vi.fn(), appointmentEmail:vi.fn(), recordedConsent:vi.fn(), guardians:vi.fn(),family:vi.fn(),sendEmail:vi.fn(),sendSms:vi.fn(),gate:vi.fn(),log:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{query:m.query,execute:m.execute,getConnection:m.connection}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{findById:m.find,listParticipants:m.participants}}));
vi.mock('../../models/ClientGuardian.model.js',()=>({default:{listForClient:m.guardians}}));
vi.mock('../../models/ClientContactAffiliation.model.js',()=>({default:{listReminderRecipientsForClient:m.contacts}}));
vi.mock('../../models/PhoneNumber.model.js',()=>({default:{normalizePhone:value=>value?`+${String(value).replace(/\D/g,'').replace(/^(?=\d{10}$)/,'1')}`:null}}));
vi.mock('../appointmentFamilyRecipients.service.js',()=>({appointmentFamilyRecipients:m.family}));
vi.mock('../vonage.service.js',()=>({default:{sendSms:m.sendSms}}));
vi.mock('../smsCompliance.service.js',()=>({resolveRegisteredSmsSender:vi.fn(async()=>'+13035550000'),recordedReminderConsent:m.recordedConsent,isSmsSuppressed:vi.fn(async()=>false)}));
vi.mock('../appointmentServiceSetting.service.js',()=>({resolveAppointmentServiceSetting:vi.fn(async()=>({isSchool:false})),buildSchoolReminder:vi.fn()}));
vi.mock('../appointmentJoinEmail.service.js',()=>({appointmentJoinEmail:m.join}));
vi.mock('../appointmentEmailActions.service.js',()=>({sendAppointmentEmail:m.appointmentEmail}));
vi.mock('../appointmentReminder.service.js',()=>({logCommunication:m.log,cancelPendingReminders:vi.fn()}));
vi.mock('../appointmentReply.service.js',()=>({buildReminderMessage:vi.fn(()=> 'Clinical title and action token that must stay out of contact reminders'),buildConfirmationMessage:vi.fn(),interpretAppointmentReply:vi.fn()}));
vi.mock('../intakeCommunicationChoices.service.js',()=>({latestIntakeCommunicationChoices:vi.fn(async()=>null),INTAKE_COMMUNICATION_VERSION:'test'}));
vi.mock('../clientPortalEmail.service.js',()=>({sendClientPortalEmail:m.sendEmail}));
vi.mock('../familyNotificationChoices.service.js',()=>({familyNotificationDeliveryGate:m.gate,latestFamilyEmailSchedulingChoice:vi.fn(async()=>null)}));
vi.mock('../appointmentCancellationNotification.service.js',()=>({processDueCancellationNotifications:vi.fn(async()=>({processed:0}))}));
vi.mock('../appointmentReplacementOffer.service.js',()=>({replacementOffers:{processBookings:vi.fn(async()=>({processed:0}))}}));
vi.mock('../appointmentScheduleNotice.service.js',()=>({appointmentScheduleNotices:{processDue:vi.fn(async()=>({processed:0}))}}));
vi.mock('../replacementOfferEvents.service.js',()=>({replacementOfferEvents:{processDue:vi.fn(async()=>({processed:0}))}}));
import {latestIntakeCommunicationChoices} from '../intakeCommunicationChoices.service.js';
import {buildDeliveryPlan,processDueSessionNotifications,loadClientConsent} from '../sessionNotification.service.js';
import {additionalReminderRecipients, reminderRecipientPreferences} from '../staffReminderRecipientPreferences.service.js';
import {contactReminderPhoneHash} from '../../utils/contactReminderConsent.js';

const appointment={id:104,agencyId:450,status:'scheduled',startAt:'2026-11-09T17:00:00Z',timeZone:'America/Denver',
 title:'SECRET clinical title',clientName:'SECRET client full name',noteBody:'SECRET clinical note',diagnosis:'SECRET diagnosis',
 actionUrl:'https://example.org/secret-token',providerUserId:1433};
const grandparent={affiliation_id:77,client_id:33,agency_id:450,contact_email:'grandparent@example.org',contact_phone:'+13035550123',
 email_reminders_enabled:1,sms_reminders_enabled:1,sms_opt_in:1,sms_consent_status:'opted_in',sms_consent_phone_hash:contactReminderPhoneHash('+13035550123')};
const row=(patch={})=>({id:17,appointment_id:104,agency_id:450,recipient_client_id:33,recipient_affiliation_id:77,channel:'email',kind:'standard_reminder',
 requires_confirmation:1,message_body:'SECRET clinical body with https://example.org/action-token',status:'pending',...patch});
let due, laterReminders, familyChannels,ownSchedule;
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-09T14:00:00Z'));
 vi.clearAllMocks();ownSchedule=null;due=[row()];laterReminders=[];familyChannels={email:false,sms:false};
 m.recordedConsent.mockResolvedValue(null); m.appointmentEmail.mockResolvedValue({id:'accepted'});
 m.join.mockResolvedValue({url:'https://meet.google.com/abc-defg-hij'});
 m.find.mockResolvedValue({...appointment});m.participants.mockResolvedValue([{clientId:33,receivesReminders:true}]);
 m.contacts.mockResolvedValue([{...grandparent}]);m.guardians.mockResolvedValue([{guardian_user_id:900,access_enabled:1,email:'parent@example.org',phone:'+13035550999'}]);
 m.family.mockResolvedValue({hasRelationships:true,recipients:[{userId:900}]});m.gate.mockResolvedValue({allowed:true});
 m.sendEmail.mockResolvedValue({id:'email-receipt'});m.sendSms.mockResolvedValue({id:'sms-receipt'});
 m.query.mockImplementation(async sql=>[sql.includes('SELECT r.* FROM appointment_reminders')?due:[]]);
 m.execute.mockImplementation(async sql=>{
   if(sql.includes('SELECT scheduled_for, rule_key FROM appointment_reminders'))return [laterReminders];
   if(sql.includes('SELECT c.session_email_opt_in'))return [[{status:'ACTIVE',email:'parent@example.org',phone:'+13035550999',session_email_opt_in:Number(familyChannels.email),session_sms_opt_in:0,session_phone_opt_in:0}]];
   if(sql.includes('FROM client_session_notification_preferences'))return [[{agency_id:450,client_id:33,guardian_user_id:900,channels_json:JSON.stringify(familyChannels),reminder_lead_json:JSON.stringify(ownSchedule),optional_reminders_enabled:1,confirmation_requests_enabled:0}]];
   if(sql.includes('SELECT * FROM platform_session_notification_settings'))return [[{channels_json:JSON.stringify({email:'available',sms:'consent_required',in_app:'available',phone:'disabled'}),min_rules_json:'[]'}]];
   if(sql.trimStart().startsWith('SELECT'))return [[]];
   return [{affectedRows:1}];
 });
 m.connection.mockImplementation(async()=>({execute:vi.fn(async sql=>sql.includes('GET_LOCK')?[[{acquired:1}]]:sql.includes('SELECT status')?[[{status:'pending'}]]:[[]]),release:vi.fn()}));
});

it('plans an independently authorized grandparent email when the parent has both email and SMS off',async()=>{
 m.contacts.mockResolvedValue([{...grandparent,sms_reminders_enabled:false}]);
 const plan=await buildDeliveryPlan(104);
 expect(plan.deliveries.length).toBeGreaterThan(0);
 expect(plan.deliveries.filter(item=>item.recipientAffiliationId!==77 || item.recipientClientId!==33 || item.channel!=='email')).toEqual([]);
 expect(plan.deliveries.every(item=>item.requiresConfirmation===false && item.messageBody===null)).toBe(true);
});

it('sends the grandparent email independently and includes only the minimal date/time reminder',async()=>{
 expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:1,failed:0});
 expect(m.sendEmail).toHaveBeenCalledWith(expect.objectContaining({to:'grandparent@example.org',agencyId:450,clientId:33,templateType:'appointment_affiliated_contact_reminder'}));
 const mail=m.sendEmail.mock.calls[0][0];
 expect(mail.text).toContain('Nov 9, 2026');expect(mail.text).toContain('10:00 AM');
 expect(mail.text).toContain('Please contact the account guardian for details');
 expect(`${mail.subject} ${mail.text} ${mail.html}`).not.toMatch(/SECRET|diagnosis|worksheet|90791|confirm|https?:|action-token/i);
 expect(m.sendSms).not.toHaveBeenCalled();
});

it.each([
 ['pending consent',{sms_consent_status:'pending',sms_opt_in:0}],
 ['a changed phone',{contact_phone:'+13035550124'}],
 ['STOP',{sms_consent_status:'stopped',sms_opt_in:0}]
])('does not deliver affiliated SMS with %s',async(_,change)=>{
 due=[row({channel:'sms'})];m.contacts.mockResolvedValue([{...grandparent,...change}]);
 expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:0,skipped:1});expect(m.sendSms).not.toHaveBeenCalled();expect(m.sendEmail).not.toHaveBeenCalled();
});

it('delivers only a minimal SMS for the exact currently consented phone',async()=>{
 due=[row({channel:'sms'})];expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:1});
 expect(m.sendSms).toHaveBeenCalledWith(expect.objectContaining({to:grandparent.contact_phone,agencyId:450,clientId:33,body:expect.stringContaining('Please contact the account guardian for details')}));
 expect(JSON.stringify(m.sendSms.mock.calls)).not.toContain('SECRET');
});

it.each([
 ['another appointment client',{recipient_client_id:34},null],
 ['another queued agency',{agency_id:451},null],
 ['another affiliation agency',{}, {agency_id:451}],
 ['another affiliation client',{}, {client_id:34}]
])('rejects a reminder scoped to %s',async(_,queueChange,contactChange)=>{
 due=[row(queueChange)];if(contactChange)m.contacts.mockResolvedValue([{...grandparent,...contactChange}]);
 expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:0,skipped:1});expect(m.sendEmail).not.toHaveBeenCalled();expect(m.sendSms).not.toHaveBeenCalled();
});

it('rechecks a removed authorizing guardian before a scheduled contact reminder',async()=>{
 // The model returns no authorized recipient after its guardian/self checks fail.
 m.contacts.mockResolvedValue([]);expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:0,skipped:1});
 expect(m.sendEmail).not.toHaveBeenCalled();expect(m.execute).toHaveBeenCalledWith(expect.stringContaining("skip_reason='contact_access_removed'"),[17]);
});

it('honors the recipient category opt-out at delivery instead of relying on queue-time permission',async()=>{
 m.gate.mockResolvedValue({allowed:false});expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:0,skipped:1});expect(m.sendEmail).not.toHaveBeenCalled();
 expect(m.execute).toHaveBeenCalledWith(expect.stringContaining("skip_reason='contact_category_off'"),[17]);
});

it('allows an adult client own appointment but not another participant/client record',async()=>{
 m.family.mockResolvedValue({hasRelationships:false,recipients:[]});m.guardians.mockResolvedValue([]);
 expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:1});
 m.sendEmail.mockClear();due=[row({recipient_client_id:34})];
 expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:0,skipped:1});expect(m.sendEmail).not.toHaveBeenCalled();
});

it('expands a legacy reminder into deduplicated affiliation children using the parent reminder identity',async()=>{
 due=[row({recipient_affiliation_id:null,recipient_client_id:null})];
 await processDueSessionNotifications({agencyId:450});
 const inserted=m.execute.mock.calls.filter(([sql])=>sql.includes('INSERT IGNORE INTO appointment_reminders') && sql.includes('recipient_affiliation_id'));
 expect(inserted).toHaveLength(1);expect(inserted[0][1].slice(-3)).toEqual([33,77,17]);
 expect(m.execute).toHaveBeenCalledWith(expect.stringContaining("skip_reason='expanded_guardian_recipients'"),[17]);expect(m.sendEmail).not.toHaveBeenCalled();
});

it('uses the same unique parent/affiliation key if legacy expansion is retried',async()=>{
 due=[row({recipient_affiliation_id:null,recipient_client_id:null})];
 // Both workers can observe the legacy row; the child insert must remain
 // idempotent even before the legacy row's canceled state is observed.
 await processDueSessionNotifications({agencyId:450});await processDueSessionNotifications({agencyId:450});
 const inserted=m.execute.mock.calls.filter(([sql])=>sql.includes('INSERT IGNORE INTO appointment_reminders') && sql.includes('recipient_affiliation_id'));
 expect(inserted).toHaveLength(2);expect(inserted[0][1]).toEqual(inserted[1][1]);expect(inserted[0][1].slice(-3)).toEqual([33,77,17]);
 const migration=await readFile(new URL('../../../../database/migrations/1723_contact_reminder_sms_consent.sql',import.meta.url),'utf8');
 expect(migration).toMatch(/UNIQUE KEY uq_reminder_parent_affiliation\s*\(parent_reminder_id,\s*recipient_affiliation_id\)/);
 expect(m.sendEmail).not.toHaveBeenCalled();
});

it('does not multiply a legacy email reminder when two affiliations point to the same address',async()=>{
 due=[row({recipient_affiliation_id:null,recipient_client_id:null})];m.contacts.mockResolvedValue([{...grandparent},{...grandparent,affiliation_id:78}]);
 await processDueSessionNotifications({agencyId:450});
 expect(m.execute.mock.calls.filter(([sql])=>sql.includes('INSERT IGNORE INTO appointment_reminders') && sql.includes('recipient_affiliation_id'))).toHaveLength(1);
 expect(m.sendEmail).not.toHaveBeenCalled();
});
it('uses the 72-hour email and 24/2-hour email-plus-opted-in-text app schedule',async()=>{
 const plan=await buildDeliveryPlan(104);const deliveries=plan.deliveries.filter(item=>item.recipientAffiliationId===77);
 expect(deliveries.map(item=>[item.offsetMinutes,item.channel])).toEqual([[4320,'email'],[1440,'email'],[1440,'sms'],[120,'email'],[120,'sms']]);
});
it('replaces the organization timing with a complete custom five-hour schedule',async()=>{
 m.find.mockResolvedValue({...appointment,notificationMode:'customizable'});const original=m.execute.getMockImplementation();
 m.execute.mockImplementation(async(sql,...args)=>sql.includes('FROM appointment_notification_customizations')?[[{rules_json:JSON.stringify([{id:'custom',channels:['email'],offsetMinutes:300,askConfirmation:true}])}]]:original(sql,...args));
 const plan=await buildDeliveryPlan(104);expect(plan.deliveries).toHaveLength(1);expect(plan.deliveries[0]).toMatchObject({channel:'email',offsetMinutes:300,recipientAffiliationId:77});
});
it('delivers an explicit custom school reminder at its saved time after the morning notice window',async()=>{
 const {resolveAppointmentServiceSetting}=await import('../appointmentServiceSetting.service.js');
 resolveAppointmentServiceSetting.mockResolvedValue({isSchool:true});
 try {
  vi.setSystemTime(new Date('2026-11-09T16:57:00Z'));
  m.find.mockResolvedValue({...appointment,notificationMode:'customizable'});
  due=[row({rule_key:'appointment_custom:three-minutes',offset_minutes:3})];
  expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:1,failed:0});
  expect(m.appointmentEmail).toHaveBeenCalledWith(expect.objectContaining({to:'grandparent@example.org'}));
  expect(m.execute.mock.calls.some(([sql])=>sql.includes("skip_reason='school_morning_window_ended'"))).toBe(false);
 } finally {resolveAppointmentServiceSetting.mockResolvedValue({isSchool:false});}
});
it('combined handoffs preserve a guardian-selected school reminder after the morning window',async()=>{
 const {resolveAppointmentServiceSetting}=await import('../appointmentServiceSetting.service.js');
 const {guardianReminderRuleKey}=await import('../guardianReminderSchedule.service.js');
 const {buildSchoolReminder}=await import('../appointmentServiceSetting.service.js');buildSchoolReminder.mockReturnValue('School session notice. No confirmation is needed.');
 resolveAppointmentServiceSetting.mockResolvedValue({isSchool:true});
 try {
  vi.setSystemTime(new Date('2026-11-09T16:57:00Z'));familyChannels={email:true,sms:false};m.contacts.mockResolvedValue([]);
  ownSchedule={mode:'custom',rules:[{id:'own-school',channels:['email'],offsetMinutes:3}]};
  due=[row({recipient_affiliation_id:null,recipient_guardian_user_id:900,rule_key:guardianReminderRuleKey(ownSchedule.rules[0]),offset_minutes:3})];
  expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:1,failed:0});
  expect(m.appointmentEmail).toHaveBeenCalledWith(expect.objectContaining({to:'parent@example.org',guardianUserId:900}));
 }finally{resolveAppointmentServiceSetting.mockResolvedValue({isSchool:false});}
});
it('does not send or plan any reminders after a declined RSVP',async()=>{
 m.find.mockResolvedValue({...appointment,cancellationRecommendationJson:{clientReply:'declined'}});
 expect((await buildDeliveryPlan(104)).deliveries).toEqual([]);expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:0,skipped:1});expect(m.sendEmail).not.toHaveBeenCalled();expect(m.sendSms).not.toHaveBeenCalled();
});

afterEach(()=>vi.useRealTimers());
it('does not dispatch a stale reminder after a clinical session starts',async()=>{
 m.find.mockResolvedValue({...appointment,startAt:'2026-11-09T13:00:00Z'});expect(await processDueSessionNotifications({agencyId:450})).toMatchObject({sent:0,skipped:1});expect(m.sendEmail).not.toHaveBeenCalled();expect(m.sendSms).not.toHaveBeenCalled();
});
it('plans a separate app notification for each active guardian without duplicating addresses',async()=>{
 m.contacts.mockResolvedValue([]);m.family.mockResolvedValue({hasRelationships:true,recipients:[{userId:900},{userId:901}]});
 m.guardians.mockResolvedValue([900,901].map(id=>({guardian_user_id:id,access_enabled:1,email:'parent@example.org',phone:'+13035550999'})));
 const plan=await buildDeliveryPlan(104,{manual:true});
 expect(plan.deliveries.map(item=>[item.channel,item.recipientGuardianUserId])).toEqual([['in_app',900],['in_app',901]]);
});
it('does not offer a text option from a legacy opt-in flag without an active recorded enrollment',async()=>{
 const original=m.execute.getMockImplementation();m.execute.mockImplementation((sql,...args)=>sql.includes('SELECT c.session_email_opt_in')?Promise.resolve([[{status:'ACTIVE',session_email_opt_in:0,session_sms_opt_in:1}]]):original(sql,...args));
 m.contacts.mockResolvedValue([]);expect((await buildDeliveryPlan(104,{manual:true})).deliveries.some(item=>item.channel==='sms')).toBe(false);
});
it('never redirects app notifications to a legacy guardian when no current relationship exists',async()=>{
 m.contacts.mockResolvedValue([]);m.family.mockResolvedValue({hasRelationships:false,recipients:[]});m.guardians.mockResolvedValue([]);
 expect((await buildDeliveryPlan(104,{manual:true})).deliveries).toEqual([]);
});

it('leaves the reminder pending if a notice is queued between selection and sending', async () => {
  const previous = m.execute.getMockImplementation();
  m.execute.mockImplementation(async (sql, args) =>
    sql.includes('SELECT id FROM appointment_schedule_notices') ? [[{ id: 23 }]] : previous(sql, args));
  expect(await processDueSessionNotifications({ agencyId: 450, includeRelatedQueues: false }))
    .toMatchObject({ sent: 0, skipped: 0, failed: 0 });
  const selection = m.query.mock.calls.find(([sql]) => sql.includes('SELECT r.* FROM appointment_reminders'));
  expect(selection[0]).toContain('NOT EXISTS');
  expect(m.sendEmail).not.toHaveBeenCalled();
  expect(m.execute.mock.calls.some(([sql]) =>
    sql.includes('UPDATE appointment_reminders') && sql.includes('skip_reason'))).toBe(false);
});


it.each(['sms','email'])('includes virtual joining details in the last permitted %s reminder for the selected guardian', async channel => {
 familyChannels = { email: true, sms: true };
 m.find.mockResolvedValue({ ...appointment, modality: 'VIRTUAL', videoRoomMode: 'google_meet' });
 m.recordedConsent.mockResolvedValue({ source: 'web_form' });
 due = [row({ channel, recipient_affiliation_id: null, recipient_guardian_user_id: 900,
   scheduled_for: '2026-11-09 14:00:00', rule_key: 'organization:app-2h', message_body: null })];
 expect(await processDueSessionNotifications({ agencyId: 450 })).toMatchObject({ sent: 1, failed: 0 });
 if (channel === 'email') {
   expect(m.appointmentEmail).toHaveBeenCalledWith(expect.objectContaining({ includeJoinLink: true, to: 'parent@example.org' }));
 } else {
   expect(m.join).toHaveBeenCalledWith(expect.objectContaining({ clientId: 33, recipientUserId: 900 }));
   expect(m.sendSms).toHaveBeenCalledWith(expect.objectContaining({ to: '+13035550999', body: expect.stringContaining('Join: https://meet.google.com/abc-defg-hij') }));
 }
});

it('keeps the link out of an earlier virtual text when a later text will include it', async () => {
 familyChannels = { email: true, sms: true };
 m.find.mockResolvedValue({ ...appointment, modality: 'VIRTUAL' });
 m.recordedConsent.mockResolvedValue({ source: 'web_form' });
 laterReminders = [{ scheduled_for: '2026-11-09 15:00:00' }];
 due = [row({ channel: 'sms', recipient_affiliation_id: null, recipient_guardian_user_id: 900,
   scheduled_for: '2026-11-09 14:00:00', rule_key: 'organization:app-24h', message_body: null })];
 expect(await processDueSessionNotifications({ agencyId: 450 })).toMatchObject({ sent: 1, failed: 0 });
 expect(m.join).not.toHaveBeenCalled();
});

it('plans five-minute join links only for participating families with an eligible channel', async () => {
  m.find.mockResolvedValue({...appointment, modality:'VIDEO', videoRoomMode:'google_meet'});
  familyChannels.email = true;
  const links = (await buildDeliveryPlan(104)).deliveries.filter(row => row.ruleKey === 'virtual_join_5m');
  expect(links).toEqual([expect.objectContaining({channel:'email', offsetMinutes:5, recipientClientId:33, recipientGuardianUserId:900, requiresConfirmation:false})]);
  familyChannels.email = false;
  expect((await buildDeliveryPlan(104)).deliveries.filter(row => row.ruleKey === 'virtual_join_5m')).toEqual([]);
});

it('uses each guardian’s current phone and consent without falling back to another person or an old intake number', async () => {
 const guardian={guardian_user_id:900,access_enabled:1,email:'guardian@example.org',phone:'+13035550912'};
 m.guardians.mockResolvedValue([guardian,{...guardian,guardian_user_id:901,email:'other@example.org',phone:null}]);
 latestIntakeCommunicationChoices.mockImplementation(async (_client,_agency,userId)=>userId===901?{
   version:'test',signatureAccepted:true,signedAt:'2026-11-01T12:00:00Z',recipientPhone:'+13035550999',recipientEmail:'old@example.org',smsPreference:'no'
 }:null);
 m.recordedConsent.mockImplementation(async (_agency,phone,scope)=>phone===guardian.phone&&scope.recipientUserId===900?{source:'staff_verbal',collectedAt:'2026-11-01T12:00:00Z'}:null);
 expect(await loadClientConsent(33,450,900)).toMatchObject({guardianUserId:900,email:true,sms:true,phoneNumber:guardian.phone,emailAddress:guardian.email});
 expect(await loadClientConsent(33,450,901)).toMatchObject({guardianUserId:901,email:true,sms:false,phoneNumber:null,emailAddress:'other@example.org'});
 expect(m.recordedConsent).not.toHaveBeenCalledWith(450,'+13035550999',expect.anything());
 latestIntakeCommunicationChoices.mockResolvedValue(null);
});

it('plans the client’s reminders for the opted-in guardian and independent contact while honoring the other guardian’s opt-out', async () => {
 m.family.mockResolvedValue({hasRelationships:true,recipients:[{userId:900},{userId:901}]});
 m.guardians.mockResolvedValue([
   {guardian_user_id:900,access_enabled:1,email:'yes@example.org',phone:'+13035550901'},
   {guardian_user_id:901,access_enabled:1,email:'no@example.org',phone:'+13035550902'}
 ]);
 m.recordedConsent.mockResolvedValue({source:'staff_verbal',collectedAt:'2026-11-01T12:00:00Z'});
 const execute=m.execute.getMockImplementation();
 m.execute.mockImplementation(async(sql,args)=>sql.includes('FROM client_session_notification_preferences')
   ? [[{agency_id:450,client_id:33,guardian_user_id:args[2],channels_json:{email:args[2]===900,sms:args[2]===900},optional_reminders_enabled:1}]]
   : execute(sql,args));
 const client={id:33,agency_id:450,client_type:'office'};
 expect(await reminderRecipientPreferences(client,{id:900})).toMatchObject({email:true,sms:true});
 expect(await reminderRecipientPreferences(client,{id:901})).toMatchObject({email:false,sms:false});
 expect(await additionalReminderRecipients(client,{scope:'campaign:test'})).toEqual([
   expect.objectContaining({id:77,emailEnabled:true,smsEnabled:true})
 ]);
 const plan=await buildDeliveryPlan(104,{manual:true});
 expect(plan.deliveries).toEqual(expect.arrayContaining([
   expect.objectContaining({channel:'sms',recipientGuardianUserId:900,recipientClientId:33}),
   expect.objectContaining({channel:'email',recipientAffiliationId:77,recipientClientId:33})
 ]));
 expect(plan.deliveries.some(d=>d.recipientGuardianUserId===901 && ['sms','email'].includes(d.channel))).toBe(false);
});


it('honors a family’s own email/in-app cadence even when the provider disables reminders',async()=>{
 m.contacts.mockResolvedValue([]);familyChannels={email:true,sms:false,in_app:true};
 ownSchedule={mode:'custom',rules:[{id:'my-reminder',channels:['email','in_app'],offsetMinutes:90}]};
 m.find.mockResolvedValue({...appointment,notificationMode:'off'});
 const plan=await buildDeliveryPlan(104);expect(plan.deliveries).toHaveLength(2);
 expect(plan.deliveries.map(row=>row.channel).sort()).toEqual(['email','in_app']);
 expect(plan.deliveries.every(row=>row.recipientGuardianUserId===900 && row.ruleKey.startsWith('guardian_override:') && row.offsetMinutes===90 && row.requiresConfirmation)).toBe(true);
});
it('keeps inherited reminders off when the provider disables them and respects a personal off choice',async()=>{
 m.contacts.mockResolvedValue([]);familyChannels={email:true,sms:false};m.find.mockResolvedValue({...appointment,notificationMode:'off'});
 expect((await buildDeliveryPlan(104)).deliveries).toEqual([]);
 m.find.mockResolvedValue({...appointment});ownSchedule={mode:'off'};expect((await buildDeliveryPlan(104)).deliveries).toEqual([]);
});
it('does not override family email opt-outs when they select a custom reminder cadence',async()=>{
 m.contacts.mockResolvedValue([]);familyChannels={email:false,sms:false};ownSchedule={mode:'custom',rules:[{id:'own',channels:['email','sms'],offsetMinutes:90}]};m.find.mockResolvedValue({...appointment,notificationMode:'off'});
 expect((await buildDeliveryPlan(104)).deliveries).toEqual([]);
});

it('keeps appointment confirmation on default reminders even if legacy recipient settings disabled requests',async()=>{
 m.contacts.mockResolvedValue([]);familyChannels={email:true,sms:false};const plan=await buildDeliveryPlan(104);expect(plan.deliveries.length).toBeGreaterThan(0);expect(plan.deliveries.filter(row=>row.kind==='standard_reminder').every(row=>row.requiresConfirmation)).toBe(true);
});
