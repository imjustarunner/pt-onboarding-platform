import { describe, it, expect } from 'vitest';
import { completeUnreadSnapshot, unreadBadgePresentation } from '../conversaUnreadSnapshot.js';
describe('unread snapshot presentation', () => {
  it('never labels a partial or malformed aggregate complete', () => {
    for (const value of [null, {}, { version: 1, status: 'partial', unread: 0 }, { version: 1, scope: 'all_authorized_organizations', unit: 'unread_conversations', status: 'complete', unread: 7, unreadByChannel: { email: 3 } }]) expect(completeUnreadSnapshot(value)).toBeNull();
  });
  it('distinguishes an observed zero from unavailable and initial loading', () => {
    expect(unreadBadgePresentation({ count: 0, status: 'complete', known: true })).toEqual({ text: '', title: '0 unread conversations across your authorized organizations.' });
    expect(unreadBadgePresentation({ count: 0, status: 'unavailable', known: false }).text).toBe('?');
    expect(unreadBadgePresentation({ count: 0, status: 'loading', known: false }).text).toBe('');
  });
});
