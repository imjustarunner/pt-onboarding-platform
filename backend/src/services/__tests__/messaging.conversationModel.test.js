import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
import pool from '../../config/database.js';
import Conversation from '../../models/CommunicationConversation.model.js';
import { authoritativeConversationTicketSql } from '../conversationTicketPolicy.js';
beforeEach(() => { vi.clearAllMocks(); });
describe('conversation persistence', () => {
  it('loads the newest messages and returns them in chronological order', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 202 }, { id: 201 }]]).mockResolvedValueOnce([[]]);
    expect((await Conversation.listMessages(1)).map((m) => m.id)).toEqual([201, 202]);
    expect(pool.execute.mock.calls[0][0]).toContain('ORDER BY m.id DESC');
  });
  it('does not erase an unsent draft when another email arrives', async () => {
    pool.execute.mockResolvedValueOnce([{ insertId: 2 }]).mockResolvedValueOnce([{ affectedRows: 1 }]);
    await Conversation.addMessage({ conversationId: 1, direction: 'inbound', bodyText: 'A new reply' });
    expect(pool.execute.mock.calls[1][0]).not.toContain('draft_body = NULL');
  });
  it('clears the draft when its outbound message is queued', async () => {
    pool.execute.mockResolvedValueOnce([{ insertId: 2 }]).mockResolvedValueOnce([{ affectedRows: 1 }]);
    await Conversation.addMessage({ conversationId: 1, direction: 'outbound', bodyText: 'My reply', sendStatus: 'scheduled' });
    expect(pool.execute.mock.calls[1][0]).toContain('draft_body = NULL');
  });
  it('scopes a personal mailbox provider-thread lookup to that mailbox', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    await Conversation.findByExternalThreadId(2, 'gmail-thread', 7);
    expect(pool.execute.mock.calls[0][0]).toContain('AND inbox_id = ?');
    expect(pool.execute.mock.calls[0][1]).toEqual([2, 'gmail-thread', 7]);
  });
  it('does not add another participant row for each reply from the same person', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 8 }]]);
    expect(await Conversation.upsertParticipant(1, { email: 'ALICE@example.org' })).toBe(8);
    expect(pool.execute).toHaveBeenCalledTimes(1);
    expect(pool.execute.mock.calls[0][1]).toEqual([1, 'alice@example.org']);
  });
  it('paginates older messages with a stable exclusive ID cursor', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 199 }]]).mockResolvedValueOnce([[]]);
    await Conversation.listMessages(1, { beforeId: 200 });
    expect(pool.execute.mock.calls[0][0]).toContain('AND m.id < 200');
  });
  it('applies the inbox cursor before limiting, including tied conversation timestamps', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    const cursor = { at: '2026-11-19T18:15:00.000Z', source: 1, id: 200 };
    await Conversation.list({ agencyId: 2, userId: 3, limit: 81, feedCursor: cursor });
    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain('COALESCE(c.last_message_at,c.updated_at,c.created_at) = ? AND c.id < ?');
    expect(params.slice(-3)).toEqual([new Date(cursor.at), new Date(cursor.at), 200]);
    expect(sql).toContain('LIMIT 81 OFFSET 0');
  });
  it('keeps claimed email work independent of unread state before pagination', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    await Conversation.list({ agencyId: 2, userId: 3, category: 'claimed_ticket_notices', filter: 'all' });
    const sql = pool.execute.mock.calls[0][0];
    expect(sql).toContain("(c.channel='email' AND t.id IS NOT NULL AND t.claimed_by_user_id IS NOT NULL)");
    const beforePage = sql.slice(sql.indexOf('authorized_conversations AS'),sql.indexOf('inbox_policy_conversations AS'));
    expect(beforePage).not.toContain('communication_conversation_reads');
    expect(beforePage).not.toContain('c.snoozed_until <= ?');
    expect(sql).toContain("'correspondence'");
  });

  it('counts claimed work separately from personal unread totals', async () => {
    pool.execute.mockResolvedValueOnce([[{ channel: 'group', inbox_id: 7, claimed_ticket_notices: 2, unread_count: 3 }]])
      .mockResolvedValueOnce([[]]);
    const summary = await Conversation.attentionSummary({ agencyId: 2, userId: 3 });
    expect(summary.unread).toBe(3);
    expect(summary.claimedTicketNoticesByChannel).toEqual({group:2});
    expect(summary.claimedTicketNoticesByInbox).toEqual({7:2});
    expect(pool.execute.mock.calls[0][0]).toContain('SUM(claimed_ticket AND NOT unknown_sender)');
  });

  it('keeps unknown senders outside ordinary feeds even for managers', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    await Conversation.list({ agencyId:2,userId:3,isAdminViewer:true,canReviewUnknown:true });
    expect(pool.execute.mock.calls[0][0]).toContain('COALESCE(c.is_unknown_sender, 0) = 0');
  });
  it('rejects an unauthorized unknown-review list before querying message data', async () => {
    await expect(Conversation.list({agencyId:2,userId:3,filter:'unknown'})).rejects.toMatchObject({status:403});
    expect(pool.execute).not.toHaveBeenCalled();
  });
  it('filters routing holds before pagination and counts for nonreviewers', async () => {
    pool.execute.mockResolvedValue([[]]);
    await Conversation.list({agencyId:2,userId:3});
    await Conversation.attentionSummary({agencyId:2,userId:3});
    for (const [sql] of pool.execute.mock.calls) {
      expect(sql).toContain('routing_hold.agency_id=c.agency_id AND routing_hold.needs_review=1');
    }
  });
  it('preserves a draft while attachments are still being prepared', async () => {
    pool.execute.mockResolvedValueOnce([{ insertId: 2 }]);
    await Conversation.addMessage({ conversationId: 1, direction: 'outbound', bodyText: 'Draft', sendStatus: 'preparing' });
    expect(pool.execute).toHaveBeenCalledTimes(1);
  });

  it.each(['detail', 'list', 'summary', 'unread_summary'])('excludes related email app tickets consistently from %s ownership projections', async path => {
    pool.execute.mockResolvedValue([[]]);
    if (path === 'detail') await Conversation.findById(11);
    if (path === 'list') await Conversation.list({ agencyId: 2, userId: 12, scopeToUserId: 12, filter: 'assigned' });
    if (path === 'summary') await Conversation.attentionSummary({ agencyId: 2, userId: 12, scopeToUserId: 12 });
    if (path === 'unread_summary') await Conversation.attentionSummary({ agencyId: 2, userId: 12, scopeToUserId: 12, unreadOnly: true });
    const sql = pool.execute.mock.calls[0][0];
    const joins = sql.match(/LEFT JOIN support_tickets t ON[^\n]+/g);
    expect(joins.length).toBeGreaterThan(0);
    expect(joins.every(join => join.includes(authoritativeConversationTicketSql()))).toBe(true);
    if (path === 'detail' || path === 'list') {
      expect(sql).toContain('AS ticket_relationship');
      expect(sql).toContain("related_ticket.source_channel='app'");
    }
    if (path !== 'detail') {
      expect(sql).toContain("private_box.kind='personal'");
      expect(sql).toContain('inferred_owner_user_id');
    }
  });

});
