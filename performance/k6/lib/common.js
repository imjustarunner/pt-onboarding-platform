import http from 'k6/http';
import { check } from 'k6';
import { Rate, Trend } from 'k6/metrics';

export const BASE_URL = (__ENV.PERF_TARGET_URL || 'http://127.0.0.1:38080').replace(/\/$/, '');
const SESSIONS_PATH = __ENV.PERF_SESSIONS_FILE || '/tmp/perf-bench-sessions.json';

export const sessionsData = JSON.parse(open(SESSIONS_PATH));
export const SESSIONS = sessionsData.sessions || [];
export const ALPHA_ID = sessionsData.alphaAgencyId;
export const BETA_ID = sessionsData.betaAgencyId;
export const PLOTLINE_ID = sessionsData.plotlineAgencyId;
export const CONV_IDS = sessionsData.conversationIds || [];
export const SUPERVISOR_SESSIONS = SESSIONS.filter((s) => s.role === 'supervisor');
export const ADMIN_SESSIONS = SESSIONS.filter((s) => s.role === 'admin' || s.role === 'super_admin');

export const epErrors = new Rate('endpoint_errors');
export const epDuration = new Trend('endpoint_duration', true);

export function pickSession(pool = SESSIONS) {
  const list = pool.length ? pool : SESSIONS;
  const idx = ((__VU - 1) + __ITER) % list.length;
  return list[idx];
}

export function pickAgencyId(session, preferBeta = false) {
  const ids = session?.agencyIds || [];
  if (preferBeta && BETA_ID && ids.includes(BETA_ID)) return BETA_ID;
  return ALPHA_ID;
}

export function authHeaders(session, agencyId = ALPHA_ID) {
  const h = {
    Authorization: `Bearer ${session.token}`,
    Accept: 'application/json'
  };
  if (agencyId) h['X-Agency-Id'] = String(agencyId);
  return h;
}

export function getJson(tag, path, session, { agencyId = ALPHA_ID, expectedStatuses = [200] } = {}) {
  const res = http.get(`${BASE_URL}${path}`, {
    headers: authHeaders(session, agencyId),
    tags: { endpoint: tag }
  });
  const ok = expectedStatuses.includes(res.status);
  epErrors.add(!ok, { endpoint: tag });
  epDuration.add(res.timings.duration, { endpoint: tag });
  check(res, { [`${tag} status ok`]: () => ok });
  return res;
}

export function postJson(tag, path, payload, session, { agencyId = ALPHA_ID, expectedStatuses = [200] } = {}) {
  const h = authHeaders(session, agencyId);
  h['Content-Type'] = 'application/json';
  const res = http.post(`${BASE_URL}${path}`, JSON.stringify(payload || {}), {
    headers: h,
    tags: { endpoint: tag }
  });
  const ok = expectedStatuses.includes(res.status);
  epErrors.add(!ok, { endpoint: tag });
  epDuration.add(res.timings.duration, { endpoint: tag });
  check(res, { [`${tag} status ok`]: () => ok });
  return res;
}
