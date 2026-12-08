import { protectStorageResource } from './activityProtection.service.js';
/**
 * Storage Service - Google Cloud Storage (GCS) file storage layer
 * 
 * IMPORTANT: This service uses Google Cloud Storage (GCS) instead of local filesystem.
 * 
 * Why GCS is required for Cloud Run:
 * 1. Cloud Run containers are stateless and ephemeral - local filesystem is not persistent
 * 2. Multiple container instances cannot share local filesystem - files uploaded to one instance
 *    won't be available to other instances
 * 3. Container restarts/deployments lose all local files - GCS provides persistent storage
 * 4. Cloud Run scales horizontally - GCS ensures all instances can access the same files
 * 5. Local filesystem has limited space - GCS provides unlimited scalable storage
 * 
 * Storage Structure (single bucket with folders):
 * - Icons: icons/{filename}
 * - Fonts: fonts/{filename}
 * - Templates: templates/{filename}
 * - Letterheads: letterheads/{filename}
 * - Signed Documents: signed/{userId}/{documentId}/{filename}
 * - User-Specific Documents: user_specific_documents/{filename}
 * - User Documents: user_documents/{filename}
 * 
 * Authentication: Uses Cloud Run's service account IAM credentials (no JSON key needed)
 * Bucket: Configured via PTONBOARDFILES environment variable
 * 
 * Database: Only metadata (file paths/keys) are stored in MySQL, not the actual files
 */

import path from 'path';
import crypto from 'crypto';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../utils/perfIsolation.js';

// Cache for GCS storage instance
let gcsStorage = null;

class StorageService {
  /**
   * Get GCS storage instance (cached)
   * Uses Cloud Run's service account IAM credentials automatically
   * @returns {Promise<Storage>}
   */
  static async getGCSStorage() {
    if (isPerfIsolationEnabled()) {
      perfSyntheticBlockedResult('gcs_storage', 'getGCSStorage');
      throw Object.assign(new Error('PERF_ISOLATION_BLOCKED: GCS storage is disabled in isolated perf mode'), { status: 503, code: 'PERF_ISOLATION_BLOCKED' });
    }
    if (gcsStorage) {
      return gcsStorage;
    }
    
    const { Storage } = await import('@google-cloud/storage');
    
    // Build storage configuration
    const storageConfig = {
      projectId: process.env.GCS_PROJECT_ID
    };
    
    // For local development, support explicit key file or credentials JSON
    // In production (Cloud Run), credentials are automatically provided via service account
    if (process.env.GCS_KEY_FILENAME) {
      // Use explicit key file path
      storageConfig.keyFilename = process.env.GCS_KEY_FILENAME;
    } else if (process.env.GCS_CREDENTIALS) {
      // Use credentials JSON string
      try {
        storageConfig.credentials = JSON.parse(process.env.GCS_CREDENTIALS);
      } catch (error) {
        console.error('Failed to parse GCS_CREDENTIALS JSON:', error);
        throw new Error('Invalid GCS_CREDENTIALS format');
      }
    }
    // If neither is provided, @google-cloud/storage will use:
    // 1. Application Default Credentials (gcloud auth application-default login)
    // 2. Cloud Run service account (in production)
    // 3. Environment variables (GOOGLE_APPLICATION_CREDENTIALS)
    
    gcsStorage = new Storage(storageConfig);
    
    return gcsStorage;
  }

  /**
   * Get GCS bucket instance
   * Bucket name comes from PTONBOARDFILES environment variable
   * @returns {Promise<Bucket>}
   */
  static async getGCSBucket() {
    const storage = await this.getGCSStorage();
    const bucketName = process.env.PTONBOARDFILES;
    
    if (!bucketName) {
      throw new Error('PTONBOARDFILES environment variable is required for GCS bucket name');
    }
    
    return storage.bucket(bucketName);
  }

  /**
   * Get the storage key/path for a signed document in GCS
   * Structure: signed/{userId}/{documentId}/{filename}
   */
  static getSignedDocumentKey(userId, documentId, filename) {
    return `signed/${userId}/${documentId}/${filename}`;
  }

