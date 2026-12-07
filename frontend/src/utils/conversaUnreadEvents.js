// This module has no API/store dependency, so every communications surface can
// invalidate the same count authority without importing one another.
export const CONVERSA_READ_STATE_EVENT = 'pt:conversa-read-state';

export function conversaUnreadIdentity() {
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    // Ordinary agency selection is deliberately absent. A signed demo window
    // is a different authorization context and remains part of the identity.
    return JSON.stringify({
      session: localStorage.getItem('sessionId'), token: localStorage.getItem('authToken'),
      userId: user?.id ?? null, role: user?.role ?? null,
      scopedAgencyId: user?.scopedAgencyId ?? null,
      demoToken: sessionStorage.getItem('__pt_demo_window_token__'),
      demoAgency: sessionStorage.getItem('__pt_demo_window_agency__')
    });
  } catch { return null; }
}

const bodyOf = config => {
  try { return typeof config?.data === 'string' ? JSON.parse(config.data) : config?.data || {}; }
  catch { return {}; }
};

export function responseChangesConversaReadState(response) {
  if (Number(response?.status || 200) >= 400 || response?.data?.ok === false || response?.data?.error
    || response?.data?.readAcknowledged === false || response?.data?.applied === false) return false;
  const config = response?.config || {};
  const method = String(config.method || 'get').toLowerCase();
  let url;
  try { url = new URL(String(config.url || ''), 'https://conversa.invalid'); } catch { return false; }
  const path = url.pathname.replace(/^\/api(?=\/)/, '');
  const body = bodyOf(config);
  if (method === 'post' && /^\/chat\/threads\/\d+\/(read|read-messages|unread|views|archive|delete-for-me)$/.test(path)) {
    // New view receipts report actual inserts; repeated visibility callbacks
    // should not cause another global count scan.
    return !/\/(views|read-messages)$/.test(path) || response.data?.readStateChanged === true
      || response.data?.recordedViews == null || Number(response.data.recordedViews) > 0;
  }
  if(method==='post' && /^\/chat\/threads\/\d+\/messages\/(?:\d+\/)?delete-for-me$/.test(path))return response.data?.deletedCount!==0;
  if (method === 'post' && (/^\/support-tickets\/(\d+|client-thread)\/read$/.test(path)
    || /^\/messages\/hub\/people\/[^/]+\/unread$/.test(path))) return true;
  if (method === 'patch' && /^\/communications\/conversations\/\d+$/.test(path)) {
    return body.markRead === true || body.markUnread === true
      || ['archived', 'archived_at', 'snoozedUntil', 'snoozed_until'].some(key => Object.prototype.hasOwnProperty.call(body, key));
  }
  if (method === 'get' && (/^\/communications\/conversations\/\d+$/.test(path)
    || /^\/messages\/hub\/people\/[^/]+\/timeline$/.test(path))) {
    const markRead = config.params?.markRead ?? url.searchParams.get('markRead');
    return !['0', 'false'].includes(String(markRead));
  }
  return false;
}

export function announceConversaReadResponse(response) {
  if (typeof window === 'undefined' || !responseChangesConversaReadState(response)
    || response?.config?.__conversaUnreadIdentity !== conversaUnreadIdentity()) return;
  // No message content, tenant IDs, or credentials enter the event payload.
  window.dispatchEvent(new CustomEvent(CONVERSA_READ_STATE_EVENT));
}
