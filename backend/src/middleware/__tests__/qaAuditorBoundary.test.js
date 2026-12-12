import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createQaAuditorBoundary } from '../qaAuditorBoundary.middleware.js';
import {
  QA_AUDITOR_AGENCY_ID,
  QA_AUDITOR_ROLE,
  detectCrossAgencyResponseLeak,
  qaAuditorCapabilities,
  qaAuditorRoutePolicy,
  qaAuditorAgencyScopeMatches
} from '../../utils/qaAuditorPolicy.js';
import { verifyQaAuditorResourceScope } from '../../services/qaAuditorIdentity.service.js';
import { sanitizeRequestBody } from '../../utils/sanitizeRequest.js';

function makeIdentity(overrides = {}) {
  return {
    userId: 9001,
    role: QA_AUDITOR_ROLE,
    email: 'qa.auditor@example.com',
    firstName: 'External',
    lastName: 'Auditor',
    enabled: true,
    unavailableReason: null,
    agency: {
      id: 450,
      name: 'AuricWell QA Demo',
      slug: 'auricwell-qa-demo',
      portal_url: 'auricwell-qa-demo',
      organization_type: 'agency',
      is_active: 1,
      is_archived: 0,
      feature_flags: { qaSandbox: { syntheticOnly: true } }
    },
    account: {
      id: 42,
      userId: 9001,
      agencyId: 450,
      agencyName: 'AuricWell QA Demo',
      agencySlug: 'auricwell-qa-demo',
      status: 'active',
      scopes: {
        clinical: true,
        billing: true,
        payroll: true,
        scheduling: true,
        communications: true
      },
      grantedAt: '2026-12-12T00:00:00.000Z',
      expiresAt: '2027-03-12T00:00:00.000Z',
      lastUsedAt: null
    },
    ...overrides
  };
}

function makeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) { this.headers[k] = v; return this; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
  return res;
}

