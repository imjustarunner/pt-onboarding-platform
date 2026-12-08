import { beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { publicErrorMessage } from '../../utils/publicErrorMessage.js';
import { safeFamilySharingErrorDetails } from '../../utils/safeFamilySharingErrorDetails.js';
import { EventEmitter } from 'node:events';
import { scopeAgencyRequest } from '../agencyAccessProfiles.middleware.js';
import { logAgencyScopeDenial } from '../../utils/agencyScopeDenial.js';
import { createSecurityEvidenceMiddleware } from '../securityEvidence.middleware.js';

const db = vi.hoisted(() => ({ execute: vi.fn() }));
const model = vi.hoisted(() => ({ findById: vi.fn(), getAgencies: vi.fn() }));
vi.mock('../../models/User.model.js', () => ({ default: model }));
vi.mock('../../models/Agency.model.js', () => ({ default: { findById: async () => ({ organization_type: 'agency' }) } }));
vi.mock('../../config/database.js', () => ({ default: db }));

const affiliation = (id, is_active, is_default = 0) => ({
  id, is_active, is_default, membership_is_active: 1, is_direct_membership: 1, organization_type: 'agency'
});
let req, rows, base, fault, platformDefault;
beforeEach(() => {
  req = { method: 'GET', user: { id: 9001, role: 'provider' }, originalUrl: '/api/synthetic', headers: {} };
  rows = [affiliation(11, 0, 1), affiliation(22, 1)];
  base = { platform_role: 'provider', agency_role: 'provider', status: 'ACTIVE_EMPLOYEE', is_active: 1,
    is_archived: 0, organization_type: 'agency', agency_archived: 0, membership_user_id: 9001, membership_active: 1 };
  fault = null;
  platformDefault = null;
  model.findById.mockResolvedValue({ id: 9001, role: 'provider' });
  model.getAgencies.mockImplementation(async () => rows);
  db.execute.mockImplementation(async (sql, args) => {
    if (fault && sql.includes(fault.table)) throw Object.assign(new Error('synthetic lookup failure'), { code: fault.code });
    if (sql.includes('information_schema.TABLES')) return [[{ count: 1 }]];
    if (sql.includes('FROM user_agency_access_rollout')) return [[{ enabled: 1 }]];
    if (sql.includes('FROM users u JOIN agencies a')) return [[{ ...base, agency_active: args[0] === 11 ? 0 : 1 }]];
    if (sql.includes('FROM user_agency_access_profiles')) return [[{ role_baseline: 'provider', permissions_baseline: {}, permissions_overrides: {} }]];
    if (sql.includes('FROM user_platform_access_defaults')) return [platformDefault ? [platformDefault] : []];
    if (sql.includes('FROM agency_billing_management')) return [[]];
    throw new Error('Unexpected synthetic query');
  });
});

it('uses the sole active direct company on a read with no target and a disabled default', async () => {
  await scopeAgencyRequest(req);
  expect(req.user).toMatchObject({ scopedAgencyId: 22, effectiveRole: 'provider' });
});
it.each(['POST', 'PUT', 'DELETE'])('never redirects an unscoped %s away from a disabled default', async method => {
  req.method = method;
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403 });
  expect(req.user.scopedAgencyId).toBeUndefined();
});
it('requires a choice when a disabled default has multiple active alternatives', async () => {
  rows.push(affiliation(33, 1));
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403 });
});
it('never substitutes an indirect or school workspace for the disabled default', async () => {
  rows[1].is_direct_membership = 0;
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403 });
  Object.assign(rows[1], { is_direct_membership: 1, organization_type: 'school' });
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403 });
});
it.each(['invalid', '', 0])('does not redirect malformed explicit context (%s) to another company', async value => {
  req.headers['x-agency-id'] = value;
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403 });
});
it('honors the current default when its cached disabled flag is stale', async () => {
  rows[0].id = 33;
  await scopeAgencyRequest(req);
  expect(req.user.scopedAgencyId).toBe(33);
});
it('rechecks the sole alternative before accepting an implicit read', async () => {
  base.membership_active = 0;
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403, reason: 'no_direct_alternative' });
});
it('keeps virtual grants available explicitly without silently choosing one for an unrelated default', async () => {
  base.membership_user_id = null;
  platformDefault = { enabled: 1, role: 'provider', permissions_json: {} };
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403 });
  req.headers['x-agency-id'] = '22';
  await scopeAgencyRequest(req);
  expect(req.user.scopedAgencyId).toBe(22);
});
it('denies an inactive-only catalog', async () => {
  rows.pop();
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403, reason: 'company_inactive' });
});
it('rechecks a valid saved selection, and honors an explicit route over a stale header', async () => {
  req.headers['x-agency-id'] = '22';
  await scopeAgencyRequest(req);
  expect(req.user.scopedAgencyId).toBe(22);
  req.headers['x-agency-id'] = '11';
  req.params = { agencyId: 22 };
  await scopeAgencyRequest(req);
  expect(req.user.scopedAgencyId).toBe(22);
});
it('rejects an old-window selection after membership removal', async () => {
  req.headers['x-agency-id'] = '22';
  base.membership_active = 0;
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403, reason: 'membership_inactive', scopeSource: 'header' });
});
it('rejects a saved principal with no current grant', async () => {
  req.user.agencyId = 22;
  base.membership_user_id = null;
  await expect(scopeAgencyRequest(req)).rejects.toMatchObject({ status: 403, reason: 'no_current_grant', scopeSource: 'principal' });
});
it.each([
  ['FROM user_agency_access_profiles', 'ER_BAD_FIELD_ERROR', 403],
  ['FROM agency_billing_management', 'ER_NO_SUCH_TABLE', 403],
  ['FROM agency_billing_management', 'ECONNRESET', undefined]
])('retains operational reporting for %s %s', async (table, code, status) => {
  req.headers['x-agency-id'] = '22';
  base.membership_user_id = null;
  fault = { table, code };
  const error = await scopeAgencyRequest(req).catch(err => err);
  expect(error).toBeInstanceOf(Error);
  expect(error.status).toBe(status);
  expect(logAgencyScopeDenial(error, req)).toBe(false);
});
it('does not demote another guard with the same error code', () => {
  expect(logAgencyScopeDenial(Object.assign(new Error('another guard'), { status: 403, code: 'AGENCY_ACCESS_REQUIRED' }), req)).toBe(false);
});
// Use the same actual-source isolation as clinicalDraftErrorSerialization. A
// full server import also starts unrelated maintenance and transport workers.
function productionErrorHandler() {
  const source = readFileSync(new URL('../../server.js', import.meta.url), 'utf8');
  const start = source.indexOf('// Error handling middleware');
  const end = source.indexOf('// 404 handler', start);
  if (start < 0 || end < start) throw new Error('Production error handler unavailable');
  let handler;
  vm.runInNewContext(source.slice(start, end), {
    app: { use(fn) { handler = fn; } }, console, config: { nodeEnv: 'production' },
    NOTICE_REQUIRED: 'TEST_NOTICE', publicErrorMessage, safeFamilySharingErrorDetails, logAgencyScopeDenial
  });
  return handler;
}

