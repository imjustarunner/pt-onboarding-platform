import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../appointmentNoShowReview.service.js',()=>({processDueAppointmentNoShows:vi.fn(async()=>[])}));
import {processDueAppointmentNoShows} from '../appointmentNoShowReview.service.js';
vi.mock('../guardianAppointments.service.js',()=>({authorizedAppointmentClient:vi.fn(async()=>({agency_id:2})),requireGuardianCancellation:vi.fn(async()=>({agency_id:2}))}));
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn(), query:vi.fn(), getConnection: vi.fn() } }));
vi.mock('../../models/Appointment.model.js', () => ({ default: { findById: vi.fn(), listParticipants: vi.fn(), update: vi.fn(), mapRow: r => r } }));
vi.mock('../../models/ClientGuardian.model.js', () => ({ default: { listForClient: vi.fn(),getLink:vi.fn(),
  parsePermissions:raw=>typeof raw === 'string' ? JSON.parse(raw) : raw || null,
  isNoView:p=>p?.noView === true || p?.noViewOtherGuardian === true } }));
vi.mock('../../models/ClientContactAffiliation.model.js', () => ({ default: { listReminderRecipientsForClient: vi.fn() } }));
vi.mock('../intakeCommunicationChoices.service.js', () => ({ latestIntakeCommunicationChoices: vi.fn(), INTAKE_COMMUNICATION_VERSION: 'v2' }));
vi.mock('../appointmentServiceSetting.service.js', () => ({ resolveAppointmentServiceSetting: vi.fn(), buildSchoolReminder: () => 'School visit. No confirmation is needed. Let our team know about absences.' }));
vi.mock('../smsCompliance.service.js', () => ({ resolveRegisteredSmsSender: vi.fn(), recordedReminderConsent: vi.fn() }));
vi.mock('../vonage.service.js', () => ({ default: { sendSms: vi.fn() } }));
vi.mock('../email.service.js', () => ({ default: { isConfigured: () => false } }));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js', () => ({ sendNotificationEmail: vi.fn() }));
vi.mock('../notificationDispatcher.service.js', () => ({ default: { createNotificationAndDispatch: vi.fn() } }));
vi.mock('../bookingCancellationPolicy.service.js', () => ({ evaluateCancel: vi.fn() }));
vi.mock('../appointment.service.js', () => ({ cancelAppointment: vi.fn() }));
import pool from '../../config/database.js';
import Appointment from '../../models/Appointment.model.js';
import Guardians from '../../models/ClientGuardian.model.js';
import Contacts from '../../models/ClientContactAffiliation.model.js';
import { latestIntakeCommunicationChoices } from '../intakeCommunicationChoices.service.js';
import { resolveAppointmentServiceSetting } from '../appointmentServiceSetting.service.js';
import { resolveRegisteredSmsSender, recordedReminderConsent } from '../smsCompliance.service.js';
import Vonage from '../vonage.service.js';
import { sendNotificationEmail } from '../unifiedEmail/unifiedEmailSender.service.js';
import { evaluateCancel } from '../bookingCancellationPolicy.service.js';
import { cancelAppointment } from '../appointment.service.js';
import { buildDeliveryPlan, scheduleSessionNotifications, processDueSessionNotifications, applyConfirmReply, putClientPreferences, loadClientConsent } from '../sessionNotification.service.js';
import { applyAppointmentReply, resolveAppointmentForClientReply } from '../appointmentReply.service.js';
let preferences, due, choice, client, lock;
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-01T14:00:00Z'));
  vi.resetAllMocks(); preferences = []; due = []; choice = null;
  evaluateCancel.mockResolvedValue({ allowed: true, recommendedFeeCents: 0 });
  cancelAppointment.mockResolvedValue({ appointment: { status: 'canceled_by_client' } });
  client = { session_email_opt_in: 1, session_sms_opt_in: 1, guardian_phone: '+17195550100', guardian_email: 'guardian@example.test' };
  Appointment.findById.mockResolvedValue({ id: 12, agencyId: 2, providerUserId: 8, startAt: '2026-11-01 16:00:00', status: 'scheduled' });
  Appointment.listParticipants.mockResolvedValue([{ clientId: 4, receivesReminders: true }]);
  resolveAppointmentServiceSetting.mockResolvedValue({ isSchool: true });
  Guardians.listForClient.mockResolvedValue([]); Contacts.listReminderRecipientsForClient.mockResolvedValue([]);
  Guardians.getLink.mockImplementation(async({clientId,guardianUserId})=>(await Guardians.listForClient(clientId)).find(g=>Number(g.guardian_user_id) === Number(guardianUserId)) || null);
  latestIntakeCommunicationChoices.mockImplementation(async () => choice);
  recordedReminderConsent.mockResolvedValue({collectedAt:'2026-01-01T00:00:00Z'}); resolveRegisteredSmsSender.mockResolvedValue('+17195550199'); Vonage.sendSms.mockResolvedValue({ messageId: 'test' });
  sendNotificationEmail.mockResolvedValue({ id: 'email' });
  lock = { execute: vi.fn(async sql => sql.includes('GET_LOCK') ? [[{ acquired: 1 }]] : sql.includes('SELECT status') ? [[{ status: 'pending' }]] : [[]]), release: vi.fn() };
  pool.getConnection.mockResolvedValue(lock);
  pool.query.mockImplementation((...args)=>pool.execute(...args));
  pool.execute.mockImplementation(async sql => {
    if (sql.includes('clinical_work_archive_resources')) return [[]];
    if (sql.includes('FROM session_reminder_')) return [[]];
    if (sql.includes('FROM platform_session_notification_settings')) return [[]];
    if (sql.includes('FROM agency_session_notification_settings')) return [[{ channels_enabled_json: { email: true, sms: true },
      booking_confirmation_json: { enabled: true, channels: ['sms'], requireResponse: true, message: 'Reply Y to confirm at our office' },
      standard_reminder_json: { enabled: true, required: true, channels: ['sms', 'email'], message: 'Reply N to cancel at the office' } }]];
    if (sql.includes('FROM client_session_notification_preferences')) return [preferences];
    if (sql.includes('FROM family_notification_choices')) return [[]];
    if (sql.includes('SELECT r.* FROM appointment_reminders')) return [due];
    if (sql.includes('FROM appointment_schedule_notices')) return [[]];
    if (sql.includes('SELECT DISTINCT a.id FROM appointments')) return [[]];
    if (sql.includes('FROM clients c LEFT JOIN client_statuses')) return [[client]];
    if (sql.includes('SELECT c.id,c.date_of_birth FROM clients')) return [[{id:4,date_of_birth:'2015-01-01'}]];
    if (sql.includes('FROM appointment_change_notification_queue')) return [[]];
    if (sql.includes('FROM appointment_cancellation_deliveries')) return [[]];
    if (sql.includes("FROM appointment_reminders") && sql.includes("status='sent'")) return [[]];
    return [{ affectedRows: 1, insertId: 3 }];
  });
});
afterEach(() => vi.useRealTimers());
it('school plans replace custom confirmation templates with one morning notice per channel', async () => {
  const plan = await buildDeliveryPlan(12);
  expect(plan.deliveries.length).toBeGreaterThan(0);
  expect(plan.deliveries.every(d => !d.requiresConfirmation && d.messageBody.includes('No confirmation'))).toBe(true);
  expect(plan.deliveries.map(d => [d.channel, d.offsetMinutes, d.ruleKey])).toEqual([
    ['email', 120, 'school_morning'], ['sms', 120, 'school_morning']
  ]);
  expect(plan.deliveries.every(d => !d.sendImmediately)).toBe(true);
});
it('recipient No choices beat mandatory email and SMS reminder rules', async () => {
  preferences = [{ agency_id: 2, client_id: 4, channels_json: { email: false, sms: false } }];
  expect((await buildDeliveryPlan(12)).deliveries).toEqual([]);
});
it('an intake No blocks an older imported Yes flag', async () => {
  choice = { smsPreference: 'no', emailPreference: 'no' };
  expect((await buildDeliveryPlan(12)).deliveries).toEqual([]);
});
it('does not assume email consent when a preference lookup fails',async()=>{
  pool.execute.mockRejectedValue(new Error('Database unavailable'));
  expect(await loadClientConsent(4,2)).toMatchObject({email:false,sms:false,phone:false});
});
it('rechecks opt-out after scheduling', async () => {
  due = [{ id: 5, appointment_id: 12, agency_id: 2, channel: 'sms', kind: 'reminder', is_required: 1 }];
  preferences = [{ agency_id: 2, client_id: 4, channels_json: { sms: false } }];
  expect((await processDueSessionNotifications()).skipped).toBe(1);
  expect(Vonage.sendSms).not.toHaveBeenCalled(); expect(lock.release).toHaveBeenCalled();
});
it('corrects already queued school messages and uses only the registered reminder sender', async () => {
  due = [{ id: 5, appointment_id: 12, agency_id: 2, channel: 'sms', kind: 'confirmation', message_body: 'Reply Y to confirm in our office', requires_confirmation: 1 }];
  await processDueSessionNotifications();
  expect(resolveRegisteredSmsSender).toHaveBeenCalledWith({ agencyId: 2, purpose: 'reminders' });
  expect(Vonage.sendSms).toHaveBeenCalledWith(expect.objectContaining({ to: '+17195550100', from: '+17195550199', body: expect.stringContaining('No confirmation') }));
});
it('moves old day-before school rows to the morning instead of sending immediately', async () => {
  vi.setSystemTime(new Date('2026-10-31T14:00:00Z'));
  due = [{ id: 5, appointment_id: 12, agency_id: 2, channel: 'sms', kind: 'confirmation' }];
  await processDueSessionNotifications();
  expect(Vonage.sendSms).not.toHaveBeenCalled();
  expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining("rule_key='school_morning'"),
    ['2026-11-01 14:00:00', 120, expect.any(String), 5]);
});
it('does not send a second school reminder from an older overlapping cadence', async () => {
  due = [{ id: 5, appointment_id: 12, agency_id: 2, channel: 'sms', kind: 'reminder' },
    { id: 6, appointment_id: 12, agency_id: 2, channel: 'sms', kind: 'confirmation' }];
  const base = pool.execute.getMockImplementation(); let sent = false;
  pool.execute.mockImplementation(async (sql, args) => {
    if (sql.includes('FROM appointment_reminders') && sql.includes("status='sent'")) return [sent ? [{ id: 5 }] : []];
    if (sql.includes("SET status = 'sent'")) sent = true;
    return base(sql, args);
  });
  await processDueSessionNotifications();
  expect(Vonage.sendSms).toHaveBeenCalledOnce();
  expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('school_morning_already_sent'), [6]);
});
it('does not deliver an old school queue after the morning window', async () => {
  vi.setSystemTime(new Date('2026-11-01T20:00:00Z'));
  due = [{ id: 5, appointment_id: 12, agency_id: 2, channel: 'sms', kind: 'reminder' }];
  await processDueSessionNotifications(); expect(Vonage.sendSms).not.toHaveBeenCalled();
  expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('school_morning_window_ended'), [5]);
});
it('schedules only the two school morning channel rows, with no booking notice', async () => {
  const rows = await scheduleSessionNotifications(12);
  expect(rows).toHaveLength(2);
  expect(rows.every(row => row.ruleKey === 'school_morning' && row.scheduledFor === '2026-11-01 14:00:00')).toBe(true);
});
it('keeps delivery blocked when no approved number is linked', async () => {
  due = [{ id: 5, appointment_id: 12, agency_id: 2, channel: 'sms' }]; resolveRegisteredSmsSender.mockResolvedValue(null);
  expect((await processDueSessionNotifications()).skipped).toBe(1);
  expect(Vonage.sendSms).not.toHaveBeenCalled();
});
it('cannot bypass the central recipient permission or STOP gate', async () => {
  due = [{ id: 5, appointment_id: 12, agency_id: 2, channel: 'sms' }];
  Vonage.sendSms.mockRejectedValue(new Error('Recorded recipient consent required'));
  expect((await processDueSessionNotifications()).failed).toBe(1);
  expect(pool.execute.mock.calls.some(([sql]) => sql.includes("SET status = 'sent'"))).toBe(false);
});
it.each(['Y', 'R', 'Absent today'])('records school reply %s for review without changing the appointment or fee', async rawBody => {
  const result = await applyAppointmentReply({ appointmentId: 12, agencyId: 2, clientId: 4, rawBody });
  expect(result.status).toBe('pending_review'); expect(result.ackMessage).toContain('No confirmation');
  expect(Appointment.update).not.toHaveBeenCalled();
});
it.each(['N', 'cancel'])('applies explicit school cancellation %s without confirmation or rescheduling', async rawBody => {
  const result = await applyAppointmentReply({ appointmentId: 12, agencyId: 2, clientId: 4, rawBody });
  expect(cancelAppointment).toHaveBeenCalledWith(12, expect.objectContaining({ expectedFeeCents: 0, actorRole: 'client' }));
  expect(result).toMatchObject({ status: 'applied', clientReply: 'cancel' });
  expect(result.ackMessage).toContain('school session has been canceled');
});
it('does not assess a fee or claim cancellation when school cancellation needs review', async () => {
  evaluateCancel.mockResolvedValue({ allowed: true, recommendedFeeCents: 5000 });
  const result = await applyAppointmentReply({ appointmentId: 12, agencyId: 2, clientId: 4, rawBody: 'N' });
  expect(cancelAppointment).not.toHaveBeenCalled();
  expect(result.status).toBe('pending_review'); expect(result.ackMessage).toContain('still scheduled');
});
it('does not start a confirmation follow-up cadence for school portal replies', async () => {
  await applyConfirmReply(12); expect(Appointment.update).not.toHaveBeenCalled();
});
it('does not select an arbitrary appointment for an ambiguous one-letter reply', async () => {
  pool.execute.mockResolvedValue([[{ id: 1 }, { id: 2 }]]);
  expect(await resolveAppointmentForClientReply({ agencyId: 2, clientId: 4 })).toBeNull();
});
it('guardian preferences cannot overwrite another recipient’s global flags', async () => {
  await putClientPreferences(2, 4, { channels: { sms: false, email: false } }, 28);
  expect(pool.execute.mock.calls.some(([sql]) => sql.includes('UPDATE clients SET'))).toBe(false);
});
it('overlapping reminder workers do not send a row twice', async () => {
  due = [{ id: 5, appointment_id: 12, agency_id: 2, channel: 'sms' }];
  lock.execute.mockResolvedValue([[{ acquired: 0 }]]);
  await processDueSessionNotifications(); expect(Vonage.sendSms).not.toHaveBeenCalled();
});

