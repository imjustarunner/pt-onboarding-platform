import { beforeEach, describe, expect, it, vi } from 'vitest';
import { announceConversaReadResponse, CONVERSA_READ_STATE_EVENT, conversaUnreadIdentity,
  responseChangesConversaReadState } from '../conversaUnreadEvents.js';

const response = (url, method = 'post', data = {}, options = {}) => ({ status: 200,
  data: { ok: true }, config: { url, method, data, ...options } });
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
describe('shared read invalidation', () => {
  it.each(['/chat/threads/4/read', '/chat/threads/4/unread', '/chat/threads/4/archive',
    '/support-tickets/9/read', '/messages/hub/people/staff-3/unread'])('refreshes after a confirmed %s mutation', url => {
    expect(responseChangesConversaReadState(response(url))).toBe(true);
  });
  it('recognizes Axios-serialized conversation read bodies and leaves work-only changes separate', () => {
    expect(responseChangesConversaReadState(response('/communications/conversations/8', 'patch', '{"markRead":true}'))).toBe(true);
    expect(responseChangesConversaReadState(response('/communications/conversations/8', 'patch', { markUnread: true }))).toBe(true);
    expect(responseChangesConversaReadState(response('/communications/conversations/8', 'patch', { status: 'resolved' }))).toBe(false);
  });
  it('does not treat non-marking background details, counts, or failed writes as read receipts', () => {
    expect(responseChangesConversaReadState(response('/communications/conversations/8', 'get'))).toBe(true);
    expect(responseChangesConversaReadState(response('/communications/conversations/8', 'get', {}, { params: { markRead: 0 } }))).toBe(false);
    expect(responseChangesConversaReadState(response('/communications/conversations/8?markRead=false', 'get'))).toBe(false);
    expect(responseChangesConversaReadState(response('/communications/unread-summary', 'get'))).toBe(false);
    expect(responseChangesConversaReadState({ ...response('/chat/threads/4/read'), status: 403 })).toBe(false);
  });
  it.each(['views', 'read-messages'])('only refreshes on newly recorded %s receipts', action => {
    const value = response(`/chat/threads/4/${action}`);
    expect(responseChangesConversaReadState({ ...value, data: { ok: true, recordedViews: 0 } })).toBe(false);
    expect(responseChangesConversaReadState({ ...value, data: { ok: true, recordedViews: 2 } })).toBe(true);
    expect(responseChangesConversaReadState({ ...value, data: { ok: true, recordedViews: 0, readStateChanged: true } })).toBe(true);
    expect(responseChangesConversaReadState({ ...value, data: { ok: true, readAcknowledged: false, recordedViews: 0 } })).toBe(false);
  });
  it('refreshes after personal deletion without treating it as a whole-thread read', () => {
    expect(responseChangesConversaReadState(response('/chat/threads/4/messages/10/delete-for-me'))).toBe(true);
    const bulk=response('/chat/threads/4/messages/delete-for-me');
    expect(responseChangesConversaReadState({...bulk,data:{ok:true,deletedCount:2}})).toBe(true);
    expect(responseChangesConversaReadState({...bulk,data:{ok:true,deletedCount:0}})).toBe(false);
  });
  it('ignores the ordinary selected agency but retains actor, role and signed demo identity', () => {
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'provider' }));
    const original = conversaUnreadIdentity();
    localStorage.setItem('currentAgency', JSON.stringify({ id: 8 }));
    expect(conversaUnreadIdentity()).toBe(original);
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'support' }));
    expect(conversaUnreadIdentity()).not.toBe(original);
    sessionStorage.setItem('__pt_demo_window_agency__', JSON.stringify({ id: 8 }));
    expect(conversaUnreadIdentity()).toContain('demoAgency');
  });
  it('discards a success arriving after the account identity changed and emits no content payload', () => {
    const onChange = vi.fn(); window.addEventListener(CONVERSA_READ_STATE_EVENT, onChange);
    try {
      const value = response('/chat/threads/4/read', 'post', {}, { __conversaUnreadIdentity: conversaUnreadIdentity() });
      localStorage.setItem('sessionId', 'new-session');
      announceConversaReadResponse(value); expect(onChange).not.toHaveBeenCalled();
      value.config.__conversaUnreadIdentity = conversaUnreadIdentity();
      announceConversaReadResponse(value); expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange.mock.calls[0][0].detail).toBeNull();
    } finally { window.removeEventListener(CONVERSA_READ_STATE_EVENT, onChange); }
  });
});
