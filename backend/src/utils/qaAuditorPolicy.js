/**
 * AuricWell QA Auditor — Strict Default-Deny Read-Only Policy
 *
 * Strictly confines dedicated external QA Auditor accounts to:
 *  - AuricWell QA Demo (Agency ID 450, slug 'auricwell-qa-demo', qaSandbox.syntheticOnly === true)
 *  - Explicitly verified read-only GET/HEAD routes across clinical, billing, payroll,
 *    scheduling, and communications inspection domains (no broad wildcard catch-alls)
 *  - Session lifecycle POST routes only (login/identify/logout/session-lock/heartbeat)
 *
 * All writes, binary downloads/exports/PDFs, kiosk/external integration token endpoints,
 * credentials/infrastructure/platform routes, impersonation/test-account switching,
 * and cross-agency queries are hard-denied.
 */

export const QA_AUDITOR_ROLE = 'qa_auditor';
export const QA_AUDITOR_AGENCY_ID = 450;
export const QA_AUDITOR_AGENCY_SLUG = 'auricwell-qa-demo';

export const QA_AUDITOR_SCOPE_KEYS = Object.freeze([
  'clinical',
  'billing',
  'payroll',
  'scheduling',
  'communications'
]);

export const QA_AUDITOR_DEFAULT_SCOPES = Object.freeze({
  clinical: true,
  billing: true,
  payroll: true,
  scheduling: true,
  communications: true
});

export function normalizeQaAuditorScopes(raw) {
  let parsed = raw;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { parsed = null; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...QA_AUDITOR_DEFAULT_SCOPES };
  }
  const normalized = {};
  for (const key of QA_AUDITOR_SCOPE_KEYS) {
    normalized[key] = Object.hasOwn(parsed, key) ? Boolean(parsed[key]) : true;
  }
  return normalized;
}

export function isQaAuditorIdentity(user) {
  if (!user || typeof user !== 'object') return false;
  return String(user.role || '').trim().toLowerCase() === QA_AUDITOR_ROLE
    || String(user.effectiveRole || '').trim().toLowerCase() === QA_AUDITOR_ROLE
    || [true, 1, '1'].includes(user.is_qa_auditor)
    || user.isQaAuditor === true
    || !!user.qaAuditor;
}

export function qaAuditorCapabilities(scopes = QA_AUDITOR_DEFAULT_SCOPES) {
  const s = normalizeQaAuditorScopes(scopes);
  return {
    canAccessPlatform: true,
    isQaAuditor: true,
    qaAuditorReadOnly: true,
    qaAuditorAgencyId: QA_AUDITOR_AGENCY_ID,
    canInspectClinical: s.clinical,
    canInspectBilling: s.billing,
    canInspectPayroll: s.payroll,
    canInspectScheduling: s.scheduling,
    canInspectCommunications: s.communications,
    // Every write, signing, messaging, export, or administrative capability stays strictly false.
    canViewTraining: false,
    canSignDocuments: false,
    canJoinProgramEvents: false,
    canUseChat: false,
    canManageHiring: false,
    canAccessOutreach: false,
    canManagePlatformGear: false,
    canManageChallenges: false,
    canViewLibrary: false,
    canManageLibrary: false,
    canAccessRecordsManager: false,
    hasClinicalSupervision: false,
    canManagePayroll: false,
    canViewMyPayroll: false,
    canAccessBudgetManagement: false,
    canManageCredentialing: false,
    canManageMedicalBilling: false,
    canAccessFinanceOperations: false
  };
}

const SESSION_ROUTES = new Set([
  'GET /api/app-version',
  'GET /api/auth/session-lock-config',
  'POST /api/auth/session-activity',
  'POST /api/auth/verify-session-pin',
  'POST /api/auth/platform-session/heartbeat',
  'POST /api/auth/logout'
]);

const LOGIN_ROUTES = new Set([
  'POST /api/auth/login',
  'POST /api/auth/identify'
]);

const IDENTITY_ROUTES = new Set([
  'GET /api/users/me',
  'GET /api/users/me/agencies'
]);

