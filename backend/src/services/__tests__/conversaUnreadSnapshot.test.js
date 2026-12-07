import { describe, expect, it, vi } from 'vitest';
import { createConversaUnreadSnapshot } from '../conversaUnreadSnapshot.js';

const user = { id: 17, role: 'provider' };
const fixture = (overrides = {}) => {
  const dependencies = {
    listOrganizations: vi.fn(async () => [2, 5, 2]),
    readEmail: vi.fn(async (_user, id) => ({ email: id === 2 ? 2 : 3 })),
    readChat: vi.fn(async () => ({ internal: 4, group: 1 })),
    now: () => new Date('2026-12-06T20:00:00Z'), ...overrides
  };
  return { dependencies, read: createConversaUnreadSnapshot(dependencies) };
};
describe('authoritative unread snapshot', () => {
  it('counts all current organizations and one global chat set, not event copies per organization', async () => {
    const { read, dependencies } = fixture();
    expect(await read({ user })).toMatchObject({ version: 1, status: 'complete',
      scope: 'all_authorized_organizations', unit: 'unread_conversations', unread: 10,
      unreadByChannel: { email: 5, internal: 4, group: 1 } });
    expect(dependencies.readChat).toHaveBeenCalledTimes(1);
    expect(dependencies.readEmail.mock.calls.map(call => call.slice(1, 3))).toEqual([[2, true], [5, false]]);
  });
  it('does not publish an email-only total when chat is unavailable', async () => {
    const { read } = fixture({ readChat: async () => { throw new Error('storage unavailable'); } });
    expect(await read({ user })).toMatchObject({ status: 'partial', unread: null, unreadByChannel: null });
  });
  it('does not publish a misleading zero or scoped result when one organization fails', async () => {
    const { read } = fixture({ readEmail: async (_u, id) => {
      if (id === 5) throw new Error('timeout'); return { email: 2 };
    } });
    const value = await read({ user });
    expect(value).toMatchObject({ status: 'partial', unread: null, unreadByChannel: null });
    expect(Object.keys(value)).not.toContain('pages');
  });
  it('removes a newly revoked organization instead of preserving its count', async () => {
    const { read } = fixture({ readEmail: async (_u, id) => {
      if (id === 5) throw Object.assign(new Error('denied'), { status: 403 }); return { email: 2 };
    } });
    expect(await read({ user })).toMatchObject({ status: 'complete', unread: 7 });
  });
  it('retains the one global email partition if the first enumerated organization was revoked', async () => {
    const readEmail = vi.fn(async (_u, id, includeGlobal) => {
      if (id === 2) throw Object.assign(new Error('denied'), { status: 403 });
      return { email: includeGlobal ? 6 : 3 };
    });
    const { read } = fixture({ readEmail });
    expect(await read({ user })).toMatchObject({ status: 'complete', unread: 11 });
    expect(readEmail.mock.calls.map(call => call.slice(1, 3))).toEqual([[2, true], [5, false], [5, true]]);
  });
  it('keeps a preview restricted and excludes global email scope', async () => {
    const { read, dependencies } = fixture({ listOrganizations: vi.fn(async (_u, preview) => [preview]) });
    await read({ user, previewAgencyId: 5 });
    expect(dependencies.readEmail).toHaveBeenCalledWith(user, 5, false, 5);
    expect(dependencies.readChat).toHaveBeenCalledWith(user, 5);
  });
  it.each([null, { email: -1 }, { email: 1.5 }, { email: 'invalid' }, { email: null }, { email: '' }, { email: false }])('rejects malformed successful component %j', async malformed => {
    const { read } = fixture({ readEmail: async () => malformed });
    expect(await read({ user })).toMatchObject({ status: 'partial', unread: null });
  });
  it('does not publish an integer-overflow total', async () => {
    const { read } = fixture({ readEmail: async () => ({ email: Number.MAX_SAFE_INTEGER }), readChat: async () => ({ internal: 1 }) });
    expect(await read({ user })).toMatchObject({ status: 'partial', unread: null });
  });
  it('propagates membership failure rather than choosing a default organization', async () => {
    const { read } = fixture({ listOrganizations: async () => { throw new Error('membership unavailable'); } });
    await expect(read({ user })).rejects.toThrow('membership unavailable');
  });
});
