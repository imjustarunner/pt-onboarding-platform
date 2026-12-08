import diagnosisReview from './diagnosisReview.routes.js';
import express from 'express';
import { clinicalSessionNoteReview } from '../controllers/clinicalSessionNoteReview.controller.js';
import { excludeSupportClinicalContent } from '../middleware/supportContentAccess.middleware.js';
import { body, param, query } from 'express-validator';
import { authenticate, requireActiveStatus } from '../middleware/auth.middleware.js';
import sessionSupportingMaterials from './sessionSupportingMaterials.routes.js';
import { previewClinicalWorkArchive, listClinicalWorkArchives, createClinicalWorkArchive, restoreClinicalWorkArchive } from '../controllers/clinicalWorkArchive.controller.js';
import {
  bootstrapClinicalSession,
  listSessionArtifacts,
  createSessionNote,
  createSessionClaim,
  createSessionDocument,
  softDeleteClinicalRecord,
  restoreClinicalRecord,
  setClinicalRecordLegalHold,
  releaseClinicalRecordLegalHold,
  listDocumentationQueue
} from '../controllers/clinicalData.controller.js';

const router = express.Router();

router.use(authenticate, requireActiveStatus, excludeSupportClinicalContent);
router.use('/diagnosis-review', diagnosisReview);
router.use('/sessions/:sessionId/materials', sessionSupportingMaterials);
router.get('/sessions/:sessionId/note-review',clinicalSessionNoteReview);

const archiveTarget = [body('agencyId').isInt({ min: 1 }), body('target.type').isIn(['claim', 'clinical_session', 'appointment', 'draft']), body('target.id').isInt({ min: 1 })];
router.get('/work-archives', [query('agencyId').isInt({ min: 1 })], listClinicalWorkArchives);
router.post('/work-archives/preview', archiveTarget, previewClinicalWorkArchive);
router.post('/work-archives', [...archiveTarget, body('version').isHexadecimal().isLength({ min: 64, max: 64 }), body('reason').isString().isLength({ min: 10, max: 2000 })], createClinicalWorkArchive);
router.post('/work-archives/:archiveId/restore', [param('archiveId').isInt({ min: 1 }), body('agencyId').isInt({ min: 1 }), body('reason').isString().isLength({ min: 10, max: 2000 })], restoreClinicalWorkArchive);

router.get(
  '/documentation-queue',
  [
    query('agencyId').optional().isInt({ min: 1 }),
    query('agency_id').optional().isInt({ min: 1 }),
    query('clientId').optional().isInt({ min: 1 }),
    query('client_id').optional().isInt({ min: 1 }),
    query('clinicalSessionId').optional().isInt({ min: 1 }),
    query('clinical_session_id').optional().isInt({ min: 1 }),
    query('providerUserId').optional().isInt({ min: 1 }),
    query('actualSessionsOnly').optional().isIn(['1', '0', 'true', 'false']),
    query('noteStatus').optional().isIn(['none', 'draft', 'signed', 'undocumented', 'all']),
    query('note_status').optional().isIn(['none', 'draft', 'signed', 'undocumented', 'all']),
    query('fromDos').optional().isString(),
    query('toDos').optional().isString(),
    query('search').optional().isString(),
    query('limit').optional().isInt({ min: 1, max: 300 })
  ],
  listDocumentationQueue
);

router.post(
  '/sessions/bootstrap',
  [
    body('agencyId').isInt({ min: 1 }),
    body('clientId').isInt({ min: 1 }),
    body('officeEventId').optional({ nullable: true }).isInt({ min: 1 }),
    body('noteOnly').optional(),
    body('note_only').optional(),
    body('serviceDate').optional().isString(),
    body('dateOfService').optional().isString(),
    body('serviceCode').optional().isString(),
    body('noteType').optional().isString(),
    body('sourceTimezone').optional().isString().isLength({ min: 2, max: 64 })
  ],
  bootstrapClinicalSession
);

router.get(
  '/sessions/:sessionId/artifacts',
  [
    param('sessionId').isInt({ min: 1 }),
    query('includeDeleted').optional().isString()
  ],
  listSessionArtifacts
);

router.post(
  '/sessions/:sessionId/notes',
  [
    param('sessionId').isInt({ min: 1 }),
    body('title').isString().isLength({ min: 1, max: 255 }),
    body('notePayload').optional().isString(),
    body('noteType').optional().isString().isLength({ min: 1, max: 80 }),
    body('templateVersion').optional().isString().isLength({ min: 1, max: 80 }),
    body('serviceCode').optional().isString().isLength({ min: 1, max: 32 }),
    body('modifiers').optional().isArray({ max: 12 }),
    body('modifiers.*').optional().isString().isLength({ min: 1, max: 12 }),
    body('officeEventId').optional().isInt({ min: 1 }),
    body('source').optional().isString().isLength({ min: 1, max: 80 })
  ],
  createSessionNote
);

router.post(
  '/sessions/:sessionId/claims',
  [
    param('sessionId').isInt({ min: 1 }),
    body('claimNumber').optional().isString().isLength({ min: 1, max: 120 }),
    body('claimStatus').optional().isString().isLength({ min: 1, max: 60 }),
    body('amountCents').optional().isInt({ min: 0 }),
    body('currencyCode').optional().isString().isLength({ min: 3, max: 8 }),
    body('claimPayload').optional().isString()
  ],
  createSessionClaim
);

router.post(
  '/sessions/:sessionId/documents',
  [
    param('sessionId').isInt({ min: 1 }),
    body('title').isString().isLength({ min: 1, max: 255 }),
    body('documentType').optional().isString().isLength({ min: 1, max: 120 }),
    body('storagePath').optional().isString().isLength({ min: 1, max: 700 }),
    body('originalName').optional().isString().isLength({ min: 1, max: 255 }),
    body('mimeType').optional().isString().isLength({ min: 1, max: 128 })
  ],
  createSessionDocument
);

router.delete(
  '/records/:recordType/:id',
  [
    param('recordType').isIn(['note', 'claim', 'document']),
    param('id').isInt({ min: 1 })
  ],
  softDeleteClinicalRecord
);

router.post(
  '/records/:recordType/:id/restore',
  [
    param('recordType').isIn(['note', 'claim', 'document']),
    param('id').isInt({ min: 1 })
  ],
  restoreClinicalRecord
);

router.post(
  '/records/:recordType/:id/legal-hold',
  [
    param('recordType').isIn(['note', 'claim', 'document']),
    param('id').isInt({ min: 1 }),
    body('reason').isString().isLength({ min: 1, max: 1000 })
  ],
  setClinicalRecordLegalHold
);

router.post(
  '/records/:recordType/:id/legal-hold/release',
  [
    param('recordType').isIn(['note', 'claim', 'document']),
    param('id').isInt({ min: 1 })
  ],
  releaseClinicalRecordLegalHold
);

export default router;