// Explicit hard denials — never allowed even on GET.
const HARD_DENY_PATTERNS = [
  /\.csv$/i,
  /\/export(?:\/|$)/i,
  /\/record-pdf$/i,
  /\/pdf$/i,
  /\/download(?:\/|$)/i,
  /\/attachments\/[1-9]\d*(?:\/|$)/i,
  /\/filed-files(?:\/|$)/i,
  /\/documents\/[1-9]\d*\/view$/i,
  /\/medical-history\/[1-9]\d*\/view$/i,
  /\/school-roi-documents\/[1-9]\d*\/view$/i,
  /\/kiosk-(?:users|access|assignments)(?:\/|$)/i,
  /\/rtc-token$/i,
  /\/external-lookup$/i,
  /\/ehr-sync-health$/i,
  /\/debug-events$/i,
  /^\/api\/uploads(?:\/|$)/i,
  /^\/api\/phi-documents(?:\/|$)/i,
  /^\/api\/auth\/(?:test-accounts|demo-)/i,
  /^\/api\/(?:admin-actions|platform|email-settings|email-senders|security-evidence|privacy-review|hiring|contracts|evaluations|employee-relations|user-accounts|approved-employees|assistant-|codex-assistant|noteworthy|plotline|summit-stats|schoolcarebridge|strava|garmin|bulk-import|bulk-client-upload|bulk-school-upload|billing-reports|executive-report|platform-revenue|directory|provider-search|qa-auditor-accounts)(?:\/|$)/i,
  /^\/api\/users(?:\/|$)/i // handled separately for /me, /me/agencies, and /:ownId/preferences
];

// Explicitly verified shell/chrome read-only GET endpoints (no open wildcards).
const SHELL_READ_PATTERNS = [
  /^\/api\/agencies\/450(?:\/(?:branding|settings|departments|schools|feature-flags|summary|overview))?$/,
  /^\/api\/branding-templates(?:\/[1-9]\d*)?$/,
  /^\/api\/platform-branding$/,
  /^\/api\/icons\/[1-9]\d*$/,
  /^\/api\/logos\/[1-9]\d*$/,
  /^\/api\/fonts\/(?:public|families)$/,
  /^\/api\/auricwell-preview(?:\/(?:context|providers|workspace-scope|agenda|directory|my-clients(?:\/[1-9]\d*(?:\/preview)?)?|tasks|notifications|toasts\/active))?$/,
  /^\/api\/me\/notes-to-sign(?:\/count)?$/,
  /^\/api\/client-settings$/,
  /^\/api\/provider-settings$/,
  /^\/api\/task-types$/
];

