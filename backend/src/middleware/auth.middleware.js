import { assertEmploymentNoticeAccess } from '../services/employmentNotice.service.js';
import { assertFullSuitePrincipal } from '../services/productIdentity.service.js';
import { enforceDependentPortalScope } from '../services/dependentPortalPolicy.service.js';
import { assertPasskeySession } from '../services/passkeys.service.js';
import { requireUnexpiredGuardianTestAccess } from '../services/guardianTestAccess.service.js';
import { assertHireStaffAccess } from '../services/hireStaffAccess.service.js';
import jwt from 'jsonwebtoken';
import config from '../config/config.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import { getUserCapabilities, buildAgencyAccessCaps } from '../utils/capabilities.js';
import { scopeAgencyRequest } from './agencyAccessProfiles.middleware.js';
import { runWithAgencyAccess } from '../utils/agencyAccessContext.js';
import { isSupervisorActor, supervisorHasSuperviseeInSchool } from '../utils/supervisorSchoolAccess.js';
import { canUserManageClub, getUserClubMembership, inferLegacyClubRole } from '../utils/sscClubAccess.js';
import { hasTenantAccess } from '../utils/meDashboardTenantScope.js';
import { getSessionSecurity, sessionRouteAllowed, invalidateSessionPolicyCache, sessionSecurityKey } from '../services/sessionSecurity.service.js';
import { enforceAccountSecurity } from './accountSecurity.middleware.js';
import { enforceSchoolCareBridgeScope } from './schoolCareBridgeScope.middleware.js';
import { recordAccountSession } from '../services/personalSessionHistory.service.js';
import { assistantBoundary } from './assistantBoundary.middleware.js';
import { qaAuditorBoundary } from './qaAuditorBoundary.middleware.js';
import { isQaAuditorIdentity, QA_AUDITOR_AGENCY_ID, QA_AUDITOR_ROLE } from '../utils/qaAuditorPolicy.js';
import { isIndependentPracticeOwner } from '../utils/independentPracticeOwner.js';
import {assertNonclinicalWorkspaceBoundary} from './nonclinicalWorkspace.middleware.js';
import plotlineCompanyPolicy from '../services/plotlineCompanyPolicy.service.js';
import { isPerfInstrumentationEnabled, perfCollector } from './perfInstrumentation.js';
import { beginAuthPerfPhase } from '../utils/requestPerf.js';

const PROVIDER_LIKE_ROLES_MIDDLEWARE = new Set([
  'provider', 'provider_plus', 'intern', 'intern_plus', 'clinical_practice_assistant'
]);

// Explicit management routes can live beside anonymous public reads. This
// server-only marker prevents the public-path shortcut from skipping their auth.
const protectedPublicRequest = Symbol('protected-public-request');
export const authenticateRequired = (req, res, next) => {
  req[protectedPublicRequest] = true;
  return authenticate(req, res, next);
};

const finishAuthentication = async (req,res,next) => {
  try { await scopeAgencyRequest(req); }
  catch (error) { return next(error); }
  try { await plotlineCompanyPolicy.assertRequest(req); }
  catch(error){if(error.status)return res.status(error.status).json({error:{code:error.code,message:error.message}});return next(error);}
  try { await assertNonclinicalWorkspaceBoundary(req); }
  catch(error){if(error.status)return res.status(error.status).json({error:{code:error.code,message:error.message}});return next(error);}
  return runWithAgencyAccess(req.user?.scopedAgencyId, () => assistantBoundary(req,res,error => error ? next(error) : qaAuditorBoundary(req,res,error => error ? next(error) : requireUnexpiredGuardianTestAccess(req,res,error => error ? next(error) : enforceDependentPortalScope(req,res,error => error ? next(error) : enforceSchoolCareBridgeScope(req,res,error => error ? next(error) : enforceAccountSecurity(req,res,next)))))), {userId:req.user?.id,access:req.user?.agencyAccess});
};

/** Normalize role strings for authorization (JWT quirks / legacy variants). */
function normalizeAuthRole(role) {
  let r = String(role || '').toLowerCase().trim();
  if (r === 'superadmin' || r === 'super-admin' || r === 'super admin') r = 'super_admin';
  return r;
}

function isBackofficeAdminRole(role) {
  const r = normalizeAuthRole(role);
  return r === 'admin' || r === 'super_admin' || r === 'support';
}

/**
 * Resolves req.user.effectiveRole based on the X-Agency-Id request header.
 *
 * - Affiliation agency (club context): effectiveRole = user_agencies.club_role,
 *   falling back to inferLegacyClubRole(users.role).
 * - Work agency context: effectiveRole = users.work_role (if club_manager), else users.role.
 * - No header / no user id: effectiveRole = users.role (unchanged behaviour).
 *
 * Errors are swallowed so a DB hiccup never blocks a request.
 */
async function resolveEffectiveRole(req) {
  if (!req.user) return;
  if (req.assistantIdentity) {
    req.user.role = 'assistant';
    req.user.effectiveRole = 'assistant';
    return;
  }
  if (req.qaAuditorIdentity || isQaAuditorIdentity(req.user)) {
    req.user.role = QA_AUDITOR_ROLE;
    req.user.effectiveRole = QA_AUDITOR_ROLE;
    req.user.agencyId = QA_AUDITOR_AGENCY_ID;
    return;
  }

  // Window-scoped / allowlist demo JWTs already carry the intended role — do not
  // remap from DB club/work roles or the demo view collapses back to super_admin.
  if (req.user.demoMode === true) {
    req.user.effectiveRole = req.user.role;
    return;
  }

  const agencyIdHeader = req.headers['x-agency-id'];
  const agencyId = agencyIdHeader ? parseInt(agencyIdHeader, 10) : NaN;

  if (!agencyId || isNaN(agencyId) || !req.user.id) {
    req.user.effectiveRole = req.user.role;
    return;
  }

  try {
    const agency = await Agency.findById(agencyId);
    req.__resolvedAgency = { id: agencyId, agency };
    const orgType = String(agency?.organization_type || '').toLowerCase();

    if (orgType === 'affiliation') {
      const membership = await getUserClubMembership(req.user.id, agencyId);
      req.user.effectiveRole = membership?.club_role ?? inferLegacyClubRole(req.user.role);
    } else {
      if (req.user.role === 'club_manager') {
        const dbUser = (req.__authSnapshot?.user && Number(req.__authSnapshot.user.id) === Number(req.user.id))
          ? req.__authSnapshot.user
          : await User.findById(req.user.id);
        req.user.effectiveRole = dbUser?.work_role ?? 'provider';
      } else {
        req.user.effectiveRole = req.user.role;
      }
    }
  } catch (err) {
    console.warn('[auth] Could not resolve effectiveRole:', err.message);
    req.user.effectiveRole = req.user.role;
  }
}

