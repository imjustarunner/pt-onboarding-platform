import { officeAutomaticApprovalActor } from '../officeAutomaticApprovalIdentity.js';
import { beforeEach, describe, it, expect, vi } from 'vitest';
vi.mock('../officeRequestEmails.service.js', () => ({ queueOfficeRequestReview: vi.fn(), queueOfficeDecisionEmail: vi.fn() }));
const m = vi.hoisted(() => ({
  execute: vi.fn(),
  getConnection: vi.fn(),
  agencies: vi.fn(),
  booking: vi.fn(),
  legacy: vi.fn(),
  validate: vi.fn(),
  notify: vi.fn()
}));
vi.mock('../../config/database.js', () => ({
  default: { execute: m.execute, getConnection: m.getConnection }
}));
vi.mock('../../models/User.model.js', () => ({
  default: {
    getAgencies: m.agencies,
    findById: vi.fn(async () => ({ first_name: 'Provider', last_name: 'Name' }))
  }
}));
vi.mock('../../models/OfficeBookingRequest.model.js', () => ({
  default: { listPendingForAgencies: m.booking }
}));
vi.mock('../../models/OfficeRoomRequest.model.js', () => ({
  default: { listPendingForAgencies: m.legacy }
}));
vi.mock('../../models/Notification.model.js', () => ({
  default: { create: m.notify }
}));
vi.mock('../../models/OfficeLocationAgency.model.js', () => ({
  default: { listAgenciesForOffice: vi.fn(async () => [{ id: 2 }]) }
}));
vi.mock('../officeSlotSeries.service.js', () => ({
  validateOfficeSlotSeries: m.validate,
  loadOfficeSlotInventory: vi.fn(async () => ({
    events: [],
    assignments: [],
    plans: [],
    legacy: []
  }))
}));
import {
  approvalAssignmentConflict,
  approvalWindow,
  officeApprovalExpired,
  officeApprovalTiming,
  listOfficeApprovals,
  findOfficeApproval,
  officeApprovalContext,
  withOfficeDecisionLock,
  notifyOfficeRequestPending
} from '../officeApprovalWorkflow.service.js';
const actor = { id: 465, role: 'clinical_practice_assistant' };
const booking = {
  id: 37,
  requested_provider_id: 525,
  office_location_id: 1,
  office_timezone: 'America/Denver',
  start_at: '2026-10-30 23:00:00',
  end_at: '2026-10-31 00:00:00',
  room_id: 5,
  recurrence: 'WEEKLY',
  request_type: 'PROVIDER_REQUEST',
  status: 'PENDING'
};
beforeEach(() => {
  vi.clearAllMocks();
  m.agencies.mockResolvedValue([{ id: 2 }]);
  m.booking.mockResolvedValue([booking]);
  m.legacy.mockResolvedValue([]);
  m.validate.mockResolvedValue({ ok: true });
  m.execute.mockImplementation(async (sql) => {
    if (sql.includes('FROM provider_office_availability_requests'))
      return [
        [
          {
            id: 878,
            agency_id: 2,
            provider_id: 525,
            status: 'PENDING',
            requested_frequency: 'BIWEEKLY',
            requested_occurrence_count: 6,
            requested_start_date: '2026-10-30'
          }
        ]
      ];
    if (sql.includes('FROM provider_office_availability_request_slots'))
      return [
        [{ request_id: 878, startHour: 17, endHour: 19, roomId: 5, weekday: 5 }]
      ];
    if (sql.includes('FROM office_rooms rm'))
      return [
        [
          {
            roomId: 5,
            officeId: 1,
            officeName: 'Windchime',
            timezone: 'America/Denver',
            label: 'Counseling'
          }
        ]
      ];
    return [[]];
  });
});

