import { sleep } from 'k6';
import { CONV_IDS, getJson, pickAgencyId, pickSession } from './lib/common.js';

export const options = {
  scenarios: {
    comm_heavy: {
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
  const aid = pickAgencyId(session, __ITER % 3 === 0);

  // 1. Messages Hub Inbox + Unread + Start Directory
  getJson('hub_inbox', `/api/messages/hub/inbox?agencyId=${aid}&limit=50`, session, { agencyId: aid });
  getJson('hub_unread', `/api/messages/hub/unread?agencyId=${aid}`, session, { agencyId: aid });
  getJson('hub_start_directory', `/api/messages/hub/start-directory?agencyId=${aid}&allAgencies=false&perSection=40`, session, { agencyId: aid });

  // 2. Unified Conversations (email / sms / all) + Inboxes + Attention Summary
  const bucket = __ITER % 2 === 0 ? 'inbox' : 'unread';
  const convRes = getJson('comm_conversations', `/api/communications/conversations?agencyId=${aid}&bucket=${bucket}&limit=40`, session, { agencyId: aid });
  getJson('comm_inboxes', `/api/communications/inboxes?agencyId=${aid}`, session, { agencyId: aid });
  getJson('comm_attention', `/api/communications/attention-summary?agencyId=${aid}`, session, { agencyId: aid });

  // 3. Thread detail (from user's own visible conversation list, fallback to safe alpha conv)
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

  sleep(Number(__ENV.PERF_THINK_SEC || 0.25));
}