/** Platform admins or Summit club managers (e.g. icon upload scoped to a club). */
export const requireBackofficeAdminOrClubManager = (req, res, next) => {
  if (!req.user) {
    return res.status(403).json({ error: { message: 'Admin access required' } });
  }
  if (isBackofficeAdminRole(req.user.role)) {
    return next();
  }
  if (normalizeAuthRole(req.user.role) === 'club_manager') {
    return next();
  }
  return res.status(403).json({ error: { message: 'Admin access required' } });
};

async function loadPerRequestAuthSnapshot(decoded, token) {
  const userId = Number(decoded?.id);
  if (!Number.isSafeInteger(userId) || userId < 1 || decoded?.type === 'approved_employee' || isNonUserStationToken(decoded)) {
    return null;
  }
  const sessionKey = sessionSecurityKey(decoded, token);
  try {
    const [rows] = await pool.execute(
      `SELECT
         u.id, u.role, u.work_role, u.status, u.is_active, u.is_archived,
         u.identity_product, u.is_hourly_worker, u.email,
         u.password_changed_at, u.temporary_password_set_at,
         u.login_is_group_email, u.passwordless_token_purpose, u.completed_at,
         u.work_email, u.sso_password_override,
         (u.password_hash IS NOT NULL AND u.password_hash <> '') AS app_password_ready,
         r.reject_issued_before,
         ass.session_key AS ass_session_key, ass.user_id AS ass_user_id,
         ass.last_activity_at AS ass_last_activity_at, ass.locked_at AS ass_locked_at,
         ass.revoked_at AS ass_revoked_at, ass.absolute_expires_at AS ass_absolute_expires_at,
         ass.failed_pin_attempts AS ass_failed_pin_attempts, ass.end_reason AS ass_end_reason,
         ass.session_ref AS ass_session_ref, ass.started_at AS ass_started_at, ass.ip_source AS ass_ip_source,
         m.enabled_at AS mfa_enabled_at, m.factor_version AS mfa_factor_version,
         ams.verified_at AS mfa_verified_at, ams.factor_version AS mfa_session_version, ams.device_id AS mfa_device_id,
         amd.revoked_at AS mfa_device_revoked_at, amd.expires_at AS mfa_device_expires_at
       FROM users u
       LEFT JOIN user_auth_revocations r ON r.user_id = u.id
       LEFT JOIN auth_session_security ass ON ass.session_key = ?
       LEFT JOIN account_mfa m ON m.user_id = u.id
       LEFT JOIN account_mfa_sessions ams ON ams.user_id = u.id AND ams.session_key = ?
       LEFT JOIN account_mfa_devices amd ON amd.id = ams.device_id AND amd.user_id = u.id
       WHERE u.id = ?
       LIMIT 1`,
      [sessionKey, sessionKey, userId]
    );
    const row = rows?.[0];
    if (!row) return null;
    const user = {
      id: row.id,
      role: row.role,
      work_role: row.work_role,
      status: row.status,
      is_active: row.is_active,
      is_archived: row.is_archived,
      identity_product: row.identity_product,
      is_hourly_worker: row.is_hourly_worker,
      email: row.email,
      password_changed_at: row.password_changed_at,
      temporary_password_set_at: row.temporary_password_set_at,
      login_is_group_email: row.login_is_group_email,
      passwordless_token_purpose: row.passwordless_token_purpose,
      completed_at: row.completed_at,
      work_email: row.work_email,
      sso_password_override: row.sso_password_override,
      app_password_ready: row.app_password_ready
    };
    const sessionRow = row.ass_session_key ? {
      session_key: row.ass_session_key,
      user_id: row.ass_user_id,
      last_activity_at: row.ass_last_activity_at,
      locked_at: row.ass_locked_at,
      revoked_at: row.ass_revoked_at,
      absolute_expires_at: row.ass_absolute_expires_at,
      failed_pin_attempts: row.ass_failed_pin_attempts,
      end_reason: row.ass_end_reason,
      session_ref: row.ass_session_ref,
      started_at: row.ass_started_at,
      ip_source: row.ass_ip_source
    } : undefined;
    const mfaRow = {
      role: row.role,
      email: row.email,
      password_changed_at: row.password_changed_at,
      temporary_password_set_at: row.temporary_password_set_at,
      enabled_at: row.mfa_enabled_at,
      factor_version: row.mfa_factor_version,
      verified_at: row.mfa_verified_at,
      session_version: row.mfa_session_version,
      device_id: row.mfa_device_id,
      device_revoked_at: row.mfa_device_revoked_at,
      device_expires_at: row.mfa_device_expires_at,
      reject_issued_before: row.reject_issued_before
    };
    return {
      user,
      sessionKey,
      reject_issued_before: row.reject_issued_before ?? null,
      is_hourly_worker: row.is_hourly_worker,
      sessionRow,
      mfaRow
    };
  } catch (error) {
    if (error?.code === 'ER_BAD_FIELD_ERROR' || error?.code === 'ER_NO_SUCH_TABLE') {
      return null;
    }
    return null;
  }
}

