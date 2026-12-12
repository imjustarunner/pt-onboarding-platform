import { createDecipheriv } from 'node:crypto';

// Historical installations include quoted and unpadded base64 keys.
export function decodeAesKey(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  const key = Buffer.from(text, 'base64');
  return key.length === 32 ? key : null;
}

export function encryptionKeyRing(activeId, active, history, { legacyRead = false } = {}) {
  const byId = new Map();
  if (history) {
    let entries;
    try {
      entries = JSON.parse(history);
    } catch {
      // JSON.parse errors may include the original credential text.
      throw new Error('Invalid encryption key ring');
    }
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
      throw new Error('Invalid encryption key ring');
    }
    for (const [id, material] of Object.entries(entries)) {
      const key = decodeAesKey(material);
      // Accept compact, padded/unpadded and URL-safe base64 representations.
      // Reject ambiguous or silently ignored characters in newly supplied rings.
      const canonical = typeof material === 'string' && material.trim().replace(/^(["'])(.*)\1$/, '$2')
        .replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
      if (!id || !key || canonical !== key.toString('base64').replace(/=+$/, '')) {
        throw new Error('Invalid encryption key ring entry');
      }
      byId.set(id, key);
    }
  }
  if (active) {
    if (byId.has(activeId) && !byId.get(activeId).equals(active)) {
      if (!legacyRead) throw new Error('Conflicting material for active encryption key ID');
      // Historical ciphertext can carry the same label as a newer key.
      // Keep the labelled historical key and try the active key separately.
    } else {
      byId.set(activeId, active);
    }
  }
  return { active, byId };
}

export function decryptWithKeyRing({ ciphertext, iv, tag, keyId, aad }, ring, { legacyLabels = false } = {}) {
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Incomplete encrypted record');
  const preferred = ring.byId.get(keyId);
  // Several older schemas omit the ID. Chat and intake also have historical
  // labels that did not identify their actual key. GCM authenticates each trial.
  const candidates = new Set(keyId && !legacyLabels ? [preferred] : [preferred, ring.active, ...ring.byId.values()]);
  for (const key of candidates) {
    if (!key) continue;
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    if (aad !== undefined) decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    try {
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      // Never return partially decrypted bytes.
    }
  }
  throw new Error('Encrypted record could not be authenticated with the configured keys');
}