describe('QA Auditor policy & boundary middleware', () => {
  let identity;
  let membershipOk;
  let resourceCheck;
  let touchUsage;
  let targetLookup;
  let boundary;

  beforeEach(() => {
    identity = makeIdentity();
    membershipOk = true;
    resourceCheck = vi.fn(async () => ({ ok: true }));
    touchUsage = vi.fn(async () => {});
    targetLookup = vi.fn(async () => false);
    boundary = createQaAuditorBoundary({
      lookup: vi.fn(async (id) => (Number(id) === 9001 ? identity : null)),
      membership: vi.fn(async () => membershipOk),
      verifyResource: resourceCheck,
      touchUsage,
      targetLookup,
      verify: vi.fn((token) => (token === 'auditor-jwt' ? { id: 9001, role: 'qa_auditor' } : { id: 500, role: 'admin' }))
    });
  });

  describe('Positive visibility & identity tests', () => {
    it('projects /api/users/me and /api/users/me/agencies strictly to QA Auditor + Agency 450', async () => {
      const reqMe = { method: 'GET', originalUrl: '/api/users/me', headers: { 'x-agency-id': '450' }, query: {}, body: {}, params: {}, user: { id: 9001, role: 'qa_auditor' } };
      const resMe = makeRes();
      const nextMe = vi.fn();
      await boundary.authenticated(reqMe, resMe, nextMe);
      expect(nextMe).not.toHaveBeenCalled();
      expect(resMe.statusCode).toBe(200);
      expect(resMe.body.role).toBe('qa_auditor');
      expect(resMe.body.isQaAuditor).toBe(true);
      expect(resMe.body.qaAuditorReadOnly).toBe(true);
      expect(resMe.body.agencyId).toBe(450);
      expect(resMe.body.agencies).toHaveLength(1);
      expect(resMe.body.agencies[0].id).toBe(450);
      expect(resMe.body.capabilities.canManagePayroll).toBe(false);
      expect(resMe.body.capabilities.canManageMedicalBilling).toBe(false);
      expect(resMe.body.capabilities.canSignDocuments).toBe(false);

      const reqAgencies = { method: 'GET', originalUrl: '/api/users/me/agencies', headers: { 'x-agency-id': '450' }, query: {}, body: {}, params: {}, user: { id: 9001, role: 'qa_auditor' } };
      const resAgencies = makeRes();
      await boundary.authenticated(reqAgencies, resAgencies, vi.fn());
      expect(resAgencies.body).toHaveLength(1);
      expect(resAgencies.body[0].id).toBe(450);
      expect(resAgencies.body[0].qaAuditorLocked).toBe(true);
    });

    it.each([
      ['clinical', '/api/clients'],
      ['clinical', '/api/clients/101/demographics'],
      ['clinical', '/api/clients/101/insurance-card'],
      ['clinical', '/api/clinical-notes/work-queue'],
      ['clinical', '/api/clinical-data/diagnosis-review'],
      ['clinical', '/api/medical-billing/clients/101/treatment-plans'],
      ['billing', '/api/medical-billing/workspace'],
      ['billing', '/api/medical-billing/claims/undrafted-notes'],
      ['billing', '/api/medical-billing/claimmd/claims/55/review'],
      ['payroll', '/api/payroll/periods'],
      ['payroll', '/api/payroll/periods/77/staging'],
      ['payroll', '/api/payroll/periods/77/post/preview'],
      ['payroll', '/api/payroll/periods/77/auricwell-sessions'],
      ['scheduling', '/api/appointments'],
      ['scheduling', '/api/office-schedule/locations'],
      ['scheduling', '/api/office-review/me/summary'],
      ['communications', '/api/clients/101/communications'],
      ['communications', '/api/clients/101/reminder-text-consent'],
      ['communications', '/api/clinical-document-requests/clients/101'],
      ['communications', '/api/support-tickets']
    ])('permits authorized %s GET route %s and pins agencyId=450 & readOnly=1', async (scope, url) => {
      const req = {
        method: 'GET',
        originalUrl: url,
        headers: { 'x-agency-id': '450' },
        query: {},
        body: {},
        params: {},
        user: { id: 9001, role: 'qa_auditor' }
      };
      const res = makeRes();
      const next = vi.fn();
      await boundary.authenticated(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(req.qaAuditor).toMatchObject({ agencyId: 450, readOnly: true });
      expect(req.query.agencyId).toBe('450');
      expect(req.query.readOnly).toBe('1');
      expect(req.query.allAccessible).toBe('0');
      expect(resourceCheck).toHaveBeenCalledTimes(1);
    });

    it('respects granular read scope toggles when a scope is disabled', async () => {
      identity.account.scopes.payroll = false;
      const decision = qaAuditorRoutePolicy('GET', '/api/payroll/periods', { ownUserId: 9001, scopes: identity.account.scopes });
      expect(decision.allowed).toBe(false);
    });
  });

  describe('Negative authorization & read-only enforcement tests', () => {
    it.each([
      ['POST', '/api/clients'],
      ['PUT', '/api/clients/101'],
      ['PATCH', '/api/clients/101'],
      ['DELETE', '/api/clients/101'],
      ['POST', '/api/clinical-notes/drafts'],
      ['POST', '/api/medical-billing/claims/55/submit'],
      ['POST', '/api/payroll/periods/77/post'],
      ['POST', '/api/payroll/periods/77/calculate'],
      ['POST', '/api/appointments'],
      ['DELETE', '/api/appointments/88'],
      ['POST', '/api/communications/send'],
      ['POST', '/api/auth/test-accounts/switch'],
      ['PUT', '/api/users/9001/agency-access/450']
    ])('hard-denies mutating request %s %s with 403 QA_AUDITOR_READ_ONLY', async (method, url) => {
      const req = {
        method,
        originalUrl: url,
        headers: { 'x-agency-id': '450' },
        query: { agencyId: '450' },
        body: { agencyId: 450 },
        params: {},
        user: { id: 9001, role: 'qa_auditor' }
      };
      const res = makeRes();
      const next = vi.fn();
      await boundary.authenticated(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
      expect(res.body.error.code).toBe('QA_AUDITOR_READ_ONLY');
    });

    it.each([
      '/api/payroll/periods/77/export.csv',
      '/api/payroll/periods/77/raw.csv',
      '/api/medical-billing/workspace/worklist.csv',
      '/api/clients/101/communications/export',
      '/api/medical-billing/clients/101/record-pdf',
      '/api/medical-billing/notes/55/pdf',
      '/api/auth/test-accounts',
      '/api/admin-actions',
      '/api/email-settings',
      '/api/security-evidence',
      '/api/directory',
      '/api/provider-search',
      '/api/users/500/preferences',
      '/api/agencies/2',
      '/api/qa-auditor-accounts'
    ])('hard-denies restricted GET route %s (exports, PDFs, credentials, global directories, other agencies)', async (url) => {
      const req = {
        method: 'GET',
        originalUrl: url,
        headers: { 'x-agency-id': '450' },
        query: {},
        body: {},
        params: {},
        user: { id: 9001, role: 'qa_auditor' }
      };
      const res = makeRes();
      const next = vi.fn();
      await boundary.authenticated(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
    });

    it.each([
      { desc: 'X-Agency-Id header = 2', headers: { 'x-agency-id': '2' }, query: {} },
      { desc: 'X-AuricWell-Practice header = 6', headers: { 'x-auricwell-practice': '6' }, query: {} },
      { desc: 'query agencyId = 2', headers: {}, query: { agencyId: '2' } },
      { desc: 'query agencyIds = 450,2', headers: {}, query: { agencyIds: '450,2' } },
      { desc: 'query allAccessible = 1', headers: {}, query: { allAccessible: '1' } },
      { desc: 'query organizationId = 99', headers: {}, query: { organizationId: '99' } }
    ])('blocks cross-agency manipulation: $desc', async ({ headers, query }) => {
      expect(qaAuditorAgencyScopeMatches({ headers, query, body: {}, params: {} }, QA_AUDITOR_AGENCY_ID)).toBe(false);
      const req = {
        method: 'GET',
        originalUrl: '/api/clients',
        headers,
        query,
        body: {},
        params: {},
        user: { id: 9001, role: 'qa_auditor' }
      };
      const res = makeRes();
      const next = vi.fn();
      await boundary.authenticated(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
      expect(res.body.error.code).toBe('QA_AUDITOR_AGENCY_MISMATCH');
    });

    it('fails closed when account is revoked, expired, or has multi-agency membership', async () => {
      // Revoked
      identity = makeIdentity({ enabled: false, unavailableReason: 'QA Auditor access has been revoked.' });
      let res = makeRes();
      await boundary.authenticated(
        { method: 'GET', originalUrl: '/api/clients', headers: { 'x-agency-id': '450' }, query: {}, body: {}, params: {}, user: { id: 9001, role: 'qa_auditor' } },
        res,
        vi.fn()
      );
      expect(res.statusCode).toBe(403);
      expect(res.body.error.code).toBe('QA_AUDITOR_UNAVAILABLE');

      // Multi-agency membership tampering
      identity = makeIdentity();
      membershipOk = false;
      res = makeRes();
      await boundary.authenticated(
        { method: 'GET', originalUrl: '/api/clients', headers: { 'x-agency-id': '450' }, query: {}, body: {}, params: {}, user: { id: 9001, role: 'qa_auditor' } },
        res,
        vi.fn()
      );
      expect(res.statusCode).toBe(403);
      expect(res.body.error.code).toBe('QA_AUDITOR_AGENCY_ISOLATION');
    });

    it('prevents ordinary admin user/access-profile edits from elevating a QA Auditor', async () => {
      targetLookup.mockResolvedValueOnce(true);
      const req = {
        method: 'PUT',
        originalUrl: '/api/users/9001/agency-access/2',
        headers: {},
        query: {},
        body: { role: 'admin' },
        params: { id: '9001' },
        user: { id: 500, role: 'admin' }
      };
      const res = makeRes();
      const next = vi.fn();
      await boundary.authenticated(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
      expect(res.body.error.code).toBe('QA_AUDITOR_MANAGEMENT_REQUIRED');
    });

    it('capabilities never grant write, admin, payroll-manage, billing-manage, or signing flags', () => {
      const caps = qaAuditorCapabilities();
      expect(caps.isQaAuditor).toBe(true);
      expect(caps.qaAuditorReadOnly).toBe(true);
      expect(caps.canSignDocuments).toBe(false);
      expect(caps.canManagePayroll).toBe(false);
      expect(caps.canManageMedicalBilling).toBe(false);
      expect(caps.canManageHiring).toBe(false);
      expect(caps.canUseChat).toBe(false);
      expect(caps.canAccessFinanceOperations).toBe(false);
    });
  });

  describe('Resource-level agency 450 & synthetic user isolation', () => {
    it('blocks a client outside Agency 450 and allows a client inside Agency 450', async () => {
      const mainDb = {
        execute: vi.fn(async (sql, params) => {
          if (sql.includes('FROM clients')) {
            return [[{ agency_id: params[0] === 4501 ? 450 : 2 }]];
          }
          return [[]];
        })
      };
      const okRes = await verifyQaAuditorResourceScope(
        { originalUrl: '/api/clients/4501/demographics', query: {}, user: { id: 9001 } },
        { db: mainDb, clinicalDb: mainDb }
      );
      expect(okRes.ok).toBe(true);

      const deniedRes = await verifyQaAuditorResourceScope(
        { originalUrl: '/api/clients/9999/demographics', query: {}, user: { id: 9001 } },
        { db: mainDb, clinicalDb: mainDb }
      );
      expect(deniedRes.ok).toBe(false);
    });

    it('blocks inspecting a real (non-demo) employee or multi-agency provider by userId', async () => {
      const mainDb = {
        execute: vi.fn(async (sql, params) => {
          if (sql.includes('SELECT id, is_demo FROM users')) {
            return [[{ id: params[0], is_demo: params[0] === 1433 ? 1 : 0 }]];
          }
          if (sql.includes('FROM user_agencies')) {
            return [params[0] === 1433 ? [{ agency_id: 450 }] : [{ agency_id: 450 }, { agency_id: 2 }]];
          }
          return [[]];
        })
      };

      const syntheticOk = await verifyQaAuditorResourceScope(
        { originalUrl: '/api/payroll/users/1433/periods', query: {}, user: { id: 9001 } },
        { db: mainDb, clinicalDb: mainDb }
      );
      expect(syntheticOk.ok).toBe(true);

      const realEmployeeDenied = await verifyQaAuditorResourceScope(
        { originalUrl: '/api/payroll/users/77/periods', query: {}, user: { id: 9001 } },
        { db: mainDb, clinicalDb: mainDb }
      );
      expect(realEmployeeDenied.ok).toBe(false);
    });
  });

  describe('Hardened allowlist, response leak guard, and setup token redaction', () => {
    it('denies attachments, binary document views, kiosk credentials, debug logs, and external integration tokens', () => {
      const blocked = [
        '/api/clients/100/attachments/55',
        '/api/clients/100/filed-files',
        '/api/clients/100/documents/12/view',
        '/api/clients/100/medical-history/9/view',
        '/api/school-roi-documents/4/view',
        '/api/uploads/private-file.pdf',
        '/api/phi-documents/19',
        '/api/office-schedule/kiosk-users',
        '/api/office-schedule/kiosk-access',
        '/api/video-meetings/10/rtc-token',
        '/api/clinical-notes/external-lookup',
        '/api/clinical-notes/ehr-sync-health',
        '/api/clinical-notes/debug-events',
        '/api/payroll/10/export',
        '/api/clients/100/record-pdf'
      ];
      for (const p of blocked) {
        const res = qaAuditorRoutePolicy('GET', p);
        expect(res.allowed, `expected ${p} to be denied`).toBe(false);
      }
    });

    it('detects cross-agency records in nested JSON responses and blocks them in middleware res.json', async () => {
      expect(detectCrossAgencyResponseLeak({
        agencyId: 450,
        items: [{ id: 1, agency_id: 450 }, { id: 2, agencyId: 450 }]
      }, 450)).toEqual({ leaked: false });

      const leak = detectCrossAgencyResponseLeak({
        agencyId: 450,
        nested: { records: [{ id: 9, agency_id: 1 }] }
      }, 450);
      expect(leak.leaked).toBe(true);
      expect(leak.foreignAgencyId).toBe(1);

      const req = {
        method: 'GET',
        originalUrl: '/api/clients?agencyId=450',
        path: '/api/clients',
        headers: { authorization: 'Bearer auditor-jwt' },
        query: { agencyId: '450' },
        params: {},
        body: {},
        user: { id: 9001, role: 'qa_auditor' }
      };
      const res = makeRes();
      const next = vi.fn();
      await boundary.authenticated(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.headers['Cache-Control']).toContain('no-store');
      expect(res.headers['Referrer-Policy']).toBe('no-referrer');

      // Simulate controller accidentally returning a foreign agency record
      res.json({ items: [{ id: 99, agency_id: 2, name: 'Real Production Client' }] });
      expect(res.statusCode).toBe(403);
      expect(res.body?.error?.code).toBe('QA_AUDITOR_AGENCY_ISOLATION');
    });

    it('redacts setupToken and setupPath in sanitizeRequestBody', () => {
      const sanitized = sanitizeRequestBody({
        email: 'qa@example.com',
        setupToken: 'raw-secret-token',
        setupPath: '/initial-setup/raw-secret-token'
      });
      expect(sanitized.setupToken).toBe('[REDACTED]');
      expect(sanitized.setupPath).toBe('[REDACTED]');
    });
  });
});
