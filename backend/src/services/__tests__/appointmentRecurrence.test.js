import {expect,it,vi} from 'vitest';
const db=vi.hoisted(()=>({execute:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:db}));
import {appointmentRecurrence,getAppointmentRecurrence,recordAppointmentCadence} from '../appointmentRecurrence.service.js';
import {cancellationSeries} from '../../utils/guardianCancellationScope.js';
it('retains a client series when added dates use a separate reserved office occurrence',()=>{
 expect(appointmentRecurrence({session_context_json:{appointmentClientSeriesKey:'original-client-series',reservedSessionBookingFrequency:'BIWEEKLY'}})).toEqual({recurrenceSeriesId:'original-client-series',recurrenceFrequency:'BIWEEKLY'});
 expect(cancellationSeries({recurrenceSeriesId:'office-session:original'})).toEqual(cancellationSeries({source:'reserved_office_session:original'}));
 expect(cancellationSeries({recurrenceSeriesId:'office-plan:7'})).toEqual(cancellationSeries({officeBookingPlanId:7}));
 expect(appointmentRecurrence({session_context_json:{appointmentClientSeriesKey:'original',appointmentMoveDetached:true,reservedSessionBookingFrequency:'BIWEEKLY'}})).toEqual({recurrenceSeriesId:null,recurrenceFrequency:'ONCE'});
});
it('uses a session cadence independently of weekly standing office reservations',()=>{
  expect(appointmentRecurrence({session_context_json:JSON.stringify({reservedSessionBookingKey:'key',reservedSessionBookingFrequency:'MONTHLY'}),booked_frequency:'WEEKLY'})).toEqual({recurrenceSeriesId:'office-session:key',recurrenceFrequency:'MONTHLY'});
  expect(appointmentRecurrence({session_context_json:{reservedSessionBookingKey:'key',reservedSessionBookingFrequency:'ONCE'},booked_frequency:'WEEKLY'})).toEqual({recurrenceSeriesId:null,recurrenceFrequency:'ONCE'});
  expect(appointmentRecurrence({booked_frequency:'WEEKLY'}).recurrenceFrequency).toBe('ONCE');
});
it('preserves provider schedule cadence and does not invent a frequency for legacy series',()=>{
  expect(appointmentRecurrence({recurrence_series_id:'series',recurrence_frequency:'BIWEEKLY'})).toEqual({recurrenceSeriesId:'series',recurrenceFrequency:'BIWEEKLY'});
  expect(appointmentRecurrence({recurrence_series_id:'series'}).recurrenceFrequency).toBe(null);
  expect(appointmentRecurrence({session_context_json:'invalid json'}).recurrenceFrequency).toBe('ONCE');
});
it('shows a detached, individually moved occurrence as one-time',()=>{
  expect(appointmentRecurrence({session_context_json:{appointmentMoveDetached:true,reservedSessionBookingFrequency:'WEEKLY',reservedSessionBookingKey:'old'}})).toEqual({recurrenceSeriesId:null,recurrenceFrequency:'ONCE'});
});
it('reads recurrence through the scoped canonical appointment, not an arbitrary room ID',async()=>{
  db.execute.mockResolvedValue([[{recurrence_series_id:'s',recurrence_frequency:'WEEKLY'}]]);
  expect(await getAppointmentRecurrence({id:70,agencyId:2,providerScheduleEventId:90})).toEqual({recurrenceSeriesId:'s',recurrenceFrequency:'WEEKLY'});
  expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('WHERE a.id=? AND a.agency_id=?'),[70,2]);
});

it('uses a saved client-specific legacy office plan or scoped sibling, never a different client or agency plan', () => {
  const plan = { booking_plan_id: 4, booking_plan_frequency: 'BIWEEKLY', booking_plan_context: { clientId: 17, agencyId: 5 }, agency_id: 5 };
  expect(appointmentRecurrence({ ...plan, client_id: 17 })).toEqual({ recurrenceSeriesId: 'office-plan:4', recurrenceFrequency: 'BIWEEKLY' });
  expect(appointmentRecurrence({ ...plan, client_id: 12 }).recurrenceFrequency).toBe('ONCE');
  expect(appointmentRecurrence({ ...plan, client_id: 17, agency_id: 6 }).recurrenceFrequency).toBe('ONCE');
  expect(appointmentRecurrence({ recurrence_series_id: 's', series_frequency: 'WEEKLY' }).recurrenceFrequency).toBe('WEEKLY');
});