export const authenticate = async (req, res, next) => {
  const perfAuth0 = isPerfInstrumentationEnabled() ? performance.now() : 0;
  let endAuthPerf = () => {};
  const doneNext = (err) => {
    endAuthPerf();
    if (perfAuth0) {
      const dt = performance.now() - perfAuth0;
      perfCollector.recordPhase('authMiddlewareMs', dt);
      if (req.__perfTiming) req.__perfTiming.authMs += dt;
    }
    return next(err);
  };
  try {
    // Public endpoints (no auth) - never block these with session auth.
    // Note: Some environments may inadvertently wrap `/api/public/*` with `authenticate`.
    const requestPath = String(req.originalUrl || req.path || '').split('?')[0];
    // Primary family devices reuse family controllers, never full-suite tokens.
    // This branch precedes cookie/bearer parsing so a stale staff cookie cannot
    // replace the family principal. All normal account/dependent guards still run.
    if(req.get?.('X-Auricwell-Family')==='1'){
      const {mobileFamilyPrincipal}=await import('../services/mobile/familyAuthentication.service.js');
      Object.assign(req,await mobileFamilyPrincipal(req));
      res.set('Cache-Control','no-store');return finishAuthentication(req,res,next);
    }

    if (requestPath.startsWith('/api/public/') && !req[protectedPublicRequest]) {
      // Join landing save is mounted under /api/public but must authenticate.
      const isJoinLandingWrite = req.method === 'PATCH'
        && /\/api\/public\/adaptive-intake\/[^/]+\/landing\/?$/.test(requestPath);
      const isPublicSupportSettingsWrite = req.method === 'PATCH'
        && /\/api\/public\/agency-support\/[^/]+\/settings\/?$/.test(requestPath);
      const isSharePreviewWrite = (req.method === 'POST' || req.method === 'DELETE')
        && /\/api\/public\/share-preview\/[^/]+\/image\/?$/.test(requestPath);
      if (!isJoinLandingWrite && !isPublicSupportSettingsWrite && !isSharePreviewWrite) {
        return next();
      }
    }
    // Provider-First Welcome Kiosk public endpoints (no auth required)
    if (
      req.method === 'GET' &&
      /^\/api\/kiosk\/[^/]+\/(providers-today|office-directory)\/?$/.test(requestPath)
    ) {
      return next();
    }
    if (
      req.method === 'GET' &&
      /^\/api\/kiosk\/[^/]+\/providers\/[^/]+\/slots-today\/?$/.test(requestPath)
    ) {
      return next();
    }
    if (
      req.method === 'GET' &&
      /^\/api\/kiosk\/[^/]+\/available-rooms\/?$/.test(requestPath)
    ) {
      return next();
    }
    if (
      req.method === 'POST' &&
      /^\/api\/kiosk\/[^/]+\/reserve-by-pin\/?$/.test(requestPath)
    ) {
      return next();
    }
    // Other public kiosk endpoints (check-in, questionnaires, slots)
    if (/^\/api\/kiosk\/[^/]+\/(checkin|questionnaires|events|identify-by-pin|providers|available-rooms)(?:\/|$)/.test(requestPath)) {
      return next();
    }
    if (requestPath.startsWith('/api/public-intake') && !requestPath.includes('/approve')) {
      return next();
    }
    if (requestPath.includes('/verify-club-manager-email')) {
      return next();
    }
    // Summit Stats Team Challenge public endpoints.
    if (req.method === 'GET' && /^\/api\/summit-stats\/clubs\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'GET' && /^\/api\/summit-stats\/clubs\/[^/]+\/public\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'GET' && /^\/api\/summit-stats\/clubs\/[^/]+\/members\/directory\/public\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'GET' && /^\/api\/summit-stats\/clubs\/invite\/[^/]+\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'POST' && /^\/api\/summit-stats\/application-email-status\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'POST' && /^\/api\/summit-stats\/clubs\/[^/]+\/apply-form\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'POST' && /^\/api\/summit-stats\/clubs\/invite\/[^/]+\/apply\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'POST' && /^\/api\/summit-stats\/clubs\/[^/]+\/request-invite\/?$/.test(requestPath)) {
      return next();
    }
    // Fonts are used on public login/portal pages.
    if (requestPath.startsWith('/api/fonts/public') || requestPath.startsWith('/api/fonts/families')) {
      return next();
    }
    // Pre-hire candidate portal — token-based auth handled by prehirePortalAuth middleware.
    if (requestPath.startsWith('/api/prehire-portal/')) {
      return next();
    }
    // Quick View: token landing/unlock are public; scoped data uses X-Quick-View-Session
    // (requireQuickViewSession). /me/* still requires normal login auth.
    if (
      requestPath.startsWith('/api/quick-view/')
      && !requestPath.startsWith('/api/quick-view/me')
    ) {
      return next();
    }
    // Public join-link resolvers (mounted after catch-all /api routers that call authenticate).
    if (req.method === 'GET' && /^\/api\/supervision\/join-info\/[^/]+\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'GET' && /^\/api\/supervision\/guest-join\/[^/]+\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'GET' && /^\/api\/supervision\/guest-admission\/[^/]+\/?$/.test(requestPath)) {
      return next();
    }
    if (
      (req.method === 'GET' || req.method === 'POST')
      && /^\/api\/supervision\/guest-activity\/[^/]+\/?$/.test(requestPath)
    ) {
      return next();
    }
    if (req.method === 'POST' && /^\/api\/supervision\/guest-transcript\/[^/]+\/?$/.test(requestPath)) {
      return next();
    }
    // Personal invitation credentials are validated by the supervision router.
    // Normal cookie/Bearer heartbeats must populate req.user, not skip auth.
    if (req.method === 'POST' && /^\/api\/supervision\/sessions\/[^/]+\/join-presence\/?$/.test(requestPath)
      && req.headers['x-supervision-access']) {
      return next();
    }
    if (req.method === 'GET' && /^\/api\/team-meetings\/join-info\/[^/]+\/?$/.test(requestPath)) {
      return next();
    }
    if (req.method === 'POST' && /^\/api\/team-meetings\/[^/]+\/join-presence\/?$/.test(requestPath)) {
      return next();
    }

    // Prefer Authorization Bearer when present (Capacitor + window-scoped demo launches).
    // Cookie alone still works for normal browser sessions without a stored token.
    endAuthPerf = beginAuthPerfPhase();
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.substring(7)
      : null;
    const token = bearer || req.cookies?.authToken || null;
    
    if (!token) {
      return res.status(401).json({ error: { message: 'No token provided' } });
    }

    const decoded = jwt.verify(token, config.jwt.secret);
    const authSnapshot = await loadPerRequestAuthSnapshot(decoded, token);
    if (authSnapshot) req.__authSnapshot = authSnapshot;
    const gateChecks = await Promise.allSettled([
      assertFullSuitePrincipal(decoded, pool, { preloadedUser: authSnapshot?.user }),
      assertHireStaffAccess(decoded, { preloadedUser: authSnapshot?.user }),
      assertPasskeySession(decoded)
    ]);
    for (const check of gateChecks) {
      if (check.status === 'rejected') throw check.reason;
    }
    req.authClaims = decoded;
    await req.auditIdentify?.(decoded);
    res.set('Cache-Control', 'no-store');
    if (['/api/auth/session-lock-config', '/api/auth/verify-session-pin'].includes(requestPath) || (requestPath === '/api/auth/session-activity' && req.body?.action === 'resume')) invalidateSessionPolicyCache(decoded.id || decoded.email);
    // Validate deadlines even when no browser timer/heartbeat has run.
    if (req.sessionSecurity === undefined) {
      req.sessionSecurity = await getSessionSecurity(decoded, token, authSnapshot ? { preloaded: authSnapshot } : undefined);
    }
    if (!req.sessionSecurity?.metadataRecorded) await recordAccountSession(decoded, req);
    if (!sessionRouteAllowed(req.sessionSecurity, req.method, requestPath)) {
      const expired = req.sessionSecurity.state.phase === 'expired';
      return res.status(expired ? 401 : 423).json({
        error: { code: expired ? 'SESSION_EXPIRED' : 'SESSION_LOCKED', message: expired ? 'Your session ended. Sign in again.' : 'Unlock your session to continue.' },
        session: req.sessionSecurity.state, policy: req.sessionSecurity.policy
      });
    }
    
    await assertEmploymentNoticeAccess(decoded, { existingSession: true });

    // Handle approved employee tokens — agency context already embedded in JWT claims.
    if (decoded.type === 'approved_employee') {
      req.user = {
        email: decoded.email,
        role: 'approved_employee',
        effectiveRole: 'approved_employee',
        type: decoded.type || 'approved_employee',
        agencyId: decoded.agencyId,
        agencyIds: decoded.agencyIds || (decoded.agencyId ? [decoded.agencyId] : [])
      };
      return finishAuthentication(req, res, doneNext);
    }
    
    // Backward compatibility: older passwordless tokens may include type='passwordless'.
    // These are still normal users-table accounts and MUST retain decoded.id/role.
    if (decoded.type === 'passwordless') {
      if (!decoded.id) {
        return res.status(401).json({ error: { message: 'Invalid token' } });
      }
      req.user = {
        id: decoded.id,
        email: decoded.email,
        role: decoded.role,
        type: 'passwordless',
        agencyId: decoded.agencyId,
        sessionId: decoded.sessionId || null,
        demoMode: decoded.demoMode === true,
        demoRealRole: decoded.demoRealRole || null
      };
      await resolveEffectiveRole(req);
      await req.auditIdentify?.(req.user);
      return finishAuthentication(req, res, doneNext);
    }

    // Regular user tokens - support both email and username for login
    // The token contains email field which may be username or email
    req.user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role,
      type: decoded.type || 'regular',
      agencyId: decoded.agencyId,
      sessionId: decoded.sessionId || null,
      demoMode: decoded.demoMode === true,
      demoRealRole: decoded.demoRealRole || null,
      testAccountSwitch: decoded.testAccountSwitch === true,
      switchedFromUserId: decoded.switchedFromUserId || null
    };
    await resolveEffectiveRole(req);
    await req.auditIdentify?.(req.user);
    return finishAuthentication(req, res, doneNext);
  } catch (error) {
    endAuthPerf();
    if (['ACCOUNT_DISABLED', 'ACCOUNT_UNAVAILABLE'].includes(error.code)) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    if (error.code === 'HIRE_ACTIVATION_REQUIRED') return res.status(403).json({ error: { code: error.code, message: error.message, usePortalLink: true } });
    if (error.code?.startsWith('SESSION_')) return res.status(error.status || 503).json({ error: { code: error.code, message: error.message } });
    if (!['TokenExpiredError', 'JsonWebTokenError', 'NotBeforeError'].includes(error.name)) return doneNext(error);
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: { message: 'Token expired' } });
    }
    return res.status(401).json({ error: { message: 'Invalid token' } });
  } finally {
    endAuthPerf();
  }
};

