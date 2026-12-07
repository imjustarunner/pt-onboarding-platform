import { beforeAll, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../models/ClinicalNoteDraft.model.js', () => ({ default: { findByIdForUser: vi.fn() } }));
vi.mock('../narrivaAccess.service.js', () => ({ requireNarrivaAgency: vi.fn(), requireNarrivaClient: vi.fn() }));
vi.mock('../clinicalDraftSessionContext.service.js', () => ({ resolveClinicalDraftSessionContext: vi.fn() }));
vi.mock('../clinicalWorkArchiveRead.service.js', () => ({ assertClinicalWorkActive: vi.fn() }));
import {
  publicDraftRecoveryKey, recoveryReadiness, decryptDraftRecoveryEnvelope,
  authorizeDraftRecovery, unlockDraftRecovery
} from '../clinicalDraftRecovery.service.js';
import { createClinicalDraftRecovery } from '../../../../frontend/src/utils/clinicalDraftRecovery.js';
import { normalizeRecoveryScope } from '../../../../frontend/src/utils/clinicalDraftRecoveryContract.js';

const scope = normalizeRecoveryScope({ userId: 11, agencyId: 22, clientId: 33, draftId: 44,
  clinicalSessionId: 55, officeEventId: 66, toolId: 'clinical_progress' });
const snapshot = { inputText: 'Synthetic café 🌿 recovery narrative.', sections: { Narrative: 'Clinician-authored synthetic text.' }, smartNotes: { goalProgress: { 7: { note: 'Synthetic answer.' } } } };
const revision = 'a'.repeat(64);
let env, privatePem;
function memoryStore() {
  const rows = new Map();
  return { rows, list: async () => [...rows.values()], put: async value => { rows.set(value.slotId, value); return value; },
    remove: async (hashes, id) => { const entry = [...rows.entries()].find(([, row]) => hashes.includes(row.scopeHash) && row.id === id); if (!entry) return false; rows.delete(entry[0]); return true; } };
}
async function copy(value = scope, authored = snapshot) {
  const store = memoryStore(), api = { post: vi.fn(async () => ({ data: publicDraftRecoveryKey(env) })) };
  const helper = createClinicalDraftRecovery({ api, crypto: webcrypto, store });
  await helper.prepare(value);
  return { record: await helper.save(value, authored, { baseRevision: revision }), helper, store, api };
}
beforeAll(() => {
  privatePem = generateKeyPairSync('rsa', { modulusLength: 3072 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  env = { CLINICAL_DRAFT_RECOVERY_ENABLED: 'true', CLINICAL_DRAFT_RECOVERY_ACTIVE_KEY_ID: 'test-2026',
    CLINICAL_DRAFT_RECOVERY_KEYS_JSON: JSON.stringify({ 'test-2026': privatePem }) };
}, 30000);

describe('encrypted browser/server draft recovery', () => {
  it('keeps browser and backend envelope contracts byte-identical without a runtime frontend dependency', () => {
    const backend = readFileSync(new URL('../../utils/clinicalDraftRecoveryContract.js', import.meta.url), 'utf8');
    const frontend = readFileSync(new URL('../../../../frontend/src/utils/clinicalDraftRecoveryContract.js', import.meta.url), 'utf8');
    expect(backend).toBe(frontend);
  });
  it('uses actual WebCrypto and Node RSA-OAEP/AES-GCM for a Unicode round trip', async () => {
    const { record } = await copy();
    const value = decryptDraftRecoveryEnvelope({ envelope: record.envelope, captureScope: scope }, env);
    expect(value.snapshot).toEqual(snapshot); expect(value.baseRevision).toBe(revision);
    expect(JSON.stringify(record.envelope)).not.toContain(snapshot.inputText);
  });
  it('exposes only the active public key and safe readiness information', () => {
    const key = publicDraftRecoveryKey(env);
    expect(key.key.jwk.kty).toBe('RSA'); expect(key.key.jwk.d).toBeUndefined();
    expect(JSON.stringify(key)).not.toContain('PRIVATE');
    expect(recoveryReadiness(env)).toEqual({ enabled: true, configured: true, activeKeyId: 'test-2026' });
  });
  it('round-trips the exact detached snapshot while later nested edits are in flight', async () => {
    const original = structuredClone(snapshot), expected = structuredClone(snapshot);
    const store = memoryStore(), api = { post: async () => ({ data: publicDraftRecoveryKey(env) }) };
    const helper = createClinicalDraftRecovery({ api, crypto: webcrypto, store }); await helper.prepare(scope);
    const pending = helper.save(scope, original, { baseRevision: revision });
    original.inputText = 'Newer typing'; original.smartNotes.goalProgress[7].note = 'A later nested edit';
    const record = await pending;
    const restored = decryptDraftRecoveryEnvelope({ envelope: record.envelope, captureScope: scope }, env);
    expect(restored.snapshot).toEqual(expected); expect(restored.snapshotFingerprint).toBe(record.snapshotFingerprint);
    expect(JSON.stringify([...store.rows.values()])).not.toContain('snapshotFingerprint');
  });
  it('stays explicitly disabled unless enabled and configured', () => {
    expect(recoveryReadiness({})).toEqual({ enabled: false, configured: false });
    expect(() => publicDraftRecoveryKey({})).toThrow(expect.objectContaining({ code: 'CLINICAL_RECOVERY_UNAVAILABLE' }));
    expect(() => recoveryReadiness({ CLINICAL_DRAFT_RECOVERY_ENABLED: 'true' })).toThrow(expect.objectContaining({ status: 503 }));
  });
  it.each(['userId', 'agencyId', 'clientId', 'draftId', 'clinicalSessionId', 'officeEventId'])('authenticates scope field %s', async field => {
    const { record } = await copy();
    expect(() => decryptDraftRecoveryEnvelope({ envelope: record.envelope, captureScope: { ...scope, [field]: scope[field] + 1 } }, env)).toThrow(expect.objectContaining({ code: 'CLINICAL_RECOVERY_INVALID' }));
  });
  it.each(['createdAt', 'id', 'keyId', 'iv', 'ciphertext', 'wrappedKey'])('rejects tampered %s without returning text', async field => {
    const { record } = await copy();
    const envelope = { ...record.envelope };
    if (field === 'createdAt') envelope.createdAt = '2025-01-01T00:00:00.000Z';
    else if (field === 'id') envelope.id = 'b'.repeat(32);
    else if (field === 'keyId') envelope.keyId = 'missing-key';
    else envelope[field] = (envelope[field][0] === 'A' ? 'B' : 'A') + envelope[field].slice(1);
    expect(() => decryptDraftRecoveryEnvelope({ envelope, captureScope: scope }, env)).toThrow();
  });
  it('retains old-key recovery across activation of a new key ID', async () => {
    const { record } = await copy();
    const rotated = { ...env, CLINICAL_DRAFT_RECOVERY_ACTIVE_KEY_ID: 'next',
      CLINICAL_DRAFT_RECOVERY_KEYS_JSON: JSON.stringify({ 'test-2026': privatePem, next: privatePem }) };
    expect(publicDraftRecoveryKey(rotated).key.keyId).toBe('next');
    expect(decryptDraftRecoveryEnvelope({ envelope: record.envelope, captureScope: scope }, rotated).snapshot).toEqual(snapshot);
  });
  it('reports a lost historical key separately and does not destroy the copy', async () => {
    const { record, store } = await copy();
    const rotated = { ...env, CLINICAL_DRAFT_RECOVERY_ACTIVE_KEY_ID: 'next', CLINICAL_DRAFT_RECOVERY_KEYS_JSON: JSON.stringify({ next: privatePem }) };
    expect(() => decryptDraftRecoveryEnvelope({ envelope: record.envelope, captureScope: scope }, rotated)).toThrow(expect.objectContaining({ code: 'CLINICAL_RECOVERY_KEY_UNAVAILABLE' }));
    expect(store.rows.size).toBe(1);
  });
  it('rejects overlong and noncanonical encodings before decrypting', async () => {
    const { record } = await copy();
    for (const value of [` ${record.envelope.iv}`, record.envelope.iv + 'A', 'A'.repeat(10000000)]) {
      expect(() => decryptDraftRecoveryEnvelope({ envelope: { ...record.envelope, iv: value }, captureScope: scope }, env)).toThrow();
    }
  });
  it('reauthorizes before and after decrypting and returns an unsaved review buffer', async () => {
    const { record } = await copy();
    const authorize = vi.fn(async () => ({ scope, currentRevision: 'b'.repeat(64) }));
    const value = await unlockDraftRecovery({ user: { id: scope.userId }, scope, captureScope: scope, envelope: record.envelope }, { env, authorize });
    expect(authorize).toHaveBeenCalledTimes(2); expect(value.serverChanged).toBe(true);
    expect(value.requiresReview).toBe(true); expect(value.snapshot).toEqual(snapshot);
  });
  it('withholds decrypted text if permissions are revoked during unlock', async () => {
    const { record } = await copy();
    const authorize = vi.fn().mockResolvedValueOnce({ scope, currentRevision: revision }).mockRejectedValueOnce(Object.assign(new Error('Revoked'), { status: 403 }));
    await expect(unlockDraftRecovery({ user: { id: scope.userId }, scope, captureScope: scope, envelope: record.envelope }, { env, authorize })).rejects.toMatchObject({ status: 403 });
  });
  it('allows deliberate recovery of unbound same-encounter content after initial creation', async () => {
    const captured = { ...scope, draftId: null }, { record } = await copy(captured);
    const authorize = vi.fn(async () => ({ scope, currentRevision: revision }));
    const value = await unlockDraftRecovery({ user: { id: scope.userId }, scope, captureScope: captured, envelope: record.envelope }, { env, authorize });
    expect(value.captureWasUnbound).toBe(true); expect(value.snapshot).toEqual(snapshot);
  });
});

describe('current draft recovery authorization', () => {
  const draft = { id: 44, user_id: 11, agency_id: 22, client_id: 33, clinical_session_id: 55, office_event_id: 66, output_json: '{"meta":{"toolId":"clinical_progress"}}' };
  function deps() {
    return { requireClient: vi.fn(async () => ({})), requireAgency: vi.fn(async () => ({})),
      drafts: { findByIdForUser: vi.fn(async () => ({ ...draft })) }, assertActive: vi.fn(async () => {}),
      resolveSession: vi.fn(async () => ({ id: 55 })), clinicalDb: { execute: vi.fn(async () => [[]]) } };
  }
  it('checks current client permissions, exact saved ownership, session, archives and signed state', async () => {
    const dependencies = deps();
    const value = await authorizeDraftRecovery({ id: 11 }, scope, dependencies);
    expect(dependencies.requireClient).toHaveBeenCalledWith({ id: 11 }, 22, 33);
    expect(dependencies.assertActive).toHaveBeenCalled(); expect(dependencies.resolveSession).toHaveBeenCalled();
    expect(dependencies.clinicalDb.execute).toHaveBeenCalled(); expect(value.currentRevision).toMatch(/^[a-f0-9]{64}$/);
    const signedCheck = dependencies.clinicalDb.execute.mock.calls[0][0];
    expect(signedCheck).toContain('supervisor_cosigned_at IS NOT NULL'); expect(signedCheck).toContain('is_legal_hold = 1');
  });
  it('rejects a spoofed actor before any database access', async () => {
    const dependencies = deps();
    await expect(authorizeDraftRecovery({ id: 99 }, scope, dependencies)).rejects.toMatchObject({ status: 403 });
    expect(dependencies.requireClient).not.toHaveBeenCalled();
  });
  it.each(['user_id', 'agency_id', 'client_id', 'clinical_session_id', 'office_event_id'])('denies a changed saved %s', async field => {
    const dependencies = deps(); dependencies.drafts.findByIdForUser.mockResolvedValue({ ...draft, [field]: 999 });
    await expect(authorizeDraftRecovery({ id: 11 }, scope, dependencies)).rejects.toMatchObject({ code: 'CLINICAL_RECOVERY_NOT_EDITABLE' });
  });
  it('rejects archived, deleted, signed, or completed drafts without writes', async () => {
    for (const state of ['archived', 'deleted', 'signed']) {
      const dependencies = deps();
      if (state === 'archived') dependencies.drafts.findByIdForUser.mockResolvedValue({ ...draft, archived_at: new Date() });
      if (state === 'deleted') dependencies.drafts.findByIdForUser.mockResolvedValue(null);
      if (state === 'signed') dependencies.clinicalDb.execute.mockResolvedValue([[{ id: 77 }]]);
      await expect(authorizeDraftRecovery({ id: 11 }, scope, dependencies)).rejects.toMatchObject({ code: 'CLINICAL_RECOVERY_NOT_EDITABLE' });
    }
  });
  it('checks the resolved clinical session for an office-event-only draft', async () => {
    const dependencies = deps(); dependencies.drafts.findByIdForUser.mockResolvedValue({ ...draft, clinical_session_id: null });
    await authorizeDraftRecovery({ id: 11 }, { ...scope, clinicalSessionId: null }, dependencies);
    expect(dependencies.clinicalDb.execute.mock.calls[0][1]).toContain(55);
  });
  it('rejects a different note type and an unreadable current draft', async () => {
    const dependencies = deps();
    await expect(authorizeDraftRecovery({ id: 11 }, { ...scope, toolId: 'clinical_intake' }, dependencies)).rejects.toMatchObject({ code: 'CLINICAL_RECOVERY_NOT_EDITABLE' });
    dependencies.drafts.findByIdForUser.mockResolvedValue({ ...draft, output_json: '{broken' });
    await expect(authorizeDraftRecovery({ id: 11 }, scope, dependencies)).rejects.toMatchObject({ status: 503 });
  });
  it('allows an unsaved standalone draft only with current agency access', async () => {
    const dependencies = deps();
    await authorizeDraftRecovery({ id: 11 }, { ...scope, clientId: null, draftId: null, clinicalSessionId: null, officeEventId: null }, dependencies);
    expect(dependencies.requireAgency).toHaveBeenCalledWith({ id: 11 }, 22);
    expect(dependencies.requireClient).not.toHaveBeenCalled(); expect(dependencies.drafts.findByIdForUser).not.toHaveBeenCalled();
  });
});