describe('office queue dates on December 5', () => {
  const now = new Date('2026-12-05T19:00:00Z');
  it('separates ended February dates from ongoing weekly requests without changing either record', async () => {
    m.booking.mockResolvedValue([
      { ...booking, id: 1, recurrence: 'ONCE', start_at: '2026-02-19 23:00:00', end_at: '2026-02-20 00:00:00' },
      { ...booking, id: 4, recurrence: 'WEEKLY', start_at: '2026-02-19 23:00:00', end_at: '2026-02-20 00:00:00' },
      { ...booking, id: 30, client_id: 9, recurrence: 'WEEKLY', booked_occurrence_count: 7, start_at: '2026-10-06 14:00:00', end_at: '2026-10-06 15:00:00' },
      { ...booking, id: 80, client_id: 9, recurrence: 'WEEKLY', booked_occurrence_count: 53, start_at: '2026-12-04 23:00:00', end_at: '2026-12-05 00:00:00' }
    ]);
    const rows = await listOfficeApprovals(actor, { now });
    expect(rows.find(r => r.id === 1 && r.source === 'booking')).toMatchObject({ pastRequestedTime: true, nextRequestedDate: null });
    expect(rows.find(r => r.id === 4 && r.source === 'booking')).toMatchObject({ pastRequestedTime: false, startDate: '2026-02-19', nextRequestedDate: '2026-12-10' });
    expect(rows.find(r => r.id === 30 && r.source === 'booking')).toMatchObject({ pastRequestedTime: true, nextRequestedDate: null, occurrenceCount: 7 });
    expect(rows.find(r => r.id === 80 && r.source === 'booking')).toMatchObject({ pastRequestedTime: false, startDate: '2026-12-04', nextRequestedDate: '2026-12-11', occurrenceCount: 53 });
    expect(m.execute.mock.calls.some(([sql]) => /^\s*(UPDATE|DELETE|INSERT)/i.test(sql))).toBe(false);
  });
  it('keeps legacy recurring room requests current instead of expiring their first date', async () => {
    m.legacy.mockResolvedValue([{ ...booking, id: 9, recurrence: undefined, request_type: 'RECURRING', start_at: '2026-02-19 23:00:00', end_at: '2026-02-20 00:00:00', user_id: 525, location_id: 1 }]);
    expect((await listOfficeApprovals(actor, { now })).find(r => r.source === 'legacy')).toMatchObject({ recurrence: 'WEEKLY', pastRequestedTime: false, nextRequestedDate: '2026-12-10' });
  });
  it('uses the original biweekly cadence, office timezone and end time for the next date', () => {
    const r = { roomRequest: true, startDate: '2026-11-23', recurrence: 'BIWEEKLY', occurrenceCount: 27, timezone: 'America/Denver', slots: [{ startHour: 17, endHour: 19 }] };
    expect(officeApprovalTiming(r, now)).toEqual({ pastRequestedTime: false, nextRequestedDate: '2026-12-07' });
    expect(officeApprovalTiming({ ...r, recurrence: 'ONCE', startDate: '2026-12-04', slots: [{ startHour: 23, endHour: 24 }] }, new Date('2026-12-05T06:59:59Z'))).toEqual({ pastRequestedTime: false, nextRequestedDate: '2026-12-04' });
  });
});
it('combines the actual intake, calendar and legacy formats without colliding IDs', async () => {
  m.legacy.mockResolvedValue([
    { ...booking, id: 878, user_id: 567, location_id: 1 }
  ]);
  const rows = await listOfficeApprovals(actor);
  expect(rows.map((r) => r.key).sort()).toEqual([
    'booking:37',
    'intake:878',
    'legacy:878'
  ]);
  expect(rows.find((r) => r.key === 'booking:37').slots).toEqual([
    { startHour: 17, endHour: 18, roomId: 5 }
  ]);
  expect(m.booking).toHaveBeenCalledWith([2]);
});
it('denies unprivileged users and requests outside the approved agency scope', async () => {
  await expect(
    listOfficeApprovals({ id: 1, role: 'provider' })
  ).rejects.toMatchObject({ status: 403 });
  await expect(findOfficeApproval(actor, 'booking:900')).rejects.toMatchObject({
    status: 404
  });
  await expect(
    findOfficeApproval(actor, 'booking:1 OR 1=1')
  ).rejects.toMatchObject({ status: 400 });
});
it('keeps the biweekly anchor and remaining count across Denver daylight saving', () => {
  const request = {
    startDate: '2026-10-16',
    recurrence: 'BIWEEKLY',
    occurrenceCount: 6,
    slots: [{ startHour: 17, endHour: 19 }]
  };
  const result = approvalWindow(
    request,
    'America/Denver',
    new Date('2026-10-20T12:00:00Z')
  );
  expect(result.startDate).toBe('2026-10-30');
  expect(result.occurrenceCount).toBe(5);
  expect(result.checkedDates).toContain('2026-11-13');
});
it('does not turn an expired one-time request into a new booking or round partial hours', () => {
  const request = {
    startDate: '2026-10-16',
    recurrence: 'ONCE',
    occurrenceCount: 1,
    slots: [{ startHour: 17, endHour: 19 }]
  };
  expect(() =>
    approvalWindow(request, 'America/Denver', new Date('2026-10-20T12:00:00Z'))
  ).toThrow('ended');
  expect(() =>
    approvalWindow(
      { ...request, slots: [{ startHour: 17.5, endHour: 19 }] },
      'America/Denver'
    )
  ).toThrow('whole hours');
});
it('checks recurring windows and returns a specific blocked-date explanation', async () => {
  m.validate.mockResolvedValue({
    ok: false,
    error: {
      message: 'Room is booked on November 13',
      blockedDate: '2026-11-13'
    }
  });
  const result = await officeApprovalContext(actor, 'intake:878', {
    now: new Date('2026-10-20T12:00:00Z')
  });
  expect(result.rooms[0]).toMatchObject({
    available: false,
    reason: 'Room is booked on November 13',
    blockedDate: '2026-11-13'
  });
  expect(m.validate).toHaveBeenCalledWith(
    expect.objectContaining({
      providerId: 525,
      roomId: 5,
      recurrence: 'BIWEEKLY',
      occurrenceCount: 6,
      startHour: 17,
      endHour: 19,
      officeTimeZone: 'America/Denver'
    })
  );
});
it('fails closed when availability cannot be checked', async () => {
  m.validate.mockRejectedValue(new Error('database unavailable'));
  await expect(officeApprovalContext(actor, 'intake:878')).rejects.toThrow(
    'database unavailable'
  );
});
it('releases the shared decision lock after a failed write, and never proceeds without it', async () => {
  const execute = vi.fn(async (sql) =>
      sql.includes('GET_LOCK') ? [[{ acquired: 1 }]] : [[]]
    ),
    release = vi.fn();
  m.getConnection.mockResolvedValue({ execute, release });
  await expect(
    withOfficeDecisionLock(async () => {
      throw new Error('failed');
    })
  ).rejects.toThrow('failed');
  expect(execute.mock.calls.some(([sql]) => sql.includes('RELEASE_LOCK'))).toBe(
    true
  );
  expect(release).toHaveBeenCalled();
  execute.mockResolvedValue([[{ acquired: 0 }]]);
  const work = vi.fn();
  await expect(withOfficeDecisionLock(work)).rejects.toMatchObject({
    status: 409
  });
  expect(work).not.toHaveBeenCalled();
});
it('uses the same pending alert for every source with a distinct entity key and avoids repeat alerts', async () => {
  await notifyOfficeRequestPending({
    source: 'booking',
    id: 37,
    providerId: 525,
    officeId: 1
  });
  expect(m.notify).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'office_availability_request_pending',
      relatedEntityType: 'office_booking_request',
      relatedEntityId: 37,
      agencyId: 2
    })
  );
  m.execute.mockResolvedValue([[{ id: 22 }]]);
  await notifyOfficeRequestPending({
    source: 'booking',
    id: 37,
    providerId: 525,
    officeId: 1
  });
  expect(m.notify).toHaveBeenCalledTimes(1);
});