it('a later signed enrollment can supersede intake No without overriding portal opt-out', async () => {
  choice = { smsPreference: 'no', emailPreference: 'no', signedAt: '2026-10-01T00:00:00Z' };
  recordedReminderConsent.mockResolvedValue({ collectedAt: '2026-10-06T00:00:00Z' });
  expect((await buildDeliveryPlan(12)).deliveries.some(d => d.channel === 'sms')).toBe(true);
  preferences = [{ agency_id: 2, client_id: 4, channels_json: { sms: false } }];
  expect((await buildDeliveryPlan(12)).deliveries).toEqual([]);
});

it.each([{status:'ARCHIVED'},{client_status_key:'terminated'},{client_status_label:'Terminated'}])('does not remind a currently terminated client (%j)',async fields=>{
  Object.assign(client,fields);
  expect(await loadClientConsent(4,2)).toMatchObject({email:false,sms:false,phone:false});
  expect((await buildDeliveryPlan(12)).deliveries).toEqual([]);
});
it('does not mistake a historic termination timestamp for current termination',async()=>{
  Object.assign(client,{status:'ACTIVE',client_status_key:'current',terminated_at:'2020-01-01'});
  expect(await loadClientConsent(4,2)).toMatchObject({email:true,sms:true});
});

function twoGuardians() {
 Guardians.listForClient.mockResolvedValue([{guardian_user_id:91,access_enabled:1,email:'one@example.test',phone:'+17195550101'},{guardian_user_id:92,access_enabled:1,email:'two@example.test',phone:'+17195550102'}]);
 latestIntakeCommunicationChoices.mockImplementation(async(c,a,id)=>({version:'v2',signatureAccepted:true,signedAt:'2026-01-01T00:00:00Z',guardianUserId:id,
  emailPreference:'all',smsPreference:'scheduling_only',recipientEmail:id===91?'one@example.test':'two@example.test',recipientPhone:id===91?'+17195550101':'+17195550102'}));
 recordedReminderConsent.mockResolvedValue({collectedAt:'2026-01-02T00:00:00Z'});
}
it('creates independent reminders for both authorized guardians with their own consent choices',async()=>{
 twoGuardians();resolveAppointmentServiceSetting.mockResolvedValue({isSchool:false});
 const plan=await buildDeliveryPlan(12);
 expect(new Set(plan.deliveries.filter(d=>d.channel==='sms').map(d=>d.recipientGuardianUserId))).toEqual(new Set([91,92]));
 expect(plan.deliveries.every(d=>d.recipientClientId===4)).toBe(true);
 expect(latestIntakeCommunicationChoices).toHaveBeenCalledWith(4,2,91);expect(latestIntakeCommunicationChoices).toHaveBeenCalledWith(4,2,92);
});
it('delivers each guardian reminder to that guardian rather than the latest enrolling parent',async()=>{
 twoGuardians();resolveAppointmentServiceSetting.mockResolvedValue({isSchool:false});
 due=[91,92].map((id,index)=>({id:index+1,appointment_id:12,agency_id:2,channel:'sms',kind:'standard_reminder',requires_confirmation:1,is_required:1,recipient_guardian_user_id:id,recipient_client_id:4}));
 await processDueSessionNotifications();
 expect(Vonage.sendSms.mock.calls.map(([input])=>input.to)).toEqual(['+17195550101','+17195550102']);
 expect(Vonage.sendSms.mock.calls.every(([input])=>input.body.includes('Y to confirm')&&input.body.includes('N to cancel'))).toBe(true);
});
it('does not let a newly enrolling guardian decline the other parent’s reminder choices',async()=>{
 twoGuardians();const choices=latestIntakeCommunicationChoices.getMockImplementation();
 latestIntakeCommunicationChoices.mockImplementation(async(c,a,id)=>({...await choices(c,a,id),...(id===92?{smsPreference:'no',emailPreference:'no',signedAt:'2026-02-01T00:00:00Z'}:{})}));
 const plan=await buildDeliveryPlan(12);expect(plan.deliveries.length).toBeGreaterThan(0);expect(plan.deliveries.every(d=>d.recipientGuardianUserId===91)).toBe(true);
});
it('expands old pending family reminders into durable per-guardian rows before sending',async()=>{
 twoGuardians();due=[{id:55,appointment_id:12,agency_id:2,channel:'sms',kind:'standard_reminder',requires_confirmation:1,is_required:1,scheduled_for:'2026-10-27 12:00:00'}];
 await processDueSessionNotifications();
 const inserts=pool.execute.mock.calls.filter(([sql])=>sql.includes('INSERT IGNORE INTO appointment_reminders'));
 expect(inserts).toHaveLength(2);expect(inserts.map(([,args])=>args.slice(-3))).toEqual([[91,4,55],[92,4,55]]);expect(Vonage.sendSms).not.toHaveBeenCalled();
});
it('does not send a queued guardian reminder after that guardian loses access',async()=>{
 twoGuardians();Guardians.listForClient.mockResolvedValue([{guardian_user_id:91,access_enabled:1,email:'one@example.test',phone:'+17195550101'},{guardian_user_id:92,access_enabled:0,email:'two@example.test',phone:'+17195550102'}]);
 due=[{id:55,appointment_id:12,agency_id:2,channel:'sms',kind:'standard_reminder',recipient_guardian_user_id:92,recipient_client_id:4}];
 await processDueSessionNotifications();expect(Vonage.sendSms).not.toHaveBeenCalled();expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('guardian_access_removed'),[55]);
});

