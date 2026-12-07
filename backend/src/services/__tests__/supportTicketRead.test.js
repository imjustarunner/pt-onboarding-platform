import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn(async () => [{ affectedRows: 1 }]) } }));
import pool from '../../config/database.js';
import { markSupportTicketRead, ticketUnreadSql } from '../supportTicketRead.service.js';
beforeEach(() => {
  vi.clearAllMocks();
  pool.execute.mockImplementation(async sql => sql.includes('SELECT MAX(id)') ? [[{id: 44}]]
    : sql.startsWith('SELECT id FROM support_ticket_messages') ? [[{id:44}]] : [{affectedRows:1}]);
});

it('persists a personal read watermark and synchronizes its email without changing ticket status or ownership', async () => {
  const readBefore = new Date('2026-11-18T17:00:00Z');
  await markSupportTicketRead({ ticketId: 101, userId: 5, readBefore });
  expect(pool.execute).toHaveBeenCalledTimes(4);
  const writes=pool.execute.mock.calls.filter(([sql])=>sql.startsWith('INSERT'));
  expect(writes).toHaveLength(2);
  for (const [sql, params] of writes) {
    expect(sql).toContain('LEAST(');
    expect(params).toEqual([5, readBefore, 0, 44, 101]);
    expect(sql).not.toMatch(/UPDATE support_tickets|SET status|SET claimed_by/);
  }
});
it('finds newer messages from other people and honors an explicit unread state', () => {
  const sql = ticketUnreadSql(5);
  expect(sql).toContain('rm.author_user_id<>5');
  expect(sql).toContain('COALESCE(rm.is_deleted,0)=0');
  expect(sql).toContain('tr.forced_unread=0');
  expect(sql).toContain('tr.last_read_at>=');
  expect(() => ticketUnreadSql('5 OR 1=1')).toThrow();
});
it('can keep a ticket unread without modifying its work status', async () => {
  await markSupportTicketRead({ ticketId: 101, userId: 5, unread: true });
  expect(pool.execute.mock.calls.filter(([sql])=>sql.startsWith('INSERT')).every(([,params])=>params[2]===1)).toBe(true);
});

it('does not let reading related app work mark its legacy email conversation read', async () => {
  await markSupportTicketRead({ ticketId: 101, userId: 5 });
  const [sql] = pool.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO communication_conversation_reads'));
  expect(sql).toContain("AND NOT (c.channel='email' AND EXISTS");
  expect(sql).toContain("related_ticket.source_channel='app'");
  expect(sql).toContain('related_ticket.agency_id <=> c.agency_id');
});

it('uses the returned canonical body position without querying a later latest message', async () => {
  await markSupportTicketRead({ticketId:101,userId:5,messageId:44});
  expect(pool.execute.mock.calls.some(([sql])=>sql.includes('SELECT MAX(id)'))).toBe(false);
  const writes=pool.execute.mock.calls.filter(([sql])=>sql.startsWith('INSERT'));
  expect(writes.every(([,params])=>params.includes(44))).toBe(true);
  expect(ticketUnreadSql(5)).toContain('ur.id>tr.last_read_message_id');
});
it('rejects a canonical position from another thread before writing any receipt', async () => {
  pool.execute.mockResolvedValue([[]]);
  await expect(markSupportTicketRead({ticketId:101,userId:5,messageId:98})).rejects.toMatchObject({status:409});
  expect(pool.execute.mock.calls.some(([sql])=>sql.startsWith('INSERT'))).toBe(false);
});
