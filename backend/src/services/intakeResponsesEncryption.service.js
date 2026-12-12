import crypto from 'crypto';
import { decodeAesKey, decryptWithKeyRing, encryptionKeyRing } from './encryptionKeyRing.js';

/**
 * Column-level AES-256-GCM encryption for intake_submissions payload + signer PII.
 *
 * Wire format on the row:
 *   payload_encrypted     MEDIUMBLOB  (ciphertext bytes — base64-decoded)
 *   payload_iv_b64        VARCHAR(64) (12-byte GCM IV, base64)
 *   payload_auth_tag_b64  VARCHAR(64) (16-byte GCM tag, base64)
 *   payload_key_id        VARCHAR(50) (which key in the ring produced it)
 *
 * Plaintext envelope (UTF-8 JSON):
 *   {
 *     intakeData: <object|null>,        // formerly intake_submissions.intake_data
 *     signerName: <string|null>,        // formerly intake_submissions.signer_name
 *     signerInitials: <string|null>,
 *     signerEmail: <string|null>,
 *     signerPhone: <string|null>
 *   }
 */

const SENSITIVE_KEYS = Object.freeze([
  'intake_data',
  'signer_name',
  'signer_initials',
  'signer_email',
  'signer_phone'
]);

function getPrimaryKeyMaterial() {
  // Fall back to the existing guardian-intake key so a single secret can cover
  // both the guardian profile blob and the new submission payload.
  return decodeAesKey(
    process.env.INTAKE_RESPONSES_ENCRYPTION_KEY_BASE64
    || process.env.GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64
  );
}

function configuredKeys(options) {
  return encryptionKeyRing(getIntakeResponsesEncryptionKeyId(), getPrimaryKeyMaterial(), process.env.INTAKE_RESPONSES_ENCRYPTION_KEYS_JSON, options);
}

export function isIntakeResponsesEncryptionConfigured() {
  return !!configuredKeys().active;
}

export function getIntakeResponsesEncryptionKeyId() {
  return process.env.INTAKE_RESPONSES_ENCRYPTION_KEY_ID
    || process.env.GUARDIAN_INTAKE_ENCRYPTION_KEY_ID
    || 'v1';
}

export function getIntakeResponsesSensitiveKeys() {
  return [...SENSITIVE_KEYS];
}

/**
 * Build the JSON envelope from raw column values (or model-input values).
 * Accepts either snake_case (DB column) or camelCase keys.
 */
export function buildIntakePayloadEnvelope(input = {}) {
  const intakeDataRaw = input.intake_data ?? input.intakeData ?? null;
  let intakeData = intakeDataRaw;
  if (typeof intakeDataRaw === 'string' && intakeDataRaw.length) {
    try { intakeData = JSON.parse(intakeDataRaw); } catch { intakeData = intakeDataRaw; }
  }
  return {
    intakeData: intakeData ?? null,
    signerName: input.signer_name ?? input.signerName ?? null,
    signerInitials: input.signer_initials ?? input.signerInitials ?? null,
    signerEmail: input.signer_email ?? input.signerEmail ?? null,
    signerPhone: input.signer_phone ?? input.signerPhone ?? null
  };
}

export function encryptIntakePayload(envelope) {
  const key = configuredKeys().active;
  if (!key) {
    throw new Error(
      'Intake responses encryption key not configured (INTAKE_RESPONSES_ENCRYPTION_KEY_BASE64 or GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64)'
    );
  }
  const plaintext = Buffer.from(JSON.stringify(envelope ?? {}), 'utf8');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext, // raw Buffer for MEDIUMBLOB
    ivB64: iv.toString('base64'),
    authTagB64: tag.toString('base64'),
    keyId: getIntakeResponsesEncryptionKeyId()
  };
}

export function decryptIntakePayload({ ciphertext, ivB64, authTagB64, keyId = null }) {
  const iv = Buffer.from(String(ivB64 || ''), 'base64');
  const tag = Buffer.from(String(authTagB64 || ''), 'base64');
  const ctBuf = Buffer.isBuffer(ciphertext)
    ? ciphertext
    : Buffer.from(String(ciphertext || ''), 'base64');
  const plaintext = decryptWithKeyRing({ ciphertext: ctBuf, iv, tag, keyId }, configuredKeys({ legacyRead: true }), { legacyLabels: true });
  return JSON.parse(plaintext.toString('utf8'));
}

/**
 * In-place: if the row carries an encrypted payload, decrypt it and overwrite
 * the row's sensitive columns with the recovered plaintext. Plaintext column
 * values that are already populated (legacy rows) are left untouched.
 *
 * Safe to call on rows without the encrypted columns selected — it no-ops.
 * Fails closed if an encrypted row cannot be decrypted.
 */
export function decryptIntakeSubmissionRow(row) {
  if (!row || typeof row !== 'object') return row;
  const ct = row.payload_encrypted;
  const iv = row.payload_iv_b64;
  const tag = row.payload_auth_tag_b64;
  if (!ct) return row;
  if (!iv || !tag) throw Object.assign(new Error('Intake encryption metadata is incomplete'),{status:503});
  try {
    const env = decryptIntakePayload({
      ciphertext: ct,
      ivB64: iv,
      authTagB64: tag,
      keyId: row.payload_key_id || null
    });
    if (env && typeof env === 'object') {
      // Only overwrite when the plaintext column is empty so an in-flight
      // partial backfill doesn't blank a legitimate plaintext value.
      if (row.intake_data == null) row.intake_data = env.intakeData ?? null;
      if (row.signer_name == null) row.signer_name = env.signerName ?? null;
      if (row.signer_initials == null) row.signer_initials = env.signerInitials ?? null;
      if (row.signer_email == null) row.signer_email = env.signerEmail ?? null;
      if (row.signer_phone == null) row.signer_phone = env.signerPhone ?? null;
    }
  } catch (e) {
    console.error('[intakeResponsesEncryption] decrypt failed for submission row', {
      submissionId: row.id || null,
      keyId: row.payload_key_id || null,
    });
    throw Object.assign(new Error('Encrypted intake data is temporarily unavailable'),{status:503});
  }
  return row;
}

/** Convenience wrapper for arrays. */
export function decryptIntakeSubmissionRows(rows) {
  if (!Array.isArray(rows)) return rows;
  rows.forEach(decryptIntakeSubmissionRow);
  return rows;
}

/** SELECT fragment to include the encrypted columns in raw SQL queries. */
export const INTAKE_PAYLOAD_ENCRYPTED_COLUMNS_SQL =
  's.payload_encrypted, s.payload_iv_b64, s.payload_auth_tag_b64, s.payload_key_id';
