import { decodeAesKey, encryptionKeyRing } from './encryptionKeyRing.js';

// Pin the existing HMAC bytes independently before switching the AES writer.
// Unchanged input must continue to identify the same patient, claim or import.
export function billingLookupKey() {
  const pinned = process.env.BILLING_LOOKUP_HMAC_KEY_BASE64;
  if (pinned) {
    const key = decodeAesKey(pinned);
    if (!key) throw new Error('Invalid billing lookup key');
    return key;
  }
  const domain = process.env.BILLING_ENCRYPTION_KEY_BASE64 ? 'BILLING' : 'CLIENT_CHAT';
  const key = decodeAesKey(process.env[domain + '_ENCRYPTION_KEY_BASE64']);
  const history = process.env[domain + '_ENCRYPTION_KEYS_JSON'];
  if (history) {
    const ring = encryptionKeyRing(process.env[domain + '_ENCRYPTION_KEY_ID'] || 'v1', key, history);
    if ([...ring.byId.values()].some(other => !key || !key.equals(other))) {
      throw new Error('Pin the billing lookup key before rotating encryption');
    }
  }
  return key;
}