/** Station / kiosk JWTs share the app secret but are not user sessions. */
function isNonUserStationToken(decoded) {
  const t = String(decoded?.type || '').toLowerCase();
  return (
    t === 'school_events_kiosk' ||
    t === 'event_day_kiosk' ||
    t === 'program_event_kiosk' ||
    t === 'skill_builders_kiosk' ||
    t === 'kiosk'
  );
}

function applyOptionalUserFromDecoded(req, decoded) {
  if (!decoded || isNonUserStationToken(decoded)) return false;

  if (decoded.type === 'approved_employee') {
    req.user = {
      email: decoded.email,
      role: 'approved_employee',
      type: decoded.type || 'approved_employee',
      agencyId: decoded.agencyId,
      agencyIds: decoded.agencyIds || (decoded.agencyId ? [decoded.agencyId] : [])
    };
    return true;
  }

  if (decoded.type === 'passwordless') {
    if (!decoded.id) return false;
    req.user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role,
      type: 'passwordless',
      agencyId: decoded.agencyId,
      sessionId: decoded.sessionId || null,
      demoMode: decoded.demoMode === true,
      demoRealRole: decoded.demoRealRole || null
    };
    return true;
  }

  // Regular user JWTs usually omit type or use "regular".
  if (decoded.id == null && !decoded.email) return false;
  req.user = {
    id: decoded.id,
    email: decoded.email,
    role: decoded.role,
    type: decoded.type || 'regular',
    agencyId: decoded.agencyId,
    sessionId: decoded.sessionId || null,
    demoMode: decoded.demoMode === true,
    demoRealRole: decoded.demoRealRole || null,
    testAccountSwitch: decoded.testAccountSwitch === true,
    switchedFromUserId: decoded.switchedFromUserId || null
  };
  return true;
}