it('matches standing ownership rules without changing existing series', () => {
  const window = {
    weekday: 5,
    startHour: 17,
    endHour: 19,
    timezone: 'America/Denver'
  };
  const now = new Date('2026-10-20T12:00:00Z');
  const room = { roomId: 5 };
  const owners = [17, 18].map((hour) => ({
    room_id: 5,
    provider_id: 10,
    weekday: 5,
    hour,
    first_name: 'Other'
  }));
  const request = { source: 'booking', providerId: 525, recurrence: 'WEEKLY' };
  expect(
    approvalAssignmentConflict(
      request,
      room,
      window,
      { assignments: owners },
      now
    )
  ).toContain('standing assignment for Other');
  expect(
    approvalAssignmentConflict(
      { ...request, source: 'intake', recurrence: 'ONCE' },
      room,
      window,
      { assignments: owners },
      now
    )
  ).toBeNull();
  expect(
    approvalAssignmentConflict(
      { ...request, source: 'intake', recurrence: 'ONCE' },
      room,
      window,
      { assignments: owners.slice(0, 1) },
      now
    )
  ).toContain('standing assignment');
  expect(
    approvalAssignmentConflict(
      { ...request, providerId: 10 },
      room,
      window,
      { assignments: owners },
      now
    )
  ).toContain('already has a standing assignment');
  expect(
    approvalAssignmentConflict(
      request,
      room,
      window,
      {
        assignments: owners.map((row) => ({
          ...row,
          availability_mode: 'TEMPORARY',
          temporary_until_date: '2026-10-19'
        }))
      },
      now
    )
  ).toBeNull();
});
it('warns when two pending request sources overlap for the same provider', async () => {
  const result = await officeApprovalContext(actor, 'intake:878', {
    now: new Date('2026-10-20T12:00:00Z')
  });
  expect(result.warnings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'pending_request',
        requestKey: 'booking:37'
      })
    ])
  );
});

