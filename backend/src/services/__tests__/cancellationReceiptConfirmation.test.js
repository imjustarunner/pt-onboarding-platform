import { expect, it, vi } from 'vitest';
import { recordCancellationReceiptConfirmation, recordCancellationReceiptDelivery } from '../cancellationReceiptConfirmation.service.js';

const input = { receiptId: 30, agencyId: 2, clientId: 7, communicationId: 51,
  method: 'authenticated_email_reply' };
function fixture({ confirmedAt = null, metadata = {}, failJournal = false,
  journalPresent = true, unexpired = 1, deliveryStatus = 'sent' } = {}) {
  let state = { receipt: { id: 30, agency_id: 2, client_id: 7, communication_id: 51,
    confirmed_at: confirmedAt, delivery_status: deliveryStatus, unexpired }, metadata: structuredClone(metadata) };
  let tail = Promise.resolve(), clock = '2030-01-01T12:00:00Z', shouldFail = failJournal;
  const calls = [];
  const database = { getConnection: vi.fn(async () => {
    let work, unlock;
    return {
      async beginTransaction() { calls.push('begin'); },
      async commit() { if (work) state = work; calls.push('commit'); unlock?.(); unlock = null; },
      async rollback() { calls.push('rollback'); unlock?.(); unlock = null; },
      release() { calls.push('release'); },
      async execute(sql, values) {
        calls.push({ sql, values });
        expect((sql.match(/\?/g) || []).length).toBe(values.length);
        if (sql.includes('FROM cancellation_email_receipts r WHERE')) {
          expect(sql).toMatch(/FOR UPDATE$/);
          const previous = tail; tail = new Promise(resolve => { unlock = resolve; });
          await previous; work = structuredClone(state);
          const scoped = values.length === 1 || values.every((v, i) => v === [30, 2, 7, 51][i]);
          return [scoped ? [work.receipt] : []];
        }
        if (sql.includes('FROM user_communications WHERE')) return [journalPresent ? [{ id: 51, metadata: structuredClone(work.metadata),
          has_confirmation_provenance: Object.hasOwn(work.metadata, 'cancellationReceiptConfirmedAt')
            || Object.hasOwn(work.metadata, 'cancellationReceiptMethod') ? 1 : 0 }] : []];
        if (sql.startsWith('UPDATE cancellation_email_receipts')) {
          if (sql.includes('SET delivery_status=')) {
            work.receipt.delivery_status = values[0]; work.receipt.communication_id = values[1];
            return [{ affectedRows: 1 }];
          }
          work.receipt.confirmed_at = clock; return [{ affectedRows: 1 }];
        }
        if (sql.startsWith('UPDATE user_communications')) {
          if (shouldFail) { shouldFail = false; throw new Error('Synthetic provenance write failure'); }
          if (sql.includes("'$.cancellationReceiptId'")) {
            work.metadata.cancellationReceiptId = values[0]; return [{ affectedRows: 1 }];
          }
          work.metadata.cancellationReceiptConfirmedAt = work.receipt.confirmed_at;
          work.metadata.cancellationReceiptMethod = values[0];
          return [{ affectedRows: 1 }];
        }
        throw new Error(`Unexpected fixture SQL: ${sql}`);
      }
    };
  }) };
  return { state: () => state, calls, database, later: () => { clock = '2030-01-02T13:00:00Z'; },
    confirm: (options = {}) => recordCancellationReceiptConfirmation({ ...input, ...options, database }),
    deliver: (options = {}) => recordCancellationReceiptDelivery({ receiptId: 30, status: 'sent', communicationId: 51, ...options, database }) };
}

it('retains the first email timestamp and method on a later delivery or retry', async () => {
  const h = fixture({ metadata: { cancellationReceiptId: 30, unrelated: 'preserved' } });
  expect(await h.confirm()).toEqual({ confirmed: true, alreadyConfirmed: false });
  const first = structuredClone(h.state()); h.later();
  expect(await h.confirm()).toEqual({ confirmed: true, alreadyConfirmed: true });
  expect(h.state()).toEqual(first);
  expect(h.state().metadata).toEqual({ cancellationReceiptId: 30, unrelated: 'preserved',
    cancellationReceiptConfirmedAt: '2030-01-01T12:00:00Z', cancellationReceiptMethod: 'authenticated_email_reply' });
});

it.each(['recipient_button', 'authenticated_email_reply'])('keeps the first %s provenance when the other channel arrives', async method => {
  const h = fixture();
  const button = { tokenHash: 'a'.repeat(64), method: 'recipient_button', requireUnexpired: true };
  await h.confirm(method === 'recipient_button' ? button : {}); h.later();
  await h.confirm(method === 'recipient_button' ? {} : button);
  expect(h.state().metadata.cancellationReceiptMethod).toBe(method);
  expect(h.state().metadata.cancellationReceiptConfirmedAt).toBe('2030-01-01T12:00:00Z');
});