// Explicitly verified read-only GET endpoints grouped by inspection scope.
const SCOPED_READ_PATTERNS = {
  clinical: [
    /^\/api\/clients(?:\/(?:onboarding-queue|provider-onboarding-queue|inactive|archived|name-duplicates|duplicates))?$/,
    /^\/api\/clients\/for-user\/[1-9]\d*$/,
    /^\/api\/clients\/[1-9]\d*(?:\/(?:demographics|demographic-updates|clinical-responses|care-overview|overview-essentials|chart-setup|chart-types|chart-appointments|program-participation|provider-assignments|affiliations|agency-affiliations|guardians|relationships|contacts|history|paperwork-history|document-status|onboarding-checklist|checklist-evidence|notes|daily-notes|intake-note(?:\/[1-9]\d*\/amendments)?|agency-intake|lifecycle-history|service-enrollments(?:\/[1-9]\d*\/return-requests)?|disclosure|client-alerts(?:\/pending)?|operational-status|account-support(?:\/insurance)?|insurance-card|coverage-readiness|care-billing-summary|care-insurance-labels|after-hours-self-pay|admin-note|quick-view-tasks|linked-charts|access-log|records-copy-blocks|termination-workflow(?:\/[1-9]\d*\/note)?|termination-notes\/[1-9]\d*|termination-providers|enrollment-followup|closure-review|paper-packet-documents|paper-packet-processing(?:\/(?:duplicates|history))?|school-roi-access|chart-import\/(?:drafts(?:\/[a-z0-9_-]+)?|records|payer-readiness|medical-history|responsible-billing-contact|contacts\/preview)))?$/i,
    /^\/api\/clinical-notes\/(?:context|programs|recent|work-queue|termination-outcomes|termination-treatment-history|appointment-alerts|contact-documentation(?:\/(?:email|secure)\/[1-9]\d*)?|drafts\/[1-9]\d*\/(?:review|history(?:\/[1-9]\d*)?|appointment)|clients\/[1-9]\d*\/(?:confidential-entries(?:\/[1-9]\d*)?|enrollment-sections))$/,
    /^\/api\/clinical-data\/(?:sessions\/[1-9]\d*\/artifacts|diagnosis-review(?:\/list\/[^/]+)?)$/,
    /^\/api\/medical-billing\/(?:clients\/[1-9]\d*\/(?:clinical-context|chart|treatment-plans|mse-history|provider-treatment-plans|diagnoses|notes|encounters|objective-ratings)|treatment-plans(?:\/authoring-context|\/[1-9]\d*(?:\/(?:approval|goal-progress))?)?|treatment-frequencies|notes(?:\/review-work|\/[1-9]\d*(?:\/versions(?:\/[1-9]\d*)?)?)?|diagnoses\/review|providers\/[1-9]\d*\/diagnosis-policy|service-reference\/[a-z0-9_-]+|service-code-eligibility|agencies\/450\/treatment-plan-renewal|screening-sessions\/[1-9]\d*\/(?:review|documents))$/i,
    /^\/api\/outcome-measures\/(?:catalog|clients\/[1-9]\d*)$/,
    /^\/api\/assessment-deliverables\/clients\/[1-9]\d*$/,
    /^\/api\/clinical-forms(?:\/template|\/[1-9]\d*)?$/,
    /^\/api\/note-aid\/(?:catalog|tools)$/,
    /^\/api\/supervisor-assignments\/(?:agency\/450|supervisor\/[1-9]\d*|supervisee\/[1-9]\d*(?:\/history)?)$/,
    /^\/api\/tasks(?:\/[1-9]\d*)?$/
  ],
  billing: [
    /^\/api\/medical-billing\/(?:status|workspace(?:\/(?:dashboard-summary|transactions|insurance-verification))?|planned-services|payer-setup-requests|billing-rules|service-supervisors|supervised-payer-policies|supervised-provider-readiness|service-fees|service-locations|service-codes|config|provider-rollout|eligibility-automation|payer-eft(?:\/[1-9]\d*\/history)?|fee-schedule\/canonical|sessions\/[1-9]\d*\/appointment-billing|clients\/[1-9]\d*\/(?:insurance|coordination-of-benefits(?:\/payers)?|insurance-discovery(?:\/[1-9]\d*)?|documentation-readiness|coverage)|claims(?:\/undrafted-notes|\/[1-9]\d*(?:\/(?:primary-proof|secondary-review|external-remittance))?)?|claimmd\/(?:claims\/[1-9]\d*\/(?:review|history|service-changes|draft)|remittances(?:\/[1-9]\d*)?|payers|billing-offices|enrollments)|encounters(?:\/[1-9]\d*)?)$/,
    /^\/api\/billing-policy$/
  ],
  payroll: [
    /^\/api\/payroll\/(?:periods(?:\/unpaid-drafts-report|\/[1-9]\d*(?:\/(?:staging|runs|runs-side-by-side|imports|raw-audit|carryover\/preview|correction-review|correction-resolutions|post\/preview|auricwell-service-report|auricwell-sessions|school-support-review|actual-hours\/[1-9]\d*|manual-pay-lines|todos|compliance-digest|adjustments|wizard-progress|report-email|reports\/[a-z0-9-]+))?)?|import-rows\/[1-9]\d*\/audit-notes|rates|rate-cards|rate-templates(?:\/[1-9]\d*)?|service-code-rules|excess-compensation-rules|mileage-rates|mileage-claims|mileage-annual-summary|medcancel-policy|medcancel-claims|holiday-pay-policy|percentage-pay-policy|holidays|reimbursement-claims|company-card-expenses|expenses|time-claims(?:\/[1-9]\d*(?:\/meeting-attendance)?)?|event-time-submissions|holiday-bonus-claims|pto-policy|pto-accounts|pto-requests|supervision-policy|supervision-accounts|supervision-sheet|compensation-levels|pay-system\/(?:status|rates|assignments)|agency-users|schedule-settings|pending-submissions-summary|other-rate-titles|event-type-rate-maps|office-locations|agency-schools|indirect-service-types(?:\/assigned-users)?|meeting-attendance|users\/[1-9]\d*\/(?:periods|compensation-level|current-tier|pto-account|pto-balances|salary-positions|recurring-payments|assigned-schools|assigned-offices|log-time-duties))$/
  ],
  scheduling: [
    /^\/api\/appointments(?:\/(?:booking-jobs(?:\/[a-z0-9_-]+)?|booking-access|booking-rollout|waiver-reviews|staff-alerts|cancellation-operations|replacement-slots\/[1-9]\d*|[1-9]\d*(?:\/(?:office-reservations|staff-tools|reschedule|change(?:\/(?:school-support|replacement-options|cancellation-options|cancellations\/[a-z0-9_-]+))?|replacement-history|no-show-review|timeline|communications\/[1-9]\d*\/email|notification-plan|pending-update|guardian-requests))?))?$/i,
    /^\/api\/office-schedule\/(?:locations(?:\/[1-9]\d*(?:\/(?:rooms|providers|availability|weekly-grid|assignment-options))?)?|booking-metadata|booking-locations|booking-requests\/(?:pending|[1-9]\d*\/context)|requests\/pending|approvals|scheduling-policies|usage-reviews|provider-schedule-list|admin\/(?:pending-queue-summary|pending-intake-requests|slot-conflicts|schedule-audit|coverage-flags))$/,
    /^\/api\/offices(?:\/archived|\/[1-9]\d*(?:\/(?:rooms|room-types))?)?$/,
    /^\/api\/office-review\/me\/summary$/,
    /^\/api\/availability\/(?:providers\/[1-9]\d*\/(?:week|services|workspace|virtual-working-hours|school-weekdays|enrollment-waitlist)|admin\/(?:providers|office-requests|school-requests|provider-availability-dashboard|public-appointment-requests|enrollment-waitlist|pending-counts|intake-cards))$/,
    /^\/api\/provider-scheduling\/(?:providers|assignments|report)$/,
    /^\/api\/schedule-block-assignments$/,
    /^\/api\/schedule-hold-reasons$/
  ],
  communications: [
    /^\/api\/clients\/[1-9]\d*\/(?:communications(?:\/(?:conversations\/[a-z0-9_-]+|email\/[1-9]\d*\/body))?|notification-history|secure-messages(?:\/[1-9]\d*)?|sms-audit|reminder-text-consent|renewals|updates(?:\/catalog)?)$/i,
    /^\/api\/clinical-document-requests\/clients\/[1-9]\d*(?:\/related)?$/,
    /^\/api\/(?:auricwell-preview\/portal|portal-admin)\/clients\/[1-9]\d*\/accounts(?:\/[1-9]\d*\/(?:read|activity))?$/,
    /^\/api\/enrollment-portal\/status$/,
    /^\/api\/enrollment-foundations$/,
    /^\/api\/intake-links(?:\/[1-9]\d*)?$/,
    /^\/api\/communications\/(?:pending-count|categories|pending|[1-9]\d*\/detail|qa-email-inbox(?:\/[1-9]\d*)?)$/,
    /^\/api\/notifications(?:\/(?:counts|feed|sms-logs|[1-9]\d*\/detail))?$/,
    /^\/api\/support-tickets(?:\/(?:mine|client-thread|client-tickets|count|metrics|assignees|[1-9]\d*(?:\/(?:messages|actions|response-plan|client-assigned-providers|email-receipts\/[1-9]\d*\/preview))?))?$/,
    /^\/api\/secure-session-comments\/(?:today|history|badges|appointments\/[1-9]\d*)$/,
    /^\/api\/secure-family-sharing-notice$/,
    /^\/api\/messages\/(?:dashboard-summary|threads|care-thread|recent|thread\/[1-9]\d*\/[1-9]\d*)$/,
    /^\/api\/client-updates$/
  ]
};

