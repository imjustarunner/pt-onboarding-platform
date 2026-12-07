import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ authorize: vi.fn(), publicKey: vi.fn(), unlock: vi.fn(), audit: vi.fn() }));
vi.mock('../../services/clinicalDraftRecovery.service.js', () => ({ authorizeDraftRecovery: mocks.authorize, publicDraftRecoveryKey: mocks.publicKey, unlockDraftRecovery: mocks.unlock }));
vi.mock('../../services/noteAidChartAudit.service.js', () => ({ logNoteAidChartEvent: mocks.audit }));
import { getClinicalDraftRecoveryKey, unlockClinicalDraftRecovery } from '../clinicalDraftRecovery.controller.js';
const scope = { userId: 11, agencyId: 22, clientId: 33, draftId: 44 };
const response = () => ({ set: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() });
beforeEach(() => { vi.clearAllMocks(); mocks.authorize.mockResolvedValue({ scope }); mocks.audit.mockResolvedValue(); mocks.publicKey.mockReturnValue({ enabled: true, key: { keyId: 'public-only' } }); });
describe('clinical device recovery HTTP boundary', () => {
  it('sets no-store and authorizes before issuing the public key', async () => {
    const res = response(), next = vi.fn();
    await getClinicalDraftRecoveryKey({ user: { id: 11 }, body: { agencyId: 22, scope } }, res, next);
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store'); expect(mocks.authorize).toHaveBeenCalledWith({ id: 11 }, scope);
    expect(res.json).toHaveBeenCalledWith({ enabled: true, key: { keyId: 'public-only' } }); expect(next).not.toHaveBeenCalled();
  });
  it('does not return key material on an authorization failure', async () => {
    const error = Object.assign(new Error('No access'), { status: 403 }); mocks.authorize.mockRejectedValue(error);
    const res = response(), next = vi.fn();
    await getClinicalDraftRecoveryKey({ user: { id: 11 }, body: { agencyId: 22, scope } }, res, next);
    expect(mocks.publicKey).not.toHaveBeenCalled(); expect(res.json).not.toHaveBeenCalled(); expect(next).toHaveBeenCalledWith(error);
  });
  it('rejects inconsistent request agency and scope', async () => {
    const res = response(), next = vi.fn();
    await getClinicalDraftRecoveryKey({ user: { id: 11 }, body: { agencyId: 99, scope } }, res, next);
    expect(mocks.authorize).not.toHaveBeenCalled(); expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'CLINICAL_RECOVERY_SCOPE_CHANGED' }));
  });
  it('audits only scoped identifiers before returning recovered authored text', async () => {
    const recovered = { snapshot: { inputText: 'Synthetic private recovery text' }, requiresReview: true };
    mocks.unlock.mockResolvedValue(recovered);
    const req = { user: { id: 11 }, body: { agencyId: 22, scope, captureScope: scope, envelope: { ciphertext: 'encrypted-copy' } } };
    const res = response(), next = vi.fn(); await unlockClinicalDraftRecovery(req, res, next);
    const metadata = mocks.audit.mock.calls[0][1]; expect(metadata).toEqual({ agencyId: 22, clientId: 33,
      action: 'clinical_draft_device_recovery_viewed', metadata: { draftId: 44, readOnly: true } });
    expect(JSON.stringify(metadata)).not.toContain('Synthetic'); expect(JSON.stringify(metadata)).not.toContain('encrypted-copy');
    expect(res.json).toHaveBeenCalledWith(recovered); expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });
});
