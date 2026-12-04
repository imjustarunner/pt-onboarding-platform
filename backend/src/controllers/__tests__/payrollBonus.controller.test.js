import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../../models/PayrollPeriod.model.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../../services/payrollManagementAccess.service.js', () => ({ canManagePayrollForAgency: vi.fn() }));
vi.mock('../../services/payrollBonusNotifications.service.js', () => ({ saveAdjustmentsWithBonusNotice: vi.fn(), listBonusNotices: vi.fn() }));
vi.mock('../../models/Agency.model.js', () => ({ default: { findById: vi.fn(async () => ({ id: 2, feature_flags: {} })) } }));
vi.mock('../../utils/payrollSubmissionWindow.js', async original => ({ ...await original(), computeSubmissionWindow: vi.fn(async () => ({ ok: true, suggestedPayrollPeriodId: 3 })) }));
vi.mock('../../services/jacquelyneTime.service.js', async original => ({ ...await original(), persistJacquelyneTimeClaim: vi.fn(async params => ({ id: 44, ...params })) }));
vi.mock('../../services/payrollRequestedActions.service.js', () => ({ requestedPayrollAction: vi.fn() }));
import pool from '../../config/database.js';
import Period from '../../models/PayrollPeriod.model.js';
import { canManagePayrollForAgency } from '../../services/payrollManagementAccess.service.js';
import { saveAdjustmentsWithBonusNotice, listBonusNotices } from '../../services/payrollBonusNotifications.service.js';
import { upsertPayrollAdjustmentsForUser, getMyBonusNotices, createUserTimeClaim, createMyTimeClaim } from '../payroll.controller.js';
import { createPayrollExternalMeeting } from '../payrollRequestedActions.controller.js';
import { persistJacquelyneTimeClaim } from '../../services/jacquelyneTime.service.js';
import { requestedPayrollAction } from '../../services/payrollRequestedActions.service.js';

const request = extra => ({ params: { id: '3', userId: '7' }, query: { agencyId: '2' },
  user: { id: 9, role: 'admin' }, method: 'PUT', body: { bonusAmount: 20, bonusPreviousAmount: 0,
    bonusReason: 'We appreciate your help.', bonusAwardedBy: 'Michael and Rachel' }, ...extra });
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() });
beforeEach(() => {
  vi.resetAllMocks();
  Period.findById.mockResolvedValue({ id: 3, agency_id: 2, status: 'staged' });
  canManagePayrollForAgency.mockResolvedValue(true);
  listBonusNotices.mockResolvedValue([{ id: 1, amount: 20 }]);
  persistJacquelyneTimeClaim.mockImplementation(async params => ({ id: 44, ...params }));
  pool.execute.mockImplementation(async sql => {
    if (sql.includes('SELECT id, organization_type FROM agencies')) return [[{ id: 2, organization_type: 'agency' }]];
    if (sql.includes('FROM user_agencies')) return [[{ user_id: 9 }]];
    if (sql.includes('SELECT first_name,last_name FROM users')) return [[{ first_name: 'Payroll', last_name: 'Person' }]];
    return [[]];
  });
});
const overtime = () => ({ agencyId: 2, claimType: 'overtime_evaluation', claimDate: '2026-12-03', payload: { attestation: true,
  workedOver12Hours: false, datesAndHours: 'December 3: 40 minutes', estimatedWorkweekHours: 40, allDirectServiceRecorded: true,
  overtimeApproved: true, approvedBy: 'Leadership', notesForPayroll: 'Please review', payrollNotice: { version: 1, addedBy: 'Forged person' } } });
it('marks Payroll’s existing add-on-behalf claim for notification using the actual signed-in person', async () => {
  const req = request({ body: overtime() }), originalUser = req.user, res = response(), next = vi.fn();
  await createUserTimeClaim(req, res, next);
  expect(next).not.toHaveBeenCalled(); expect(req.user).toBe(originalUser);
  expect(persistJacquelyneTimeClaim).toHaveBeenCalledWith(expect.objectContaining({ userId: 7, submittedByUserId: 9,
    payload: expect.objectContaining({ payrollNotice: { version: 1, addedBy: 'Payroll Person', actorType: 'human' } }) }));
});
it('does not let a self-submitted claim forge Payroll’s notification attribution', async () => {
  await createMyTimeClaim.at(-1)(request({ body: overtime(), user: { id: 7, role: 'provider' } }), response(), vi.fn());
  expect(persistJacquelyneTimeClaim).toHaveBeenCalled();
  expect(persistJacquelyneTimeClaim.mock.calls[0][0].payload.payrollNotice).toBeUndefined();
});
it('routes the new external-meeting form with the real signed-in actor and enforces Payroll access', async () => {
  requestedPayrollAction.mockResolvedValue({ status: 'applied', claimId: 44 });
  const next = vi.fn();
  await createPayrollExternalMeeting(request({ body: { agencyId: 2 } }), response(), next);
  expect(next).not.toHaveBeenCalled();
  expect(requestedPayrollAction).toHaveBeenCalledWith(expect.objectContaining({ operation: 'external_meeting', userId: 7 }),
    { type: 'human', userId: 9, name: 'Payroll Person' });
  requestedPayrollAction.mockClear(); canManagePayrollForAgency.mockResolvedValue(false);
  const denied = response(); await createPayrollExternalMeeting(request({ body: { agencyId: 2 } }), denied, next);
  expect(denied.status).toHaveBeenCalledWith(403); expect(requestedPayrollAction).not.toHaveBeenCalled();
});
it('passes manual Payroll changes through the durable event service with the actual actor', async () => {
  const res = response(), next = vi.fn();
  await upsertPayrollAdjustmentsForUser(request(), res, next);
  expect(next).not.toHaveBeenCalled();
  expect(saveAdjustmentsWithBonusNotice).toHaveBeenCalledWith(expect.objectContaining({
    agencyId: 2, payrollPeriodId: 3, userId: 7, updatedByUserId: 9, bonusAmount: 20
  }), { previousAmount: 0, reason: 'We appreciate your help.', awardedBy: 'Michael and Rachel' });
  expect(res.json).toHaveBeenCalledWith({ ok: true });
});
it('rejects unauthorized or posted-period writes before changing payroll', async () => {
  canManagePayrollForAgency.mockResolvedValue(false);
  let res = response(); await upsertPayrollAdjustmentsForUser(request(), res, vi.fn());
  expect(res.status).toHaveBeenCalledWith(403);
  canManagePayrollForAgency.mockResolvedValue(true);
  Period.findById.mockResolvedValue({ id: 3, agency_id: 2, status: 'posted' });
  res = response(); await upsertPayrollAdjustmentsForUser(request(), res, vi.fn());
  expect(res.status).toHaveBeenCalledWith(409);
  expect(saveAdjustmentsWithBonusNotice).not.toHaveBeenCalled();
});
it('exposes only the signed-in recipient’s notices and denies nonmember companies', async () => {
  const res = response(), next = vi.fn();
  await getMyBonusNotices(request({ query: { agencyId: '2', userId: '7' } }), res, next);
  expect(next).not.toHaveBeenCalled();
  expect(listBonusNotices).toHaveBeenCalledWith({ agencyId: 2, userId: 9 });
  listBonusNotices.mockClear(); pool.execute.mockResolvedValue([[]]);
  const denied = response();
  // Existing agency resolution returns no agency before the membership query.
  await getMyBonusNotices(request({ query: { agencyId: '5' } }), denied, next);
  expect(denied.status).toHaveBeenCalledWith(400);
  expect(listBonusNotices).not.toHaveBeenCalled();
});
