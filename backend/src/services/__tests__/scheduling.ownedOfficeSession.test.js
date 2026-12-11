import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),create:vi.fn(),find:vi.fn(),bundle:vi.fn(),clients:vi.fn(),clinical:vi.fn(),window:vi.fn(),schedule:vi.fn(),notice:vi.fn(),materialize:vi.fn(),channels:vi.fn(),mirror:vi.fn(),canExtend:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:async()=>({execute:m.execute,release:vi.fn(),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn()})},onTableWrite:()=>()=>{}}));
vi.mock('../../models/OfficeEvent.model.js',()=>({default:{lockNameForSlot:({roomId})=>`office_room:${roomId}`,findById:async id=>events.find(row=>row.id===id)}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{findByOfficeEventId:m.find}}));
vi.mock('../providerAssignmentGoogleSync.service.js',()=>({queueOfficeEventGoogleSync:m.mirror}));
vi.mock('../appointment.service.js',()=>({createAppointment:m.create,getAppointmentBundle:m.bundle}));
vi.mock('../appointmentClinicalLink.service.js',()=>({assertAppointmentClients:m.clients,ensureAppointmentClinicalLink:m.clinical}));
vi.mock('../clientSchedulingGuard.service.js',()=>({withClientSchedulingLock:async(ids,work)=>work()}));
vi.mock('../appointmentConflict.service.js',()=>({assertAppointmentWindowAvailable:m.window}));
vi.mock('../sessionNotification.service.js',()=>({scheduleSessionNotifications:m.schedule}));
vi.mock('../appointmentScheduleNotice.service.js',()=>({appointmentScheduleNotices:{queue:m.notice}}));
vi.mock('../officeScheduleMaterializer.service.js',()=>({default:{materializeWeek:m.materialize,invalidateOffice:vi.fn()}}));
vi.mock('../appointmentNotificationCustomization.service.js',async()=>({...(await vi.importActual('../appointmentNotificationCustomization.service.js')),validateCustomReminderChannels:m.channels}));
vi.mock('../officeRoomExtension.service.js',async()=>({...(await vi.importActual('../officeRoomExtension.service.js')),canReserveExtension:m.canExtend}));
import {bookSessionInOwnedOffice,ownedOfficeSessionOccurrences,reviewOwnedOfficeRoom} from '../ownedOfficeSession.service.js';
let events,appointments;
const input={office:{id:1,timezone:'America/Denver'},roomId:10,providerId:501,actorUserId:501,agencyId:377,clientId:81,
 startAt:'2026-11-26 22:00:00',endAt:'2026-11-26 23:00:00',recurrence:'BIWEEKLY',occurrenceCount:2,serviceCode:'90837',modality:'IN_PERSON',serviceLocationId:44};
