import crypto from 'crypto';
import { KeyManagementServiceClient } from '@google-cloud/kms';

let readyKmsClient;

// The SDK starts a detached initialization promise inside encrypt and decrypt.
// Await initialization first so unavailable credentials fail only this request.
function getKmsClient() {
  if (!readyKmsClient) {
    const client = new KeyManagementServiceClient();
    readyKmsClient = client.initialize().then(() => client).catch(() => {
      readyKmsClient = undefined;
      throw Object.assign(new Error('Document encryption is temporarily unavailable.'), {
        status: 503, code: 'DOCUMENT_ENCRYPTION_UNAVAILABLE'
      });
    });
  }
  return readyKmsClient;
}

function getReferralKmsKeyName() {
  return process.env.REFERRAL_KMS_KEY || process.env.DOCUMENTS_KMS_KEY || null;
}

class DocumentEncryptionService {
  static medicalHistoryAad({agencyId,clientId,originalName}) {
    return JSON.stringify({purpose:'private_client_medical_history',agencyId:Number(agencyId),clientId:Number(clientId),filename:String(originalName)});
  }

  static sessionMaterialAad({ agencyId, clientId, originalName }) {
    return JSON.stringify({ purpose: 'session_supporting_material', agencyId: Number(agencyId), clientId: Number(clientId), filename: String(originalName) });
  }

  static async decryptPhiDocumentBuffer(doc, encryptedBuffer, sanitizeFilename = value => value) {
    const encryption = { encryptedBuffer, encryptionKeyId: doc.encryption_key_id,
      encryptionWrappedKeyB64: doc.encryption_wrapped_key, encryptionIvB64: doc.encryption_iv,
      encryptionAuthTagB64: doc.encryption_auth_tag };
    const encryptionClientId=doc.encryption_source_client_id||doc.client_id;
    if (doc.document_type === 'private_client_medical_history') return this.decryptBuffer({...encryption,aad:this.medicalHistoryAad({agencyId:doc.agency_id,clientId:encryptionClientId,originalName:doc.original_name})});
    if (doc.document_type === 'session_supporting_material') {
      return this.decryptBuffer({ ...encryption, aad: this.sessionMaterialAad({ agencyId: doc.agency_id, clientId: encryptionClientId, originalName: doc.original_name }) });
    }
    return this.decryptReferralPacketBuffer({ ...encryption, organizationId: doc.school_organization_id, originalName: doc.original_name || '', sanitizeFilename });
  }

  static isConfigured() {
    return !!getReferralKmsKeyName();
  }

  static async encryptBuffer(buffer, { aad } = {}) {
    const keyName = getReferralKmsKeyName();
    if (!keyName) {
      throw new Error('Referral encryption key not configured (REFERRAL_KMS_KEY)');
    }

    const dataKey = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', dataKey, iv);
    if (aad) {
      cipher.setAAD(Buffer.from(String(aad)));
    }
    const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const kms = await getKmsClient();
    const [encryptResponse] = await kms.encrypt({
      name: keyName,
      plaintext: dataKey
    });

    return {
      encryptedBuffer: ciphertext,
      encryptionKeyId: keyName,
      encryptionWrappedKeyB64: encryptResponse.ciphertext.toString('base64'),
      encryptionIvB64: iv.toString('base64'),
      encryptionAuthTagB64: authTag.toString('base64'),
      encryptionAlg: 'AES-256-GCM'
    };
  }

  static async decryptBuffer({ encryptedBuffer, encryptionKeyId, encryptionWrappedKeyB64, encryptionIvB64, encryptionAuthTagB64, aad }) {
    const keyName = encryptionKeyId || getReferralKmsKeyName();
    if (!keyName) {
      throw new Error('Referral encryption key not configured (REFERRAL_KMS_KEY)');
    }

    const kms = await getKmsClient();
    const [decryptResponse] = await kms.decrypt({
      name: keyName,
      ciphertext: Buffer.from(String(encryptionWrappedKeyB64 || ''), 'base64')
    });
    const dataKey = decryptResponse.plaintext;
    const iv = Buffer.from(String(encryptionIvB64 || ''), 'base64');
    const authTag = Buffer.from(String(encryptionAuthTagB64 || ''), 'base64');

    const decipher = crypto.createDecipheriv('aes-256-gcm', dataKey, iv);
    if (aad) {
      decipher.setAAD(Buffer.from(String(aad)));
    }
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encryptedBuffer), decipher.final()]);
  }

  /**
   * Referral packet AAD has varied over time (filename sanitization changed Apr 2026).
   * Try current + legacy candidates so older encrypted docs still open.
   */
  static buildReferralPacketAadCandidates({ organizationId, originalName, sanitizeFilename }) {
    const orgNum = Number(organizationId || 0) || organizationId;
    const orgStr = organizationId != null ? String(organizationId) : '';
    const rawName = String(originalName || '');
    const sanitized = typeof sanitizeFilename === 'function'
      ? String(sanitizeFilename(rawName) || '')
      : rawName;
    // Pre-Apr-25-2026 sanitize: path chars only (kept spaces/commas).
    const legacySanitized = rawName
      .replace(/[\/\\\?\*\|"<>:]/g, '_')
      .replace(/^[\s.]+|[\s.]+$/g, '');

    const filenames = [...new Set([sanitized, rawName, legacySanitized].filter(Boolean))];
    const orgIds = [...new Set([orgNum, orgStr].filter((v) => v !== '' && v != null))];
    const candidates = [];
    for (const organizationIdValue of orgIds) {
      for (const filename of filenames) {
        candidates.push(JSON.stringify({
          organizationId: organizationIdValue,
          uploadType: 'referral_packet',
          filename
        }));
      }
    }
    return candidates;
  }

  static async decryptReferralPacketBuffer({
    encryptedBuffer,
    encryptionKeyId,
    encryptionWrappedKeyB64,
    encryptionIvB64,
    encryptionAuthTagB64,
    organizationId,
    originalName,
    sanitizeFilename
  }) {
    const candidates = this.buildReferralPacketAadCandidates({
      organizationId,
      originalName,
      sanitizeFilename
    });
    let lastError = null;
    for (const aad of candidates) {
      try {
        return await this.decryptBuffer({
          encryptedBuffer,
          encryptionKeyId,
          encryptionWrappedKeyB64,
          encryptionIvB64,
          encryptionAuthTagB64,
          aad
        });
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('Unable to decrypt referral packet');
  }
}

export default DocumentEncryptionService;
