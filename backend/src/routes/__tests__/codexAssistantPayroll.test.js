import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../../controllers/payrollRequestedActions.controller.js', () => ({ refreshRequestedBonus: vi.fn() }));
import { createCodexPayrollRouter, payrollAutomationGrant } from '../codexAssistantPayroll.routes.js';

const configuration = { '2': { operations: ['lookup', 'bonus', 'external_meeting'], approvedBy: 'Requesting Owner', maxBonusAmount: 50, requestIds: ['same-request'], expiresAt: '2099-12-03T23:00:00Z' } };
let act, refresh, verify, env, router, db;
const res = () => ({ set: vi.fn().mockReturnThis(), status: vi.fn().mockReturnThis(), json: vi.fn(), sendStatus: vi.fn() });
beforeEach(() => {
  act = vi.fn(async () => ({ status: 'applied', operation: 'bonus', requestId: 'same-request' })); refresh = vi.fn(async () => {});
  verify = vi.fn(async () => ({ sub: 'automation-subject', email: 'automation@example.iam.gserviceaccount.com', email_verified: true }));
  env = { CODEX_ASSISTANT_PAYROLL_ENABLED: 'true', CODEX_ASSISTANT_PAYROLL_AUDIENCE: 'scoped-audience',
    CODEX_ASSISTANT_PAYROLL_IDENTITY: 'automation@example.iam.gserviceaccount.com', CODEX_ASSISTANT_PAYROLL_SUBJECT: 'automation-subject',
    CODEX_ASSISTANT_PAYROLL_GRANTS: JSON.stringify(configuration) };
  db = { execute: vi.fn() };
  router = createCodexPayrollRouter({ act, refresh, verify, env, db });
});
it('requires a live per-agency capability and caps bonus money', () => {
  const raw = JSON.stringify(configuration);
  expect(payrollAutomationGrant(raw, 2, 'bonus', 50, new Date(), 'same-request')).toMatchObject({ approvedBy: 'Requesting Owner' });
  expect(payrollAutomationGrant(raw, 2, 'bonus', 50)).toBeNull();
  expect(payrollAutomationGrant(raw, 2, 'bonus', 51)).toBeNull();
  expect(payrollAutomationGrant(raw, 6, 'bonus', 20)).toBeNull();
  expect(payrollAutomationGrant(raw, 2, 'unrelated_write')).toBeNull();
  expect(payrollAutomationGrant(raw, 2, 'bonus', 20, new Date('2100-01-01'))).toBeNull();
});
it('authenticates the scoped Google identity and fails closed for disabled or mismatched identities', async () => {
  const auth = router.stack[1].handle, next = vi.fn(), response = res();
  const req = { get: () => 'Bearer synthetic-test-token' };
  await auth(req, response, next);
  expect(verify).toHaveBeenCalledWith('synthetic-test-token', 'scoped-audience');
  expect(req.payrollAutomation).toBe('automation-subject'); expect(next).toHaveBeenCalledTimes(1);
  next.mockClear(); verify.mockResolvedValueOnce({ sub: 'human-subject', email: env.CODEX_ASSISTANT_PAYROLL_IDENTITY, email_verified: true });
  await auth(req, response, next); expect(response.sendStatus).toHaveBeenCalledWith(403); expect(next).not.toHaveBeenCalled();
  env.CODEX_ASSISTANT_PAYROLL_ENABLED = 'false'; await auth(req, response, next); expect(response.sendStatus).toHaveBeenCalledWith(404);
});
it('uses the automation subject and configured human approver without impersonating them', async () => {
  const post = router.stack.find(layer => layer.route?.methods.post).route.stack[0].handle;
  const req = { body: { agencyId: 2, operation: 'bonus', amount: 50, requestId: 'same-request' }, payrollAutomation: 'automation-subject', is: () => true, path: '/preflight' };
  const response = res(); await post(req, response);
  expect(act).toHaveBeenCalledWith(req.body, { type: 'automation', subject: 'automation-subject', name: 'Requesting Owner' }, expect.objectContaining({ preflight: true }));
  req.body.agencyId = 6; act.mockClear(); await post(req, response);
  expect(response.sendStatus).toHaveBeenCalledWith(403); expect(act).not.toHaveBeenCalled();
});
it('reports an applied bonus separately from totals refresh failure so the same request can retry safely', async () => {
  refresh.mockRejectedValueOnce(new Error('Synthetic refresh unavailable'));
  const post = router.stack.find(layer => layer.route?.methods.post).route.stack[0].handle;
  const response = res();
  await post({ body: { agencyId: 2, operation: 'bonus', amount: 20, requestId: 'same-request' }, payrollAutomation: 'automation-subject', is: () => true, path: '/' }, response);
  expect(response.status).toHaveBeenCalledWith(202);
  expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'applied', totalsRefresh: 'pending' }));
});
it('returns application and delivery receipts only for an allowed request in its company and automation identity', async () => {
  const receipt = router.stack.find(layer => layer.route?.path === '/requests/:requestId').route.stack[0].handle;
  db.execute.mockResolvedValueOnce([[{ operation: 'bonus', result_json: { notificationId: 44, requestId: 'same-request', amount: 20 } }]])
    .mockResolvedValueOnce([[{ status: 'sent', communication_id: 91, sent_at: '2026-12-04T03:00:00Z' }]]);
  const req = { params: { requestId: 'same-request' }, query: { agencyId: 2 }, payrollAutomation: 'automation-subject' };
  const response = res(), next = vi.fn();
  await receipt(req, response, next);
  expect(db.execute.mock.calls[0][1]).toEqual(['same-request', 2, 'automation-subject']);
  expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'applied', email: expect.objectContaining({ status: 'sent' }) }));
  db.execute.mockClear(); req.query.agencyId = 6;
  await receipt(req, response, next); expect(response.sendStatus).toHaveBeenCalledWith(403); expect(db.execute).not.toHaveBeenCalled();
});