beforeEach(()=>{
 vi.clearAllMocks();m.canExtend.mockResolvedValue(true);vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-12T12:00:00Z'));
 events=['2026-11-26','2026-12-10'].map((day,i)=>({id:18510+i,office_location_id:1,room_id:10,start_at:`${day} 22:00:00`,end_at:`${day} 23:00:00`,assigned_provider_id:501,booked_provider_id:501,status:'BOOKED',slot_state:'ASSIGNED_BOOKED',standing_assignment_id:283,booking_plan_id:350,client_id:null,session_context_json:{agencyId:2}}));appointments=[];
 m.find.mockImplementation(async eventId=>appointments.find(a=>a.officeEventId===eventId));m.bundle.mockImplementation(async id=>appointments.find(a=>a.id===id));
 m.create.mockImplementation(async data=>{const a={...data,id:100+appointments.length,officeEventId:data.officeEventId,status:'scheduled'};appointments.push(a);return a;});
 m.execute.mockImplementation(async(sql,args=[])=>{
  if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
  if (sql.startsWith('SELECT id,start_at,end_at FROM appointments')) {
    const [agencyId, providerId, source] = args;
    return [appointments.filter(a => a.agencyId === agencyId && a.providerUserId === providerId && a.source === source)
      .map(a => ({ id: a.id, start_at: a.startAt, end_at: a.endAt }))];
  }
  if (sql.startsWith('SELECT id FROM appointments WHERE room_id=')) {
    const [roomId, endAt, startAt, excludedId] = args;
    const time = value => value.replace('T', ' ').replace('Z', '');
    return [appointments.filter(a => a.roomId === roomId && a.id !== excludedId && time(a.startAt) < endAt && time(a.endAt) > startAt)];
  }
  if (sql.startsWith('SELECT e.*,')) {
    return [events.filter(e => e.room_id === args[1] && e.end_at > args[2] && e.start_at < args[3] && e.status !== 'CANCELLED')
      .sort((a,b) => a.start_at.localeCompare(b.start_at))
      .map(e => {
        const leadId = e.session_context_json?.officeSessionLeadEventId || e.id;
        const visit = appointments.find(a => a.officeEventId === leadId && a.roomId === e.room_id
          && a.providerUserId === (e.booked_provider_id || e.assigned_provider_id));
        return { ...e, reservation_visit: visit && { startAt: visit.startAt, endAt: visit.endAt } };
      })];
  }
  if(sql.startsWith("UPDATE office_events SET status='BOOKED'")){const e=events.find(e=>e.id===args[2]);e.status='BOOKED';e.booked_provider_id=args[0];e.session_context_json={...e.session_context_json,officeSessionLeadEventId:args[1]};}
  if(sql.startsWith('UPDATE office_events SET start_at=')){const e=events.find(e=>e.id===args[2]);e.start_at=args[0];e.end_at=args[1];}
 if (sql.startsWith('INSERT INTO office_events')) {
   const booked = sql.includes("'BOOKED','ASSIGNED_BOOKED'");
   events.push({ id: Math.max(...events.map(row => row.id)) + 1, office_location_id: args[0], room_id: args[1],
     start_at: args[2], end_at: args[3], standing_assignment_id: args[4], assigned_provider_id: args[6],
     status: booked ? 'BOOKED' : 'RELEASED', booked_provider_id: booked ? args[10] : null,
     session_context_json: JSON.parse(args[9]) });
 }
 if(sql.startsWith('UPDATE office_events SET client_id')){const e=events.find(e=>e.id===args[7]);e.client_id=args[0];e.session_context_json=JSON.parse(args[6]);}
  if(sql.startsWith('UPDATE office_events SET session_context_json=?'))events.find(e=>e.id===args[1]).session_context_json=JSON.parse(args[0]);
  if(sql.includes("'$.reservedSessionBookingComplete'"))events.find(e=>e.id===args[0]).session_context_json.reservedSessionBookingComplete=true;
  return [{affectedRows:1}];
 });
});
afterEach(()=>vi.useRealTimers());
it('books an Inner Strength series into the provider’s ITSCO-tagged reservation, without requesting or reassigning the room',async()=>{
 const result=await bookSessionInOwnedOffice(input);
 expect(result).toMatchObject({kind:'auto_booked',officeEventId:18510,appointmentIds:[100,101]});
 expect(m.clients).toHaveBeenCalledWith(377,[{clientId:81}]);expect(m.create).toHaveBeenCalledTimes(2);
 for(const [data] of m.create.mock.calls)expect(data).toMatchObject({agencyId:377,providerUserId:501,roomId:10,source:expect.stringMatching(/^reserved_office_session:/),deferScheduleNotice:true});
 expect(events.map(e=>[e.assigned_provider_id,e.standing_assignment_id,e.booking_plan_id,e.session_context_json.agencyId])).toEqual([[501,283,350,377],[501,283,350,377]]);
 expect(m.execute.mock.calls.some(([sql])=>/UPDATE office_standing_assignments|INSERT INTO office_booking_requests|UPDATE office_booking_plans/.test(sql))).toBe(false);
});
it('keeps the already-authorized one-dollar price in the canonical in-person booking',async()=>{
 await bookSessionInOwnedOffice({...input,serviceCode:'TUTORING',billing:{amountCents:100,notes:'Approved synthetic customer price'}});
 for(const [data] of m.create.mock.calls)expect(data).toMatchObject({billing:{amountCents:100},serviceCode:'TUTORING',modality:'IN_PERSON'});
});
it('validates the entire series before changing any date if a later room belongs to someone else',async()=>{
 events[1].assigned_provider_id=999;events[1].booked_provider_id=999;
 await expect(bookSessionInOwnedOffice(input)).rejects.toMatchObject({status:409,blockedDate:'2026-12-10'});
 expect(m.create).not.toHaveBeenCalled();expect(m.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
});
it('leaves a new or another provider’s office request in the existing approval workflow',async()=>{
 events[0].assigned_provider_id=999;events[0].booked_provider_id=999;
 expect(await bookSessionInOwnedOffice(input)).toBeNull();expect(m.create).not.toHaveBeenCalled();
});
it('never overwrites a client appointment already occupying the owner’s room',async()=>{
 events[0].client_id=99;
 await expect(bookSessionInOwnedOffice(input)).rejects.toThrow('already contains a client session');expect(m.create).not.toHaveBeenCalled();
});
it('checks the provider calendar before writing any part of a series',async()=>{
 m.window.mockRejectedValueOnce(Object.assign(new Error('A real client appointment overlaps'),{status:409}));
 await expect(bookSessionInOwnedOffice(input)).rejects.toThrow('real client appointment');expect(m.create).not.toHaveBeenCalled();m.window.mockReset();
});
it('makes an identical retry idempotent without duplicating sessions or notices',async()=>{
 await bookSessionInOwnedOffice(input);await bookSessionInOwnedOffice(input);
 expect(m.create).toHaveBeenCalledTimes(2);expect(m.notice).toHaveBeenCalledTimes(2);expect(m.clinical).toHaveBeenCalledTimes(2);
});
it('resumes an interrupted series without creating the first session twice or notifying a partial series',async()=>{
 const create=m.create.getMockImplementation();let failed=false;
 m.create.mockImplementation(async data=>{if(data.officeEventId===18511&&!failed){failed=true;throw new Error('Temporary save failure');}return create(data);});
 await expect(bookSessionInOwnedOffice(input)).rejects.toMatchObject({code:'BOOKING_INCOMPLETE',createdAppointmentIds:[100]});expect(m.notice).not.toHaveBeenCalled();
 const result=await bookSessionInOwnedOffice(input);expect(result.appointmentIds).toEqual([100,101]);expect(appointments).toHaveLength(2);expect(m.notice).toHaveBeenCalledTimes(2);
});
it('keeps the reserved wall time across daylight saving changes',()=>{
 const dates=ownedOfficeSessionOccurrences({...input,startAt:'2027-03-04 22:00:00',endAt:'2027-03-04 23:00:00',timeZone:'America/Denver'});
 expect(dates.map(row=>row.startAt)).toEqual(['2027-03-04 22:00:00','2027-03-18 21:00:00']);
});
it('carries one stable next-session confirmation policy after the full recurring selection is linked',async()=>{
 await bookSessionInOwnedOffice(input);expect(m.schedule).toHaveBeenCalledTimes(2);expect(m.notice).toHaveBeenCalledTimes(2);
 for(const [,options] of m.notice.mock.calls)expect(options).toMatchObject({eventType:'created',facts:{recurringBooking:{nextAppointmentId:100,occurrenceCount:2}}});
 expect(m.notice.mock.calls[0][1].facts.recurringBooking.id).toBe(m.notice.mock.calls[1][1].facts.recurringBooking.id);
});

it('leaves an immediate office booking retry with its original handler instead of treating it as a standing reservation',async()=>{events[0].client_id=81;events[0].session_context_json={immediateBookingKey:'retained-immediate-key'};await expect(bookSessionInOwnedOffice({...input,serviceCode:'TUTORING',recurrence:'ONCE',occurrenceCount:1})).resolves.toBeNull();expect(m.create).not.toHaveBeenCalled();});

it.each([['90832', 32, '39'], ['90791', 36, '43'], ['90791', 12, '19']])(
 'keeps %s at exactly %i minutes inside a room reservation across the series', async (serviceCode, _minutes, endMinute) => {
  await bookSessionInOwnedOffice({ ...input, serviceCode, startAt: '2026-11-26 22:07:00', endAt: `2026-11-26 22:${endMinute}:00` });
  expect(m.create.mock.calls.map(([row]) => [row.startAt, row.endAt])).toEqual([
    ['2026-11-26T22:07:00Z', `2026-11-26T22:${endMinute}:00Z`], ['2026-12-10T22:07:00Z', `2026-12-10T22:${endMinute}:00Z`]
  ]);
  const parts = events.filter(row => row.start_at.startsWith('2026-11-26'))
    .map(row => [row.start_at.slice(11), row.end_at.slice(11)]).sort();
  expect(parts).toEqual([['22:00:00','22:07:00'], ['22:07:00',`22:${endMinute}:00`], [`22:${endMinute}:00`,'23:00:00']]);
  expect(events[0].session_context_json).toMatchObject({ sessionStartAt: '2026-11-26 22:07:00', sessionEndAt: `2026-11-26 22:${endMinute}:00` });
});

it('uses the room’s active reservation owner even when the standing assignment belongs to another provider', async () => {
  events[0].assigned_provider_id = 999;
  const result = await bookSessionInOwnedOffice({ ...input, recurrence: 'ONCE', occurrenceCount: 1 });
  expect(result).toMatchObject({ kind: 'auto_booked', officeEventId: 18510, appointmentIds: [100] });
  expect(events[0].assigned_provider_id).toBe(999);
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ officeEventId: 18510, providerUserId: 501 }));
});

