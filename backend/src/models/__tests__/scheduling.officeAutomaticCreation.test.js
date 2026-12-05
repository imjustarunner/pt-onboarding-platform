import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ allocate: vi.fn(), settle: vi.fn(), notify: vi.fn(), connection: null }));
vi.mock('../../config/database.js', () => ({ default: { getConnection: async () => m.connection } }));
vi.mock('../../services/officeRoomAllocation.service.js', () => ({ allocateOfficeRoom: m.allocate, lockOfficeRequests: vi.fn(), unlockOfficeRequests: vi.fn() }));
vi.mock('../../models/OfficeLocation.model.js', () => ({ default: { findById: async () => ({ timezone: 'America/Denver' }) } }));
vi.mock('../../services/officeAutomaticApproval.service.js', () => ({ settleOfficeRequest: m.settle }));
vi.mock('../../services/officeApprovalWorkflow.service.js', () => ({ notifyOfficeRequestPending: m.notify }));
import OfficeBookingRequest from '../OfficeBookingRequest.model.js';
let input;
beforeEach(() => {
  vi.clearAllMocks();
  m.allocate.mockResolvedValue({ roomId: 7 });
  m.connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), execute: vi.fn(async sql => sql.startsWith('INSERT')
    ? [{ insertId: 8 }] : sql.startsWith('SELECT') ? [[{ id: 8, status: 'PENDING', requested_provider_id: 51, office_location_id: 1 }]] : [{}]) };
  m.settle.mockImplementation(async (_, row) => {
    expect(m.connection.commit).toHaveBeenCalledOnce(); expect(m.connection.release).toHaveBeenCalledOnce();
    return { ...row, status: 'APPROVED', autoApproved: true };
  });
  input = { requestedProviderId: 51, officeLocationId: 1, startAt: '2026-12-02 16:00:00', endAt: '2026-12-02 17:00:00', serviceLocationId: 22, sessionContext: { agencyId: 2 } };
});
it.each([{ clientId: 9 }, { sessionContext: { agencyId: 2, appointmentId: 99 } }, { sessionContext: { agencyId: 2, appointmentSeriesId: 'series' } }])('automatically confirms a session room after saving its venue and releasing allocation locks', async extra => {
  const result = await OfficeBookingRequest.create({ ...input, ...extra });
  expect(result).toMatchObject({ status: 'APPROVED', autoApproved: true });
  expect(m.connection.execute).toHaveBeenCalledWith(expect.stringContaining('SET service_location_id=?'), [22, 8]);
  expect(m.settle).toHaveBeenCalledWith(expect.objectContaining({ source: 'booking', id: 8, officeId: 1, providerId: 51, agencyId: 2 }), expect.anything());
  expect(m.notify).not.toHaveBeenCalled();
});
it('keeps requests for additional office time pending for the existing approvers', async () => {
  expect(await OfficeBookingRequest.create(input)).toMatchObject({ status: 'PENDING' });
  expect(m.settle).not.toHaveBeenCalled(); expect(m.notify).toHaveBeenCalledOnce();
});
it('alerts reviewers when automatic confirmation fails after the session request was saved', async () => {
  m.settle.mockImplementation(async (_, row) => ({ ...row, autoApproved: false, approvalConflict: 'Room was just booked' }));
  expect(await OfficeBookingRequest.create({ ...input, clientId: 9 })).toMatchObject({ id: 8, status: 'PENDING', autoApproved: false, approvalConflict: 'Room was just booked' });
  expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ source: 'booking', id: 8, officeId: 1, providerId: 51 }));
  expect(m.connection.commit).toHaveBeenCalledOnce();
  expect(m.connection.rollback).not.toHaveBeenCalled();
});
it('does not create a request or session after a conflicting room allocation', async () => {
  m.allocate.mockRejectedValue(new Error('Room occupied'));
  await expect(OfficeBookingRequest.create({ ...input, clientId: 9 })).rejects.toThrow('Room occupied');
  expect(m.connection.execute).not.toHaveBeenCalled(); expect(m.settle).not.toHaveBeenCalled();
  expect(m.connection.rollback).toHaveBeenCalledOnce();
});
