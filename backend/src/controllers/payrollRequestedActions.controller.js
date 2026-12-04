import pool from '../config/database.js';
import { requirePayrollAccess, recomputeSummariesFromStaging } from './payroll.controller.js';
import { requestedPayrollAction } from '../services/payrollRequestedActions.service.js';

export async function refreshRequestedBonus(result) {
  if (result.operation !== 'bonus' || result.payrollStatus !== 'ran' || result.status !== 'applied') return result;
  const [[period]] = await pool.execute('SELECT * FROM payroll_periods WHERE id=? AND agency_id=?', [result.periodId, result.agencyId]);
  if (period?.status === 'ran') await recomputeSummariesFromStaging({ payrollPeriodId: period.id, agencyId: period.agency_id,
    periodStart: period.period_start, periodEnd: period.period_end });
  return result;
}

export async function createPayrollExternalMeeting(req, res, next) {
  try {
    const input = { ...req.body, operation: 'external_meeting', userId: Number(req.params.userId) };
    if (!(await requirePayrollAccess(req, res, input.agencyId))) return;
    const [[user]] = await pool.execute('SELECT first_name,last_name FROM users WHERE id=?', [req.user.id]);
    const name = [user?.first_name, user?.last_name].filter(Boolean).join(' ');
    const result = await requestedPayrollAction(input, { type: 'human', userId: req.user.id, name });
    res.status(result.reused ? 200 : 201).json(result);
  } catch (error) { next(error); }
}