it('keeps both room buffers assigned to the provider and tied to the exact client visit', async () => {
  const first = await bookSessionInOwnedOffice({
    ...input, recurrence: 'ONCE', occurrenceCount: 1, startAt: '2026-11-26 22:15:00', endAt: '2026-11-26 22:45:00'
  });
  expect(first.appointmentIds).toEqual([100]);
  expect(events.filter(event => event.session_context_json?.officeSessionBufferEventId === 18510)).toMatchObject([
    { start_at: '2026-11-26 22:00:00', end_at: '2026-11-26 22:15:00', assigned_provider_id: 501 },
    { start_at: '2026-11-26 22:45:00', end_at: '2026-11-26 23:00:00', assigned_provider_id: 501 }
  ]);
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ startAt: '2026-11-26T22:15:00Z', endAt: '2026-11-26T22:45:00Z' }));
});

it('protects another provider’s overlapping room reservation under the room lock', async () => {
  const execute = m.execute.getMockImplementation();
  m.execute.mockImplementation(async (sql, args) => {
    if (sql.includes('GET_LOCK')) events.push({ id: 18512, room_id: 10,
      start_at: '2026-11-26 22:44:00', end_at: '2026-11-26 23:00:00', booked_provider_id: 999, status: 'BOOKED' });
    return execute(sql, args);
  });
  await expect(bookSessionInOwnedOffice({
    ...input, recurrence: 'ONCE', occurrenceCount: 1, startAt: '2026-11-26 22:15:00', endAt: '2026-11-26 22:45:00'
  })).rejects.toMatchObject({ code: 'RESERVED_OFFICE_SESSION_CONFLICT' });
  expect(m.create).not.toHaveBeenCalled();
});

