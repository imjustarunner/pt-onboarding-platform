import { describe, expect, it } from 'vitest';
import { conversationBodyReadReceipt, earliestReadEpoch, responseReadEpoch, validReadEpoch } from '../conversaMessageReceipt.js';
describe('captured message receipt positions', () => {
  it('uses the oldest body epoch across a subject open, not a newer summary or wall clock', () => {
    expect(earliestReadEpoch(['4', '5', '4'])).toBe('4');
    expect(responseReadEpoch({ headers: { 'x-conversa-read-epoch': '4' } })).toBe('4');
    expect(responseReadEpoch({ data: { readEpoch: '5' } })).toBe('5');
  });
  it('refuses a partial, missing or imprecise read version', () => {
    expect(earliestReadEpoch(['4', null])).toBeNull(); expect(earliestReadEpoch([])).toBeNull();
    expect(validReadEpoch(Number.MAX_SAFE_INTEGER + 1)).toBeNull();
    expect(validReadEpoch('18446744073709551616')).toBeNull(); expect(validReadEpoch('4garbage')).toBeNull();
  });
  it('bounds native and projected ticket reads to the returned, uncancelled body', () => {
    expect(conversationBodyReadReceipt({ readEpoch: '4', conversation: { channel: 'email' }, messages: [
      { id: 20, support_ticket_message_id: 30 }, { id: 24, support_ticket_message_id: 34, send_status: 'cancelled' },
      { id: 23, support_ticket_message_id: 33, send_status: 'preparing' }
    ] })).toEqual({ markRead: true, observedReadEpoch: '4', messageId: 20, ticketMessageId: 30 });
    expect(conversationBodyReadReceipt({ readEpoch: '4', messages: [{ id: 20 }] })).toMatchObject({ ticketMessageId: 0 });
  });
  it('uses only inbound SMS log IDs and never invents a read from an empty or unversioned body', () => {
    expect(conversationBodyReadReceipt({ readEpoch: '4', conversation: { channel: 'sms' }, messages: [
      { id: 'sms-log-10', direction: 'inbound' }, { id: 'sms-log-20', direction: 'outbound' },
      { id: 'sms-log-30', direction: 'inbound', is_internal_note: true }
    ] })).toEqual({ markRead: true, observedReadEpoch: '4', messageId: 0, ticketMessageId: 0, smsMessageLogId: 10 });
    expect(conversationBodyReadReceipt({ messages: [{ id: 2 }] })).toBeNull();
    expect(conversationBodyReadReceipt({ readEpoch: '4', messages: [] })).toBeNull();
  });
});
