import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../appointmentStaffTools.service.js',()=>({default:{authorizeEdit:vi.fn()}}));
vi.mock('../clientSchedulingGuard.service.js',()=>({withClientSchedulingLock: (_ids, work) => work()}));
vi.mock('../appointment.service.js',()=>({updateAppointment:vi.fn()}));
import { createAppointmentOfficeReservations } from '../appointmentOfficeReservation.service.js';
let access,update,db,conn,service,options,peers,materialize,readRecord,officeLinks,moveRooms;
const appointment={id:12,agencyId:2,providerUserId:7,status:'scheduled',providerScheduleEventId:80,startAt:'2026-11-15 18:00:00',endAt:'2026-11-15 19:00:00',clinicalSessionId:110};
beforeEach(()=>{
  options=[{id:40,room_id:10,office_location_id:8,room_number:10,office_name:'Main office'}];peers=[{id:12},{id:13}];
  access=vi.fn(async(user,id)=>({...appointment,id}));update=vi.fn(async()=>({id:12}));
  db={execute:vi.fn(async sql=>sql.includes('SELECT recurrence_series_id')?[[{recurrence_series_id:'monthly-sundays'}]]:sql.includes('SELECT a.id FROM appointments')?[peers]:[options])};
  conn={execute:vi.fn(async()=>[[{id:40}]]),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};db.getConnection=vi.fn(async()=>conn);
  materialize=vi.fn(async()=>{});
  readRecord = vi.fn(async () => ({ data: appointment, fingerprint: 'reviewed' }));
  officeLinks={available:vi.fn(async()=>options.map(row=>({id:row.id,roomId:row.room_id,officeLocationId:row.office_location_id,label:row.office_name}))),assign:vi.fn(async()=>({linked:true,roomId:10}))};
  moveRooms = vi.fn();
  service=createAppointmentOfficeReservations({db,access,update,materialize,readRecord,officeLinks,moveRooms,serviceLocations:{listByAgency:async()=>[{id:51,place_of_service:'11',physical_office_location_id:8}]},appointments:{listParticipants:async()=>[{clientId:31}]}});
});
it('adds the reserved room to the existing session without replacing its clinical record or recurrence',async()=>{
  expect(await service.link({id:7},12,{officeEventId:40})).toMatchObject({linkedAppointmentIds:[12],roomId:10});
  expect(officeLinks.assign).toHaveBeenCalledExactlyOnceWith(12,7,{agencyId:2,providerId:7,roomId:10,officeLocationId:8});
  expect(update).not.toHaveBeenCalled();
});
it('links the saved monthly occurrences without generating new appointments',async()=>{
  expect((await service.link({id:7},12,{officeEventId:40,scope:'series'})).linkedAppointmentIds).toEqual([12,13]);
  expect(officeLinks.assign.mock.calls.map(call=>call[0])).toEqual([12,13]);
  expect(db.execute.mock.calls.find(([sql])=>sql.includes('SELECT a.id FROM appointments'))[1]).toEqual(['monthly-sundays',2,7,appointment.startAt]);
});
it('rejects a reservation that is unavailable or belongs to another provider',async()=>{
  options=[];await expect(service.link({id:7},12,{officeEventId:40})).rejects.toMatchObject({status:409});expect(update).not.toHaveBeenCalled();
});
it('prechecks every date before linking any of the series',async()=>{
  officeLinks.available.mockImplementation(async id=>id===13?[]:[{id:40,roomId:10,officeLocationId:8}]);
  await expect(service.link({id:7},12,{officeEventId:40,scope:'series'})).rejects.toThrow('every saved occurrence');expect(officeLinks.assign).not.toHaveBeenCalled();
});
it('preserves saved changes and reports their IDs if later validation stops a series update',async()=>{
  officeLinks.assign.mockResolvedValueOnce({linked:true}).mockRejectedValueOnce(Object.assign(new Error('Signed note requires review'),{status:409}));
  await expect(service.link({id:7},12,{officeEventId:40,scope:'series'})).rejects.toMatchObject({linkedAppointmentIds:[12]});
});
it('does not offer sessions to a viewer who cannot edit them',async()=>{
  access.mockRejectedValue(Object.assign(new Error('Access denied'),{status:403}));
  await expect(service.get({id:99},12)).rejects.toMatchObject({status:403});expect(db.execute).not.toHaveBeenCalled();
});