describe('current office approval work',()=>{
 const now=new Date('2026-11-13T17:00:00Z');
 it('keeps unresolved past requests visible and marks the historical window without changing records',async()=>{
  m.booking.mockResolvedValue([{...booking,id:900,recurrence:'ONCE',start_at:'2026-11-11 20:00:00',end_at:'2026-11-11 21:00:00'},{...booking,id:901,recurrence:'ONCE',start_at:'2026-11-26 20:00:00',end_at:'2026-11-26 21:00:00'}]);
  const rows=await listOfficeApprovals(actor,{now});
  expect(rows.find(row=>row.key==='booking:900')).toMatchObject({pastRequestedTime:true,startDate:'2026-11-11'});expect(rows.some(row=>row.key==='booking:901')).toBe(true);
  expect(m.execute.mock.calls.some(([sql])=>/^UPDATE|^DELETE/i.test(sql))).toBe(false);
 });
 it('keeps recurring requests with remaining dates and filters exhausted finite series',()=>{
  const base={roomRequest:true,startDate:'2026-10-01',timezone:'America/Denver',slots:[{startHour:15,endHour:16}]};
  expect(officeApprovalExpired({...base,recurrence:'BIWEEKLY',occurrenceCount:2},now)).toBe(true);
  expect(officeApprovalExpired({...base,recurrence:'BIWEEKLY',occurrenceCount:6},now)).toBe(false);
  expect(officeApprovalExpired({...base,recurrence:'WEEKLY',occurrenceCount:null},now)).toBe(false);
  expect(officeApprovalExpired({...base,recurrence:'ONCE',roomRequest:false},now)).toBe(false);
 });
 it('uses the building timezone and the actual end of an overnight room window',()=>{
  const request={roomRequest:true,startDate:'2026-11-12',recurrence:'ONCE',timezone:'America/Denver',slots:[{startHour:23,endHour:24}]};
  expect(officeApprovalExpired(request,new Date('2026-11-13T06:59:59Z'))).toBe(false);
  expect(officeApprovalExpired(request,new Date('2026-11-13T07:00:00Z'))).toBe(true);
 });
 it('recognizes a linked client appointment even when client_id is empty and preserves its agency',async()=>{
  m.booking.mockResolvedValue([{...booking,client_id:null,room_number:10,booked_occurrence_count:6,session_context_json:JSON.stringify({appointmentId:264,agencyId:3})}]);
  const row=(await listOfficeApprovals(actor,{now})).find(row=>row.source==='booking');
  expect(row).toMatchObject({clientLinked:true,agencyId:3,roomLabel:'Office #10',occurrenceCount:6,sessionLabel:'Client session · room approval pending'});
 });
 it('places the requested room first and excludes alternatives when the provider did not allow them',async()=>{
  const execute=m.execute.getMockImplementation();
  m.execute.mockImplementation(async(sql,args)=>sql.includes('FROM office_rooms rm')?[[{roomId:1,officeId:1,officeName:'Windchime',room_number:1},{roomId:5,officeId:1,officeName:'Windchime',room_number:10}]]:execute(sql,args));
  const review=await officeApprovalContext(actor,'intake:878',{now});
  expect(review.rooms[0]).toMatchObject({roomId:5,requested:true,roomLabel:'Office #10'});
  const strict=await officeApprovalContext(actor,'booking:37',{now});
  expect(strict.rooms.map(room=>room.roomId)).toEqual([5]);
 });
});

