import { isAuricwellQaAgency } from '../utils/auricwellQaPolicy.js';
import {
  QA_AUDITOR_AGENCY_ID,
  QA_AUDITOR_ROLE,
  normalizeQaAuditorScopes,
  normalizeRequestPath
} from '../utils/qaAuditorPolicy.js';

const defaultDb = async () => (await import('../config/database.js')).default;
const defaultClinicalDb = async () => (await import('../config/clinicalDatabase.js')).default;

const LAST_USED_THROTTLE_MS = 60_000;
const _lastUsedTouchCache = new Map();
const RUNTIME_HYGIENE_TTL_MS = process.env.NODE_ENV === 'test' ? 0 : 60_000;
let _runtimeHygieneCache = null;

export function invalidateQaAuditorRuntimeHygieneCache() {
  _runtimeHygieneCache = null;
}

/**
 * Lightweight runtime synthetic-hygiene check so Agency 450 protection does not rely
 * solely on the qaSandbox.syntheticOnly feature flag if data changes after provisioning.
 */
export async function checkAgency450RuntimeHygiene({ db } = {}) {
  const executor = db || await defaultDb();
  const useCache = !db && RUNTIME_HYGIENE_TTL_MS > 0;
  if (useCache && _runtimeHygieneCache && _runtimeHygieneCache.expiresAt > Date.now()) {
    return _runtimeHygieneCache.result;
  }

  const safeCount = async (sql, params = []) => {
    try {
      const [[r]] = await executor.execute(sql, params);
      return Number(r?.cnt || 0);
    } catch (err) {
      if (isKnownMissingSchema(err)) return 0;
      throw err;
    }
  };

  const [realStaffCount, crossAgencyClients] = await Promise.all([
    safeCount(
      `SELECT COUNT(DISTINCT u.id) AS cnt
       FROM user_agencies ua
       JOIN users u ON u.id = ua.user_id
       WHERE ua.agency_id = ?
         AND COALESCE(ua.is_active, 1) = 1
         AND COALESCE(u.is_demo, 0) = 0
         AND COALESCE(u.is_qa_auditor, 0) = 0
         AND LOWER(COALESCE(u.role, '')) NOT IN ('super_admin', 'qa_auditor')
         AND COALESCE(u.is_archived, 0) = 0`,
      [QA_AUDITOR_AGENCY_ID]
    ),
    safeCount(
      `SELECT COUNT(DISTINCT c.id) AS cnt
       FROM clients c
       JOIN client_agency_assignments ca ON ca.client_id = c.id
         AND ca.agency_id <> ?
         AND COALESCE(ca.is_active, 1) = 1
       WHERE c.agency_id = ?`,
      [QA_AUDITOR_AGENCY_ID, QA_AUDITOR_AGENCY_ID]
    )
  ]);

  const clean = realStaffCount === 0 && crossAgencyClients === 0;
  const result = {
    clean,
    reason: clean
      ? null
      : (realStaffCount > 0
          ? 'Agency 450 contains non-synthetic staff records; QA Auditor access is suspended.'
          : 'Agency 450 contains cross-agency client assignments; QA Auditor access is suspended.')
  };

  if (useCache) {
    _runtimeHygieneCache = { result, expiresAt: Date.now() + RUNTIME_HYGIENE_TTL_MS };
  }
  return result;
}

