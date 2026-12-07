// Shared browser/server envelope contract. Clinical content belongs only inside
// authenticated ciphertext; none of these helpers authorize a clinical write.
export const RECOVERY_VERSION = 1;
export const RECOVERY_LIMITS = Object.freeze({
  maxSnapshotBytes: 512 * 1024,
  maxPlaintextBytes: 600 * 1024,
  maxRecordBytes: 1024 * 1024,
  maxTotalBytes: 4 * 1024 * 1024,
  maxRecords: 8
});

export function recoveryError(code, message, status = 400) {
  return Object.assign(new Error(message), { code, status });
}

const invalid = () => recoveryError('CLINICAL_RECOVERY_INVALID', 'This recovery copy is not valid. Your stored copy has been retained.');
const positive = value => {
  if (value == null || value === '' || value === 0 || value === '0') return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0 || typeof value === 'boolean') throw invalid();
  return number;
};
export function normalizeRecoveryScope(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const scope = {
    userId: positive(value.userId), agencyId: positive(value.agencyId),
    clientId: positive(value.clientId), draftId: positive(value.draftId),
    clinicalSessionId: positive(value.clinicalSessionId), officeEventId: positive(value.officeEventId),
    toolId: String(value.toolId || '')
  };
  if (!scope.userId || !scope.agencyId || !/^[A-Za-z0-9:_-]{1,100}$/.test(scope.toolId)
      || !scope.clientId && (scope.clinicalSessionId || scope.officeEventId)) throw invalid();
  return scope;
}

export function stableRecoveryJson(value) {
  const sort = item => Array.isArray(item) ? item.map(sort) : item && typeof item === 'object'
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, sort(item[key])])) : item;
  return JSON.stringify(sort(value));
}

function safeJson(value, depth = 0, state = { nodes: 0 }) {
  if (++state.nodes > 20000 || depth > 20) throw invalid();
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(item => safeJson(item, depth + 1, state));
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw invalid();
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key) || key.length > 200) throw invalid();
    result[key] = safeJson(item, depth + 1, state);
  }
  return result;
}

export function normalizeRecoverySnapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !['inputText', 'sections', 'smartNotes'].includes(key))) throw invalid();
  const inputText = value.inputText ?? '';
  const sections = value.sections ?? {};
  if (typeof inputText !== 'string' || !sections || typeof sections !== 'object' || Array.isArray(sections)
      || Object.keys(sections).length > 100 || Object.values(sections).some(text => typeof text !== 'string')) throw invalid();
  const snapshot = { inputText, sections: safeJson(sections), smartNotes: value.smartNotes == null ? null : safeJson(value.smartNotes) };
  if (new TextEncoder().encode(stableRecoveryJson(snapshot)).byteLength > RECOVERY_LIMITS.maxSnapshotBytes) {
    throw recoveryError('CLINICAL_RECOVERY_TOO_LARGE', 'This draft is too large for a device recovery copy. Keep this window open until it is saved to the server.', 413);
  }
  return snapshot;
}

export function recoveryScopeCandidates(value, { includeUnbound = true } = {}) {
  const scope = normalizeRecoveryScope(value), candidates = [{ scope, kind: 'exact' }];
  if (includeUnbound && scope.draftId) {
    candidates.push({ scope: { ...scope, draftId: null }, kind: 'unsaved-encounter' });
    if (scope.clinicalSessionId || scope.officeEventId) candidates.push({
      scope: { ...scope, draftId: null, clinicalSessionId: null, officeEventId: null }, kind: 'unlinked'
    });
  }
  return candidates;
}

export function assertCompatibleRecoveryScope(current, captured) {
  const currentScope = normalizeRecoveryScope(current), capturedScope = normalizeRecoveryScope(captured);
  if (!recoveryScopeCandidates(currentScope).some(candidate => stableRecoveryJson(candidate.scope) === stableRecoveryJson(capturedScope))) {
    throw recoveryError('CLINICAL_RECOVERY_SCOPE_CHANGED', 'This recovery copy belongs to a different workspace, client, appointment, or note type.', 403);
  }
  return { currentScope, capturedScope };
}

export function recoveryEnvelopeHeader(envelope) {
  return { version: RECOVERY_VERSION, keyId: envelope.keyId, scopeHash: envelope.scopeHash,
    id: envelope.id, createdAt: envelope.createdAt };
}
export const recoveryKeyLabel = scopeHash => `auricwell-draft-recovery-v1:${scopeHash}`;