// Like authenticate(), but does not fail the request when no token is present.
// Useful for endpoints that support alternative auth (ex: a one-time ops token).
// When Authorization is a station/kiosk JWT, fall through to cookie / X-User-Authorization
// so logged-in admins still get req.user (e.g. school-events kiosk agenda mode).
export const authenticateOptional = async (req, res, next) => {
  try {
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.substring(7)
      : null;
    const xUserRaw = String(req.headers['x-user-authorization'] || '').trim();
    const xUser = xUserRaw.startsWith('Bearer ') ? xUserRaw.substring(7).trim() : (xUserRaw || null);
    const cookieToken = req.cookies?.authToken || null;

    const candidates = [bearer, xUser, cookieToken].filter(Boolean);
    for (const token of candidates) {
      try {
        const decoded = jwt.verify(token, config.jwt.secret);
        const gateChecks = await Promise.allSettled([
          assertFullSuitePrincipal(decoded),
          assertHireStaffAccess(decoded),
          assertPasskeySession(decoded)
        ]);
        for (const check of gateChecks) {
          if (check.status === 'rejected') throw check.reason;
        }
        if (applyOptionalUserFromDecoded(req, decoded)) {
          await req.auditIdentify?.(decoded);
          req.sessionSecurity = await getSessionSecurity(decoded, token);
          if (req.sessionSecurity && req.sessionSecurity.state.phase !== 'active') {
            delete req.user;
            return res.status(req.sessionSecurity.state.phase === 'expired' ? 401 : 423).json({
              error: { code: req.sessionSecurity.state.phase === 'expired' ? 'SESSION_EXPIRED' : 'SESSION_LOCKED', message: 'Unlock your session or sign in again.' },
              session: req.sessionSecurity.state, policy: req.sessionSecurity.policy
            });
          }
          await assertEmploymentNoticeAccess(decoded, { existingSession: true });
          req.authClaims = decoded;
          if (!req.sessionSecurity?.metadataRecorded) await recordAccountSession(decoded, req);
          return finishAuthentication(req, res, next);
        }
      } catch (error) {
        if (!['TokenExpiredError', 'JsonWebTokenError', 'NotBeforeError'].includes(error.name)) return next(error);
        delete req.user;
        // try next candidate
      }
    }
    return next();
  } catch (error) {
    if (error.code === 'EVIDENCE_UNAVAILABLE') return next(error);
    // If token is invalid/expired, treat as unauthenticated.
    return next();
  }
};

export const requireAdmin = async (req, res, next) => {
  // Allow admin, super_admin, support, supervisors, CPAs, and provider_plus.
  // Check if user is a supervisor using boolean as source of truth
  const requestingUser = await User.findById(req.user.id);
  const isSupervisor = requestingUser && User.isSupervisor(requestingUser);
  
  if (req.user.role !== 'admin' && req.user.role !== 'super_admin' && req.user.role !== 'support' && 
      !isSupervisor && req.user.role !== 'clinical_practice_assistant' && req.user.role !== 'provider_plus' &&
      req.user.role !== 'club_manager') {
    return res.status(403).json({ error: { message: 'Admin access required' } });
  }
  next();
};

/**
 * Backoffice admin or clinical practice assistant.
 * Use for surfaces CPAs need (e.g. user lifecycle) without opening to supervisors/provider_plus.
 */
export const requireBackofficeAdminOrCpa = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const role = normalizeAuthRole(req.user.role);
    if (isBackofficeAdminRole(role) || role === 'clinical_practice_assistant') {
      return next();
    }
    if (req.user.agencyScopeResolved) return res.status(403).json({ error: { message: 'Access denied for this company' } });
    const uid = req.user.id;
    if (!uid) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const row = await User.findById(uid);
    const dbRole = normalizeAuthRole(row?.role);
    if (row && (isBackofficeAdminRole(dbRole) || dbRole === 'clinical_practice_assistant')) {
      return next();
    }
    return res.status(403).json({ error: { message: 'Admin access required' } });
  } catch (err) {
    console.error('requireBackofficeAdminOrCpa error:', err);
    return res.status(403).json({ error: { message: 'Admin access required' } });
  }
};

/**
 * Backoffice admin access only (no supervisors/CPAs).
 * Use this for actions that should be limited to true admins/support/super admins.
 *
 * Uses normalized role matching and, if the JWT role is not allowed, re-checks the
 * database row so promotions to admin/support take effect without forcing a new login.
 */
export const requireBackofficeAdmin = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    if (isBackofficeAdminRole(req.user.role)) {
      return next();
    }
    if (req.user.agencyScopeResolved) return res.status(403).json({ error: { message: 'Admin access required for this company' } });
    const uid = req.user.id;
    if (!uid) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const row = await User.findById(uid);
    if (row && isBackofficeAdminRole(row.role)) {
      return next();
    }
    return res.status(403).json({ error: { message: 'Admin access required' } });
  } catch (e) {
    next(e);
  }
};

/**
 * Backoffice admin OR Summit club manager updating their own affiliation (club) row.
 * Sets `req.agencyUpdateScope` to `full` (platform admins) or `club_branding` (club managers only).
 */
export const requireBackofficeAdminOrClubManagerForAgency = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    if (isBackofficeAdminRole(req.user.role)) {
      req.agencyUpdateScope = 'full';
      return next();
    }
    const uid = req.user.id;
    if (!uid) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    if (req.user?.agencyScopeResolved) return res.status(403).json({ error: { message: 'Access denied for this company' } });
    const row = await User.findById(uid);
    if (row && isBackofficeAdminRole(row.role)) {
      req.agencyUpdateScope = 'full';
      return next();
    }

    const agencyId = parseInt(req.params.id, 10);
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'Invalid agency id' } });
    }
    const agency = await Agency.findById(agencyId);
    if (!agency || String(agency.organization_type || '').toLowerCase() !== 'affiliation') {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const ok = await canUserManageClub({ user: req.user, clubId: agencyId });
    if (!ok) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    req.agencyUpdateScope = 'club_branding';
    return next();
  } catch (e) {
    next(e);
  }
};