function isKnownMissingSchema(err) {
  return ['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(err?.code);
}

function isEnabledFlag(v) {
  return ![false, 0, '0', null, undefined].includes(v);
}

function isArchivedFlag(v) {
  return [true, 1, '1'].includes(v);
}

/**
 * Loads a QA Auditor identity from the database.
 * Returns null for ordinary users; returns an identity object for any user
 * marked as qa_auditor (via users.role, users.is_qa_auditor, or qa_auditor_accounts).
 *
 * Fail-closed: if the user is a QA Auditor but their account is revoked, expired,
 * missing Agency 450, or Agency 450 does not pass isAuricwellQaAgency(), `enabled` is false.
 */
export async function loadQaAuditorIdentity(userId, { db } = {}) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const executor = db || await defaultDb();

  let row = null;
  try {
    const [[result]] = await executor.execute(
      `SELECT u.id AS user_id, u.role AS user_role, u.email, u.first_name, u.last_name,
              u.is_active, u.is_archived, u.is_qa_auditor, u.is_demo, u.status AS user_status,
              qa.id AS qa_account_id, qa.agency_id, qa.status AS qa_status,
              qa.allowed_scopes_json, qa.granted_by_user_id, qa.granted_at,
              qa.expires_at, qa.revoked_by_user_id, qa.revoked_at, qa.revoke_reason,
              qa.last_login_at, qa.last_used_at, qa.notes,
              a.name AS agency_name, a.slug AS agency_slug, a.portal_url AS agency_portal_url,
              a.organization_type AS agency_org_type, a.feature_flags AS agency_feature_flags,
              a.is_active AS agency_active, a.is_archived AS agency_archived,
              a.color_palette AS agency_color_palette, a.logo_url AS agency_logo_url, a.logo_path AS agency_logo_path
       FROM users u
       LEFT JOIN qa_auditor_accounts qa ON qa.user_id = u.id
       LEFT JOIN agencies a ON a.id = qa.agency_id
       WHERE u.id = ?
       LIMIT 1`,
      [id]
    );
    row = result || null;
  } catch (err) {
    if (!isKnownMissingSchema(err)) throw err;
    // Migration 1964 not applied yet: still check users.role so a qa_auditor fails closed.
    const [[fallback]] = await executor.execute(
      `SELECT id AS user_id, role AS user_role, email, first_name, last_name,
              is_active, is_archived, status AS user_status
       FROM users WHERE id = ? LIMIT 1`,
      [id]
    );
    if (!fallback || String(fallback.user_role || '').toLowerCase() !== QA_AUDITOR_ROLE) return null;
    return {
      userId: id,
      role: QA_AUDITOR_ROLE,
      email: fallback.email,
      firstName: fallback.first_name || '',
      lastName: fallback.last_name || '',
      enabled: false,
      unavailableReason: 'QA Auditor schema not initialized.',
      account: null
    };
  }

  const isAuditorRow = row && (
    String(row.user_role || '').toLowerCase() === QA_AUDITOR_ROLE
    || [true, 1, '1'].includes(row.is_qa_auditor)
    || !!row.qa_account_id
  );
  if (!isAuditorRow) return null;

  const agency = row.agency_id ? {
    id: Number(row.agency_id),
    name: row.agency_name,
    slug: row.agency_slug,
    portal_url: row.agency_portal_url,
    organization_type: row.agency_org_type || 'agency',
    feature_flags: row.agency_feature_flags,
    is_active: row.agency_active,
    is_archived: row.agency_archived,
    color_palette: row.agency_color_palette,
    logo_url: row.agency_logo_url,
    logo_path: row.agency_logo_path
  } : null;

  const agencyVerified = !!agency
    && Number(agency.id) === QA_AUDITOR_AGENCY_ID
    && isEnabledFlag(agency.is_active)
    && !isArchivedFlag(agency.is_archived)
    && isAuricwellQaAgency(agency);

  const runtimeHygiene = agencyVerified ? await checkAgency450RuntimeHygiene({ db: executor }) : { clean: false, reason: null };

  const expiresAt = row.expires_at ? new Date(row.expires_at) : null;
  const isExpired = !!(expiresAt && !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() <= Date.now());
  const isRevoked = row.qa_status === 'revoked' || !!row.revoked_at;
  const userActive = isEnabledFlag(row.is_active)
    && !isArchivedFlag(row.is_archived)
    && !['ARCHIVED', 'INACTIVE_EMPLOYEE', 'TERMINATED_PENDING', 'TERMINATED'].includes(String(row.user_status || '').toUpperCase());

  const enabled = Boolean(
    row.qa_account_id
    && row.qa_status === 'active'
    && !isRevoked
    && !isExpired
    && userActive
    && agencyVerified
    && runtimeHygiene.clean
  );

  let unavailableReason = null;
  if (!enabled) {
    if (!row.qa_account_id) unavailableReason = 'QA Auditor profile is incomplete.';
    else if (isRevoked) unavailableReason = 'QA Auditor access has been revoked.';
    else if (isExpired || row.qa_status === 'expired') unavailableReason = 'QA Auditor access has expired.';
    else if (!agencyVerified) unavailableReason = 'AuricWell QA Demo (Agency 450) synthetic boundary verification failed.';
    else if (!runtimeHygiene.clean) unavailableReason = runtimeHygiene.reason || 'Agency 450 synthetic hygiene verification failed.';
    else unavailableReason = 'QA Auditor account is inactive.';
  }

  return {
    userId: id,
    role: QA_AUDITOR_ROLE,
    email: row.email,
    firstName: row.first_name || '',
    lastName: row.last_name || '',
    enabled,
    unavailableReason,
    agency,
    account: row.qa_account_id ? {
      id: Number(row.qa_account_id),
      userId: id,
      agencyId: Number(row.agency_id),
      agencyName: row.agency_name || 'AuricWell QA Demo',
      agencySlug: row.agency_slug || 'auricwell-qa-demo',
      status: isExpired && row.qa_status === 'active' ? 'expired' : row.qa_status,
      scopes: normalizeQaAuditorScopes(row.allowed_scopes_json),
      grantedByUserId: row.granted_by_user_id ? Number(row.granted_by_user_id) : null,
      grantedAt: row.granted_at || null,
      expiresAt: row.expires_at || null,
      revokedByUserId: row.revoked_by_user_id ? Number(row.revoked_by_user_id) : null,
      revokedAt: row.revoked_at || null,
      revokeReason: row.revoke_reason || null,
      lastLoginAt: row.last_login_at || null,
      lastUsedAt: row.last_used_at || null,
      notes: row.notes || null
    } : null
  };
}

