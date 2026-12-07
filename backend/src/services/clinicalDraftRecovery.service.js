import {
  constants, createHash, createPrivateKey, createPublicKey, createDecipheriv, privateDecrypt
} from 'node:crypto';
import clinicalPool from '../config/clinicalDatabase.js';
import ClinicalNoteDraft from '../models/ClinicalNoteDraft.model.js';
import { requireNarrivaAgency, requireNarrivaClient } from './narrivaAccess.service.js';
import { resolveClinicalDraftSessionContext } from './clinicalDraftSessionContext.service.js';
import { assertClinicalWorkActive } from './clinicalWorkArchiveRead.service.js';
import { maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { clinicalDraftRevision } from '../utils/clinicalDraftRevision.js';
import {
  RECOVERY_VERSION, RECOVERY_LIMITS, recoveryError, normalizeRecoveryScope, normalizeRecoverySnapshot,
  stableRecoveryJson, assertCompatibleRecoveryScope, recoveryEnvelopeHeader, recoveryKeyLabel
} from '../utils/clinicalDraftRecoveryContract.js';

const invalid = () => recoveryError('CLINICAL_RECOVERY_INVALID', 'This recovery copy could not be verified. It has been retained on this device.', 400);
const unavailable = () => recoveryError('CLINICAL_RECOVERY_UNAVAILABLE', 'Encrypted device recovery is not available on this deployment. Keep your note open until the server confirms it is saved.', 503);
const notEditable = () => recoveryError('CLINICAL_RECOVERY_NOT_EDITABLE', 'This note is signed, completed, archived, deleted, or no longer available for draft recovery. The device copy has been retained.', 409);
const hash = value => createHash('sha256').update(value).digest('hex');
const sameId = (left, right) => Number(left || 0) === Number(right || 0);
let cachedConfiguration;

// Private keys are server-only Secret Manager/environment material. Rotation
// retains old keys for existing copies; clients receive only the active public key.
export function draftRecoveryConfiguration(env = process.env) {
  if (env.CLINICAL_DRAFT_RECOVERY_ENABLED !== 'true') throw unavailable();
  const raw = String(env.CLINICAL_DRAFT_RECOVERY_KEYS_JSON || ''), active = String(env.CLINICAL_DRAFT_RECOVERY_ACTIVE_KEY_ID || '');
  if (cachedConfiguration?.raw === raw && cachedConfiguration?.active === active) return cachedConfiguration.value;
  try {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(active) || raw.length > 100000) throw new Error();
    const values = JSON.parse(raw);
    if (!values || Array.isArray(values) || typeof values !== 'object'
        || Object.keys(values).length < 1 || Object.keys(values).length > 12 || !values[active]) throw new Error();
    const keys = new Map();
    for (const [keyId, pem] of Object.entries(values)) {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(keyId) || typeof pem !== 'string' || pem.length > 14000) throw new Error();
      const key = createPrivateKey(pem);
      if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails?.modulusLength < 3072) throw new Error();
      keys.set(keyId, key);
    }
    const publicJwk = createPublicKey(keys.get(active)).export({ format: 'jwk' });
    const value = { activeKeyId: active, keys, publicJwk: { ...publicJwk, alg: 'RSA-OAEP-256', key_ops: ['encrypt'], ext: true } };
    cachedConfiguration = { raw, active, value };
    return value;
  } catch { throw unavailable(); }
}

export function publicDraftRecoveryKey(env = process.env) {
  const configuration = draftRecoveryConfiguration(env);
  return { enabled: true, key: { keyId: configuration.activeKeyId, jwk: configuration.publicJwk },
    limits: { ...RECOVERY_LIMITS }, unlockRequiresOnline: true };
}

export function recoveryReadiness(env = process.env) {
  if (env.CLINICAL_DRAFT_RECOVERY_ENABLED !== 'true') return { enabled: false, configured: false };
  const configuration = draftRecoveryConfiguration(env);
  return { enabled: true, configured: true, activeKeyId: configuration.activeKeyId };
}

