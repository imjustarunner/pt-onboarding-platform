import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../../models/Appointment.model.js', () => ({ default: {} }));
vi.mock('../providerAvailability.service.js', () => ({ default: {} }));
vi.mock('../appointmentChange.service.js', () => ({ previewAppointmentChange: vi.fn(), completeAppointmentChange: vi.fn() }));
vi.mock('../availabilityPublicationEdit.service.js', () => ({ editAvailabilityPublication: vi.fn() }));
vi.mock('../recurringScheduleCancellation.service.js', () => ({ cancelMeetingOccurrences: vi.fn() }));
vi.mock('../meetingInvitations.service.js', () => ({ sendMeetingScheduleChange: vi.fn() }));
vi.mock('../../utils/invalidateAvailabilityReminders.js', () => ({ invalidateAvailabilityReminders: vi.fn() }));
vi.mock('../clinicalNoteCrypto.service.js', () => ({ maybeEncryptNotePayload: vi.fn(), maybeDecryptNotePayload: vi.fn() }));
import { dayAbsenceMessage } from '../dayAbsencePolicy.service.js';
import { createDayCancellationService, dayBounds, dayCancellationFacts } from '../providerDayCancellation.service.js';

const actor = { id: 9, role: 'provider' };
const input = { providerId: 9, agencyIds: [2], date: '2026-11-04', clientFacingReason: 'Provider unavailable.', internalReason: 'Private staffing detail.', messagesReviewed: true };
let service, database, dependencies, record, appointments, weekly, officeReservations, blocks, authorize, appointmentAccess, recipients;
beforeEach(() => {
  record = null; blocks = []; weekly = []; officeReservations = [];
  recipients = [{ clientId: 12, displayName: 'Client One', receivesReminders: true }];
  appointments = [{ id: 1, providerUserId: 9, agencyId: 2, status: 'scheduled', title: 'Session', startAt: '2026-11-04 18:00:00', endAt: '2026-11-04 19:00:00', updatedAt: '2026-10-01 00:00:00' }];
  const execute = vi.fn(async (sql, args = []) => {
    if (sql.includes('FROM appointments a') && sql.includes('AS series_id')) return [appointments
      .filter(a => a.agencyId === args[0] && a.providerUserId === args[1] && a.startAt >= args[2] && a.status === 'scheduled')
      .map(a => ({ id: a.id, series_id: a.seriesId, series_agency_id: a.seriesAgencyId ?? a.agencyId, plan_id: a.officePlanId }))];
    if (sql.includes('SET recurrence_stopped=1') || sql.startsWith('UPDATE office_booking_plans')) return [{ affectedRows: 1 }];
    if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
    if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
    if (sql.startsWith('INSERT INTO provider_day_cancellations')) { record = { token: args[0], provider_id: args[1], actor_user_id: args[2], cancellation_date: args[3], plan_json: args[4], results_json: '{}', status: 'preview', expires_at: '2026-11-05 01:00:00' }; return [{ affectedRows: 1 }]; }
    if (sql.startsWith('SELECT * FROM provider_day_cancellations WHERE provider_id')) return [[record].filter(r => r && r.provider_id === args[0] && r.actor_user_id === args[1] && ['processing', 'partial','completed'].includes(r.status))];
    if (sql.startsWith('SELECT * FROM provider_day_cancellations')) return [[record].filter(r => r && r.token === args[0] && (args.length === 1 || r.actor_user_id === args[1]))];
    if (sql.includes("SET status='processing'")) { record.status = 'processing'; return [{}]; }
    if (sql.includes('SET results_json=')) { record.results_json = args[0]; record.status = args[1]; return [{}]; }
    if (sql.startsWith('INSERT INTO provider_schedule_events')) { blocks.push(args); return [{ insertId: 100 }]; }
    if (sql.includes('FROM provider_virtual_working_hours')) return [sql.includes('WHERE id=?') ? weekly.filter(r => r.id === args[0]) : weekly];
    if (sql.includes('FROM provider_schedule_events') || sql.includes('FROM supervision_sessions') || sql.includes('FROM provider_virtual_slot_availability') || sql.includes('FROM provider_in_person_slot_availability')) return [[]];
    if (sql.includes('FROM office_events e JOIN office_locations')) return [officeReservations.filter(room =>
      room.providerId === args[0] && room.start_at >= args[1] && room.end_at <= args[2] && room.agencyId === args[4])];
    throw new Error(`Unexpected query: ${sql}`);
  });
  const conn = { execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  database = { execute, getConnection: vi.fn(async () => conn) };
  dependencies = { database, composeLetter: async letter => dayAbsenceMessage(letter), now: () => new Date('2026-11-04T15:00:00Z'), timeZone: async () => 'America/Denver', providerName: async () => 'Avery QA',
    encrypt: vi.fn(s => JSON.stringify({ testEncrypted: s })), decrypt: s => JSON.parse(s).testEncrypted,
    listAppointments: vi.fn(async () => structuredClone(appointments)), getAppointment: vi.fn(async id => structuredClone(appointments.find(a => a.id === id))),
    participants: vi.fn(async () => structuredClone(recipients)), previewAppointment: vi.fn(async () => ({ narrative: 'Provider unavailable. No service rendered.' })),
    completeAppointment: vi.fn(async id => { appointments.find(a => a.id === id).status = 'canceled_by_provider'; return { notificationDelivery: { sent: 1, failed: 0 } }; }),
    editPublication: vi.fn(async options => { weekly.find(r => r.id === options.id).excluded_dates_json = JSON.stringify([options.occurrenceDate]); }),
    contacts: vi.fn(async id => ({ clientId: id, clientName: 'Client One', mode:'guardian', channels:['email'], contacts:[], recipients:[] })),
    roster: vi.fn(async () => []), rosterReview: vi.fn(), notifyRoster: vi.fn(async () => ({ sent: 1 })),
    schools: vi.fn(async () => []), schoolReview: (item, edits) => ({ ...item, ...edits }), notifySchool: vi.fn(async () => ({sent:1})),
    noticePreview: vi.fn(async () => []),
    releaseRoom: vi.fn(async () => ({ keepAssigned: true })),
    contactFollowUp:vi.fn(async()=>({status:'not_needed',count:0})),
    cancellationMessage: vi.fn(() => ({ subject:'Canceled', text:'Canceled', when:'Wednesday' })), validateOffer: vi.fn(),
    plannedOutSaved:vi.fn(async()=>true),ensureTask: vi.fn(async () => 72), completeTask: vi.fn(), notifyAppointment: vi.fn(async () => ({ pending: 1 })), invalidate: vi.fn() };
  service = createDayCancellationService(dependencies); authorize = vi.fn(); appointmentAccess = vi.fn();
});
const preview = () => service.preview(input, actor, authorize, appointmentAccess);
const apply = (plan, extra = {}) => service.apply(plan.token, { providerId: 9, signatureConfirmed: true, ...extra }, actor, authorize, appointmentAccess);

it('shows the authorized client name when appointment participant display names were never saved', async () => {
 recipients = [{clientId:12}];
 const plan = await preview();
 expect(plan.items.find(item => item.kind === 'appointment').recipients).toEqual(['Client One']);
 expect(JSON.stringify(plan.items.find(item => item.kind === 'appointment').recipients)).not.toContain('Client record #');
});

describe('urgent and nonurgent day policy',()=>{
  it('always limits day cancellation to email and reserves planned holidays for nonurgent use',()=>{
    expect(dayCancellationFacts({urgent:false,reasonCategory:'holiday',followUpAction:'private_slots'})).toMatchObject({urgent:false,emailOnly:true,followUpAction:'none'});
    expect(()=>dayCancellationFacts({urgent:true,reasonCategory:'holiday'})).toThrow('nonurgent');
  });
  it('sends nonurgent care-team notices to families without adding school notices',async()=>{
    dependencies.schools.mockResolvedValue([{key:'school:2:4',kind:'school',agencyId:2}]);
    const plan=await service.preview({...input,urgent:false,reasonCategory:'facility'},actor,authorize,appointmentAccess);
    expect(dependencies.schools).not.toHaveBeenCalled();expect(plan.items[0].message.text).toContain('Your care team');
    await apply(plan);expect(dependencies.completeAppointment.mock.calls[0][1]).toMatchObject({urgent:false,emailOnly:true,absenceSource:'cancel_day'});
    expect(dependencies.contacts).toHaveBeenCalledWith(12,2,undefined,expect.objectContaining({allowMissingEmail:true}));
  });
  it('refuses a text channel even when a caller bypasses the email-only UI',async()=>{
    dependencies.contacts.mockResolvedValue({clientId:12,channels:['sms'],contacts:[],recipients:[]});
    await expect(preview()).rejects.toThrow('email only');
  });
  it('limits a timed Planned Out to overlapping appointments and leaves published hours in place',async()=>{
    dependencies.listAppointments.mockImplementation(async args=>appointments.filter(a=>a.startAt<args.windowEnd && a.endAt>args.windowStart));
    dependencies.participation=vi.fn(async()=>[]);service=createDayCancellationService(dependencies);
    const plan=await service.preview({...input,urgent:false,reasonCategory:'planned_out',absenceSource:'planned_out',timeZone:'America/Denver',windowStart:'2026-11-04 19:30:00',windowEnd:'2026-11-04 21:00:00'},actor,authorize,appointmentAccess);
    expect(plan.items).toHaveLength(0);await apply(plan);expect(blocks).toHaveLength(0);
    expect(dependencies.editPublication).not.toHaveBeenCalled();expect(dependencies.participation).toHaveBeenCalled();
  });
});

describe('reviewed provider-day cancellation', () => {
  it('binds delivery to the signed saved review and persists contact follow-up once after all items complete', async () => {
    dependencies.contactFollowUp.mockImplementation(async args=>{
      expect(JSON.parse(record.results_json)['contact_followup:2'].status).toBe('sending');
      expect(args).toMatchObject({token:record.token,agencyId:2,actorUserId:actor.id});
      return {status:'sent',count:4};
    });
    const plan=await preview();expect(dependencies.contactFollowUp).not.toHaveBeenCalled();
    const result=await apply(plan);
    expect(dependencies.completeAppointment.mock.calls[0][1]).toMatchObject({reviewedCancellationToken:plan.token,reviewedCancellationItemKey:'appointment:1'});
    expect(result.contactFollowUps).toEqual([{status:'sent',count:4}]);
    await apply(plan);expect(dependencies.contactFollowUp).toHaveBeenCalledOnce();expect(dependencies.completeAppointment).toHaveBeenCalledOnce();
  });
  it('does not send new follow-up emails for historical cancellation plans',async()=>{
    const plan=await preview();
    const saved=JSON.parse(dependencies.decrypt(record.plan_json));delete saved.contactFollowUpVersion;record.plan_json=dependencies.encrypt(JSON.stringify(saved));
    await apply(plan);expect(dependencies.contactFollowUp).not.toHaveBeenCalled();
  });
  it('preserves cancellation completion when the separate contact follow-up needs delivery review',async()=>{
    dependencies.contactFollowUp.mockRejectedValue(new Error('Transport interrupted'));
    const plan=await preview(),result=await apply(plan);
    expect(result.status).toBe('completed');expect(result.contactFollowUps[0]).toMatchObject({status:'held'});
    await apply(plan);expect(dependencies.contactFollowUp).toHaveBeenCalledOnce();
  });
  it('uses actual local midnight across DST rather than assuming a 24-hour day', () => {
    expect(dayBounds('2026-11-01', 'America/Denver')).toEqual({ start: '2026-11-01 06:00:00', end: '2026-11-02 07:00:00' });
    expect(() => dayBounds('2026-02-30', 'America/Denver')).toThrow('valid date');
  });
  it('requires a reviewed public reason and keeps private details out of session facts', () => {
    expect(() => dayCancellationFacts({ reasonCategory: 'detailed private reason' })).toThrow('category');
    expect(dayCancellationFacts(input)).toMatchObject({ initiator: 'provider', reasonOther: '', clientFacingReason: 'Unexpected provider absence', followUpAction: 'none' });
    expect(() => dayCancellationFacts({ ...input, followUpAction: 'support_will_contact' })).toThrow('supported follow-up');
  });
  it('previews without sending or canceling and encrypts internal audit details', async () => {
    const plan = await preview();
    expect(plan.items[0]).toMatchObject({ kind: 'appointment', recipients: ['Client One'] });
    expect(JSON.stringify(plan)).not.toContain(input.internalReason);
    expect(dependencies.encrypt).toHaveBeenCalled();
    expect(dependencies.completeAppointment).not.toHaveBeenCalled(); expect(blocks).toHaveLength(0);
  });
  it('returns recipient-specific envelope previews while preserving the reviewed message and refreshes edited subjects', async () => {
    dependencies.noticePreview.mockImplementation(async item => item.message ? [{intendedTo:'parent@example.com',deliveryTo:'testing@itsco.health',redirected:true,subject:`ITSCO: ${item.message.subject}`}] : []);
    const plan=await preview();
    expect(plan.items[0].emailPreviews[0].subject).toBe(`ITSCO: ${plan.items[0].message.subject}`);
    const message={subject:'Updated reviewed subject',text:'Updated reviewed body'};
    const changed=await service.preview({...input,messages:{'appointment:1':message}},actor,authorize,appointmentAccess);
    expect(changed.items[0].message).toEqual(message);
    expect(changed.items[0].emailPreviews[0].subject).toBe('ITSCO: Updated reviewed subject');
    expect(dependencies.completeAppointment).not.toHaveBeenCalled();expect(dependencies.notifyRoster).not.toHaveBeenCalled();
  });
  it('rejects access before reading or writing the plan', async () => {
    authorize.mockRejectedValue(new Error('Access denied'));
    await expect(preview()).rejects.toThrow('Access denied');
    expect(dependencies.listAppointments).not.toHaveBeenCalled(); expect(record).toBeNull();
  });
  it('requires a signature and the original actor and provider', async () => {
    const plan = await preview();
    await expect(apply(plan, { signatureConfirmed: false })).rejects.toThrow('sign');
    await expect(service.apply(plan.token, { providerId: 9, signatureConfirmed: true }, { id: 22 }, authorize, appointmentAccess)).rejects.toThrow('not found');
    await expect(apply(plan, { providerId: 22 })).rejects.toThrow('not found');
    expect(blocks).toHaveLength(0);
  });
  it('rejects stale recipients before any cancellation or unavailable block', async () => {
    const plan = await preview(); recipients.push({ clientId: 13 });
    await expect(apply(plan)).rejects.toThrow('schedule changed');
    expect(dependencies.completeAppointment).not.toHaveBeenCalled(); expect(blocks).toHaveLength(0);
  });
  it('rejects expired reviews', async () => {
    const plan = await preview(); record.expires_at = '2026-10-01 00:00:00';
    await expect(apply(plan)).rejects.toThrow('expired'); expect(blocks).toHaveLength(0);
  });
  it('runs the signed provider cancellation once and retains its delivery status on repeat', async () => {
    const plan = await preview(); const first = await apply(plan); const repeated = await apply(plan);
    expect(first.status).toBe('completed'); expect(repeated.results['appointment:1'].notificationDelivery.sent).toBe(1);
    expect(dependencies.completeAppointment).toHaveBeenCalledTimes(1); expect(blocks).toHaveLength(1);
    expect(dependencies.completeAppointment.mock.calls[0][1]).toMatchObject({ initiator: 'provider', signatureConfirmed: true, reasons: ['provider_unavailable'] });
  });
  it('keeps started appointments unchanged while blocking the rest of the day', async () => {
    appointments[0].startAt = '2026-11-01 00:00:00';
    const plan = await preview(); expect(plan.unchanged).toHaveLength(1); expect(plan.items).toHaveLength(0);
    const result = await apply(plan); expect(result.status).toBe('completed'); expect(blocks).toHaveLength(1); expect(dependencies.completeAppointment).not.toHaveBeenCalled();
  });
  it('records partial failure and continues other items; retry only retries failed work', async () => {
    appointments.push({ ...appointments[0], id: 2 });
    const plan = await preview(); dependencies.completeAppointment.mockRejectedValueOnce(new Error('temporary outage'));
    const first = await apply(plan); expect(first.status).toBe('processing'); expect(first.results['appointment:1'].status).toBe('failed');
    const second = await apply(plan); expect(second.status).toBe('partial');
    const third = await apply(plan, { retryFailed: true }); expect(third.status).toBe('completed');
    expect(dependencies.completeAppointment.mock.calls.map(c => c[0])).toEqual([1, 2, 1]); expect(blocks).toHaveLength(1);
  });
  it('removes a weekly opening only for the selected occurrence', async () => {
    appointments = [];
    weekly = [{ id: 5, day_of_week: 'Wednesday', start_time: '08:00:00', end_time: '09:00:00', frequency: 'WEEKLY', start_date: '2026-01-07', end_date: null, excluded_dates_json: '[]' }];
    const plan = await preview(); expect(plan.items).toHaveLength(1); await apply(plan);
    expect(dependencies.editPublication).toHaveBeenCalledWith(expect.objectContaining({ kind: 'weekly', action: 'delete', scope: 'single', occurrenceDate: input.date }));
  });
  it('does not treat every day as an occurrence of unbounded weekly hours', async () => {
    appointments = [];
    weekly = [{ id: 5, day_of_week: 'Tuesday', start_time: '08:00:00', end_time: '09:00:00', frequency: 'WEEKLY', start_date: null, excluded_dates_json: '[]' }];
    expect((await preview()).items).toHaveLength(0);
  });
  it('restores an interrupted plan only to its original actor without more mutations', async () => {
    appointments.push({ ...appointments[0], id: 2 });
    const plan = await preview(); await apply(plan);
    const restored = await service.resume({ providerId: 9, date: input.date }, actor, authorize);
    expect(restored.review).toMatchObject({ token: plan.token, status: 'processing', remaining: 1 });
    expect(dependencies.completeAppointment).toHaveBeenCalledTimes(1);
    expect(await service.resume({ providerId: 9, date: input.date }, { id: 99 }, authorize)).toEqual({ review: null });
  });
  it('does not remove a weekly opening changed while other items were processing', async () => {
    weekly = [{ id: 5, day_of_week: 'Wednesday', start_time: '08:00:00', end_time: '09:00:00', frequency: 'WEEKLY', start_date: null, excluded_dates_json: '[]' }];
    const plan = await preview(); await apply(plan);
    weekly[0].start_time = '08:15:00';
    const result = await apply(plan);
    expect(result.status).toBe('partial'); expect(result.results['weekly:5'].message).toMatch(/changed/);
    expect(dependencies.editPublication).not.toHaveBeenCalled();
  });
  it('leaves a multi-day hosted event intact and identifies it for individual review', async () => {
    appointments = []; const original = database.execute.getMockImplementation();
    database.execute.mockImplementation((sql, args) => {
      if (sql.includes('FROM provider_schedule_events')) return [[{ id: 5, title: 'Retreat', all_day: 1, start_date: '2026-11-03', end_date: '2026-11-06', start_at: null, end_at: null, status: 'ACTIVE' }]];
      if (sql.includes('FROM provider_schedule_event_attendees')) return [[]];
      return original(sql, args);
    });
    const plan = await preview(); expect(plan.items).toHaveLength(0);
    expect(plan.unchanged[0].detail).toMatch(/multiple dates/);
  });
});


describe('selected sessions, dates and reviewed outreach', () => {
  it('requires the editable recipient/message review before any cancellation or school email', async () => {
    const plan = await service.preview({ ...input, messagesReviewed: false }, actor, authorize, appointmentAccess);
    await expect(apply(plan)).rejects.toThrow('editable emails');
    expect(dependencies.completeAppointment).not.toHaveBeenCalled(); expect(dependencies.notifySchool).not.toHaveBeenCalled(); expect(blocks).toHaveLength(0);
  });
  it('cancels only selected sessions without blocking the whole day or removing its openings', async () => {
    appointments.push({ ...appointments[0], id: 2 });
    const plan = await service.preview({ ...input, scopeMode: 'sessions', appointmentIds: [2] }, actor, authorize, appointmentAccess);
    expect(plan.items.map(i => i.id)).toEqual([2]);
    await apply(plan); expect(blocks).toHaveLength(0);
    expect(appointments[0].status).toBe('scheduled'); expect(appointments[1].status).toBe('canceled_by_provider');
    expect(dependencies.editPublication).not.toHaveBeenCalled();
  });
  it('asks for Planned Out when urgent Cancel Day is more than two days ahead', async () => {
    await expect(service.preview({ ...input, date: '2026-11-07', dates: ['2026-11-07'] }, actor, authorize, appointmentAccess)).rejects.toThrow('Use Planned Out for later dates.');
    await expect(service.preview({ ...input, urgent: false, date: '2026-11-10', dates: ['2026-11-10'] }, actor, authorize, appointmentAccess)).rejects.toThrow('Use Planned Out for later dates.');
    dependencies.participation = vi.fn(async () => []);
    service = createDayCancellationService(dependencies);
    await expect(service.preview({ ...input, urgent: false, reasonCategory: 'planned_out', absenceSource: 'planned_out', timeZone: 'America/Denver', date: '2026-11-16', dates: ['2026-11-16'] }, actor, authorize, appointmentAccess)).resolves.toMatchObject({ date: '2026-11-16' });
  });
  it('blocks each selected date with its own timezone bounds and keeps shared reasons', async () => {
    const plan = await service.preview({ ...input, dates: ['2026-11-04','2026-11-05'] }, actor, authorize, appointmentAccess);
    await apply(plan); expect(blocks).toHaveLength(2);
    expect(blocks.map(b => b[4])).toEqual(['2026-11-04','2026-11-05']);
    expect(dependencies.completeAppointment.mock.calls[0][1].clientFacingReason).toBe('Unexpected provider absence');
  });
  it('includes assigned-school messages even on a day with no client appointments, and sends only the reviewed edit', async () => {
    appointments = [];
    const school = { key:'school:2:10:2026-11-04',kind:'school',id:10,agencyId:2,date:input.date,title:'School',recipients:['office@example.test'],message:{subject:'Original',text:'Original'} };
    dependencies.schools.mockResolvedValue([school]);
    const edit = { recipients:['new@example.test','extra@example.test'],message:{subject:'Reviewed subject',text:'Reviewed message'} };
    const plan = await service.preview({ ...input, schoolChoices:{[school.key]:edit} },actor,authorize,appointmentAccess);
    expect(dependencies.notifySchool).not.toHaveBeenCalled();
    expect(plan.items[0]).toMatchObject(edit);
    await apply(plan); await apply(plan);
    expect(dependencies.notifySchool).toHaveBeenCalledExactlyOnceWith(plan.token,expect.objectContaining(edit),actor.id);
  });
  it('validates shared private slots and refuses a replacement on a canceled day', async () => {
    const slot = {startAt:'2026-11-04T20:00:00Z',endAt:'2026-11-04T21:00:00Z',modality:'VIRTUAL'};
    await expect(service.preview({...input,followUpAction:'private_slots',offeredSlots:[slot]},actor,authorize,appointmentAccess)).rejects.toThrow('outside the canceled days');
    slot.startAt='2026-11-06T20:00:00Z';slot.endAt='2026-11-06T21:00:00Z';
    const plan=await service.preview({...input,followUpAction:'private_slots',offeredSlots:[slot],offerDays:3},actor,authorize,appointmentAccess);
    await apply(plan);
    expect(dependencies.completeAppointment.mock.calls[0][1]).toMatchObject({followUpAction:'private_slots',offerDays:3,offeredSlots:[slot]});
  });
  it('rejects sessions outside the authorized inventory and rechecks contact changes', async () => {
    await expect(service.preview({...input,scopeMode:'sessions',appointmentIds:[999]},actor,authorize,appointmentAccess)).rejects.toThrow('outside these dates');
    const plan=await preview();
    dependencies.contacts.mockResolvedValue({clientId:12,mode:'guardian',channels:['email'],contacts:[{email:'changed@example.test'}],recipients:[]});
    await expect(apply(plan)).rejects.toThrow('schedule changed'); expect(blocks).toHaveLength(0);
  });
});

it('shares only a category even when a detailed reason was supplied by an older client', () => {
  const facts = dayCancellationFacts({ ...input, reasonCategory: 'weather', clientFacingReason: 'Private details', internalReason: 'Private details' });
  expect(facts.clientFacingReason).toBe('Weather conditions'); expect(JSON.stringify(facts)).not.toContain('Private details');
});
it('defers family and school notifications and creates one durable follow-up task', async () => {
  dependencies.schools.mockResolvedValue([{ key:'school:2:3:2026-11-04',kind:'school',agencyId:2,date:'2026-11-04',recipients:['school@example.test'],message:{subject:'Schedule',text:'Canceled'} }]);
  const plan = await service.preview({ ...input, notificationMode:'none', suppressionReason:'Review later' }, actor, authorize, appointmentAccess);
  let result = await apply(plan); while(result.status === 'processing') result = await apply(plan);
  expect(result.notificationTaskId).toBe(72); expect(dependencies.ensureTask).toHaveBeenCalledTimes(1);
  expect(dependencies.completeAppointment.mock.calls[0][1].notificationMode).toBe('none'); expect(dependencies.notifySchool).not.toHaveBeenCalled();
  expect(dependencies.notifyAppointment).not.toHaveBeenCalled();
  const followup = await service.preview({ providerId:9,deferredToken:plan.token,messagesReviewed:true },actor,authorize,appointmentAccess);
  expect(followup.notificationsOnly).toBe(true); expect(dependencies.notifyAppointment).not.toHaveBeenCalled();
  result=await apply(followup); while(result.status === 'processing') result=await apply(followup);
  expect(dependencies.completeAppointment).toHaveBeenCalledTimes(1); expect(dependencies.notifyAppointment).toHaveBeenCalledTimes(1);
  expect(dependencies.notifySchool).toHaveBeenCalledTimes(1); expect(blocks).toHaveLength(1); expect(dependencies.completeTask).toHaveBeenCalledWith(plan.token);
});

describe('assigned-day clients without appointments',()=>{
  function roster(){
    dependencies.roster.mockResolvedValue([{client_id:12,school_id:4}]);
    dependencies.rosterReview.mockImplementation(async(row,args)=>({key:`school_roster:${args.agencyId}:9:${args.date}:12:4`,kind:'school_roster',clientId:12,schoolId:4,agencyId:args.agencyId,date:args.date,source:{assignment:row},clients:[]}));
  }
  it('includes the family with no appointment and sends only after confirmation',async()=>{
    appointments=[];roster();const plan=await preview();expect(plan.items.map(i=>i.kind)).toEqual(['school_roster']);
    expect(dependencies.notifyRoster).not.toHaveBeenCalled();await apply(plan);expect(dependencies.notifyRoster).toHaveBeenCalledTimes(1);
    expect(dependencies.completeAppointment).not.toHaveBeenCalled();
  });
  it('re-reviews only confirmed unsent school-family notices and never repeats a delivered school notice',async()=>{
    appointments=[];roster();
    dependencies.notifyRoster.mockResolvedValue({sent:0,skipped:1,deliveries:[{status:'skipped',recipient_address:'',error_message:'No eligible contact email.'}]});
    dependencies.schools.mockResolvedValue([{key:'school:2:4:2026-11-04',kind:'school',agencyId:2,date:input.date,recipients:['school@example.test'],message:{subject:'School',text:'Canceled'}}]);
    const original=await preview();let result=await apply(original);while(result.status==='processing')result=await apply(original);
    expect(result.unsentFamilyNotices).toBe(1);expect(dependencies.notifySchool).toHaveBeenCalledOnce();
    const originalRecord=structuredClone(record);
    const next=await service.preview({...input,unsentToken:original.token,messagesReviewed:false},actor,authorize,appointmentAccess);
    expect(next.notificationsOnly).toBe(true);expect(next.items.map(item=>item.kind)).toEqual(['school_roster']);
    expect(dependencies.notifyRoster).toHaveBeenCalledOnce();expect(dependencies.notifySchool).toHaveBeenCalledOnce();
    await expect(apply(next)).rejects.toThrow('Review the recipients');
    record=originalRecord;
    const final=await service.preview({...input,unsentToken:original.token,messagesReviewed:true},actor,authorize,appointmentAccess);
    dependencies.notifyRoster.mockResolvedValue({sent:1,skipped:0});await apply(final);
    expect(dependencies.notifyRoster).toHaveBeenCalledTimes(2);expect(dependencies.notifySchool).toHaveBeenCalledOnce();
    expect(dependencies.notifyRoster.mock.lastCall[3]).toMatchObject({reviewedCancellationToken:final.token});
    expect(blocks).toHaveLength(1);
  });
  it('does not offer automatic retries for uncertain or already accepted family delivery',async()=>{
    appointments=[];roster();dependencies.notifyRoster.mockResolvedValue({sent:0,skipped:1,held:1,deliveries:[{status:'review'}]});
    const original=await preview();const result=await apply(original);
    expect(result.unsentFamilyNotices).toBe(0);
    await expect(service.preview({...input,unsentToken:original.token,messagesReviewed:true},actor,authorize,appointmentAccess)).rejects.toThrow('No confirmed unsent');
  });
  it('does not duplicate a booked client or include roster notices for selected sessions',async()=>{
    roster();recipients=[{clientId:12}];expect((await preview()).items.map(i=>i.kind)).toEqual(['appointment']);
    dependencies.roster.mockClear();await service.preview({...input,scopeMode:'sessions',appointmentIds:[1]},actor,authorize,appointmentAccess);
    expect(dependencies.roster).not.toHaveBeenCalled();
  });
  it('revalidates the assignment fingerprint before blocking the day',async()=>{
    appointments=[];roster();const plan=await preview();dependencies.roster.mockResolvedValue([]);
    await expect(apply(plan)).rejects.toThrow('schedule changed');expect(blocks).toHaveLength(0);
  });
  it('keeps deferred roster notices for later explicit approval',async()=>{
    appointments=[];roster();const plan=await service.preview({...input,notificationMode:'none',suppressionReason:'Review contacts'},actor,authorize,appointmentAccess);
    await apply(plan);expect(dependencies.notifyRoster).toHaveBeenCalledWith(plan.token, expect.any(Object), actor.id, expect.objectContaining({suppressed:true,reviewedCancellationToken:plan.token}));expect(dependencies.ensureTask).toHaveBeenCalled();
    const deferred=await service.preview({...input,deferredToken:plan.token},actor,authorize,appointmentAccess);
    expect(deferred.items[0].kind).toBe('school_roster');
  });
});

it('reopens a completed day as read-only results rather than offering another send',async()=>{
  const plan=await preview();await apply(plan);
  expect((await service.resume({providerId:9,date:input.date},actor,authorize)).review.status).toBe('completed');
  expect(dependencies.completeAppointment).toHaveBeenCalledTimes(1);
});
it('requires explicit inclusion of untimed school families in a timed Planned Out',async()=>{
  appointments=[];dependencies.roster.mockResolvedValue([{client_id:77,school_id:4,client_name:'Untimed',school_name:'School',slots:[]}]);
  dependencies.participation=vi.fn(async()=>[]);dependencies.rosterReview.mockImplementation(async()=>({key:'school_roster:2:9:2026-11-04:77:4',kind:'school_roster',agencyId:2,date:input.date,source:{}}));
  service=createDayCancellationService(dependencies);
  const body={...input,urgent:false,reasonCategory:'planned_out',absenceSource:'planned_out',timeZone:'America/Denver',windowStart:'2026-11-04 15:00:00',windowEnd:'2026-11-04 19:00:00'};
  const first=await service.preview(body,actor,authorize,appointmentAccess);
  expect(first.items).toHaveLength(0);expect(first.unchanged[0].needsTimeReview).toBe(true);expect(dependencies.rosterReview).not.toHaveBeenCalled();
  const final=await service.preview({...body,includeUntimedKeys:[first.unchanged[0].key]},actor,authorize,appointmentAccess);
  expect(final.items).toHaveLength(1);expect(dependencies.rosterReview).toHaveBeenCalledTimes(1);
  expect((await service.plannedOutReview({...body,dates:[input.date]},final.token,actor,authorize)).status).toBe('preview');
  await expect(service.plannedOutReview({...body,windowEnd:'2026-11-04 20:00:00'},final.token,actor,authorize)).rejects.toThrow('changed');
  await expect(service.plannedOutReview({ ...body, dates: [input.date], agencyIds: [2, 3] }, final.token, actor, authorize)).rejects.toThrow('changed');
  expect(dependencies.completeAppointment).not.toHaveBeenCalled();
});

it('reopens the second day of a completed multi-day absence without notifying again',async()=>{
 const plan=await service.preview({...input,dates:['2026-11-04','2026-11-05']},actor,authorize,appointmentAccess);await apply(plan);
 const restored=await service.resume({providerId:9,date:'2026-11-05'},actor,authorize);
 expect(restored.review).toMatchObject({token:plan.token,status:'completed'});expect(dependencies.completeAppointment).toHaveBeenCalledTimes(1);
});

it('confines school cancellation and notices to the selected school and preserves the rest of the calendar', async () => {
  appointments[0].schoolOrganizationId = 21;
  appointments.push({...appointments[0],id:2,schoolOrganizationId:22});
  dependencies.schoolId = async a => a.schoolOrganizationId;
  dependencies.schoolName = async a => a.schoolOrganizationId === 21 ? 'Cedar' : 'Pine';
  dependencies.schools.mockResolvedValue([21,22].map(id=>({key:`school:2:${id}`,kind:'school',id,agencyId:2,recipients:[],message:{text:'School notice',subject:'Canceled'}})));
  dependencies.roster.mockResolvedValue([{school_id:22,client_id:99}]);
  service = createDayCancellationService(dependencies);
  const plan = await service.preview({...input,schoolId:21},actor,authorize,appointmentAccess);
  expect(plan.schoolId).toBe(21);
  expect(plan.items.map(i=>i.key)).toEqual(['appointment:1','school:2:21']);
  expect(dependencies.rosterReview).not.toHaveBeenCalled();
  await apply(plan); await apply(plan);
  expect(dependencies.completeAppointment).toHaveBeenCalledTimes(1);
  expect(dependencies.completeAppointment.mock.calls[0][0]).toBe(1);
  expect(appointments[1].status).toBe('scheduled');
  expect(blocks).toEqual([]);expect(dependencies.editPublication).not.toHaveBeenCalled();
  expect(database.execute.mock.calls.some(([sql])=>sql.includes('FROM supervision_sessions') || sql.includes('FROM provider_virtual_working_hours'))).toBe(false);
});

it('reviews and releases an assigned office occurrence in the selected agency and date only', async () => {
 const first = { id: 80, providerId: 9, agencyId: 2, office_location_id: 1, standing_assignment_id: 10,
   office_name: 'Test office', room_name: 'Room 10', start_at: '2026-11-04 21:00:00', end_at: '2026-11-04 22:00:00' };
 officeReservations = [first, {...first,id:81,agencyId:3}, {...first,id:82,start_at:'2026-11-11 21:00:00',end_at:'2026-11-11 22:00:00'}];
 const plan = await preview();
 expect(plan.items.filter(i => i.kind === 'office_reservation')).toMatchObject([{id:80, title:'Test office · Room 10'}]);
 expect(dependencies.releaseRoom).not.toHaveBeenCalled();
 await apply(plan);
 await apply(plan);
 expect(dependencies.releaseRoom).toHaveBeenCalledExactlyOnceWith(
   expect.objectContaining({id:80,source:{officeLocationId:1,standingAssignmentId:10}}),
   expect.objectContaining({actorId:9,providerId:9})
 );
 await apply(plan);
 expect(dependencies.releaseRoom).toHaveBeenCalledOnce();
});

it('stops future client series and resumes the existing workflow without sending or deferring notices', async () => {
  appointments[0].seriesId = 'series-1';
  appointments.push({ ...appointments[0], id: 2, startAt: '2026-12-09 18:00:00', endAt: '2026-12-09 19:00:00', officePlanId: 3 });
  appointments.push({ ...appointments[0], id: 3, status: 'completed' });
  appointments.push({ ...appointments[0], id: 4, agencyId: 3 });
  const review = await service.preview({ ...input, absenceSource: 'cancel_day', scopeMode: 'forward', notificationMode: 'send' }, actor, authorize, appointmentAccess);
  expect(review.notificationMode).toBe('none');
  expect(review.items.map(row => row.id)).toEqual([1, 2]);
  const result = await apply(review);
  expect(result).toMatchObject({ status: 'completed', remaining: 0, notificationTaskId: null });
  expect(database.execute).toHaveBeenCalledWith(expect.stringContaining('SET recurrence_stopped=1'), [2, 9, 'series-1']);
  expect(database.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE office_booking_plans'), ['2026-12-09', '2026-12-09', 3, '2']);
  expect(dependencies.completeAppointment).toHaveBeenCalledTimes(2);
  for (const [, facts] of dependencies.completeAppointment.mock.calls) {
    expect(facts).toMatchObject({ notificationMode: 'none', followUpAction: 'none', initiator: 'provider' });
  }
  expect(dependencies.ensureTask).not.toHaveBeenCalled();
  expect(dependencies.contacts).not.toHaveBeenCalled();
  expect(blocks).toEqual([]);
  await apply(review);
  expect(dependencies.completeAppointment).toHaveBeenCalledTimes(2);
});

it('rejects a mislinked recurring series before changing another agency or canceling sessions', async () => {
  appointments[0].seriesId = 'other-agency-series';
  appointments[0].seriesAgencyId = 99;
  const review = await service.preview({ ...input, absenceSource: 'cancel_day', scopeMode: 'forward' }, actor, authorize, appointmentAccess);
  await expect(apply(review)).rejects.toMatchObject({ status: 409 });
  expect(database.execute.mock.calls.some(([sql]) => sql.includes('SET recurrence_stopped=1'))).toBe(false);
  expect(dependencies.completeAppointment).not.toHaveBeenCalled();
});

it('records manual follow-up once while preserving the original delivery result', async () => {
  dependencies.completeAppointment.mockResolvedValue({notificationDelivery: {sent: 0, held: 1}});
  const plan = await preview();
  const completed = await apply(plan);
  const key = completed.items.find(item => item.kind === 'appointment').key;
  const original = completed.results[key].notificationDelivery;
  const close = () => service.completeFollowUp(plan.token, {providerId: 9, itemKey: key}, actor, authorize);
  const first = await close();
  expect(first.results[key]).toMatchObject({notificationDelivery: original, followUpHandled: {actorUserId: actor.id}});
  expect((await close()).results[key]).toEqual(first.results[key]);
  expect(dependencies.completeAppointment).toHaveBeenCalledTimes(1);
  await expect(service.completeFollowUp(plan.token, {providerId: 8, itemKey: key}, actor, authorize)).rejects.toMatchObject({status:404});
});
