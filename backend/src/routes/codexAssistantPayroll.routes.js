import express from 'express';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import pool from '../config/database.js';
import { requestedPayrollAction } from '../services/payrollRequestedActions.service.js';
import { refreshRequestedBonus } from '../controllers/payrollRequestedActions.controller.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';

export function payrollAutomationGrant(configuration, agencyId, operation, amount = 0, now = new Date(), requestId = null) {
  let grants;
  try { grants = JSON.parse(configuration || '{}'); } catch { return null; }
  const grant = grants[String(agencyId)];
  if (!grant || !Array.isArray(grant.operations) || !grant.operations.includes(operation)
      || !(Date.parse(grant.expiresAt) > +now) || typeof grant.approvedBy !== 'string' || !grant.approvedBy.trim()
      || grant.approvedBy.length > 200 || operation === 'bonus' && (!(Number(grant.maxBonusAmount) > 0) || amount > Number(grant.maxBonusAmount))) return null;
  if (operation !== 'lookup' && (!Array.isArray(grant.requestIds) || !grant.requestIds.includes(requestId))) return null;
  return grant;
}

export function createCodexPayrollRouter({ db = pool, verify = async (token, audience) =>
  (await new OAuth2Client().verifyIdToken({ idToken: token, audience })).getPayload(),
  act = requestedPayrollAction, refresh = refreshRequestedBonus, env = process.env } = {}) {
  const router = express.Router();
  router.use(rateLimit({ windowMs: 60000, max: 30, standardHeaders: true, legacyHeaders: false }));
  router.use(async (req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });
    if (env.CODEX_ASSISTANT_PAYROLL_ENABLED !== 'true') return res.sendStatus(404);
    const token = req.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token || !env.CODEX_ASSISTANT_PAYROLL_AUDIENCE || !env.CODEX_ASSISTANT_PAYROLL_IDENTITY || !env.CODEX_ASSISTANT_PAYROLL_SUBJECT) return res.sendStatus(403);
    try {
      const identity = await verify(token, env.CODEX_ASSISTANT_PAYROLL_AUDIENCE);
      if (identity?.sub !== env.CODEX_ASSISTANT_PAYROLL_SUBJECT || identity?.email !== env.CODEX_ASSISTANT_PAYROLL_IDENTITY || identity?.email_verified !== true) return res.sendStatus(403);
      req.payrollAutomation = identity.sub;
      next();
    } catch { res.sendStatus(403); }
  });
  router.get('/lookup', async (req, res, next) => {
    try {
      const agencyId = Number(req.query.agencyId), name = String(req.query.name || '').trim();
      if (!Number.isSafeInteger(agencyId) || agencyId < 1 || name.length < 2 || name.length > 80
          || !payrollAutomationGrant(env.CODEX_ASSISTANT_PAYROLL_GRANTS, agencyId, 'lookup')) return res.sendStatus(403);
      const [employees] = await db.execute(`SELECT u.id,u.first_name,u.last_name FROM users u JOIN user_agencies ua ON ua.user_id=u.id
        WHERE ua.agency_id=? AND COALESCE(ua.is_active,1)=1 AND COALESCE(u.is_archived,0)=0
          AND (LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',u.first_name,u.last_name)))>0 OR LOWER(u.work_email)=LOWER(?) OR LOWER(u.email)=LOWER(?))
        ORDER BY u.id LIMIT 10`, [agencyId, name, name, name]);
      const workingDate = utcDateToZonedYmd(new Date(), 'America/Denver');
      const [periods] = await db.execute(`SELECT id,period_start,period_end,status FROM payroll_periods WHERE agency_id=?
        AND status NOT IN ('posted','finalized') AND posted_at IS NULL AND finalized_at IS NULL
        AND period_end>=? ORDER BY period_start ASC,id ASC LIMIT 12`, [agencyId, workingDate]);
      res.json({ agencyId, employees, periods, workingDate });
    } catch (error) { next(error); }
  });
  router.post(['/', '/preflight'], async (req, res) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    const grant = payrollAutomationGrant(env.CODEX_ASSISTANT_PAYROLL_GRANTS, req.body?.agencyId, req.body?.operation,
      Number(req.body?.amount || 0), new Date(), req.body?.requestId);
    if (!grant) return res.sendStatus(403);
    try {
      const result = await act(req.body, { type: 'automation', subject: req.payrollAutomation, name: grant.approvedBy.trim() },
        { db, preflight: req.path === '/preflight' });
      try { await refresh(result); }
      catch { return res.status(202).json({ ...result, totalsRefresh: 'pending', message: 'The bonus was applied once. Retry this same request ID to refresh payroll totals.' }); }
      res.status(result.status === 'ready' || result.reused ? 200 : 201).json(result);
    } catch (error) {
      const status = [400, 403, 404, 409].includes(error.status) ? error.status : 503;
      res.status(status).json({ error: { code: status === 503 ? 'PAYROLL_REQUEST_UNAVAILABLE' : error.code,
        message: status === 503 ? 'Review the receipt before retrying with this same request ID.' : error.message } });
    }
  });
  router.get('/requests/:requestId', async (req, res, next) => {
    try {
      const agencyId = Number(req.query.agencyId), requestId = String(req.params.requestId || '');
      const grant = payrollAutomationGrant(env.CODEX_ASSISTANT_PAYROLL_GRANTS, agencyId, 'lookup');
      if (!grant?.requestIds?.includes(requestId)) return res.sendStatus(403);
      const [[row]] = await db.execute(`SELECT operation,result_json FROM payroll_requested_actions
        WHERE request_id=? AND agency_id=? AND automation_subject=?`, [requestId, agencyId, req.payrollAutomation]);
      if (!row) return res.sendStatus(404);
      const result = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result_json;
      const table = row.operation === 'bonus' ? 'payroll_bonus_notifications' : 'payroll_time_claim_notifications';
      const [[notice]] = await db.execute(`SELECT status,communication_id,sent_at,error_code FROM ${table}
        WHERE agency_id=? AND ${row.operation === 'bonus' ? 'id' : 'claim_id'}=?`, [agencyId, result.notificationId || result.claimId]);
      res.json({ ...result, status: 'applied', email: notice || { status: 'queue_pending' } });
    } catch (error) { next(error); }
  });
  return router;
}
export default createCodexPayrollRouter();
