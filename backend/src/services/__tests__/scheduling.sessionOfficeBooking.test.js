import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: vi.fn() }));
vi.mock('../appointmentServiceSetting.service.js', () => ({ resolveAppointmentServiceSetting: vi.fn() }));
import { createSessionOfficeBooking } from '../sessionOfficeBooking.service.js';
let deps, appointment;
beforeEach(() => {
  appointment = { id: 19, agencyId: 2, providerUserId: 51, sourceTimezone: 'America/Denver', startAt: '2026-12-02 16:00:00', endAt: '2026-12-02 17:28:00', serviceCode: '90834', modality: 'IN_PERSON' };
  deps = { appointments: { findById: vi.fn(async () => appointment), listParticipants: vi.fn(async () => [{ clientId: 9 }]) },
    setting: vi.fn(async () => ({ isSchool: false, placeOfService: '11', physicalOfficeLocationId: 1, serviceLocationId: 22 })),
    requests: { create: vi.fn(async () => ({ id: 40, autoApproved: true })) } };
});
it('uses the physical office and attaches a room to a saved calendar or bulk appointment', async () => {
  expect(await createSessionOfficeBooking(deps)(19, 99)).toMatchObject({ linked: true, requestId: 40 });
  expect(deps.requests.create).toHaveBeenCalledWith(expect.objectContaining({ officeLocationId: 1, clientId: 9,
    startAt: '2026-12-02 16:00:00', endAt: '2026-12-02 18:00:00', serviceLocationId: 22,
    sessionContext: expect.objectContaining({ appointmentId: 19, initiatedByUserId: 99 }) }));
});
it('does not request a room for a school even when Windchime is its billing office', async () => {
  deps.setting.mockResolvedValue({ isSchool: true, placeOfService: '03', billingOfficeLocationId: 22, physicalOfficeLocationId: 1 });
  expect(await createSessionOfficeBooking(deps)(19)).toMatchObject({ linked: false });
  expect(deps.requests.create).not.toHaveBeenCalled();
});
it('preserves a saved appointment ID when its room changed during booking', async () => {
  deps.requests.create.mockResolvedValue({ id: 40, autoApproved: false, approvalConflict: 'Room occupied' });
  await expect(createSessionOfficeBooking(deps)(19)).rejects.toMatchObject({ code: 'BOOKING_INCOMPLETE', createdAppointmentIds: [19], officeBookingRequestId: 40 });
});
