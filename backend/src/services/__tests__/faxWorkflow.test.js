import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), encrypt: vi.fn(), update: vi.fn(), get: vi.fn(), audit: vi.fn(), agency: vi.fn(), context: vi.fn(), identity: vi.fn() }));
vi.mock('../chatEncryption.service.js', () => ({ encryptChatText: m.encrypt }));
vi.mock('../auricwell/repository.js', () => ({ update: m.update, get: m.get, audit: m.audit }));
vi.mock('../auricwell/sharedPatients.js', () => ({ owningAgency: m.agency }));
vi.mock('../auricwell/clientMessaging.js', () => ({ linkedStaffMessagingContext: m.context }));
vi.mock('../auricwell/sharedProviders.js', () => ({ staffIdentity: m.identity }));
import { ensureFaxTicket, lockFaxIntakeSource, completeFaxIntakeSource } from '../faxWorkflow.service.js';
const ctx = { practiceId: 'practice', accountId: 'automation-account', actorType: 'staff', permissions: ['schedule'], settings: { phiActivatedAt: 'test' } };
const fax = { id: 'fax', kind: 'fax', data: { direction: 'received', from: '+17195550100' } };
const source = { practiceId: 'practice', faxId: 'fax', accountId: 'staff-account' };
beforeEach(() => {
  vi.resetAllMocks(); m.agency.mockResolvedValue(7); m.context.mockResolvedValue({ ...ctx, accountId: 'staff-account' });
  m.identity.mockResolvedValue({ active: true, userId: 9 }); m.get.mockResolvedValue(fax);
  m.encrypt.mockReturnValue({ ciphertextB64: 'encrypted', ivB64: 'iv', authTagB64: 'tag', keyId: 'v1' });
  m.execute.mockImplementation(async sql => sql.startsWith('SELECT') ? [[]] : [{ insertId: 31 }]);
});
it('creates an encrypted tenant ticket and notifications attributed to automation', async () => {
  await ensureFaxTicket(ctx, fax, m);
  const insert = m.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO support_tickets'));
  expect(insert[0]).toContain("NULL,'inbound_fax','fax'"); expect(insert[1]).toEqual([7,7,'encrypted','iv','tag','v1']);
  expect(JSON.stringify(m.execute.mock.calls)).not.toContain(fax.data.from);
  expect(m.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO notifications'))[0]).toContain("NULL,'notifyre_fax'");
  expect(m.audit).toHaveBeenCalledWith(ctx, 'fax.support_ticket_created', 'fax', { ticketId: 31 }, m);
});
it('does not duplicate a ticket or create tickets for sent faxes', async () => {
  m.execute.mockResolvedValue([[{ ticket_id: 31 }]]);
  await ensureFaxTicket(ctx, fax, m); expect(m.encrypt).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
  m.execute.mockClear(); await ensureFaxTicket(ctx, { ...fax, data: { direction: 'sent' } }, m); expect(m.execute).not.toHaveBeenCalled();
});
it('fails closed before inserting tickets if encryption is unavailable', async () => {
  m.encrypt.mockImplementation(() => { throw new Error('missing encryption'); });
  await expect(ensureFaxTicket(ctx, fax, m)).rejects.toThrow('missing encryption');
  expect(m.execute.mock.calls.some(([sql]) => sql.includes('INSERT'))).toBe(false);
});
it('rechecks the real staff identity, agency, fax permission and conflicting ticket links before creation', async () => {
  m.identity.mockResolvedValueOnce({ active: true, userId: 8 });
  await expect(lockFaxIntakeSource(source, 7, 9, m)).rejects.toMatchObject({ status: 403 });
  await expect(lockFaxIntakeSource(source, 8, 9, m)).rejects.toMatchObject({ status: 403 });
  m.context.mockResolvedValueOnce({ ...ctx, permissions: ['clinical'] });
  await expect(lockFaxIntakeSource(source, 7, 9, m)).rejects.toMatchObject({ status: 403 });
  m.execute.mockResolvedValueOnce([[{ client_id: null, ticket_client_id: 50 }]]);
  await expect(lockFaxIntakeSource(source, 7, 9, m)).rejects.toThrow('already linked');
  expect(m.get).not.toHaveBeenCalled();
});
it('locks a source once and links the same client, document, referral and ticket', async () => {
  const link = { ticket_id: 31, agency_id: 7, client_id: null, ticket_client_id: null };
  m.execute.mockResolvedValueOnce([[link]]);
  const locked = await lockFaxIntakeSource(source, 7, 9, m);
  expect(m.execute.mock.calls[0][0]).toContain('FOR UPDATE');
  await completeFaxIntakeSource(locked, 50, 60, 10, m);
  expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE support_tickets SET client_id'), [50,31,7]);
  expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'staff-account' }), fax, expect.objectContaining({ clientId: 50, phiDocumentId: 60, referralEntryId: 10 }), m);
});
