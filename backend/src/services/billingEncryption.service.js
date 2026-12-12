import crypto from 'crypto';
import { decodeAesKey, decryptWithKeyRing, encryptionKeyRing } from './encryptionKeyRing.js';

function getKeyMaterial() {
  const b64 =
    process.env.BILLING_ENCRYPTION_KEY_BASE64 ||
    process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64; // dev fallback
  return decodeAesKey(b64);
}

function configuredKeys(options) {
  return encryptionKeyRing(getBillingEncryptionKeyId(), getKeyMaterial(), process.env.BILLING_ENCRYPTION_KEYS_JSON, options);
}

export function isBillingEncryptionConfigured() {
  return !!configuredKeys().active;
}

export function getBillingEncryptionKeyId() {
  return process.env.BILLING_ENCRYPTION_KEY_ID || process.env.CLIENT_CHAT_ENCRYPTION_KEY_ID || 'v1';
}

export function encryptBillingSecret(plaintext) {
  const key = configuredKeys().active;
  if (!key) {
    throw new Error('Billing encryption key not configured (BILLING_ENCRYPTION_KEY_BASE64)');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext || ''), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertextB64: ciphertext.toString('base64'),
    ivB64: iv.toString('base64'),
    authTagB64: tag.toString('base64'),
    keyId: getBillingEncryptionKeyId()
  };
}

export function decryptBillingSecret({ ciphertextB64, ivB64, authTagB64, keyId = null }) {
  const iv = Buffer.from(String(ivB64 || ''), 'base64');
  const tag = Buffer.from(String(authTagB64 || ''), 'base64');
  const ciphertext = Buffer.from(String(ciphertextB64 || ''), 'base64');
  return decryptWithKeyRing({ ciphertext, iv, tag, keyId }, configuredKeys({ legacyRead: true }), { legacyLabels: true }).toString('utf8');
}