it('books later available dates when the first date of an alternating-week series is skipped',async()=>{
 const skippedDates=[{date:'2026-11-26',reasons:['planned out']}];
 const result=await bookSessionInOwnedOffice({...input,occurrenceStarts:['2026-12-10 22:00:00'],skippedDates});
 expect(result.appointmentIds).toEqual([100]);
 expect(result.skippedDates).toEqual(skippedDates);
 expect(m.create).toHaveBeenCalledTimes(1);
 expect(m.create).toHaveBeenCalledWith(expect.objectContaining({startAt:'2026-12-10T22:00:00Z',officeEventId:18511}));
 expect(events[0].client_id).toBeNull();
 expect(events[0].standing_assignment_id).toBe(283);
});

it('books adjacent H0004 sessions across the same provider’s hourly reservations and reuses the trailing buffer on retry',async()=>{
  const date='2026-11-26 ';
  events=['22','23'].map((hour,i)=>({...events[0],id:18510+i,start_at:date+hour+':00:00',end_at:i?'2026-11-27 00:00:00':date+'23:00:00',standing_assignment_id:283+i}));
  const first={...input,recurrence:'ONCE',occurrenceCount:1,serviceCode:'H0004',startAt:date+'21:30:00',endAt:date+'22:30:00'};
  events.push({...events[0],id:18512,start_at:date+'21:00:00',end_at:date+'22:00:00',standing_assignment_id:282});
  const next={...first,clientId:82,startAt:date+'22:30:00',endAt:date+'23:30:00'};
  await bookSessionInOwnedOffice(first);
  const previous=JSON.stringify(appointments[0]);
  const second=await bookSessionInOwnedOffice(next);
  await bookSessionInOwnedOffice(next);
  expect(second.appointmentIds).toEqual([101]);
  expect(appointments).toHaveLength(2);
  expect(JSON.stringify(appointments[0])).toBe(previous);
  expect(appointments[1]).toMatchObject({serviceCode:'H0004',startAt:'2026-11-26T22:30:00Z',endAt:'2026-11-26T23:30:00Z'});
  expect(events.some(e=>e.start_at===date+'23:30:00'&&e.end_at==='2026-11-27 00:00:00'&&e.assigned_provider_id===501)).toBe(true);
});

