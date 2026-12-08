import { describe, expect, it, vi } from 'vitest';
import { mailboxAccessCteSql } from '../privateMailboxPolicy.js';
import { createConversaUnreadSnapshot } from '../conversaUnreadSnapshot.js';

describe('Round 3 multi-organization batching & mailbox CTE scoping', () => {
  it('supports agencyIds array in mailboxAccessCteSql while preserving single-agency compatibility', () => {
    const single = mailboxAccessCteSql({ agencyId: 5, includeGlobal: true });
    expect(single).toContain('bi.agency_id=5 OR bi.agency_id IS NULL');

    const multi = mailboxAccessCteSql({ agencyIds: [12, 5, 12, 3], includeGlobal: true });
    expect(multi).toContain('bi.agency_id IN (3,5,12) OR bi.agency_id IS NULL');
    expect(multi).toContain('(poa.agency_id IN (3,5,12))');
    expect(multi).toContain('pi.agency_id IN (3,5,12) OR pi.agency_id IS NULL');

    const multiNoGlobal = mailboxAccessCteSql({ agencyIds: [7, 2], includeGlobal: false });
    expect(multiNoGlobal).toContain('(bi.agency_id IN (2,7))');
    expect(multiNoGlobal).not.toContain('IS NULL');

    const emptyNoGlobal = mailboxAccessCteSql({ agencyIds: [], includeGlobal: false });
    expect(emptyNoGlobal).toContain('WHERE 1=0');
  });

  it('rejects invalid agencyIds in mailboxAccessCteSql', () => {
    expect(() => mailboxAccessCteSql({ agencyIds: ['bad'] })).toThrow('Invalid mailbox agency');
    expect(() => mailboxAccessCteSql({ agencyIds: [0] })).toThrow('Invalid mailbox agency');
    expect(() => mailboxAccessCteSql({ agencyIds: '5' })).toThrow('Invalid mailbox agency');
  });

  it('uses readEmailBatch once in createConversaUnreadSnapshot and preserves partial-on-error semantics', async () => {
    const readEmail = vi.fn();
    const readEmailBatch = vi.fn().mockResolvedValue({ email: 4, group: 2 });
    const readChat = vi.fn().mockResolvedValue({ internal: 3 });
    const snapshot = createConversaUnreadSnapshot({
      listOrganizations: async () => [10, 2, 5, 2],
      readEmail,
      readEmailBatch,
      readChat,
      now: () => new Date('2026-12-08T12:00:00.000Z')
    });

    const result = await snapshot({ user: { id: 7 }, previewAgencyId: null });
    expect(readEmail).not.toHaveBeenCalled();
    expect(readEmailBatch).toHaveBeenCalledTimes(1);
    expect(readEmailBatch).toHaveBeenCalledWith({ id: 7 }, [2, 5, 10], true, null);
    expect(result).toEqual({
      version: 1,
      scope: 'all_authorized_organizations',
      unit: 'unread_conversations',
      status: 'complete',
      unread: 9,
      unreadByChannel: { email: 4, group: 2, internal: 3 },
      observedAt: '2026-12-08T12:00:00.000Z'
    });

    // Storage failure produces partial status with null counts (never a fake 0).
    readEmailBatch.mockRejectedValueOnce(new Error('ETIMEDOUT'));
    const failed = await snapshot({ user: { id: 7 }, previewAgencyId: null });
    expect(failed.status).toBe('partial');
    expect(failed.unread).toBeNull();
    expect(failed.unreadByChannel).toBeNull();

    // Aggregate denial requires fresh per-organization checks; only confirmed
    // per-organization denials contribute nothing.
    readEmail.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    readEmailBatch.mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { status: 403 }));
    const revoked = await snapshot({ user: { id: 7 }, previewAgencyId: null });
    expect(revoked.status).toBe('complete');
    expect(revoked.unread).toBe(3);
    expect(revoked.unreadByChannel).toEqual({ internal: 3 });
  });
});