it.each([
  [null, 403, true],
  ['ER_BAD_FIELD_ERROR', 403, false],
  ['ECONNRESET', 500, false]
])('keeps the actual HTTP handler, response and operational log aligned for %s', async (code, status, policy) => {
  req.headers['x-agency-id'] = '22';
  base.membership_user_id = null;
  if (code) fault = { table: 'FROM user_agency_access_profiles', code };
  const err = await scopeAgencyRequest(req).catch(error => error);
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  productionErrorHandler()(err, req, res, vi.fn());
  expect(res.status).toHaveBeenCalledWith(status);
  if (status === 403) expect(res.json).toHaveBeenCalledWith({ error: { message: 'You do not have active access to this company.' } });
  if (policy) {
    expect(info).toHaveBeenCalledTimes(1);
    expect(stderr).not.toHaveBeenCalled();
  } else {
    expect(info).not.toHaveBeenCalled();
    expect(stderr).toHaveBeenCalled();
  }
});
it('records a denied response and correlates its warning without logging private request fields', async () => {
  req.headers = { 'x-agency-id': '11', 'user-agent': 'synthetic-private-value' };
  req.get = name => name === 'x-cloud-trace-context' ? 'a'.repeat(32) + '/7;o=1' : req.headers[name];
  const res = Object.assign(new EventEmitter(), { write() {}, end() {}, json() {}, setHeader: vi.fn(), getHeader: vi.fn() });
  const append = vi.fn(), failure = vi.fn();
  await createSecurityEvidenceMiddleware({ append, failure })(req, res, () => {});
  const error = await scopeAgencyRequest(req).catch(err => err);
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  expect(error).toMatchObject({ status: 403, code: 'AGENCY_ACCESS_REQUIRED', reason: 'company_inactive', scopeSource: 'header' });
  expect(logAgencyScopeDenial(error, req)).toBe(true);
  res.statusCode = error.status;
  res.emit('finish');
  expect(failure).not.toHaveBeenCalled();
  expect(append.mock.calls.at(-1)[0]).toMatchObject({ phase: 'completed', outcome: 'denied', statusCode: 403, requestId: req.evidenceContext.requestId });
  expect(JSON.parse(info.mock.calls[0][0])).toEqual({ severity: 'WARNING', event: 'agency_scope_denied', status: 403,
    code: 'AGENCY_ACCESS_REQUIRED', reason: 'company_inactive', scopeSource: 'header', requestId: req.evidenceContext.requestId, traceId: 'a'.repeat(32) });
  req.get = () => 'synthetic-private-value';
  logAgencyScopeDenial(error, req);
  expect(JSON.parse(info.mock.calls.at(-1)[0])).not.toHaveProperty('traceId');
});
