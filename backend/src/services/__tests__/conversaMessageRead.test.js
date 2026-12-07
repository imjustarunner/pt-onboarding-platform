import { describe, expect, it, vi } from 'vitest';
import { recordPersonalMessageReads } from '../conversaMessageRead.service.js';

const fixture = (overrides = {}) => {
  const options = { epoch: '4', role: 'provider', channel: 'secure', allowed: [10, 12], ...overrides };
  const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), execute: vi.fn(async (sql, params) => {
    if (sql.startsWith('SELECT CAST(epoch')) return [[{ epoch: options.epoch }]];
    if (sql.startsWith('SELECT t.id')) return [options.removed ? [] : [{ id: 3, agency_id: 2, message_channel: options.channel, role: options.role }]];
    if (sql.startsWith('SELECT m.id')) return [options.allowed.map(id => ({ id }))];
    return [{ affectedRows: 1 }];
  }) };
  const db = { execute: vi.fn(async () => [[{ role: options.role }]]), getConnection: vi.fn(async () => connection) };
  const authorizeThread = vi.fn(async () => {}), authorizeGuardian = vi.fn(async () => {});
  const read = (input = {}) => recordPersonalMessageReads({ userId: 7, threadId: 3, messageIds: [10, 12],
    observedReadEpoch: '4', secureOnly: true, ...input }, { db, authorizeThread, authorizeGuardian });
  return { read, db, connection, authorizeThread, authorizeGuardian };
};
describe('exact personal message receipts', () => {
  it('records only the exact returned IDs and never advances a thread watermark', async () => {
    const f = fixture(); expect(await f.read({ messageIds: [10, '10', 12] })).toMatchObject({ applied: true, readAcknowledged: true, recordedViews: 1 });
    const inserts = f.connection.execute.mock.calls.filter(([sql]) => sql.startsWith('INSERT IGNORE INTO chat_message_views'));
    expect(inserts).toHaveLength(1); expect(inserts[0][1]).toEqual([7, 3, 10, 12, 7]);
    expect(inserts[0][0]).toContain('client_secure_message_records');
    expect(inserts[0][0]).toContain('chat_message_deletes');
    expect(f.connection.execute.mock.calls.some(([sql]) => /SET last_read_message_id|MAX\(m.id\)/.test(sql))).toBe(false);
    expect(f.authorizeThread).toHaveBeenCalledOnce(); expect(f.connection.commit).toHaveBeenCalledOnce();
    expect(f.authorizeThread.mock.invocationCallOrder[0]).toBeLessThan(f.db.getConnection.mock.invocationCallOrder[0]);
  });
  it('leaves an older open unacknowledged after a deliberate Mark unread increments the epoch', async () => {
    const f = fixture({ epoch: '5' });
    expect(await f.read()).toMatchObject({ applied: false, stale: true, readAcknowledged: false, recordedViews: 0 });
    expect(f.authorizeThread).toHaveBeenCalledOnce();
    expect(f.connection.execute.mock.calls.some(([sql]) => sql.includes('chat_message_views'))).toBe(false);
  });
  it.each([undefined, null, 'invalid'])('rejects missing/invalid observed epoch %s without treating it as an explicit Mark read', async observedReadEpoch => {
    const f = fixture(); await expect(f.read({ observedReadEpoch })).rejects.toMatchObject({ status: 400 });
    expect(f.db.getConnection).not.toHaveBeenCalled();
  });
  it('rejects the whole batch if a message is hidden or belongs to another subject audience', async () => {
    const f = fixture({ allowed: [10] }); await expect(f.read()).rejects.toMatchObject({ status: 404 });
    expect(f.connection.execute.mock.calls.some(([sql]) => sql.startsWith('INSERT IGNORE INTO chat_message_views'))).toBe(false);
    expect(f.connection.rollback).toHaveBeenCalledOnce();
  });
  it.each(['client_guardian', 'client'])('finishes the %s disclosure check before acquiring the write connection', async role => {
    const f = fixture({ role }); await f.read();
    expect(f.authorizeGuardian).toHaveBeenCalledOnce();
    expect(f.authorizeGuardian).toHaveBeenCalledWith(7, 3);
    expect(f.authorizeGuardian.mock.invocationCallOrder[0]).toBeLessThan(f.db.getConnection.mock.invocationCallOrder[0]);
  });
  it('rolls back if current membership has ended before the transaction locks it', async () => {
    const f = fixture({ removed: true });
    await expect(f.read()).rejects.toMatchObject({ status: 404 });
    expect(f.connection.rollback).toHaveBeenCalledOnce(); expect(f.connection.commit).not.toHaveBeenCalled();
    expect(f.connection.execute.mock.calls.find(([sql]) => sql.startsWith('SELECT t.id'))[0]).toContain('FOR SHARE');
  });
  it.each([{ role: 'school_staff' }, { channel: 'internal' }])('does not widen secure receipt access for %j', async options => {
    const f = fixture(options); await expect(f.read()).rejects.toMatchObject({ status: 404 });
    expect(f.connection.execute.mock.calls.some(([sql]) => sql.startsWith('SELECT m.id'))).toBe(false);
  });
  it('keeps mobile and signed-preview agency ceilings', async () => {
    const f = fixture(); await expect(f.read({ strictAgencyId: 99, requireActiveAgency: true })).rejects.toMatchObject({ status: 404 });
    expect(f.authorizeThread).toHaveBeenCalledWith(7, 3, { requireActiveAgency: true });
  });
});