/** Kiosk users only – used for kiosk-specific authenticated routes */
export const requireKioskUser = (req, res, next) => {
  if (String(req.user?.role || '').toLowerCase() !== 'kiosk') {
    return res.status(403).json({ error: { message: 'Kiosk access required' } });
  }
  next();
};

/**
 * Guardian list access: backoffice admin, supervisor with client access,
 * or assigned clinician (view). Mutations stay on requireBackofficeAdmin routes.
 */
export const requireGuardianListAccess = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    const Client = (await import('../models/Client.model.js')).default;
    const client = await Client.findById(clientId);
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    const { resolveClientRecordAccess } = await import('../services/clientRecordAccess.service.js');
    const access = await resolveClientRecordAccess({
      userId: req.user.id,
      role: req.user.role,
      clientId,
      client
    });
    if (access.ok && (access.isAssignedClinician || ['admin', 'super_admin', 'support'].includes(req.user.role) || (req.qaAuditor && ['GET', 'HEAD'].includes(String(req.method || '').toUpperCase()) && Number(client.agency_id) === QA_AUDITOR_AGENCY_ID))) {
      return next();
    }

    const requestingUser = await User.findById(req.user.id);
    const isSupervisor = requestingUser && User.isSupervisor(requestingUser);
    if (!isSupervisor) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const { supervisorCanAccessClient } = await import('../utils/supervisorSchoolAccess.js');
    const allowed = await supervisorCanAccessClient({ supervisorUserId: req.user.id, client });
    if (!allowed) return res.status(403).json({ error: { message: 'You do not have access to this client' } });
    next();
  } catch (e) {
    next(e);
  }
};

export const requireSuperAdmin = (req, res, next) => {
  if (normalizeAuthRole(req.user?.role) !== 'super_admin') {
    return res.status(403).json({ error: { message: 'Super admin access required' } });
  }
  next();
};

// Allow either a super_admin session OR a configured ops token header.
// Header: X-Admin-Actions-Token: <token>
export const requireSuperAdminOrAdminActionsToken = (req, res, next) => {
  if (req.user?.role === 'super_admin') return next();
  const token = String(req.headers['x-admin-actions-token'] || '').trim();
  const expected = String(process.env.ADMIN_ACTIONS_TOKEN || '').trim();
  if (expected && token && token === expected) return next();
  return res.status(403).json({ error: { message: 'Super admin access required' } });
};

/**
 * Require one or more capabilities on the authenticated user.
 * Capabilities are derived server-side from the user record (source of truth).
 *
 * Usage:
 *   router.get('/x', authenticate, requireCapability('canSignDocuments'), handler)
 *   router.get('/y', authenticate, requireCapability(['canViewTraining','canAccessPlatform']), handler)
 */
export const requireCapability = (required) => {
  const requiredList = Array.isArray(required) ? required : [required];
  return async (req, res, next) => {
    try {
      // Approved employee tokens do not have a users-table record.
      let userForCaps = null;
      if (req.user?.role === 'approved_employee') {
        userForCaps = { role: 'approved_employee', status: 'ACTIVE_EMPLOYEE', type: req.user.type || 'approved_employee' };
      } else {
        userForCaps = await User.findById(req.user.id);
      }

      if (req.user?.agencyAccess) userForCaps = { ...userForCaps, role: req.user.role,
        ...req.user.agencyAccess.permissions, agencyAccess: req.user.agencyAccess };
      let caps = getUserCapabilities(userForCaps, { effectiveRole: req.user?.effectiveRole });

      // canManagePayroll, canAccessBudgetManagement, canManageCredentialing, canManageMedicalBilling require async resolution from user_agencies
      const needsPayrollCaps = requiredList.some((k) => k === 'canManagePayroll' || k === 'canAccessBudgetManagement');
      const needsCredentialingCap = requiredList.some((k) => k === 'canManageCredentialing');
      const needsBillingCap = requiredList.some((k) => k === 'canManageMedicalBilling');
      if ((needsPayrollCaps || needsCredentialingCap || needsBillingCap) && userForCaps?.id) {
        const agencyAccessCaps = await buildAgencyAccessCaps(userForCaps, {
          effectiveRole: req.user?.effectiveRole || userForCaps.role
        });
        caps = {
          ...caps,
          ...(needsPayrollCaps
            ? {
                canManagePayroll: agencyAccessCaps.capabilities.canManagePayroll,
                canAccessBudgetManagement: agencyAccessCaps.capabilities.canAccessBudgetManagement
              }
            : {}),
          ...(needsCredentialingCap
            ? { canManageCredentialing: agencyAccessCaps.capabilities.canManageCredentialing }
            : {}),
          ...(needsBillingCap
            ? { canManageMedicalBilling: agencyAccessCaps.capabilities.canManageMedicalBilling }
            : {})
        };
      }

      req.userCapabilities = caps;

      const ok = requiredList.every((k) => !!caps?.[k]);
      if (!ok) {
        return res.status(403).json({ error: { message: 'Access denied' } });
      }

      next();
    } catch (e) {
      next(e);
    }
  };
};

function isAgencyOperationsLeadRole(role) {
  const r = normalizeAuthRole(role);
  return (
    r === 'clinical_practice_assistant' ||
    r === 'provider_plus' ||
    r === 'provider+' ||
    r === 'provider-plus' ||
    r === 'provider plus'
  );
}

function isAgencyBackofficeStaffRole(role) {
  const r = normalizeAuthRole(role);
  return r === 'admin' || r === 'support' || r === 'staff';
}

async function resolveAgencyActorRole(req) {
  const candidates = [
    normalizeAuthRole(req.user?.effectiveRole),
    normalizeAuthRole(req.user?.role),
  ];
  for (const r of candidates) {
    if (!r) continue;
    if (r === 'super_admin' || isBackofficeAdminRole(r) || isAgencyBackofficeStaffRole(r)) return r;
    if (isAgencyOperationsLeadRole(r)) {
      return r === 'clinical_practice_assistant' ? 'clinical_practice_assistant' : 'provider_plus';
    }
  }

  if (req.user?.agencyScopeResolved) return normalizeAuthRole(req.user.effectiveRole);
  const uid = req.user?.id;
  if (!uid) return normalizeAuthRole(req.user?.role);

  try {
    const row = await User.findById(uid);
    const dbRole = normalizeAuthRole(row?.role);
    if (dbRole) return dbRole;
  } catch {
    // ignore
  }
  return normalizeAuthRole(req.user?.role);
}

