import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../clinicalNoteCrypto.service.js', () => ({ maybeEncryptNotePayload: vi.fn(), maybeDecryptNotePayload: vi.fn() }));
vi.mock('../contactReminderToken.service.js', () => ({ publicAppBaseUrl: () => 'https://tenant.example.test' }));
import { createCancellationEmailReceipts } from '../cancellationEmailReceipt.service.js';

const token = 'a'.repeat(43);
function fixture(row = {}) {
  const database = { execute: vi.fn(async () => [[{ id: 30, delivery_status: 'sent', confirmed_at: null,
    expires_at: '2030-04-01 00:00:00', ...row }]]) };
  const confirmReceipt = vi.fn(async () => ({ confirmed: true, alreadyConfirmed: false }));
  const recordDelivery = vi.fn(async () => ({ recorded: true, communicationId: 51 }));
  const service = createCancellationEmailReceipts({ database, confirmReceipt, recordDelivery, now: () => new Date('2030-01-01T12:00:00Z') });
  return { database, confirmReceipt, recordDelivery, service };
}

it('delegates a deliberate recipient confirmation to the atomic first-confirmation boundary', async () => {
  const h = fixture();
  expect(await h.service.confirm(token)).toEqual({ confirmed: true });
  expect(h.confirmReceipt).toHaveBeenCalledExactlyOnceWith({ database: h.database,
    tokenHash: createHash('sha256').update(token).digest('hex'), method: 'recipient_button', requireUnexpired: true });
  expect(h.database.execute.mock.calls.every(([sql]) => sql.startsWith('SELECT'))).toBe(true);
});

it('does not rewrite an already confirmed receipt or invent its missing journal provenance', async () => {
  const h = fixture({ confirmed_at: '2029-12-01 09:00:00' });
  expect(await h.service.confirm(token)).toEqual({ confirmed: true });
  expect(h.confirmReceipt).not.toHaveBeenCalled();
  expect(h.database.execute.mock.calls.every(([sql]) => sql.startsWith('SELECT'))).toBe(true);
});

it('does not confirm on inspection, invalid tokens, expired links or unsent notifications', async () => {
  const h = fixture();
  expect(await h.service.inspect(token)).toEqual({ confirmed: false });
  await expect(h.service.confirm('bad-token')).rejects.toMatchObject({ status: 404 });
  expect(h.confirmReceipt).not.toHaveBeenCalled();
  const expired = fixture({ expires_at: '2029-01-01 00:00:00' });
  await expect(expired.service.confirm(token)).rejects.toMatchObject({ status: 410 });
  expect(expired.confirmReceipt).not.toHaveBeenCalled();
  const pending = fixture({ delivery_status: 'pending' });
  await expect(pending.service.confirm(token)).rejects.toMatchObject({ status: 409 });
  expect(pending.confirmReceipt).not.toHaveBeenCalled();
});

it('honors a concurrent confirmation and does not claim success when the atomic write is refused', async () => {
  const h = fixture();
  h.confirmReceipt.mockResolvedValueOnce({ confirmed: true, alreadyConfirmed: true });
  expect(await h.service.confirm(token)).toEqual({ confirmed: true });
  h.confirmReceipt.mockResolvedValueOnce({ confirmed: false });
  await expect(h.service.confirm(token)).rejects.toMatchObject({ status: 409 });
  h.confirmReceipt.mockRejectedValueOnce(new Error('Synthetic journal transaction failure'));
  await expect(h.service.confirm(token)).rejects.toThrow('Synthetic journal transaction failure');
});

it('uses the same receipt boundary for delivery callbacks without an independent journal overwrite', async () => {
  const h = fixture();
  expect(await h.service.sent(30, 'sent', 51)).toEqual({ recorded: true, communicationId: 51 });
  expect(h.recordDelivery).toHaveBeenCalledExactlyOnceWith({ database: h.database, receiptId: 30, status: 'sent', communicationId: 51 });
  expect(h.database.execute).not.toHaveBeenCalled();
});
