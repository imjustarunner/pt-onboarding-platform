import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../officeApprovalWorkflow.service.js', () => ({ findOfficeApproval: vi.fn(), officeApprovalContext: vi.fn() }));
import { createOfficeAutomaticApproval } from '../officeAutomaticApproval.service.js';
import { officeAutomaticApprovalActor, isOfficeAutomaticApproval } from '../officeAutomaticApprovalIdentity.js';
let deps, input, request;
beforeEach(() => {
  request = { source: 'booking', roomRequest: true, clientLinked: true, roomId: 7 };
  input = { source: 'booking', id: 4, providerId: 51, officeId: 1, agencyId: 2 };
  deps = { users: { getAgencies: vi.fn().mockResolvedValue([{ id: 2 }, { id: 6 }]) },
    offices: { listAgenciesForOffice: vi.fn().mockResolvedValue([{ id: 2 }]) },
    find: vi.fn(async () => request),
    review: vi.fn().mockResolvedValue({ rooms: [{ roomId: 7, available: true }], warnings: [] }),
    decide: vi.fn(async (req, res) => res.json({ ok: true, linkedEventIds: [101] })) };
});
it('books a session in a free room using a named automation with no human actor ID', async () => {
  expect(await createOfficeAutomaticApproval(deps)(input)).toMatchObject({ approved: true, result: { linkedEventIds: [101] } });
  const [req] = deps.decide.mock.calls[0];
  expect(isOfficeAutomaticApproval(req.user)).toBe(true);
  expect(req.user).toMatchObject({ id: null, requestKey: 'booking:4', agencyIds: [2], providerId: 51 });
  expect(req.body).toMatchObject({ roomId: 7, action: 'approve' });
});
it('does not grant an automatic capability from a client-supplied role or JSON copy', () => {
  const actor = officeAutomaticApprovalActor({ agencyIds: [2], requestKey: 'booking:4' });
  expect(isOfficeAutomaticApproval({ ...actor })).toBe(false);
  expect(isOfficeAutomaticApproval({ role: 'office_reservation_automation' })).toBe(false);
});
it('keeps additional office-time requests in the existing approval process', async () => {
  request.clientLinked = false;
  expect(await createOfficeAutomaticApproval(deps)(input)).toMatchObject({ approved: false });
  expect(deps.review).not.toHaveBeenCalled(); expect(deps.decide).not.toHaveBeenCalled();
});
it('never approves an occupied room or a partial recurring window', async () => {
  deps.review.mockResolvedValue({ rooms: [{ roomId: 7, available: false, reason: 'Booked on December 15' }] });
  expect(await createOfficeAutomaticApproval(deps)(input)).toMatchObject({ approved: false, reason: 'Booked on December 15' });
  expect(deps.decide).not.toHaveBeenCalled();
});
it('can inspect a historical session request without applying it or shifting its date', async () => {
  expect(await createOfficeAutomaticApproval(deps)({ ...input, dryRun: true, preservePast: true, suppressNotices: true })).toMatchObject({ eligible: true });
  expect(deps.find.mock.calls[0][0]).toMatchObject({ preservePast: true, suppressNotices: true });
  expect(deps.decide).not.toHaveBeenCalled();
});
it('reports a conflict discovered by the fresh decision check', async () => {
  deps.decide.mockImplementation(async (req, res) => res.status(409).json({ error: { message: 'Room was just booked' } }));
  expect(await createOfficeAutomaticApproval(deps)(input)).toMatchObject({ approved: false, reason: 'Room was just booked' });
});
it('rejects a provider/office combination without a shared agency', async () => {
  deps.offices.listAgenciesForOffice.mockResolvedValue([{ id: 99 }]);
  await expect(createOfficeAutomaticApproval(deps)(input)).rejects.toThrow('scoped office request');
  expect(deps.find).not.toHaveBeenCalled();
});
