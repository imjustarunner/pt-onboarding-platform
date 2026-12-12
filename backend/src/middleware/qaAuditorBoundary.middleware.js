import jwt from 'jsonwebtoken';
import config from '../config/config.js';
import {
  loadQaAuditorIdentity,
  assertQaAuditorSingleAgencyMembership,
  verifyQaAuditorResourceScope,
  touchQaAuditorLastUsed,
  hasQaAuditorTargets
} from '../services/qaAuditorIdentity.service.js';
import {
  QA_AUDITOR_AGENCY_ID,
  QA_AUDITOR_ROLE,
  detectCrossAgencyResponseLeak,
  normalizeRequestPath,
  qaAuditorAgencyScopeMatches,
  qaAuditorCapabilities,
  qaAuditorRoutePolicy,
  qaAuditorTargetIds
} from '../utils/qaAuditorPolicy.js';

const writeMethod = (method) => !['GET', 'HEAD', 'OPTIONS'].includes(String(method || '').toUpperCase());
const protectedPath = (path) => /^\/(?:api|uploads)(?:\/|$)/.test(path);

function deny(res, { code = 'QA_AUDITOR_ROUTE_DENIED', message = 'This action is unavailable in QA Auditor read-only mode.', status = 403 } = {}) {
  return res.status(status).json({
    error: {
      code,
      message,
      readOnly: true,
      qaAuditor: true
    }
  });
}

function agencyProjection(identity) {
  const a = identity.agency || {};
  return {
    id: QA_AUDITOR_AGENCY_ID,
    name: a.name || identity.account?.agencyName || 'AuricWell QA Demo',
    slug: a.slug || identity.account?.agencySlug || 'auricwell-qa-demo',
    portal_url: a.portal_url || a.slug || 'auricwell-qa-demo',
    organization_type: a.organization_type || 'agency',
    color_palette: a.color_palette || null,
    logo_url: a.logo_url || null,
    logo_path: a.logo_path || null,
    feature_flags: a.feature_flags || null,
    is_active: 1,
    qaAuditorLocked: true
  };
}

function identityProjection(identity) {
  const scopes = identity.account?.scopes || {};
  return {
    id: identity.userId,
    role: QA_AUDITOR_ROLE,
    effectiveRole: QA_AUDITOR_ROLE,
    email: identity.email,
    first_name: identity.firstName,
    last_name: identity.lastName,
    firstName: identity.firstName,
    lastName: identity.lastName,
    is_active: true,
    isQaAuditor: true,
    qaAuditorReadOnly: true,
    agencyId: QA_AUDITOR_AGENCY_ID,
    scopedAgencyId: QA_AUDITOR_AGENCY_ID,
    qaAuditor: {
      accountId: identity.account?.id || null,
      agencyId: QA_AUDITOR_AGENCY_ID,
      agencyName: identity.agency?.name || identity.account?.agencyName || 'AuricWell QA Demo',
      agencySlug: identity.agency?.slug || identity.account?.agencySlug || 'auricwell-qa-demo',
      status: identity.account?.status || 'active',
      readOnly: true,
      scopes,
      grantedAt: identity.account?.grantedAt || null,
      expiresAt: identity.account?.expiresAt || null,
      lastUsedAt: identity.account?.lastUsedAt || null
    },
    capabilities: qaAuditorCapabilities(scopes),
    agencies: [agencyProjection(identity)],
    payrollAgencyIds: [],
    departmentAgencyIds: [],
    credentialingAgencyIds: [],
    billingAgencyIds: []
  };
}

