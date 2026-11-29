import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), get: vi.fn(), ticket: vi.fn(), download: vi.fn(), read: vi.fn(), suggest: vi.fn(), draft: vi.fn(), identity: vi.fn(), configured: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute } }));
vi.mock('../auricwell/repository.js', () => ({ get: m.get, transaction: fn => fn({ execute: m.execute }), lockPractice: vi.fn() }));
vi.mock('../auricwell/sharedPatients.js', () => ({ owningAgency: async () => 7 }));
vi.mock('../auricwell/sharedProviders.js', () => ({ staffIdentity: m.identity }));
vi.mock('../auricwell/faxMessaging.js', () => ({ downloadFax: m.download }));
vi.mock('../faxWorkflow.service.js', () => ({ ensureFaxTicket: m.ticket }));
vi.mock('../faxIntake.service.js', () => ({ saveFaxDraft: m.draft }));
vi.mock('../faxExtraction.service.js', () => ({ readFax: m.read, suggestFaxFields: m.suggest, FAX_FIELDS: { client_full_name: 'Name' } }));
vi.mock('../documentEncryption.service.js', () => ({ default: { isConfigured: m.configured } }));
vi.mock('../demographicsImport.service.js', () => ({ isDemographicsEncryptionConfigured: m.configured }));
vi.mock('../guardianIntakeEncryption.service.js', () => ({ isGuardianIntakeEncryptionConfigured: m.configured }));
import { prepareReceivedFaxIntake } from '../receivedFaxIntake.service.js';
const ctx = { practiceId: 'practice', accountId: 'staff', actorType: 'staff', permissions: ['schedule'], settings: { phiActivatedAt: 'test' } };
beforeEach(() => {
  vi.resetAllMocks(); m.configured.mockReturnValue(true); m.identity.mockResolvedValue({ active: true, userId: 9 }); m.execute.mockResolvedValue([[{ id: 8 }]]);
  m.get.mockResolvedValue({ data: { direction: 'received' } }); m.ticket.mockResolvedValue({ data: { supportTicketId: 31 } });
  m.download.mockResolvedValue({ base64: Buffer.from('%PDF-synthetic').toString('base64') }); m.read.mockResolvedValue({ mimeType: 'application/pdf', pages: [{ page: 1, text: 'Synthetic', words: [] }] }); m.suggest.mockResolvedValue([]); m.draft.mockResolvedValue('draft');
});
it('prepares the received original with server-owned provenance and no additional upload', async () => {
  const result = await prepareReceivedFaxIntake(ctx, 'fax', 8, 9);
  expect(result).toMatchObject({ draftId: 'draft', agencyId: 7, ticketId: 31, original: { mimeType: 'application/pdf' } });
  expect(m.draft).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 7, organizationId: 8, userId: 9, source: { practiceId: 'practice', accountId: 'staff', faxId: 'fax' } }));
});
it('rejects another identity, organization, sent fax or already converted fax before download', async () => {
  await expect(prepareReceivedFaxIntake(ctx, 'fax', 8, 10)).rejects.toMatchObject({ status: 403 });
  m.execute.mockResolvedValueOnce([[]]); await expect(prepareReceivedFaxIntake(ctx, 'fax', 8, 9)).rejects.toMatchObject({ status: 400 });
  m.get.mockResolvedValueOnce({ data: { direction: 'sent' } }); await expect(prepareReceivedFaxIntake(ctx, 'fax', 8, 9)).rejects.toMatchObject({ status: 400 });
  m.get.mockResolvedValueOnce({ data: { direction: 'received', clientId: 50 } }); await expect(prepareReceivedFaxIntake(ctx, 'fax', 8, 9)).rejects.toMatchObject({ status: 409 });
  expect(m.download).not.toHaveBeenCalled();
});
it('requires encryption and prevents multi-client intake while allowing manual field mapping on suggestion failure', async () => {
  m.configured.mockReturnValueOnce(false); await expect(prepareReceivedFaxIntake(ctx, 'fax', 8, 9)).rejects.toMatchObject({ status: 503 });
  m.suggest.mockRejectedValueOnce(Object.assign(new Error('Multiple clients detected'), { safe: true, status: 422 }));
  await expect(prepareReceivedFaxIntake(ctx, 'fax', 8, 9)).rejects.toMatchObject({ status: 422 }); expect(m.draft).not.toHaveBeenCalled();
  m.suggest.mockRejectedValueOnce(new Error('synthetic model unavailable'));
  expect(await prepareReceivedFaxIntake(ctx, 'fax', 8, 9)).toMatchObject({ candidates: [], warning: expect.stringContaining('manually') });
});
it('sanitizes carrier, database and OCR failures before reaching the global error logger', async () => {
  m.download.mockRejectedValue(new Error('synthetic sensitive carrier response'));
  await expect(prepareReceivedFaxIntake(ctx, 'fax', 8, 9)).rejects.toMatchObject({ status: 503, safe: true, message: expect.not.stringContaining('sensitive') });
});
