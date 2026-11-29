import { expect, it, vi } from 'vitest';

vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../googleCalendar.service.js', () => ({ default: {} }));

import { recoverAppointmentCalendarCopy } from '../appointmentCalendarRecovery.service.js';

const appointment = {
  id: 12, agencyId: 3, providerUserId: 8, status: 'client_confirmed',
  startAt: '2099-01-01T16:00:00Z', endAt: '2099-01-01T17:00:00Z',
  sourceTimezone: 'America/Denver'
};
const htmlLink = 'https://calendar.google.com/calendar/event?eid=test';

it('recovers only the saved private provider copy and attributes the link to the signed-in staff actor', async () => {
  const db = { execute: vi.fn()
    .mockResolvedValueOnce([[{ schedule_id: 64, provider_email: 'provider@example.test', google_event_id: 'old' }]])
    .mockResolvedValueOnce([{ affectedRows: 1 }]) };
  const google = { upsertProviderPrimaryCalendarEvent: vi.fn().mockResolvedValue({ ok: true, googleEventId: 'new', htmlLink }) };
  await expect(recoverAppointmentCalendarCopy(appointment, 92, { db, google })).resolves.toEqual({ existing: false, url: htmlLink });
  expect(google.upsertProviderPrimaryCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({
    existingGoogleEventId: 'old', stableInsertId: 'client40', privateClientEvent: true, sendUpdates: 'none', recoverMissing: true
  }));
  expect(db.execute.mock.calls[1][1].slice(0, 6)).toEqual(['new', htmlLink, 92, 64, 12, 3]);
  expect(db.execute.mock.calls[2][1]).toEqual(['appointment_calendar_copy_recovered', 92, 3, '{"appointmentId":12}']);
});

it('routes a legacy office appointment through the room-copy path using the exact appointment window', async () => {
  const db = { execute: vi.fn().mockResolvedValueOnce([[{ office_event_id: 45 }]]) };
  const google = { upsertBookedOfficeEvent: vi.fn().mockResolvedValue({ ok: true, existing: true, googleEventId: 'existing', htmlLink }) };
  await expect(recoverAppointmentCalendarCopy(appointment, 92, { db, google })).resolves.toEqual({ existing: true, url: htmlLink });
  expect(google.upsertBookedOfficeEvent).toHaveBeenCalledWith({ officeEventId: 45, sendUpdates: 'none', recoverForAppointment: appointment });
  expect(db.execute).toHaveBeenCalledOnce();
});

it('rejects canceled or unlinked appointments before any Google call', async () => {
  const db = { execute: vi.fn().mockResolvedValueOnce([[]]) };
  const google = { upsertBookedOfficeEvent: vi.fn(), upsertProviderPrimaryCalendarEvent: vi.fn() };
  await expect(recoverAppointmentCalendarCopy({ ...appointment, status: 'canceled' }, 92, { db, google })).rejects.toMatchObject({ status: 409 });
  await expect(recoverAppointmentCalendarCopy(appointment, 92, { db, google })).rejects.toMatchObject({ status: 409 });
  expect(db.execute).toHaveBeenCalledOnce();
  expect(google.upsertBookedOfficeEvent).not.toHaveBeenCalled();
  expect(google.upsertProviderPrimaryCalendarEvent).not.toHaveBeenCalled();
});
