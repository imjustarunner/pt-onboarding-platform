import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../../models/PayrollPeriod.model.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../../services/payrollManagementAccess.service.js', () => ({ canManagePayrollForAgency: vi.fn() }));
vi.mock('../../services/payrollBonusNotifications.service.js', () => ({ saveAdjustmentsWithBonusNotice: vi.fn(), listBonusNotices: vi.fn() }));
import pool from '../../config/database.js';
import Period from '../../models/PayrollPeriod.model.js';
import { canManagePayrollForAgency } from '../../services/payrollManagementAccess.service.js';
import { saveAdjustmentsWithBonusNotice, listBonusNotices } from '../../services/payrollBonusNotifications.service.js';
import { upsertPayrollAdjustmentsForUser, getMyBonusNotices } from '../payroll.controller.js';

const request = extra => ({ params: { id: '3', userId: '7' }, query: { agencyId: '2' },
  user: { id: 9, role: 'admin' }, method: 'PUT', body: { bonusAmount: 20, bonusPreviousAmount: 0,
    bonusReason: 'We appreciate your help.', bonusAwardedBy: 'Michael and Rachel' }, ...extra });
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() });
beforeEach(() => {
  vi.resetAllMocks();
  Period.findById.mockResolvedValue({ id: 3, agency_id: 2, status: 'staged' });
  canManagePayrollForAgency.mockResolvedValue(true);
  listBonusNotices.mockResolvedValue([{ id: 1, amount: 20 }]);
  pool.execute.mockImplementation(async sql => {
    if (sql.includes('SELECT id, organization_type FROM agencies')) return [[{ id: 2, organization_type: 'agency' }]];
    if (sql.includes('FROM user_agencies')) return [[{ user_id: 9 }]];
    return [[]];
  });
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
