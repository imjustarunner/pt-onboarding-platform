import crypto from 'crypto';
import { decodeAesKey, decryptWithKeyRing, encryptionKeyRing } from './encryptionKeyRing.js';

function getPrimaryKeyMaterial() {
  return decodeAesKey(process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64);
}

function configuredKeys(options) {
  return encryptionKeyRing(getChatEncryptionKeyId(), getPrimaryKeyMaterial(), process.env.CLIENT_CHAT_ENCRYPTION_KEYS_JSON, options);
}

export function isChatEncryptionConfigured() {
  // For encryption we require a primary key.
  return !!configuredKeys().active;
}

export function getChatEncryptionKeyId() {
  return process.env.CLIENT_CHAT_ENCRYPTION_KEY_ID || 'v1';
}

export function encryptChatText(plaintext) {
  const key = configuredKeys().active;
  if (!key) {
    throw new Error('Chat encryption key not configured (CLIENT_CHAT_ENCRYPTION_KEY_BASE64)');
  }
  const iv = crypto.randomBytes(12); // GCM recommended IV length
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext || ''), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    ciphertextB64: ciphertext.toString('base64'),
    ivB64: iv.toString('base64'),
    authTagB64: tag.toString('base64'),
    keyId: getChatEncryptionKeyId()
  };
}

// This marker is outside the ciphertext so legacy body text (including JSON)
// can never be mistaken for a message envelope. Both subject and body remain
// inside the authenticated encrypted payload; the marker contains no content.
const CHAT_CONTENT_PREFIX = 'awmsg1:';

export function encryptChatContent({ body, subject = null }) {
  const encrypted = encryptChatText(JSON.stringify({ version: 1, type: 'secure_message', body: String(body || ''), subject }));
  return { ...encrypted, ciphertextB64: `${CHAT_CONTENT_PREFIX}${encrypted.ciphertextB64}` };
}

function decryptRawChatText({ ciphertextB64, ivB64, authTagB64, keyId = null }) {
  const iv = Buffer.from(String(ivB64 || ''), 'base64');
  const tag = Buffer.from(String(authTagB64 || ''), 'base64');
  const ciphertext = Buffer.from(String(ciphertextB64 || ''), 'base64');

  return decryptWithKeyRing({ ciphertext, iv, tag, keyId }, configuredKeys({ legacyRead: true }), { legacyLabels: true }).toString('utf8');
}

export function decryptChatContent(encrypted) {
  const ciphertext = String(encrypted?.ciphertextB64 || '');
  if (!ciphertext.startsWith(CHAT_CONTENT_PREFIX)) return { body: decryptRawChatText(encrypted) };
  const content = JSON.parse(decryptRawChatText({ ...encrypted, ciphertextB64: ciphertext.slice(CHAT_CONTENT_PREFIX.length) }));
  if (content?.version !== 1 || content.type !== 'secure_message' || typeof content.body !== 'string' ||
      !(content.subject === null || typeof content.subject === 'string')) throw new Error('Invalid encrypted message content');
  return { body: content.body, subject: content.subject };
}

// Existing previews and other encryption consumers continue to receive body
// text only. Secure message views explicitly request the structured content.
export function decryptChatText(encrypted) {
  return decryptChatContent(encrypted).body;
}

export function readChatMessageContent(row) {
  if (!row?.body_ciphertext) return { body: row?.body || '', subject: row?.subject || null };
  const content = decryptChatContent({ ciphertextB64: row.body_ciphertext, ivB64: row.body_iv,
    authTagB64: row.body_auth_tag, keyId: row.encryption_key_id || null });
  // Only legacy body-only ciphertext may use the old plaintext subject column.
  return { body: content.body, subject: Object.hasOwn(content, 'subject') ? content.subject : row.subject || null };
}