async function userBelongsToAgency(userId, agencyId) {
  const aid = parseInt(agencyId, 10);
  if (!userId || !Number.isFinite(aid) || aid <= 0) return false;

  const userAgencies = await User.getAgencies(userId);
  const memberIds = new Set(
    (userAgencies || [])
      .map((a) => parseInt(a.id, 10))
      .filter((n) => Number.isFinite(n) && n > 0)
  );
  if (memberIds.has(aid)) return true;

  try {
    const agency = await Agency.findById(aid);
    if (!agency) return false;

    const parentId = parseInt(agency.parent_id, 10);
    if (Number.isFinite(parentId) && parentId > 0 && memberIds.has(parentId)) return true;

    const orgType = String(agency.organization_type || '').toLowerCase();
    if (['school', 'program', 'learning'].includes(orgType)) {
      const [rows] = await pool.execute(
        `SELECT agency_id FROM agency_schools
         WHERE school_organization_id = ? AND is_active = TRUE
         LIMIT 1`,
        [aid]
      );
      const linkedParent = parseInt(rows?.[0]?.agency_id, 10);
      if (Number.isFinite(linkedParent) && linkedParent > 0 && memberIds.has(linkedParent)) return true;
    }
  } catch (err) {
    console.warn('[auth] userBelongsToAgency lookup failed:', err?.message || err);
  }

  return false;
}

export const requireAgencyAdmin = async (req, res, next) => {
  try {
    // Super Admin has access to all agencies
    if (req.user.role === 'super_admin') {
      return next();
    }

    const agencyId = req.params.agencyId || req.body.agencyId || req.query.agencyId;
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'Agency ID required' } });
    }
    const aid = parseInt(agencyId, 10);

    // A provider may own an independent business while remaining a provider at
    // another employer. Ownership grants administration only in that business.
    if (await isIndependentPracticeOwner(req.user.id, aid)) return next();

    // Summit club managers: same billing/admin actions for their club agency
    if (normalizeAuthRole(req.user.role) === 'club_manager') {
      const ok = await canUserManageClub({ user: req.user, clubId: aid });
      if (ok) return next();
      return res.status(403).json({ error: { message: 'You do not have admin access to this agency' } });
    }

    // Must be admin/support/staff role (agency-side backoffice)
    if (req.user.role !== 'admin' && req.user.role !== 'support' && req.user.role !== 'staff') {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }

    const userAgencies = await User.getAgencies(req.user.id);
    const hasAccess = userAgencies.some((a) => a.id === aid);

    if (!hasAccess) {
      return res.status(403).json({ error: { message: 'You do not have admin access to this agency' } });
    }

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Agency admin surfaces plus CPA / Provider+ for the same tenant (e.g. gear inventory).
 */
export const requireAgencyAdminOrOperationsLead = async (req, res, next) => {
  try {
    const jwtRole = normalizeAuthRole(req.user?.role);
    if (jwtRole === 'super_admin') {
      return next();
    }

    const agencyId = req.params.agencyId || req.body.agencyId || req.query.agencyId;
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'Agency ID required' } });
    }
    const aid = parseInt(agencyId, 10);

    if (normalizeAuthRole(req.user.role) === 'club_manager') {
      const ok = await canUserManageClub({ user: req.user, clubId: aid });
      if (ok) return next();
      return res.status(403).json({ error: { message: 'You do not have admin access to this agency' } });
    }

    const actorRole = await resolveAgencyActorRole(req);
    if (
      !isBackofficeAdminRole(actorRole) &&
      !isAgencyBackofficeStaffRole(actorRole) &&
      !isAgencyOperationsLeadRole(actorRole)
    ) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }

    const hasAccess = await userBelongsToAgency(req.user.id, aid);
    if (!hasAccess) {
      return res.status(403).json({ error: { message: 'You do not have admin access to this agency' } });
    }

    next();
  } catch (error) {
    next(error);
  }
};

export const requireAgencyAccess = async (req, res, next) => {
  try {
    // Super Admin, Admin, and Support have access
    if (req.user.role === 'super_admin' || req.user.role === 'admin' || req.user.role === 'support') {
      return next();
    }

    // QA Auditor has strictly read-only access to Agency 450 only.
    if (req.qaAuditor && isQaAuditorIdentity(req.user)) {
      const verb = String(req.method || '').toUpperCase();
      const targetAgencyId = parseInt(req.params.agencyId || req.body?.agencyId || req.query?.agencyId || QA_AUDITOR_AGENCY_ID, 10);
      if ((verb === 'GET' || verb === 'HEAD') && targetAgencyId === QA_AUDITOR_AGENCY_ID) {
        return next();
      }
      return res.status(403).json({ error: { code: 'QA_AUDITOR_AGENCY_MISMATCH', message: 'QA Auditor access is read-only and restricted to Agency ID 450.' } });
    }
    
    // Get agency ID from params or body
    const agencyId = req.params.agencyId || req.body.agencyId || req.query.agencyId;
    
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'Agency ID required' } });
    }
    
    // Check if user belongs to this agency
    const userAgencies = await User.getAgencies(req.user.id);
    const hasAccess = userAgencies.some(a => a.id === parseInt(agencyId));
    
    if (!hasAccess) {
      // Provider-like roles may belong to an affiliated school org rather than the root agency.
      // Use the tenant tree check so they can still access tenant-scoped routes.
      const roleNorm = String(req.user?.role || '').toLowerCase();
      if (PROVIDER_LIKE_ROLES_MIDDLEWARE.has(roleNorm)) {
        const tenantOk = await hasTenantAccess(req, agencyId).catch(() => false);
        if (tenantOk) return next();
      }
      const hasSupervisorCapability = await isSupervisorActor({
        userId: req.user?.id,
        role: req.user?.role,
        user: req.user
      });
      if (hasSupervisorCapability) {
        const canSupervisorAccess = await supervisorHasSuperviseeInSchool(req.user?.id, agencyId);
        if (canSupervisorAccess) return next();
      }
      return res.status(403).json({ error: { message: 'You do not have access to this agency' } });
    }
    
    next();
  } catch (error) {
    next(error);
  }
};

