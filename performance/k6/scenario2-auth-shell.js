import { sleep } from 'k6';
import { ALPHA_ID, getJson, pickSession, postJson } from './lib/common.js';

export const options = {
  scenarios: {
    auth_shell: {
      executor: 'constant-vus',
      vus: Number(__ENV.PERF_VUS || 5),
      duration: __ENV.PERF_DURATION || '30s'
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.05']
  }
};

export default function () {
  const session = pickSession();

  // Simulates shell bootstrap + polling cadence hitting auth/securityEvidence + capabilities
  getJson('users_me', '/api/users/me', session, { agencyId: ALPHA_ID });
  getJson('notifications_counts', '/api/notifications/counts', session, { agencyId: ALPHA_ID });
  getJson('notifications_list', '/api/notifications?limit=25', session, { agencyId: ALPHA_ID });
  getJson('comm_unread_summary', `/api/communications/unread-summary?agencyId=${ALPHA_ID}`, session, { agencyId: ALPHA_ID });
  getJson('comm_attention_summary', `/api/communications/attention-summary?agencyId=${ALPHA_ID}`, session, { agencyId: ALPHA_ID });
  postJson('session_activity', '/api/auth/session-activity', { action: 'activity' }, session, { agencyId: ALPHA_ID });

  sleep(Number(__ENV.PERF_THINK_SEC || 0.25));
}