it.each([
  { note_context_id: 410 },
  { billing_context_id: 410 },
  { clinical_session_id: 410 },
  { slot_state: 'COMPANY_HOLD' },
  { has_appointment: 1 },
  { status_outcome: 'completed' },
  { client_id: 99 }
])('protects an adjacent hour containing an existing commitment %j', async protection => {
  events[1] = { ...events[0], id: 18511, start_at: '2026-11-26 23:00:00', end_at: '2026-11-27 00:00:00', ...protection };
  const booking = { ...input, recurrence: 'ONCE', occurrenceCount: 1, startAt: '2026-11-26 22:30:00', endAt: '2026-11-26 23:30:00' };
  await bookSessionInOwnedOffice(booking).catch(error => expect(error.status).toBe(409));
  expect(m.create).not.toHaveBeenCalled();
  expect(m.execute.mock.calls.some(([sql]) => sql.startsWith('UPDATE'))).toBe(false);
});

it.each(['22:59:00', '23:01:00'])('does not claim ambiguous or incomplete room coverage when the second row starts at %s', async start => {
  events[1] = { ...events[0], id: 18511, start_at: '2026-11-26 ' + start, end_at: '2026-11-27 00:00:00' };
  await expect(bookSessionInOwnedOffice({ ...input, recurrence: 'ONCE', startAt: '2026-11-26 22:30:00', endAt: '2026-11-26 23:30:00' })).resolves.toBeNull();
  expect(m.create).not.toHaveBeenCalled();
});

it.each([
  ['22:00:00', '22:15:00'],
  ['23:15:00', '23:45:00']
])('books unused minutes %s–%s from an older rounded room reservation marked occupied', async (start, end) => {
  const day = '2026-11-26';
  const appointment = {
    id: 80, officeEventId: 18510, roomId: 10, providerUserId: 501,
    startAt: day + 'T22:15:00Z', endAt: day + 'T23:15:00Z', status: 'scheduled'
  };
  appointments.push(appointment);
  events[0].end_at = day + ' 23:59:00';
  events[0].client_id = 99;
  events[0].session_context_json.roomOccupancy = 'occupied';
  const result = await bookSessionInOwnedOffice({
    ...input, recurrence: 'ONCE', occurrenceCount: 1, startAt: day + ' ' + start, endAt: day + ' ' + end
  });
  expect(result.appointmentIds).toEqual([101]);
  expect(appointments[0]).toEqual(appointment);
  expect(events[0]).toMatchObject({ client_id: 99, start_at: day + ' 22:15:00', end_at: day + ' 23:15:00' });
});

it('books into a provider’s empty assignment marked occupied while rejecting an actual room overlap', async () => {
  events[0].session_context_json.roomOccupancy = 'occupied';
  const booking = { ...input, recurrence: 'ONCE', occurrenceCount: 1 };
  appointments.push({ id: 80, roomId: 10, providerUserId: 9, startAt: '2026-11-26T22:30:00Z', endAt: '2026-11-26T23:30:00Z' });
  await expect(bookSessionInOwnedOffice(booking)).rejects.toThrow('Another appointment occupies this room');
  expect(m.create).not.toHaveBeenCalled();
  appointments.length = 0;
  await expect(bookSessionInOwnedOffice(booking)).resolves.toMatchObject({ appointmentIds: [100] });
});