it('serializes competing channels around the same receipt', async () => {
  const h = fixture();
  const result = await Promise.all([h.confirm(), h.confirm({ tokenHash: 'a'.repeat(64), method: 'recipient_button', requireUnexpired: true })]);
  expect(result.filter(r => !r.alreadyConfirmed)).toHaveLength(1);
  expect(h.state().metadata.cancellationReceiptMethod).toBe('authenticated_email_reply');
  expect(h.calls.filter(c => c.sql?.startsWith('UPDATE cancellation_email_receipts'))).toHaveLength(1);
});

it('rolls back confirmation if provenance fails, allowing an idempotent inbound retry', async () => {
  const h = fixture({ failJournal: true });
  await expect(h.confirm()).rejects.toThrow('Synthetic provenance write failure');
  expect(h.state().receipt.confirmed_at).toBeNull();
  expect(h.state().metadata).toEqual({});
  await h.confirm(); expect(h.state().receipt.confirmed_at).toBeTruthy();
});

it('does not invent a method or later timestamp for a previously confirmed historical receipt', async () => {
  const h = fixture({ confirmedAt: '2029-12-01T09:00:00Z' });
  expect(await h.confirm()).toEqual({ confirmed: true, alreadyConfirmed: true });
  expect(h.state().metadata).toEqual({});
  expect(h.calls.some(c => c.sql?.startsWith('UPDATE'))).toBe(false);
});

it('preserves partial or pre-existing journal provenance instead of guessing its missing half', async () => {
  for (const metadata of [
    { cancellationReceiptConfirmedAt: '2029-12-01T09:00:00Z' },
    { cancellationReceiptMethod: 'recipient_button' },
    { cancellationReceiptConfirmedAt: null }
  ]) {
    const h = fixture({ metadata }); await h.confirm();
    expect(h.state().metadata).toEqual(metadata);
  }
});

it('does not confirm another tenant, unsent delivery, expired button or missing scoped journal', async () => {
  const other = fixture(); expect(await other.confirm({ agencyId: 3 })).toEqual({ confirmed: false });
  expect(other.state().receipt.confirmed_at).toBeNull();
  const pending = fixture({ deliveryStatus: 'pending' }); expect(await pending.confirm()).toEqual({ confirmed: false });
  const expired = fixture({ unexpired: 0 });
  expect(await expired.confirm({ tokenHash: 'a'.repeat(64), method: 'recipient_button', requireUnexpired: true }))
    .toEqual({ confirmed: false, expired: true });
  const missing = fixture({ journalPresent: false }); await expect(missing.confirm()).rejects.toThrow('scoped cancellation notice');
  expect(missing.state().receipt.confirmed_at).toBeNull();
});

it('validates the exact scope before acquiring a database connection', async () => {
  const h = fixture();
  await expect(h.confirm({ communicationId: null })).rejects.toThrow('exact tenant');
  await expect(h.confirm({ tokenHash: 'not-a-token', method: 'recipient_button' })).rejects.toThrow('token hash');
  expect(h.database.getConnection).not.toHaveBeenCalled();
});

it('serializes the delivery callback with confirmation and retains the same notice', async () => {
  const h = fixture({ deliveryStatus: 'pending', metadata: { unrelated: 'preserved' } });
  const [delivery, confirmation] = await Promise.all([h.deliver(), h.confirm()]);
  expect(delivery).toEqual({ recorded: true, communicationId: 51 });
  expect(confirmation).toEqual({ confirmed: true, alreadyConfirmed: false });
  expect(h.state().metadata).toEqual({ unrelated: 'preserved', cancellationReceiptId: 30,
    cancellationReceiptConfirmedAt: '2030-01-01T12:00:00Z', cancellationReceiptMethod: 'authenticated_email_reply' });
  const first = structuredClone(h.state());
  await h.deliver({ status: 'review' });
  expect(h.state()).toEqual(first);
});

it('refuses a competing callback notice and preserves accepted delivery on a later error', async () => {
  const h = fixture();
  await expect(h.deliver({ communicationId: 52 })).rejects.toMatchObject({ status: 409 });
  expect(h.state().receipt.communication_id).toBe(51);
  await h.deliver({ status: 'review' });
  expect(h.state().receipt.delivery_status).toBe('sent');
  expect(await h.confirm()).toEqual({ confirmed: true, alreadyConfirmed: false });
});

it('rolls back callback status if notice linking fails and never changes a different receipt link', async () => {
  const failing = fixture({ deliveryStatus: 'pending', failJournal: true });
  await expect(failing.deliver()).rejects.toThrow('Synthetic provenance write failure');
  expect(failing.state().receipt.delivery_status).toBe('pending');
  expect(failing.state().metadata).toEqual({});
  const different = fixture({ metadata: { cancellationReceiptId: 99 }, deliveryStatus: 'pending' });
  await expect(different.deliver()).rejects.toMatchObject({ status: 409 });
  expect(different.state().metadata.cancellationReceiptId).toBe(99);
  expect(different.state().receipt.delivery_status).toBe('pending');
});

it('does not use a late callback to backfill missing metadata for a historical confirmation', async () => {
  const h = fixture({ confirmedAt: '2029-12-01T09:00:00Z' });
  expect(await h.deliver()).toEqual({ recorded: false, alreadyConfirmed: true });
  expect(h.state().metadata).toEqual({});
  expect(h.calls.some(call => call.sql?.startsWith('UPDATE'))).toBe(false);
});
