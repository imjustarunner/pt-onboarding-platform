import { sleep } from 'k6';
import {
  ADMIN_SESSIONS,
  CONV_IDS,
  SUPERVISOR_SESSIONS,
  getJson,
  pickAgencyId,
  pickSession,
  postJson
} from './lib/common.js';

export const options = {
  scenarios: {
    mixed_workload: {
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
  const roll = (__VU * 13 + __ITER * 7) % 100;
  const session = pickSession();
  const aid = pickAgencyId(session, __ITER % 4 === 0);

  if (roll < 30) {
    // 30%: App shell bootstrap & notifications polling (Bottlenecks 2 & 3)
    getJson('users_me', '/api/users/me', session, { agencyId: aid });
    getJson('notifications_counts', '/api/notifications/counts', session, { agencyId: aid });
    getJson('comm_unread_summary', `/api/communications/unread-summary?agencyId=${aid}`, session, { agencyId: aid });
    postJson('session_activity', '/api/auth/session-activity', { action: 'activity' }, session, { agencyId: aid });
  } else if (roll < 70) {
    // 40%: Communications Hub & Unified Conversations (Bottleneck 1)
    getJson('hub_inbox', `/api/messages/hub/inbox?agencyId=${aid}&limit=50`, session, { agencyId: aid });
    getJson('hub_unread', `/api/messages/hub/unread?agencyId=${aid}`, session, { agencyId: aid });
    const convRes = getJson('comm_conversations', `/api/communications/conversations?agencyId=${aid}&bucket=inbox&limit=40`, session, { agencyId: aid });
    getJson('comm_attention', `/api/communications/attention-summary?agencyId=${aid}`, session, { agencyId: aid });
    let cid = null;
    try {
      const parsed = convRes.json();
      const list = parsed?.conversations || parsed?.items || [];
      if (Array.isArray(list) && list.length) {
        cid = list[(__VU + __ITER) % list.length]?.id;
      }
    } catch {}
    if (cid) {
      getJson('comm_conv_detail', `/api/communications/conversations/${cid}`, session, { agencyId: aid });
    }
  } else if (roll < 85) {
    // 15%: Supervisor clinical notes-to-sign (Bottleneck 5)
    const sup = pickSession(SUPERVISOR_SESSIONS);
    getJson('notes_to_sign_count', '/api/me/notes-to-sign/count', sup, { agencyId: aid });
    getJson('notes_to_sign_list', '/api/me/notes-to-sign', sup, { agencyId: aid });
  } else {
    // 15%: Office requests & SchoolCareBridge (Bottleneck 5)
    const adm = pickSession(ADMIN_SESSIONS);
    getJson('office_requests_summary', '/api/availability/admin/office-requests?summary=1', adm, { agencyId: aid });
    getJson('schoolcarebridge_my_schools', '/api/schoolcarebridge/my-schools', session, { agencyId: aid });
  }

  sleep(Number(__ENV.PERF_THINK_SEC || 0.3));
}