it('books a weekly 4:30–5:30 visit from the provider’s remaining room time and reserves the open 5 PM hour', async () => {
  const dates = ['2026-11-26', '2026-12-03'];
  events[1].start_at = dates[1] + ' 23:00:00';
  events[1].end_at = '2026-12-04 00:00:00';
  events[0].start_at = dates[0] + ' 23:00:00';
  events[0].end_at = '2026-11-27 00:00:00';
  events[0].client_id = 99;
  // Legacy row encloses a different appointment ending at 4:30.
  appointments.push({ id: 80, officeEventId: 18510, roomId: 10, providerUserId: 501,
    startAt: dates[0]+'T23:00:00Z', endAt: dates[0]+'T23:30:00Z', status: 'scheduled' });
  const request = { ...input, recurrence: 'WEEKLY', allowRoomExtension: true,
    startAt: dates[0]+' 23:30:00', endAt: '2026-11-27 00:30:00' };
  await expect(reviewOwnedOfficeRoom(request, {startAt: request.startAt, endAt: request.endAt})).resolves.toBeNull();
  expect(events).toHaveLength(2);
  const result = await bookSessionInOwnedOffice(request);
  expect(result.appointmentIds).toEqual([101, 102]);
  expect(m.create.mock.calls.map(([row]) => [row.startAt, row.endAt])).toEqual([
    ['2026-11-26T23:30:00Z','2026-11-27T00:30:00Z'],
    ['2026-12-03T23:30:00Z','2026-12-04T00:30:00Z']
  ]);
  for (const day of ['2026-11-27', '2026-12-04']) {
    expect(events).toContainEqual(expect.objectContaining({
      start_at: day+' 00:30:00', end_at: day+' 01:00:00', booked_provider_id: 501
    }));
  }
  await expect(bookSessionInOwnedOffice(request)).resolves.toMatchObject({ appointmentIds: [101, 102] });
  expect(m.create).toHaveBeenCalledTimes(2);
});

it('reviews each date and never reserves the first extension when a later room hour is blocked', async () => {
  const request = { ...input, recurrence: 'BIWEEKLY', allowRoomExtension: true,
    startAt: '2026-11-26 22:30:00', endAt: '2026-11-26 23:30:00' };
  m.canExtend.mockImplementation(async (_db, { extension }) => extension.startAt.startsWith('2026-11-26'));
  await expect(reviewOwnedOfficeRoom(request, {startAt:'2026-12-10 22:30:00',endAt:'2026-12-10 23:30:00'}))
    .resolves.toMatchObject({ allowOverlap: false, reason: expect.stringContaining('cannot cover this session') });
  await expect(bookSessionInOwnedOffice(request)).rejects.toMatchObject({ status: 409, blockedDate: '2026-12-10' });
  expect(m.create).not.toHaveBeenCalled();
  expect(m.execute.mock.calls.some(([sql]) => sql.startsWith('INSERT INTO office_events'))).toBe(false);
});

it('leaves a room-only opening outside the held time in the ordinary request workflow', async () => {
  const request = { ...input, recurrence: 'ONCE', occurrenceCount: 1, allowRoomExtension: true,
    startAt: '2026-11-26 23:00:00', endAt: '2026-11-27 00:00:00' };
  await expect(bookSessionInOwnedOffice(request)).resolves.toBeNull();
  expect(m.canExtend).not.toHaveBeenCalled();
  expect(m.create).not.toHaveBeenCalled();
});

it('does not duplicate the first visit if its time was changed after a partial series save', async () => {
  m.clinical.mockRejectedValueOnce(Object.assign(new Error('Link interrupted'), { status: 409 }));
  await expect(bookSessionInOwnedOffice(input)).rejects.toMatchObject({ createdAppointmentIds: [100] });
  appointments[0].startAt = '2026-11-26T22:15:00Z';
  appointments[0].endAt = '2026-11-26T23:15:00Z';
  await expect(bookSessionInOwnedOffice(input)).rejects.toThrow('A saved session was moved or changed');
  expect(m.create).toHaveBeenCalledTimes(1);
  expect(m.notice).not.toHaveBeenCalled();
});