export function createQaAuditorBoundary({
  lookup = loadQaAuditorIdentity,
  membership = assertQaAuditorSingleAgencyMembership,
  verifyResource = verifyQaAuditorResourceScope,
  touchUsage = touchQaAuditorLastUsed,
  targetLookup = hasQaAuditorTargets,
  verify = (token) => jwt.verify(token, config.jwt.secret, { ignoreExpiration: true })
} = {}) {
  const find = async (req, userId) => {
    const id = Number(userId);
    if (!Number.isSafeInteger(id) || id < 1) return null;
    if (req.qaAuditorIdentityCheckedFor === id) return req.qaAuditorIdentity || null;
    const identity = await lookup(id);
    req.qaAuditorIdentityCheckedFor = id;
    req.qaAuditorIdentity = identity;
    return identity;
  };

  const bind = (req, identity) => {
    const scopes = identity.account?.scopes || {};
    const caps = qaAuditorCapabilities(scopes);
    req.qaAuditorIdentity = identity;
    req.qaAuditor = {
      accountId: identity.account?.id || null,
      userId: identity.userId,
      agencyId: QA_AUDITOR_AGENCY_ID,
      agencyName: identity.agency?.name || 'AuricWell QA Demo',
      agencySlug: identity.agency?.slug || 'auricwell-qa-demo',
      scopes,
      expiresAt: identity.account?.expiresAt || null,
      readOnly: true
    };
    if (req.user) {
      req.user.role = QA_AUDITOR_ROLE;
      req.user.effectiveRole = QA_AUDITOR_ROLE;
      req.user.platformRole = QA_AUDITOR_ROLE;
      req.user.isQaAuditor = true;
      req.user.qaAuditorReadOnly = true;
      req.user.qaAuditor = req.qaAuditor;
      req.user.agencyId = QA_AUDITOR_AGENCY_ID;
      req.user.scopedAgencyId = QA_AUDITOR_AGENCY_ID;
      req.user.agencyIds = [QA_AUDITOR_AGENCY_ID];
      req.user.agencyScopeResolved = true;
      req.user.capabilities = caps;
    }
    req.userCapabilities = caps;
  };

  function pinReadOnlyAgency450Query(req) {
    if (!req.query || typeof req.query !== 'object') req.query = {};
    req.query.agencyId = String(QA_AUDITOR_AGENCY_ID);
    req.query.agency_id = String(QA_AUDITOR_AGENCY_ID);
    req.query.allAccessible = '0';
    req.query.all_agencies = '0';
    req.query.readOnly = '1';
    if (req.headers && typeof req.headers === 'object') {
      req.headers['x-agency-id'] = String(QA_AUDITOR_AGENCY_ID);
    }
  }

  function projectLogin(req, res) {
    if (req.qaAuditorLoginProjection || !/^\/api\/auth\/login$/.test(normalizeRequestPath(req.originalUrl || req.path))) {
      return;
    }
    req.qaAuditorLoginProjection = true;
    const original = res.json;
    res.json = function projectedJson(body) {
      if (!body?.user?.id) return original.call(this, body);
      const response = this;
      Promise.resolve(find(req, body.user.id))
        .then(async (identity) => {
          if (!identity) return original.call(response, body);
          if (!identity.enabled || !identity.account || !(await membership(identity.userId))) {
            return deny(response, {
              code: 'QA_AUDITOR_UNAVAILABLE',
              message: identity.unavailableReason || 'QA Auditor access is unavailable.'
            });
          }
          await touchUsage(identity.account.id, { isLogin: true });
          response.set?.('Cache-Control', 'no-store');
          const agency = agencyProjection(identity);
          return original.call(response, {
            ...body,
            user: identityProjection(identity),
            agencies: [agency]
          });
        })
        .catch(() => deny(response, {
          code: 'QA_AUDITOR_UNAVAILABLE',
          message: 'QA Auditor verification failed.',
          status: 503
        }));
      return response;
    };
  }

  function installResponseLeakGuard(req, res) {
    if (res.__qaAuditorResponseGuarded || typeof res.json !== 'function') return;
    res.__qaAuditorResponseGuarded = true;
    const originalJson = res.json.bind(res);
    res.json = function guardedJson(payload) {
      res.set?.('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.set?.('Pragma', 'no-cache');
      res.set?.('Referrer-Policy', 'no-referrer');
      const check = detectCrossAgencyResponseLeak(payload, QA_AUDITOR_AGENCY_ID);
      if (check.leaked) {
        return res.status(403), originalJson({
          error: {
            code: 'QA_AUDITOR_AGENCY_ISOLATION',
            message: 'Response blocked: cross-agency record detected outside AuricWell QA Demo (Agency ID 450).',
            readOnly: true,
            qaAuditor: true
          }
        });
      }
      return originalJson(payload);
    };
  }

  async function enforce(req, res, next, identity, { interceptIdentity = true, verifyResources = true } = {}) {
    bind(req, identity);
    res.set?.('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set?.('Pragma', 'no-cache');
    res.set?.('Referrer-Policy', 'no-referrer');

    const path = normalizeRequestPath(req.originalUrl || req.path);
    const decision = qaAuditorRoutePolicy(req.method, path, {
      ownUserId: identity.userId,
      scopes: identity.account?.scopes
    });

    if (!decision.allowed) {
      return deny(res, {
        code: decision.code || 'QA_AUDITOR_ROUTE_DENIED',
        message: decision.reason || 'This action is unavailable in QA Auditor read-only mode.'
      });
    }

    if (decision.kind === 'preflight') return next();

    if (decision.kind === 'login') {
      const login = String(req.body?.username || req.body?.email || '').trim().toLowerCase();
      return login && login === String(identity.email || '').toLowerCase()
        ? next()
        : deny(res, { code: 'QA_AUDITOR_ROUTE_DENIED', message: 'Sign out of the QA Auditor session before signing in as another user.' });
    }

    // Logout must always remain possible even after revocation/expiration.
    if (req.method === 'POST' && path === '/api/auth/logout') {
      return next();
    }

    if (!identity.enabled || !identity.account) {
      return deny(res, {
        code: 'QA_AUDITOR_UNAVAILABLE',
        message: identity.unavailableReason || 'QA Auditor access is unavailable.'
      });
    }

    if (!(await membership(identity.userId))) {
      return deny(res, {
        code: 'QA_AUDITOR_AGENCY_ISOLATION',
        message: 'QA Auditor account membership failed Agency 450 isolation verification.'
      });
    }

    if (!qaAuditorAgencyScopeMatches(req, QA_AUDITOR_AGENCY_ID)) {
      return deny(res, {
        code: 'QA_AUDITOR_AGENCY_MISMATCH',
        message: 'QA Auditor access is restricted exclusively to AuricWell QA Demo (Agency ID 450).'
      });
    }

    if (interceptIdentity && decision.kind === 'identity' && req.method === 'GET') {
      await touchUsage(identity.account.id, { isLogin: false });
      if (path === '/api/users/me/agencies') {
        return res.json([agencyProjection(identity)]);
      }
      return res.json(identityProjection(identity));
    }

    if (decision.kind === 'read' || decision.kind === 'shell') {
      pinReadOnlyAgency450Query(req);
      installResponseLeakGuard(req, res);
      if (verifyResources) {
        const scopeCheck = await verifyResource(req);
        if (!scopeCheck?.ok) {
          return deny(res, {
            code: 'QA_AUDITOR_AGENCY_MISMATCH',
            message: scopeCheck?.reason || 'Requested record is outside AuricWell QA Demo (Agency 450).'
          });
        }
      }
      await touchUsage(identity.account.id, { isLogin: false });
    }

    return next();
  }

  /**
   * Protects QA Auditor accounts from being modified, reassigned, or elevated
   * via ordinary user-management or agency-access-profile routes.
   * All QA Auditor lifecycle changes must go through /api/qa-auditor-accounts.
   */
  async function protectTargets(req, res, next) {
    const path = normalizeRequestPath(req.originalUrl || req.path);
    if (/^\/api\/qa-auditor-accounts(?:\/|$)/.test(path)) return next();

    const isQaRoleVal = (v) => typeof v === 'string' && v.trim().toLowerCase() === QA_AUDITOR_ROLE;
    if (writeMethod(req.method) && (isQaRoleVal(req.body?.role) || isQaRoleVal(req.body?.work_role))) {
      return deny(res, {
        code: 'QA_AUDITOR_MANAGEMENT_REQUIRED',
        message: 'QA Auditor accounts must be managed through the dedicated QA Auditor administration workflow.'
      });
    }

    if (!writeMethod(req.method)) return next();

    const ids = qaAuditorTargetIds(req);
    if (!ids.length) return next();

    const protectedTarget = await targetLookup(ids);
    if (protectedTarget) {
      return deny(res, {
        code: 'QA_AUDITOR_MANAGEMENT_REQUIRED',
        message: 'QA Auditor permissions are non-overridable and must be managed through QA Auditor administration.'
      });
    }
    return next();
  }

  async function authenticated(req, res, next) {
    try {
      if (!req.user?.id) return next();
      const identity = await find(req, req.user.id);
      if (identity) {
        return await enforce(req, res, next, identity, { interceptIdentity: true, verifyResources: true });
      }
      return await protectTargets(req, res, next);
    } catch {
      return deny(res, {
        code: 'QA_AUDITOR_UNAVAILABLE',
        message: 'QA Auditor authorization check failed.',
        status: 503
      });
    }
  }

  async function global(req, res, next) {
    const path = normalizeRequestPath(req.originalUrl || req.path);
    if (!protectedPath(path)) return next();
    try {
      projectLogin(req, res);
      const raw = [
        req.headers?.authorization,
        req.headers?.['x-user-authorization'],
        req.cookies?.authToken
      ].filter(Boolean);

      const claims = [];
      for (const item of raw) {
        try {
          const decoded = verify(String(item).replace(/^Bearer\s+/i, ''));
          if (decoded?.id) claims.push(decoded);
        } catch {
          // Normal authenticate() handles invalid/expired tokens.
        }
      }

      for (const claim of claims) {
        const identity = await find(req, claim.id);
        if (identity) {
          // Global boundary blocks disallowed routes/agencies early before any route runs;
          // authenticated() will perform full identity projection & resource verification.
          return await enforce(req, res, next, identity, { interceptIdentity: false, verifyResources: false });
        }
      }

      return claims.length ? await protectTargets(req, res, next) : next();
    } catch {
      return deny(res, {
        code: 'QA_AUDITOR_UNAVAILABLE',
        message: 'QA Auditor authorization check failed.',
        status: 503
      });
    }
  }

  return { authenticated, global, protectTargets };
}

const boundary = createQaAuditorBoundary();
export const qaAuditorBoundary = boundary.authenticated;
export const qaAuditorGlobalBoundary = boundary.global;
export const protectQaAuditorAccountTargets = boundary.protectTargets;