function decode(value, min, max) {
  if (typeof value !== 'string' || value.length > Math.ceil(max / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw invalid();
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length < min || decoded.length > max || decoded.toString('base64') !== value) throw invalid();
  return decoded;
}

export function decryptDraftRecoveryEnvelope({ envelope, captureScope }, env = process.env) {
  const scope = normalizeRecoveryScope(captureScope), scopeHash = hash(stableRecoveryJson(scope));
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)
      || envelope.version !== RECOVERY_VERSION || envelope.scopeHash !== scopeHash
      || !/^[a-f0-9]{32}$/.test(envelope.id || '') || !/^[A-Za-z0-9_-]{1,80}$/.test(envelope.keyId || '')
      || typeof envelope.createdAt !== 'string' || envelope.createdAt.length !== 24
      || !Number.isFinite(Date.parse(envelope.createdAt)) || new Date(envelope.createdAt).toISOString() !== envelope.createdAt
      || Object.keys(envelope).some(key => !['version', 'keyId', 'scopeHash', 'id', 'createdAt', 'iv', 'wrappedKey', 'ciphertext'].includes(key))) throw invalid();
  const configuration = draftRecoveryConfiguration(env), key = configuration.keys.get(envelope.keyId);
  if (!key) throw recoveryError('CLINICAL_RECOVERY_KEY_UNAVAILABLE', 'The key for this device copy is unavailable. Your copy has been retained; ask your administrator to restore the recovery key.', 503);
  const iv = decode(envelope.iv, 12, 12), wrapped = decode(envelope.wrappedKey, 384, 1024);
  const ciphertext = decode(envelope.ciphertext, 17, RECOVERY_LIMITS.maxPlaintextBytes + 16);
  let contentKey, plaintext;
  try {
    contentKey = privateDecrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
      oaepLabel: Buffer.from(recoveryKeyLabel(scopeHash)) }, wrapped);
    if (contentKey.length !== 32) throw invalid();
    const decipher = createDecipheriv('aes-256-gcm', contentKey, iv, { authTagLength: 16 });
    decipher.setAAD(Buffer.from(stableRecoveryJson(recoveryEnvelopeHeader(envelope))));
    decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
    plaintext = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
    if (plaintext.length > RECOVERY_LIMITS.maxPlaintextBytes) throw invalid();
    const value = JSON.parse(plaintext.toString('utf8'));
    if (value.version !== RECOVERY_VERSION || stableRecoveryJson(normalizeRecoveryScope(value.scope)) !== stableRecoveryJson(scope)
        || value.id !== envelope.id || value.createdAt !== envelope.createdAt
        || value.baseRevision !== null && (typeof value.baseRevision !== 'string' || !/^[a-f0-9]{64}$/.test(value.baseRevision))
        || Object.keys(value).some(keyName => !['version', 'scope', 'snapshot', 'snapshotFingerprint', 'baseRevision', 'createdAt', 'id'].includes(keyName))) throw invalid();
    const snapshot = normalizeRecoverySnapshot(value.snapshot), snapshotFingerprint = hash(stableRecoveryJson(snapshot));
    if (value.snapshotFingerprint !== snapshotFingerprint) throw invalid();
    return { snapshot, snapshotFingerprint, baseRevision: value.baseRevision,
      createdAt: value.createdAt, id: value.id };
  } catch (error) {
    if (error.code === 'CLINICAL_RECOVERY_TOO_LARGE') throw error;
    throw invalid();
  } finally { contentKey?.fill(0); plaintext?.fill(0); }
}