it('restores a missing office cadence while preserving detached occurrences', async () => {
 const db={execute:vi.fn(),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};
 const anchor={id:14,client_id:3,agency_id:6,session_context_json:{reservedSessionBookingKey:'synthetic-series'}};
 db.execute.mockResolvedValueOnce([[anchor]]).mockResolvedValueOnce([[anchor,{...anchor,id:15},{...anchor,id:16,session_context_json:{...anchor.session_context_json,appointmentMoveDetached:true}}]]).mockResolvedValue([{}]);
 const receipt=await recordAppointmentCadence({id:7,officeEventId:14,agencyId:6,providerUserId:4},'BIWEEKLY',8,{getConnection:async()=>db});
 expect(receipt.recurrenceFrequency).toBe('BIWEEKLY');
 expect(db.execute.mock.calls[2][1]).toEqual(['BIWEEKLY',14,15]);
 expect(db.commit).toHaveBeenCalledOnce();
});
it('records only missing cadence inside the scoped client series and rejects conflicting saved cadence', async () => {
  const connection = { execute: vi.fn(), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  const adapter = { getConnection: async () => connection };
  const appointment = { id: 15, agencyId: 6, providerUserId: 5, providerScheduleEventId: 20 };
  connection.execute.mockResolvedValueOnce([[{ id: 20, client_id: 11, recurrence_series_id: 'series' }]])
    .mockResolvedValueOnce([[{ id: 20 }, { id: 22, recurrence_frequency: 'WEEKLY' }]])
    .mockResolvedValueOnce([{ affectedRows: 1 }]);
  await expect(recordAppointmentCadence(appointment, 'WEEKLY', 9, adapter)).resolves.toEqual({
    recurrenceSeriesId: 'series', recurrenceFrequency: 'WEEKLY'
  });
  expect(connection.execute.mock.calls[2][1]).toEqual(['WEEKLY', 9, 6, 5, 11, 'series']);
  expect(connection.execute.mock.calls[2][0]).toContain("NULLIF(recurrence_frequency,'') IS NULL");
  expect(connection.commit).toHaveBeenCalledOnce();

  connection.execute.mockClear();
  connection.execute.mockResolvedValueOnce([[{ id: 20, client_id: 11, recurrence_series_id: 'series' }]])
    .mockResolvedValueOnce([[{ id: 20 }, { id: 22, recurrence_frequency: 'BIWEEKLY' }]]);
  await expect(recordAppointmentCadence(appointment, 'WEEKLY', 9, adapter)).rejects.toMatchObject({ status: 409 });
  expect(connection.execute).toHaveBeenCalledTimes(2);
  expect(connection.rollback).toHaveBeenCalledOnce();
});

it('keeps a saved client series when each room was attached as a one-time reservation',()=>{
 const room={reservedSessionBookingKey:'room-specific',reservedSessionBookingFrequency:'ONCE'};
 expect(appointmentRecurrence({recurrence_series_id:'client-weekly',recurrence_frequency:'WEEKLY',session_context_json:room})).toEqual({recurrenceSeriesId:'client-weekly',recurrenceFrequency:'WEEKLY'});
 expect(appointmentRecurrence({recurrence_series_id:'client-weekly',session_context_json:room,series_frequency:'WEEKLY'})).toEqual({recurrenceSeriesId:'client-weekly',recurrenceFrequency:'WEEKLY'});
 expect(appointmentRecurrence({session_context_json:room})).toEqual({recurrenceSeriesId:null,recurrenceFrequency:'ONCE'});
});

it('reads the saved precise-office client series and request cadence without inferring from room availability',()=>{
 const context={preciseOfficeRequestId:18,officeSessionSeriesId:'saved-client-series'};
 expect(appointmentRecurrence({session_context_json:context,office_request_frequency:'WEEKLY'})).toEqual({recurrenceSeriesId:'saved-client-series',recurrenceFrequency:'WEEKLY'});
 expect(appointmentRecurrence({session_context_json:{officeSessionSeriesId:'room-only'},booked_frequency:'WEEKLY'})).toEqual({recurrenceSeriesId:null,recurrenceFrequency:'ONCE'});
});
