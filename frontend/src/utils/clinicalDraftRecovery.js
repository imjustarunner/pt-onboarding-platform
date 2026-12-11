import {
  RECOVERY_VERSION, RECOVERY_LIMITS, recoveryError, normalizeRecoveryScope,
  normalizeRecoverySnapshot, stableRecoveryJson, recoveryScopeCandidates,
  recoveryEnvelopeHeader, recoveryKeyLabel
} from './clinicalDraftRecoveryContract.js';

const DATABASE = 'auricwell-clinical-draft-recovery-v1', STORE = 'copies';
const utf8 = value => new TextEncoder().encode(value);
const bytes = value => utf8(stableRecoveryJson(value)).byteLength;
const stale = () => recoveryError('CLINICAL_RECOVERY_STALE', 'The active note changed while its recovery copy was being prepared.', 409);
const storageError = () => recoveryError('CLINICAL_RECOVERY_STORAGE', 'The device recovery copy could not be saved. Keep this window open until the server confirms your changes.', 503);
const capacityError = () => recoveryError('CLINICAL_RECOVERY_CAPACITY', 'Device recovery storage is full. Existing copies were kept. Save your work to the server or explicitly discard a reviewed recovery copy.', 409);
const base64 = buffer => {
  const value = new Uint8Array(buffer); let result = '';
  for (let offset = 0; offset < value.length; offset += 8192) result += String.fromCharCode(...value.subarray(offset, offset + 8192));
  return btoa(result);
};
const data = response => response?.data ?? response;

// Read/write callbacks run entirely within one IDB transaction. A put request's
// success is not a durable acknowledgement: callers await transaction.complete.
export function createIndexedDBRecoveryStore({ indexedDB = globalThis.indexedDB, databaseName = DATABASE } = {}) {
  let opening;
  async function open() {
    if (!indexedDB?.open) throw storageError();
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'slotId' });
      };
      request.onerror = () => reject(storageError());
      request.onblocked = () => reject(storageError());
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
    }).catch(error => { opening = null; throw error; });
    return opening;
  }
  async function transaction(mode, perform) {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, durability = 'default', result, problem;
      try {
        if (mode === 'readwrite') {
          try { tx = db.transaction(STORE, mode, { durability: 'strict' }); durability = tx.durability || 'strict-requested'; }
          catch { tx = db.transaction(STORE, mode); }
        } else tx = db.transaction(STORE, mode);
        tx.oncomplete = () => resolve({ result, durability });
        tx.onabort = () => reject(problem || storageError());
        tx.onerror = () => { problem ||= storageError(); };
        perform(tx.objectStore(STORE), value => { result = value; }, error => { problem = error; tx.abort(); });
      } catch { reject(storageError()); }
    });
  }
  return {
    async list() {
      const { result } = await transaction('readonly', (store, done) => {
        const request = store.getAll(); request.onsuccess = () => done(request.result || []);
      });
      return result;
    },
    async put(record) {
      const recordBytes = bytes(record);
      if (recordBytes > RECOVERY_LIMITS.maxRecordBytes) throw capacityError();
      const result = await transaction('readwrite', (store, done, fail) => {
        const request = store.getAll();
        request.onsuccess = () => {
          const rows = request.result || [], previous = rows.find(row => row.slotId === record.slotId);
          if (previous && previous.sequence > record.sequence) return done({ superseded: true });
          const others = rows.filter(row => row.slotId !== record.slotId);
          if (others.length + 1 > RECOVERY_LIMITS.maxRecords
              || others.reduce((sum, row) => sum + bytes(row), 0) + recordBytes > RECOVERY_LIMITS.maxTotalBytes) return fail(capacityError());
          const put = store.put(record); put.onsuccess = () => done(record);
        };
      });
      return { ...result.result, durability: result.durability };
    },
    async remove(scopeHashes, id) {
      const { result } = await transaction('readwrite', (store, done) => {
        const request = store.getAll();
        request.onsuccess = () => {
          const record = request.result?.find(row => row.id === id && scopeHashes.includes(row.scopeHash));
          if (!record) return done(false);
          const deletion = store.delete(record.slotId); deletion.onsuccess = () => done(true);
        };
      });
      return result;
    },
    async close() { if (opening) (await opening).close(); opening = null; }
  };
}

const deploymentUnavailableUntil = new WeakMap();
const UNAVAILABLE_COOLDOWN_MS = 10 * 60 * 1000;