it('rejects a released or reassigned office when the locked ownership check changes',async()=>{
 officeLinks.assign.mockResolvedValue({linked:false,reason:'reservation_changed'});await expect(service.link({id:7},12,{officeEventId:40})).rejects.toThrow('reservation changed');expect(update).not.toHaveBeenCalled();expect(officeLinks.assign).toHaveBeenCalled();
});

it('checks approved standing reservations for each future occurrence through the shared coverage resolver',async()=>{
 expect((await service.link({id:7},12,{matchReservedOffice:true,scope:'series'})).linkedAppointmentIds).toEqual([12,13]);
 expect(officeLinks.available.mock.calls).toEqual([[12,{actorUserId:7,generate:true}],[13,{actorUserId:7,generate:true}]]);
});

it('reports ambiguity instead of picking another reserved room',async()=>{
 options.push({id:41,room_id:11,office_location_id:8});
 await expect(service.link({id:7},12,{matchReservedOffice:true})).rejects.toThrow('More than one reserved room');
 expect(officeLinks.assign).not.toHaveBeenCalled();
});

const movePlan = { startAt: '2026-11-21 18:00:00', endAt: '2026-11-21 19:00:00', timeZone: 'America/Denver', hasSeries: true };
const destination = { id: 10, buildingId: 8 };
it('moves the same school appointment to its reserved office, keeping exact local time and detaching a single occurrence', async () => {
  conn.execute.mockResolvedValueOnce([[{ acquired: 1 }]]);
  moveRooms.mockResolvedValue([destination]);
  await expect(service.moveToReservedRoom({ id: 17 }, appointment, movePlan, destination)).resolves.toMatchObject({ appointment: { id: 12 } });
  expect(moveRooms).toHaveBeenCalledWith(appointment, { startAt: movePlan.startAt, endAt: movePlan.endAt, officeId: 8, roomId: 10, executor: conn });
  expect(update).toHaveBeenCalledExactlyOnceWith(12, {
    startAt: '2026-11-21T18:00:00.000Z', endAt: '2026-11-21T19:00:00.000Z',
    timeZone: 'America/Denver', officeLocationId: 8, roomId: 10, serviceLocationId: 51
  }, { actorUserId: 17, expectedScheduleFingerprint: 'reviewed', detachCalendarOccurrence: true });
});

it('leaves the appointment in place if the destination reservation no longer covers it', async () => {
  conn.execute.mockResolvedValueOnce([[{ acquired: 1 }]]);
  moveRooms.mockResolvedValue([]);
  await expect(service.moveToReservedRoom({ id: 7 }, appointment, movePlan, destination)).rejects.toMatchObject({ status: 409 });
  expect(update).not.toHaveBeenCalled();
  expect(conn.execute).toHaveBeenLastCalledWith('SELECT RELEASE_LOCK(?)', [expect.any(String)]);
});

it.each([true, false])('commits the additional hour with the existing appointment, or rolls it back on save failure (%s)', async success => {
  const extensionWindow = { startAt: '2026-11-21T19:00:00.000Z', endAt: '2026-11-21T20:00:00.000Z' };
  const extended = { ...destination, extensionWindow };
  const write = vi.fn().mockImplementation(async () => {
    if (!success) throw new Error('Appointment changed');
    return { id: 12 };
  });
  update.mockImplementation(async (_id, _patch, { commitOfficeMove }) => {
    await commitOfficeMove(write);
    return { id: 12 };
  });
  conn.execute.mockResolvedValueOnce([[{ acquired: 1 }]]);
  moveRooms.mockResolvedValue([extended]);
  const result = service.moveToReservedRoom({ id: 17 }, appointment, movePlan, extended);
  if (success) {
    await expect(result).resolves.toMatchObject({ appointment: { id: 12 } });
    expect(conn.commit).toHaveBeenCalledOnce();
    expect(conn.rollback).not.toHaveBeenCalled();
  } else {
    await expect(result).rejects.toThrow('Appointment changed');
    expect(conn.rollback).toHaveBeenCalledOnce();
    expect(conn.commit).not.toHaveBeenCalled();
  }
  expect(conn.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO office_events'),
    [8, 10, '2026-11-21 19:00:00', '2026-11-21 20:00:00', 7, 7, 17, 2]);
  expect(write).toHaveBeenCalledWith(conn);
});
