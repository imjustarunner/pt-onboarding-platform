// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createClinicalDraftRecovery } from '../clinicalDraftRecovery.js';
import { normalizeRecoveryScope, normalizeRecoverySnapshot, RECOVERY_LIMITS } from '../clinicalDraftRecoveryContract.js';

const scope = normalizeRecoveryScope({ userId: 111, agencyId: 222, clientId: 333, draftId: 444,
  clinicalSessionId: 555, officeEventId: 666, toolId: 'clinical_progress' });
const source = () => ({ inputText: 'Synthetic unsent narrative.', sections: { Response: 'Synthetic observed response.' }, smartNotes: { nested: { answer: 'Original answer.' } } });
const revision = 'a'.repeat(64);
let publicJwk;
beforeAll(async () => {
  const keys = await webcrypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 3072,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  publicJwk = await webcrypto.subtle.exportKey('jwk', keys.publicKey);
}, 30000);
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function fixture({ store, crypto = webcrypto, api } = {}) {
  const rows = new Map();
  store ||= { list: vi.fn(async () => [...rows.values()]), put: vi.fn(async record => { rows.set(record.slotId, record); return record; }),
    remove: vi.fn(async (hashes, id) => { const record = [...rows.entries()].find(([, value]) => value.id === id && hashes.includes(value.scopeHash)); if (!record) return false; rows.delete(record[0]); return true; }) };
  api ||= { post: vi.fn(async () => ({ data: { enabled: true, key: { keyId: 'test', jwk: publicJwk } } })) };
  return { helper: createClinicalDraftRecovery({ api, crypto, store }), api, rows, store };
}