export function createClinicalDraftRecovery({ api, crypto = globalThis.crypto, indexedDB = globalThis.indexedDB, store, now = () => Date.now() } = {}) {
  const storage = store || createIndexedDBRecoveryStore({ indexedDB });
  const prepared = new Map(), preparing = new Map(), sequences = new Map();
  let epoch = 0, activeScope = '', disposed = false;
  const subtle = () => {
    if (!crypto?.subtle || !crypto?.getRandomValues) throw recoveryError('CLINICAL_RECOVERY_UNSUPPORTED', 'Encrypted device recovery is unavailable in this browser. Keep the note open until it is saved to the server.', 503);
    return crypto.subtle;
  };
  const randomId = () => {
    subtle();
    return [...crypto.getRandomValues(new Uint8Array(16))].map(value => value.toString(16).padStart(2, '0')).join('');
  };
  let writerId;
  const hash = async value => [...new Uint8Array(await subtle().digest('SHA-256', utf8(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const activate = scope => {
    if (disposed) throw stale();
    const next = stableRecoveryJson(scope);
    if (activeScope !== next) { activeScope = next; epoch += 1; prepared.clear(); preparing.clear(); }
    return epoch;
  };
  const check = (scope, expectedEpoch) => {
    if (disposed || epoch !== expectedEpoch || activeScope !== stableRecoveryJson(scope)) throw stale();
  };
  const candidates = async scope => Promise.all(recoveryScopeCandidates(scope).map(async candidate => ({
    ...candidate, scopeHash: await hash(stableRecoveryJson(candidate.scope))
  })));
  return {
    async prepare(value) {
      const scope = normalizeRecoveryScope(value), token = activate(scope);
      const scopeKey = stableRecoveryJson(scope);
      const ready = { enabled: true, unlockRequiresOnline: true, limits: { ...RECOVERY_LIMITS } };
      if (prepared.has(scopeKey)) return ready;
      if (preparing.has(scopeKey)) return preparing.get(scopeKey);
      if (!api?.post) throw recoveryError('CLINICAL_RECOVERY_UNAVAILABLE', 'Device recovery is unavailable. Keep the note open until the server confirms it is saved.', 503);
      if ((deploymentUnavailableUntil.get(api) || 0) > now()) {
        throw recoveryError('CLINICAL_RECOVERY_UNAVAILABLE', 'Device recovery has not been enabled for this application.', 503);
      }
      subtle();
      const pending = (async () => {
        let response;
        try {
          response = data(await api.post('/clinical-notes/recovery/key', { agencyId: scope.agencyId, scope }, { skipGlobalLoading: true }));
        } catch (error) {
          const code = error?.response?.data?.error?.code || error?.code;
          const status = Number(error?.response?.status || error?.status || 0);
          if (status === 503 && code === 'CLINICAL_RECOVERY_UNAVAILABLE') {
            deploymentUnavailableUntil.set(api, now() + UNAVAILABLE_COOLDOWN_MS);
            throw recoveryError(code, 'Encrypted device recovery is unavailable. Keep this note open until the server confirms it is saved.', status);
          }
          throw error;
        }
        check(scope, token);
        if (!response?.enabled || !response.key?.keyId || !response.key?.jwk) {
          deploymentUnavailableUntil.set(api, now() + UNAVAILABLE_COOLDOWN_MS);
          throw recoveryError('CLINICAL_RECOVERY_UNAVAILABLE', 'Device recovery has not been enabled for this application.', 503);
        }
        const key = await subtle().importKey('jwk', response.key.jwk, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
        check(scope, token);
        prepared.set(scopeKey, { key, keyId: response.key.keyId });
        return ready;
      })();
      preparing.set(scopeKey, pending);
      try { return await pending; }
      finally { if (preparing.get(scopeKey) === pending) preparing.delete(scopeKey); }
    },
    async save(value, authored, { baseRevision = null } = {}) {
      // Capture before any await; subsequent edits cannot mutate this copy.
      const scope = normalizeRecoveryScope(value), snapshot = normalizeRecoverySnapshot(authored);
      const scopeKey = stableRecoveryJson(scope), token = epoch;
      check(scope, token);
      const wrapping = prepared.get(scopeKey);
      if (!wrapping) throw recoveryError('CLINICAL_RECOVERY_NOT_READY', 'Connect once to enable encrypted device recovery for this note. Your edits have not been saved to this device yet.', 503);
      if (baseRevision !== null && (typeof baseRevision !== 'string' || !/^[a-f0-9]{64}$/.test(baseRevision))) throw recoveryError('CLINICAL_RECOVERY_INVALID', 'The draft version could not be verified for device recovery.');
      const sequence = (sequences.get(scopeKey) || 0) + 1;
      sequences.set(scopeKey, sequence);
      writerId ||= randomId();
      const id = randomId(), createdAt = new Date(now()).toISOString();
      const scopeHash = await hash(scopeKey), slotId = await hash(`${writerId}:${scopeHash}`);
      const envelope = { version: RECOVERY_VERSION, keyId: wrapping.keyId, scopeHash, id, createdAt };
      const snapshotFingerprint = await hash(stableRecoveryJson(snapshot));
      const plaintext = utf8(stableRecoveryJson({ version: RECOVERY_VERSION, scope, snapshot, snapshotFingerprint, baseRevision, createdAt, id }));
      if (plaintext.byteLength > RECOVERY_LIMITS.maxPlaintextBytes) throw recoveryError('CLINICAL_RECOVERY_TOO_LARGE', 'This draft is too large for device recovery.', 413);
      const contentKey = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
      const rawKey = await subtle().exportKey('raw', contentKey), iv = crypto.getRandomValues(new Uint8Array(12));
      let ciphertext, wrappedKey;
      try {
        [ciphertext, wrappedKey] = await Promise.all([
          subtle().encrypt({ name: 'AES-GCM', iv, additionalData: utf8(stableRecoveryJson(recoveryEnvelopeHeader(envelope))), tagLength: 128 }, contentKey, plaintext),
          subtle().encrypt({ name: 'RSA-OAEP', label: utf8(recoveryKeyLabel(scopeHash)) }, wrapping.key, rawKey)
        ]);
      } finally { new Uint8Array(rawKey).fill(0); plaintext.fill(0); }
      check(scope, token);
      if (sequences.get(scopeKey) !== sequence) return { superseded: true };
      Object.assign(envelope, { iv: base64(iv), wrappedKey: base64(wrappedKey), ciphertext: base64(ciphertext) });
      const record = await storage.put({ version: RECOVERY_VERSION, slotId, id, scopeHash, sequence, createdAt, envelope });
      check(scope, token);
      return { ...record, snapshotFingerprint, captureScope: scope, captureKind: 'exact' };
    },
    async list(value) {
      const scope = normalizeRecoveryScope(value), token = activate(scope);
      const [allowed, records] = await Promise.all([candidates(scope), storage.list()]);
      check(scope, token);
      return records.flatMap(record => {
        const candidate = allowed.find(item => item.scopeHash === record.scopeHash);
        return candidate ? [{ ...record, captureScope: candidate.scope, captureKind: candidate.kind }] : [];
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async unlock(value, record) {
      const scope = normalizeRecoveryScope(value), token = activate(scope);
      const allowed = await candidates(scope);
      const candidate = allowed.find(item => item.scopeHash === record?.scopeHash);
      if (!candidate || record.id !== record.envelope?.id) throw recoveryError('CLINICAL_RECOVERY_SCOPE_CHANGED', 'This recovery copy does not belong to the selected note.', 403);
      const response = data(await api.post('/clinical-notes/recovery/unlock', {
        agencyId: scope.agencyId, scope, captureScope: candidate.scope, envelope: record.envelope
      }));
      check(scope, token);
      const snapshot = normalizeRecoverySnapshot(response?.snapshot);
      return { ...response, snapshot, id: record.id, captureKind: candidate.kind };
    },
    async discard(value, record) {
      const scope = normalizeRecoveryScope(value), allowed = await candidates(scope);
      return storage.remove(allowed.map(item => item.scopeHash), typeof record === 'string' ? record : record?.id);
    },
    async acknowledge(value, record) {
      const scope = normalizeRecoveryScope(value), allowed = await candidates(scope);
      // An earlier server response can only remove its own exact copy. Newer
      // text in the same editor slot and copies from other tabs remain intact.
      return storage.remove(allowed.map(item => item.scopeHash), typeof record === 'string' ? record : record?.id);
    },
    deactivate() { epoch += 1; activeScope = ''; prepared.clear(); preparing.clear(); },
    async dispose() { disposed = true; epoch += 1; prepared.clear(); preparing.clear(); await storage.close?.(); }
  };
}