export function normalizeRequestPath(rawPath) {
  return String(rawPath || '').split('?')[0].replace(/\/+$/, '') || '/';
}

/**
 * Default-deny route evaluator for QA Auditor accounts.
 */
export function qaAuditorRoutePolicy(method, rawPath, { ownUserId = null, scopes = QA_AUDITOR_DEFAULT_SCOPES } = {}) {
  const verb = String(method || '').toUpperCase();
  const path = normalizeRequestPath(rawPath);

  // Reject encoded path traversal / double-slash tricks so global and router agree.
  if (/%|\\|\/\//.test(path)) {
    return { allowed: false, kind: 'denied', code: 'QA_AUDITOR_ROUTE_DENIED', reason: 'Malformed request path.' };
  }

  if (verb === 'OPTIONS') {
    return { allowed: true, kind: 'preflight' };
  }

  const routeKey = `${verb} ${path}`;
  if (LOGIN_ROUTES.has(routeKey)) {
    return { allowed: true, kind: 'login' };
  }
  if (SESSION_ROUTES.has(routeKey)) {
    return { allowed: true, kind: 'session' };
  }
  if (IDENTITY_ROUTES.has(routeKey)) {
    return { allowed: true, kind: 'identity' };
  }

  // Every non-GET/HEAD request outside explicit session routes is hard-denied.
  if (verb !== 'GET' && verb !== 'HEAD') {
    return {
      allowed: false,
      kind: 'write_denied',
      code: 'QA_AUDITOR_READ_ONLY',
      reason: 'This action is unavailable in QA Auditor read-only mode.'
    };
  }

  // Allow own preferences read (e.g. GET /api/users/:ownId/preferences)
  if (ownUserId) {
    const prefMatch = path.match(/^\/api\/users\/([1-9]\d*)\/preferences$/);
    if (prefMatch) {
      if (Number(prefMatch[1]) === Number(ownUserId)) {
        return { allowed: true, kind: 'shell', scope: 'shell' };
      }
      return {
        allowed: false,
        kind: 'denied',
        code: 'QA_AUDITOR_ROUTE_DENIED',
        reason: 'QA Auditor can only view its own user preferences.'
      };
    }
  }

  // Hard deny exports, PDFs, downloads, attachments, kiosk/RTC/platform/credentials/impersonation/global directories.
  if (HARD_DENY_PATTERNS.some((rx) => rx.test(path))) {
    return {
      allowed: false,
      kind: 'denied',
      code: 'QA_AUDITOR_ROUTE_DENIED',
      reason: 'This resource is restricted in QA Auditor read-only mode.'
    };
  }

  if (SHELL_READ_PATTERNS.some((rx) => rx.test(path))) {
    return { allowed: true, kind: 'shell', scope: 'shell' };
  }

  const normalizedScopes = normalizeQaAuditorScopes(scopes);
  for (const scopeKey of QA_AUDITOR_SCOPE_KEYS) {
    if (!normalizedScopes[scopeKey]) continue;
    const patterns = SCOPED_READ_PATTERNS[scopeKey] || [];
    if (patterns.some((rx) => rx.test(path))) {
      return { allowed: true, kind: 'read', scope: scopeKey };
    }
  }

  return {
    allowed: false,
    kind: 'denied',
    code: 'QA_AUDITOR_ROUTE_DENIED',
    reason: 'This screen or endpoint is not authorized for QA Auditor inspection.'
  };
}

