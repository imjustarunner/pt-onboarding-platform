import { sleep } from 'k6';
import { ADMIN_SESSIONS, ALPHA_ID, SUPERVISOR_SESSIONS, getJson, pickSession } from './lib/common.js';

export const options = {
  scenarios: {
    clinical_office: {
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
  const sup = pickSession(SUPERVISOR_SESSIONS);
  const adm = pickSession(ADMIN_SESSIONS);

  // Supervisor clinical notes-to-sign + count
  getJson('notes_to_sign_count', '/api/me/notes-to-sign/count', sup, { agencyId: ALPHA_ID });
  getJson('notes_to_sign_list', '/api/me/notes-to-sign', sup, { agencyId: ALPHA_ID });

  // Office admin requests summary & full queue
  getJson('office_requests_summary', '/api/availability/admin/office-requests?summary=1', adm, { agencyId: ALPHA_ID });
  getJson('office_requests_list', '/api/availability/admin/office-requests', adm, { agencyId: ALPHA_ID });

  // SchoolCareBridge sequential N+1 school membership check
  getJson('schoolcarebridge_my_schools', '/api/schoolcarebridge/my-schools', sup, { agencyId: ALPHA_ID });

  sleep(Number(__ENV.PERF_THINK_SEC || 0.25));
}
