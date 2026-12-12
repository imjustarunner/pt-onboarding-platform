import crypto from 'crypto';
import { decodeAesKey, decryptWithKeyRing, encryptionKeyRing } from './encryptionKeyRing.js';

function getPrimaryKeyMaterial() {
  return decodeAesKey(process.env.CONTACT_COMMS_ENCRYPTION_KEY_BASE64);
}

function configuredKeys(options) {
  return encryptionKeyRing(getContactCommsEncryptionKeyId(), getPrimaryKeyMaterial(), process.env.CONTACT_COMMS_ENCRYPTION_KEYS_JSON, options);
}

export function isContactCommsEncryptionConfigured() {
  return !!configuredKeys().active;
}

export function getContactCommsEncryptionKeyId() {
  return process.env.CONTACT_COMMS_ENCRYPTION_KEY_ID || 'v1';
}

export function encryptContactComms(plaintext) {
  const key = configuredKeys().active;
  if (!key) {
    throw new Error('Contact comms encryption key not configured (CONTACT_COMMS_ENCRYPTION_KEY_BASE64)');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext || ''), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    ciphertextB64: ciphertext.toString('base64'),
    ivB64: iv.toString('base64'),
    authTagB64: tag.toString('base64'),
    keyId: getContactCommsEncryptionKeyId()
  };
}

export function decryptContactComms({ ciphertextB64, ivB64, authTagB64, keyId = null }) {
  const iv = Buffer.from(String(ivB64 || ''), 'base64');
  const tag = Buffer.from(String(authTagB64 || ''), 'base64');
  const ciphertext = Buffer.from(String(ciphertextB64 || ''), 'base64');
  return decryptWithKeyRing({ ciphertext, iv, tag, keyId }, configuredKeys({ legacyRead: true }), { legacyLabels: true }).toString('utf8');
}
