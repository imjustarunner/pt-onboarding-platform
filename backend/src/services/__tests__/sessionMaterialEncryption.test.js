import { afterEach, describe, expect, it, vi } from 'vitest';
// KMS wrapping is replaced locally; AES-GCM and authenticated data are real.
const { mockInitialize } = vi.hoisted(() => ({
  mockInitialize: vi.fn(async () => ({}))
}));
vi.mock('@google-cloud/kms', () => ({ KeyManagementServiceClient: class {
  initialize() { return mockInitialize(); }
  async encrypt({ plaintext }) { return [{ ciphertext: Buffer.from(plaintext) }]; }
  async decrypt({ ciphertext }) { return [{ plaintext: Buffer.from(ciphertext) }]; }
} }));
import DocumentEncryptionService from '../documentEncryption.service.js';
afterEach(() => { vi.unstubAllEnvs(); mockInitialize.mockReset().mockResolvedValue({}); });
describe('session material encryption compatibility', () => {
  it('round-trips the same encrypted file for staff and portal paths, while binding client, agency and filename', async () => {
    vi.stubEnv('DOCUMENTS_KMS_KEY', 'local-test-key'); vi.stubEnv('REFERRAL_KMS_KEY', '');
    const content = Buffer.from('Synthetic session worksheet');
    const identity = { agencyId: 450, clientId: 2273, originalName: 'worksheet.pdf' };
    const result = await DocumentEncryptionService.encryptBuffer(content, { aad: DocumentEncryptionService.sessionMaterialAad(identity) });
    const doc = { document_type: 'session_supporting_material', agency_id: 450, client_id: 2273, original_name: 'worksheet.pdf',
      encryption_key_id: result.encryptionKeyId, encryption_wrapped_key: result.encryptionWrappedKeyB64,
      encryption_iv: result.encryptionIvB64, encryption_auth_tag: result.encryptionAuthTagB64 };
    expect(result.encryptedBuffer).not.toEqual(content);
    expect(await DocumentEncryptionService.decryptPhiDocumentBuffer(doc, result.encryptedBuffer)).toEqual(content);
    for (const changed of [{ agency_id: 451 }, { client_id: 2298 }, { original_name: 'different.pdf' }]) {
      await expect(DocumentEncryptionService.decryptPhiDocumentBuffer({ ...doc, ...changed }, result.encryptedBuffer)).rejects.toThrow();
    }
  });
  it('keeps the established encrypted referral document format readable', async () => {
    vi.stubEnv('DOCUMENTS_KMS_KEY', 'local-test-key'); vi.stubEnv('REFERRAL_KMS_KEY', '');
    const content = Buffer.from('Synthetic referral');
    const result = await DocumentEncryptionService.encryptBuffer(content, { aad: JSON.stringify({ organizationId: 451, uploadType: 'referral_packet', filename: 'referral.pdf' }) });
    const doc = { document_type: 'referral_packet', school_organization_id: 451, original_name: 'referral.pdf',
      encryption_key_id: result.encryptionKeyId, encryption_wrapped_key: result.encryptionWrappedKeyB64,
      encryption_iv: result.encryptionIvB64, encryption_auth_tag: result.encryptionAuthTagB64 };
    expect(await DocumentEncryptionService.decryptPhiDocumentBuffer(doc, result.encryptedBuffer, name => name)).toEqual(content);
  });
});

it.each(['private_client_medical_history','session_supporting_material'])('keeps %s readable after a reviewed client link changes without rewriting encrypted bytes',async type=>{
 vi.stubEnv('DOCUMENTS_KMS_KEY','local-test-key');vi.stubEnv('REFERRAL_KMS_KEY','');
 const identity={agencyId:450,clientId:2,originalName:'Original source.pdf'},content=Buffer.from('Synthetic original source bytes');
 const aad=type==='private_client_medical_history'?DocumentEncryptionService.medicalHistoryAad(identity):DocumentEncryptionService.sessionMaterialAad(identity);
 const encrypted=await DocumentEncryptionService.encryptBuffer(content,{aad});
 const doc={document_type:type,agency_id:450,client_id:1,encryption_source_client_id:2,original_name:identity.originalName,
  encryption_key_id:encrypted.encryptionKeyId,encryption_wrapped_key:encrypted.encryptionWrappedKeyB64,encryption_iv:encrypted.encryptionIvB64,encryption_auth_tag:encrypted.encryptionAuthTagB64};
 expect(await DocumentEncryptionService.decryptPhiDocumentBuffer(doc,encrypted.encryptedBuffer)).toEqual(content);
 expect(await DocumentEncryptionService.decryptPhiDocumentBuffer({...doc,client_id:3},encrypted.encryptedBuffer)).toEqual(content);
 await expect(DocumentEncryptionService.decryptPhiDocumentBuffer({...doc,encryption_source_client_id:null},encrypted.encryptedBuffer)).rejects.toThrow();
 await expect(DocumentEncryptionService.decryptPhiDocumentBuffer({...doc,agency_id:999},encrypted.encryptedBuffer)).rejects.toThrow();
});

it('fails closed without plaintext fallback when KMS initialization fails, and recovers once initialization succeeds', async () => {
  vi.stubEnv('DOCUMENTS_KMS_KEY', 'local-test-key');
  vi.stubEnv('REFERRAL_KMS_KEY', '');
  vi.resetModules();
  mockInitialize.mockRejectedValueOnce(new Error('Could not load the default credentials'));
  const { default: FreshDocumentEncryptionService } = await import('../documentEncryption.service.js');
  await expect(FreshDocumentEncryptionService.encryptBuffer(Buffer.from('Synthetic PHI'))).rejects.toMatchObject({
    status: 503,
    code: 'DOCUMENT_ENCRYPTION_UNAVAILABLE'
  });
  const recovered = await FreshDocumentEncryptionService.encryptBuffer(Buffer.from('Synthetic PHI'));
  expect(recovered.encryptedBuffer).not.toEqual(Buffer.from('Synthetic PHI'));
  expect(mockInitialize).toHaveBeenCalledTimes(2);
});