describe('encrypted device recovery helper', () => {
  it('persists ciphertext and opaque scope hashes only', async () => {
    const { helper, rows } = fixture(); await helper.prepare(scope); await helper.save(scope, source(), { baseRevision: revision });
    const saved = JSON.stringify([...rows.values()]);
    expect(saved).not.toContain('Synthetic'); expect(saved).not.toContain('Original answer');
    expect(saved).not.toContain('userId'); expect(saved).not.toContain('clientId'); expect(saved).not.toContain('clinical_progress');
    expect(saved).not.toContain('baseRevision'); expect(saved).not.toContain('privateKey');
  });
  it('captures nested input before asynchronous encryption', async () => {
    const { helper, rows } = fixture(); await helper.prepare(scope);
    const original = source(); const pending = helper.save(scope, original, { baseRevision: revision });
    original.smartNotes.nested.answer = 'Later edit'; original.sections.Response = 'Later response';
    await pending;
    expect(rows.size).toBe(1);
    // The service round-trip suite decrypts the captured original; this check
    // ensures the public contract itself returns an independent deep snapshot.
    const copy = normalizeRecoverySnapshot(original); original.smartNotes.nested.answer = 'Another edit';
    expect(copy.smartNotes.nested.answer).toBe('Later edit');
  });
  it('captures while offline without another network request after prepare', async () => {
    const { helper, api } = fixture(); await helper.prepare(scope);
    api.post.mockRejectedValue(new Error('offline'));
    const saved = await helper.save(scope, source(), { baseRevision: revision });
    expect(saved.id).toMatch(/^[a-f0-9]{32}$/); expect(api.post).toHaveBeenCalledTimes(1);
  });
  it('deduplicates concurrent preparation and caches it for the active scope', async () => {
    const { helper, api } = fixture();
    await Promise.all([helper.prepare(scope), helper.prepare(scope)]); await helper.prepare(scope);
    expect(api.post).toHaveBeenCalledTimes(1);
  });
  it('never deletes a newer copy when an older server save is acknowledged', async () => {
    const { helper, rows } = fixture(); await helper.prepare(scope);
    const first = await helper.save(scope, source(), { baseRevision: revision });
    const second = await helper.save(scope, { ...source(), inputText: 'Newer text.' }, { baseRevision: revision });
    expect(await helper.acknowledge(scope, first.id)).toBe(false); expect(rows.size).toBe(1);
    expect([...rows.values()][0].id).toBe(second.id);
    expect(await helper.acknowledge(scope, second.id)).toBe(true); expect(rows.size).toBe(0);
  });
  it('keeps independent copies from two tabs', async () => {
    const first = fixture(), second = fixture({ store: first.store });
    await Promise.all([first.helper.prepare(scope), second.helper.prepare(scope)]);
    const a = await first.helper.save(scope, source(), { baseRevision: revision });
    const b = await second.helper.save(scope, { ...source(), inputText: 'Second tab edit.' }, { baseRevision: revision });
    expect(first.rows.size).toBe(2); expect(a.slotId).not.toBe(b.slotId);
    await first.helper.acknowledge(scope, a.id); expect(first.rows.size).toBe(1);
    expect([...first.rows.values()][0].id).toBe(b.id);
  });
  it('supersedes late encryption for an older snapshot in the same editor', async () => {
    const hold = deferred(), real = webcrypto.subtle; let encryptions = 0;
    const crypto = { getRandomValues: webcrypto.getRandomValues.bind(webcrypto), subtle: new Proxy(real, {
      get(target, name) {
        if (name === 'encrypt') return async (...args) => { if (++encryptions === 1) await hold.promise; return target.encrypt(...args); };
        return typeof target[name] === 'function' ? target[name].bind(target) : target[name];
      }
    }) };
    const { helper, rows } = fixture({ crypto }); await helper.prepare(scope);
    const first = helper.save(scope, source(), { baseRevision: revision });
    while (encryptions < 1) await new Promise(resolve => setTimeout(resolve, 1));
    const second = await helper.save(scope, { ...source(), inputText: 'Latest editor snapshot.' }, { baseRevision: revision });
    hold.resolve(); expect(await first).toEqual({ superseded: true });
    expect([...rows.values()][0].id).toBe(second.id);
  });
  it('ignores a stale prepare after changing client', async () => {
    const hold = deferred(), { helper, api } = fixture();
    api.post.mockImplementationOnce(() => hold.promise);
    const pending = helper.prepare(scope); const result = pending.catch(error => error);
    await helper.prepare({ ...scope, clientId: 999, draftId: null, clinicalSessionId: null, officeEventId: null });
    hold.resolve({ data: { enabled: true, key: { keyId: 'test', jwk: publicJwk } } });
    expect(await result).toMatchObject({ code: 'CLINICAL_RECOVERY_STALE' });
  });
  it.each(['userId', 'agencyId', 'clientId', 'clinicalSessionId', 'officeEventId', 'toolId'])('does not list another %s scope', async field => {
    const { helper } = fixture(); await helper.prepare(scope); await helper.save(scope, source(), { baseRevision: revision });
    const other = { ...scope, [field]: field === 'toolId' ? 'clinical_intake' : 999 };
    expect(await helper.list(other)).toEqual([]);
  });
  it('offers a null-draft same-encounter copy after server creation without applying it', async () => {
    const { helper, api } = fixture(), unbound = { ...scope, draftId: null };
    await helper.prepare(unbound); const record = await helper.save(unbound, source());
    const candidates = await helper.list(scope);
    expect(candidates.map(row => row.id)).toContain(record.id);
    expect(candidates[0].captureKind).toBe('unsaved-encounter'); expect(candidates[0].captureScope.draftId).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(1);
  });
  it('keeps a copy when online authorization or decryption fails', async () => {
    const { helper, api, rows } = fixture(); await helper.prepare(scope); const record = await helper.save(scope, source());
    api.post.mockRejectedValue(Object.assign(new Error('Access revoked'), { status: 403 }));
    await expect(helper.unlock(scope, record)).rejects.toMatchObject({ status: 403 });
    expect(rows.size).toBe(1);
  });
  it('withholds a late decrypted response after actor/workspace change', async () => {
    const { helper, api } = fixture(); await helper.prepare(scope); const record = await helper.save(scope, source());
    const hold = deferred(); api.post.mockImplementationOnce(() => hold.promise);
    const pending = helper.unlock(scope, record); const result = pending.catch(error => error);
    // Allow scope hashing to dispatch the POST before retiring the workspace.
    while (api.post.mock.calls.length < 2) await new Promise(resolve => setTimeout(resolve, 1));
    helper.deactivate(); hold.resolve({ data: { snapshot: source(), baseRevision: revision } });
    expect(await result).toMatchObject({ code: 'CLINICAL_RECOVERY_STALE' });
  });
  it('constructs safely without WebCrypto and reports unavailable on use', async () => {
    const { helper } = fixture({ crypto: {} });
    await expect(helper.prepare(scope)).rejects.toMatchObject({ code: 'CLINICAL_RECOVERY_UNSUPPORTED' });
  });
  it('does not claim a copy was saved if storage rejects the write', async () => {
    const { helper, store } = fixture(); await helper.prepare(scope);
    store.put.mockRejectedValue(Object.assign(new Error('Quota full'), { code: 'CLINICAL_RECOVERY_CAPACITY' }));
    await expect(helper.save(scope, source())).rejects.toMatchObject({ code: 'CLINICAL_RECOVERY_CAPACITY' });
  });
  it('requires setup and never silently falls back to plaintext storage', async () => {
    const { helper, store } = fixture(); await helper.list(scope);
    await expect(helper.save(scope, source())).rejects.toMatchObject({ code: 'CLINICAL_RECOVERY_NOT_READY' });
    expect(store.put).not.toHaveBeenCalled();
  });
  it('rejects oversized, invalid, or clinical-authority fields in snapshots', () => {
    expect(() => normalizeRecoverySnapshot({ ...source(), signatures: [] })).toThrow();
    expect(() => normalizeRecoverySnapshot({ ...source(), expectedRevision: revision })).toThrow();
    expect(() => normalizeRecoverySnapshot({ ...source(), inputText: 'x'.repeat(RECOVERY_LIMITS.maxSnapshotBytes + 1) })).toThrow(expect.objectContaining({ code: 'CLINICAL_RECOVERY_TOO_LARGE' }));
    expect(() => normalizeRecoverySnapshot({ ...source(), sections: { value: { signature: true } } })).toThrow();
    expect(() => normalizeRecoverySnapshot({ ...source(), smartNotes: JSON.parse('{"__proto__":{"admin":true}}') })).toThrow();
  });
  it('backs off repeated recovery key requests when deployment reports CLINICAL_RECOVERY_UNAVAILABLE', async () => {
    let clock = 1000;
    const api = {
      post: vi.fn(async () => {
        const err = new Error('Unavailable');
        err.response = { status: 503, data: { error: { code: 'CLINICAL_RECOVERY_UNAVAILABLE' } } };
        throw err;
      })
    };
    const helper = createClinicalDraftRecovery({ api, crypto: webcrypto, now: () => clock });
    await expect(helper.prepare(scope)).rejects.toThrow();
    expect(api.post).toHaveBeenCalledTimes(1);
    // Subsequent prepare attempts during cooldown do not hammer the server with 503s.
    await expect(helper.prepare(scope)).rejects.toMatchObject({ code: 'CLINICAL_RECOVERY_UNAVAILABLE' });
    await expect(helper.prepare({ ...scope, clientId: 999 })).rejects.toMatchObject({ code: 'CLINICAL_RECOVERY_UNAVAILABLE' });
    expect(api.post).toHaveBeenCalledTimes(1);
    // After cooldown expires, it retries cleanly.
    clock += 11 * 60 * 1000;
    await expect(helper.prepare(scope)).rejects.toThrow();
    expect(api.post).toHaveBeenCalledTimes(2);
  });
});