/**
 * Verifies that a QA Auditor has ONLY Agency 450 as an active membership in user_agencies.
 * Any additional membership causes fail-closed denial.
 */
export async function assertQaAuditorSingleAgencyMembership(userId, { db } = {}) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id < 1) return false;
  const executor = db || await defaultDb();
  const [memberships] = await executor.execute(
    'SELECT agency_id, is_active FROM user_agencies WHERE user_id = ?',
    [id]
  );
  if (!Array.isArray(memberships) || memberships.length !== 1) return false;
  return Number(memberships[0].agency_id) === QA_AUDITOR_AGENCY_ID
    && isEnabledFlag(memberships[0].is_active);
}

/**
 * Throttled session usage tracking (metadata only — never modifies clinical/billing/payroll/scheduling data).
 */
export async function touchQaAuditorLastUsed(accountId, { isLogin = false, db } = {}) {
  const id = Number(accountId);
  if (!Number.isSafeInteger(id) || id < 1) return;
  const now = Date.now();
  const prev = _lastUsedTouchCache.get(id) || 0;
  if (!isLogin && (now - prev) < LAST_USED_THROTTLE_MS) return;
  _lastUsedTouchCache.set(id, now);
  try {
    const executor = db || await defaultDb();
    if (isLogin) {
      await executor.execute(
        'UPDATE qa_auditor_accounts SET last_login_at = CURRENT_TIMESTAMP(3), last_used_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
        [id]
      );
    } else {
      await executor.execute(
        'UPDATE qa_auditor_accounts SET last_used_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
        [id]
      );
    }
  } catch {
    // Best-effort usage telemetry; never fail a read request because of timestamp update.
  }
}

async function assertRowInAgency450(executor, table, idValue, agencyColumn = 'agency_id') {
  const id = Number(idValue);
  if (!Number.isSafeInteger(id) || id < 1) return false;
  try {
    const [[row]] = await executor.execute(
      `SELECT ${agencyColumn} AS agency_id FROM ${table} WHERE id = ? LIMIT 1`,
      [id]
    );
    return !!row && Number(row.agency_id) === QA_AUDITOR_AGENCY_ID;
  } catch (err) {
    if (isKnownMissingSchema(err)) return false;
    throw err;
  }
}

/**
 * Verifies a referenced employee/provider user ID belongs exclusively to synthetic
 * Agency 450 fixtures (is_demo = 1, active membership in 450, no membership in any other agency).
 * Prevents QA Auditor from ever inspecting real employee or provider records by guessing IDs.
 */
export async function assertSyntheticAgency450User(targetUserId, { db } = {}) {
  const id = Number(targetUserId);
  if (!Number.isSafeInteger(id) || id < 1) return false;
  const executor = db || await defaultDb();
  const [[user]] = await executor.execute(
    'SELECT id, is_demo FROM users WHERE id = ? LIMIT 1',
    [id]
  );
  if (!user || Number(user.is_demo) !== 1) return false;
  const [memberships] = await executor.execute(
    'SELECT agency_id FROM user_agencies WHERE user_id = ? AND COALESCE(is_active, 1) = 1',
    [id]
  );
  if (!Array.isArray(memberships) || memberships.length === 0) return false;
  return memberships.every((m) => Number(m.agency_id) === QA_AUDITOR_AGENCY_ID);
}

/**
 * Verifies every parameterized resource ID in the request path or query belongs
 * exclusively to Agency 450 (and for user/provider IDs, is a synthetic Agency 450 account).
 */