  /**
   * Save a signed document to GCS
   * Only metadata is stored in MySQL - the actual file is in GCS
   * @param {number} userId - User ID
   * @param {number} documentId - Signed document ID
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveSignedDocument(userId, documentId, fileBuffer, filename) {
    // Sanitize filename
    const sanitizedFilename = this.sanitizeFilename(filename || `signed-${documentId}-${Date.now()}.pdf`);
    
    // Upload to Google Cloud Storage
    const bucket = await this.getGCSBucket();
    const key = this.getSignedDocumentKey(userId, documentId, sanitizedFilename);
    const file = bucket.file(key);
    
    // Upload file with proper metadata
    await file.save(fileBuffer, {
      contentType: 'application/pdf',
      metadata: {
        userId: String(userId),
        documentId: String(documentId),
        uploadedAt: new Date().toISOString()
      }
    });
    
    // Return GCS key/path - this is what gets stored in MySQL (metadata only)
    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key // GCS key is the relative path stored in database
    };
  }

  /**
   * Read a signed document from GCS
   * @param {number} userId - User ID
   * @param {number} documentId - Signed document ID
   * @param {string} filename - Filename
   * @returns {Promise<Buffer>}
   */
  static async readSignedDocument(userId, documentId, filename) {
    const bucket = await this.getGCSBucket();
    const key = this.getSignedDocumentKey(userId, documentId, filename);
    const file = bucket.file(key);
    
    // Check if file exists
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`File not found in GCS: ${key}`);
    }
    
    const [buffer] = await file.download();
    return buffer;
  }

  /**
   * Check if a signed document exists in GCS
   * @param {number} userId - User ID
   * @param {number} documentId - Signed document ID
   * @param {string} filename - Filename
   * @returns {Promise<boolean>}
   */
  static async signedDocumentExists(userId, documentId, filename) {
    try {
      const bucket = await this.getGCSBucket();
      const key = this.getSignedDocumentKey(userId, documentId, filename);
      const file = bucket.file(key);
      const [exists] = await file.exists();
      return exists;
    } catch (gcsError) {
      console.error('GCS exists check error:', gcsError);
      return false;
    }
  }

  /**
   * Delete a signed document from GCS
   * @param {number} userId - User ID
   * @param {number} documentId - Signed document ID
   * @param {string} filename - Filename
   * @returns {Promise<void>}
   */
  static async deleteSignedDocument(userId, documentId, filename) {
    try {
      const bucket = await this.getGCSBucket();
      const key = this.getSignedDocumentKey(userId, documentId, filename);
      const file = bucket.file(key);
      await file.delete();
    } catch (gcsError) {
      // Ignore if file doesn't exist (404)
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Parse a stored path to extract components
   * Handles both old format (signed/filename) and new format (signed/userId/documentId/filename)
   */
  static parseSignedDocumentPath(storedPath) {
    if (!storedPath) return null;
    
    // Normalize path separators
    const normalized = storedPath.replace(/\\/g, '/');
    
    // Check if it's the new format: signed/userId/documentId/filename
    const newFormatMatch = normalized.match(/^signed\/(\d+)\/(\d+)\/(.+)$/);
    if (newFormatMatch) {
      return {
        userId: parseInt(newFormatMatch[1]),
        documentId: parseInt(newFormatMatch[2]),
        filename: newFormatMatch[3],
        format: 'new'
      };
    }
    
    // Old format: signed/filename (for backward compatibility)
    const oldFormatMatch = normalized.match(/^signed\/(.+)$/);
    if (oldFormatMatch) {
      return {
        userId: null,
        documentId: null,
        filename: oldFormatMatch[1],
        format: 'old'
      };
    }
    
    return null;
  }

  /**
   * Sanitize filename to prevent directory traversal and other security issues
   */
  static sanitizeFilename(filename) {
    // Remove path separators, dangerous characters, and whitespace/commas that
    // would be URL-encoded when served (causing GCS key mismatches on lookup).
    let sanitized = filename.replace(/[\/\\\?\*\|"<>:,\s]+/g, '_');
    
    // Remove leading/trailing underscores and dots
    sanitized = sanitized.replace(/^[_\.]+|[_\.]+$/g, '');
    
    // Limit length
    if (sanitized.length > 255) {
      const ext = path.extname(sanitized);
      const name = path.basename(sanitized, ext);
      sanitized = name.substring(0, 255 - ext.length) + ext;
    }
    
    return sanitized || `file-${Date.now()}.pdf`;
  }

  /**
   * Calculate file hash (SHA-256)
   */
  static calculateFileHash(fileBuffer) {
    return crypto.createHash('sha256').update(fileBuffer).digest('hex');
  }

  /**
   * Get file size from GCS
   */
  static async getFileSize(userId, documentId, filename) {
    const bucket = await this.getGCSBucket();
    const key = this.getSignedDocumentKey(userId, documentId, filename);
    const file = bucket.file(key);
    const [metadata] = await file.getMetadata();
    return parseInt(metadata.size || 0);
  }

  /**
   * Save an icon file to GCS
   * Only metadata (file path) is stored in MySQL - the actual file is in GCS
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @param {string} contentType - MIME type (e.g., 'image/png', 'image/svg+xml')
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveIcon(fileBuffer, filename, contentType = 'image/png') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/icons/${sanitizedFilename}`;
    
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    await file.save(fileBuffer, {
      contentType: contentType,
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });
    
    // Return GCS key - this is what gets stored in MySQL (metadata only)
    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Read an icon file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<Buffer>}
   */
  static async readIcon(filename) {
    const bucket = await this.getGCSBucket();
    // Support both old path (icons/) and new path (uploads/icons/)
    let key = filename.startsWith('uploads/') ? filename : `uploads/icons/${filename}`;
    const file = bucket.file(key);
    
    const [exists] = await file.exists();
    if (!exists) {
      // Try old path for backward compatibility
      const oldKey = filename.startsWith('icons/') ? filename : `icons/${filename}`;
      const oldFile = bucket.file(oldKey);
      const [oldExists] = await oldFile.exists();
      if (oldExists) {
        const [buffer] = await oldFile.download();
        return buffer;
      }
      throw new Error(`Icon not found in GCS: ${key}`);
    }
    
    const [buffer] = await file.download();
    return buffer;
  }

  /**
   * Delete an icon file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<void>}
   */
  static async deleteIcon(filename) {
    // Support both old path (icons/) and new path (uploads/icons/)
    let key = filename.startsWith('uploads/') ? filename : `uploads/icons/${filename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    const [exists] = await file.exists();
    if (!exists) {
      // Try old path for backward compatibility
      const oldKey = filename.startsWith('icons/') ? filename : `icons/${filename}`;
      const oldFile = bucket.file(oldKey);
      const [oldExists] = await oldFile.exists();
      if (oldExists) {
        await oldFile.delete();
        return;
      }
      throw new Error(`Icon not found in GCS: ${key}`);
    }
    
    await file.delete();
  }

  /**
   * Save a logo file to GCS
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @param {string} contentType - MIME type (e.g., 'image/png', 'image/svg+xml')
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveLogo(fileBuffer, filename, contentType = 'image/png') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/logos/${sanitizedFilename}`;
    
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    await file.save(fileBuffer, {
      contentType: contentType,
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });
    
    // Return GCS key - this is what gets stored in MySQL (metadata only)
    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a helper widget image to GCS (platform-wide)
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @param {string} contentType - MIME type
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveHelperAsset(fileBuffer, filename, contentType = 'image/png') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/helpers/${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: contentType,
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Public marketing hub images (superadmin-managed; served like other uploads).
   */
  static async savePublicMarketingAsset(fileBuffer, filename, contentType = 'image/png') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/public_marketing/${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: contentType,
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a beta feedback screenshot to GCS
   * @param {number} feedbackId - Beta feedback submission ID
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @param {string} contentType - MIME type (e.g., image/png)
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveBetaFeedbackScreenshot(feedbackId, fileBuffer, filename, contentType = 'image/png') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/beta_feedback/${feedbackId}-${Date.now()}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        feedbackId: String(feedbackId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a user profile photo to GCS
   * @param {number} userId - User ID (for metadata)
   * @param {Buffer} fileBuffer - File content
   * @param {string} filename - Filename (will be sanitized)
   * @param {string} contentType - MIME type (e.g., image/jpeg)
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveUserProfilePhoto(userId, fileBuffer, filename, contentType = 'image/jpeg') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/user_photos/${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        userId: String(userId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a per-user email signature image (Hub / personal outbound).
   * Served via /uploads/* like profile photos.
   */
  static async saveUserEmailSignature(userId, fileBuffer, filename, contentType = 'image/png') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/user_email_signatures/${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        userId: String(userId || ''),
        uploadedAt: new Date().toISOString(),
        purpose: 'email_signature'
      }
    });

    return {
      path: key,
      key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a user album photo to GCS (for user photo albums / SSC profile).
   * Stored under uploads/user_photos/ so it can be served via /uploads/*.
   * @param {number} userId - Owner user ID
   * @param {Buffer} fileBuffer - File content
   * @param {string} filename - Filename (will be sanitized)
   * @param {string} contentType - MIME type
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveUserAlbumPhoto(userId, fileBuffer, filename, contentType = 'image/jpeg') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/user_photos/album_${userId || 'u'}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        userId: String(userId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save an office room photo to GCS (served via /uploads/*).
   * @param {number} roomId
   * @param {Buffer} fileBuffer
   * @param {string} filename
   * @param {string} contentType
   */
  static async saveOfficeBuildingPhoto(officeId, fileBuffer) {
    const key = `uploads/office_building_photos/building_${Number(officeId)}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.jpg`;
    const bucket = await this.getGCSBucket();
    await bucket.file(key).save(fileBuffer, { contentType: 'image/jpeg', metadata: { officeId: String(officeId) } });
    return { relativePath: key };
  }

  static async saveOfficeRoomPhoto(roomId, fileBuffer, filename, contentType = 'image/jpeg') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const rid = Number(roomId) || 0;
    const key = `uploads/office_room_photos/room_${rid}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        roomId: String(rid || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Gear / materials catalog photo — scoped by catalog item id.
   */
  static async saveGearCatalogImage(catalogItemId, fileBuffer, filename, contentType = 'image/jpeg') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const cid = Number(catalogItemId) || 0;
    const key = `uploads/gear_catalog/${cid}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        catalogItemId: String(cid || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Club feed image attachment — scoped by club + uploader (served via /uploads/*).
   */
  static async saveClubFeedAttachment(clubId, userId, fileBuffer, filename, contentType = 'image/jpeg') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const cid = Number(clubId) || 0;
    const uid = Number(userId) || 0;
    const key = `uploads/club_feed/${cid}/${uid}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        clubId: String(cid),
        userId: String(uid),
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a company car photo to GCS (for vehicle identification).
   * Stored under uploads/company_car_photos/ so it can be served via /uploads/*.
   * @param {number} companyCarId - Company car ID (for metadata)
   * @param {Buffer} fileBuffer - File content
   * @param {string} filename - Filename (will be sanitized)
   * @param {string} contentType - MIME type (e.g., image/jpeg)
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveCompanyCarPhoto(companyCarId, fileBuffer, filename, contentType = 'image/jpeg') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/company_car_photos/car_${companyCarId || 'unknown'}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        companyCarId: String(companyCarId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a font file to GCS
   * Only metadata (file path) is stored in MySQL - the actual file is in GCS
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @param {string} contentType - MIME type (e.g., 'font/woff2')
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveFont(fileBuffer, filename, contentType = 'font/woff2') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `fonts/${sanitizedFilename}`;
    
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    await file.save(fileBuffer, {
      contentType: contentType,
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });
    
    // Return GCS key - this is what gets stored in MySQL (metadata only)
    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Read a font file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<Buffer>}
   */
  static async readFont(filename) {
    const bucket = await this.getGCSBucket();
    const key = `fonts/${filename}`;
    const file = bucket.file(key);
    
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`Font not found in GCS: ${key}`);
    }
    
    const [buffer] = await file.download();
    return buffer;
  }

  /**
   * Delete a font file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<void>}
   */
  static async deleteFont(filename) {
    const key = `fonts/${filename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    try {
      await file.delete();
    } catch (gcsError) {
      // Ignore if file doesn't exist (404)
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete font from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Check if a font file exists in storage.
   * In production: checks GCS bucket for fonts/{filename}.
   * In development: if GCS isn't configured/available, falls back to backend/uploads/fonts/{filename}.
   * @param {string} filename
   * @returns {Promise<boolean>}
   */
  static async fontExists(filename) {
    if (!filename) return false;
    const clean = String(filename).includes('/') ? String(filename).split('/').pop() : String(filename);
    const key = `fonts/${clean}`;
    try {
      const bucket = await this.getGCSBucket();
      const file = bucket.file(key);
      const [exists] = await file.exists();
      return !!exists;
    } catch (error) {
      // Best-effort dev fallback to local filesystem
      if (process.env.NODE_ENV === 'development') {
        try {
          const fs = (await import('fs/promises')).default;
          const { fileURLToPath } = await import('url');
          const __filename = fileURLToPath(import.meta.url);
          const __dirname = path.dirname(__filename);
          const localPath = path.join(__dirname, '../uploads', key);
          await fs.stat(localPath);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }

  /**
   * Save a document template file to GCS
   * Only metadata (file path) is stored in MySQL - the actual file is in GCS
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveTemplate(fileBuffer, filename) {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `templates/${sanitizedFilename}`;
    
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    await file.save(fileBuffer, {
      contentType: 'application/pdf',
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });
    
    // Return GCS key - this is what gets stored in MySQL (metadata only)
    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a letterhead asset (SVG/PNG) to GCS.
   * @param {Buffer} fileBuffer
   * @param {string} filename
   * @param {string} contentType
   */
  static async saveLetterheadAsset(fileBuffer, filename, contentType) {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `letterheads/${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: contentType || 'application/octet-stream',
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });

    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  static async deleteLetterheadAsset(filename) {
    const clean = this.sanitizeFilename(filename);
    const key = `letterheads/${clean}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    try {
      await file.delete();
    } catch (gcsError) {
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete letterhead asset from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Read a document template file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<Buffer>}
   */
  static async readTemplate(filename) {
    const bucket = await this.getGCSBucket();
    const key = `templates/${filename}`;
    const file = bucket.file(key);
    
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`Template not found in GCS: ${key}`);
    }
    
    const [buffer] = await file.download();
    return buffer;
  }

  /**
   * Delete a document template file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<void>}
   */
  static async deleteTemplate(filename) {
    const key = `templates/${filename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    try {
      await file.delete();
    } catch (gcsError) {
      // Ignore if file doesn't exist (404)
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete template from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Save a user-specific document file to GCS
   * Only metadata (file path) is stored in MySQL - the actual file is in GCS
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveUserSpecificDocument(fileBuffer, filename) {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `user_specific_documents/${sanitizedFilename}`;
    
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    await file.save(fileBuffer, {
      contentType: 'application/pdf',
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });
    
    // Return GCS key - this is what gets stored in MySQL (metadata only)
    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save an admin documentation file to GCS under a non-public prefix.
   * These files must NOT be stored under `uploads/` to avoid access via `/uploads/*`.
   *
   * @param {Buffer} fileBuffer
   * @param {string} filename
   * @param {string} contentType
   */
  static async saveAdminDoc(fileBuffer, filename, contentType = 'application/pdf') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    // Unique prefix so two candidates uploading "Cover Letter.pdf" cannot overwrite each other.
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const key = `admin_docs/${unique}-${sanitizedFilename}`;
    if (!process.env.PTONBOARDFILES && process.env.NODE_ENV !== 'production') {
      const { default: fsSync } = await import('fs');
      const { default: pathMod } = await import('path');
      const { fileURLToPath } = await import('url');
      const __dirname = pathMod.dirname(fileURLToPath(import.meta.url));
      const localDir = pathMod.resolve(__dirname, '../../uploads/admin_docs');
      if (!fsSync.existsSync(localDir)) fsSync.mkdirSync(localDir, { recursive: true });
      const localPath = pathMod.join(localDir, `${unique}-${sanitizedFilename}`);
      fsSync.writeFileSync(localPath, fileBuffer);
      return { path: key, key, filename: sanitizedFilename, relativePath: key };
    }
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: contentType || 'application/octet-stream',
      metadata: { uploadedAt: new Date().toISOString() }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async deleteAdminDoc(filenameOrKey) {
    const raw = String(filenameOrKey || '').trim();
    if (!raw) return;
    const key = raw.includes('/') ? raw : `admin_docs/${raw}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    try {
      await file.delete();
    } catch (gcsError) {
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete admin doc from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Save a lifecycle checklist attachment under a private prefix (never /uploads).
   * Caller is responsible for encrypting the buffer when KMS is configured.
   */
  static async saveLifecycleChecklistAttachment({ userId, definitionId, fileBuffer, filename, contentType, isEncrypted = false }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `lifecycle-${Date.now()}.pdf`);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const key = `lifecycle_attachments/user_${userId}/def_${definitionId}/${unique}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: isEncrypted ? 'application/octet-stream' : (contentType || 'application/pdf'),
      metadata: {
        userId: String(userId),
        definitionId: String(definitionId),
        uploadType: 'lifecycle_checklist_attachment',
        isEncrypted: isEncrypted ? 'true' : 'false',
        uploadedAt: new Date().toISOString(),
      },
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async readObjectBuffer(key) {
    await protectStorageResource(key);
    const bucket = await this.getGCSBucket();
    const file = bucket.file(String(key));
    const [buffer] = await file.download();
    return buffer;
  }

  static async deleteLifecycleChecklistAttachment(key) {
    const raw = String(key || '').trim();
    if (!raw) return;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(raw);
    try {
      await file.delete();
    } catch (gcsError) {
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete lifecycle attachment from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Read a user-specific document file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<Buffer>}
   */
  static async readUserSpecificDocument(filename) {
    const bucket = await this.getGCSBucket();
    const key = `user_specific_documents/${filename}`;
    const file = bucket.file(key);
    
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`User-specific document not found in GCS: ${key}`);
    }
    
    const [buffer] = await file.download();
    return buffer;
  }

  /**
   * Delete a user-specific document file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<void>}
   */
  static async deleteUserSpecificDocument(filename) {
    const key = `user_specific_documents/${filename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    try {
      await file.delete();
    } catch (gcsError) {
      // Ignore if file doesn't exist (404)
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete user-specific document from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Save a user document (personalized document copy) to GCS
   * Only metadata (file path) is stored in MySQL - the actual file is in GCS
   * @param {Buffer} fileBuffer - File content as buffer
   * @param {string} filename - Filename (will be sanitized)
   * @returns {Promise<{path: string, key: string, filename: string, relativePath: string}>}
   */
  static async saveUserDocument(fileBuffer, filename) {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `user_documents/${sanitizedFilename}`;
    
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    await file.save(fileBuffer, {
      contentType: 'application/pdf',
      metadata: {
        uploadedAt: new Date().toISOString()
      }
    });
    
    // Return GCS key - this is what gets stored in MySQL (metadata only)
    return {
      path: key,
      key: key,
      filename: sanitizedFilename,
      relativePath: key
    };
  }

  /**
   * Save a public intake signed document to GCS under intake_signed/.
   */
  static async saveIntakeSignedDocument({ submissionId, templateId, fileBuffer, filename }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `intake-${Date.now()}.pdf`);
    const key = `intake_signed/${submissionId || 'unknown'}/${templateId || 'unknown'}/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: 'application/pdf',
      // Force single-shot upload. The default path uses resumable uploads for
      // payloads ≥ ~10 MB, which can stall indefinitely from this Node client
      // (see #1 below). Intake PDFs always fit comfortably in a single PUT.
      resumable: false,
      metadata: {
        submissionId: String(submissionId || ''),
        templateId: String(templateId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async saveIntakeBundle({ submissionId, fileBuffer, filename }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `intake-bundle-${Date.now()}.pdf`);
    const key = `intake_signed/${submissionId || 'unknown'}/bundle/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: 'application/pdf',
      // Resumable uploads silently hang here for merged packets > ~10 MB,
      // which leaves the submission row with combined_pdf_path = NULL and
      // staff scrambling for a "missing" full packet. Force single-shot.
      resumable: false,
      metadata: {
        submissionId: String(submissionId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async saveIntakeClientBundle({ submissionId, clientId, fileBuffer, filename }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `intake-client-${clientId || 'unknown'}-${Date.now()}.pdf`);
    const key = `intake_signed/${submissionId || 'unknown'}/client_${clientId || 'unknown'}/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: 'application/pdf',
      // Same single-shot upload guard as the parent bundle.
      resumable: false,
      metadata: {
        submissionId: String(submissionId || ''),
        clientId: String(clientId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async saveIntakeUpload({ submissionId, stepId, fileBuffer, filename, mimeType }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `upload-${Date.now()}`);
    const stepSlug = String(stepId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const key = `intake_uploads/${submissionId || 'unknown'}/${stepSlug}/${Date.now()}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: mimeType || 'application/octet-stream',
      metadata: {
        submissionId: String(submissionId || ''),
        stepId: String(stepId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Save a single per-client artifact PDF (answers PDF, registration ticket
   * PDF, etc.) so each intake "piece" has its own object in storage instead
   * of only existing inside the merged bundle. The combined bundle is fragile
   * (large merge + single-shot upload + UNIQUE storage_path) so we persist
   * every piece independently and treat the bundle as a convenience artifact.
   */
  static async saveIntakePieceDocument({ submissionId, clientId, fileBuffer, filename }) {
    const sanitizedFilename = this.sanitizeFilename(
      filename || `intake-piece-${clientId || 'unknown'}-${Date.now()}.pdf`
    );
    const key = `intake_signed/${submissionId || 'unknown'}/client_${clientId || 'unknown'}/pieces/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: 'application/pdf',
      resumable: false,
      metadata: {
        submissionId: String(submissionId || ''),
        clientId: String(clientId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async saveIntakeTextDocument({ submissionId, clientId, fileBuffer, filename }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `intake-text-${clientId || 'unknown'}-${Date.now()}.txt`);
    const key = `intake_signed/${submissionId || 'unknown'}/intake_text/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: 'text/plain; charset=utf-8',
      metadata: {
        submissionId: String(submissionId || ''),
        clientId: String(clientId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Read a signed intake document by storage path.
   * @param {string} storagePath - e.g. intake_signed/<submission>/<template>/<file>.pdf
   */
  static async readIntakeSignedDocument(storagePath) {
    await protectStorageResource(storagePath);
    const raw = String(storagePath || '').replace(/^\//, '');
    if (!raw) {
      throw new Error('Intake signed document path is required');
    }
    const bucket = await this.getGCSBucket();
    const file = bucket.file(raw);
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`Intake signed document not found in GCS: ${raw}`);
    }
    const [buffer] = await file.download();
    return buffer;
  }

  /**
   * Read a user document file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<Buffer>}
   */
  static async readUserDocument(filename) {
    const bucket = await this.getGCSBucket();
    const key = `user_documents/${filename}`;
    const file = bucket.file(key);
    
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`User document not found in GCS: ${key}`);
    }
    
    const [buffer] = await file.download();
    return buffer;
  }

  /**
   * Delete a user document file from GCS
   * @param {string} filename - Filename
   * @returns {Promise<void>}
   */
  static async deleteUserDocument(filename) {
    const key = `user_documents/${filename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    try {
      await file.delete();
    } catch (gcsError) {
      // Ignore if file doesn't exist (404)
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete user document from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Save a user compliance/credential document file to GCS
   * @param {Buffer} fileBuffer
   * @param {string} filename
   * @param {string} contentType
   */
  static async saveComplianceDocument(fileBuffer, filename, contentType = 'application/pdf') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `credentials/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: { uploadedAt: new Date().toISOString() }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Save a reimbursement receipt to GCS under uploads/ so it can be served via /uploads/*.
   */
  /**
   * Save a team meeting / huddle video recording to GCS under uploads/ so it can be served via /uploads/*.
   */
  static async saveMeetingRecording({ eventId, fileBuffer, filename, contentType = 'video/mp4' }) {
    const eid = parseInt(eventId, 10) || 0;
    const sanitizedFilename = this.sanitizeFilename(filename || `meeting-${eid}-${Date.now()}.mp4`);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/meeting_recordings/event_${eid || 'unknown'}/${unique}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        eventId: String(eid || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async saveReimbursementReceipt(fileBuffer, filename, contentType = 'application/pdf') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/reimbursements/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: { uploadedAt: new Date().toISOString() }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async saveMileageAttachment(fileBuffer, filename, contentType = 'application/pdf') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/mileage/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: { uploadedAt: new Date().toISOString() }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Save a school portal public document under uploads/ so it can be served via /uploads/*.
   * Intended for non-PHI, school-scoped shared documents (calendars, bell schedule PDFs, etc).
   */
  static async saveSchoolPublicDocument({ schoolOrganizationId, uploadedByUserId, fileBuffer, filename, contentType }) {
    const sid = parseInt(schoolOrganizationId, 10);
    const sanitizedFilename = this.sanitizeFilename(filename || `school-doc-${Date.now()}`);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const key = `uploads/school_public_documents/school_${sid || 'unknown'}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    await file.save(fileBuffer, {
      contentType: contentType || 'application/octet-stream',
      metadata: {
        schoolOrganizationId: String(sid || ''),
        uploadedByUserId: String(uploadedByUserId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async deleteSchoolPublicDocument(filenameOrKey) {
    const key = String(filenameOrKey || '').trim();
    if (!key) return;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    try {
      await file.delete();
    } catch (gcsError) {
      // Allow deletes to be best-effort; surfaces for genuine failures.
      if (gcsError?.code === 404) return;
      throw new Error(`Failed to delete school public document from GCS: ${gcsError.message}`);
    }
  }

  /**
   * Save a marketing splash flier (PDF / image) under a per-agency key. Used
   * by the school marketing campaign feature; mirrors the school-public-doc
   * pipeline so we get GCS persistence + signed-URL serving via /uploads/*.
   */
  static async saveSchoolEventStaffPhoto({ agencyId, eventId, userId, fileBuffer, filename, contentType }) {
    const aid = parseInt(agencyId, 10);
    const eid = parseInt(eventId, 10);
    const uid = parseInt(userId, 10);
    const sanitizedFilename = this.sanitizeFilename(filename || `school-event-photo-${Date.now()}.jpg`);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const key = `uploads/school_event_staff_photos/agency_${aid || 'unknown'}/event_${eid || 'unknown'}/user_${uid || 'unknown'}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    await file.save(fileBuffer, {
      contentType: contentType || 'image/jpeg',
      metadata: {
        agencyId: String(aid || ''),
        companyEventId: String(eid || ''),
        providerUserId: String(uid || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async saveAgencyMarketingFlier({ agencyId, splashId, uploadedByUserId, fileBuffer, filename, contentType }) {
    const aid = parseInt(agencyId, 10);
    const sid = parseInt(splashId, 10) || 'pending';
    const sanitizedFilename = this.sanitizeFilename(filename || `marketing-flier-${Date.now()}.pdf`);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const key = `uploads/agency_marketing_fliers/agency_${aid || 'unknown'}/splash_${sid}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    await file.save(fileBuffer, {
      contentType: contentType || 'application/pdf',
      metadata: {
        agencyId: String(aid || ''),
        splashId: String(splashId || ''),
        uploadedByUserId: String(uploadedByUserId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async deleteAgencyMarketingFlier(filenameOrKey) {
    const key = String(filenameOrKey || '').trim();
    if (!key) return;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    try {
      await file.delete();
    } catch (gcsError) {
      if (gcsError?.code === 404) return;
      throw new Error(`Failed to delete agency marketing flier from GCS: ${gcsError.message}`);
    }
  }

  /**
   * Save a budget expense receipt to GCS under uploads/ so it can be served via /uploads/*.
   */
  static async saveBudgetExpenseReceipt(fileBuffer, filename, contentType = 'application/pdf') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const key = `uploads/budget_expenses/${unique}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: { uploadedAt: new Date().toISOString() }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Save a company card expense receipt to GCS under uploads/ so it can be served via /uploads/*.
   */
  static async saveCompanyCardExpenseReceipt(fileBuffer, filename, contentType = 'application/pdf') {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const key = `uploads/company_card_expenses/${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: { uploadedAt: new Date().toISOString() }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Save SMS/MMS media (images) for outbound messages.
   * Returns storage key for getSignedUrl. Twilio fetches from signed URL when we send.
   */
  static async saveSmsMedia({ userId, fileBuffer, filename, contentType }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `mms-${Date.now()}.jpg`);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const key = `uploads/sms_media/${userId || 'unknown'}/${unique}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: contentType || 'image/jpeg',
      metadata: {
        userId: String(userId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Read any object from GCS by key.
   * Intended for internal server-side use (e.g. uploading an existing receipt to Drive).
   */
  static async readObject(key) {
    await protectStorageResource(key);
    const k = String(key || '').trim();
    if (!k) throw new Error('Missing storage key');
    if (!process.env.PTONBOARDFILES && process.env.NODE_ENV !== 'production') {
      const { default: fsSync } = await import('fs');
      const { default: pathMod } = await import('path');
      const { fileURLToPath } = await import('url');
      const __dirname = pathMod.dirname(fileURLToPath(import.meta.url));
      const uploadsRoot = pathMod.resolve(__dirname, '../../uploads');
      const normalized = k.replace(/^\/+/, '').replace(/^uploads\//, '');
      const localPath = pathMod.resolve(uploadsRoot, normalized);
      if (!localPath.startsWith(uploadsRoot + pathMod.sep)) throw new Error('Invalid local storage key');
      if (!fsSync.existsSync(localPath)) throw new Error(`File not found in local uploads: ${k}`);
      return fsSync.readFileSync(localPath);
    }
    const bucket = await this.getGCSBucket();
    const file = bucket.file(k);
    const [exists] = await file.exists();
    if (!exists) throw new Error(`File not found in GCS: ${k}`);
    const [buffer] = await file.download();
    return buffer;
  }

  /**
   * Write any object to GCS by key.
   * Intended for server-side generated artifacts (e.g., cold audit log chunks).
   */
  static async writeObject(key, buffer, contentType = 'application/octet-stream', metadata = {}) {
    const k = String(key || '').trim();
    if (!k) throw new Error('Missing storage key');
    if (!buffer || !(buffer instanceof Buffer)) throw new Error('Missing buffer');
    const bucket = await this.getGCSBucket();
    const file = bucket.file(k);
    await file.save(buffer, {
      contentType,
      metadata: {
        uploadedAt: new Date().toISOString(),
        ...metadata
      }
    });
    return { key: k, path: k };
  }

  /**
   * Move an object within the same GCS bucket.
   * @param {string} sourceKey
   * @param {string} destinationKey
   */
  static async moveObject(sourceKey, destinationKey) {
    const source = String(sourceKey || '').trim();
    const destination = String(destinationKey || '').trim();
    if (!source || !destination) {
      throw new Error('Missing source or destination key');
    }
    if (source === destination) return;
    const bucket = await this.getGCSBucket();
    const sourceFile = bucket.file(source);
    const destinationFile = bucket.file(destination);
    await sourceFile.copy(destinationFile);
    await sourceFile.delete();
  }

  static async deleteObject(key) {
    const k = String(key || '').trim();
    if (!k) return;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(k);
    try {
      await file.delete();
    } catch (gcsError) {
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete object from GCS: ${gcsError.message}`);
      }
    }
  }

  static async objectExists(key) {
    try {
      const k = String(key || '').trim();
      if (!k) return false;
      const bucket = await this.getGCSBucket();
      const file = bucket.file(k);
      const [exists] = await file.exists();
      return !!exists;
    } catch {
      return false;
    }
  }

  /**
   * Save a PTO proof document to GCS under uploads/ so it can be served via /uploads/*.
   * Intended for Training PTO proof uploads.
   */
  static async savePtoProof(fileBuffer, filename, contentType = 'application/pdf', userId = null) {
    const sanitizedFilename = this.sanitizeFilename(filename);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const userPrefix = userId ? `user_${userId}/` : '';
    const key = `uploads/pto_proofs/${userPrefix}${unique}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: { uploadedAt: new Date().toISOString() }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Save a generic module-form upload to GCS under uploads/ so it can be served via /uploads/*.
   * Intended for onboarding/profile forms (resume/headshot/etc).
   */
  static async saveModuleFormUpload({ userId, fieldKey, fileBuffer, filename, contentType }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `upload-${Date.now()}`);
    const safeFieldKey = String(fieldKey || 'field').toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 80) || 'field';
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/form_uploads/user_${userId || 'unknown'}/${safeFieldKey}/${unique}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: contentType || 'application/octet-stream',
      metadata: {
        uploadedAt: new Date().toISOString(),
        userId: String(userId || ''),
        fieldKey: String(fieldKey || '')
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Save a task attachment (photo, doc) for reference on shared list tasks.
   * Stored under uploads/task_attachments/ so it can be served via /uploads/*.
   */
  static async saveTaskAttachment({ taskId, userId, fileBuffer, filename, contentType }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `attachment-${Date.now()}`);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/task_attachments/task_${taskId || 'unknown'}/${unique}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: contentType || 'application/octet-stream',
      metadata: {
        uploadedAt: new Date().toISOString(),
        userId: String(userId || ''),
        taskId: String(taskId || '')
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async deleteComplianceDocument(filename) {
    const key = `credentials/${filename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    try {
      await file.delete();
    } catch (gcsError) {
      if (gcsError.code !== 404) {
        throw new Error(`Failed to delete compliance document from GCS: ${gcsError.message}`);
      }
    }
  }

  /**
   * Get a signed URL for a file in GCS (for direct access)
   * Signed URLs allow temporary direct access to files without proxying through the backend
   * @param {string} key - GCS object key/path
   * @param {number} expirationMinutes - URL expiration time in minutes (default: 60)
   * @returns {Promise<string>}
   */
  /**
   * Save a challenge workout media file (screenshots, GIFs, map images, treadmill proof)
   * to GCS under uploads/challenge_workouts/.
   * Returns relative path (without 'uploads/' prefix) for storage in DB.
   */
  static async saveWorkoutMedia({ userId, fileBuffer, filename, contentType = 'image/jpeg' }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `workout-${Date.now()}.jpg`);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/challenge_workouts/${unique}-${sanitizedFilename}`;

    // Local-dev fallback: if GCS bucket is not configured, write to backend/uploads/
    if (!process.env.PTONBOARDFILES) {
      const { default: fsSync } = await import('fs');
      const { default: pathMod } = await import('path');
      const { fileURLToPath } = await import('url');
      const __dirname = pathMod.dirname(fileURLToPath(import.meta.url));
      const localDir = pathMod.resolve(__dirname, '../../uploads/challenge_workouts');
      if (!fsSync.existsSync(localDir)) fsSync.mkdirSync(localDir, { recursive: true });
      const localPath = pathMod.join(localDir, `${unique}-${sanitizedFilename}`);
      fsSync.writeFileSync(localPath, fileBuffer);
      const relativePath = `challenge_workouts/${unique}-${sanitizedFilename}`;
      return { path: relativePath, key: `uploads/${relativePath}`, filename: sanitizedFilename, relativePath };
    }

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType,
      metadata: {
        userId: String(userId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    // Strip 'uploads/' prefix so DB stores 'challenge_workouts/...' and the frontend
    // reconstructs '/uploads/challenge_workouts/...' correctly.
    const relativePath = key.replace(/^uploads\//, '');
    return { path: relativePath, key, filename: sanitizedFilename, relativePath };
  }

  static async saveSeasonBanner({ classId, fileBuffer, filename, contentType = 'image/jpeg' }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `banner-${Date.now()}.jpg`);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/season_banners/${classId || 'unknown'}/${unique}-${sanitizedFilename}`;

    if (!process.env.PTONBOARDFILES) {
      const { default: fsSync } = await import('fs');
      const { default: pathMod } = await import('path');
      const { fileURLToPath } = await import('url');
      const __dirname = pathMod.dirname(fileURLToPath(import.meta.url));
      const localDir = pathMod.resolve(__dirname, `../../uploads/season_banners/${classId || 'unknown'}`);
      if (!fsSync.existsSync(localDir)) fsSync.mkdirSync(localDir, { recursive: true });
      const localPath = pathMod.join(localDir, `${unique}-${sanitizedFilename}`);
      fsSync.writeFileSync(localPath, fileBuffer);
      const relativePath = `season_banners/${classId || 'unknown'}/${unique}-${sanitizedFilename}`;
      return { path: relativePath, key: `uploads/${relativePath}`, filename: sanitizedFilename, relativePath };
    }

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    await file.save(fileBuffer, {
      contentType,
      resumable: false,
      metadata: { classId: String(classId || ''), uploadedAt: new Date().toISOString() }
    });
    const relativePath = key.replace(/^uploads\//, '');
    return { path: relativePath, key, filename: sanitizedFilename, relativePath };
  }

  static async saveSeasonLogo({ classId, fileBuffer, filename, contentType = 'image/png' }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `logo-${Date.now()}.png`);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/season_logos/${classId || 'unknown'}/${unique}-${sanitizedFilename}`;

    if (!process.env.PTONBOARDFILES) {
      const { default: fsSync } = await import('fs');
      const { default: pathMod } = await import('path');
      const { fileURLToPath } = await import('url');
      const __dirname = pathMod.dirname(fileURLToPath(import.meta.url));
      const localDir = pathMod.resolve(__dirname, `../../uploads/season_logos/${classId || 'unknown'}`);
      if (!fsSync.existsSync(localDir)) fsSync.mkdirSync(localDir, { recursive: true });
      const localPath = pathMod.join(localDir, `${unique}-${sanitizedFilename}`);
      fsSync.writeFileSync(localPath, fileBuffer);
      const relativePath = `season_logos/${classId || 'unknown'}/${unique}-${sanitizedFilename}`;
      return { path: relativePath, key: `uploads/${relativePath}`, filename: sanitizedFilename, relativePath };
    }

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    await file.save(fileBuffer, {
      contentType,
      resumable: false,
      metadata: { classId: String(classId || ''), uploadedAt: new Date().toISOString() }
    });
    const relativePath = key.replace(/^uploads\//, '');
    return { path: relativePath, key, filename: sanitizedFilename, relativePath };
  }

  static async saveTeamLogo({ teamId, fileBuffer, filename, contentType = 'image/png' }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `logo-${Date.now()}.png`);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/team_logos/${teamId || 'unknown'}/${unique}-${sanitizedFilename}`;
    if (!process.env.PTONBOARDFILES) {
      const { default: fsSync } = await import('fs');
      const { default: pathMod } = await import('path');
      const { fileURLToPath } = await import('url');
      const __dirname = pathMod.dirname(fileURLToPath(import.meta.url));
      const localDir = pathMod.resolve(__dirname, `../../uploads/team_logos/${teamId || 'unknown'}`);
      if (!fsSync.existsSync(localDir)) fsSync.mkdirSync(localDir, { recursive: true });
      const localPath = pathMod.join(localDir, `${unique}-${sanitizedFilename}`);
      fsSync.writeFileSync(localPath, fileBuffer);
      const relativePath = `team_logos/${teamId || 'unknown'}/${unique}-${sanitizedFilename}`;
      return { path: relativePath, key: `uploads/${relativePath}`, filename: sanitizedFilename, relativePath };
    }
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    // Force single-shot upload to prevent resumable uploads from appearing to succeed
    // while the object is not actually written (same issue documented in saveIntakeBundle).
    await file.save(fileBuffer, {
      contentType,
      resumable: false,
      metadata: { teamId: String(teamId || ''), uploadedAt: new Date().toISOString() }
    });
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`Team logo upload to GCS appeared to succeed but object not found: ${key}`);
    }
    const relativePath = key.replace(/^uploads\//, '');
    return { path: relativePath, key, filename: sanitizedFilename, relativePath };
  }

  static async saveTeamBanner({ teamId, fileBuffer, filename, contentType = 'image/jpeg' }) {
    const sanitizedFilename = this.sanitizeFilename(filename || `banner-${Date.now()}.jpg`);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const key = `uploads/team_banners/${teamId || 'unknown'}/${unique}-${sanitizedFilename}`;
    if (!process.env.PTONBOARDFILES) {
      const { default: fsSync } = await import('fs');
      const { default: pathMod } = await import('path');
      const { fileURLToPath } = await import('url');
      const __dirname = pathMod.dirname(fileURLToPath(import.meta.url));
      const localDir = pathMod.resolve(__dirname, `../../uploads/team_banners/${teamId || 'unknown'}`);
      if (!fsSync.existsSync(localDir)) fsSync.mkdirSync(localDir, { recursive: true });
      const localPath = pathMod.join(localDir, `${unique}-${sanitizedFilename}`);
      fsSync.writeFileSync(localPath, fileBuffer);
      const relativePath = `team_banners/${teamId || 'unknown'}/${unique}-${sanitizedFilename}`;
      return { path: relativePath, key: `uploads/${relativePath}`, filename: sanitizedFilename, relativePath };
    }
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    // Force single-shot upload to prevent resumable uploads from appearing to succeed
    // while the object is not actually written (same issue documented in saveIntakeBundle).
    await file.save(fileBuffer, {
      contentType,
      resumable: false,
      metadata: { teamId: String(teamId || ''), uploadedAt: new Date().toISOString() }
    });
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`Team banner upload to GCS appeared to succeed but object not found: ${key}`);
    }
    const relativePath = key.replace(/^uploads\//, '');
    return { path: relativePath, key, filename: sanitizedFilename, relativePath };
  }

  static async getSignedUrl(key, expirationMinutes = 60) {
    await protectStorageResource(key);
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    
    // Verify file exists
    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`File not found in GCS: ${key}`);
    }
    
    try {
      const expiresAt = Date.now() + (expirationMinutes * 60 * 1000);
      const { evidenceRequestContext } = await import('../utils/evidenceRequestContext.js');
      const evidenceRequest = evidenceRequestContext.getStore();
      const requestId = evidenceRequest?.evidenceContext?.requestId;
      const grantId = requestId ? crypto.randomUUID() : null;
      const [url] = await file.getSignedUrl({
        action: 'read',
        expires: expiresAt,
        // V4 signs these parameters: a caller cannot strip or substitute the
        // correlation IDs. They identify issuance, not the human retrieving it.
        ...(grantId ? { version: 'v4', queryParams: {
          'x-goog-custom-audit-request': requestId,
          'x-goog-custom-audit-grant': grantId
        } } : {})
      });
      await evidenceRequest?.auditStorageGrant?.({
        grantId,
        storageRef: crypto.createHash('sha256').update(`${bucket.name}/${key}`).digest('hex'),
        expiresAt: new Date(expiresAt).toISOString()
      });
      
      return url;
    } catch (error) {
      if (error.code === 'EVIDENCE_UNAVAILABLE') throw error;
      console.error(`[StorageService] Error generating signed URL for ${key}:`, error);
      throw new Error(`Failed to generate signed URL: ${error.message}`);
    }
  }

  /**
   * LMS media library uploads (video / pdf / image) under uploads/training_media/
   */
  static async saveTrainingMedia({
    agencyId,
    fileBuffer,
    filename,
    contentType,
    mediaKind = 'video'
  }) {
    const aid = agencyId != null ? parseInt(agencyId, 10) : 0;
    const sanitizedFilename = this.sanitizeFilename(filename || `media-${Date.now()}`);
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const kind = String(mediaKind || 'file').toLowerCase();
    const key = `uploads/training_media/agency_${aid || 'platform'}/${kind}/${unique}-${sanitizedFilename}`;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);

    await file.save(fileBuffer, {
      contentType: contentType || 'application/octet-stream',
      metadata: {
        agencyId: String(aid || ''),
        mediaKind: kind,
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  /**
   * Organization Library uploads under uploads/library/agency_{id}/
   */
  static async saveLibraryResource({ agencyId, uploadedByUserId, fileBuffer, filename, contentType }) {
    const aid = agencyId != null ? parseInt(agencyId, 10) : 0;
    const sanitizedFilename = this.sanitizeFilename(filename || `library-${Date.now()}`);
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    // Every library upload follows resource permissions, including non-PDF files.
    const key = `phi-documents/library/agency_${aid || 'unknown'}/${unique}-${sanitizedFilename}`;

    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    await file.save(fileBuffer, {
      contentType: contentType || 'application/octet-stream',
      metadata: {
        agencyId: String(aid || ''),
        uploadedByUserId: String(uploadedByUserId || ''),
        uploadedAt: new Date().toISOString()
      }
    });

    return { path: key, key, filename: sanitizedFilename, relativePath: key };
  }

  static async deleteLibraryResource(filenameOrKey) {
    const key = String(filenameOrKey || '').trim();
    if (!key) return;
    const bucket = await this.getGCSBucket();
    const file = bucket.file(key);
    try {
      await file.delete();
    } catch (gcsError) {
      if (gcsError?.code === 404) return;
      throw new Error(`Failed to delete library resource from GCS: ${gcsError.message}`);
    }
  }
}

export default StorageService;