it('sends a single reminder when two guardians share the same destination',async()=>{
 twoGuardians();const choices=latestIntakeCommunicationChoices.getMockImplementation();
 // Delivery uses the current saved phone, not a historical intake number.
 Guardians.listForClient.mockResolvedValue([{guardian_user_id:91,access_enabled:1,email:'shared@example.test',phone:'+15555550101'},{guardian_user_id:92,access_enabled:1,email:'shared@example.test',phone:'+15555550101'}]);
 latestIntakeCommunicationChoices.mockImplementation(async(c,a,id)=>({...await choices(c,a,id),recipientPhone:'+15555550101',recipientEmail:'shared@example.test'}));
 const plan=await buildDeliveryPlan(9);
 const sms=plan.deliveries.filter(d=>d.channel==='sms');
 expect(sms.length).toBeGreaterThan(0);
 expect(new Set(sms.map(d=>d.recipientGuardianUserId)).size).toBe(1);
});

it('reports incomplete no-show coverage without stopping unrelated reminder queues',async()=>{
 processDueAppointmentNoShows.mockRejectedValueOnce(Object.assign(new Error('Source unavailable'),{code:'ER_NO_SUCH_TABLE'}));
 const result=await processDueSessionNotifications();
 expect(result.noShowReviews).toEqual({failed:1,coverage:'incomplete',code:'NO_SHOW_SOURCE_UNAVAILABLE'});
 expect(result).toHaveProperty('scheduleUpdates');
});

it('plans no-RSVP school emails for each eligible participant in a group', async () => {
  Appointment.listParticipants.mockResolvedValue([
    { clientId: 4, receivesReminders: true }, { clientId: 5, receivesReminders: true },
    { clientId: 6, receivesReminders: false }
  ]);
  Guardians.listForClient.mockImplementation(async id => [{
    guardian_user_id: id + 90, access_enabled: 1, email: `guardian-${id}@example.test`, phone: '+17195550101'
  }]);
  const { deliveries } = await buildDeliveryPlan(12);
  expect(deliveries.filter(row => row.channel === 'email')).toEqual([
    expect.objectContaining({ recipientClientId: 4, recipientGuardianUserId: 94, requiresConfirmation: false }),
    expect.objectContaining({ recipientClientId: 5, recipientGuardianUserId: 95, requiresConfirmation: false })
  ]);
});

it('keeps a permitted school email when checking SMS consent fails', async () => {
  recordedReminderConsent.mockRejectedValue(new Error('SMS consent lookup unavailable'));
  const { deliveries } = await buildDeliveryPlan(12);
  expect(deliveries).toEqual([expect.objectContaining({ channel: 'email', requiresConfirmation: false })]);
});