// Re-check normal authenticated permissions and the exact current ownership on
// every key/unlock request. A matching local hash is not authorization.
export async function authorizeDraftRecovery(user, value, dependencies = {}) {
  const scope = normalizeRecoveryScope(value);
  if (!sameId(user?.id, scope.userId)) throw recoveryError('CLINICAL_RECOVERY_SCOPE_CHANGED', 'Sign in as the author of this draft to recover it.', 403);
  const requireClient = dependencies.requireClient || requireNarrivaClient;
  const requireAgency = dependencies.requireAgency || requireNarrivaAgency;
  if (scope.clientId) await requireClient(user, scope.agencyId, scope.clientId);
  else await requireAgency(user, scope.agencyId);
  let draft = null;
  if (scope.draftId) {
    draft = await (dependencies.drafts || ClinicalNoteDraft).findByIdForUser({ draftId: scope.draftId, userId: user.id });
    if (!draft || draft.archived_at || !sameId(draft.user_id, user.id) || !sameId(draft.agency_id, scope.agencyId)
        || !sameId(draft.client_id, scope.clientId) || !sameId(draft.clinical_session_id, scope.clinicalSessionId)
        || !sameId(draft.office_event_id, scope.officeEventId)) throw notEditable();
    // A saved tool marker is additional protection; old drafts without one are
    // still identified by their exact immutable draft/owner/encounter relation.
    if (draft.output_json) {
      let output;
      try { output = JSON.parse(maybeDecryptNotePayload(draft.output_json)); }
      catch { throw recoveryError('CLINICAL_RECOVERY_UNAVAILABLE', 'The current draft could not be read to verify recovery. Your device copy has been retained.', 503); }
      if (output?._quickCopy || output?.meta?.toolId && output.meta.toolId !== scope.toolId) throw notEditable();
    }
  }
  await (dependencies.assertActive || assertClinicalWorkActive)({ id: scope.draftId, archiveResourceType: 'draft',
    clinical_session_id: scope.clinicalSessionId, office_event_id: scope.officeEventId });
  let resolvedSessionId = scope.clinicalSessionId;
  if (scope.clinicalSessionId || scope.officeEventId) {
    const session = await (dependencies.resolveSession || resolveClinicalDraftSessionContext)({ agencyId: scope.agencyId,
      clientId: scope.clientId, providerUserId: user.id, clinicalSessionId: scope.clinicalSessionId, officeEventId: scope.officeEventId });
    if (!session?.id) throw notEditable();
    resolvedSessionId = Number(session.id);
  }
  if (scope.draftId || resolvedSessionId) {
    const conditions = [], params = [scope.agencyId, scope.clientId];
    if (scope.draftId) { conditions.push("JSON_UNQUOTE(JSON_EXTRACT(metadata_json, '$.draftId')) = ?"); params.push(String(scope.draftId)); }
    if (resolvedSessionId) { conditions.push('clinical_session_id = ?'); params.push(resolvedSessionId); }
    const [rows] = await (dependencies.clinicalDb || clinicalPool).execute(`SELECT id FROM clinical_notes
      WHERE agency_id = ? AND client_id = ? AND is_deleted = 0
        AND (provider_signed_at IS NOT NULL OR supervisor_cosigned_at IS NOT NULL OR content_review_source = 'provider_review' OR is_legal_hold = 1)
        AND (${conditions.join(' OR ')}) LIMIT 1`, params);
    if (rows.length) throw notEditable();
  }
  return { scope, draft, currentRevision: draft ? clinicalDraftRevision(draft) : null };
}

export async function unlockDraftRecovery({ user, scope, captureScope, envelope }, dependencies = {}) {
  const { currentScope, capturedScope } = assertCompatibleRecoveryScope(scope, captureScope);
  const authorize = dependencies.authorize || authorizeDraftRecovery;
  const current = await authorize(user, currentScope);
  const recovered = decryptDraftRecoveryEnvelope({ envelope, captureScope: capturedScope }, dependencies.env || process.env);
  // A check immediately before disclosure rejects a revoked/reassigned scope
  // that changed while the encrypted body was being processed.
  const verified = await authorize(user, currentScope);
  return { ...recovered, currentRevision: verified.currentRevision,
    serverChanged: recovered.baseRevision !== verified.currentRevision,
    captureWasUnbound: !capturedScope.draftId && Boolean(current.scope.draftId),
    requiresReview: true };
}