const AGENCY_SCOPE_KEYS = new Set([
  'agencyId',
  'agency_id',
  'agencyIds',
  'agency_ids',
  'organizationId',
  'organization_id',
  'organizationIds',
  'organization_ids'
]);

const CROSS_AGENCY_FLAG_KEYS = new Set([
  'allAccessible',
  'all_accessible',
  'allAgencies',
  'all_agencies',
  'includeAllAgencies'
]);

/**
 * Verifies that every agency/organization identifier supplied anywhere in headers,
 * query, params, or body strictly matches Agency 450, and rejects cross-agency flags.
 */
export function qaAuditorAgencyScopeMatches(req, expectedAgencyId = QA_AUDITOR_AGENCY_ID) {
  const expected = Number(expectedAgencyId);
  if (!Number.isSafeInteger(expected) || expected !== QA_AUDITOR_AGENCY_ID) return false;

  const matchesSingle = (value) => {
    if (value === undefined || value === null || value === '') return true;
    if (Array.isArray(value)) return value.length > 0 && value.every(matchesSingle);
    if (typeof value === 'string' && value.includes(',')) {
      const parts = value.split(',').map((s) => s.trim()).filter(Boolean);
      return parts.length > 0 && parts.every(matchesSingle);
    }
    return (typeof value === 'number' || typeof value === 'string')
      && /^\d+$/.test(String(value).trim())
      && Number(value) === expected;
  };

  const header = req.headers?.['x-agency-id'];
  if (header !== undefined && header !== '' && !matchesSingle(header)) return false;

  const previewHeader = req.headers?.['x-auricwell-practice'];
  if (previewHeader !== undefined && previewHeader !== '' && !matchesSingle(previewHeader)) return false;

  let visited = 0;
  const inspect = (value, depth = 0) => {
    if (++visited > 2000 || depth > 20) return false;
    if (!value || typeof value !== 'object') return true;
    for (const [key, child] of Object.entries(value)) {
      if (AGENCY_SCOPE_KEYS.has(key)) {
        if (!matchesSingle(child)) return false;
      } else if (CROSS_AGENCY_FLAG_KEYS.has(key)) {
        const s = String(child ?? '').trim().toLowerCase();
        if (child === true || s === '1' || s === 'true') return false;
      } else if (!inspect(child, depth + 1)) {
        return false;
      }
    }
    return true;
  };

  return [req.query, req.body, req.params].every((container) => inspect(container));
}