export async function verifyQaAuditorResourceScope(req, { db, clinicalDb } = {}) {
  const path = normalizeRequestPath(req.originalUrl || req.path || '');
  const mainExecutor = db || await defaultDb();
  const getClinicalExecutor = async () => clinicalDb || await defaultClinicalDb();

  // Agency ID in path must always be 450.
  const agencyMatch = path.match(/\/agencies\/(\d+)(?:\/|$)/);
  if (agencyMatch && Number(agencyMatch[1]) !== QA_AUDITOR_AGENCY_ID) {
    return { ok: false, reason: 'QA Auditor cannot access agencies outside Agency 450.' };
  }

  // Main-DB entity checks by path pattern.
  const mainChecks = [
    [/^\/api\/clients\/([1-9]\d*)(?:\/|$)/, 'clients'],
    [/^\/api\/medical-billing\/clients\/([1-9]\d*)(?:\/|$)/, 'clients'],
    [/^\/api\/clinical-notes\/clients\/([1-9]\d*)(?:\/|$)/, 'clients'],
    [/^\/api\/outcome-measures\/clients\/([1-9]\d*)(?:\/|$)/, 'clients'],
    [/^\/api\/assessment-deliverables\/clients\/([1-9]\d*)(?:\/|$)/, 'clients'],
    [/^\/api\/(?:auricwell-preview\/portal|portal-admin)\/clients\/([1-9]\d*)(?:\/|$)/, 'clients'],
    [/^\/api\/auricwell-preview\/my-clients\/([1-9]\d*)(?:\/|$)/, 'clients'],
    [/^\/api\/clinical-document-requests\/clients\/([1-9]\d*)(?:\/|$)/, 'clients'],
    [/^\/api\/messages\/thread\/[1-9]\d*\/([1-9]\d*)$/, 'clients'],
    [/^\/api\/clinical-notes\/drafts\/([1-9]\d*)(?:\/|$)/, 'clinical_note_drafts'],
    [/^\/api\/appointments\/([1-9]\d*)(?:\/|$)/, 'appointments'],
    [/^\/api\/payroll\/periods\/([1-9]\d*)(?:\/|$)/, 'payroll_periods'],
    [/^\/api\/support-tickets\/([1-9]\d*)(?:\/|$)/, 'support_tickets'],
    [/^\/api\/clinical-forms\/([1-9]\d*)(?:\/|$)/, 'clinical_form_records'],
    [/^\/api\/offices\/([1-9]\d*)(?:\/|$)/, 'office_locations'],
    [/^\/api\/office-schedule\/locations\/([1-9]\d*)(?:\/|$)/, 'office_locations'],
    [/^\/api\/notifications\/([1-9]\d*)(?:\/|$)/, 'notifications'],
    [/^\/api\/tasks\/([1-9]\d*)(?:\/|$)/, 'tasks']
  ];

  for (const [pattern, table] of mainChecks) {
    const match = path.match(pattern);
    if (match) {
      const ok = await assertRowInAgency450(mainExecutor, table, match[1]);
      if (!ok) {
        return { ok: false, reason: 'Requested record is outside AuricWell QA Demo (Agency 450).' };
      }
    }
  }

  // Clinical-DB entity checks by path pattern.
  const clinicalChecks = [
    [/^\/api\/medical-billing\/notes\/([1-9]\d*)(?:\/|$)/, 'clinical_notes'],
    [/^\/api\/medical-billing\/(?:claimmd\/)?claims\/([1-9]\d*)(?:\/|$)/, 'clinical_claims'],
    [/^\/api\/medical-billing\/treatment-plans\/([1-9]\d*)(?:\/|$)/, 'treatment_plans'],
    [/^\/api\/clinical-data\/sessions\/([1-9]\d*)(?:\/|$)/, 'clinical_sessions'],
    [/^\/api\/medical-billing\/sessions\/([1-9]\d*)(?:\/|$)/, 'clinical_sessions'],
    [/^\/api\/medical-billing\/screening-sessions\/([1-9]\d*)(?:\/|$)/, 'clinical_sessions']
  ];

  for (const [pattern, table] of clinicalChecks) {
    const match = path.match(pattern);
    if (match) {
      const clinExecutor = await getClinicalExecutor();
      const ok = await assertRowInAgency450(clinExecutor, table, match[1]);
      if (!ok) {
        return { ok: false, reason: 'Requested clinical record is outside AuricWell QA Demo (Agency 450).' };
      }
    }
  }

  // Query-string clientId / clientIds checks.
  const queryClientIds = [];
  if (req.query?.clientId) queryClientIds.push(req.query.clientId);
  if (req.query?.client_id) queryClientIds.push(req.query.client_id);
  if (req.query?.clientIds) {
    for (const part of String(req.query.clientIds).split(',').map((s) => s.trim()).filter(Boolean)) {
      queryClientIds.push(part);
    }
  }
  for (const cid of queryClientIds) {
    const ok = await assertRowInAgency450(mainExecutor, 'clients', cid);
    if (!ok) {
      return { ok: false, reason: 'Requested client is outside AuricWell QA Demo (Agency 450).' };
    }
  }

  // Referenced user/provider IDs in path or query (excluding own userId on /preferences).
  const userIdPaths = [
    /^\/api\/clients\/for-user\/([1-9]\d*)$/,
    /^\/api\/payroll\/users\/([1-9]\d*)(?:\/|$)/,
    /^\/api\/payroll\/periods\/[1-9]\d*\/actual-hours\/([1-9]\d*)$/,
    /^\/api\/medical-billing\/providers\/([1-9]\d*)(?:\/|$)/,
    /^\/api\/supervisor-assignments\/(?:supervisor|supervisee)\/([1-9]\d*)(?:\/|$)/,
    /^\/api\/availability\/providers\/([1-9]\d*)(?:\/|$)/,
    /^\/api\/messages\/thread\/([1-9]\d*)\/[1-9]\d*$/
  ];
  const referencedUserIds = new Set();
  for (const pattern of userIdPaths) {
    const m = path.match(pattern);
    if (m) referencedUserIds.add(Number(m[1]));
  }
  for (const qKey of ['userId', 'user_id', 'providerId', 'provider_id', 'providerUserId', 'provider_user_id', 'supervisorUserId']) {
    const val = req.query?.[qKey];
    if (val != null && val !== '') {
      const n = Number(val);
      if (Number.isSafeInteger(n) && n > 0 && n !== Number(req.user?.id)) {
        referencedUserIds.add(n);
      }
    }
  }
  for (const uid of referencedUserIds) {
    const ok = await assertSyntheticAgency450User(uid, { db: mainExecutor });
    if (!ok) {
      return { ok: false, reason: 'QA Auditor can only inspect synthetic staff records in AuricWell QA Demo (Agency 450).' };
    }
  }

  return { ok: true };
}