it('reviews a retrospective tutoring request on its original day without turning it into a recurring reservation',()=>{const result=approvalWindow({source:'booking',serviceCode:'TUTORING',slots:[{startHour:10,endHour:11}],startDate:'2026-11-16',recurrence:'ONCE',occurrenceCount:1},'America/Denver',new Date('2026-11-17T17:00:00Z'));expect(result).toMatchObject({startDate:'2026-11-16',checkedDates:['2026-11-16'],recurrence:'ONCE',occurrenceCount:1});});

it('opens only the explicitly released date to another provider with their own request', () => {
  const request = { source: 'booking', providerId: 51, recurrence: 'ONCE' };
  const room = { roomId: 22 };
  const window = { weekday: 3, startHour: 11, endHour: 12, startDate: '2026-11-04', timezone: 'America/Denver' };
  const owner = { id: 18, provider_id: 52, room_id: 22, weekday: 3, hour: 11, availability_mode: 'AVAILABLE' };
  const released = {
    room_id: 22, standing_assignment_id: 18, start_at: '2026-11-04 18:00:00', end_at: '2026-11-04 19:00:00',
    status: 'RELEASED', slot_state: 'ASSIGNED_AVAILABLE', session_context_json: { officeCancellationDisposition: 'release' }
  };
  const inventory = { assignments: [owner], events: [released] };
  const now = new Date('2026-11-04T15:00:00Z');
  expect(approvalAssignmentConflict(request, room, window, inventory, now)).toBeNull();
  expect(approvalAssignmentConflict(request, room, { ...window, startDate: '2026-11-11' }, inventory, now)).toContain('standing assignment');
  expect(approvalAssignmentConflict({ ...request, recurrence: 'WEEKLY' }, room, window, inventory, now)).toContain('standing assignment');
  expect(approvalAssignmentConflict(request, room, window, { ...inventory, events: [{ ...released, booked_provider_id: 53 }] }, now)).toContain('standing assignment');
});

it('limits automatic review to one request and provider, even in a shared office', async () => {
  m.booking.mockResolvedValue([booking, { ...booking, id: 38 }]);
  const automatic = officeAutomaticApprovalActor({ agencyIds: [2], requestKey: 'booking:37', providerId: 525, preservePast: true });
  const rows = await listOfficeApprovals(automatic);
  expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ key: 'booking:37', preservePast: true });
  expect(m.agencies).not.toHaveBeenCalled();
  await expect(listOfficeApprovals({ ...automatic })).rejects.toMatchObject({ status: 403 });
});
it('retains historical dates only for the explicit system reconciliation', () => {
  const request = { startDate: '2026-10-16', recurrence: 'ONCE', occurrenceCount: 1, slots: [{ startHour: 17, endHour: 19 }], preservePast: true };
  expect(approvalWindow(request, 'America/Denver', new Date('2026-12-01T12:00:00Z'))).toMatchObject({ startDate: '2026-10-16', checkedDates: ['2026-10-16'] });
});