/**
 * Response-level cross-agency leakage detector.
 * Scans a serialized/object response payload for any record carrying an explicit
 * agency_id or agencyId belonging to an agency other than Agency 450.
 * Returns { leaked: true, foreignAgencyId } if any cross-agency record is found.
 */
export function detectCrossAgencyResponseLeak(payload, expectedAgencyId = QA_AUDITOR_AGENCY_ID) {
  const expected = Number(expectedAgencyId);
  let visited = 0;
  const MAX_NODES = 10_000;
  const MAX_DEPTH = 16;

  function scan(node, depth = 0) {
    if (node == null || typeof node !== 'object' || depth > MAX_DEPTH || ++visited > MAX_NODES) {
      return null;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = scan(item, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    for (const [key, val] of Object.entries(node)) {
      if ((key === 'agency_id' || key === 'agencyId') && val != null && val !== '') {
        const num = Number(val);
        if (Number.isSafeInteger(num) && num > 0 && num !== expected) {
          return { leaked: true, foreignAgencyId: num, field: key };
        }
      } else if (val && typeof val === 'object') {
        const hit = scan(val, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  }

  return scan(payload) || { leaked: false };
}

/**
 * Extracts user IDs targeted by generic user/access-profile management requests
 * so ordinary user edits can never elevate or modify a QA Auditor account.
 */
export function qaAuditorTargetIds(req) {
  const path = normalizeRequestPath(req.originalUrl || req.path || '');
  const isUserRoute = /^\/api\/users(?:\/|$)/.test(path);
  const ids = new Set();
  const add = (value) => {
    if (Array.isArray(value)) { value.forEach(add); return; }
    if (/^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0) {
      ids.add(Number(value));
    }
  };
  const match = path.match(/^\/api\/users\/(\d+)(?:\/|$)/);
  if (match) add(match[1]);
  const keys = new Set(['userId', 'user_id', 'userIds', 'user_ids', 'targetUserId', 'target_user_id']);
  let visited = 0;
  const inspect = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || ++visited > 1000 || depth > 12) return;
    for (const [key, child] of Object.entries(value)) {
      if (keys.has(key) || (isUserRoute && key === 'ids')) add(child);
      else inspect(child, depth + 1);
    }
  };
  inspect(req.body);
  inspect(req.query);
  inspect(req.params);
  return [...ids];
}