export const checkPendingAccess = async (req, res, next) => {
  try {
    // Get full user details to check status
    const fullUser = await User.findById(req.user.id);
    
    if (!fullUser || fullUser.status !== 'PREHIRE_OPEN') {
      // Not a pre-hire open user, allow access
      return next();
    }
    
    // Check if pending access is locked
    if (fullUser.pending_access_locked) {
      return res.status(403).json({ 
        error: { message: 'Your pre-hire access has been locked. Please contact your administrator.' } 
      });
    }
    
    // PREHIRE_OPEN users can only access specific routes
    const requestPath = req.path;

    // Block broad library browsing for credentials / account management
    const hardBlockedPaths = [
      '/api/user-accounts',
      '/api/users/change-password'
    ];
    if (hardBlockedPaths.some(p => requestPath.startsWith(p))) {
      return res.status(403).json({
        error: { message: 'This feature is not available during the pre-hire process.' }
      });
    }

    // Training modules and focuses: allow only if the specific resource is task-assigned to this user
    const moduleMatch = requestPath.match(/^\/api\/modules\/(\d+)/);
    const focusMatch = requestPath.match(/^\/api\/training-focuses\/(\d+)/);

    if (moduleMatch) {
      // Allow only if the module is assigned to this user via a task
      const moduleId = parseInt(moduleMatch[1], 10);
      try {
        const pool = (await import('../config/database.js')).default;
        const [rows] = await pool.execute(
          `SELECT id FROM tasks WHERE assigned_to_user_id = ? AND task_type = 'training' AND reference_id = ? LIMIT 1`,
          [fullUser.id, moduleId]
        );
        if (!rows.length) {
          return res.status(403).json({
            error: { message: 'This training module has not been assigned to you yet.' }
          });
        }
      } catch { /* allow on error to avoid breaking existing flows */ }
      return next();
    }

    if (focusMatch) {
      // Allow only if the user has a user_track for this focus
      const trackId = parseInt(focusMatch[1], 10);
      try {
        const pool = (await import('../config/database.js')).default;
        const [rows] = await pool.execute(
          `SELECT id FROM user_tracks WHERE user_id = ? AND track_id = ? LIMIT 1`,
          [fullUser.id, trackId]
        );
        if (!rows.length) {
          return res.status(403).json({
            error: { message: 'This training focus has not been assigned to you yet.' }
          });
        }
      } catch { /* allow on error */ }
      return next();
    }

    // Block listing endpoints for training library (not item-specific)
    const libraryBlockedPaths = ['/api/modules', '/api/training-focuses'];
    if (libraryBlockedPaths.some(p => requestPath === p || requestPath === p + '/')) {
      return res.status(403).json({
        error: { message: 'Training library browsing is not available during the pre-hire process.' }
      });
    }

    // For all other paths, allow (document access filtered in controllers)
    next();
  } catch (error) {
    next(error);
  }
};

export const requireActiveStatus = async (req, res, next) => {
  try {
    const { checkAccess, canLogin, isAccessExpired } = await import('../utils/accessControl.js');
    const user = await User.findById(req.user.id);
    
    if (!user) {
      return res.status(401).json({ error: { message: 'User not found' } });
    }
    
    // QA Auditor: active read-only access strictly bound by qaAuditorBoundary.
    if (req.qaAuditor && isQaAuditorIdentity(user)) {
      req.userAccess = {
        canAccessOnDemand: false,
        canAccessDashboard: true,
        canAccessTraining: false,
        canAccessDocuments: false,
        canAccessAdmin: false,
        isQaAuditorReadOnly: true
      };
      return next();
    }

    // Superadmins bypass all status checks (except terminal states)
    if (user.role === 'super_admin' && user.status !== 'ARCHIVED' && user.status !== 'INACTIVE_EMPLOYEE') {
      // Give superadmins full access
      req.userAccess = {
        canAccessOnDemand: true,
        canAccessDashboard: true,
        canAccessTraining: true,
        canAccessDocuments: true,
        canAccessAdmin: true
      };
      return next();
    }
    
    // Check if user can login
    if (!canLogin(user)) {
      return res.status(403).json({ 
        error: { message: 'Your account is not accessible. Please contact your administrator.' } 
      });
    }
    
    // Check if access has expired (for TERMINATED_PENDING users)
    if (isAccessExpired(user)) {
      return res.status(403).json({ 
        error: { message: 'Your account access has expired. Please contact your administrator.' } 
      });
    }
    
    // Block archived / inactive users from all routes
    if (user.status === 'ARCHIVED') {
      return res.status(403).json({ 
        error: { message: 'Your account has been archived. Please contact your administrator.' } 
      });
    }
    if (user.status === 'INACTIVE_EMPLOYEE') {
      return res.status(403).json({
        error: { message: 'Your account is inactive. Please contact your administrator.' }
      });
    }
    
    // Block PENDING_SETUP users who haven't set password yet
    if (user.status === 'PENDING_SETUP' && (!user.password_hash || user.password_hash === null)) {
      return res.status(403).json({ 
        error: { message: 'Please complete your account setup first.' } 
      });
    }
    
    // Check access permissions for the route
    const access = checkAccess(user);
    const requestPath = req.path;
    
    // Check if this is an on-demand training route
    const isOnDemandRoute = requestPath.startsWith('/api/public-training') || 
                            requestPath.startsWith('/api/modules') && req.query?.onDemand === 'true';
    
    // Allow on-demand routes for users with on-demand access
    if (isOnDemandRoute && access.canAccessOnDemand) {
      return next();
    }
    
    // Block users without dashboard access from most routes
    if (!access.canAccessDashboard && !isOnDemandRoute) {
      return res.status(403).json({ 
        error: { message: 'You do not have access to this resource based on your account status.' } 
      });
    }
    
    // Store access permissions in request for use in controllers
    req.userAccess = access;
    
    next();
  } catch (error) {
    next(error);
  }
};
