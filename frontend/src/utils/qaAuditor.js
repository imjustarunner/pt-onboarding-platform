export const QA_AUDITOR_ROLE = 'qa_auditor';
export const QA_AUDITOR_AGENCY_ID = 450;
export const QA_AUDITOR_READ_ONLY_MESSAGE = 'This action is unavailable in QA Auditor read-only mode.';

const QA_AUDITOR_ALLOWED_POST_PATHS = new Set([
  '/auth/login',
  '/auth/identify',
  '/auth/logout',
  '/auth/session-activity',
  '/auth/verify-session-pin',
  '/auth/platform-session/heartbeat'
]);

export function isQaAuditorUser(user) {
  if (!user || typeof user !== 'object') return false;
  return String(user.role || '').trim().toLowerCase() === QA_AUDITOR_ROLE
    || String(user.effectiveRole || '').trim().toLowerCase() === QA_AUDITOR_ROLE
    || user.isQaAuditor === true
    || user.qaAuditorReadOnly === true
    || user.capabilities?.isQaAuditor === true
    || Boolean(user.qaAuditor);
}

export function qaAuditorAgencyLabel(user) {
  const name = user?.qaAuditor?.agencyName || 'AuricWell QA Demo';
  const id = Number(user?.qaAuditor?.agencyId || QA_AUDITOR_AGENCY_ID);
  return `${name} (Agency #${id})`;
}

export function isStoredQaAuditorSession() {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return false;
    return isQaAuditorUser(JSON.parse(raw));
  } catch {
    return false;
  }
}

export function isQaAuditorAllowedRequest(method, rawUrl) {
  const verb = String(method || 'get').toUpperCase();
  if (verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS') return true;
  const normalized = String(rawUrl || '').split('?')[0].replace(/^\/api(?=\/)/, '').replace(/\/+$/, '');
  return QA_AUDITOR_ALLOWED_POST_PATHS.has(normalized);
}