export async function hasQaAuditorTargets(userIds, { db } = {}) {
  if (!Array.isArray(userIds) || !userIds.length) return false;
  const executor = db || await defaultDb();
  try {
    const [[row]] = await executor.execute(
      `SELECT u.id FROM users u
       LEFT JOIN qa_auditor_accounts qa ON qa.user_id = u.id
       WHERE u.id IN (${userIds.map(() => '?').join(',')})
         AND (u.role = ? OR COALESCE(u.is_qa_auditor, 0) = 1 OR qa.id IS NOT NULL)
       LIMIT 1`,
      [...userIds, QA_AUDITOR_ROLE]
    );
    return !!row;
  } catch (err) {
    if (isKnownMissingSchema(err)) return false;
    throw err;
  }
}

export async function filterQaAuditorIdentities(rows, { db } = {}) {
  if (!Array.isArray(rows) || !rows.length) return rows || [];
  const executor = db || await defaultDb();
  const ids = [...new Set(rows.map((r) => Number(r.id)).filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (!ids.length) return rows.filter((r) => String(r.role || '').toLowerCase() !== QA_AUDITOR_ROLE);
  try {
    const [profiles] = await executor.execute(
      `SELECT u.id AS user_id FROM users u
       LEFT JOIN qa_auditor_accounts qa ON qa.user_id = u.id
       WHERE u.id IN (${ids.map(() => '?').join(',')})
         AND (u.role = ? OR COALESCE(u.is_qa_auditor, 0) = 1 OR qa.id IS NOT NULL)`,
      [...ids, QA_AUDITOR_ROLE]
    );
    const hidden = new Set(profiles.map((r) => Number(r.user_id)));
    return rows.filter((r) => String(r.role || '').toLowerCase() !== QA_AUDITOR_ROLE && !hidden.has(Number(r.id)));
  } catch (err) {
    if (isKnownMissingSchema(err)) {
      return rows.filter((r) => String(r.role || '').toLowerCase() !== QA_AUDITOR_ROLE);
    }
    throw err;
  }
}
